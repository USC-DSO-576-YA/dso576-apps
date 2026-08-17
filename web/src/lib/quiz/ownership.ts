import { getServiceClient } from "../db";
import {
  DEFAULT_CONTENT_OWNER,
  isInstructorId,
  type InstructorId,
} from "../core/instructors";

// Per-instructor quiz variants (migrations 202618_module_ownership +
// 202620_prefix_module_slugs).
//
// EVERY `modules` row is owned by an instructor and its slug carries the
// matching prefix — `ps-quiz-05`, `ya-quiz-05`. There is no unowned "shared"
// tier, so no row is ever ambiguous about whose it is. quiz_number is unique PER
// OWNER (modules_owner_quiz_uniq), so "Quiz 5" exists once per instructor.
//
// THE RESOLUTION RULE, in one place: a section prefers the module owned by ITS
// instructor, and falls back to DEFAULT_CONTENT_OWNER's variant when that
// instructor has authored none for the number. That fallback is what makes
// rollout incremental and safe: an instructor can author quizzes 1–2 and inherit
// 3–13 without a blank week at class time ("use mine if desired, but default to
// hers"). Callers surface the `tier` so a fallback is VISIBLE, never silent.
//
// Everything that turns a quiz NUMBER into a modules row goes through here.
// Resolving by module ID never needs this file (the id already names one row).

/** The instructor a lookup is being made FOR. Null only where a section has no
 *  instructor (no such row lives today; the column stays nullable). Modules
 *  themselves are always owned. */
export type ModuleOwner = InstructorId | null;

/** Which tier a resolved module came from. "default" means we fell back to
 *  DEFAULT_CONTENT_OWNER's variant because this instructor has none. */
export type ModuleTier = "owned" | "default";

export interface ResolvedModule {
  id: string;
  quiz_number: number;
  /** Always owner-prefixed, e.g. "ya-quiz-05" — the module's unambiguous name. */
  slug: string;
  label: string;
  /** The OWNING instructor (never null since 202620). */
  instructor_id: InstructorId;
  /** "owned" = this instructor's own variant; "default" = fell back to
   *  DEFAULT_CONTENT_OWNER's. */
  tier: ModuleTier;
}

const RESOLVE_COLUMNS = "id, quiz_number, slug, label, instructor_id";

interface ModuleCandidate {
  id: string;
  quiz_number: number;
  slug: string;
  label: string;
  instructor_id: string | null;
}

/**
 * Pick the winner from the (at most two) candidate rows for a quiz number: the
 * requesting instructor's own variant beats DEFAULT_CONTENT_OWNER's. PURE — the
 * DB read is the caller's, so the precedence rule is unit-testable without a
 * database.
 *
 * A row with a null/unknown owner cannot win: since 202620 modules.instructor_id
 * is NOT NULL, such a row would be corrupt, and silently serving it is worse
 * than resolving to nothing.
 */
export function pickOwnedOverDefault(
  candidates: ModuleCandidate[],
  owner: ModuleOwner
): ResolvedModule | null {
  const valid = candidates.filter(
    (c): c is ModuleCandidate & { instructor_id: InstructorId } =>
      typeof c.instructor_id === "string" && isInstructorId(c.instructor_id)
  );
  const owned = owner ? valid.find((c) => c.instructor_id === owner) : undefined;
  const fallback = valid.find((c) => c.instructor_id === DEFAULT_CONTENT_OWNER);
  const hit = owned ?? fallback;
  if (!hit) return null;
  return {
    id: hit.id,
    quiz_number: hit.quiz_number,
    slug: hit.slug,
    label: hit.label,
    instructor_id: hit.instructor_id,
    tier: hit.instructor_id === owner ? "owned" : "default",
  };
}

/**
 * Resolve the module a given instructor should serve for `quizNumber` — their
 * own variant if it exists, else DEFAULT_CONTENT_OWNER's. Null when neither
 * exists (an unseeded quiz number).
 *
 * One indexed read: the `.or` fetches both candidate tiers at once
 * (modules_owner_quiz_uniq caps it at two rows), then pickOwnedOverDefault
 * decides. `owner` is a validated InstructorId union, so interpolating it into
 * the PostgREST `or` expression cannot inject — the guard below is belt-and-
 * braces against a future caller passing an unvalidated string.
 */
export async function resolveModuleForQuiz(
  quizNumber: number,
  owner: ModuleOwner
): Promise<ResolvedModule | null> {
  if (owner !== null && !isInstructorId(owner)) {
    throw new Error(`resolveModuleForQuiz: invalid owner ${JSON.stringify(owner)}`);
  }
  const tiers =
    owner && owner !== DEFAULT_CONTENT_OWNER
      ? `instructor_id.eq.${owner},instructor_id.eq.${DEFAULT_CONTENT_OWNER}`
      : `instructor_id.eq.${DEFAULT_CONTENT_OWNER}`;
  const db = getServiceClient();
  const { data, error } = await db
    .from("modules")
    .select(RESOLVE_COLUMNS)
    .eq("quiz_number", quizNumber)
    .or(tiers);
  if (error) throw error;
  return pickOwnedOverDefault((data ?? []) as unknown as ModuleCandidate[], owner);
}

/**
 * The instructor whose LLM budget an ATTEMPT's feedback should bill: the
 * instructor of the section the attempt's account belongs to. Null when
 * anything on the chain is missing (unknown attempt, section-less account,
 * instructor-less section) — callers then fall back to the shared key, so a
 * gap here degrades billing attribution and never blocks a grade.
 *
 * One nested read (attempt -> account -> section). Called only on a real
 * eval_cache MISS, i.e. immediately before an OpenRouter call, so it never
 * costs anything on the cached path.
 */
export async function ownerForAttempt(attemptId: string): Promise<ModuleOwner> {
  // NEVER THROWS, deliberately. This runs inside evaluateItem's try block, so a
  // throw here would be caught and stored as a FAILED EVAL — a student would
  // lose their feedback because we could not decide whose budget to bill. That
  // trade is always wrong: on any error we log and return null, which bills the
  // shared key and lets the grade proceed.
  try {
    const db = getServiceClient();
    const { data, error } = await db
      .from("attempts")
      .select("accounts(sections(instructor_id))")
      .eq("id", attemptId)
      .maybeSingle();
    if (error) throw error;
    // supabase-js returns an embedded to-one relation as an object (or null);
    // tolerate the array form some client/PostgREST versions emit.
    const first = <T,>(v: T | T[] | null | undefined): T | null =>
      Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    const account = first(
      (data as { accounts?: unknown } | null)?.accounts as
        | { sections?: unknown }
        | { sections?: unknown }[]
        | null
        | undefined
    );
    const section = first(
      account?.sections as
        | { instructor_id?: string | null }
        | { instructor_id?: string | null }[]
        | null
        | undefined
    );
    const id = section?.instructor_id ?? null;
    return id && isInstructorId(id) ? id : null;
  } catch (e) {
    console.error(
      `[ownership] ownerForAttempt(${attemptId}) failed; billing the shared key:`,
      e
    );
    return null;
  }
}

/**
 * The owner a SECTION resolves its quizzes against — its instructor, or null
 * for a shared/instructor-less section (none exist live; the old 'debug'
 * section was deleted, but the column stays nullable so this stays honest).
 */
export async function ownerForSection(sectionId: string): Promise<ModuleOwner> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("sections")
    .select("instructor_id")
    .eq("id", sectionId)
    .maybeSingle();
  if (error) throw error;
  const id = (data as { instructor_id: string | null } | null)?.instructor_id ?? null;
  return id && isInstructorId(id) ? id : null;
}
