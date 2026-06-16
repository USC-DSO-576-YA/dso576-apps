"use client";

import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Prism from "prismjs";
import "prismjs/components/prism-python";

// Full Markdown renderer for question prompts. Renders GFM tables (R2 sample
// input / expected output), fenced/inline code with Python syntax highlighting,
// lists, bold, etc. Raw HTML is NOT enabled (safe default), so instructor
// prompts can't inject markup. Anti-cheat user-select:none is inherited from the
// .qcontent container; programmatic Copy buttons on DATA TABLES are exempt (they
// use the clipboard API, not a copy event) so students can pull the sample data
// to test locally. Code blocks (e.g. MCQ "predict the output") get NO copy
// button, preserving the closed-book deterrent. Token colors live in globals.css.

function highlightPython(code: string): string {
  try {
    return Prism.highlight(code, Prism.languages.python, "python");
  } catch {
    return code;
  }
}

// Code block: Python-highlighted, keyboard-scrollable (WCAG 2.1.1), not copyable.
function CodeBlock({ className, children }: { className?: string; children?: React.ReactNode }) {
  const raw = String(children ?? "").replace(/\n$/, "");
  const langMatch = /language-(\w+)/.exec(className ?? "");
  const isBlock = !!langMatch || raw.includes("\n");
  if (!isBlock) return <code className={className}>{children}</code>;
  const lang = langMatch?.[1] ?? "python";
  const html = lang === "python" ? highlightPython(raw) : raw;
  return (
    <code
      className={`language-${lang}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// Table with a "Copy as CSV" button so students can paste the sample data into a
// local Python/pandas session and test their answer.
function CopyableTable({ children }: { children?: React.ReactNode }) {
  const ref = useRef<HTMLTableElement>(null);
  const [copied, setCopied] = useState(false);

  const copyCsv = async () => {
    const t = ref.current;
    if (!t) return;
    const rows = Array.from(t.querySelectorAll("tr")).map((tr) =>
      Array.from(tr.querySelectorAll("th,td"))
        .map((cell) => {
          const v = (cell.textContent ?? "").trim();
          return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
        })
        .join(",")
    );
    try {
      await navigator.clipboard.writeText(rows.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable; ignore */
    }
  };

  return (
    <div className="table-block">
      <div className="table-scroll" tabIndex={0} aria-label="table, scrollable">
        <table ref={ref}>{children}</table>
      </div>
      <button type="button" className="copy-btn" onClick={copyCsv}>
        {copied ? "Copied ✓" : "Copy as CSV"}
      </button>
    </div>
  );
}

export default function PromptView({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        code: CodeBlock,
        pre: ({ children }) => (
          <pre tabIndex={0} aria-label="code snippet, scrollable">
            {children}
          </pre>
        ),
        table: ({ children }) => <CopyableTable>{children}</CopyableTable>,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
