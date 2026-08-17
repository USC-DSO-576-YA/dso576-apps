"use client";

import { useState } from "react";

// Click-to-copy account HANDLE (plan §2.4: "every handle rendering is
// click-to-copy"). The handle is the public pseudonym + the join key to the
// record the instructor keeps outside this repo; shown everywhere in admin —
// and, since 2026-08-17, to the student too. Copies to the clipboard on
// click; a brief "copied" flash confirms.

export default function CopyHandle({
  handle,
  className,
}: {
  handle: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(handle);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked — no-op */
    }
  };
  return (
    <button
      type="button"
      className={`admin-copy-handle${className ? ` ${className}` : ""}`}
      onClick={copy}
      title="Click to copy the handle"
    >
      <code>{handle}</code>
      {copied && <span className="admin-copied"> copied</span>}
    </button>
  );
}
