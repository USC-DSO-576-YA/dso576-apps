"use client";

// Student identity entry. The primary path is picking your name from the class
// roster (one tap → matched cleanly for grading). Students who aren't on the
// roster yet can add themselves through a deliberately heavier flow (name →
// email → cohort → review → confirm) so the entry is intentional and complete.
// The chosen identity is remembered (localStorage) so it's one tap next class.

import { useMemo, useState } from "react";
import { COHORTS } from "@/lib/cohorts";

export interface Identity {
  name: string;
  email: string | null;
  cohort: string | null; // canonical cohort label, or null (roster fills it server-side)
  source: "roster" | "self";
}

type Step = "pick" | "add" | "review";

export default function IdentityField({
  names,
  identity,
  onSet,
  onClear,
  disabled,
}: {
  names: string[];
  identity: Identity | null;
  onSet: (id: Identity) => void;
  onClear: () => void;
  disabled?: boolean;
}) {
  const hasRoster = names.length > 0;
  // Until the student navigates, the step follows hasRoster *reactively* — the
  // roster list loads async, so a fixed initial value could strand a rostered
  // student on the add form. Once they click anything, `stepState` sticks.
  const [stepState, setStep] = useState<Step | null>(null);
  const step: Step = stepState ?? (hasRoster ? "pick" : "add");
  const [query, setQuery] = useState("");
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [addCohort, setAddCohort] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? names.filter((n) => n.toLowerCase().includes(q)) : names;
    return list.slice(0, 50);
  }, [names, query]);

  // ---- Confirmed: show who you are, with a way to change. ----
  if (identity) {
    return (
      <div className="identity-confirmed">
        <div>
          <div className="who">{identity.name}</div>
          <div className="small muted">
            {identity.cohort ? identity.cohort : identity.source === "roster" ? "On the class roster" : "Added by you"}
          </div>
        </div>
        <button type="button" className="secondary small-btn" onClick={onClear} disabled={disabled}>
          Not you?
        </button>
      </div>
    );
  }

  const startAdd = () => {
    setAddName(query.trim());
    setAddEmail("");
    setAddCohort("");
    setErr(null);
    setStep("add");
  };

  const toReview = () => {
    if (!addName.trim()) { setErr("Please enter your full name."); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addEmail.trim())) { setErr("Please enter a valid email."); return; }
    if (!addCohort) { setErr("Please choose your section."); return; }
    setErr(null);
    setStep("review");
  };

  const cohortLabelFor = (id: string) => COHORTS.find((c) => c.id === id)?.label ?? "";

  // ---- Review & confirm (the deliberate extra step). ----
  if (step === "review") {
    return (
      <div className="identity-add">
        <h3 style={{ marginTop: 0 }}>Please confirm your details</h3>
        <p className="small muted">These are saved with your answers so your instructor can match them.</p>
        <ul style={{ margin: "10px 0 16px", paddingLeft: 18 }}>
          <li><strong>Name:</strong> {addName.trim()}</li>
          <li><strong>Email:</strong> {addEmail.trim()}</li>
          <li><strong>Section:</strong> {cohortLabelFor(addCohort)}</li>
        </ul>
        <div className="row">
          <button
            type="button"
            onClick={() =>
              onSet({ name: addName.trim(), email: addEmail.trim(), cohort: cohortLabelFor(addCohort), source: "self" })
            }
            disabled={disabled}
          >
            Confirm &amp; continue
          </button>
          <button type="button" className="secondary" onClick={() => setStep("add")} disabled={disabled}>
            Edit
          </button>
        </div>
      </div>
    );
  }

  // ---- Add yourself (off-roster). ----
  if (step === "add") {
    return (
      <div className="identity-add">
        <div className="spread">
          <h3 style={{ margin: 0 }}>Add your details</h3>
          {hasRoster && (
            <button type="button" className="copy-btn" onClick={() => { setErr(null); setStep("pick"); }}>
              ← Back to roster
            </button>
          )}
        </div>
        <p className="small muted" style={{ marginTop: 4 }}>
          {hasRoster ? "Not on the roster yet? Add yourself here." : "Enter your details so your response can be credited."}
        </p>
        {err && <p className="error small">{err}</p>}
        <div className="field-block" style={{ marginTop: 8 }}>
          <label htmlFor="add-name">Full name</label>
          <input id="add-name" type="text" value={addName} disabled={disabled} onChange={(e) => setAddName(e.target.value)} placeholder="Ava Martinez" />
        </div>
        <div className="field-block">
          <label htmlFor="add-email">Email</label>
          <input id="add-email" type="email" value={addEmail} disabled={disabled} onChange={(e) => setAddEmail(e.target.value)} placeholder="you@usc.edu" />
        </div>
        <div className="field-block">
          <label id="cohort-label">Section</label>
          <div role="radiogroup" aria-labelledby="cohort-label" aria-required="true">
            {COHORTS.map((c) => (
              <label key={c.id} className={`choice cohort-choice${addCohort === c.id ? " selected" : ""}`}>
                <input type="radio" name="cohort" value={c.id} checked={addCohort === c.id} disabled={disabled} onChange={() => setAddCohort(c.id)} />
                <span>{c.label}</span>
              </label>
            ))}
          </div>
        </div>
        <button type="button" onClick={toReview} disabled={disabled}>Review →</button>
      </div>
    );
  }

  // ---- Pick from roster (default when a roster exists). ----
  return (
    <div className="field-block">
      <label htmlFor="roster-search">Find your name</label>
      <input
        id="roster-search"
        type="text"
        value={query}
        disabled={disabled}
        autoComplete="off"
        placeholder="Start typing your name…"
        onChange={(e) => setQuery(e.target.value)}
      />
      {query.trim() && (
        <div className="roster-list">
          {filtered.map((n) => (
            <button key={n} type="button" disabled={disabled} onClick={() => onSet({ name: n, email: null, cohort: null, source: "roster" })}>
              {n}
            </button>
          ))}
          {filtered.length === 0 && <div className="small muted" style={{ padding: "12px 14px" }}>No match.</div>}
        </div>
      )}
      <p className="small muted" style={{ marginTop: 10 }}>
        Don&apos;t see your name?{" "}
        <button type="button" className="copy-btn" onClick={startAdd} disabled={disabled}>I&apos;m not on the roster →</button>
      </p>
    </div>
  );
}
