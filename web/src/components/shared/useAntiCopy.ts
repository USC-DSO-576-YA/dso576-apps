"use client";

import { useEffect } from "react";

// THE anti-copy/paste deterrent, shared by /quiz and /class (it was duplicated
// with drift: QuizApp's keyboard handler + quiz/messages.ts blockHandlers vs
// StudentLive's own copies). It is a DETERRENT, not security — the real
// invariants live server-side (strip.ts). Two surfaces:
//
//   - keyboard: useAntiCopy() — one document keydown listener; the pure
//     decision logic is decideKeydown(), parameterized by AntiCopyRules so
//     each area keeps its exact behavior (quiz blocks paste everywhere and
//     allows copying from .inputs-box; class blocks paste only in answer
//     textareas). Messages stay per-area (quiz/messages.ts, StudentLive).
//   - pointer: blockSurfaceHandlers() — spread onto the question surface to
//     block context menu / copy / cut / drag.

export interface AntiCopyMessages {
  copy: string;
  cut: string;
  contextmenu: string;
  drag: string;
  paste: string;
  devtools: string;
  /** Paste message inside a `.code-answer` editor (quiz); falls back to `paste`. */
  pasteCode?: string;
}

export interface AntiCopyRules {
  /** Let ⌘/Ctrl-C/X through when the selection sits inside an `.inputs-box` (quiz). */
  allowCopyCutInInputsBox?: boolean;
  /** Where ⌘/Ctrl-V is blocked: "everywhere" (quiz) or only in answer textareas (class). */
  blockPaste: "everywhere" | "textarea-only";
  /** Keep blocking devtools combos even while `enabled` is false (quiz sign-in phase). */
  devtoolsWhenDisabled?: boolean;
}

/** The modifier-key shape decideKeydown needs (KeyboardEvent-compatible). */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Where focus/selection sits when the key lands (DOM read, see readActiveContext). */
export interface ActiveContext {
  /** document.activeElement is a TEXTAREA (an answer field — own-words typing). */
  inTextarea: boolean;
  /** document.activeElement sits inside a `.code-answer` editor. */
  inCodeEditor: boolean;
  /** The selection anchor sits inside an `.inputs-box` block. */
  selectionInInputsBox: boolean;
}

export function readActiveContext(): ActiveContext {
  const el = document.activeElement as HTMLElement | null;
  const sel = window.getSelection();
  let node = (sel?.anchorNode ?? null) as Node | null;
  if (node && node.nodeType === 3) node = node.parentElement;
  return {
    inTextarea: !!el && el.tagName === "TEXTAREA",
    inCodeEditor: !!el && !!el.closest?.(".code-answer"),
    selectionInInputsBox: !!(node && (node as Element).closest?.(".inputs-box")),
  };
}

/**
 * Which message to notify-and-block for a keydown, or null to let it through.
 * Pure — this is the decision logic under test.
 */
export function decideKeydown(
  e: KeyLike,
  ctx: ActiveContext,
  rules: AntiCopyRules,
  enabled: boolean
): keyof AntiCopyMessages | null {
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === "F12" || (mod && e.shiftKey && ["i", "j", "c"].includes(k))) {
    return enabled || rules.devtoolsWhenDisabled ? "devtools" : null;
  }
  if (!enabled) return null;
  if (mod && !e.shiftKey && !e.altKey) {
    if (k === "c" || k === "x") {
      // Students may always copy their OWN answer out of a textarea; the quiz
      // additionally allows copying the provided inputs block to run locally.
      if (ctx.inTextarea) return null;
      if (rules.allowCopyCutInInputsBox && ctx.selectionInInputsBox) return null;
      return k === "c" ? "copy" : "cut";
    }
    if (k === "v") {
      if (rules.blockPaste === "textarea-only" && !ctx.inTextarea) return null;
      return ctx.inCodeEditor ? "pasteCode" : "paste";
    }
  }
  return null;
}

/** One document-level keydown deterrent; mounts once, decisions gated by `enabled`. */
export function useAntiCopy({
  enabled,
  messages,
  rules,
  notify,
}: {
  enabled: boolean;
  messages: AntiCopyMessages;
  rules: AntiCopyRules;
  notify: (m: string) => void;
}): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const which = decideKeydown(e, readActiveContext(), rules, enabled);
      if (!which) return;
      e.preventDefault();
      if (which === "pasteCode") notify(messages.pasteCode ?? messages.paste);
      else notify(messages[which]);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, messages, rules, notify]);
}

/** Pointer-surface deterrents — spread onto the question/prompt container. */
export function blockSurfaceHandlers(
  messages: Pick<AntiCopyMessages, "copy" | "cut" | "contextmenu" | "drag">,
  notify: (m: string) => void
) {
  const block = (message: string) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    notify(message);
  };
  return {
    onContextMenu: block(messages.contextmenu),
    onCopy: block(messages.copy),
    onCut: block(messages.cut),
    onDragStart: block(messages.drag),
  };
}
