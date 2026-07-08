"use client";

import { useEffect, useState } from "react";
import { generateMorePrompt, GENERATE_MORE_STEPS } from "@/lib/quiz/generate-more-prompt";
import { fetchRetry } from "@/lib/quiz/clientFetch";
import type { AttemptState } from "@/lib/quiz/types";
import { ERROR_MESSAGES, type Notice } from "./messages";

// Small standalone pieces of the quiz UI: the toast, the full-attempt download
// button, and the pool-exhausted "generate more with your school AI" card.

export function Toast({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 5000);
    return () => clearTimeout(t);
  }, [onClose, notice]);
  return (
    <div
      className={`toast ${notice.kind}`}
      onClick={onClose}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      {notice.msg}{" "}
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={(e) => {
          e.stopPropagation(); // the div's own onClick also closes — don't double-fire
          onClose();
        }}
      >
        ✕
      </button>
    </div>
  );
}

function DownloadButton({ setToast }: { setToast: (s: string) => void }) {
  return (
    <button
      className="secondary"
      onClick={async () => {
        try {
          const res = await fetchRetry("/api/quiz/download");
          if (!res.ok) {
            setToast(ERROR_MESSAGES.server_error);
            return;
          }
          const blob = await res.blob();
          const cd = res.headers.get("Content-Disposition") ?? "";
          const match = /filename="?([^"]+)"?/i.exec(cd);
          const filename = match ? match[1] : "practice-quiz.md";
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
      }}
    >
      Download everything so far (Markdown)
    </button>
  );
}

export function GenerateMore({
  state,
  setToast,
}: {
  state: AttemptState;
  setToast: (s: string) => void;
}) {
  const prompt = generateMorePrompt({
    quizNumber: state.module.quiz_number,
    label: state.module.label,
    description: state.module.description,
  });
  const [copied, setCopied] = useState(false);
  return (
    <div className="card generate-more">
      <h1>Practice complete — copying allowed here ✅</h1>
      <p className="muted">
        You&apos;ve committed every question in Quiz {state.module.quiz_number}. Nice work. To keep
        going, generate more with your school AI:
      </p>
      <ol>
        {GENERATE_MORE_STEPS.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <div className="row">
        <DownloadButton setToast={setToast} />
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(prompt);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              setToast("Couldn't copy — select the text below and copy manually.");
            }
          }}
        >
          {copied ? "Copied ✓" : "Copy the prompt"}
        </button>
      </div>
      <pre className="generate-more-prompt" style={{ userSelect: "text", whiteSpace: "pre-wrap" }}>
        {prompt}
      </pre>
    </div>
  );
}
