"use client";

import PromptView from "../shared/PromptView";
import InputsBox from "../shared/InputsBox";
import QuestionFieldView from "@/components/shared/QuestionField";
import { PRESETS, toPreviewField, type LaunchTarget } from "./liveClass";

// The pre-open preview + launch card (split out of LiveClassTab.tsx): exactly
// what students will see, plus run name + time limit. All launch state stays
// lifted in LiveClassTab — nothing opens until onOpen (its confirmOpen).

export default function LaunchCard({
  launch,
  sectionLabel,
  sectionSelected,
  minutes,
  setMinutes,
  label,
  setLabel,
  title,
  setTitle,
  warmup,
  setWarmup,
  onOpen,
  onCancel,
}: {
  launch: LaunchTarget;
  sectionLabel: string;
  sectionSelected: boolean;
  minutes: number;
  setMinutes: (n: number) => void;
  label: string;
  setLabel: (s: string) => void;
  title: string;
  setTitle: (s: string) => void;
  warmup: boolean;
  setWarmup: (b: boolean) => void;
  onOpen: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="card admin-launch-card">
      <div className="admin-spread">
        <h2>
          {launch.mode === "blank"
            ? "Open a blank response box"
            : `Preview: ${launch.question.title}`}
        </h2>
        <button type="button" className="btn-link" onClick={onCancel}>
          ← Back
        </button>
      </div>
      <p className="small muted">
        Opening for <strong>{sectionLabel}</strong>.
        This is exactly what students will see. Nothing opens until you click{" "}
        <strong>Open for the class</strong>.
      </p>

      {/* Student-view preview: reuse the /class components + styles. */}
      <div className="work-area class-area admin-preview">
        {launch.mode === "blank" ? (
          <>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Heading students see (e.g. Discussion response)"
              aria-label="Heading shown to students"
              style={{ fontWeight: 700 }}
            />
            <p className="small muted">
              You pose the question aloud; students type their answer in the box below.
            </p>
            <div className="stack">
              <QuestionFieldView
                field={{
                  id: "response",
                  type: "text",
                  label: "Your response",
                  required: true,
                  size: null,
                  choices: null,
                }}
                value=""
                onChange={() => {}}
                disabled
              />
            </div>
          </>
        ) : (
          <>
            {launch.question.prompt.trim() && (
              <div className="qcontent">
                <PromptView text={launch.question.prompt} />
              </div>
            )}
            {launch.question.inputs && <InputsBox md={launch.question.inputs} />}
            <div className="stack">
              {launch.question.fields.map((f) => (
                <QuestionFieldView
                  key={f.id}
                  field={toPreviewField(f)}
                  value=""
                  onChange={() => {}}
                  disabled
                />
              ))}
            </div>
          </>
        )}
      </div>

      <label>
        Run name (for your CSV &amp; records)
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="06-25-end-of-class-reflection"
        />
      </label>
      <p className="small muted">
        Pre-filled from today&apos;s date — edit it so each run is distinct (the same question
        can be used in different classes).
      </p>

      <label id="launch-time-limit">Time limit</label>
      <div className="admin-row" role="group" aria-labelledby="launch-time-limit">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            className={minutes === p ? "btn btn-primary btn-small" : "btn btn-small"}
            onClick={() => setMinutes(p)}
          >
            {p}m
          </button>
        ))}
        <span className="muted small">or custom:</span>
        <input
          type="number"
          min={1}
          max={180}
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
          style={{ width: 90 }}
          aria-label="Custom minutes"
        />
        <span className="muted small">min</span>
      </div>

      <label className="admin-warmup-toggle">
        <input
          type="checkbox"
          checked={warmup}
          onChange={(e) => setWarmup(e.target.checked)}
        />{" "}
        Warm-up (doesn&apos;t count)
      </label>
      <p className="small muted">
        A warm-up question is excluded from participation on both sides — the
        held count and the submission count. Open session 1 as a warm-up so
        students without a code yet aren&apos;t penalized.
      </p>

      <div className="admin-row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpen}
          disabled={!sectionSelected || !Number.isFinite(minutes) || minutes < 1 || minutes > 180}
        >
          Open for the class ({Number.isFinite(minutes) ? minutes : "?"}m)
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
