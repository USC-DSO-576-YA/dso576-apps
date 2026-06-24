"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Header, Footer } from "@/components/Chrome";
import { CommandBlock } from "@/components/CommandBlock";
import { getStages } from "@/content/stages";
import type { Stage, Step } from "@/content/types";
import { OS, OS_LABEL } from "@/content/site";
import { loadMode, saveMode, type Mode } from "@/lib/progress";

export function Pathway({ os }: { os: OS }) {
  const router = useRouter();
  const allStages = useMemo(() => getStages(os), [os]);

  const [mode, setModeState] = useState<Mode>("walk"); // deterministic for SSR
  const [open, setOpen] = useState<string>(allStages[0]?.id ?? "");

  // Read the saved preference after mount.
  useEffect(() => {
    const saved = loadMode();
    if (saved) setModeState(saved);
  }, [os]);

  function setMode(m: Mode) {
    setModeState(m);
    saveMode(m);
  }

  function changeOS() {
    if (window.confirm(`Switch to a different computer? (Your choice of view is saved.)`)) {
      router.push("/");
    }
  }

  const walkStages = allStages; // walk-through shows everything
  const expertStages = allStages.filter((s) => !s.beginnerOnly);
  const visibleSteps = (s: Stage, expert: boolean) =>
    s.steps.filter((st) => !expert || !st.beginnerOnly);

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
          <p className="muted walk-intro">
            Click a step to open it. Do them top to bottom — each one has a button to the next.
          </p>
          {walkStages.map((stage, i) => {
            const isOpen = open === stage.id;
            const next = walkStages[i + 1];
            return (
              <section key={stage.id} id={"ch-" + stage.id} className={`wchapter${isOpen ? " open" : ""}`}>
                <button
                  className="wchapter-h"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? "" : stage.id)}
                >
                  <span className="cnum">{stage.num}</span>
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
                      <StepView key={step.id} step={step} expert={false} />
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

function StepView({ step, expert }: { step: Step; expert: boolean }) {
  return (
    <div className="step2">
      <h4>{step.title}</h4>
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
