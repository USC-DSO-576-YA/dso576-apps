import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { type AccountIdentity } from "../core/identity";
import { canActOnSection, type AdminScope } from "../core/sections";
import {
  ONBOARDING_KIND,
  MODULE_SLUGS,
  provisionRepo,
  getRepo,
  type ProvisionableStudent,
  type RepoCoords,
} from "../core/github";

// hw/homework.ts (NEW, plan §4) — homework weeks, PER SECTION. A homework week
// IS a quiz number (1..13); the ACTIVE week for a student is their section's
// current quiz (identity.active_module_id → modules.quiz_number).
//
// hw_weeks is UI-OWNED data (plan §5b): rows are auto-created with defaults by
// ensureDefaultWeeks on first read / first admin visit — deliberately NO CSV
// seed — and edited only in the admin Homework tab (upsert / copy-to-sections).
// Weekly provisioning (§6a) runs per student through core/github so the button
// and the offline provision_week.py script write the SAME cw_repos rows.

/** Homework weeks mirror the 13 quizzes. */
export const WEEK_COUNT = 13;

export interface HomeworkWeek {
  section_id: string;
  quiz_number: number; // active week = section's current quiz
  repo_prefix: string; // "01-onboard", "02-trace", "03-frame"…
  repo_name: string; // `${prefix}-${uscUsername}` for THIS student
  repo_url: string | null; // GitHub link (from cw_repos; null until provisioned)
  template_repo: string | null; // null = manual/CLI week
  instructions_md: string;
  due_items: string[];
}

/** The raw hw_weeks row (admin grid shape — no per-student fields). */
export interface HomeworkWeekRow {
  section_id: string;
  quiz_number: number;
  repo_prefix: string;
  template_repo: string | null;
  instructions_md: string;
  due_items: string[];
  updated_at?: string;
}

const WEEK_COLUMNS =
  "section_id, quiz_number, repo_prefix, template_repo, instructions_md, due_items, updated_at";

/**
 * Default repo prefix for a week = the module slug (course_contents module
 * folder name), e.g. 1 → "01-onboard", 2 → "02-trace". Falls back to the
 * zero-padded number for any out-of-range week. Source: MODULE_SLUGS.
 */
export function defaultRepoPrefix(quizNumber: number): string {
  return MODULE_SLUGS[quizNumber] ?? String(quizNumber).padStart(2, "0");
}

/** Default instructions for a fresh week (markdown; edited in the admin UI). */
export function defaultInstructions(quizNumber: number): string {
  if (quizNumber === 1) {
    return [
      "Work through the [laptop setup guide](/setup) — it creates your",
      "`01-onboard` repo and walks you through your first clone, commit,",
      "and push.",
    ].join("\n");
  }
  return [
    "1. Clone your repo for this week (link above).",
    "2. Complete the exercises inside it.",
    "3. Commit and push your work before class.",
  ].join("\n");
}

function toWeekRow(r: Record<string, unknown>): HomeworkWeekRow {
  return {
    section_id: String(r.section_id),
    quiz_number: Number(r.quiz_number),
    repo_prefix: String(r.repo_prefix),
    template_repo: r.template_repo ? String(r.template_repo) : null,
    instructions_md: typeof r.instructions_md === "string" ? r.instructions_md : "",
    due_items: Array.isArray(r.due_items) ? (r.due_items as string[]).map(String) : [],
    updated_at: r.updated_at ? String(r.updated_at) : undefined,
  };
}

// ---------------------------------------------------------------------------
// ensureDefaultWeeks — idempotent init (plan §4 [R]).
// ---------------------------------------------------------------------------

/**
 * Make sure `sectionId` has an hw_weeks row for every quiz 1..13, creating any
 * missing ones with defaults (repo_prefix = the module slug, e.g. "01-onboard",
 * "02-trace"; default instructions; due_items ["Practice Quiz N"]).
 * Idempotent: existing rows — including admin edits — are NEVER touched; a
 * fully-initialized section does no writes. Called on first admin visit AND
 * first student read.
 */
export async function ensureDefaultWeeks(sectionId: string): Promise<void> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("hw_weeks")
    .select("quiz_number")
    .eq("section_id", sectionId);
  if (error) throw new Error(error.message);
  const have = new Set((data ?? []).map((r) => Number((r as { quiz_number: unknown }).quiz_number)));

  const missing: Record<string, unknown>[] = [];
  for (let n = 1; n <= WEEK_COUNT; n++) {
    if (have.has(n)) continue;
    missing.push({
      section_id: sectionId,
      quiz_number: n,
      repo_prefix: defaultRepoPrefix(n),
      template_repo: null,
      instructions_md: defaultInstructions(n),
      due_items: [`Practice Quiz ${n}`],
    });
  }
  if (missing.length === 0) return;

  // ignoreDuplicates: a concurrent first-read racing us must not clobber the
  // other insert (and must never overwrite an admin edit).
  const { error: insErr } = await db
    .from("hw_weeks")
    .upsert(missing, { onConflict: "section_id,quiz_number", ignoreDuplicates: true });
  if (insErr) throw new Error(insErr.message);
}

/** One section's full 13-week grid (defaults ensured first). Admin tab feed. */
export async function listWeeks(sectionId: string): Promise<HomeworkWeekRow[]> {
  await ensureDefaultWeeks(sectionId);
  const db = getServiceClient();
  const { data, error } = await db
    .from("hw_weeks")
    .select(WEEK_COLUMNS)
    .eq("section_id", sectionId)
    .order("quiz_number", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => toWeekRow(r as Record<string, unknown>));
}

async function getWeekRow(
  sectionId: string,
  quizNumber: number
): Promise<HomeworkWeekRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("hw_weeks")
    .select(WEEK_COLUMNS)
    .eq("section_id", sectionId)
    .eq("quiz_number", quizNumber)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toWeekRow(data as Record<string, unknown>) : null;
}

// ---------------------------------------------------------------------------
// getHomeworkForAccount — the /hw read.
// ---------------------------------------------------------------------------

/**
 * The ACTIVE homework week for a student: their section's current quiz
 * (identity.active_module_id → modules.quiz_number) joined to that section's
 * hw_weeks row, personalized with THEIR repo name and (when provisioned) the
 * cw_repos GitHub link.
 *
 * Edge states (plan §5d):
 * - no active module / no section / no hw_weeks row → null ("No homework
 *   posted yet" + calendar link on the page);
 * - not yet provisioned (no invited cw_repos row) → repo_url null (the page
 *   shows the expected name UNLINKED + a "repo not yet created" note);
 * - debug student (NULL email → no USC id) → placeholder repo name.
 */
export async function getHomeworkForAccount(
  identity: AccountIdentity
): Promise<HomeworkWeek | null> {
  if (!identity.active_module_id || !identity.section_id) return null;

  const db = getServiceClient();
  const { data: mod, error: mErr } = await db
    .from("modules")
    .select("id, quiz_number")
    .eq("id", identity.active_module_id)
    .maybeSingle();
  if (mErr) throw new Error(mErr.message);
  if (!mod) return null;
  const quizNumber = Number((mod as { quiz_number: unknown }).quiz_number);

  // First read initializes the section's weeks (idempotent, plan §4 [R]).
  await ensureDefaultWeeks(identity.section_id);
  const week = await getWeekRow(identity.section_id, quizNumber);
  if (!week) return null;

  // FERPA de-identification: the app stores no email, so no per-student USC id
  // is derived here. The per-student repo name is a placeholder until the GitHub
  // subsystem is reworked to shared per-week clone repos (plan §2.3, later wave).
  const repo_name = `${week.repo_prefix}-<your-usc-id>`;

  // The GitHub link comes from cw_repos (kind = the week's prefix) and stays
  // null until the repo is actually provisioned (status invited).
  let repo_url: string | null = null;
  const repo = await getRepo(identity.account_id, week.repo_prefix);
  if (repo && repo.status === "invited") repo_url = repo.repo_url;

  return {
    section_id: week.section_id,
    quiz_number: week.quiz_number,
    repo_prefix: week.repo_prefix,
    repo_name,
    repo_url,
    template_repo: week.template_repo,
    instructions_md: week.instructions_md,
    due_items: week.due_items,
  };
}

// ---------------------------------------------------------------------------
// Admin writes (scope-enforced FIRST — ps/ya touch only their sections).
// ---------------------------------------------------------------------------

async function assertScope(scope: AdminScope, sectionId: string): Promise<void> {
  if (!(await canActOnSection(scope, sectionId))) {
    throw new HttpError(403, "forbidden");
  }
}

function assertQuizNumber(quizNumber: number): void {
  if (!Number.isInteger(quizNumber) || quizNumber < 1 || quizNumber > WEEK_COUNT) {
    throw new HttpError(400, "bad_quiz_number");
  }
}

export interface HomeworkWeekPatch {
  repo_prefix?: string;
  template_repo?: string | null;
  instructions_md?: string;
  due_items?: string[];
}

/** Update one week's editable fields (admin grid). Scope enforced first. */
export async function upsertHomeworkWeek(
  scope: AdminScope,
  sectionId: string,
  quizNumber: number,
  patch: HomeworkWeekPatch
): Promise<void> {
  await assertScope(scope, sectionId);
  assertQuizNumber(quizNumber);
  await ensureDefaultWeeks(sectionId);

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof patch.repo_prefix === "string" && patch.repo_prefix.trim()) {
    update.repo_prefix = patch.repo_prefix.trim();
  }
  if ("template_repo" in patch) {
    const t = typeof patch.template_repo === "string" ? patch.template_repo.trim() : "";
    update.template_repo = t || null;
  }
  if (typeof patch.instructions_md === "string") {
    update.instructions_md = patch.instructions_md;
  }
  if (Array.isArray(patch.due_items)) {
    update.due_items = patch.due_items.map((d) => String(d).trim()).filter(Boolean);
  }

  const db = getServiceClient();
  const { error } = await db
    .from("hw_weeks")
    .update(update)
    .eq("section_id", sectionId)
    .eq("quiz_number", quizNumber);
  if (error) throw new Error(error.message);
}

/**
 * Copy one week's config (prefix, template, instructions, due items) from
 * `fromSection` to each of `toSections` — the "Copy to my other sections"
 * button. Scope is enforced on the SOURCE and every TARGET.
 */
export async function copyHomeworkWeek(
  scope: AdminScope,
  fromSection: string,
  toSections: string[],
  quizNumber: number
): Promise<void> {
  assertQuizNumber(quizNumber);
  await assertScope(scope, fromSection);
  const targets = toSections.filter((s) => s && s !== fromSection);
  for (const target of targets) await assertScope(scope, target);

  await ensureDefaultWeeks(fromSection);
  const source = await getWeekRow(fromSection, quizNumber);
  if (!source) throw new HttpError(404, "week_not_found");

  for (const target of targets) {
    await ensureDefaultWeeks(target);
    await upsertHomeworkWeek(scope, target, quizNumber, {
      repo_prefix: source.repo_prefix,
      template_repo: source.template_repo,
      instructions_md: source.instructions_md,
      due_items: source.due_items,
    });
  }
}

// ---------------------------------------------------------------------------
// provisionSectionWeek — the "Provision week NN" button (§6a, normal path).
// ---------------------------------------------------------------------------

export type ProvisionStatus = "pending" | "invited" | "error" | "skipped";

export interface StudentProvisionReport {
  account_id: string;
  name: string;
  email: string | null;
  status: ProvisionStatus;
  repo_full_name: string | null;
  repo_url: string | null;
  /** Clean machine code (no_github | not_provisionable | github_error | …). */
  error: string | null;
}

export interface BatchResult {
  section_id: string;
  quiz_number: number;
  repo_prefix: string;
  template_repo: string | null;
  total: number;
  invited: number;
  skipped: number;
  errors: number;
  /** Batch-level note (e.g. debug section skipped — no instructor → no org). */
  note: string | null;
  results: StudentProvisionReport[];
  /** False when a per-call `limit` left unprovisioned students unattempted. */
  done: boolean;
  /** Unprovisioned students NOT attempted this call (0 when done). */
  remaining: number;
}

interface SectionOrgRow {
  id: string;
  instructor_id: string | null;
}

function parseTemplate(full: string): RepoCoords | null {
  const [owner, repo] = full.split("/");
  if (!owner || !repo) return null;
  return { owner, repo };
}

/**
 * Provision the week's repo for students in the section, per student via
 * core/github.provisionRepo — the SAME writer the /setup week-1 path and the
 * offline provision_week.py power path use, so cw_repos rows are identical
 * regardless of who created them. Idempotent: a student whose repo is already
 * provisioned reports "skipped" (GitHub untouched); error rows are retried on
 * re-click (§6a "re-click covers stragglers").
 *
 * CHUNKED: `opts.limit` caps how many UNPROVISIONED students get a GitHub
 * round-trip in one call (each can cost ~4 API calls + backoff — a whole
 * section in one serverless invocation would 504 with partial work).
 * Already-invited students are detected from cw_repos in ONE read, report
 * "skipped", and never consume the limit. `done`/`remaining` let the admin
 * client loop until the section is fully provisioned. No limit = process all
 * (offline-script parity).
 *
 * Debug/shared sections (no instructor → no org) are skipped CLEANLY (plan
 * §5d): every student reports "skipped", nothing touches GitHub.
 *
 * Scope is enforced first: ps/ya may only provision their own sections.
 */
export async function provisionSectionWeek(
  scope: AdminScope,
  sectionId: string,
  quizNumber: number,
  opts: { limit?: number } = {}
): Promise<BatchResult> {
  await assertScope(scope, sectionId);
  assertQuizNumber(quizNumber);
  await ensureDefaultWeeks(sectionId);

  const week = await getWeekRow(sectionId, quizNumber);
  if (!week) throw new HttpError(404, "week_not_found");

  // The template: the week's own template_repo; week 1's default template
  // (GITHUB_TEMPLATE_REPO) applies when the prefix is the onboarding kind.
  // Any OTHER week without a template is a manual/CLI week — the button
  // refuses rather than stamping repos from the wrong template.
  let template: RepoCoords | undefined;
  if (week.template_repo) {
    const parsed = parseTemplate(week.template_repo);
    if (!parsed) throw new HttpError(400, "bad_template");
    template = parsed;
  } else if (week.repo_prefix !== ONBOARDING_KIND) {
    throw new HttpError(400, "no_template");
  }

  const db = getServiceClient();

  const { data: sectionData, error: sErr } = await db
    .from("sections")
    .select("id, instructor_id")
    .eq("id", sectionId)
    .maybeSingle();
  if (sErr) throw new Error(sErr.message);
  const section = sectionData as SectionOrgRow | null;
  if (!section) throw new HttpError(404, "section_not_found");

  const { data: accountData, error: stErr } = await db
    .from("accounts")
    .select("id, name, email, section_id, github_username, preview_owner")
    .eq("section_id", sectionId)
    .order("name", { ascending: true });
  if (stErr) throw new Error(stErr.message);
  // PREVIEW students are excluded from the batch entirely — they don't even
  // appear in the report (and provisionRepo would refuse them anyway).
  const students = ((accountData ?? []) as (ProvisionableStudent & {
    preview_owner?: string | null;
  })[]).filter((s) => (s.preview_owner ?? null) === null);

  const base: Omit<
    BatchResult,
    "results" | "total" | "invited" | "skipped" | "errors" | "note" | "done" | "remaining"
  > =
    {
      section_id: sectionId,
      quiz_number: quizNumber,
      repo_prefix: week.repo_prefix,
      template_repo: week.template_repo,
    };

  // Debug/shared section: no instructor → no provisioning org → skip cleanly.
  if (section.instructor_id === null) {
    const results: StudentProvisionReport[] = students.map((s) => ({
      account_id: s.id,
      name: s.name,
      email: s.email,
      status: "skipped",
      repo_full_name: null,
      repo_url: null,
      error: "no_instructor_org",
    }));
    return {
      ...base,
      total: results.length,
      invited: 0,
      skipped: results.length,
      errors: 0,
      note: "Debug section — no instructor, no GitHub org; nothing provisioned.",
      results,
      done: true,
      remaining: 0,
    };
  }

  // Already-invited rows for this week in ONE read: they report "skipped"
  // without a per-student provisionRepo round-trip and never eat the limit.
  const { data: repoData, error: rpErr } = await db
    .from("cw_repos")
    .select("student_id, repo_full_name, repo_url")
    .eq("kind", week.repo_prefix)
    .eq("status", "invited");
  if (rpErr) throw new Error(rpErr.message);
  const invitedRows = new Map(
    ((repoData ?? []) as { student_id: string; repo_full_name: string | null; repo_url: string | null }[]).map(
      (r) => [String(r.student_id), r]
    )
  );

  const limit = opts.limit ?? Infinity;
  let attempted = 0;
  let remaining = 0;
  const results: StudentProvisionReport[] = [];
  for (const student of students) {
    const prior = invitedRows.get(student.id);
    if (prior) {
      results.push({
        account_id: student.id,
        name: student.name,
        email: student.email,
        status: "skipped",
        repo_full_name: prior.repo_full_name,
        repo_url: prior.repo_url,
        error: null,
      });
      continue;
    }
    if (attempted >= limit) {
      remaining++; // unprovisioned but out of budget — the next call's work
      continue;
    }
    attempted++;
    const r = await provisionRepo(student, week.repo_prefix, template);
    results.push({
      account_id: student.id,
      name: student.name,
      email: student.email,
      status: r.skipped ? "skipped" : r.status,
      repo_full_name: r.repo_full_name,
      repo_url: r.repo_url,
      error: r.error ?? null,
    });
  }

  return {
    ...base,
    total: results.length,
    invited: results.filter((r) => r.status === "invited").length,
    skipped: results.filter((r) => r.status === "skipped").length,
    errors: results.filter((r) => r.status === "error").length,
    note: null,
    results,
    done: remaining === 0,
    remaining,
  };
}
