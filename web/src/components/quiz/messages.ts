// Shared user-facing strings + anti-cheat config for the /quiz client
// components (split out of QuizApp.tsx). The mechanics live in the shared
// @/components/shared/useAntiCopy — this file is the ONE source of the quiz's
// messages and rules. The client-safe attempt types live in @/lib/quiz/types —
// the components import those directly.

import {
  blockSurfaceHandlers,
  type AntiCopyMessages,
  type AntiCopyRules,
} from "@/components/shared/useAntiCopy";

export type Notice = { msg: string; kind: "error" | "notice" };

export const ERROR_MESSAGES: Record<string, string> = {
  no_active_quiz:
    "No quiz is open for your section yet — your first quiz opens at class time. Once a quiz opens, it stays open all week for practice.",
  no_answer: "Answer the question before committing.",
  locked: "This question is already committed — its answer is final.",
  bad_request: "Something went wrong with that request. Please try again.",
  server_error: "Something went wrong. Please try again.",
};

export const BLOCK_MESSAGES = {
  copy: "Copying is disabled — treat this like an in-person interview. Read it and reason it out.",
  cut: "Cutting is disabled — this is a closed-book exercise.",
  contextmenu: "Right-click is disabled here — closed-book by design.",
  drag: "Dragging text is disabled — closed-book by design.",
  paste: "Pasting is disabled by design — type out your own response.",
  pasteCode:
    "Pasting is disabled — you can copy your draft OUT to test, but retype any fixes here so you understand every line.",
  devtools: "Developer tools are discouraged — this is a closed-book exercise.",
} satisfies AntiCopyMessages;

// Quiz keyboard rules: closed-book — paste is blocked EVERYWHERE (with the
// code-editor variant explaining the copy-out/retype-in policy); copy/cut are
// allowed from answer textareas and the provided .inputs-box (students run the
// inputs locally); devtools combos stay blocked even on the sign-in phase.
export const QUIZ_ANTI_COPY_RULES: AntiCopyRules = {
  allowCopyCutInInputsBox: true,
  blockPaste: "everywhere",
  devtoolsWhenDisabled: true,
};

/** Pointer-surface deterrents with the quiz's messages. */
export function blockHandlers(notify: (m: string) => void) {
  return blockSurfaceHandlers(BLOCK_MESSAGES, notify);
}
