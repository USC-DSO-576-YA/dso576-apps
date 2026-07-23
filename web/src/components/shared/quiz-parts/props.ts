import type { PartAnswer, PartReveal } from "@/lib/quiz/parts";

// Shared prop contract for the per-kind part components (plan §8). ONE
// component per kind serves both surfaces: `reveal === null` renders the
// pre-commit INPUT; a PartReveal renders the post-commit marks/answers — so
// /quiz, /me history, and the admin dossier all go through the same components
// (no parallel switches).

export interface PartProps<C, A extends PartAnswer> {
  /** Question id — namespaces radio groups / input names. */
  qid: string;
  /** DOM id of the question prompt — labels radiogroups (a11y contract). */
  promptId?: string;
  part: C;
  /** The stored draft/committed answer for this part (null = none). */
  value: A | null;
  /** Post-commit reveal payload; null = input mode. */
  reveal: PartReveal | null;
  /** Input mode only: replace this part's whole answer (null clears). */
  onChange?: (v: A | null) => void;
  /** Paste-block / anti-copy notices (input mode). */
  notify?: (m: string) => void;
}
