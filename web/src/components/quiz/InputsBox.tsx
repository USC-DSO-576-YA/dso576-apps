"use client";

import { useState } from "react";
import { highlightPython } from "./PromptView";

// Copyable INPUT data for coding questions (PRD anti-cheat: the ONLY part of a
// question that may be copied). The stored value is RUNNABLE Python that defines
// the example inputs (e.g. `visits = pd.DataFrame({...})`, a bare list assigned
// to its variable, etc.) — no prose, no markdown tables — so it pastes straight
// into a local Python session. We render it with Python highlighting and copy
// the RAW code. This box is intentionally selectable (it is NOT inside the
// user-select:none prompt).

export default function InputsBox({ md }: { md: string }) {
  const [copied, setCopied] = useState(false);

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable; selection still works */
    }
  };

  return (
    <div className="inputs-box">
      <div className="inputs-head">
        <span className="inputs-title">🐍 Input data — copy this Python to run locally</span>
        <button type="button" className="copy-btn" onClick={copyAll}>
          {copied ? "Copied ✓" : "Copy code"}
        </button>
      </div>
      <pre className="inputs-body" tabIndex={0} aria-label="input data, Python code, scrollable">
        <code
          className="language-python"
          dangerouslySetInnerHTML={{ __html: highlightPython(md) }}
        />
      </pre>
    </div>
  );
}
