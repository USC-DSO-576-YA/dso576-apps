"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Header, Footer } from "@/components/Chrome";
import { CommandBlock } from "@/components/CommandBlock";
import { getStages } from "@/content/stages";
import type { Stage, Step } from "@/content/types";
import { OS, OS_LABEL } from "@/content/site";
import { loadDone, saveDone, loadLevel, saveLevel, type Level } from "@/lib/progress";

export function Pathway({ os }: { os: OS }) {
  const router = useRouter();
  const allStages = useMemo(() => getStages(os), [os]);

  const [level, setLevel] = useState<Level | null>(null);
  const [decided, setDecided] = useState(false); // have we read localStorage yet
  const [done, setDone] = useState<Set<string>>(new Set());

  useEffect(() => {
    setLevel(loadLevel());
    setDone(loadDone(os));
    setDecided(true);
  }, [os]);

  function chooseLevel(l: Level) {
    setLevel(l);
    saveLevel(l);
  }

  const k = (stageId: string, stepId: string) => `${stageId}/${stepId}`;
  function toggle(stage: Stage, step: Step) {
    const key = k(stage.id, step.id);
    const next = new Set(done);
    next.has(key) ? next.delete(key) : next.add(key);
    setDone(next);
    saveDone(os, next);
  }

  function changeOS() {
    if (window.confirm(`Switch to a different computer? Your ${OS_LABEL[os]} progress is saved.`)) {
      router.push("/");
    }
  }

  // Wait until we've read localStorage to avoid a flash of the wrong view.
  if (!decided) {
    return (
      <>
        <Header />
        <main className="container" style={{ minHeight: "50vh" }} />
        <Footer />
      </>
    );
  }

  // First visit (no saved level): ask the one question.
  if (level === null) {
    return (
      <>
        <Header />
        <main className="container">
          <div className="gate">
            <p className="gate-os">Setting up {OS_LABEL[os]}</p>
            <h1>How should we guide you?</h1>
            <div className="gate-opts">
              <button className="gate-card primary" onClick={() => chooseLevel("quick")}>
                <b>Just give me the commands</b>
                <span>For anyone who&apos;s opened a terminal before. A short list to copy and run.</span>
              </button>
              <button className="gate-card" onClick={() => chooseLevel("guided")}>
                <b>Walk me through every step</b>
                <span>New to all this? Full explanations, screenshots of what to expect, and a checklist.</span>
              </button>
            </div>
            <p className="muted gate-foot">You can switch anytime. Most people pick the first one.</p>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  const guided = level === "guided";
  const stages = allStages.filter((s) => guided || !s.beginnerOnly);
  const visibleSteps = (s: Stage) => s.steps.filter((st) => guided || !st.beginnerOnly);

  const totalSteps = stages.reduce((n, s) => n + visibleSteps(s).length, 0);
  const doneSteps = guided ? done.size : 0;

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
          {guided ? (
            <span className="muted">
              {doneSteps}/{totalSteps} done ·{" "}
              <a href="#" onClick={(e) => (e.preventDefault(), chooseLevel("quick"))}>
                switch to quick
              </a>
            </span>
          ) : (
            <span className="muted">
              Quick setup ·{" "}
              <a href="#" onClick={(e) => (e.preventDefault(), chooseLevel("guided"))}>
                new to this? walk me through it
              </a>
            </span>
          )}
        </div>
      </div>

      <main className="container flow">
        {stages.map((stage) => (
          <section key={stage.id} className="chapter">
            <div className="chapter-h">
              <span className="cnum">{stage.num}</span>
              <h2>{stage.title}</h2>
            </div>
            {stage.steps.length > 0 &&
              visibleSteps(stage).map((step) => (
                <StepView
                  key={step.id}
                  step={step}
                  guided={guided}
                  checked={done.has(k(stage.id, step.id))}
                  onToggle={() => toggle(stage, step)}
                />
              ))}
          </section>
        ))}

        <p className="muted end-note">
          Done? Bookmark this page — the <Link href="/help">Help section</Link> stays useful all
          semester.
        </p>
      </main>

      <Footer />
    </>
  );
}

function StepView({
  step,
  guided,
  checked,
  onToggle,
}: {
  step: Step;
  guided: boolean;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="step2">
      <h4>{step.title}</h4>
      {step.body && <p className="lead2">{step.body}</p>}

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

      {guided && step.explain && <p className="explain2">{step.explain}</p>}

      {step.didntWork && (
        <details className="trouble">
          <summary>Didn&apos;t work?</summary>
          <div>{step.didntWork}</div>
        </details>
      )}

      {guided && (step.commands || step.link) && (
        <label className="checkrow">
          <input type="checkbox" checked={checked} onChange={onToggle} />
          {checked ? "Done" : "Mark done"}
        </label>
      )}
    </div>
  );
}
