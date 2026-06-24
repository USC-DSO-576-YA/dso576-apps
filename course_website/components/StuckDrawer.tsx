"use client";

import { useState } from "react";
import { HELPDESK_EMAIL, HELPDESK_PHONE } from "@/content/site";

export function StuckDrawer() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button className="stuck-fab" onClick={() => setOpen(true)} type="button">
        😟 Stuck?
      </button>
      {open && (
        <div
          className="drawer-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="drawer" role="dialog" aria-label="Get help" aria-modal="true">
            <button className="close" onClick={() => setOpen(false)} aria-label="Close">
              ×
            </button>
            <h2>Get help</h2>
            <p>The fastest fix for most errors:</p>
            <ol>
              <li>Copy the exact command you ran AND the full error message.</li>
              <li>
                Paste both into an AI assistant — Codex, Copilot, or just{" "}
                <a href="https://chatgpt.com" target="_blank" rel="noopener noreferrer">
                  ChatGPT in your browser
                </a>{" "}
                — and say which computer you&apos;re on.
              </li>
              <li>Fix one thing at a time, and re-run the command after each change.</li>
            </ol>
            <p>
              Browse common problems on the{" "}
              <a href="/help" target="_blank" rel="noopener noreferrer">
                IT Help page
              </a>{" "}
              (opens in a new tab so you don&apos;t lose your place).
            </p>
            <div className="esc">
              Still stuck? Marshall HelpDesk: {HELPDESK_PHONE} · {HELPDESK_EMAIL}. Or bring the exact
              error to office hours.
            </div>
          </div>
        </div>
      )}
    </>
  );
}
