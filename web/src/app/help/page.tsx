"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SetupFooter } from "@/components/setup/SetupFooter";
import { CommandBlock } from "@/components/setup/CommandBlock";
import { RichText } from "@/components/setup/RichText";
import { HELP_ENTRIES, HELP_GROUPS, type HelpEntry } from "@/content/help";
import { GLOSSARY } from "@/content/glossary";
import { OS_LABEL, HELPDESK_EMAIL, HELPDESK_PHONE } from "@/content/site";

// /help — the ONE support page (plan §3): setup/IT FAQ + a Glossary tab +
// "screenshot & email your instructor" guidance. Public. Merges the old setup
// app's /help and /glossary pages.

type Tab = "help" | "glossary";

const TAB_ORDER: Tab[] = ["help", "glossary"];
const tabDomId = (t: Tab) => `help-tab-${t}`;
// ONE static panel id: only the ACTIVE panel is ever rendered, so per-tab
// panel ids would leave the unselected tab's aria-controls pointing at a
// nonexistent element.
const PANEL_ID = "help-panel";

export default function HelpPage() {
  const [tab, setTab] = useState<Tab>("help");

  // ARIA tabs pattern: roving tabindex + Left/Right arrows move focus.
  const onTablistKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = TAB_ORDER.indexOf(tab);
    const next =
      TAB_ORDER[(i + (e.key === "ArrowRight" ? 1 : TAB_ORDER.length - 1)) % TAB_ORDER.length];
    setTab(next);
    document.getElementById(tabDomId(next))?.focus();
  };
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const entries = HELP_ENTRIES.filter((e) => {
    if (!query) return true;
    return (e.title + " " + e.symptom + " " + e.fix).toLowerCase().includes(query);
  });

  // DEEP LINKS: /help#antivirus-blocks-installer opens THAT answer, expanded
  // and scrolled to. The setup pathway links here at the exact step where a
  // problem happens (Step.helpLink), which keeps a long troubleshooting answer
  // off the setup page while leaving it one click away. Landing on a page of
  // collapsed <details> and having to hunt would defeat the point.
  const [hash, setHash] = useState("");
  const flashed = useRef("");
  useEffect(() => {
    const apply = () => {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (!id) return;
      // A hash always wins over a stale search box, or the target could be
      // filtered out of the list and appear not to exist.
      setQ("");
      setTab("help");
      setHash(id);
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  // Scroll + briefly highlight AFTER the entry has rendered open.
  useEffect(() => {
    if (!hash || flashed.current === hash) return;
    const el = document.getElementById(hash);
    if (!el) return;
    flashed.current = hash;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.add("help-flash");
    const t = setTimeout(() => el.classList.remove("help-flash"), 2200);
    return () => clearTimeout(t);
  }, [hash, entries.length]);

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

        <div
          className="help-tabs"
          role="tablist"
          aria-label="Help sections"
          onKeyDown={onTablistKeyDown}
        >
          <button
            type="button"
            id={tabDomId("help")}
            role="tab"
            aria-selected={tab === "help"}
            aria-controls={PANEL_ID}
            tabIndex={tab === "help" ? 0 : -1}
            className={`help-tab${tab === "help" ? " on" : ""}`}
            onClick={() => setTab("help")}
          >
            Setup &amp; IT help
          </button>
          <button
            type="button"
            id={tabDomId("glossary")}
            role="tab"
            aria-selected={tab === "glossary"}
            aria-controls={PANEL_ID}
            tabIndex={tab === "glossary" ? 0 : -1}
            className={`help-tab${tab === "glossary" ? " on" : ""}`}
            onClick={() => setTab("glossary")}
          >
            Glossary
          </button>
        </div>

        {tab === "help" ? (
          <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabDomId("help")}>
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

            {/* Grouped by topic, in the order the setup guide meets them, so
                scanning the FAQ mirrors scanning the guide. A flat list of 30
                made a Mac student hunting "command not found" scroll past
                Windows antivirus, WSL2 and Postgres drivers to reach it. While
                a search is active the groups collapse to one list — headings
                over two remaining matches are noise. */}
            {query
              ? entries.map((e) => <HelpEntryView key={e.id} entry={e} hash={hash} />)
              : HELP_GROUPS.map((g) => {
                  const inGroup = entries.filter((e) => e.group === g.id);
                  if (inGroup.length === 0) return null;
                  return (
                    <section key={g.id} className="help-group">
                      <h2 className="help-group-title">{g.title}</h2>
                      {inGroup.map((e) => (
                        <HelpEntryView key={e.id} entry={e} hash={hash} />
                      ))}
                    </section>
                  );
                })}

            <div className="escalation">
              <b>Still stuck?</b> Screenshot the exact command and the full error and email your
              instructor, bring it to office hours, or contact the Marshall HelpDesk:{" "}
              <a href={`tel:${HELPDESK_PHONE.replace(/[^\d]/g, "")}`}>{HELPDESK_PHONE}</a> ·{" "}
              <a href={`mailto:${HELPDESK_EMAIL}`}>{HELPDESK_EMAIL}</a>.
            </div>
          </div>
        ) : (
          <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabDomId("glossary")}>
            <p className="muted gloss-intro">
              Every computer word in the setup guide, explained simply.
            </p>
            {GLOSSARY.map((t) => (
              <div key={t.term} className="gloss-entry">
                <span className="gterm">{t.term}</span>
                <span className="gdef">{t.def}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <SetupFooter />
    </div>
  );
}

/** One FAQ answer. `hash` opens it already expanded (the /help#id deep link). */
function HelpEntryView({ entry: e, hash }: { entry: HelpEntry; hash: string }) {
  return (
    <details id={e.id} className="help-entry" open={hash === e.id || undefined}>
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
        <RichText text={e.fix} />
        {e.commands?.map((c, i) => (
          <CommandBlock key={i} cmd={{ code: c }} />
        ))}
        {e.fixAfter && <RichText text={e.fixAfter} />}
      </div>
    </details>
  );
}
