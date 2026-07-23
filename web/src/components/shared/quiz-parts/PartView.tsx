"use client";

import PromptView from "@/components/shared/PromptView";
import ChoicePart from "./ChoicePart";
import MultiSelectPart from "./MultiSelectPart";
import TablePart from "./TablePart";
import BlanksPart from "./BlanksPart";
import TextPart from "./TextPart";
import CodePart from "./CodePart";
import type { ClientPartConfig, PartAnswer, PartReveal } from "@/lib/quiz/parts";
import type { ItemReveal } from "@/lib/quiz/types";

// The per-part dispatch (plan §8). ONE render path for every surface: the
// /quiz QuestionCard (input mode), its post-commit Reveal, the /me history,
// and the admin dossier all call PartList — never a parallel kind switch.
// Lives in shared/ (not components/quiz/) because me/ and admin/ must reuse
// it and the components-layer guard forbids cross-feature imports.

export interface PartViewProps {
  qid: string;
  promptId?: string;
  part: ClientPartConfig;
  value: PartAnswer | null;
  reveal: PartReveal | null; // null = pre-commit input mode
  onChange?: (v: PartAnswer | null) => void;
  notify?: (m: string) => void;
}

export function PartView({ qid, promptId, part, value, reveal, onChange, notify }: PartViewProps) {
  const common = { qid, promptId, reveal, notify };
  switch (part.kind) {
    case "choice":
      return (
        <ChoicePart
          {...common}
          part={part}
          value={typeof value === "string" ? value : null}
          onChange={onChange}
        />
      );
    case "multi_select":
      return (
        <MultiSelectPart
          {...common}
          part={part}
          value={Array.isArray(value) ? value : null}
          onChange={onChange}
        />
      );
    case "table":
      return (
        <TablePart
          {...common}
          part={part}
          value={asCellMap(value)}
          onChange={onChange}
        />
      );
    case "blanks":
      return (
        <BlanksPart
          {...common}
          part={part}
          value={asCellMap(value)}
          onChange={onChange}
        />
      );
    case "text":
      return (
        <TextPart
          {...common}
          part={part}
          value={typeof value === "string" ? value : null}
          onChange={onChange}
        />
      );
    case "code":
      return (
        <CodePart
          {...common}
          part={part}
          value={typeof value === "string" ? value : null}
          onChange={onChange}
        />
      );
  }
}

function asCellMap(value: PartAnswer | null): Record<string, string> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, string>;
  }
  return null;
}

/**
 * All of a question's parts, in order. Each part renders its sub-prompt
 * (markdown), a "Part a" marker when the question has several parts, the
 * kind-specific input or reveal, and (reveal mode) the per-part walkthrough.
 */
export default function PartList({
  qid,
  promptId,
  parts,
  answers,
  reveal,
  onChangePart,
  notify,
}: {
  qid: string;
  /** Question-prompt DOM id — labels a LONE part's radiogroup (a11y). */
  promptId?: string;
  parts: ClientPartConfig[];
  answers: Record<string, PartAnswer>;
  reveal: ItemReveal | null;
  onChangePart?: (partId: string, v: PartAnswer | null) => void;
  notify?: (m: string) => void;
}) {
  const multi = parts.length > 1;
  return (
    <>
      {parts.map((part) => {
        const partReveal = reveal?.parts[part.id] ?? null;
        return (
          <div className="part-block" key={part.id}>
            {multi && <p className="part-label">Part {part.id}</p>}
            {part.prompt && (
              <div className="part-prompt qcontent">
                <PromptView text={part.prompt} />
              </div>
            )}
            <PartView
              qid={qid}
              promptId={multi ? undefined : promptId}
              part={part}
              value={answers[part.id] ?? null}
              reveal={partReveal}
              onChange={onChangePart ? (v) => onChangePart(part.id, v) : undefined}
              notify={notify}
            />
            {partReveal?.explanation && (
              <div className="part-explanation qcontent">
                <PromptView text={partReveal.explanation} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
