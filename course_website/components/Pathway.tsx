"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Header, Footer } from "@/components/Chrome";
import { CommandBlock } from "@/components/CommandBlock";
import { getStages } from "@/content/stages";
import type { Stage, Step } from "@/content/types";
import { OS, OS_LABEL } from "@/content/site";
import { loadMode, saveMode, loadDone, saveDone, type Mode } from "@/lib/progress";

export function Pathway({ os }: { os: OS }) {
  const router = useRouter();
  const allStages = useMemo(() => getStages(os), [os]);

  const [mode, setModeState] = useState<Mode>("walk"); // deterministic for SSR
  const [open, setOpen] = useState<string>(allStages[0]?.id ?? "");
  const [done, setDone] = useState<Set<string>>(new Set());

  useEffect(() => {
    const saved = loadMode();
    if (saved) setModeState(saved);
    setDone(loadDone(os));
  }, [os]);

  function setMode(m: Mode) {
    setModeState(m);
    saveMode(m);
  }

  const key = (stageId: string, stepId: string) => `${stageId}/${stepId}`;
  function toggle(stageId: string, stepId: string) {
    const kk = key(stageId, stepId);
    const next = new Set(done);
    next.has(kk) ? next.delete(kk) : next.add(kk);
    setDone(next);
    saveDone(os, next);
  }

  function changeOS() {
    if (window.confirm(`Switch to a different computer? (Your progress is saved.)`)) {
      router.push("/");
    }
  }

  const walkStages = allStages;
  const expertStages = allStages.filter((s) => !s.beginnerOnly);
  const visibleSteps = (s: Stage, expert: boolean) =>
    s.steps.filter((st) => !expert || !st.beginnerOnly);

  // Essential-step progress (walk mode only).
  const essentialAll = walkStages.flatMap((s) => s.steps.filter((st) => st.essential).map((st) => key(s.id, st.id)));
  const totalEss = essentialAll.length;
  const doneEss = essentialAll.filter((kk) => done.has(kk)).length;
  const pct = totalEss ? Math.round((doneEss / totalEss) * 100) : 0;
  const stageComplete = (s: Stage) => {
    const ess = s.steps.filter((st) => st.essential);
    return ess.length > 0 && ess.every((st) => done.has(key(s.id, st.id)));
  };

  function openAndScroll(id: string) {
    setOpen(id);
    requestAnimationFrame(() => {
      document.getElementById("ch-" + id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  return (
    <>
      <Header />

      <div className="bar">
        <div className="container">
          <span className="muted">
            {OS_LABEL[os]} ·{" "}
            <a href="#" onClick={(e) => (e.preventDefault(), changeOS())}>
              change
            </a>
          </span>
          {mode === "walk" ? (
            <span className="muted">
              Step-by-step ·{" "}
              <a href="#" onClick={(e) => (e.preventDefault(), setMode("expert"))}>
                experienced? show all commands
              </a>
            </span>
          ) : (
            <span className="muted">
              All commands ·{" "}
              <a href="#" onClick={(e) => (e.preventDefault(), setMode("walk"))}>
                switch to step-by-step
              </a>
            </span>
          )}
        </div>
      </div>

      {mode === "walk" ? (
        <main className="container walk">
          <div className="walkprog">
            <div className="progress-bar">
              <i style={{ width: `${pct}%` }} />
            </div>
            <span className="muted">
              {doneEss} of {totalEss} key steps done
            </span>
          </div>
          <p className="muted walk-intro">
            Open each step, run it, then check it off. The checkboxes are the steps you must not skip.
          </p>
          {walkStages.map((stage, i) => {
            const isOpen = open === stage.id;
            const next = walkStages[i + 1];
            const complete = stageComplete(stage);
            return (
              <section key={stage.id} id={"ch-" + stage.id} className={`wchapter${isOpen ? " open" : ""}`}>
                <button
                  className="wchapter-h"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? "" : stage.id)}
                >
                  <span className={`cnum${complete ? " ok" : ""}`}>{complete ? "✓" : stage.num}</span>
                  <span className="wtitle">
                    <b>{stage.title}</b>
                    {stage.intro && <small>{stage.intro}</small>}
                  </span>
                  <span className="chev" aria-hidden="true">
                    {isOpen ? "−" : "+"}
                  </span>
                </button>
                {isOpen && (
                  <div className="wbody">
                    {visibleSteps(stage, false).map((step) => (
                      <StepView
                        key={step.id}
                        step={step}
                        expert={false}
                        checked={done.has(key(stage.id, step.id))}
                        onToggle={() => toggle(stage.id, step.id)}
                      />
                    ))}
                    {next ? (
                      <button className="btn btn-primary nextbtn" onClick={() => openAndScroll(next.id)}>
                        Next: {next.title} →
                      </button>
                    ) : (
                      <p className="muted" style={{ marginTop: 14 }}>
                        That&apos;s everything. Bookmark this page — the <Link href="/help">Help section</Link>{" "}
                        stays useful all semester.
                      </p>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </main>
      ) : (
        <main className="container flow">
          <p className="muted walk-intro">All commands in order. Copy each, top to bottom.</p>
          {expertStages.map((stage) => (
            <section key={stage.id} className="chapter">
              <div className="chapter-h">
                <span className="cnum">{stage.num}</span>
                <h2>{stage.title}</h2>
              </div>
              {visibleSteps(stage, true).map((step) => (
                <StepView key={step.id} step={step} expert={true} />
              ))}
            </section>
          ))}
          <p className="muted end-note">
            Done? Bookmark this page — the <Link href="/help">Help section</Link> stays useful all semester.
          </p>
        </main>
      )}

      <Footer />
    </>
  );
}

function StepView({
  step,
  expert,
  checked,
  onToggle,
}: {
  step: Step;
  expert: boolean;
  checked?: boolean;
  onToggle?: () => void;
}) {
  const showCheck = !expert && step.essential && onToggle;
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
      {!expert && step.body && <p className="lead2">{step.body}</p>}

      {step.commands?.map((c, i) => (
        <CommandBlock key={i} cmd={c} />
      ))}

      {step.link && (
        <p>
          <a className="btn btn-primary" href={step.link.href} target="_blank" rel="noopener noreferrer">
            {step.link.text}
          </a>
        </p>
      )}

      {step.note && <div className="note">{step.note}</div>}

      {step.whatYouSee && (
        <p className="result">
          <span>You&apos;ll see:</span> {step.whatYouSee}
        </p>
      )}

      {!expert && step.explain && (
        <details className="trouble">
          <summary>Why this step?</summary>
          <div>{step.explain}</div>
        </details>
      )}

      {step.didntWork && (
        <details className="trouble">
          <summary>Didn&apos;t work?</summary>
          <div>{step.didntWork}</div>
        </details>
      )}
    </div>
  );
}
