"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Prism from "prismjs";
import "prismjs/components/prism-python";

// Markdown renderer for question prompts. Renders GFM tables, fenced/inline code
// with Python syntax highlighting, lists, bold, etc. Raw HTML is NOT enabled
// (safe default). NOTHING here is copyable: the prompt lives inside a
// user-select:none container with copy/cut/right-click blocked. Copyable INPUT
// data is surfaced separately via <InputsBox> (PRD anti-cheat: only the input
// data may be copied, never the question/MCQ code/expected output).

export function highlightPython(code: string): string {
  try {
    return Prism.highlight(code, Prism.languages.python, "python");
  } catch {
    return code;
  }
}

// Shared code-block renderer with Python highlighting.
export function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const raw = String(children ?? "").replace(/\n$/, "");
  const langMatch = /language-(\w+)/.exec(className ?? "");
  const isBlock = !!langMatch || raw.includes("\n");
  if (!isBlock) return <code className={className}>{children}</code>;
  const lang = langMatch?.[1] ?? "python";
  const html = lang === "python" ? highlightPython(raw) : raw;
  return (
    <code className={`language-${lang}`} dangerouslySetInnerHTML={{ __html: html }} />
  );
}

export const markdownComponents = {
  code: CodeBlock,
  pre: ({ children }: { children?: React.ReactNode }) => (
    <pre tabIndex={0} aria-label="code snippet, scrollable">
      {children}
    </pre>
  ),
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="table-scroll" tabIndex={0} aria-label="table, scrollable">
      <table>{children}</table>
    </div>
  ),
};

export default function PromptView({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
      {text}
    </ReactMarkdown>
  );
}
