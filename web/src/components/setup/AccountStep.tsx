"use client";

import { useEffect, useMemo, useState } from "react";
import { CommandBlock } from "@/components/setup/CommandBlock";
import { maskCode } from "@/lib/core/maskCode";
import {
  REPO_CLONE,
  REPO_FOLDER,
  formatMeeting,
  type Instructor,
  type SectionInfo,
} from "@/content/site";

// The interactive "create your account + get your repo" step inside the setup
// pathway (the old AccountLink, rebuilt on the one-cookie world, plan §3):
//
//   Signed out → the 2-minute form. Submitting calls POST /api/auth/signup —
//     THE one signup function (sets the session cookie, returns the code shown
//     ONCE) — and then POST /api/setup/provision for the week-1 repo.
//   Signed in (returning) → GET /api/setup/provision shows where they stand;
//     the code is shown masked with [Show]/[Copy] via GET /api/auth/my-code
//     (fetched on click, never stored — the localStorage profile cache DIED).
//
// The legacy silently-relink-GitHub-on-re-signup behavior is DELETED (account-
// takeover hole); an existing email gets the sign-in guidance instead.

interface Identity {
  name: string;
  email: string | null;
  section_id: string | null;
}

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

type MeState =
  | { status: "loading" }
  | { status: "out" }
  | { status: "in"; identity: Identity; sectionLabel: string | null };

type SectionsStatus = "loading" | "ready" | "error";

export function AccountStep({ onAuthChange }: { onAuthChange?: () => void }) {
  const [me, setMe] = useState<MeState>({ status: "loading" });

  // Signup form
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [professor, setProfessor] = useState(""); // instructor_id
  const [section, setSection] = useState(""); // section_id
  const [github, setGithub] = useState("");
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [sectionsStatus, setSectionsStatus] = useState<SectionsStatus>("loading");

  const [busy, setBusy] = useState<"idle" | "saving" | "provisioning">("idle");
  const [error, setError] = useState<string | null>(null);

  // The code is shown IN FULL exactly once, right after signup (transient).
  const [mintedCode, setMintedCode] = useState<string | null>(null);
  const [copiedMinted, setCopiedMinted] = useState(false);

  // Returning students: masked code, revealed on click via /api/auth/my-code.
  const [revealedCode, setRevealedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Provision status (signed-in only).
  const [prov, setProv] = useState<ProvisionStatus | null>(null);

  async function fetchMe() {
    try {
      const r = await fetch("/api/auth/me", { cache: "no-store" });
      if (!r.ok) {
        setMe({ status: "out" });
        return false;
      }
      const d = (await r.json()) as {
        ok?: boolean;
        identity?: Identity;
        section_label?: string | null;
      };
      if (d.ok && d.identity) {
        setMe({ status: "in", identity: d.identity, sectionLabel: d.section_label ?? null });
        return true;
      }
      setMe({ status: "out" });
      return false;
    } catch {
      setMe({ status: "out" });
      return false;
    }
  }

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

  useEffect(() => {
    let alive = true;
    fetchMe().then((signedIn) => {
      if (alive && signedIn) fetchStatus();
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch the live Professor/Section list once the form is needed.
  async function loadSections() {
    setSectionsStatus("loading");
    try {
      const res = await fetch("/api/sections", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        instructors?: Instructor[];
        sections?: SectionInfo[];
      } | null;
      if (!res.ok || !data) {
        setSectionsStatus("error");
        return;
      }
      setInstructors(Array.isArray(data.instructors) ? data.instructors : []);
      // Only instructor-owned (real) sections are self-enrollable.
      setSections(
        (Array.isArray(data.sections) ? data.sections : []).filter(
          (s) => s.instructor_id !== null
        )
      );
      setSectionsStatus("ready");
    } catch {
      setSectionsStatus("error");
    }
  }
  useEffect(() => {
    if (me.status === "out") loadSections();
  }, [me.status]);

  const forProfessor = useMemo(
    () => sections.filter((s) => !professor || s.instructor_id === professor),
    [sections, professor]
  );

  function onProfessorChange(id: string) {
    setProfessor(id);
    if (section) {
      const s = sections.find((x) => x.id === section);
      if (s && s.instructor_id !== id) setSection("");
    }
  }

  async function provision() {
    setBusy("provisioning");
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
        // Re-pull the authoritative status (github_username, expected clone).
        fetchStatus();
      }
    } catch {
      /* the status note covers it */
    } finally {
      setBusy("idle");
    }
  }

  async function onSignup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy("saving");
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          section_id: section,
          github_username: github.trim().replace(/^@/, ""),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        identity?: Identity;
        code?: string;
        error?: string;
        message?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.identity || !data.code) {
        setError(data?.message ?? messageFor(data?.error));
        return;
      }
      // Signed in (the signup response set the cookie). Show the code ONCE.
      setMintedCode(data.code);
      setMe({
        status: "in",
        identity: data.identity,
        sectionLabel: sectionLabelFor(sections, data.identity.section_id),
      });
      onAuthChange?.();
      // The setup seam: signup → week-1 provisioning (plan §3).
      await provision();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy("idle");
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

  if (me.status === "loading") {
    return <div className="account note">Checking your account…</div>;
  }

  if (me.status === "out") {
    const sectionsReady = sectionsStatus === "ready" && sections.length > 0;
    return (
      <div className="account">
        <ol className="account-steps">
          <li>Create your account</li>
          <li>Get your private repo</li>
          <li>Run the command below (clone + uv sync)</li>
        </ol>
        <form className="account-form" onSubmit={onSignup}>
          <label>
            Full name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Trojan"
              autoComplete="name"
              required
            />
          </label>
          <label>
            USC email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jtrojan@usc.edu"
              autoComplete="email"
              required
            />
          </label>

          {sectionsStatus === "loading" && <p className="note">Loading class sections…</p>}
          {sectionsStatus === "error" && (
            <div className="note">
              Couldn&apos;t load the class sections right now.{" "}
              <button type="button" className="linklike" onClick={loadSections}>
                Try again
              </button>
              .
            </div>
          )}
          {sectionsStatus === "ready" && sections.length === 0 && (
            <div className="note">
              No class sections are open for sign-up yet. Check back soon, or contact your
              instructor.
            </div>
          )}

          {sectionsReady && (
            <>
              <label>
                Professor
                <select
                  value={professor}
                  onChange={(e) => onProfessorChange(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    Choose your professor…
                  </option>
                  {instructors.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Section
                <select
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  required
                  disabled={!professor}
                >
                  <option value="" disabled>
                    {professor ? "Choose your class…" : "Choose your professor first…"}
                  </option>
                  {forProfessor.map((s) => (
                    <option key={s.id} value={s.id} disabled={!s.enrollment_open}>
                      {formatMeeting(s.meeting_days, s.meeting_time) || s.label}
                      {s.enrollment_open ? "" : " (enrollment closed)"}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            GitHub username
            <input
              value={github}
              onChange={(e) => setGithub(e.target.value)}
              placeholder="jane-trojan"
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="username"
              required
            />
          </label>
          {error && <p className="account-err">{error}</p>}
          <button
            className="btn btn-primary"
            type="submit"
            disabled={busy === "saving" || sectionsStatus === "loading"}
          >
            {busy === "saving" ? "Creating your account…" : "Create my account"}
          </button>
          <p className="account-hint">
            Already have an account? You&apos;re signed in automatically on any page — or sign in
            from the <a href="/">home page</a> with your access code.
          </p>
        </form>
      </div>
    );
  }

  // Signed in.
  const identity = me.identity;
  const repo = prov?.repo ?? null;
  const orgName = prov?.org ?? null;
  const ghUser = prov?.github_username ?? null;

  const myClone =
    repo?.status === "invited" && repo.repo_full_name
      ? `mkdir -p dso576 && cd dso576\ngit clone https://github.com/${repo.repo_full_name}.git\ncd ${repo.repo_full_name.split("/")[1]}\nuv sync`
      : `mkdir -p dso576 && cd dso576\ngit clone ${REPO_CLONE}\ncd ${REPO_FOLDER}\nuv sync`;

  return (
    <div className="account">
      <ol className="account-steps">
        <li>Create your account</li>
        <li>Get your private repo</li>
        <li>Run the command below (clone + uv sync)</li>
      </ol>
      <div className="account-saved">
        <p className="account-linked">
          <b>Account created:</b> {identity.name}
          {ghUser ? <> · @{ghUser}</> : null}
          {me.sectionLabel ? ` · ${me.sectionLabel}` : ""}
        </p>

        {mintedCode ? (
          <div className="account-code">
            <span className="account-code-label">Your access code — shown once, save it now</span>
            <span className="account-code-row">
              <code className="account-code-value">{mintedCode}</code>
              <button
                type="button"
                className="account-code-copy"
                onClick={() => copyText(mintedCode, setCopiedMinted)}
              >
                {copiedMinted ? "Copied ✓" : "Copy"}
              </button>
            </span>
            <span className="account-code-hint">
              Screenshot it or tap Copy. It signs you into everything here all semester. You can
              re-reveal it later from the top-bar menu.
            </span>
          </div>
        ) : (
          <div className="account-code">
            <span className="account-code-label">Your access code</span>
            <span className="account-code-row">
              <code className="account-code-value">{revealedCode ?? maskCode("XXXXXXXX")}</code>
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
        )}

        {repo?.status === "invited" ? (
          <div className="result">
            <p>
              <span>Your repo:</span>{" "}
              <a href={repo.repo_url ?? "#"} target="_blank" rel="noopener noreferrer">
                {repo.repo_full_name}
              </a>
            </p>
            <p className="result-accept">
              <b>Accept your two invitations first.</b> GitHub sent them to your USC email and to
              your{" "}
              <a href="https://github.com/notifications" target="_blank" rel="noopener noreferrer">
                notifications
              </a>
              : one to <b>join the {orgName ?? "class"} organization</b>, and one for{" "}
              <b>this repo</b>. Click <b>Accept</b> on both — the repo link 404s until you do.
              {orgName ? (
                <>
                  {" "}
                  You can also accept the org invite at{" "}
                  <a
                    href={`https://github.com/orgs/${orgName}/invitation`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    github.com/orgs/{orgName}/invitation
                  </a>
                  .
                </>
              ) : null}{" "}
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
            This account can&apos;t be provisioned automatically (missing email or GitHub
            username) — your instructor will set up your repo. Use the shared starter project
            below for now.
          </div>
        ) : (
          <>
            <button
              className="btn btn-primary"
              type="button"
              onClick={provision}
              disabled={busy === "provisioning"}
            >
              {busy === "provisioning"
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
          project into it, and install every Python package the course uses (all from one place,
          so everyone&apos;s setup is identical):
        </p>
        <CommandBlock cmd={{ code: myClone }} />
      </div>
    </div>
  );
}

function sectionLabelFor(sections: SectionInfo[], sectionId: string | null): string | null {
  if (!sectionId) return null;
  const s = sections.find((x) => x.id === sectionId);
  if (!s) return null;
  return formatMeeting(s.meeting_days, s.meeting_time) || s.label;
}

function messageFor(code: string | undefined | null): string {
  switch (code) {
    case "bad_name":
      return "Please enter your full name.";
    case "bad_email":
      return "Use your USC email (the one ending in usc.edu).";
    case "bad_section":
      return "Choose your professor and class section.";
    case "bad_github":
      return "Enter just your GitHub username, e.g. octocat — not an email or a URL (letters, numbers, single hyphens).";
    case "github_taken":
      return "That GitHub username is already linked to another student — make sure you entered your own username.";
    case "enrollment_closed":
      return "Enrollment is closed for that section — contact your instructor.";
    case "rate_limited":
      return "Too many attempts — wait a minute and try again.";
    default:
      return "Something went wrong saving your details. Please try again.";
  }
}
