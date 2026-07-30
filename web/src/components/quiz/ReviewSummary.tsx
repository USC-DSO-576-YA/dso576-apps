"use client";

import PromptView from "@/components/shared/PromptView";
import Reveal from "./Reveal";
import { buildDownloadMarkdown, slugifyHandle } from "@/lib/quiz/download";
import { sampleIndexOf } from "@/lib/quiz/samples";
import type { AttemptState } from "@/lib/quiz/types";
import { ERROR_MESSAGES, blockHandlers } from "./messages";

// Review: every committed item (prompt + answer + reveal), served from in-memory
// state and GROUPED BY SAMPLE ("Sample quiz k" headers, "Sample k · Qj"
// numbering — SAMPLE_QUIZZES_PLAN.md). "Save to Markdown" builds the doc
// client-side, reusing mdCache so only changed items are re-rendered (no DB
// round-trip).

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
  const sampleSizeS = Math.max(1, state.module.sample_size);

  const onSave = () => {
    try {
      const md = buildDownloadMarkdown(
        {
          handle: state.handle,
          moduleSlug: state.module.slug,
          moduleLabel: state.module.label,
          quizNumber: state.module.quiz_number,
          dateISO: new Date().toISOString().slice(0, 10),
          items: state.items,
          sampleSize: state.module.sample_size,
        },
        mdCache.current
      );
      const filename = `quiz-${String(state.module.quiz_number).padStart(2, "0")}-${slugifyHandle(
        state.handle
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
        committed.map((it, i) => {
          const k = sampleIndexOf(it.question.order_index, sampleSizeS);
          const j = it.question.order_index - k * sampleSizeS + 1;
          const prevK =
            i > 0 ? sampleIndexOf(committed[i - 1].question.order_index, sampleSizeS) : null;
          return (
            <div key={it.question.id} style={{ marginTop: 20 }}>
              {k !== prevK && (
                <h3 style={{ margin: "4px 0 8px" }}>
                  Sample quiz {k + 1}
                  {it.question.is_homework ? "" : " (extra)"}
                </h3>
              )}
              <div className="spread" style={{ marginBottom: 8 }}>
                <span className="pill">
                  Sample {k + 1} · Q{j} — {it.question.title}
                </span>
              </div>
              <div className="qcontent" {...blockHandlers(notify)}>
                <PromptView text={it.question.prompt} />
              </div>
              <Reveal item={it} answers={it.answers} setToast={setToast} />
            </div>
          );
        })
      )}
    </div>
  );
}
