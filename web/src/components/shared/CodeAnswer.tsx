"use client";

import Editor from "react-simple-code-editor";
import Prism from "prismjs";
import "prismjs/components/prism-python";

// Python code editor for R2 coding answers: syntax highlighting + Tab inserts
// 4 spaces + auto-maintained indentation, so writing code is comfortable. Paste
// is still blocked (closed-book): students write/run their solution locally,
// then type it here. Token colors live in globals.css.

function highlight(code: string): string {
  try {
    return Prism.highlight(code, Prism.languages.python, "python");
  } catch {
    return code;
  }
}

export default function CodeAnswer({
  value,
  readOnly,
  onChange,
  onBlur,
  onPasteBlocked,
}: {
  value: string;
  readOnly: boolean;
  onChange: (v: string) => void;
  onBlur?: () => void;
  onPasteBlocked?: () => void;
}) {
  return (
    <div className={`code-answer${readOnly ? " readonly" : ""}`}>
      <Editor
        value={value}
        onValueChange={(code) => {
          if (!readOnly) onChange(code);
        }}
        highlight={highlight}
        readOnly={readOnly}
        tabSize={4}
        insertSpaces
        padding={12}
        textareaClassName="code-answer-ta"
        aria-label="Your Python answer"
        onPaste={(e: React.ClipboardEvent) => {
          e.preventDefault();
          onPasteBlocked?.();
        }}
        onBlur={onBlur}
        placeholder={readOnly ? "" : "# type your Python here"}
        style={{
          fontFamily:
            'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
          fontSize: 14,
          minHeight: 180,
        }}
      />
    </div>
  );
}
