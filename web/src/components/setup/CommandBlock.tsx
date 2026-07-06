"use client";

import { useState } from "react";
import type { Command } from "@/content/types";

// Copyable command block for the setup pathway. Ported verbatim from
// course_website components/CommandBlock.tsx.

export function CommandBlock({ cmd }: { cmd: Command }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(cmd.code);
    } catch {
      // Fallback for older browsers.
      const ta = document.createElement("textarea");
      ta.value = cmd.code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="cmd">
      {cmd.caption && <div className="caption">{cmd.caption}</div>}
      <div className="box">
        <pre>{cmd.code}</pre>
        <button className={`copy${copied ? " copied" : ""}`} onClick={copy} type="button">
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {copied ? "Command copied to clipboard" : ""}
      </span>
    </div>
  );
}
