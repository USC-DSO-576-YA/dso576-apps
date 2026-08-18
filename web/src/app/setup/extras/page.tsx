"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CommandBlock } from "@/components/setup/CommandBlock";
import { RichText } from "@/components/setup/RichText";
import { SetupFooter } from "@/components/setup/SetupFooter";
import { getExtras } from "@/content/stages";
import { OS, OS_LABEL, OS_LIST } from "@/content/site";

// /setup/extras — the OPTIONAL add-ons, moved off the required /setup pathway
// (Peng, 2026-07-27). Finishing the main /setup page is "done"; this page is
// where the optional-stage content now lives. Public. OS is detected (like the
// /setup landing) with a small toggle, since a few commands are per-OS.

function detectOS(): OS {
  if (typeof navigator === "undefined") return "mac";
  const ua = (navigator.userAgent + " " + navigator.platform).toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("linux") || ua.includes("x11")) return "linux";
  return "mac";
}

export default function SetupExtrasPage() {
  const [os, setOs] = useState<OS>("mac");

  useEffect(() => {
    setOs(detectOS());
  }, []);

  const extras = getExtras(os);

  return (
    <div className="setup-area">
      <div className="container">
        <section className="hero">
          <div className="kicker">USC Marshall · DSO 576</div>
          <h1>Optional add-ons</h1>
          <p className="lede">
            <b>Optional — you&rsquo;re already done with setup.</b> {extras.intro}
          </p>
        </section>

        <div className="bar">
          <div className="bar-inner">
            <span className="muted">Commands for:</span>
            {OS_LIST.map((o) => (
              <button
                key={o}
                type="button"
                className={`modeswitch${o === os ? " on" : ""}`}
                aria-pressed={o === os}
                onClick={() => setOs(o)}
              >
                {OS_LABEL[o]}
              </button>
            ))}
          </div>
        </div>

        <div className="flow">
          <section className="chapter">
            {extras.steps.map((step, i) => (
              <div key={step.id} className="step2">
                <div className="step2-top">
                  <h4>
                    <span className="extras-num" aria-hidden="true">
                      {i + 1}
                    </span>
                    {step.title}
                  </h4>
                </div>
                {/* RichText, not {text} (2026-08-17). This page rendered its
                    prose raw while the pathway rendered it through RichText, so
                    `code` and **bold** showed up as literal backticks and
                    asterisks here — which is exactly what shipped the moment a
                    note with markup was added. Same ordering rule as the
                    pathway too: read (note) before act (link), because the
                    link opens a new tab and nothing under it gets read. */}
                {step.body && <RichText className="lead2" text={step.body} />}

                {step.commands?.map((c, i) => (
                  <CommandBlock key={i} cmd={c} />
                ))}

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

                {step.explain && (
                  <details className="trouble">
                    <summary>Why / how</summary>
                    <RichText text={step.explain} />
                  </details>
                )}
              </div>
            ))}
          </section>

          <p className="muted end-note">
            Back to <Link href="/setup">Setup</Link> · your{" "}
            <Link href="/hw">HW page</Link> is where each week&rsquo;s work lives.
          </p>
        </div>

        <div className="secondary-links">
          <Link href="/help">Setup &amp; IT help</Link>
        </div>
      </div>
      <SetupFooter />
    </div>
  );
}
