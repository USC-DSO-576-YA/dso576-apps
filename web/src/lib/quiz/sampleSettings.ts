// Admin sample-quiz settings (SAMPLE_QUIZZES_PLAN.md "Admin control"): the
// per-module runtime knobs — sample_size_override / expected_samples, the
// app-owned modules columns re-seeding never clobbers — plus every derived
// quantity the Quizzes-tab card shows (S, samples supported, E_eff, R), all
// computed through the samples.ts helper (the single source of truth).
// Same shape as adminStatus.ts: a pure builder (buildSampleSettingsRow) that
// unit-tests without a DB, and thin DB-backed compositions the route calls.

import { getServiceClient } from "../db";
import { SUPER_ADMIN, type AdminScope } from "../core/sections";
import {
  effectiveExpected,
  requiredTotal,
  sampleSize,
  samplesSupported,
  type SampleSettings,
} from "./samples";

/** One module's settings + computed sizing, as the admin card displays it. */
export interface SampleSettingsRow {
  module_id: string;
  quiz_number: number;
  /** Owner-prefixed slug (202620) — the unambiguous name of THIS variant. With
   *  per-instructor banks the quiz number alone no longer identifies a row. */
  slug: string;
  /** Owning instructor. */
  instructor_id: string | null;
  label: string;
  /** Seeder-owned Σ draws — the seed's per-sample size (the default S). */
  required_count: number;
  /** Admin override for S; null = use the seed's required_count. */
  sample_size_override: number | null;
  /** How many samples count for participation. */
  expected_samples: number;
  /** Questions rows for the module — the full pool. */
  pool_size: number;
  // Derived via samples.ts:
  /** S = sample_size_override ?? required_count. */
  sample_size: number;
  /** ceil(pool_size / S) — how many samples the pool can populate at all. */
  samples_supported: number;
  /** E_eff = min(expected_samples, samples_supported). */
  effective_expected: number;
  /** R = min(S × expected_samples, pool_size) — the participation target. */
  required_total: number;
}

/** The modules columns the card reads/writes. */
export interface ModuleSettingsRecord {
  id: string;
  quiz_number: number;
  slug: string;
  instructor_id: string | null;
  label: string;
  required_count: number;
  sample_size_override: number | null;
  expected_samples: number;
}

const SETTINGS_COLUMNS =
  "id, quiz_number, slug, instructor_id, label, required_count, sample_size_override, expected_samples";

/** Pure: compose one displayed row from a module's settings + its pool count. */
export function buildSampleSettingsRow(
  mod: ModuleSettingsRecord,
  poolSize: number
): SampleSettingsRow {
  const s: SampleSettings = {
    required_count: mod.required_count,
    sample_size_override: mod.sample_size_override,
    expected_samples: mod.expected_samples,
  };
  return {
    module_id: mod.id,
    quiz_number: mod.quiz_number,
    slug: mod.slug,
    instructor_id: mod.instructor_id ?? null,
    label: mod.label,
    required_count: mod.required_count,
    sample_size_override: mod.sample_size_override,
    expected_samples: mod.expected_samples,
    pool_size: poolSize,
    sample_size: sampleSize(s),
    samples_supported: samplesSupported(s, poolSize),
    effective_expected: effectiveExpected(s, poolSize),
    required_total: requiredTotal(s, poolSize),
  };
}

/** Pool size for one module: a head-count of its ACTIVE questions rows
 *  (no payload; retired rows — 202617 — are out of the dealable pool). */
async function poolSizeFor(moduleId: string): Promise<number> {
  const db = getServiceClient();
  const { count, error } = await db
    .from("questions")
    .select("id", { count: "exact", head: true })
    .eq("module_id", moduleId)
    .is("retired_on", null);
  if (error) throw error;
  return count ?? 0;
}

/**
 * The in-scope modules' settings rows, ordered by owner then quiz_number.
 *
 * SCOPED BY OWNER since 202618/202620. This used to be a deliberately GLOBAL
 * knob ("modules aren't section-keyed, so any admin scope may adjust it") —
 * defensible while one module served the whole course. With per-instructor
 * banks it is not: an unscoped list would show both instructors' variants
 * interleaved under the same quiz numbers, and an unscoped write would let one
 * instructor retune the other's sample ladder. Super-admin still sees all.
 */
export async function listSampleSettings(
  scope: AdminScope = SUPER_ADMIN
): Promise<SampleSettingsRow[]> {
  const db = getServiceClient();
  let q = db.from("modules").select(SETTINGS_COLUMNS);
  if (scope !== SUPER_ADMIN) q = q.eq("instructor_id", scope);
  const { data, error } = await q
    .order("instructor_id", { ascending: true })
    .order("quiz_number", { ascending: true });
  if (error) throw error;
  const mods = (data ?? []) as unknown as ModuleSettingsRecord[];
  return Promise.all(
    mods.map(async (m) => buildSampleSettingsRow(m, await poolSizeFor(m.id)))
  );
}

/**
 * Update one module's knobs and return the refreshed computed row (same shape
 * as listSampleSettings rows). Null when the module doesn't exist — the UPDATE
 * matched nothing, so existence is checked and written in one round trip.
 * Range validation (E 1..50, override 1..200) is the route's job; the DB's
 * `> 0` checks are the backstop.
 */
export async function updateSampleSettings(
  moduleId: string,
  settings: { sample_size_override: number | null; expected_samples: number },
  scope: AdminScope = SUPER_ADMIN
): Promise<SampleSettingsRow | null> {
  const db = getServiceClient();
  // The owner predicate rides INSIDE the UPDATE, so an out-of-scope module
  // matches zero rows and reads back as "unknown module" — one round trip, and
  // no window between an ownership check and the write.
  let u = db
    .from("modules")
    .update({
      sample_size_override: settings.sample_size_override,
      expected_samples: settings.expected_samples,
    })
    .eq("id", moduleId);
  if (scope !== SUPER_ADMIN) u = u.eq("instructor_id", scope);
  const { data, error } = await u.select(SETTINGS_COLUMNS).maybeSingle();
  if (error) throw error;
  if (!data) return null; // unknown module — nothing updated
  const mod = data as unknown as ModuleSettingsRecord;
  return buildSampleSettingsRow(mod, await poolSizeFor(moduleId));
}
