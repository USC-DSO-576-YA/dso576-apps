"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Header, Footer } from "@/components/Chrome";
import { CommandBlock } from "@/components/CommandBlock";
import { StuckDrawer } from "@/components/StuckDrawer";
import { getStages } from "@/content/stages";
import type { Stage, Step } from "@/content/types";
import { OS, OS_LABEL } from "@/content/site";
import { loadDone, saveDone, loadDetail, saveDetail } from "@/lib/progress";

export function Pathway({ os }: { os: OS }) {
  const router = useRouter();
  const stages = useMemo(() => getStages(os), [os]);

  const [done, setDone] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const key = (stageId: string, stepId: string) => `${stageId}/${stepId}`;
  const stageDone = (s: Stage) => s.steps.every((st) => done.has(key(s.id, st.id)));

  // Load saved state once.
  useEffect(() => {
    const d = loadDone(os);
    setDone(d);
    setDetail(loadDetail());
    // Open the first not-yet-complete stage.
    const firstOpen =
      stages.find((s) => !s.steps.every((st) => d.has(`${s.id}/${st.id}`)))?.id ?? stages[0].id;
    setExpanded(firstOpen);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [os]);

  function persist(next: Set<string>) {
    setDone(new Set(next));
    saveDone(os, next);
  }

  function toggleStep(stage: Stage, step: Step) {
    const k = key(stage.id, step.id);
    const next = new Set(done);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    persist(next);
    // If this completed the stage, advance to the next one.
    if (stage.steps.every((st) => next.has(key(stage.id, st.id)))) {
      const idx = stages.findIndex((s) => s.id === stage.id);
      const nextStage = stages[idx + 1];
      if (nextStage) setExpanded(nextStage.id);
    }
  }

  function skipStage(stage: Stage) {
    const next = new Set(done);
    stage.steps.forEach((st) => next.add(key(stage.id, st.id)));
    persist(next);
    const idx = stages.findIndex((s) => s.id === stage.id);
    const nextStage = stages[idx + 1];
    if (nextStage) setExpanded(nextStage.id);
  }

  function changeOS() {
    if (window.confirm(`Switch to a different computer? Your ${OS_LABEL[os]} progress is saved.`)) {
      router.push("/");
    }
  }

  const totalSteps = stages.reduce((n, s) => n + s.steps.length, 0);
  const doneSteps = done.size;
  const pct = totalSteps ? Math.round((doneSteps / totalSteps) * 100) : 0;
  const currentIdx = Math.max(
    0,
    stages.findIndex((s) => s.id === expanded)
  );
  const mainStages = stages.filter((s) => typeof s.num === "number").length;

  if (!ready) {
    // Avoid a hydration flash; render the shell.
    return (
      <>
        <Header />
        <main className="container" style={{ minHeight: "60vh" }} />
        <Footer />
      </>
    );
  }

  return (
    <>
      <Header />

      <div className="pathway-top">
        <div className="container">
          <div className="progress-wrap">
            <div className="progress-label">
              {pct}% done · Stage {Math.min(currentIdx + 1, mainStages)} of {mainStages}
            </div>
            <div className="progress-bar">
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              checked={detail}
              onChange={(e) => {
                setDetail(e.target.checked);
                saveDetail(e.target.checked);
              }}
            />
            Show detailed help
          </label>
        </div>
      </div>

      <main className="container pathway">
        <div className="os-switch">
          Setting up <b>{OS_LABEL[os]}</b>.{" "}
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              changeOS();
            }}
          >
            Change computer
          </a>
        </div>

        {stages.map((stage) => {
          const isDone = stageDone(stage);
          const isOpen = expanded === stage.id;
          return (
            <section key={stage.id} className={`stage${isDone ? " done" : ""}${isOpen ? " expanded" : ""}`}>
              <button
                className="stage-head"
                aria-expanded={isOpen}
                onClick={() => setExpanded(isOpen ? null : stage.id)}
              >
                <span className={`num${stage.optional ? " optional" : ""}`} aria-hidden="true">
                  {isDone ? "✓" : stage.num}
                </span>
                <span className="titles">
                  <b>{stage.title}</b>
                  {stage.intro && <small>{stage.intro}</small>}
                </span>
                {stage.optional && <span className="tag-pill">optional</span>}
                {stage.skippable && !isDone && <span className="tag-pill">skippable</span>}
                <span className="chev" aria-hidden="true">
                  ›
                </span>
              </button>

              {isOpen && (
                <div className="stage-body">
                  {stage.skippable && (
                    <div className="skip-row">
                      <button onClick={() => skipStage(stage)}>I already know this — skip →</button>
                    </div>
                  )}
                  {stage.steps.map((step, i) => (
                    <StepView
                      key={step.id}
                      step={step}
                      index={i}
                      total={stage.steps.length}
                      detail={detail}
                      checked={done.has(key(stage.id, step.id))}
                      onToggle={() => toggleStep(stage, step)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}

        <p className="muted" style={{ marginTop: 22, fontSize: 14 }}>
          Finished? Bookmark this page — the <a href="/help">Help section</a> stays useful all
          semester.
        </p>
      </main>

      <StuckDrawer />
      <Footer />
    </>
  );
}

function StepView({
  step,
  index,
  total,
  detail,
  checked,
  onToggle,
}: {
  step: Step;
  index: number;
  total: number;
  detail: boolean;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="step">
      <h3>
        <span className="stepnum">
          {index + 1}/{total}
        </span>
        {step.title}
      </h3>
      {step.body && <p>{step.body}</p>}

      {step.commands?.map((c, i) => (
        <CommandBlock key={i} cmd={c} />
      ))}

      {step.note && <div className="note">{step.note}</div>}

      {step.link && (
        <p>
          <a className="btn btn-primary" href={step.link.href} target="_blank" rel="noopener noreferrer">
            {step.link.text} ↗
          </a>
        </p>
      )}

      {step.whatYouSee && (
        <details className="acc">
          <summary>
            <span className="mk">›</span> What you should see
          </summary>
          <div className="acc-body">{step.whatYouSee}</div>
        </details>
      )}

      {step.explain &&
        (detail ? (
          <div className="note" style={{ background: "var(--panel)", borderColor: "var(--border)" }}>
            {step.explain}
          </div>
        ) : (
          <details className="acc">
            <summary>
              <span className="mk">›</span> Explain this
            </summary>
            <div className="acc-body">{step.explain}</div>
          </details>
        ))}

      {step.didntWork && (
        <details className="acc didnt">
          <summary>
            <span className="mk">›</span> It didn&apos;t work?
          </summary>
          <div className="acc-body">{step.didntWork}</div>
        </details>
      )}

      {(step.commands || step.link) && (
        <label className="checkrow">
          <input type="checkbox" checked={checked} onChange={onToggle} />
          {checked ? "Done" : "I did this"}
        </label>
      )}
      {!step.commands && !step.link && (
        <label className="checkrow">
          <input type="checkbox" checked={checked} onChange={onToggle} />
          {checked ? "Got it" : "Got it"}
        </label>
      )}
    </div>
  );
}
