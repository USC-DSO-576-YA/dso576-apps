import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { type AccountIdentity } from "../core/identity";
import { canActOnSection, type AdminScope } from "../core/sections";

// hw/homework.ts (FERPA de-identification plan §2.3/§4.4) — homework weeks, PER
// SECTION. A homework week IS a quiz number (1..13); the ACTIVE week for a
// student is their section's current quiz (identity.active_module_id →
// modules.quiz_number).
//
// De-identification killed the per-student GitHub provisioning subsystem
// (cw_repos, core/github provisioning, repo_prefix). Each week now has ONE
// shared COURSE REPO (`hw_weeks.clone_repo`, an "owner/repo" string) that every
// student clones; /hw shows the clone command + a View-on-GitHub link + a
// Download-ZIP link. No per-student repo names, no provisioning status.
//
// hw_weeks is UI-OWNED data: rows are auto-created with defaults by
// ensureDefaultWeeks on first read / first admin visit — deliberately NO CSV
// seed — and edited only in the admin Homework tab (upsert / copy-to-sections).

/** Homework weeks mirror the 13 quizzes. */
export const WEEK_COUNT = 13;

/**
 * Canonical week slugs, 1-indexed by week / quiz number.
 *
 * SOURCE OF TRUTH: `../course_contents/modules/` (each `NN-slug` folder — the
 * finalized module list). A slug is ALSO the conventional course-repo name for
 * that week, so week N's repo is conventionally `<org>/<slug>` (e.g. week 3 →
 * `USC-DSO-576-PS/03-frame`). Keep this in sync with that directory. Weeks
 * 1–13 map to quizzes; week 14 (`14-rehearse`) has no quiz but is listed for
 * completeness. The pre-term setup test repo follows the same convention as
 * week 0: `pengshi-usc/00-setup` (content/site.ts SETUP_TEST_REPO).
 */
export const WEEK_SLUGS: Record<number, string> = {
  1: "01-onboard",
  2: "02-trace",
  3: "03-frame",
  4: "04-unpack",
  5: "05-encode",
  6: "06-analyze",
  7: "07-connect",
  8: "08-architect",
  9: "09-audit",
  10: "10-test",
  11: "11-prove",
  12: "12-refactor",
  13: "13-iterate",
  14: "14-rehearse",
};

/** The conventional slug (= conventional repo name) for a given week, or null. */
export function weekSlug(quizNumber: number): string | null {
  return WEEK_SLUGS[quizNumber] ?? null;
}

/** The clone/GitHub/ZIP links for a shared course repo (plan §2.3/§4.4). */
export interface RepoLinks {
  github_url: string; // https://github.com/<owner>/<repo>
  clone_url: string; // https://github.com/<owner>/<repo>.git
  zip_url: string; // …/archive/refs/heads/main.zip
}

/**
 * Derive the GitHub / clone / Download-ZIP links from a week's `clone_repo`
 * ("owner/repo"). This is the clone-URL helper that replaces core/github's
 * provisioning URL builders (plan §2.3 — a clone-URL helper moves into lib/hw).
 * Null for an empty/malformed value (the /hw page then shows no repo block).
 */
export function repoLinks(cloneRepo: string | null): RepoLinks | null {
  if (!cloneRepo) return null;
  const full = cloneRepo.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  const [owner, repo] = full.split("/");
  if (!owner || !repo) return null;
  const base = `https://github.com/${owner}/${repo}`;
  return {
    github_url: base,
    clone_url: `${base}.git`,
    zip_url: `${base}/archive/refs/heads/main.zip`,
  };
}

export interface HomeworkWeek {
  section_id: string;
  quiz_number: number; // active week = section's current quiz
  clone_repo: string | null; // shared per-week course repo ("owner/repo")
  links: RepoLinks | null; // github/clone/zip URLs (null until clone_repo set)
  gradescope_url: string | null; // canonical student-facing assignment URL
  instructions_md: string;
  due_items: string[];
}

/** The raw hw_weeks row (admin grid shape). */
export interface HomeworkWeekRow {
  section_id: string;
  quiz_number: number;
  clone_repo: string | null;
  gradescope_url: string | null;
  instructions_md: string;
  due_items: string[];
  updated_at?: string;
}

const WEEK_COLUMNS =
  "section_id, quiz_number, clone_repo, gradescope_url, instructions_md, due_items, updated_at";

/**
 * Turn any Gradescope assignment-page URL into the student-safe assignment
 * root. Instructors commonly copy `/outline/edit`; students should receive
 * only `/courses/:course/assignments/:assignment`. Null means blank or invalid.
 */
export function normalizeGradescopeUrl(raw: string | null): string | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname !== "www.gradescope.com" && parsed.hostname !== "gradescope.com") {
      return null;
    }
    const match = /^\/courses\/(\d+)\/assignments\/(\d+)(?:\/.*)?$/.exec(parsed.pathname);
    if (!match) return null;
    return `https://www.gradescope.com/courses/${match[1]}/assignments/${match[2]}`;
  } catch {
    return null;
  }
}

/** Default instructions for a fresh week (markdown; edited in the admin UI). */
export function defaultInstructions(quizNumber: number): string {
  if (quizNumber === 1) {
    return [
      "Work through the [laptop setup guide](/setup) first, then clone this",
      "week's course repo (above) and open it in VS Code.",
    ].join("\n");
  }
  return [
    "1. Clone (or pull) this week's course repo — link above.",
    "2. Complete the exercises inside it.",
    "3. Submit your weekly artifact on Brightspace before class.",
  ].join("\n");
}

function toWeekRow(r: Record<string, unknown>): HomeworkWeekRow {
  return {
    section_id: String(r.section_id),
    quiz_number: Number(r.quiz_number),
    clone_repo: r.clone_repo ? String(r.clone_repo) : null,
    gradescope_url: normalizeGradescopeUrl(
      typeof r.gradescope_url === "string" ? r.gradescope_url : null
    ),
    instructions_md: typeof r.instructions_md === "string" ? r.instructions_md : "",
    due_items: Array.isArray(r.due_items) ? (r.due_items as string[]).map(String) : [],
    updated_at: r.updated_at ? String(r.updated_at) : undefined,
  };
}

// ---------------------------------------------------------------------------
// ensureDefaultWeeks — idempotent init.
// ---------------------------------------------------------------------------

/**
 * Make sure `sectionId` has an hw_weeks row for every quiz 1..13, creating any
 * missing ones with defaults (clone_repo null until an instructor sets it,
 * default instructions, due_items ["Practice Quiz N"]). Idempotent: existing
 * rows — including admin edits — are NEVER touched. Called on first admin visit
 * AND first student read.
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
      clone_repo: null,
      gradescope_url: null,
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
 * hw_weeks row, with the shared course-repo links.
 *
 * Edge states: no active module / no section / no hw_weeks row → null ("No
 * homework posted yet" + calendar link on the page). A week with no clone_repo
 * set yet → links null (the page shows instructions + due items only).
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

  // First read initializes the section's weeks (idempotent).
  await ensureDefaultWeeks(identity.section_id);
  const week = await getWeekRow(identity.section_id, quizNumber);
  if (!week) return null;

  return {
    section_id: week.section_id,
    quiz_number: week.quiz_number,
    clone_repo: week.clone_repo,
    links: repoLinks(week.clone_repo),
    gradescope_url: week.gradescope_url,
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
  clone_repo?: string | null;
  gradescope_url?: string | null;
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
  if ("clone_repo" in patch) {
    const c = typeof patch.clone_repo === "string" ? patch.clone_repo.trim() : "";
    update.clone_repo = c || null;
  }
  if ("gradescope_url" in patch) {
    if (patch.gradescope_url !== null && typeof patch.gradescope_url !== "string") {
      throw new HttpError(400, "bad_gradescope_url");
    }
    const raw = typeof patch.gradescope_url === "string" ? patch.gradescope_url.trim() : "";
    const normalized = normalizeGradescopeUrl(raw);
    if (raw && !normalized) throw new HttpError(400, "bad_gradescope_url");
    update.gradescope_url = normalized;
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
 * Copy one week's config (clone repo, Gradescope link, instructions, due items) from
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
      clone_repo: source.clone_repo,
      gradescope_url: source.gradescope_url,
      instructions_md: source.instructions_md,
      due_items: source.due_items,
    });
  }
}
