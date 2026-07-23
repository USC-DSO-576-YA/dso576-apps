// Ported verbatim from in_class_work_app/web/src/lib/questions.ts (DB import re-pointed at lib/db).
// Question bank: pure validation + client-stripping + scoring, plus DB CRUD and
// JSON import/export. The pure functions (validate*, toClient*, scoreMcq) are
// unit-tested without a DB.

import { getServiceClient } from "../db";
import type {
  ClientField,
  QuestionField,
  QuestionImport,
  QuestionRow,
} from "./types";

const MINUTES_MIN = 1;
const MINUTES_MAX = 180;

export class QuestionValidationError extends Error {}

const SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/i;

// ---- Pure validation --------------------------------------------------------

/** Validate + normalize a single field. Throws QuestionValidationError. */
export function validateField(field: unknown, seen: Set<string>): QuestionField {
  if (!field || typeof field !== "object") throw new QuestionValidationError("field must be an object");
  const f = field as Record<string, unknown>;
  const id = typeof f.id === "string" ? f.id.trim() : "";
  if (!id) throw new QuestionValidationError("field.id is required");
  if (seen.has(id)) throw new QuestionValidationError(`duplicate field id "${id}"`);
  seen.add(id);
  const type =
    f.type === "mcq" ? "mcq" : f.type === "text" ? "text" : f.type === "code" ? "code" : null;
  if (!type) {
    throw new QuestionValidationError(`field "${id}" type must be "text", "mcq" or "code"`);
  }
  const label = typeof f.label === "string" ? f.label.trim() : "";
  if (!label) throw new QuestionValidationError(`field "${id}" needs a label`);
  const required = f.required === true;

  if (type === "text") {
    const size = f.size === "short" || f.size === "long" ? f.size : undefined;
    return { id, type, label, required, ...(size ? { size } : {}) };
  }

  // code — behaves like text (string answer); no choices, and `size` is
  // dropped: the editor auto-grows with the draft.
  if (type === "code") {
    return { id, type, label, required };
  }

  // mcq
  if (!Array.isArray(f.choices) || f.choices.length < 2) {
    throw new QuestionValidationError(`MCQ field "${id}" needs >=2 choices`);
  }
  const choiceIds = new Set<string>();
  const choices = f.choices.map((c) => {
    if (!c || typeof c !== "object") throw new QuestionValidationError("choice must be an object");
    const cc = c as Record<string, unknown>;
    const cid = typeof cc.id === "string" ? cc.id.trim() : "";
    const text = typeof cc.text === "string" ? cc.text : "";
    if (!cid) throw new QuestionValidationError(`MCQ "${id}" choice needs an id`);
    if (choiceIds.has(cid)) throw new QuestionValidationError(`MCQ "${id}" duplicate choice id "${cid}"`);
    choiceIds.add(cid);
    if (!text.trim()) throw new QuestionValidationError(`MCQ "${id}" choice "${cid}" needs text`);
    return { id: cid, text };
  });
  let correct_choice: string | undefined;
  if (f.correct_choice != null) {
    correct_choice = String(f.correct_choice);
    if (!choiceIds.has(correct_choice)) {
      throw new QuestionValidationError(`MCQ "${id}" correct_choice "${correct_choice}" is not a choice id`);
    }
  }
  return { id, type, label, required, choices, ...(correct_choice ? { correct_choice } : {}) };
}

/** Validate + normalize a question for import/create. Throws on invalid input. */
export function validateQuestionImport(q: unknown): QuestionImport {
  if (!q || typeof q !== "object") throw new QuestionValidationError("question must be an object");
  const o = q as Record<string, unknown>;
  const slug = typeof o.slug === "string" ? o.slug.trim() : "";
  if (!slug || !SLUG_RE.test(slug)) {
    throw new QuestionValidationError(`invalid slug "${slug}" (letters/digits/._- only)`);
  }
  const title = typeof o.title === "string" ? o.title.trim() : "";
  if (!title) throw new QuestionValidationError(`question "${slug}" needs a title`);
  const prompt = typeof o.prompt === "string" ? o.prompt : "";
  const inputs = typeof o.inputs === "string" && o.inputs.trim() ? o.inputs : null;
  if (!Array.isArray(o.fields) || o.fields.length < 1) {
    throw new QuestionValidationError(`question "${slug}" needs >=1 field`);
  }
  const seen = new Set<string>();
  const fields = o.fields.map((f) => validateField(f, seen));
  let default_minutes = 5;
  if (o.default_minutes != null) {
    const n = Number(o.default_minutes);
    if (!Number.isFinite(n) || n < MINUTES_MIN || n > MINUTES_MAX) {
      throw new QuestionValidationError(`question "${slug}" default_minutes must be ${MINUTES_MIN}-${MINUTES_MAX}`);
    }
    default_minutes = Math.round(n);
  }
  return { slug, title, prompt, inputs, fields, default_minutes };
}

/** Parse an import payload ({ questions: [...] } or a bare array). Rejects dup slugs. */
export function parseImportPayload(payload: unknown): QuestionImport[] {
  const arr = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as Record<string, unknown>).questions)
      ? ((payload as Record<string, unknown>).questions as unknown[])
      : null;
  if (!arr) throw new QuestionValidationError('expected an array or { "questions": [...] }');
  const slugs = new Set<string>();
  const out = arr.map(validateQuestionImport);
  for (const q of out) {
    if (slugs.has(q.slug)) throw new QuestionValidationError(`duplicate slug "${q.slug}" in import`);
    slugs.add(q.slug);
  }
  return out;
}

// ---- Client stripping (allow-list; never spread the raw field) --------------

export function toClientField(f: QuestionField): ClientField {
  return {
    id: f.id,
    type: f.type,
    label: f.label,
    required: f.required === true,
    size: f.type === "text" && (f.size === "short" || f.size === "long") ? f.size : null,
    choices: f.type === "mcq" ? (f.choices ?? []).map((c) => ({ id: c.id, text: c.text })) : null,
  };
}

export function toClientFields(fields: QuestionField[]): ClientField[] {
  return fields.map(toClientField);
}

// ---- MCQ auto-scoring (server-side; uses correct_choice) --------------------

export function scoreMcq(
  fields: QuestionField[],
  responses: Record<string, string>
): { correct: number; total: number } | null {
  const graded = fields.filter((f) => f.type === "mcq" && f.correct_choice);
  if (graded.length === 0) return null;
  let correct = 0;
  for (const f of graded) {
    if (responses[f.id] && responses[f.id] === f.correct_choice) correct += 1;
  }
  return { correct, total: graded.length };
}

// ---- DB CRUD ----------------------------------------------------------------

function rowToQuestion(r: Record<string, unknown>): QuestionRow {
  return {
    id: String(r.id),
    slug: String(r.slug),
    title: String(r.title),
    prompt: typeof r.prompt === "string" ? r.prompt : "",
    inputs: typeof r.inputs === "string" ? r.inputs : null,
    fields: (r.fields as QuestionField[]) ?? [],
    default_minutes: Number(r.default_minutes ?? 5),
    sort_order: Number(r.sort_order ?? 0),
    archived: r.archived === true,
    created_at: r.created_at ? String(r.created_at) : undefined,
    updated_at: r.updated_at ? String(r.updated_at) : undefined,
  };
}

export async function listQuestions(includeArchived = false): Promise<QuestionRow[]> {
  const db = getServiceClient();
  let q = db.from("icw_questions").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
  if (!includeArchived) q = q.eq("archived", false);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToQuestion);
}

export async function getQuestion(id: string): Promise<QuestionRow | null> {
  const db = getServiceClient();
  const { data, error } = await db.from("icw_questions").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToQuestion(data) : null;
}

export async function createQuestion(input: QuestionImport): Promise<QuestionRow> {
  const db = getServiceClient();
  const { data: maxRow } = await db
    .from("icw_questions")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? 0) + 1;
  const { data, error } = await db
    .from("icw_questions")
    .insert({
      slug: input.slug,
      title: input.title,
      prompt: input.prompt ?? "",
      inputs: input.inputs ?? null,
      fields: input.fields,
      default_minutes: input.default_minutes ?? 5,
      sort_order: nextOrder,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return rowToQuestion(data);
}

export async function updateQuestion(
  id: string,
  patch: Partial<QuestionImport> & { sort_order?: number; archived?: boolean }
): Promise<QuestionRow> {
  const db = getServiceClient();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const k of ["slug", "title", "prompt", "inputs", "fields", "default_minutes", "sort_order", "archived"] as const) {
    if (k in patch && (patch as Record<string, unknown>)[k] !== undefined) {
      update[k] = (patch as Record<string, unknown>)[k];
    }
  }
  const { data, error } = await db.from("icw_questions").update(update).eq("id", id).select("*").single();
  if (error) throw new Error(error.message);
  return rowToQuestion(data);
}

export async function archiveQuestion(id: string): Promise<void> {
  const db = getServiceClient();
  const { error } = await db
    .from("icw_questions")
    .update({ archived: true, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * Import questions by upserting on slug (update existing, insert new). When
 * `replaceAll` is set, questions absent from the payload are archived (never
 * deleted). Returns the count imported.
 */
export async function importQuestions(items: QuestionImport[], replaceAll: boolean): Promise<number> {
  const db = getServiceClient();
  const existing = await listQuestions(true);
  const bySlug = new Map(existing.map((q) => [q.slug, q]));
  let nextOrder = existing.reduce((m, q) => Math.max(m, q.sort_order), 0);

  for (const item of items) {
    const prev = bySlug.get(item.slug);
    if (prev) {
      await updateQuestion(prev.id, { ...item, archived: false });
    } else {
      nextOrder += 1;
      await db.from("icw_questions").insert({
        slug: item.slug,
        title: item.title,
        prompt: item.prompt ?? "",
        inputs: item.inputs ?? null,
        fields: item.fields,
        default_minutes: item.default_minutes ?? 5,
        sort_order: nextOrder,
      });
    }
  }

  if (replaceAll) {
    const importedSlugs = new Set(items.map((i) => i.slug));
    for (const q of existing) {
      if (!importedSlugs.has(q.slug) && !q.archived) await archiveQuestion(q.id);
    }
  }
  return items.length;
}

/** Export the current (non-archived) bank in the import JSON shape. */
export async function exportQuestions(): Promise<{ questions: QuestionImport[] }> {
  const rows = await listQuestions(false);
  return {
    questions: rows.map((r) => ({
      slug: r.slug,
      title: r.title,
      prompt: r.prompt,
      inputs: r.inputs,
      fields: r.fields,
      default_minutes: r.default_minutes,
    })),
  };
}
