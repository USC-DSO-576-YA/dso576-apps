// DB operations for the live-question lifecycle and submissions. Uses the
// service-role client. Pure time/validation logic lives in live.ts.
//
// Ported from in_class_work_app/web/src/lib/sessions.ts. Submissions are now
// keyed on student_id (NEW icw_submissions shape, plan §5a) — the legacy
// name_key/identity_key/cohort columns are gone.

import { getServiceClient } from "../db";
import { chunk, fetchAllRows } from "../core/chunk";
import { loadSectionsForApi } from "../core/sections";
import { buildSessionCsv, type CsvSectionInfo } from "./csv";
import { effectiveSubmittedAt, isLive } from "./live";
import { toClientFields } from "./questions";
import type { ClientField, QuestionRow, SessionRow, SubmissionRow } from "./types";

function rowToSession(r: Record<string, unknown>): SessionRow {
  return {
    id: String(r.id),
    question_id: r.question_id ? String(r.question_id) : null,
    question_slug: r.question_slug ? String(r.question_slug) : null,
    question_title: String(r.question_title),
    question_prompt: typeof r.question_prompt === "string" ? r.question_prompt : "",
    inputs: typeof r.inputs === "string" ? r.inputs : null,
    fields: (r.fields as SessionRow["fields"]) ?? [],
    section_id: String(r.section_id),
    label: r.label ? String(r.label) : null,
    opened_at: String(r.opened_at),
    closes_at: String(r.closes_at),
    closed_at: r.closed_at ? String(r.closed_at) : null,
    created_at: r.created_at ? String(r.created_at) : undefined,
  };
}

function rowToSubmission(r: Record<string, unknown>): SubmissionRow {
  return {
    id: String(r.id),
    session_id: String(r.session_id),
    student_id: String(r.student_id),
    responses: (r.responses as Record<string, string>) ?? {},
    submitted_at: r.submitted_at ? String(r.submitted_at) : null,
    updated_at: String(r.updated_at),
    created_at: r.created_at ? String(r.created_at) : undefined,
  };
}

/** The single not-yet-closed session row FOR A SECTION, if any (may be expired). */
export async function getOpenSessionRow(sectionId: string): Promise<SessionRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("icw_sessions")
    .select("*")
    .eq("section_id", sectionId)
    .is("closed_at", null)
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToSession(data) : null;
}

/** The live session for a section (open AND before closes_at), else null. */
export async function getLiveSession(now: number, sectionId: string): Promise<SessionRow | null> {
  const row = await getOpenSessionRow(sectionId);
  if (row && isLive(row, now)) return row;
  return null;
}

export interface ClientLiveSession {
  session_id: string;
  title: string;
  prompt: string;
  inputs: string | null;
  fields: ClientField[];
  closes_at: string;
  server_now: string;
}

/** Strip a session to the client-safe live payload (no correct_choice). */
export function toClientLive(session: SessionRow, now: number): ClientLiveSession {
  return {
    session_id: session.id,
    title: session.question_title,
    prompt: session.question_prompt,
    inputs: session.inputs,
    fields: toClientFields(session.fields),
    closes_at: session.closes_at,
    server_now: new Date(now).toISOString(),
  };
}

/**
 * Open a question FOR A SECTION: close only THAT section's currently-open
 * session, then insert a fresh one with a snapshot of the question. The
 * partial-unique index (one open row per section) guarantees at most one open
 * row per section; a lost race surfaces as a duplicate-key error. `sectionId`
 * is REQUIRED (NOT NULL in the DB) — including the blank/ad-hoc path.
 */
export async function openSession(
  question: QuestionRow,
  minutes: number,
  now: number,
  sectionId: string,
  label: string | null = null
): Promise<SessionRow> {
  if (!sectionId) throw new Error("section_required");
  const db = getServiceClient();
  const nowIso = new Date(now).toISOString();

  // Close only THIS section's open session (including an expired-but-not-closed
  // one). Other sections' live rows are untouched.
  const { error: closeErr } = await db
    .from("icw_sessions")
    .update({ closed_at: nowIso })
    .eq("section_id", sectionId)
    .is("closed_at", null);
  if (closeErr) throw new Error(closeErr.message);

  const closesIso = new Date(now + minutes * 60_000).toISOString();
  const { data, error } = await db
    .from("icw_sessions")
    .insert({
      question_id: question.id || null, // null for a blank/ad-hoc question
      question_slug: question.slug,
      question_title: question.title,
      question_prompt: question.prompt,
      inputs: question.inputs,
      fields: question.fields,
      section_id: sectionId,
      label: label && label.trim() ? label.trim() : null,
      opened_at: nowIso,
      closes_at: closesIso,
    })
    .select("*")
    .single();
  if (error) {
    // 23505 = unique_violation (lost the open race against a concurrent open).
    if ((error as { code?: string }).code === "23505") throw new Error("already_open");
    throw new Error(error.message);
  }
  return rowToSession(data);
}

/** Add `minutes` to a section's live session's closes_at. Returns the updated row or null. */
export async function extendSession(minutes: number, now: number, sectionId: string): Promise<SessionRow | null> {
  const live = await getLiveSession(now, sectionId);
  if (!live) return null;
  const db = getServiceClient();
  const newCloses = new Date(Date.parse(live.closes_at) + minutes * 60_000).toISOString();
  const { data, error } = await db
    .from("icw_sessions")
    .update({ closes_at: newCloses })
    .eq("id", live.id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return rowToSession(data);
}

/** Close a section's open session now and auto-finalize its drafts. Returns the row or null. */
export async function closeOpenSession(now: number, sectionId: string): Promise<SessionRow | null> {
  const row = await getOpenSessionRow(sectionId);
  if (!row) return null;
  const db = getServiceClient();
  const nowIso = new Date(now).toISOString();
  const { data, error } = await db
    .from("icw_sessions")
    .update({ closed_at: nowIso })
    .eq("id", row.id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  // Tidiness: stamp drafts so submitted_at is materialized (grading also derives
  // this via effectiveSubmittedAt, so this is belt-and-suspenders).
  await db
    .from("icw_submissions")
    .update({ submitted_at: nowIso })
    .eq("session_id", row.id)
    .is("submitted_at", null);
  return rowToSession(data);
}

export async function getSession(id: string): Promise<SessionRow | null> {
  const db = getServiceClient();
  const { data, error } = await db.from("icw_sessions").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToSession(data) : null;
}

export interface SessionSummary extends SessionRow {
  submission_count: number;
}

/**
 * List sessions, newest first, with submission counts. `sectionIds` scopes the
 * result to an admin's in-scope sections; pass `null` for the super-admin (all
 * sections). An empty array returns nothing (scoped admin with no sections).
 */
export async function listSessions(sectionIds: string[] | null): Promise<SessionSummary[]> {
  const db = getServiceClient();
  if (sectionIds !== null && sectionIds.length === 0) return [];

  // Paginated reads (core/chunk fetchAllRows): PostgREST caps un-ranged
  // selects at 1000 rows, and a term's worth of submissions blows past that —
  // truncation here would under-count submissions (grading data).
  const rows = await fetchAllRows((from, to) => {
    let q = db
      .from("icw_sessions")
      .select("*")
      .order("opened_at", { ascending: false })
      .order("id", { ascending: true });
    if (sectionIds !== null) q = q.in("section_id", sectionIds);
    return q.range(from, to);
  });
  const sessions = rows.map((r) => rowToSession(r as Record<string, unknown>));

  // Count submissions ONLY for the returned sessions (.in on their ids) — the
  // old drain-the-whole-icw_submissions-table read fetched every section's
  // rows just to throw most of them away. The id list is chunked for the
  // .in() URL limit, and each chunk is a deduped fetchAllRows drain (`id` key)
  // so a submission landing mid-drain can't be double-counted.
  const counts = new Map<string, number>();
  for (const ids of chunk(sessions.map((s) => s.id), 200)) {
    const subs = await fetchAllRows((from, to) =>
      db
        .from("icw_submissions")
        .select("id, session_id")
        .in("session_id", ids)
        .order("id", { ascending: true })
        .range(from, to)
    );
    for (const s of subs) {
      const k = String((s as { session_id: unknown }).session_id);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return sessions.map((s) => ({ ...s, submission_count: counts.get(s.id) ?? 0 }));
}

export async function listSubmissions(sessionId: string): Promise<SubmissionRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("icw_submissions")
    .select("*")
    .eq("session_id", sessionId)
    .order("updated_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToSubmission);
}

/** A submission joined to its student (for grading/CSV export — phase 7 admin). */
export interface SubmissionWithStudent extends SubmissionRow {
  student_name: string;
  email: string | null;
  /** Preview students' submissions are SHOWN in the live monitor (marked with
   *  a "(preview)" pill) but excluded from the tally, counts, and the CSV. */
  is_preview: boolean;
}

/**
 * Submissions for a session joined to `students` (name + email + the preview
 * flag). Submissions carry only student_id now; grading views and the CSV
 * export join here. A dangling student (shouldn't happen — FK cascade) falls
 * back to the id.
 *
 * `sinceIso` (optional) narrows to rows with `updated_at >= sinceIso` — the
 * live monitor's incremental poll (GET …/submissions?since=…). GTE, not GT, on
 * purpose: two writes can share a millisecond and commit either side of a
 * read, so the boundary row is re-sent (the client merge is idempotent) rather
 * than risk a silently missed update.
 */
export async function listSubmissionsWithStudents(
  sessionId: string,
  sinceIso?: string
): Promise<SubmissionWithStudent[]> {
  const db = getServiceClient();
  let q = db
    .from("icw_submissions")
    .select("*, students(name, email, preview_owner)")
    .eq("session_id", sessionId);
  if (sinceIso) q = q.gte("updated_at", sinceIso);
  const { data, error } = await q.order("updated_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => {
    const rec = r as Record<string, unknown>;
    const student = rec.students as
      | { name?: unknown; email?: unknown; preview_owner?: unknown }
      | null;
    return {
      ...rowToSubmission(rec),
      student_name: typeof student?.name === "string" ? student.name : String(rec.student_id),
      email: typeof student?.email === "string" ? student.email : null,
      is_preview: (student?.preview_owner ?? null) !== null,
    };
  });
}

/** One lean index row per submission — ids + timestamps only, no responses. */
export interface SubmissionIndexRow {
  student_id: string;
  updated_at: string;
  is_preview: boolean;
}

/**
 * The lean submission index for a session: student_id + updated_at + the
 * preview flag, NO responses jsonb. The incremental monitor poll uses this to
 * compute the cursor (max updated_at), the total (reset detection), the
 * submitted count and the submitter set every poll for a few bytes per row —
 * the full rows travel only when they actually changed (the Supabase-egress
 * fix: the old monitor re-pulled every student's responses every 4s).
 */
export async function listSubmissionIndex(sessionId: string): Promise<SubmissionIndexRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("icw_submissions")
    .select("student_id, updated_at, students(preview_owner)")
    .eq("session_id", sessionId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => {
    const rec = r as Record<string, unknown>;
    const student = rec.students as { preview_owner?: unknown } | null;
    return {
      student_id: String(rec.student_id),
      updated_at: String(rec.updated_at),
      is_preview: (student?.preview_owner ?? null) !== null,
    };
  });
}

/** A roster row for the live monitor's non-submitters list. */
export interface RosterStudent {
  id: string;
  name: string;
  email: string | null;
}

/**
 * The section's roster (students.section_id = sectionId), name-ordered. The
 * live monitor subtracts submitters from this to list who hasn't submitted.
 * PREVIEW students are excluded — they never count in "N of M responded" and
 * never appear as non-submitters. (Full roster management is the admin Roster
 * tab — phase 7b; this is a read.)
 */
export async function listSectionStudents(sectionId: string): Promise<RosterStudent[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("students")
    .select("id, name, email, preview_owner")
    .eq("section_id", sectionId)
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((r) => ((r as { preview_owner?: unknown }).preview_owner ?? null) === null)
    .map((r) => ({
      id: String((r as { id: unknown }).id),
      name: String((r as { name: unknown }).name),
      email: typeof (r as { email?: unknown }).email === "string" ? String((r as { email: unknown }).email) : null,
    }));
}

/** The authenticated student's own submission for a session, if any. */
export async function getSubmissionByStudent(
  sessionId: string,
  studentId: string
): Promise<SubmissionRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("icw_submissions")
    .select("*")
    .eq("session_id", sessionId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToSubmission(data) : null;
}

export interface UpsertSubmissionInput {
  session_id: string;
  student_id: string;
  responses: Record<string, string>;
  finalize: boolean;
  now: number;
}

/** Upsert the student's submission, keyed on (session_id, student_id). */
export async function upsertSubmission(input: UpsertSubmissionInput): Promise<SubmissionRow> {
  const db = getServiceClient();
  const nowIso = new Date(input.now).toISOString();
  const row: Record<string, unknown> = {
    session_id: input.session_id,
    student_id: input.student_id,
    responses: input.responses,
    updated_at: nowIso,
  };
  // Only set submitted_at on explicit finalize, so autosaves don't clobber an
  // earlier finalize (omitted columns aren't touched on conflict-update).
  if (input.finalize) row.submitted_at = nowIso;

  const { data, error } = await db
    .from("icw_submissions")
    .upsert(row, { onConflict: "session_id,student_id" })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return rowToSubmission(data);
}

/**
 * Full CSV export for a session (phase-7 admin export calls this): submissions
 * joined to students, section + instructor resolved via core/sections
 * (submission → session → section_id → sections.instructor_id). PREVIEW rows
 * are dropped — the export is a grading artifact and preview work counts
 * nowhere. The route is still responsible for the scope check
 * (canActOnSection) before calling.
 */
export async function exportSessionCsv(session: SessionRow, now: number): Promise<string> {
  const sections = await loadSectionsForApi();
  const section = sections.find((s) => s.id === session.section_id);
  const info: CsvSectionInfo = {
    section_label: section?.label ?? session.section_id,
    instructor_name: section?.instructor_name ?? null,
  };
  const subs = (await listSubmissionsWithStudents(session.id)).filter(
    (s) => !s.is_preview
  );
  return buildSessionCsv(session, info, subs, now);
}

// ---------------------------------------------------------------------------
// Student history (powers GET /api/class/history and the /me page, plan §3).
// ---------------------------------------------------------------------------

/** One past in-class submission, rendered client-safe (fields stripped). */
export interface StudentHistoryItem {
  session_id: string;
  title: string;
  label: string | null;
  opened_at: string;
  closes_at: string;
  closed_at: string | null;
  fields: ClientField[];
  responses: Record<string, string>;
  submitted_at: string | null; // effective (explicit submit or auto-submit at close)
  updated_at: string;
}

/**
 * The student's past submissions joined to their sessions, newest first.
 * `submitted_at` is the effective grading timestamp (explicit submit wins;
 * an unsubmitted draft counts once its session ended; null only while live).
 */
export async function listStudentHistory(
  studentId: string,
  now: number
): Promise<StudentHistoryItem[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("icw_submissions")
    .select("*, icw_sessions(*)")
    .eq("student_id", studentId);
  if (error) throw new Error(error.message);

  const items: StudentHistoryItem[] = [];
  for (const r of data ?? []) {
    const rec = r as Record<string, unknown>;
    const sessRec = rec.icw_sessions as Record<string, unknown> | null;
    if (!sessRec) continue; // FK guarantees this; skip defensively
    const session = rowToSession(sessRec);
    const sub = rowToSubmission(rec);
    items.push({
      session_id: session.id,
      title: session.question_title,
      label: session.label,
      opened_at: session.opened_at,
      closes_at: session.closes_at,
      closed_at: session.closed_at,
      fields: toClientFields(session.fields),
      responses: sub.responses,
      submitted_at: effectiveSubmittedAt(sub, session, now),
      updated_at: sub.updated_at,
    });
  }
  items.sort((a, b) => (a.opened_at < b.opened_at ? 1 : -1));
  return items;
}
