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
          <h1>Get your laptop ready for DSO-576</h1>
          <p className="lead">No experience needed — you only copy and paste.</p>
          <p className="reassure-line">About 30–40 minutes · all free · just copy and paste</p>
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
