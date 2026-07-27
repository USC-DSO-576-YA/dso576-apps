import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { escapeCsv } from "./csv";
import { ensurePersonalCode } from "./identity";
import {
  SUPER_ADMIN,
  canActOnSection,
  scopedSectionIds,
  type AdminScope,
} from "./sections";
import { ONBOARDING_KIND, repairReposForUsernameChange } from "./github";

// TRANSITIONAL identity helpers (FERPA de-identification): the app no longer
// stores name/email/github, and the identity layer (core/identity.ts) DROPPED
// these normalizers. The admin roster-CSV import + inline-edit machinery below
// is itself deleted in the Accounts-tab wave; until then it is decoupled from
// the identity layer by keeping the string helpers local (no route reaches this
// identity-editing code — the admin add path mints a pseudonymous account).
const GH_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;
function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}
function normalizeGithub(raw: string): string {
  let s = raw.trim();
  const url = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i);
  if (url) s = url[1];
  return s.replace(/^@/, "");
}

// core/accounts.ts (plan §4 core layer: "students, codes") — the admin Roster
// tab's reads/writes on the CORE tables only: students, access_codes,
// sections.enrollment_open, plus the cw_repos onboarding status. Ported from
// the old course_website lib/adminRoster.ts (list/update/CSV patterns) and
// practice_quiz_demo lib/admin.ts (add student / roster import / codes —
// deferred in phase 2, landed here).
//
// The GitHub username edit lives HERE and only here (plan §3/§6): students can
// never change their linked GitHub after signup (anti-takeover), the admin
// roster editor is THE change path. Cross-AREA participation reads (quiz
// committed counts, in-class rates, check-ins) deliberately do NOT live here —
// the route layer composes them (dossier pattern; the layer guard forbids
// feature-area imports from core and cross-feature imports).

export interface RosterAccount {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  github_username: string | null;
  on_roster: boolean;
  created_at: string | null;
  has_code: boolean;
  // Onboarding repo state (cw_repos, kind = "01-onboard").
  repo_status: string | null; // pending | invited | error | null (no row)
  repo_url: string | null;
  repo_error: string | null; // human message when status = error (⚠ tooltip)
}

// Loose email shape for ADMIN edits/imports (matches the old adminRoster +
// import_roster.py behavior — the roster CSV is authoritative, we don't
// second-guess USC aliases here; the student SIGNUP path stays USC-strict).
const LOOSE_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Extract the id from a nested `access_codes(id)` embed. access_codes.account_id
 * is UNIQUE so PostgREST resolves a to-ONE embed (object), but handle the array
 * shape too (same fix as the old adminRoster.embeddedCode).
 */
function embeddedCodeId(raw: unknown): string | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return (raw[0] as { id?: string } | undefined)?.id ?? null;
  return (raw as { id?: string }).id ?? null;
}

/** Is this student visible/writable under `scope`? (section → instructor). */
export async function accountInScope(
  scope: AdminScope,
  accountId: string
): Promise<boolean> {
  if (scope === SUPER_ADMIN) return true;
  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select("id, section_id")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;
  const sectionId = (data as { section_id: string | null }).section_id;
  // Sectionless (off-roster/debug-created) = shared bucket — visible to all
  // instructors, same rule as the dossier route.
  if (sectionId === null) return true;
  return canActOnSection(scope, sectionId);
}

/**
 * The scope-filtered roster: every student in the caller's sections (plus the
 * shared bucket / sectionless students), with code presence (NEVER the raw
 * code — reveal is a separate explicit call) and onboarding-repo state.
 */
export async function listRosterAccounts(scope: AdminScope): Promise<RosterAccount[]> {
  const sectionIds = await scopedSectionIds(scope); // null = super-admin (all)

  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select(
      "id, name, email, section_id, github_username, on_roster, created_at, preview_owner, access_codes(id)"
    )
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);

  // PREVIEW students (preview_owner != null) are counted NOWHERE: they never
  // appear on the roster, in the CSV export, in overview counts, or in the
  // participation columns (which key off this list's ids).
  const inScope = (data ?? [])
    .filter(
      (s) => ((s as { preview_owner?: string | null }).preview_owner ?? null) === null
    )
    .filter((s) => {
      const sec = (s as { section_id: string | null }).section_id;
      if (sectionIds === null) return true;
      return sec === null || sectionIds.includes(sec);
    });

  const ids = inScope.map((s) => String((s as { id: unknown }).id));
  const repoByStudent = new Map<
    string,
    { status: string | null; repo_url: string | null; error: string | null }
  >();
  if (ids.length > 0) {
    const { data: repos, error: rErr } = await db
      .from("cw_repos")
      .select("student_id, status, repo_url, error")
      .eq("kind", ONBOARDING_KIND)
      .in("student_id", ids);
    if (rErr) throw new Error(rErr.message);
    for (const r of repos ?? []) {
      repoByStudent.set(String((r as { student_id: unknown }).student_id), {
        status: ((r as { status?: unknown }).status as string | null) ?? null,
        repo_url: ((r as { repo_url?: unknown }).repo_url as string | null) ?? null,
        error: ((r as { error?: unknown }).error as string | null) ?? null,
      });
    }
  }

  return inScope.map((s) => {
    const rec = s as Record<string, unknown>;
    const id = String(rec.id);
    const repo = repoByStudent.get(id);
    return {
      id,
      name: String(rec.name),
      email: (rec.email as string | null) ?? null,
      section_id: (rec.section_id as string | null) ?? null,
      github_username: (rec.github_username as string | null) ?? null,
      on_roster: (rec.on_roster as boolean | null) ?? true,
      created_at: (rec.created_at as string | null) ?? null,
      has_code: embeddedCodeId(rec.access_codes) !== null,
      repo_status: repo?.status ?? null,
      repo_url: repo?.repo_url ?? null,
      repo_error: repo?.status === "error" ? repo.error : null,
    };
  });
}

/** Raw access codes for a set of students (CSV export / emailing codes only). */
export async function codesByAccount(accountIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (accountIds.length === 0) return out;
  const db = getServiceClient();
  const { data, error } = await db
    .from("access_codes")
    .select("account_id, code")
    .in("account_id", accountIds);
  if (error) throw new Error(error.message);
  for (const r of data ?? []) {
    out.set(String((r as { account_id: unknown }).account_id), String((r as { code: unknown }).code));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Validation (pure — unit-tested without a DB).
// ---------------------------------------------------------------------------

export interface AccountPatchInput {
  name?: unknown;
  email?: unknown;
  github_username?: unknown;
  section_id?: unknown;
}

export interface CleanAccountPatch {
  name?: string;
  email?: string | null;
  github_username?: string | null;
  section_id?: string;
}

/**
 * Validate + normalize an admin edit. Only present fields are touched:
 * - name: trimmed, 2–80 chars (bad_name)
 * - email: normalized; empty clears to null; else loose email shape (bad_email)
 * - github_username: empty clears to null; else GH_RE-checked (bad_github) —
 *   THE admin-only GitHub change path
 * - section_id: non-empty string (bad_section); the move itself is additionally
 *   gated to the 'all' scope in updateAccount
 * Throws HttpError(400, code) so routes surface a clean error.
 */
export function cleanAccountPatch(input: AccountPatchInput): CleanAccountPatch {
  const patch: CleanAccountPatch = {};
  if (input.name !== undefined) {
    if (typeof input.name !== "string") throw new HttpError(400, "bad_name");
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80) throw new HttpError(400, "bad_name");
    patch.name = name;
  }
  if (input.email !== undefined) {
    if (input.email !== null && typeof input.email !== "string") {
      throw new HttpError(400, "bad_email");
    }
    const email = typeof input.email === "string" ? normalizeEmail(input.email) : "";
    if (!email) patch.email = null;
    else if (!LOOSE_EMAIL_RE.test(email)) throw new HttpError(400, "bad_email");
    else patch.email = email;
  }
  if (input.github_username !== undefined) {
    if (input.github_username !== null && typeof input.github_username !== "string") {
      throw new HttpError(400, "bad_github");
    }
    const gh =
      typeof input.github_username === "string" ? normalizeGithub(input.github_username) : "";
    if (!gh) patch.github_username = null;
    else if (!GH_RE.test(gh)) throw new HttpError(400, "bad_github");
    else patch.github_username = gh;
  }
  if (input.section_id !== undefined) {
    if (typeof input.section_id !== "string" || !input.section_id.trim()) {
      throw new HttpError(400, "bad_section");
    }
    patch.section_id = input.section_id.trim();
  }
  return patch;
}

/** Map a Postgres unique-violation to the field-specific 409. */
function throwOnUnique(error: { code?: string; message?: string; details?: string }): never {
  const details = `${error.message ?? ""} ${error.details ?? ""}`;
  if (error.code === "23505") {
    if (/students_github_idx|github/i.test(details)) throw new HttpError(409, "github_taken");
    throw new HttpError(409, "email_exists");
  }
  throw new Error(error.message ?? "db_error");
}

// ---------------------------------------------------------------------------
// Writes: add / edit (incl. the admin-only GitHub change + section move).
// ---------------------------------------------------------------------------

export interface AddAccountInput {
  name?: unknown;
  email?: unknown;
  section_id?: unknown;
  github_username?: unknown;
}

/**
 * Add one student to a section (scope-enforced) and mint their access code.
 * Email/GitHub are optional (an emailless row is a debug-style student).
 * Returns the new row id + the RAW code (shown once so the admin can hand it
 * over; afterwards it is masked like everyone else's).
 */
export async function addAccount(
  scope: AdminScope,
  input: AddAccountInput
): Promise<{ id: string; code: string }> {
  const patch = cleanAccountPatch({
    name: input.name ?? "",
    email: input.email ?? null,
    github_username: input.github_username ?? null,
    section_id: input.section_id,
  });
  if (!patch.section_id) throw new HttpError(400, "bad_section");
  if (!(await canActOnSection(scope, patch.section_id))) {
    throw new HttpError(403, "forbidden");
  }

  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .insert({
      name: patch.name,
      email: patch.email,
      section_id: patch.section_id,
      github_username: patch.github_username,
      on_roster: true,
    })
    .select("id")
    .single();
  if (error) throwOnUnique(error);
  const id = String((data as { id: unknown }).id);
  const code = await ensurePersonalCode(id);
  return { id, code };
}

/**
 * Correct a student's name / email / GitHub username / section. Scope-guarded:
 * the student must be in the caller's scope; a SECTION MOVE additionally
 * requires the 'all' scope (moving between instructors is a super-admin call)
 * and a real target section within reach. GitHub changes happen ONLY here —
 * and an ACTUAL username change flips the student's provisioned ('invited')
 * cw_repos rows to 'error' ("… changed — re-provision") and best-effort
 * revokes the stale account's repo access (core/github repair).
 */
export async function updateAccount(
  scope: AdminScope,
  accountId: string,
  input: AccountPatchInput
): Promise<void> {
  const patch = cleanAccountPatch(input);
  if (Object.keys(patch).length === 0) return;
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  if (patch.section_id !== undefined) {
    if (scope !== SUPER_ADMIN) throw new HttpError(403, "forbidden");
    if (!(await canActOnSection(scope, patch.section_id))) {
      throw new HttpError(400, "bad_section");
    }
  }

  const db = getServiceClient();

  // Capture the pre-edit GitHub username so an actual change can trigger the
  // repo repair below (GitHub logins are case-insensitive — a case-only fix
  // is not a change).
  let oldGithub: string | null = null;
  if (patch.github_username !== undefined) {
    const { data, error } = await db
      .from("accounts")
      .select("github_username")
      .eq("id", accountId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    oldGithub = (data as { github_username: string | null } | null)?.github_username ?? null;
  }

  const { error } = await db.from("accounts").update(patch).eq("id", accountId);
  if (error) throwOnUnique(error);

  if (
    patch.github_username !== undefined &&
    oldGithub !== null &&
    (patch.github_username ?? "").toLowerCase() !== oldGithub.toLowerCase()
  ) {
    await repairReposForUsernameChange(accountId, oldGithub);
  }
}

// ---------------------------------------------------------------------------
// Codes: reveal (mint-if-missing) + re-mint.
// ---------------------------------------------------------------------------

/**
 * Reveal a student's access code (minting one if they somehow have none).
 * Scope-guarded; the raw code is returned to the ADMIN on an explicit click
 * only — the roster list itself never carries codes.
 */
export async function revealCode(scope: AdminScope, accountId: string): Promise<string> {
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  return ensurePersonalCode(accountId);
}

/**
 * RE-MINT: delete the student's code row and mint a fresh one. The old code
 * (and any session cookie carrying its id) stops working immediately —
 * resolveAccountById finds nothing. This is the "code leaked / student locked
 * out in phase 2" recovery path (plan §3: "Admin can always reveal/re-mint").
 */
export async function remintCode(scope: AdminScope, accountId: string): Promise<string> {
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  const db = getServiceClient();
  const { error } = await db.from("access_codes").delete().eq("account_id", accountId);
  if (error) throw new Error(error.message);
  return ensurePersonalCode(accountId);
}

// ---------------------------------------------------------------------------
// Enrollment lock toggle (plan §3 two-phase rules; §4 POST /api/admin/enrollment).
// ---------------------------------------------------------------------------

/** Flip a section's enrollment_open (phase 1 ↔ phase 2). Scope-enforced. */
export async function setEnrollmentOpen(
  scope: AdminScope,
  sectionId: string,
  open: boolean
): Promise<void> {
  if (!(await canActOnSection(scope, sectionId))) throw new HttpError(403, "forbidden");
  const db = getServiceClient();
  const { error } = await db
    .from("sections")
    .update({ enrollment_open: open })
    .eq("id", sectionId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Per-section CSV import (upsert semantics = scripts/import_roster.py):
// match by normalized email; update name + section authoritatively; mint a
// code for new students; on_roster=true for present, =false for section
// students absent from the file. Re-runnable. Report added/updated/skipped.
// ---------------------------------------------------------------------------

export interface ParsedRosterRow {
  line: number; // 1-based data-row number (header excluded)
  name: string;
  email: string;
  github_username: string | null;
}

export interface RosterCsvParse {
  rows: ParsedRosterRow[];
  skipped: { line: number; reason: string }[];
}

/** Minimal RFC-4180-ish line splitter (quotes + escaped quotes). */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

// Header candidates — kept in sync with scripts/import_roster.py.
const EMAIL_HEADERS = ["email", "usc email", "email address", "emailaddress", "e-mail"];
const NAME_HEADERS = ["name", "student name", "student", "full name"];
const FIRST_HEADERS = ["first name", "first", "firstname", "given name"];
const LAST_HEADERS = ["last name", "last", "lastname", "surname", "family name"];
const GITHUB_HEADERS = ["github", "github username", "github_username", "gh"];

function findCol(headers: string[], candidates: string[]): number {
  const low = headers.map((h) => h.trim().toLowerCase());
  for (const c of candidates) {
    const i = low.indexOf(c);
    if (i !== -1) return i;
  }
  return -1;
}

/**
 * Parse a roster CSV (header row REQUIRED — same flexible header detection as
 * scripts/import_roster.py: an email column plus a name column or first+last;
 * an optional GitHub column). Bad rows are reported, never silently dropped.
 * Throws HttpError(400, …) when the header itself is unusable.
 */
export function parseRosterCsv(csvText: string): RosterCsvParse {
  const lines = csvText
    .replace(/^﻿/, "")
    .split(/\r\n|\r|\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new HttpError(400, "csv_empty");

  const headers = splitCsvLine(lines[0]);
  const emailCol = findCol(headers, EMAIL_HEADERS);
  const nameCol = findCol(headers, NAME_HEADERS);
  const firstCol = findCol(headers, FIRST_HEADERS);
  const lastCol = findCol(headers, LAST_HEADERS);
  const githubCol = findCol(headers, GITHUB_HEADERS);
  if (emailCol === -1) throw new HttpError(400, "csv_no_email_column");
  if (nameCol === -1 && firstCol === -1 && lastCol === -1) {
    throw new HttpError(400, "csv_no_name_column");
  }

  const rows: ParsedRosterRow[] = [];
  const skipped: { line: number; reason: string }[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const email = normalizeEmail(cells[emailCol] ?? "");
    const name =
      nameCol !== -1
        ? (cells[nameCol] ?? "").trim()
        : [firstCol !== -1 ? cells[firstCol] : "", lastCol !== -1 ? cells[lastCol] : ""]
            .map((s) => (s ?? "").trim())
            .filter(Boolean)
            .join(" ");
    const ghRaw = githubCol !== -1 ? normalizeGithub(cells[githubCol] ?? "") : "";
    if (!email || !LOOSE_EMAIL_RE.test(email)) {
      skipped.push({ line: i, reason: "missing_or_bad_email" });
      continue;
    }
    if (seen.has(email)) {
      skipped.push({ line: i, reason: "duplicate_email_in_file" });
      continue;
    }
    if (ghRaw && !GH_RE.test(ghRaw)) {
      skipped.push({ line: i, reason: "bad_github" });
      continue;
    }
    seen.add(email);
    rows.push({ line: i, name: name || email, email, github_username: ghRaw || null });
  }
  return { rows, skipped };
}

export interface ImportPlan {
  toAdd: ParsedRosterRow[];
  toUpdate: { row: ParsedRosterRow; account_id: string }[];
  /** Section students (on_roster=true) absent from the file → on_roster=false. */
  toFlagAbsent: string[]; // student ids
}

export interface ExistingAccountLite {
  id: string;
  email: string | null; // already normalized in the DB
  section_id: string | null;
  on_roster: boolean;
}

/**
 * Pure upsert plan (import_roster.py semantics, scoped to ONE section):
 * - a file row matching an existing student BY EMAIL (anywhere) → update
 *   (name + section set authoritatively, on_roster=true);
 * - an unmatched row → add (+ code mint on apply);
 * - a student currently IN this section, on_roster=true, absent from the
 *   file → flag on_roster=false. Other sections are NEVER touched.
 */
export function buildImportPlan(
  rows: ParsedRosterRow[],
  existing: ExistingAccountLite[],
  sectionId: string
): ImportPlan {
  const byEmail = new Map<string, ExistingAccountLite>();
  for (const s of existing) {
    if (s.email) byEmail.set(s.email, s);
  }
  const toAdd: ParsedRosterRow[] = [];
  const toUpdate: { row: ParsedRosterRow; account_id: string }[] = [];
  const fileEmails = new Set(rows.map((r) => r.email));
  for (const row of rows) {
    const hit = byEmail.get(row.email);
    if (hit) toUpdate.push({ row, account_id: hit.id });
    else toAdd.push(row);
  }
  const toFlagAbsent = existing
    .filter(
      (s) =>
        s.section_id === sectionId &&
        s.on_roster &&
        (!s.email || !fileEmails.has(s.email))
    )
    .map((s) => s.id);
  return { toAdd, toUpdate, toFlagAbsent };
}

export interface ImportReport {
  added: number;
  updated: number;
  flagged_absent: number;
  skipped: { line: number; reason: string }[];
  codes_minted: number;
}

/**
 * Apply a per-section roster CSV (re-runnable). Scope-enforced on the target
 * section. GitHub from the file only FILLS a blank link — it never overwrites
 * an existing one (that stays an explicit per-student admin edit).
 */
export async function importRosterCsv(
  scope: AdminScope,
  sectionId: string,
  csvText: string
): Promise<ImportReport> {
  if (!(await canActOnSection(scope, sectionId))) throw new HttpError(403, "forbidden");
  const { rows, skipped } = parseRosterCsv(csvText);

  const db = getServiceClient();
  const { data: existingData, error } = await db
    .from("accounts")
    .select("id, email, section_id, on_roster");
  if (error) throw new Error(error.message);
  const existing = (existingData ?? []).map((s) => {
    const rec = s as Record<string, unknown>;
    return {
      id: String(rec.id),
      email: (rec.email as string | null) ?? null,
      section_id: (rec.section_id as string | null) ?? null,
      on_roster: (rec.on_roster as boolean | null) ?? true,
    };
  });

  const plan = buildImportPlan(rows, existing, sectionId);
  const report: ImportReport = {
    added: 0,
    updated: 0,
    flagged_absent: 0,
    skipped: [...skipped],
    codes_minted: 0,
  };

  for (const row of plan.toAdd) {
    const { data: created, error: iErr } = await db
      .from("accounts")
      .insert({
        name: row.name,
        email: row.email,
        section_id: sectionId,
        github_username: row.github_username,
        on_roster: true,
      })
      .select("id")
      .single();
    if (iErr || !created) {
      // Unique GitHub collision etc. — report the row, keep the batch going.
      report.skipped.push({ line: row.line, reason: "insert_failed" });
      continue;
    }
    await ensurePersonalCode(String((created as { id: unknown }).id));
    report.codes_minted += 1;
    report.added += 1;
  }

  for (const { row, account_id } of plan.toUpdate) {
    const patch: Record<string, unknown> = {
      name: row.name,
      section_id: sectionId,
      on_roster: true,
    };
    const { error: uErr } = await db.from("accounts").update(patch).eq("id", account_id);
    if (uErr) {
      report.skipped.push({ line: row.line, reason: "update_failed" });
      continue;
    }
    if (row.github_username) {
      // Fill-only: never clobber an existing link from a CSV.
      await db
        .from("accounts")
        .update({ github_username: row.github_username })
        .eq("id", account_id)
        .is("github_username", null);
    }
    await ensurePersonalCode(account_id); // idempotent; covers legacy code-less rows
    report.updated += 1;
  }

  if (plan.toFlagAbsent.length > 0) {
    const { error: fErr } = await db
      .from("accounts")
      .update({ on_roster: false })
      .in("id", plan.toFlagAbsent);
    if (fErr) throw new Error(fErr.message);
  }
  report.flagged_absent = plan.toFlagAbsent.length;
  return report;
}

// ---------------------------------------------------------------------------
// CSV export (pure renderer — the route supplies the composed rows).
// ---------------------------------------------------------------------------

/**
 * Render rows to CSV given an ordered column spec. Cells go through
 * core/csv.ts escapeCsv — RFC-4180 quoting PLUS the spreadsheet
 * formula-injection guard (student-controlled names/usernames reach the
 * instructor's Excel via this export).
 */
export function toCsv<T>(
  columns: { header: string; get: (row: T) => unknown }[],
  rows: T[]
): string {
  const header = columns.map((c) => c.header).join(",");
  const body = rows.map((r) => columns.map((c) => escapeCsv(c.get(r))).join(","));
  return [header, ...body].join("\n") + "\n";
}
