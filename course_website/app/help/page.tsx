"use client";

import { useState } from "react";
import { Header, Footer } from "@/components/Chrome";
import { HELP_ENTRIES } from "@/content/help";
import { OS_LABEL, HELPDESK_EMAIL, HELPDESK_PHONE } from "@/content/site";

export default function HelpPage() {
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const entries = HELP_ENTRIES.filter((e) => {
    if (!query) return true;
    return (e.title + " " + e.symptom + " " + e.fix).toLowerCase().includes(query);
  });

  return (
    <>
      <Header />
      <main className="container">
        <div className="page-head">
          <h1>IT Help</h1>
          <p className="muted">
            Common problems and fixes for the course toolkit. Type to filter. New issues get added
            here through the semester.
          </p>
          <input
            className="search"
            placeholder="Search problems… (e.g. command not found, copilot, database)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search help"
          />
        </div>

        {entries.length === 0 && (
          <p className="muted">No match. Try a different word, or use the contacts below.</p>
        )}

        {entries.map((e) => (
          <details key={e.id} className="help-entry">
            <summary>
              {e.title}
              {e.os && e.os.map((o) => (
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
          <b>Still stuck?</b> Bring the exact command and the full error to office hours, or contact
          the Marshall HelpDesk: {HELPDESK_PHONE} · {HELPDESK_EMAIL}.
        </div>
      </main>
      <Footer />
    </>
  );
}
