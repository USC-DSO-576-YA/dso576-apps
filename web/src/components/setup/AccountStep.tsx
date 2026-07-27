"use client";

import { useEffect, useRef, useState } from "react";
import { CommandBlock } from "@/components/setup/CommandBlock";
import SignInCard from "@/components/shared/SignInCard";
import { useAccountAuth } from "@/components/shared/useAccountAuth";
import { maskCode } from "@/lib/core/maskCode";
import { REPO_CLONE, REPO_FOLDER } from "@/content/site";

// The account step inside the setup pathway (FERPA de-identification plan §4.2).
// /setup NO LONGER creates accounts — the app is pseudonymous and pre-assigned,
// so this step is a SIGN-IN: the student enters the access code from their USC
// email (the shared code-only SignInCard). Once signed in it shows where they
// stand (masked code with Reveal, week-1 repo, clone command). The signup form
// + per-student provisioning copy get their fuller rewrite in a later wave.

interface RepoState {
  status: string; // pending | invited | error
  repo_url: string | null;
  repo_full_name: string | null;
}

interface ProvisionStatus {
  configured: boolean;
  provisionable: boolean;
  github_username: string | null;
  org: string | null;
  repo: RepoState | null;
  expected: { repo_full_name: string; clone_url: string; folder: string } | null;
}

export function AccountStep({ onAuthChange }: { onAuthChange?: () => void }) {
  const auth = useAccountAuth();
  const signedIn = !auth.loading && !auth.signedOut && auth.identity !== null;

  // Returning students: masked code, revealed on click via /api/auth/my-code.
  const [revealedCode, setRevealedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Provision status (signed-in only).
  const [prov, setProv] = useState<ProvisionStatus | null>(null);
  const [busy, setBusy] = useState(false);

  async function fetchStatus() {
    try {
      const r = await fetch("/api/setup/provision", { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as ({ ok?: boolean } & ProvisionStatus) | null;
      if (d?.ok) setProv(d);
    } catch {
      /* leave prov null — the UI degrades to the pending note */
    }
  }

  const statusPulled = useRef(false);
  useEffect(() => {
    if (signedIn && !statusPulled.current) {
      statusPulled.current = true;
      void fetchStatus();
    }
  }, [signedIn]);

  async function provision() {
    setBusy(true);
    try {
      const res = await fetch("/api/setup/provision", { method: "POST" });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        status?: string;
        repo_url?: string | null;
        repo_full_name?: string | null;
        org?: string | null;
        error?: string | null;
      } | null;
      if (res.ok && data?.ok) {
        setProv((p) => ({
          configured: data.error !== "not_configured",
          provisionable: data.error !== "not_provisionable" && data.error !== "no_github",
          github_username: p?.github_username ?? null,
          org: data.org ?? p?.org ?? null,
          repo:
            data.status === "invited"
              ? {
                  status: "invited",
                  repo_url: data.repo_url ?? null,
                  repo_full_name: data.repo_full_name ?? null,
                }
              : p?.repo ?? {
                  status: "error",
                  repo_url: data.repo_url ?? null,
                  repo_full_name: data.repo_full_name ?? null,
                },
          expected: p?.expected ?? null,
        }));
        fetchStatus();
      }
    } catch {
      /* the status note covers it */
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, done: (v: boolean) => void) {
    try {
      await navigator.clipboard.writeText(text);
      done(true);
      window.setTimeout(() => done(false), 1600);
    } catch {
      /* code is visible on screen anyway */
    }
  }

  async function toggleReveal() {
    if (revealedCode) {
      setRevealedCode(null);
      return;
    }
    try {
      const r = await fetch("/api/auth/my-code", { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as { code?: string | null };
      if (d.code) setRevealedCode(d.code);
    } catch {
      /* ignore */
    }
  }

  async function copyMyCode() {
    let c = revealedCode;
    if (!c) {
      try {
        const r = await fetch("/api/auth/my-code", { cache: "no-store" });
        if (r.ok) c = ((await r.json()) as { code?: string | null }).code ?? null;
      } catch {
        /* ignore */
      }
    }
    if (c) copyText(c, setCopiedCode);
  }

  // ---- render ---------------------------------------------------------------

  if (auth.loading) {
    return <div className="account note">Checking your account…</div>;
  }

  if (!signedIn) {
    return (
      <div className="account">
        <p className="lead2">
          Sign in with the code from your USC email (subject &ldquo;DSO-576
          access code&rdquo;) — accounts are set up for you, so there&rsquo;s
          nothing to create here.
        </p>
        <SignInCard
          onSignedIn={() => {
            statusPulled.current = false;
            onAuthChange?.();
            void auth.retry();
          }}
        />
      </div>
    );
  }

  // Signed in.
  const identity = auth.identity!;
  const repo = prov?.repo ?? null;
  const orgName = prov?.org ?? null;

  const myClone =
    repo?.status === "invited" && repo.repo_full_name
      ? `mkdir -p dso576 && cd dso576\ngit clone https://github.com/${repo.repo_full_name}.git\ncd ${repo.repo_full_name.split("/")[1]}\nuv sync`
      : `mkdir -p dso576 && cd dso576\ngit clone ${REPO_CLONE}\ncd ${REPO_FOLDER}\nuv sync`;

  return (
    <div className="account">
      <ol className="account-steps">
        <li>Sign in with your access code</li>
        <li>Get your private repo</li>
        <li>Run the command below (clone + uv sync)</li>
      </ol>
      <div className="account-saved">
        <p className="account-linked">
          <b>Signed in:</b> {identity.handle}
          {auth.sectionLabel ? ` · ${auth.sectionLabel}` : ""}
        </p>

        <div className="account-code">
          <span className="account-code-label">Your access code</span>
          <span className="account-code-row">
            <code className="account-code-value">{revealedCode ?? maskCode("XXXXXXXXXXXX")}</code>
            <button type="button" className="account-code-btn" onClick={toggleReveal}>
              {revealedCode ? "Hide" : "Show"}
            </button>
            <button type="button" className="account-code-copy" onClick={copyMyCode}>
              {copiedCode ? "Copied ✓" : "Copy"}
            </button>
          </span>
          <span className="account-code-hint">
            Fetched securely on demand — it&apos;s never stored in your browser.
          </span>
        </div>

        {repo?.status === "invited" ? (
          <div className="result">
            <p>
              <span>Your repo:</span>{" "}
              <a href={repo.repo_url ?? "#"} target="_blank" rel="noopener noreferrer">
                {repo.repo_full_name}
              </a>
            </p>
            <p className="result-accept">
              <b>Accept your two invitations first.</b> GitHub sent them to your
              USC email and to your{" "}
              <a href="https://github.com/notifications" target="_blank" rel="noopener noreferrer">
                notifications
              </a>
              : one to <b>join the {orgName ?? "class"} organization</b>, and one for{" "}
              <b>this repo</b>. Click <b>Accept</b> on both — the repo link 404s until you do.
              Then clone it into your <code>dso576</code> folder below.
            </p>
          </div>
        ) : prov && !prov.configured ? (
          <div className="note">
            Repo creation isn&apos;t switched on yet — your instructor will set up your repo before
            class. Use the shared starter project below to finish setting up now.
          </div>
        ) : prov && !prov.provisionable ? (
          <div className="note">
            This account can&apos;t be provisioned automatically — your instructor will set up your
            repo. Use the shared starter project below for now.
          </div>
        ) : (
          <>
            <button
              className="btn btn-primary"
              type="button"
              onClick={provision}
              disabled={busy}
            >
              {busy
                ? "Creating your repo…"
                : repo?.status === "error"
                  ? "Try creating my repo again"
                  : "Create my private repo"}
            </button>
            {repo?.status === "error" && (
              <p className="account-err">
                Couldn&apos;t create your repo automatically. It will be set up for you before
                class — you can keep going with the shared starter project below.
              </p>
            )}
          </>
        )}
      </div>

      <div className="account-clone">
        <p className="lead2">
          Make a <code>dso576</code> folder — your home for every week&apos;s repo — clone your
          project into it, and install every Python package the course uses:
        </p>
        <CommandBlock cmd={{ code: myClone }} />
      </div>
    </div>
  );
}
