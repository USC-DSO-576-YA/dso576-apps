import type { ClientQuestion, ClientResponse } from "./types";
import { isAnswered } from "./answered";

// Server-side Markdown builder for the student download (PRD §10). NO correct
// answers anywhere — not MCQ keys, not short-answer ideals. Only the student's
// own questions and their own answers.

export interface DownloadInput {
  studentName: string;
  moduleSlug: string;
  moduleLabel: string;
  dateISO: string; // caller supplies the date (keeps this function pure)
  questions: ClientQuestion[]; // already client-safe (no keys)
  responsesByQuestion: Map<string, ClientResponse>;
}

function renderItem(q: ClientQuestion, resp: ClientResponse | undefined, n: number): string {
  const lines: string[] = [];
  lines.push(`### ${n}. ${q.type === "mcq" ? "Multiple choice" : "Short answer"}`);
  lines.push("");
  lines.push(q.prompt);
  lines.push("");

  if (q.type === "mcq") {
    const choices = q.choices ?? [];
    for (const c of choices) {
      lines.push(`- (${c.id}) ${c.text}`);
    }
    lines.push("");
    const picked = resp?.selected_choice
      ? choices.find((c) => c.id === resp.selected_choice)
      : undefined;
    lines.push(
      `**Your choice:** ${picked ? `(${picked.id}) ${picked.text}` : "_(not answered)_"}`
    );
  } else {
    const text = resp?.answer_text?.trim();
    lines.push(`**Your answer:**`);
    lines.push("");
    lines.push(text && text.length > 0 ? text : "_(not answered)_");
  }
  lines.push("");
  return lines.join("\n");
}

export function buildDownloadMarkdown(input: DownloadInput): string {
  const graded = input.questions
    .filter((q) => !q.is_practice)
    .sort((a, b) => a.order_index - b.order_index || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const practice = input.questions
    .filter((q) => q.is_practice)
    .sort((a, b) => a.order_index - b.order_index || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const answeredCount = graded.filter((q) =>
    isAnswered(q.type, input.responsesByQuestion.get(q.id))
  ).length;

  const out: string[] = [];
  out.push(`# ${input.moduleLabel} — Practice Quiz`);
  out.push("");
  out.push(`- **Student:** ${input.studentName}`);
  out.push(`- **Module:** ${input.moduleSlug}`);
  out.push(`- **Date:** ${input.dateISO}`);
  out.push(`- **Answered:** ${answeredCount} / ${graded.length}`);
  out.push("");
  out.push(
    "> This file contains your questions and your own answers only. Correct " +
      "answers are not included — they arrive in your weekly feedback email."
  );
  out.push("");
  out.push("---");
  out.push("");

  graded.forEach((q, i) => {
    out.push(renderItem(q, input.responsesByQuestion.get(q.id), i + 1));
    out.push("---");
    out.push("");
  });

  if (practice.length > 0) {
    out.push("## Extra practice (not graded)");
    out.push("");
    practice.forEach((q, i) => {
      out.push(renderItem(q, input.responsesByQuestion.get(q.id), i + 1));
      out.push("---");
      out.push("");
    });
  }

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
