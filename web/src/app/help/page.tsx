"use client";

import { useState } from "react";
import Link from "next/link";
import { SetupFooter } from "@/components/setup/SetupFooter";
import { HELP_ENTRIES } from "@/content/help";
import { GLOSSARY } from "@/content/glossary";
import { OS_LABEL, HELPDESK_EMAIL, HELPDESK_PHONE } from "@/content/site";

// /help — the ONE support page (plan §3): setup/IT FAQ + a Glossary tab +
// "screenshot & email your instructor" guidance. Public. Merges the old setup
// app's /help and /glossary pages.

type Tab = "help" | "glossary";

export default function HelpPage() {
  const [tab, setTab] = useState<Tab>("help");
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const entries = HELP_ENTRIES.filter((e) => {
    if (!query) return true;
    return (e.title + " " + e.symptom + " " + e.fix).toLowerCase().includes(query);
  });

  return (
    <div className="help-area">
      <div className="container">
        <div className="page-head">
          <h1>Help</h1>
          <p className="muted">
            Common problems and fixes for the course toolkit, plus a plain-language glossary. New
            issues get added here through the semester. Setting up a new laptop? Start at the{" "}
            <Link href="/setup">setup guide</Link>.
          </p>
        </div>

        <div className="help-tabs" role="tablist" aria-label="Help sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "help"}
            className={`help-tab${tab === "help" ? " on" : ""}`}
            onClick={() => setTab("help")}
          >
            Setup &amp; IT help
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "glossary"}
            className={`help-tab${tab === "glossary" ? " on" : ""}`}
            onClick={() => setTab("glossary")}
          >
            Glossary
          </button>
        </div>

        {tab === "help" ? (
          <>
            <div className="note help-escalate-first">
              <b>Fastest way to get unstuck:</b> copy the exact command you ran AND the full error
              message, paste both into an AI assistant (Codex, Copilot, or ChatGPT in your
              browser), and say which computer you&apos;re on. Fix one thing at a time. If
              you&apos;re still stuck, <b>take a screenshot</b> of the command and the whole error
              and <b>email it to your instructor</b> — a screenshot beats a description every
              time.
            </div>

            <input
              className="search"
              placeholder="Search problems… (e.g. command not found, copilot, database)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search help"
            />

            {entries.length === 0 && (
              <p className="muted">No match. Try a different word, or use the contacts below.</p>
            )}

            {entries.map((e) => (
              <details key={e.id} className="help-entry">
                <summary>
                  {e.title}
                  {e.os &&
                    e.os.map((o) => (
                      <span key={o} className="os-badge">
                        {OS_LABEL[o]}
                      </span>
                    ))}
                  <small>{e.symptom}</small>
                </summary>
                <div className="help-body">
                  <p>{e.fix}</p>
                  {e.commands?.map((c, i) => (
                    <div className="cmd" key={i}>
                      <div className="box">
                        <pre>{c}</pre>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            ))}

            <div className="escalation">
              <b>Still stuck?</b> Screenshot the exact command and the full error and email your
              instructor, bring it to office hours, or contact the Marshall HelpDesk:{" "}
              {HELPDESK_PHONE} · {HELPDESK_EMAIL}.
            </div>
          </>
        ) : (
          <>
            <p className="muted gloss-intro">
              Every computer word in the setup guide, explained simply.
            </p>
            {GLOSSARY.map((t) => (
              <div key={t.term} className="gloss-entry">
                <span className="gterm">{t.term}</span>
                <span className="gdef">{t.def}</span>
              </div>
            ))}
          </>
        )}
      </div>
      <SetupFooter />
    </div>
  );
}
