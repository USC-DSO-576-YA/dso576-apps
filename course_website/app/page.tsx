"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer } from "@/components/Chrome";
import { OS, OS_LABEL, OS_LIST } from "@/content/site";
import { loadDone } from "@/lib/progress";

const OS_ICON: Record<OS, string> = { mac: "", windows: "⊞", linux: "🐧" };

function detectOS(): OS | null {
  if (typeof navigator === "undefined") return null;
  const ua = (navigator.userAgent + " " + navigator.platform).toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac") || ua.includes("iphone") || ua.includes("ipad")) return "mac";
  if (ua.includes("linux") || ua.includes("x11")) return "linux";
  return null;
}

export default function Landing() {
  const [suggested, setSuggested] = useState<OS | null>(null);
  const [resume, setResume] = useState<{ os: OS; count: number } | null>(null);

  useEffect(() => {
    setSuggested(detectOS());
    // Find the OS with the most progress, if any.
    let best: { os: OS; count: number } | null = null;
    for (const os of OS_LIST) {
      const c = loadDone(os).size;
      if (c > 0 && (!best || c > best.count)) best = { os, count: c };
    }
    setResume(best);
  }, []);

  return (
    <>
      <Header />
      <main className="container">
        <section className="hero">
          <h1>Let&apos;s get your laptop ready for DSO-576</h1>
          <p className="lead">One small step at a time. No computer experience needed — you only copy and paste.</p>
          <div className="reassure">
            <span>⏱️ about 30–40 minutes</span>
            <span>🆓 all free</span>
            <span>📋 just copy &amp; paste</span>
          </div>
        </section>

        {resume && (
          <div className="resume-banner">
            <span>
              👋 Welcome back — you&apos;ve done {resume.count} step{resume.count === 1 ? "" : "s"} on{" "}
              <b>{OS_LABEL[resume.os]}</b>.
            </span>
            <Link className="btn btn-primary" href={`/setup/${resume.os}`}>
              Resume →
            </Link>
          </div>
        )}

        <h2 style={{ textAlign: "center", marginTop: 30 }}>First, pick your computer</h2>
        <div className="os-picker">
          {OS_LIST.map((os) => (
            <Link
              key={os}
              href={`/setup/${os}`}
              className={`os-card${suggested === os ? " suggested" : ""}`}
            >
              <span className="os-icon" aria-hidden="true">
                {OS_ICON[os]}
              </span>
              <span className="os-name">{OS_LABEL[os]}</span>
              {suggested === os && <span className="os-tag">looks like yours</span>}
            </Link>
          ))}
        </div>
        <p className="muted" style={{ textAlign: "center", fontSize: 14 }}>
          Not sure? On a Mac: Apple menu → About This Mac. On Windows: press the Windows key and type
          &ldquo;About your PC&rdquo;.
        </p>

        <div className="secondary-links">
          <Link href="/help">🛠️ I just need IT help</Link>
          <Link href="/glossary">📖 What do these words mean?</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
