import {
  partKindSpec,
  type ClientPartConfig,
  type PartAnswer,
  type PartKey,
  type PartReveal,
} from "./parts";
import { sampleIndexOf } from "./samples";
import type { ClientItem } from "./types";

// Server-side Markdown builder for the student "download everything" (parts
// model). This DOES include correct/model answers + explanations + the AI
// evaluation — but ONLY for committed items, and built from ClientItem.reveal,
// so the rubric (never part of a reveal) cannot appear. Per-part rendering goes
// through the registry's renderMd seam (no hand-rolled kind switch); the key
// each part renders with is RECONSTRUCTED from its reveal payload — exactly the
// material a committed item already exposes, nothing more. Pure: caller
// supplies the date.

export interface DownloadInput {
  /** The account's public pseudonymous HANDLE (never a real name — plan §2.6). */
  handle: string;
  moduleSlug: string;
  moduleLabel: string;
  quizNumber: number;
  dateISO: string;
  items: ClientItem[]; // already client-safe; only committed items are rendered
  // When true, the student's own answers are wrapped in explicit
  // <YOUR_ANSWER>…</YOUR_ANSWER> markers (admin export / effort-checking). The
  // student-facing download leaves this false so its bytes are unchanged.
  markAnswers?: boolean;
  /** S — questions per sample quiz (ClientModule.sample_size). When provided
   *  (> 0), the doc groups items under "## Sample quiz k" headers with
   *  "Sample k · Qj" numbering (SAMPLE_QUIZZES_PLAN.md, "Student UI");
   *  callers that don't pass it get the flat legacy numbering. */
  sampleSize?: number;
}

/** Rebuild a PartKey from a committed item's reveal payload (same material). */
function partKeyFromReveal(
  kind: ClientPartConfig["kind"],
  r: PartReveal
): PartKey | undefined {
  const explanation = r.explanation !== null ? { explanation: r.explanation } : {};
  switch (kind) {
    case "choice":
      if (r.correct_option === undefined) return undefined;
      return {
        kind,
        correct: r.correct_option,
        explanations: r.option_explanations ?? {},
        ...explanation,
      };
    case "multi_select":
      if (r.correct_options === undefined) return undefined;
      return {
        kind,
        correct: r.correct_options,
        explanations: r.option_explanations ?? {},
        ...explanation,
      };
    case "table":
    case "blanks":
      if (r.expected === undefined) return undefined;
      return { kind, blanks: r.expected, ...explanation };
    case "text":
    case "code":
      if (r.model_answer === undefined) return undefined;
      return { kind, model_answer: r.model_answer, ...explanation };
  }
}

/** Plain-text rendering of one stored answer (the <YOUR_ANSWER> body). */
function renderAnswerText(cfg: ClientPartConfig, ans: PartAnswer | undefined): string {
  if (ans === undefined || ans === null) return "(not answered)";
  switch (cfg.kind) {
    case "choice": {
      const opt = cfg.options.find((o) => o.id === ans);
      return opt ? `(${opt.id}) ${opt.text}` : String(ans);
    }
    case "multi_select": {
      const ids = Array.isArray(ans) ? ans : [];
      if (ids.length === 0) return "(not answered)";
      return ids
        .map((id) => {
          const o = cfg.options.find((x) => x.id === id);
          return o ? `(${o.id}) ${o.text}` : id;
        })
        .join("\n");
    }
    case "table":
    case "blanks": {
      const map = typeof ans === "object" && !Array.isArray(ans) ? ans : {};
      const entries = Object.entries(map);
      if (entries.length === 0) return "(not answered)";
      return entries.map(([blankId, v]) => `${blankId}: ${v}`).join("\n");
    }
    default:
      return typeof ans === "string" && ans.trim() !== "" ? ans : "(not answered)";
  }
}

/** Heading label for an item: single-part items wear their kind's label. */
function itemLabel(parts: ClientPartConfig[]): string {
  if (parts.length === 1) return partKindSpec(parts[0].kind).label;
  return "Multi-part";
}

/**
 * One committed item as a Markdown block. Exported for the review cache. When
 * `markAnswers` is true the student's answers are additionally wrapped in
 * explicit <YOUR_ANSWER>…</YOUR_ANSWER> markers for easy programmatic parsing.
 */
export function renderRevealItem(item: ClientItem, n: number, markAnswers = false): string {
  const q = item.question;
  const r = item.reveal;
  const lines: string[] = [];
  lines.push(`### ${n}. ${q.title} (${itemLabel(q.parts)})`);
  lines.push("");
  lines.push(q.prompt);
  lines.push("");

  for (const cfg of q.parts) {
    const spec = partKindSpec(cfg.kind);
    const partReveal = r?.parts[cfg.id];
    const key = partReveal ? partKeyFromReveal(cfg.kind, partReveal) : undefined;
    const ans = item.answers[cfg.id];
    if (q.parts.length > 1) {
      lines.push(`**Part ${cfg.id} — ${spec.label}**`);
      lines.push("");
    }
    // The registry's per-kind markdown seam; no key given ⇒ no key material.
    lines.push(spec.renderMd(cfg, key, ans));
    lines.push("");
    if (partReveal && partReveal.correct !== null) {
      lines.push(partReveal.correct ? "_Part verdict: correct ✅_" : "_Part verdict: incorrect ❌_");
      lines.push("");
    }
    if (partReveal?.explanation) {
      lines.push(`**Why:** ${partReveal.explanation}`);
      lines.push("");
    }
  }

  if (markAnswers) {
    lines.push("**Your answers:**");
    lines.push("");
    lines.push("<YOUR_ANSWER>");
    for (const cfg of q.parts) {
      if (q.parts.length > 1) lines.push(`[part ${cfg.id}]`);
      lines.push(renderAnswerText(cfg, item.answers[cfg.id]));
    }
    lines.push("</YOUR_ANSWER>");
    lines.push("");
  }

  if (r && r.auto_parts_total > 0) {
    lines.push(
      `**Auto-graded parts:** ${r.auto_parts_correct}/${r.auto_parts_total} correct`
    );
    lines.push("");
  }
  if (r?.ai_evaluation?.feedback_markdown) {
    lines.push(`**AI feedback:** ${r.ai_evaluation.feedback_markdown}`);
    lines.push("");
  }
  if (r?.explanation) {
    lines.push(`**Walkthrough:** ${r.explanation}`);
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Build the full Markdown doc. An optional `cache` (question_id -> a pre-rendered
 * block, see renderRevealItem(item, 0)) lets the client serve a download WITHOUT
 * re-rendering every committed item: each cached block is reused, only its leading
 * heading number is fixed up. The server passes no cache and renders directly.
 */
export function buildDownloadMarkdown(
  input: DownloadInput,
  cache?: Map<string, string>
): string {
  const committed = input.items
    .filter((i) => i.is_committed)
    .sort((a, b) => a.question.order_index - b.question.order_index);

  const out: string[] = [];
  out.push(`# ${input.moduleLabel} — Sample quizzes`);
  out.push("");
  out.push(`- **Handle:** ${input.handle}`);
  out.push(`- **Quiz:** ${input.quizNumber} (${input.moduleSlug})`);
  out.push(`- **Date:** ${input.dateISO}`);
  out.push(`- **Committed:** ${committed.length}`);
  out.push("");
  out.push(
    "> Your committed questions, your answers, the correct/model answers, and the " +
      "AI feedback. AI feedback is a study aid and can be wrong."
  );
  out.push("");
  out.push("---");
  out.push("");

  if (committed.length === 0) {
    out.push("_You haven't committed any questions yet. Answer and commit a question, then download again._");
    out.push("");
    return out.join("\n").trimEnd() + "\n";
  }

  // Grouped-by-sample assembly when the caller knows S; flat otherwise. Both
  // paths keep the amortized-O(1) cache property: a cached block is reused
  // verbatim except for ONE regex fix-up of its leading heading number.
  const sampleSizeS =
    input.sampleSize !== undefined && input.sampleSize > 0 ? input.sampleSize : null;
  let lastSample: number | null = null;
  committed.forEach((item, i) => {
    // The cache holds UNMARKED blocks, so it is only reusable when not marking.
    const cached = input.markAnswers ? undefined : cache?.get(item.question.id);
    const raw = cached ?? renderRevealItem(item, i + 1, input.markAnswers ?? false);
    let block: string;
    if (sampleSizeS !== null) {
      const k = sampleIndexOf(item.question.order_index, sampleSizeS);
      const j = item.question.order_index - k * sampleSizeS + 1;
      if (k !== lastSample) {
        // Samples never straddle R, so is_homework marks whole-sample extras.
        out.push(`## Sample quiz ${k + 1}${item.question.is_homework ? "" : " (extra)"}`);
        out.push("");
        lastSample = k;
      }
      block = raw.replace(/^### \d+\./, `### Sample ${k + 1} · Q${j} —`);
    } else {
      block = cached ? raw.replace(/^### \d+\./, `### ${i + 1}.`) : raw;
    }
    out.push(block);
    out.push("---");
    out.push("");
  });

  return out.join("\n").trimEnd() + "\n";
}

/** Slugify a handle for the download filename; collisions handled by caller. */
export function slugifyHandle(handle: string): string {
  const slug = handle
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "account";
}
