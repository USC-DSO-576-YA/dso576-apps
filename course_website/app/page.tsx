"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer } from "@/components/Chrome";
import { OS, OS_LABEL, OS_LIST } from "@/content/site";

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

  useEffect(() => {
    setSuggested(detectOS());
  }, []);

  return (
    <>
      <Header />
      <main className="container">
        <section className="hero">
          <p className="hero-eyebrow">USC Marshall · DSO-576</p>
          <h1>Get your laptop ready for DSO-576</h1>
          <p className="lead">No experience needed — you only copy and paste.</p>
        </section>

        <section className="summary">
          <p>By the end you&apos;ll have, all free:</p>
          <ul>
            <li>A GitHub account, connected to your computer</li>
            <li>VS Code — the editor you&apos;ll write in</li>
            <li>Python and the course&apos;s AI coding assistants, set up for you</li>
            <li>Your own course project, ready to go</li>
          </ul>
          <p className="muted">
            We walk you through it one step at a time. Pick your computer to start.
          </p>
        </section>

        <h2 style={{ textAlign: "center", marginTop: 28 }}>First, pick your computer</h2>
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
        <p className="muted" style={{ textAlign: "center", fontSize: 14 }}>
          Not sure? On a Mac: Apple menu → About This Mac. On Windows: press the Windows key and type
          &ldquo;About your PC&rdquo;.
        </p>

        <div className="secondary-links">
          <Link href="/help">IT help</Link>
          <Link href="/glossary">Glossary</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
