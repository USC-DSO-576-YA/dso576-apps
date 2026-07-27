"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SetupFooter } from "@/components/setup/SetupFooter";
import { OS, OS_LABEL, OS_LIST } from "@/content/site";

// /setup — the laptop-setup entry point (the old setup app's landing): pick
// your OS, then the guided pathway at /setup/[os]. Public.

function detectOS(): OS | null {
  if (typeof navigator === "undefined") return null;
  const ua = (navigator.userAgent + " " + navigator.platform).toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac") || ua.includes("iphone") || ua.includes("ipad")) return "mac";
  if (ua.includes("linux") || ua.includes("x11")) return "linux";
  return null;
}

export default function SetupLanding() {
  const [suggested, setSuggested] = useState<OS | null>(null);

  useEffect(() => {
    setSuggested(detectOS());
  }, []);

  return (
    <div className="setup-area">
      <div className="container">
        <section className="hero">
          <div className="kicker">USC Marshall · DSO 576</div>
          <h1>Get your laptop ready for DSO-576</h1>
          <p className="lede">No experience needed — you only copy and paste.</p>
        </section>

        <section className="summary">
          <p>By the end you&apos;ll have, all free:</p>
          <ul>
            <li>A GitHub account, connected to your computer</li>
            <li>VS Code — the editor you&apos;ll write in</li>
            <li>Python and the course&apos;s AI coding assistants, set up for you</li>
            <li>Every course tool installed and checked — proof it all works</li>
          </ul>
          <p className="muted">
            We walk you through it one step at a time. Pick your computer to start. No
            access code needed — you can finish setup before yours arrives.
          </p>
        </section>

        <h2 className="os-pick-title">First, pick your computer</h2>
        <div className="os-picker">
          {OS_LIST.map((os) => (
            <Link
              key={os}
              href={`/setup/${os}`}
              className={`os-card${suggested === os ? " suggested" : ""}`}
            >
              <span className="os-name">{OS_LABEL[os]}</span>
              {suggested === os && <span className="os-tag">detected</span>}
            </Link>
          ))}
        </div>
        <p className="muted os-pick-hint">
          Not sure? On a Mac: Apple menu → About This Mac. On Windows: press the Windows key and
          type &ldquo;About your PC&rdquo;.
        </p>

        <div className="secondary-links">
          <Link href="/help">Setup &amp; IT help</Link>
        </div>
      </div>
      <SetupFooter />
    </div>
  );
}
