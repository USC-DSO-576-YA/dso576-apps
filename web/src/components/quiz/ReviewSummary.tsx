"use client";

import PromptView from "@/components/shared/PromptView";
import Reveal from "./Reveal";
import { buildDownloadMarkdown, slugifyName } from "@/lib/quiz/download";
import type { AttemptState } from "@/lib/quiz/types";
import { ERROR_MESSAGES, blockHandlers } from "./messages";

// Review: every committed item (prompt + answer + reveal), served from in-memory
// state. "Save to Markdown" builds the doc client-side, reusing mdCache so only
// changed items are re-rendered (no DB round-trip).

export default function ReviewSummary({
  state,
  mdCache,
  onBack,
  setToast,
  notify,
}: {
  state: AttemptState;
  mdCache: React.MutableRefObject<Map<string, string>>;
  onBack: () => void;
  setToast: (s: string) => void;
  notify: (s: string) => void;
}) {
  const committed = [...state.items]
    .filter((it) => it.is_committed)
    .sort((a, b) => a.question.order_index - b.question.order_index);

  const onSave = () => {
    try {
      const md = buildDownloadMarkdown(
        {
          studentName: state.student_name,
          moduleSlug: state.module.slug,
          moduleLabel: state.module.label,
          quizNumber: state.module.quiz_number,
          dateISO: new Date().toISOString().slice(0, 10),
          items: state.items,
        },
        mdCache.current
      );
      const filename = `quiz-${String(state.module.quiz_number).padStart(2, "0")}-${slugifyName(
        state.student_name
      )}.md`;
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setToast(ERROR_MESSAGES.server_error);
    }
  };

  return (
    <div className="card">
      <div
        className="row"
        style={{
          position: "sticky",
          top: 0,
          background: "var(--card)",
          padding: "8px 0",
          marginBottom: 4,
          borderBottom: "1px solid var(--border)",
          zIndex: 1,
        }}
      >
        <button onClick={onSave}>Save to Markdown</button>
        <button className="secondary" onClick={onBack}>
          ← Back to questions
        </button>
      </div>

      {committed.length === 0 ? (
        <p className="muted" style={{ marginTop: 12 }}>
          You haven&apos;t committed any questions yet.
        </p>
      ) : (
        committed.map((it, i) => (
          <div key={it.question.id} style={{ marginTop: 20 }}>
            <div className="spread" style={{ marginBottom: 8 }}>
              <span className="pill">
                {i + 1}. {it.question.type === "mcq" ? "Multiple choice" : "Short answer"}
                {it.question.is_homework ? "" : " · extra practice"}
              </span>
            </div>
            <div className="qcontent" {...blockHandlers(notify)}>
              <PromptView text={it.question.prompt} />
            </div>
            <Reveal
              item={it}
              answerText={it.answer_text ?? ""}
              selectedChoice={it.selected_choice ?? ""}
              setToast={setToast}
            />
          </div>
        ))
      )}
    </div>
  );
}
