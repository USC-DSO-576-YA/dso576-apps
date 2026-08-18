"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CommandBlock } from "@/components/setup/CommandBlock";
import { RichText, inlineNodes } from "@/components/setup/RichText";
import { AccountStep } from "@/components/setup/AccountStep";
import OnboardingComplete from "@/components/setup/OnboardingComplete";
import { SetupFooter } from "@/components/setup/SetupFooter";
import { StuckHelp } from "@/components/setup/StuckHelp";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import { getStages } from "@/content/stages";
import type { Stage, Step } from "@/content/types";
import { OS, OS_LABEL } from "@/content/site";
import { loadMode, saveMode, loadDone, saveDone, type Mode } from "@/lib/setup/progress";

// The guided setup pathway (ported from course_website components/Pathway.tsx).
// Step progression stays device-local (lib/setup/progress); the old
// localStorage PROFILE cache died — signed-in state comes from /api/auth/me
// (the account step signs students in via THE one sign-in function, plan §3).

const ACK = "__ack"; // synthetic "I've read this" key for reading-only chapters

export function Pathway({ os }: { os: OS }) {
  const router = useRouter();
  const allStages = useMemo(() => getStages(os), [os]);

  const [mode, setModeState] = useState<Mode>("walk"); // deterministic for SSR
  const [open, setOpen] = useState<string>(allStages[0]?.id ?? "");
  const [done, setDone] = useState<Set<string>>(new Set());
  const [lockedHint, setLockedHint] = useState<string>(""); // stage id a user tried to skip to
  // Signed-in state comes from /api/auth/me (a failed check just renders the
  // signed-out bar); refreshMe re-checks after the account step signs in.
  const { identity, sectionLabel, retry: refreshMe } = useAccountAuth();
  // Signed-in indicator: the pill carries the HANDLE (Peng, 2026-08-17 — the
  // student's name in this app, so they can see which account they are in) and
  // the section label. The access code is never shown anywhere.
  const me = identity ? { handle: identity.handle, sectionLabel } : null;

  const key = (stageId: string, stepId: string) => `${stageId}/${stepId}`;

  const walkStages = allStages;

  // ----- completion / gating helpers ----------------------------------------
  const essentialOf = (s: Stage) => s.steps.filter((st) => st.essential);
  const hasEssentials = (s: Stage) => essentialOf(s).length > 0;
  const stageComplete = (s: Stage, d: Set<string> = done) =>
    hasEssentials(s)
      ? essentialOf(s).every((st) => d.has(key(s.id, st.id)))
      : d.has(key(s.id, ACK));

  // The frontier: required stages up to and including the first incomplete one
  // are unlocked; required stages after that are locked until you finish in
  // order. Optional add-ons are never gated.
  //
  // A chapter with NO essential steps never gates (2026-08-17). It used to:
  // `stageComplete` falls back to a synthetic `__ack` key whose only writer is
  // the chapter's own "Next" button, so a student who read chapter 4, correctly
  // decided to skip it — the chapter itself says to, if you are off campus —
  // and scrolled on, met a 🔒 on chapter 5 with no checkbox anywhere to explain
  // what was missing. That is the same dead end the 2026-08-17 rewrite set out
  // to remove by dropping that chapter's essential steps; dropping them did not
  // drop the gate. Gating is now driven only by chapters that actually ask for
  // something. The `__ack` key still drives the ✓ badge.
  const firstIncomplete = (() => {
    const i = walkStages.findIndex((s) => !s.optional && hasEssentials(s) && !stageComplete(s));
    return i === -1 ? walkStages.length : i;
  })();
  const isUnlocked = (i: number) => Boolean(walkStages[i]?.optional) || i <= firstIncomplete;

  useEffect(() => {
    const savedMode = loadMode();
    if (savedMode) setModeState(savedMode);
    const d = loadDone(os);
    setDone(d);
    // Land returning students on their current chapter.
    const i = walkStages.findIndex((s) => !s.optional && !stageComplete(s, d));
    setOpen(walkStages[i === -1 ? 0 : i]?.id ?? walkStages[0]?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [os]);

  function setMode(m: Mode) {
    setModeState(m);
    saveMode(m);
  }

  function toggle(stageId: string, stepId: string) {
    const kk = key(stageId, stepId);
    const next = new Set(done);
    if (next.has(kk)) next.delete(kk);
    else next.add(kk);
    setDone(next);
    saveDone(os, next);
  }

  function markAck(stageId: string) {
    const kk = key(stageId, ACK);
    if (done.has(kk)) return;
    const next = new Set(done);
    next.add(kk);
    setDone(next);
    saveDone(os, next);
  }

  function changeOS() {
    if (window.confirm(`Switch to a different computer? (Your progress is saved.)`)) {
      router.push("/setup");
    }
  }

  const expertStages = allStages.filter((s) => !s.beginnerOnly);
  const visibleSteps = (s: Stage, expert: boolean) =>
    s.steps.filter((st) => !expert || !st.beginnerOnly);

  // Essential-step progress (walk mode only).
  const essentialAll = walkStages.flatMap((s) => essentialOf(s).map((st) => key(s.id, st.id)));
  const totalEss = essentialAll.length;
  const doneEss = essentialAll.filter((kk) => done.has(kk)).length;
  const pct = totalEss ? Math.round((doneEss / totalEss) * 100) : 0;

  function openStage(id: string, i: number) {
    if (!isUnlocked(i)) {
      setLockedHint((cur) => (cur === id ? "" : id));
      return;
    }
    setLockedHint("");
    setOpen((cur) => (cur === id ? "" : id));
  }

  function goNext(stage: Stage, next: Stage | undefined) {
    if (!hasEssentials(stage)) markAck(stage.id);
    if (next) {
      setOpen(next.id);
      requestAnimationFrame(() => {
        document
          .getElementById("ch-" + next.id)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  function jumpToAccount() {
    const idx = walkStages.findIndex((s) => s.id === "course-material");
    if (idx >= 0 && isUnlocked(idx)) {
      setOpen("course-material");
      requestAnimationFrame(() =>
        document
          .getElementById("ch-course-material")
          ?.scrollIntoView({ behavior: "smooth", block: "start" })
      );
    }
  }

  return (
    <>
      {/* Every page needs exactly one h1 (a11y/landmark navigation); the
          pathway's visual hierarchy starts at the chapter h2s, so it's sr-only. */}
      <h1 className="sr-only">{OS_LABEL[os]} setup guide</h1>
      <div className="bar">
        <div className="bar-inner">
          <span className="muted">
            {OS_LABEL[os]} ·{" "}
            <button type="button" className="linklike" onClick={changeOS}>
              change
            </button>
          </span>

          {me && (
            <button
              type="button"
              className="linkpill"
              onClick={jumpToAccount}
              title="Jump to the account step"
            >
              Signed in · <b>{me.handle}</b>
              {me.sectionLabel ? <> · {me.sectionLabel}</> : ""} ✓
            </button>
          )}

          {mode === "walk" ? (
            <button type="button" className="modeswitch" onClick={() => setMode("expert")}>
              Experienced? Show all commands →
            </button>
          ) : (
            <button type="button" className="modeswitch" onClick={() => setMode("walk")}>
              ← Back to step-by-step
            </button>
          )}
        </div>
      </div>

      {mode === "walk" ? (
        <div className="container walk">
          <div className="walkprog">
            <div className="progress-bar">
              <i style={{ width: `${pct}%` }} />
            </div>
            <span className="muted">
              {doneEss} of {totalEss} key steps done
            </span>
          </div>
          {/* Kept short on purpose: chapter 1 ("Start here"), which renders
              directly below this line, explains how the checkboxes and the
              chapter unlocking work. This is only the legend for the counter. */}
          <p className="muted walk-intro">
            The checkboxes mark the steps you must not skip. Reading-only chapters don&apos;t add
            to the count — that&apos;s normal.
          </p>
          {walkStages.map((stage, i) => {
            const isOpen = open === stage.id && isUnlocked(i);
            const next = walkStages[i + 1];
            const complete = stageComplete(stage);
            const unlocked = isUnlocked(i);
            const blocked = hasEssentials(stage) && !complete;
            return (
              <section
                key={stage.id}
                id={"ch-" + stage.id}
                className={`wchapter${isOpen ? " open" : ""}${unlocked ? "" : " locked"}`}
              >
                <button
                  className="wchapter-h"
                  aria-expanded={isOpen}
                  onClick={() => openStage(stage.id, i)}
                >
                  <span className={`cnum${complete ? " ok" : ""}`} aria-hidden="true">
                    {complete ? "✓" : unlocked ? stage.num : "🔒"}
                  </span>
                  <span className="wtitle">
                    <b>{stage.title}</b>
                    {stage.intro && <small>{stage.intro}</small>}
                  </span>
                  <span className="chev" aria-hidden="true">
                    {unlocked ? (isOpen ? "−" : "+") : ""}
                  </span>
                </button>

                {!unlocked && lockedHint === stage.id && (
                  <div className="lockmsg">
                    Finish the chapter above first — that&apos;s how we make sure nothing important
                    gets skipped. In a hurry or already set up?{" "}
                    <button type="button" className="linklike" onClick={() => setMode("expert")}>
                      Show all commands
                    </button>{" "}
                    to jump ahead.
                  </div>
                )}

                {isOpen && (
                  <div className="wbody">
                    {visibleSteps(stage, false).map((step) => (
                      <StepView
                        key={step.id}
                        step={step}
                        expert={false}
                        checked={done.has(key(stage.id, step.id))}
                        onToggle={() => toggle(stage.id, step.id)}
                        onAuthChange={refreshMe}
                      />
                    ))}
                    {next ? (
                      <>
                        <button
                          className="btn btn-primary nextbtn"
                          disabled={blocked}
                          onClick={() => goNext(stage, next)}
                        >
                          Next: {next.title} →
                        </button>
                        {blocked && (
                          <p className="muted nexthint">
                            Check off the key steps above to continue.
                          </p>
                        )}
                      </>
                    ) : null}
                  </div>
                )}
              </section>
            );
          })}
          {/* THE finish card — one per mode, at the natural end of the flow.
              Gated on all key steps done. Owns the Go-to-HW CTA + extras card so
              nothing above competes with it (stage 9 keeps only the sign-in +
              a short home-base line). Signing in mid-page flips the account step
              to "Signed in ✓" and this card sits right below it. */}
          {totalEss > 0 && pct === 100 && (
            <OnboardingComplete signedIn={me !== null} />
          )}
        </div>
      ) : (
        <div className="container flow">
          <p className="muted walk-intro">All commands in order. Copy each, top to bottom.</p>
          {expertStages.map((stage) => (
            <section key={stage.id} className="chapter">
              <div className="chapter-h">
                <span className="cnum">{stage.num}</span>
                <h2>{stage.title}</h2>
              </div>
              {stage.intro && <p className="chapter-intro muted">{stage.intro}</p>}
              {visibleSteps(stage, true).map((step) => (
                <StepView key={step.id} step={step} expert={true} onAuthChange={refreshMe} />
              ))}
            </section>
          ))}
          {/* Same finish line as walk mode — incl. the prominent
              "other installs you'll probably need" card (both modes need it). */}
          <OnboardingComplete signedIn={me !== null} />
        </div>
      )}

      <StuckHelp />
      <SetupFooter />
    </>
  );
}

function StepView({
  step,
  expert,
  checked,
  onToggle,
  onAuthChange,
}: {
  step: Step;
  expert: boolean;
  checked?: boolean;
  onToggle?: () => void;
  onAuthChange?: () => void;
}) {
  const showCheck = !expert && step.essential && onToggle;
  // Expert mode is a terse commands digest: body text is dropped for steps
  // that have commands, but kept for command-less steps (account setups,
  // sign-ins) — otherwise those render as bare headers with no guidance.
  const showBody = Boolean(step.body) && (!expert || (!step.commands?.length && !step.widget));
  // Self-containment in condensed ("Show all commands") mode: when the fuller
  // `body` is dropped, show the one-line `why` in its place so no step reads as
  // a non-sequitur (Peng, 2026-07-27). Walk mode always shows `body`, so `why`
  // only ever surfaces in expert mode — no redundancy.
  const showWhy = expert && !showBody && Boolean(step.why);
  return (
    <div className={`step2${showCheck && checked ? " done" : ""}`}>
      <div className="step2-top">
        <h4>{step.title}</h4>
        {showCheck && (
          <button
            type="button"
            className={`checkbtn${checked ? " on" : ""}`}
            aria-pressed={checked}
            aria-label={checked ? "Done — click to undo" : "Mark this step done"}
            onClick={onToggle}
          >
            {checked ? "✓" : ""}
          </button>
        )}
      </div>
      {showWhy && <RichText className="lead2" text={step.why!} />}
      {showBody && <RichText className="lead2" text={step.body!} />}

      {step.list && step.list.length > 0 && (
        <ul className="step-list">
          {step.list.map((it) => (
            <li key={it}>{inlineNodes(it)}</li>
          ))}
        </ul>
      )}

      {step.commands?.map((c, i) => (
        <CommandBlock key={i} cmd={c} />
      ))}

      {/* ORDER MATTERS (2026-08-17). Anything a student must READ BEFORE acting
          has to render ABOVE the button that takes them off the page: `link`
          opens in a new tab, so a warning or note placed under it is never
          seen. The old order put helpLink first and warning/note last, which
          buried "the VPN rule is backwards" and "your GitHub username must be
          exact" under their own CTAs. Read-before-you-act (warning, note) →
          act (link, widget) → check/recover (whatYouSee, helpLink, details). */}
      {step.warning && (
        <div className="warn-callout" role="note">
          <p className="warn-title">
            <span aria-hidden="true">⚠</span> {step.warning.title}
          </p>
          <RichText text={step.warning.body} />
        </div>
      )}

      {step.note && <RichText className="note" text={step.note} />}

      {step.link && (
        <p>
          <a
            className="btn btn-primary"
            href={step.link.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {step.link.text}
          </a>
        </p>
      )}

      {step.widget === "account" && <AccountStep onAuthChange={onAuthChange} />}

      {step.whatYouSee && (
        <p className="result">
          <span>You&apos;ll see:</span> {inlineNodes(step.whatYouSee)}
        </p>
      )}

      {step.helpLink && (
        <p className="help-hint">
          <a href={`/help#${step.helpLink.id}`}>{step.helpLink.text}</a>
        </p>
      )}

      {!expert && step.explain && (
        <details className="trouble">
          <summary>Why this step?</summary>
          <RichText text={step.explain} />
        </details>
      )}

      {step.didntWork && (
        <details className="trouble">
          <summary>Didn&apos;t work?</summary>
          <RichText text={step.didntWork} />
        </details>
      )}
    </div>
  );
}
