import type { Choice } from "./types";

// The per-part-kind registry (2026-07 parts model). Everything genuinely
// kind-specific lives here, so a future seventh kind (ordering,
// numeric-with-tolerance, hotspot…) is ONE new entry plus UI components and a
// schema-enum addition — no student-data schema change. Design:
// development/log/2026-07-23-quiz-parts-model-plan.md §§3–5.
//
// PartKind itself is derived from the registry keys below; the authoring-side
// mirror is the kind enum in data/quiz.schema.json (pinned by test at
// switchover). Do NOT add speculative capabilities: a spec field exists only
// because a real bank shape exercises it today.
//
// Boundary rules (mirroring strip.ts's tier discipline):
//   * `PartConfig` is the student-safe shape stored in questions.parts. Key
//     material lives ONLY in `AnswerKey`/`PartKey` (questions.answer_key,
//     REVEAL_ONLY) — never inside a part config.
//   * `clientConfig(cfg)` takes config ONLY. The pre-commit path cannot name
//     key material; this is structural, not conventional (the v1 signature
//     `clientConfig(cfg, key)` was rejected in review).
//   * The rubric is not representable here at all — no type in this file has
//     a rubric field; it stays a separate NEVER_CLIENT column.
//
// This file must stay importable from client components: no node builtins.
// The canonical open-answers hash (sha256 via node:crypto) therefore lives in
// parts-server.ts next door.

// ---------------------------------------------------------------------------
// Part configs (student-safe; stored in questions.parts)
// ---------------------------------------------------------------------------

/** One table cell: given text, or a blank the student fills. */
export type TableCell = { text: string } | { blank: string };

export interface TableColumn {
  header: string;
  align?: "left" | "center" | "right";
}

export interface ChoicePartConfig {
  id: string;
  kind: "choice";
  prompt?: string;
  options: Choice[];
}

export interface MultiSelectPartConfig {
  id: string;
  kind: "multi_select";
  prompt?: string;
  options: Choice[];
  /** "choose exactly N"; null = "all that apply". */
  select_count: number | null;
}

export interface TablePartConfig {
  id: string;
  kind: "table";
  prompt?: string;
  columns: TableColumn[];
  rows: TableCell[][];
  /** Matching/adjudication option pool for blank cells (per-cell select). */
  pool?: string[];
}

export interface BlanksPartConfig {
  id: string;
  kind: "blanks";
  prompt?: string;
  /** Inline "{{b1}}" placeholders (exact syntax — the seeder lints variants). */
  template: string;
  /** Fence language for the template; undefined or "text" renders as prose. */
  language?: string;
}

export interface TextPartConfig {
  id: string;
  kind: "text";
  prompt?: string;
  /** Authored commit minimum (default DEFAULT_MIN_CHARS) — never derived. */
  min_chars?: number;
}

export interface CodePartConfig {
  id: string;
  kind: "code";
  prompt?: string;
  /** Runnable starter snippet (seeder ast-parses it). */
  starter?: string;
  /** Copyable input data, raw markdown. */
  inputs?: string;
  min_chars?: number;
}

export type PartConfig =
  | ChoicePartConfig
  | MultiSelectPartConfig
  | TablePartConfig
  | BlanksPartConfig
  | TextPartConfig
  | CodePartConfig;

/**
 * Student-safe mirror of PartConfig. The types coincide on purpose —
 * PartConfig itself must never carry key material; `clientConfig()` still
 * REBUILDS via per-field copy (allowlist) so seeder residue in a stored part
 * is dropped, and assertStudentSafeParts() hard-fails on it at serve time.
 */
export type ClientPartConfig = PartConfig;

// ---------------------------------------------------------------------------
// Answer keys (reveal-only; stored in questions.answer_key)
// ---------------------------------------------------------------------------

/**
 * Accepted value(s) for one blank. Strict by default — case-sensitive,
 * quote-preserving; only surrounding backticks are stripped and whitespace
 * trimmed/collapsed. Relaxations (`ci`, `strip_quotes`) are per-accept
 * opt-ins: this is a Python course, so `'abc'` ≠ `abc`, `True` ≠ `true`,
 * `6` ≠ `6.0` — global folding would mis-grade the value/type grids.
 */
export type Accept =
  | string
  | string[]
  | { equals: string[]; ci?: boolean; strip_quotes?: boolean };

interface PartKeyBase {
  /** Per-part walkthrough, reveal-only. */
  explanation?: string;
}

export type ChoicePartKey = PartKeyBase & {
  kind: "choice";
  correct: string;
  /** REQUIRED with full option coverage (seeder-enforced). */
  explanations: Record<string, string>;
};

export type MultiSelectPartKey = PartKeyBase & {
  kind: "multi_select";
  correct: string[];
  explanations: Record<string, string>;
};

export type CellsPartKey = PartKeyBase & {
  kind: "table" | "blanks";
  blanks: Record<string, Accept>;
};

export type OpenPartKey = PartKeyBase & {
  kind: "text" | "code";
  model_answer: string;
};

export type PartKey =
  | ChoicePartKey
  | MultiSelectPartKey
  | CellsPartKey
  | OpenPartKey;

export interface AnswerKey {
  parts: Record<string, PartKey>;
  /** Question-level closing walkthrough, reveal-only. */
  explanation?: string;
}

// ---------------------------------------------------------------------------
// Answers, grades, reveals
// ---------------------------------------------------------------------------

/**
 * Per-part student answer as stored in attempt_items.answers jsonb:
 * choice → option id · multi_select → option id[] ·
 * table/blanks → {blankId: value} · text/code → string.
 * Empty-cell convention: the client omits empty entries; a missing or
 * empty-string blankId is "unanswered" (grades incorrect, counts in the
 * pre-commit warning). Deterministic on both sides.
 */
export type PartAnswer = string | string[] | Record<string, string>;

/** Sync grade for an auto part; per-cell marks for table/blanks. */
export interface PartGrade {
  correct: boolean;
  cells?: Record<string, boolean>;
}

/** Post-commit per-part reveal payload (rendered from STORED grades). */
export interface PartReveal {
  kind: PartConfig["kind"];
  /** Auto kinds: the stored grade's verdict; open kinds: always null. */
  correct: boolean | null;
  /** table/blanks: per-cell ✓/✗ from the stored grade. */
  cells?: Record<string, boolean>;
  /** choice: the correct option id. */
  correct_option?: string;
  /** multi_select: the correct option id set. */
  correct_options?: string[];
  /** choice/multi_select: full-coverage per-option explanations. */
  option_explanations?: Record<string, string>;
  /** table/blanks: canonical expected value per blank (first alternate). */
  expected?: Record<string, string>;
  /** table with pool: pool entries assigned to no blank ("unused: …"). */
  unused_pool?: string[];
  /** text/code: the model answer. */
  model_answer?: string;
  /** Per-part walkthrough. */
  explanation: string | null;
}

/** Draft-save rejection reasons (the route maps these to 400 bodies). */
export type PartAnswerError =
  | "bad_shape" // wrong JSON shape / non-string leaves for the kind
  | "bad_option" // choice/multi_select id not in the part's options
  | "duplicate_option" // multi_select repeated id
  | "unknown_blank" // table/blanks key not a blank of this part
  | "oversize"; // value over the kind's size cap

export type ParsedPartAnswer<A extends PartAnswer = PartAnswer> =
  | { ok: true; answer: A | null } // null = cleared / effectively empty
  | { ok: false; error: PartAnswerError };

// ---------------------------------------------------------------------------
// Size caps + commit-gate constants
// ---------------------------------------------------------------------------

/** text/code answer cap (unbounded jsonb = DoS + LLM-cost amplification). */
export const TEXT_ANSWER_MAX_CHARS = 20_000;
/** Single table/blanks cell cap. */
export const CELL_ANSWER_MAX_CHARS = 500;
/** Default text/code commit minimum when the author sets no min_chars. */
export const DEFAULT_MIN_CHARS = 40;

// ---------------------------------------------------------------------------
// Auto-grade normalization (table/blanks cells)
// ---------------------------------------------------------------------------

/**
 * The strict normalization applied to BOTH sides of a cell comparison:
 * trim → collapse internal whitespace → strip one pair of surrounding
 * backticks. Nothing else — case and quotes are preserved (see Accept).
 */
export function normalizeCellAnswer(raw: string): string {
  let s = raw.trim().replace(/\s+/g, " ");
  if (s.length >= 2 && s.startsWith("`") && s.endsWith("`")) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/** Strip ONE pair of matching surrounding quotes (the strip_quotes opt-in). */
function stripSurroundingQuotes(s: string): string {
  if (
    s.length >= 2 &&
    ((s.startsWith("'") && s.endsWith("'")) ||
      (s.startsWith('"') && s.endsWith('"')))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function acceptAsObject(a: Accept): {
  equals: string[];
  ci?: boolean;
  strip_quotes?: boolean;
} {
  if (typeof a === "string") return { equals: [a] };
  if (Array.isArray(a)) return { equals: a };
  return a;
}

/**
 * Does a raw student cell value satisfy an Accept? Both sides are normalized
 * (so authors may write accepts with or without backticks); `ci` and
 * `strip_quotes` relax further, per accept only. An empty answer never
 * matches (empty-string accepts are seeder-rejected anyway).
 */
export function matchesAccept(rawAnswer: string, accept: Accept): boolean {
  const spec = acceptAsObject(accept);
  const answer = normalizeCellAnswer(rawAnswer);
  if (answer === "") return false;
  for (const alt of spec.equals) {
    let a = answer;
    let e = normalizeCellAnswer(alt);
    if (spec.strip_quotes) {
      a = stripSurroundingQuotes(a);
      e = stripSurroundingQuotes(e);
    }
    if (spec.ci) {
      a = a.toLowerCase();
      e = e.toLowerCase();
    }
    if (a === e) return true;
  }
  return false;
}

/** Display form of an Accept: its first (canonical) alternate. */
export function canonicalAccept(a: Accept): string {
  const spec = acceptAsObject(a);
  return spec.equals[0] ?? "";
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export interface PartKindSpec<
  C extends PartConfig = PartConfig,
  K extends PartKey = PartKey,
  A extends PartAnswer = PartAnswer
> {
  /** Human heading for downloads/exports (e.g. "Multiple choice"). */
  label: string;
  /** Validate + size-cap one part's draft value (§5 rejection matrix). */
  parseAnswer(raw: unknown, cfg: C): ParsedPartAnswer<A>;
  /**
   * Commit gate — soft-complete: is the part *attempted*? MUST stay in sync
   * with scripts/answered.py via fixtures/answered-fixtures.json (one source
   * of truth, two runners).
   */
  isAnswered(ans: A | null, cfg: C): boolean;
  /**
   * Sync server-side grade at commit. Present ⇔ auto-graded kind ("auto" is
   * derived from this — no redundant flag). Unanswered grades incorrect.
   */
  grade?(ans: A | null, key: K): PartGrade;
  /**
   * Pre-commit shaping: allowlist REBUILD of the student-safe config.
   * Deliberately CANNOT receive PartKey — keep it that way.
   */
  clientConfig(cfg: C): ClientPartConfig;
  /** Download/export markdown. No key given ⇒ no key material in output. */
  renderMd(cfg: C, key?: K, ans?: A): string;
  /** Post-commit reveal, rendered from the STORED grade (never re-graded). */
  reveal(cfg: C, key: K, graded: PartGrade | null): PartReveal;
}

// --- shared helpers --------------------------------------------------------

/** Exact placeholder syntax; spaced/single-brace variants are seeder-linted. */
const BLANK_PLACEHOLDER_RE = /\{\{([A-Za-z0-9_]+)\}\}/g;

function tableBlankIds(cfg: TablePartConfig): string[] {
  const ids: string[] = [];
  for (const row of cfg.rows) {
    for (const cell of row) {
      if ("blank" in cell) ids.push(cell.blank);
    }
  }
  return ids;
}

function templateBlankIds(cfg: BlanksPartConfig): string[] {
  return [...cfg.template.matchAll(BLANK_PLACEHOLDER_RE)].map((m) => m[1]);
}

/**
 * table/blanks draft: a partial {blankId: value} map. Empty/whitespace-only
 * values are dropped (the empty-cell convention: the client omits empties;
 * dropping here keeps stored state canonical for both graders).
 */
function parseCells(
  raw: unknown,
  blankIds: string[]
): ParsedPartAnswer<Record<string, string>> {
  if (raw === null || raw === undefined) return { ok: true, answer: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "bad_shape" };
  }
  const known = new Set(blankIds);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.has(k)) return { ok: false, error: "unknown_blank" };
    if (v === null) continue; // per-cell clear
    if (typeof v !== "string") return { ok: false, error: "bad_shape" };
    if (v.length > CELL_ANSWER_MAX_CHARS) return { ok: false, error: "oversize" };
    if (v.trim() === "") continue;
    out[k] = v;
  }
  return { ok: true, answer: Object.keys(out).length > 0 ? out : null };
}

/** ≥1 non-empty cell (missing or empty/whitespace value = unanswered). */
function cellsAnswered(ans: Record<string, string> | null): boolean {
  if (!ans) return false;
  return Object.values(ans).some((v) => typeof v === "string" && v.trim() !== "");
}

/** Per-cell grade over the KEY's blanks; part correct = every cell correct. */
function gradeCells(
  ans: Record<string, string> | null,
  key: CellsPartKey
): PartGrade {
  const cells: Record<string, boolean> = {};
  let correct = true;
  for (const [blankId, accept] of Object.entries(key.blanks)) {
    const hit = matchesAccept(ans?.[blankId] ?? "", accept);
    cells[blankId] = hit;
    if (!hit) correct = false;
  }
  return { correct, cells };
}

function expectedOf(key: CellsPartKey): Record<string, string> {
  const expected: Record<string, string> = {};
  for (const [blankId, accept] of Object.entries(key.blanks)) {
    expected[blankId] = canonicalAccept(accept);
  }
  return expected;
}

/** text/code draft: one bounded string; whitespace-only clears. */
function parseOpenText(raw: unknown): ParsedPartAnswer<string> {
  if (raw === null || raw === undefined) return { ok: true, answer: null };
  if (typeof raw !== "string") return { ok: false, error: "bad_shape" };
  if (raw.length > TEXT_ANSWER_MAX_CHARS) return { ok: false, error: "oversize" };
  if (raw.trim() === "") return { ok: true, answer: null };
  return { ok: true, answer: raw }; // stored verbatim — code indentation matters
}

/** The hard min_chars gate (trimmed length, so whitespace can't pad it). */
function openAnswered(
  ans: string | null,
  cfg: TextPartConfig | CodePartConfig
): boolean {
  const min = cfg.min_chars ?? DEFAULT_MIN_CHARS;
  return typeof ans === "string" && ans.trim().length >= min;
}

/** GFM cell-safe text. */
function mdCell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function fence(body: string, language = ""): string {
  return "```" + language + "\n" + body + "\n```";
}

// --- choice ----------------------------------------------------------------

const CHOICE: PartKindSpec<ChoicePartConfig, ChoicePartKey, string> = {
  label: "Multiple choice",
  parseAnswer: (raw, cfg) => {
    if (raw === null || raw === undefined) return { ok: true, answer: null };
    if (typeof raw !== "string") return { ok: false, error: "bad_shape" };
    const c = raw.trim();
    if (c === "") return { ok: true, answer: null };
    if (!cfg.options.some((o) => o.id === c)) {
      return { ok: false, error: "bad_option" };
    }
    return { ok: true, answer: c };
  },
  isAnswered: (ans) => typeof ans === "string" && ans.trim() !== "",
  grade: (ans, key) => ({ correct: ans === key.correct }),
  clientConfig: (cfg) => ({
    id: cfg.id,
    kind: "choice",
    ...(cfg.prompt !== undefined ? { prompt: cfg.prompt } : {}),
    options: cfg.options.map((o) => ({ id: o.id, text: o.text })),
  }),
  renderMd: (cfg, key, ans) => {
    const lines: string[] = [];
    if (cfg.prompt) lines.push(cfg.prompt, "");
    for (const o of cfg.options) {
      const marks: string[] = [];
      if (ans !== undefined && ans === o.id) marks.push("your answer");
      if (key && key.correct === o.id) marks.push("correct");
      lines.push(`- ${o.text}${marks.length > 0 ? ` _(${marks.join("; ")})_` : ""}`);
    }
    return lines.join("\n");
  },
  reveal: (cfg, key, graded) => ({
    kind: "choice",
    correct: graded ? graded.correct : null,
    correct_option: key.correct,
    option_explanations: key.explanations,
    explanation: key.explanation ?? null,
  }),
};

// --- multi_select ----------------------------------------------------------

const MULTI_SELECT: PartKindSpec<MultiSelectPartConfig, MultiSelectPartKey, string[]> = {
  label: "Select all that apply",
  parseAnswer: (raw, cfg) => {
    if (raw === null || raw === undefined) return { ok: true, answer: null };
    if (!Array.isArray(raw)) return { ok: false, error: "bad_shape" };
    const ids = new Set(cfg.options.map((o) => o.id));
    const seen = new Set<string>();
    for (const v of raw) {
      if (typeof v !== "string") return { ok: false, error: "bad_shape" };
      if (!ids.has(v)) return { ok: false, error: "bad_option" };
      if (seen.has(v)) return { ok: false, error: "duplicate_option" };
      seen.add(v);
    }
    // Unique ⊆ options ⇒ length ≤ |options| — the size cap comes for free.
    return { ok: true, answer: raw.length > 0 ? (raw as string[]) : null };
  },
  // Soft gate: ≥1 selected; missing picks grade wrong via set-equality below.
  isAnswered: (ans) => Array.isArray(ans) && ans.length >= 1,
  grade: (ans, key) => {
    const got = new Set(ans ?? []);
    const want = new Set(key.correct);
    return {
      correct: got.size === want.size && [...want].every((id) => got.has(id)),
    };
  },
  clientConfig: (cfg) => ({
    id: cfg.id,
    kind: "multi_select",
    ...(cfg.prompt !== undefined ? { prompt: cfg.prompt } : {}),
    options: cfg.options.map((o) => ({ id: o.id, text: o.text })),
    select_count: cfg.select_count,
  }),
  renderMd: (cfg, key, ans) => {
    const lines: string[] = [];
    if (cfg.prompt) lines.push(cfg.prompt, "");
    if (cfg.select_count !== null) lines.push(`_Choose ${cfg.select_count}._`, "");
    const chosen = new Set(ans ?? []);
    const correct = new Set(key?.correct ?? []);
    for (const o of cfg.options) {
      const marks: string[] = [];
      if (ans !== undefined && chosen.has(o.id)) marks.push("your answer");
      if (key && correct.has(o.id)) marks.push("correct");
      lines.push(`- ${o.text}${marks.length > 0 ? ` _(${marks.join("; ")})_` : ""}`);
    }
    return lines.join("\n");
  },
  reveal: (cfg, key, graded) => ({
    kind: "multi_select",
    correct: graded ? graded.correct : null,
    correct_options: [...key.correct],
    option_explanations: key.explanations,
    explanation: key.explanation ?? null,
  }),
};

// --- table -----------------------------------------------------------------

const TABLE: PartKindSpec<TablePartConfig, CellsPartKey, Record<string, string>> = {
  label: "Table",
  parseAnswer: (raw, cfg) => parseCells(raw, tableBlankIds(cfg)),
  // Soft gate: ≥1 cell filled — a student stuck on one cell of a 12-cell
  // trace must not be locked out of the reveal (the UI warns "N cells empty").
  isAnswered: (ans) => cellsAnswered(ans),
  grade: (ans, key) => gradeCells(ans, key),
  clientConfig: (cfg) => ({
    id: cfg.id,
    kind: "table",
    ...(cfg.prompt !== undefined ? { prompt: cfg.prompt } : {}),
    columns: cfg.columns.map((c) => ({
      header: c.header,
      ...(c.align !== undefined ? { align: c.align } : {}),
    })),
    rows: cfg.rows.map((row) =>
      row.map((cell) => ("text" in cell ? { text: cell.text } : { blank: cell.blank }))
    ),
    ...(cfg.pool !== undefined ? { pool: [...cfg.pool] } : {}),
  }),
  renderMd: (cfg, key, ans) => {
    const lines: string[] = [];
    if (cfg.prompt) lines.push(cfg.prompt, "");
    if (cfg.pool) lines.push(`_Options: ${cfg.pool.join(", ")}_`, "");
    lines.push(`| ${cfg.columns.map((c) => mdCell(c.header)).join(" | ")} |`);
    lines.push(
      `| ${cfg.columns
        .map((c) =>
          c.align === "right" ? "---:" : c.align === "center" ? ":---:" : "---"
        )
        .join(" | ")} |`
    );
    for (const row of cfg.rows) {
      const rendered = row.map((cell) => {
        if ("text" in cell) return mdCell(cell.text);
        const got = ans?.[cell.blank];
        const accept = key?.blanks[cell.blank];
        if (got !== undefined) {
          return accept !== undefined && !matchesAccept(got, accept)
            ? mdCell(`${got} (expected: ${canonicalAccept(accept)})`)
            : mdCell(got);
        }
        return accept !== undefined ? mdCell(canonicalAccept(accept)) : "\\_\\_\\_\\_";
      });
      lines.push(`| ${rendered.join(" | ")} |`);
    }
    return lines.join("\n");
  },
  reveal: (cfg, key, graded) => {
    const expected = expectedOf(key);
    const assigned = new Set(Object.values(expected));
    return {
      kind: "table",
      correct: graded ? graded.correct : null,
      ...(graded?.cells !== undefined ? { cells: graded.cells } : {}),
      expected,
      // Matching parts: each blank's accept is a single pool member
      // (seeder-enforced), so "unused" is derivable — pool − assigned.
      ...(cfg.pool !== undefined
        ? { unused_pool: cfg.pool.filter((p) => !assigned.has(p)) }
        : {}),
      explanation: key.explanation ?? null,
    };
  },
};

// --- blanks ----------------------------------------------------------------

const BLANKS: PartKindSpec<BlanksPartConfig, CellsPartKey, Record<string, string>> = {
  label: "Fill in the blanks",
  parseAnswer: (raw, cfg) => parseCells(raw, templateBlankIds(cfg)),
  isAnswered: (ans) => cellsAnswered(ans),
  grade: (ans, key) => gradeCells(ans, key),
  clientConfig: (cfg) => ({
    id: cfg.id,
    kind: "blanks",
    ...(cfg.prompt !== undefined ? { prompt: cfg.prompt } : {}),
    template: cfg.template,
    ...(cfg.language !== undefined ? { language: cfg.language } : {}),
  }),
  renderMd: (cfg, key, ans) => {
    const expected = key ? expectedOf(key) : {};
    const body = cfg.template.replace(BLANK_PLACEHOLDER_RE, (_m, id: string) => {
      const got = ans?.[id];
      if (got !== undefined) return got;
      return key ? expected[id] ?? "____" : "____";
    });
    const lines: string[] = [];
    if (cfg.prompt) lines.push(cfg.prompt, "");
    // language undefined or "text" = prose; anything else = fenced code.
    lines.push(
      cfg.language !== undefined && cfg.language !== "text"
        ? fence(body, cfg.language)
        : body
    );
    return lines.join("\n");
  },
  reveal: (cfg, key, graded) => ({
    kind: "blanks",
    correct: graded ? graded.correct : null,
    ...(graded?.cells !== undefined ? { cells: graded.cells } : {}),
    expected: expectedOf(key),
    explanation: key.explanation ?? null,
  }),
};

// --- text ------------------------------------------------------------------

const TEXT: PartKindSpec<TextPartConfig, OpenPartKey, string> = {
  label: "Short answer",
  parseAnswer: (raw) => parseOpenText(raw),
  isAnswered: (ans, cfg) => openAnswered(ans, cfg),
  // no grade — open kind; the async AI eval covers it.
  clientConfig: (cfg) => ({
    id: cfg.id,
    kind: "text",
    ...(cfg.prompt !== undefined ? { prompt: cfg.prompt } : {}),
    ...(cfg.min_chars !== undefined ? { min_chars: cfg.min_chars } : {}),
  }),
  renderMd: (cfg, key, ans) => {
    const lines: string[] = [];
    if (cfg.prompt) lines.push(cfg.prompt, "");
    if (ans !== undefined) lines.push(ans, "");
    if (key) lines.push("**Model answer:**", "", key.model_answer);
    return lines.join("\n").trimEnd();
  },
  reveal: (cfg, key) => ({
    kind: "text",
    correct: null,
    model_answer: key.model_answer,
    explanation: key.explanation ?? null,
  }),
};

// --- code ------------------------------------------------------------------

const CODE: PartKindSpec<CodePartConfig, OpenPartKey, string> = {
  label: "Coding",
  parseAnswer: (raw) => parseOpenText(raw),
  isAnswered: (ans, cfg) => openAnswered(ans, cfg),
  // no grade — open kind; the async AI eval covers it.
  clientConfig: (cfg) => ({
    id: cfg.id,
    kind: "code",
    ...(cfg.prompt !== undefined ? { prompt: cfg.prompt } : {}),
    ...(cfg.starter !== undefined ? { starter: cfg.starter } : {}),
    ...(cfg.inputs !== undefined ? { inputs: cfg.inputs } : {}),
    ...(cfg.min_chars !== undefined ? { min_chars: cfg.min_chars } : {}),
  }),
  renderMd: (cfg, key, ans) => {
    const lines: string[] = [];
    if (cfg.prompt) lines.push(cfg.prompt, "");
    if (cfg.inputs !== undefined) lines.push("**Inputs:**", "", cfg.inputs, "");
    if (ans !== undefined) lines.push(fence(ans, "python"), "");
    else if (cfg.starter !== undefined) lines.push(fence(cfg.starter, "python"), "");
    if (key) lines.push("**Model answer:**", "", fence(key.model_answer, "python"));
    return lines.join("\n").trimEnd();
  },
  reveal: (cfg, key) => ({
    kind: "code",
    correct: null,
    model_answer: key.model_answer,
    explanation: key.explanation ?? null,
  }),
};

// --- registry + lookups ----------------------------------------------------

/**
 * ONE entry per part kind. Keys define the PartKind union. (No `satisfies
 * Record<…, PartKindSpec>` pin here — the answer type parameter is invariant,
 * so no common supertype exists; each entry's explicit const annotation above
 * is what enforces the spec shape instead.)
 */
export const PART_KINDS = {
  choice: CHOICE,
  multi_select: MULTI_SELECT,
  table: TABLE,
  blanks: BLANKS,
  text: TEXT,
  code: CODE,
};

export type PartKind = keyof typeof PART_KINDS;

/** All known kind ids (sorted, for stable assertions/validation). */
export const PART_KIND_IDS = Object.keys(PART_KINDS).sort() as PartKind[];

/** Narrowing guard for untrusted jsonb strings (no DB check backs this up). */
export function isPartKind(k: string): k is PartKind {
  return Object.prototype.hasOwnProperty.call(PART_KINDS, k);
}

/**
 * Look up a spec from an untrusted string; throws on an unknown kind. The
 * cast erases the per-kind generics for dynamic dispatch — each spec still
 * type-checks internally against its own narrow config/key/answer, and
 * callers must pass the config/key belonging to the same part.
 */
export function partKindSpec(k: string): PartKindSpec {
  if (!isPartKind(k)) throw new Error(`unknown part kind "${k}"`);
  return PART_KINDS[k] as unknown as PartKindSpec;
}

// ---------------------------------------------------------------------------
// Derived question facets (no stored type column — parts are the truth)
// ---------------------------------------------------------------------------

/** Every part auto-grades ⇒ instant full feedback, never calls the LLM. */
export function isAutoOnly(parts: PartConfig[]): boolean {
  return parts.every((p) => partKindSpec(p.kind).grade !== undefined);
}

/** Any open (text/code) part ⇒ the async AI-eval pipeline runs at commit. */
export function hasAsyncEval(parts: PartConfig[]): boolean {
  return parts.some((p) => partKindSpec(p.kind).grade === undefined);
}

/** Any code part ⇒ the UI shows the Python editor treatment / coding pill. */
export function isCoding(parts: PartConfig[]): boolean {
  return parts.some((p) => p.kind === "code");
}

// ---------------------------------------------------------------------------
// Runtime guards (strip.ts tier discipline, parts edition)
// ---------------------------------------------------------------------------

/** Per-kind allowlists for the stored `parts` column (§5). kind first. */
const STUDENT_SAFE_PART_KEYS: Record<PartKind, readonly string[]> = {
  choice: ["id", "kind", "prompt", "options"],
  multi_select: ["id", "kind", "prompt", "options", "select_count"],
  table: ["id", "kind", "prompt", "columns", "rows", "pool"],
  blanks: ["id", "kind", "prompt", "template", "language"],
  text: ["id", "kind", "prompt", "min_chars"],
  code: ["id", "kind", "prompt", "starter", "inputs", "min_chars"],
};
const OPTION_KEYS = ["id", "text"] as const;
const COLUMN_KEYS = ["header", "align"] as const;
const CELL_KEYS = ["text", "blank"] as const;

function assertOnlyKeys(
  v: unknown,
  allowed: readonly string[],
  where: string
): asserts v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) {
    throw new Error(`${where} is not an object`);
  }
  for (const k of Object.keys(v)) {
    if (!allowed.includes(k)) {
      throw new Error(`unsafe key "${k}" in ${where} — not student-safe`);
    }
  }
}

function assertArray(v: unknown, where: string): asserts v is unknown[] {
  if (!Array.isArray(v)) throw new Error(`${where} is not an array`);
}

/**
 * App-side defense against SEEDER RESIDUE: the authoring format nests
 * `key`/`explanation` inside parts and the seeder splits them out — a seeder
 * bug must be caught at serve time, not shipped. Per-kind ALLOWLIST walk over
 * the stored `parts` column; throws on any unknown key at any level. Called
 * in toClientQuestion on every read (switchover task).
 */
export function assertStudentSafeParts(
  parts: unknown
): asserts parts is PartConfig[] {
  assertArray(parts, "parts");
  parts.forEach((part, i) => {
    const where = `parts[${i}]`;
    if (part === null || typeof part !== "object" || Array.isArray(part)) {
      throw new Error(`${where} is not an object`);
    }
    const rec = part as Record<string, unknown>;
    if (typeof rec.kind !== "string" || !isPartKind(rec.kind)) {
      throw new Error(`${where} has unknown kind "${String(rec.kind)}"`);
    }
    assertOnlyKeys(rec, STUDENT_SAFE_PART_KEYS[rec.kind], where);
    if ("options" in rec) {
      assertArray(rec.options, `${where}.options`);
      rec.options.forEach((o, j) =>
        assertOnlyKeys(o, OPTION_KEYS, `${where}.options[${j}]`)
      );
    }
    if ("columns" in rec) {
      assertArray(rec.columns, `${where}.columns`);
      rec.columns.forEach((c, j) =>
        assertOnlyKeys(c, COLUMN_KEYS, `${where}.columns[${j}]`)
      );
    }
    if ("rows" in rec) {
      assertArray(rec.rows, `${where}.rows`);
      rec.rows.forEach((row, r) => {
        assertArray(row, `${where}.rows[${r}]`);
        row.forEach((cell, c) =>
          assertOnlyKeys(cell, CELL_KEYS, `${where}.rows[${r}][${c}]`)
        );
      });
    }
  });
}

/**
 * Key names that may NEVER appear in a pre-commit payload, at any depth.
 * Seeder check 14 keeps author-chosen part/blank/option ids off this list
 * (they appear as map keys in answers/part_correct and would false-positive).
 */
export const PRE_COMMIT_BANNED_KEYS = [
  "answer_key",
  "key",
  "correct",
  "model_answer",
  "blanks",
  "accept",
  "explanation",
  "explanations",
  "rubric",
] as const;

/**
 * Defensive guard for items with `reveal === null`: assert the outbound
 * payload names no answer-key material at any depth. Cycle-safe, like
 * strip.ts's assertNoNeverClient (which stays the rubric's guard); wire this
 * next to it in the attempt/response/commit/evaluation/history/download
 * routes at switchover.
 */
export function assertNoAnswerKeyPreCommit(payload: unknown): void {
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if ((PRE_COMMIT_BANNED_KEYS as readonly string[]).includes(k)) {
        throw new Error(
          `answer-key field "${k}" leaked into a pre-commit payload`
        );
      }
      walk(val);
    }
  };
  walk(payload);
}
