// Template for the "generate more practice" screen shown once a student has
// committed every question in the pool. Copying is ALLOWED on that screen.

export function generateMorePrompt(opts: {
  quizNumber: number;
  label: string;
  description: string | null;
}): string {
  return [
    `You are my study tutor for USC DSO 576 (Python and Agentic Coding for Business Analytics).`,
    `I just finished all the practice questions for Quiz ${opts.quizNumber}: ${opts.label}.`,
    opts.description ? `That quiz covers: ${opts.description}` : "",
    ``,
    `Please generate 5 NEW practice questions in the same spirit — a mix of:`,
    `- "predict the output" Python multiple-choice questions,`,
    `- "find the bug" Python multiple-choice questions, and`,
    `- short-answer Python / AI-orchestration problems.`,
    ``,
    `For each: give me the question first, let me answer, and only then reveal the`,
    `answer with a short explanation. Start with the first question.`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export const GENERATE_MORE_STEPS = [
  "Download everything so far (above) so you have a record.",
  "Copy the prompt below.",
  "Paste it into your school Gemini, ChatGPT, or Codex and keep practicing.",
];
