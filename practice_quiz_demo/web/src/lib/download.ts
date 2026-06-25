import type { ClientItem } from "./types";

// Server-side Markdown builder for the student "download everything" (v2). Unlike
// v1, this DOES include correct/model answers + explanations + the AI evaluation —
// but ONLY for committed items, and built from ClientItem.reveal, so the rubric
// (never part of a reveal) cannot appear. Pure: caller supplies the date.

export interface DownloadInput {
  studentName: string;
  moduleSlug: string;
  moduleLabel: string;
  quizNumber: number;
  dateISO: string;
  items: ClientItem[]; // already client-safe; only committed items are rendered
}

/** One committed item as a Markdown block. Exported for the review cache. */
export function renderRevealItem(item: ClientItem, n: number): string {
  const q = item.question;
  const r = item.reveal;
  const lines: string[] = [];
  lines.push(`### ${n}. ${q.type === "mcq" ? "Multiple choice" : "Short answer"}`);
  lines.push("");
  lines.push(q.prompt);
  lines.push("");

  if (q.type === "mcq") {
    const choices = q.choices ?? [];
    for (const c of choices) {
      const mark = r?.correct_choice === c.id ? " ✅" : "";
      lines.push(`- (${c.id}) ${c.text}${mark}`);
      // Per-choice rationale (matches the on-screen Reveal) as a nested note.
      const rationale = r?.choice_explanations?.[c.id];
      if (rationale) lines.push(`  - _${rationale}_`);
    }
    lines.push("");
    const picked = item.selected_choice
      ? choices.find((c) => c.id === item.selected_choice)
      : undefined;
    lines.push(
      `**Your choice:** ${picked ? `(${picked.id}) ${picked.text}` : "_(not answered)_"}` +
        (r?.is_correct == null ? "" : r.is_correct ? " — correct ✅" : " — incorrect ❌")
    );
    if (r?.correct_choice) lines.push(`**Correct answer:** (${r.correct_choice})`);
    if (r?.explanation) {
      lines.push("");
      lines.push(`**Why:** ${r.explanation}`);
    }
  } else {
    lines.push(`**Your answer:**`);
    lines.push("");
    lines.push(item.answer_text?.trim() ? item.answer_text : "_(not answered)_");
    lines.push("");
    if (r?.ai_evaluation?.feedback_markdown) {
      lines.push("");
      lines.push(`**AI feedback:** ${r.ai_evaluation.feedback_markdown}`);
    }
    if (r?.ideal_answer) {
      lines.push("");
      lines.push(`**Model answer:**`);
      lines.push("");
      lines.push(r.ideal_answer);
    }
  }
  lines.push("");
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
  out.push(`# ${input.moduleLabel} — Practice Quiz`);
  out.push("");
  out.push(`- **Student:** ${input.studentName}`);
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

  committed.forEach((item, i) => {
    const cached = cache?.get(item.question.id);
    const block = cached
      ? cached.replace(/^### \d+\./, `### ${i + 1}.`) // fix up numbering only
      : renderRevealItem(item, i + 1);
    out.push(block);
    out.push("---");
    out.push("");
  });

  return out.join("\n").trimEnd() + "\n";
}

/** Slugify a student name for the download filename; collisions handled by caller. */
export function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "student";
}
