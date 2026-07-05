"use client";

import { useEffect, useMemo, useState } from "react";
import { CommandBlock } from "@/components/CommandBlock";
import {
  REPO_CLONE,
  REPO_FOLDER,
  formatMeeting,
  type Instructor,
  type RealSection,
} from "@/content/site";
import { loadProfile, saveProfile, subscribeProfile, type Profile, type RepoState } from "@/lib/profile";

type Status = "idle" | "saving" | "provisioning";
type SectionsStatus = "loading" | "ready" | "error";

// The interactive "link your GitHub account + get your repo" step. Fetches the
// live Professor→Section list from the same-origin /api/sections proxy (which
// proxies the quiz app, MIGRATION_PLAN §3.1/§3.4), saves the student's
// name/email/section/github to the shared roster, then provisions their private
// onboarding repo. Displays the student's access code on success (§3.1/E1).
// Degrades gracefully when the backend isn't configured yet.
export function AccountLink() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [professor, setProfessor] = useState(""); // instructor_id
  const [section, setSection] = useState(""); // section_id
  const [github, setGithub] = useState("");

  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [sections, setSections] = useState<RealSection[]>([]);
  const [sectionsStatus, setSectionsStatus] = useState<SectionsStatus>("loading");

  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(true);
  const [status, setStatus] = useState<Status>("idle");
  const [repo, setRepo] = useState<RepoState | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [pending, setPending] = useState(false); // backend not live yet
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked — the code is shown in full right here anyway */
    }
  }

  // Prefill from the locally-saved profile (values only — the OPTION lists come
  // from the fetch below, §3.1).
  useEffect(() => {
    const p = loadProfile();
    if (p) {
      setName(p.name ?? "");
      setEmail(p.email ?? "");
      setSection(p.section ?? "");
      setGithub(p.github_username ?? "");
      setRepo(p.repo ?? null);
      setCode(p.code ?? null);
      if (p.email && p.github_username) {
        setSaved(true);
        setEditing(false);
      }
    }
  }, []);

  // Reflect a code that arrives after mount — e.g. CodeSync fetches it on load for
  // a returning student whose cached profile had no code yet.
  useEffect(() => {
    return subscribeProfile(() => {
      const pr = loadProfile();
      if (pr?.code) setCode(pr.code);
    });
  }, []);

  // Fetch the live Professor/Section list on mount.
  async function loadSections() {
    setSectionsStatus("loading");
    try {
      const res = await fetch("/api/sections");
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setSectionsStatus("error");
        return;
      }
      setInstructors(Array.isArray(data.instructors) ? data.instructors : []);
      setSections(Array.isArray(data.sections) ? data.sections : []);
      setSectionsStatus("ready");
    } catch {
      setSectionsStatus("error");
    }
  }
  useEffect(() => {
    loadSections();
  }, []);

  // Once sections load, derive the professor from a prefilled section id.
  useEffect(() => {
    if (sectionsStatus !== "ready" || !section || professor) return;
    const s = sections.find((x) => x.id === section);
    if (s?.instructor_id) setProfessor(s.instructor_id);
  }, [sectionsStatus, sections, section, professor]);

  const forProfessor = useMemo(
    () => sections.filter((s) => !professor || s.instructor_id === professor),
    [sections, professor]
  );
  const selectedSection = useMemo(() => sections.find((s) => s.id === section) ?? null, [sections, section]);
  const orgName = selectedSection?.github_org ?? null;
  const sectionLabel = selectedSection
    ? formatMeeting(selectedSection.meeting_days, selectedSection.meeting_time) || selectedSection.label
    : "";

  function onProfessorChange(id: string) {
    setProfessor(id);
    // Clear a section that no longer belongs to the chosen professor.
    if (section) {
      const s = sections.find((x) => x.id === section);
      if (s && s.instructor_id !== id) setSection("");
    }
  }

  function persist(next: Partial<Profile>) {
    const merged: Profile = {
      name,
      email,
      section: section || null,
      section_label: sectionLabel || null,
      github_username: github || null,
      repo,
      code,
      ...next,
    };
    saveProfile(merged);
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus("saving");
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, section, professor, github_username: github }),
      });
      if (res.status === 503) {
        // Backend not configured yet — keep the info locally so they can proceed.
        setPending(true);
        setSaved(true);
        setEditing(false);
        persist({});
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(messageFor(data?.error));
        return;
      }
      setPending(false);
      setGithubEnabled(Boolean(data.githubEnabled));
      setRepo(data.repo ?? null);
      // Invariant: once we know a student's code, never lose it. The server only
      // returns `code` on a new registration or a confirmed relink (gated), so on
      // an unconfirmed re-save we keep whatever we already had cached.
      const nextCode = data.code ?? code ?? null;
      setCode(nextCode);
      setSaved(true);
      setEditing(false);
      // Trust server-normalized values (existing students keep their roster section).
      const prof = data.profile ?? {};
      const serverSection = prof.section ?? (section || null);
      const serverLabel =
        (serverSection && sections.find((s) => s.id === serverSection)) || null;
      saveProfile({
        name: prof.name ?? name,
        email: prof.email ?? email,
        section: serverSection,
        section_label: serverLabel
          ? formatMeeting(serverLabel.meeting_days, serverLabel.meeting_time) || serverLabel.label
          : sectionLabel || null,
        github_username: prof.github_username ?? github,
        repo: data.repo ?? null,
        code: nextCode,
      });
      if (serverSection && serverSection !== section) setSection(serverSection);
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setStatus("idle");
    }
  }

  async function onProvision() {
    setError(null);
    setStatus("provisioning");
    try {
      const res = await fetch("/api/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.status === 503) {
        setPending(true);
        return;
      }
      const data = await res.json();
      if (!res.ok || data.status === "error") {
        setError(
          "Couldn't create your repo automatically. It will be set up for you before class — you can keep going."
        );
        return;
      }
      const next: RepoState = {
        status: data.status,
        repo_url: data.repo_url,
        repo_full_name: data.repo_full_name,
      };
      setRepo(next);
      // The access code is NOT returned by /api/provision anymore (H1 — it's an
      // unauthenticated, email-keyed endpoint). The code already came from
      // /api/profile on registration (onSave → setCode); just keep it on persist.
      persist({ repo: next });
    } catch {
      setError("Couldn't reach the server. Try again in a moment.");
    } finally {
      setStatus("idle");
    }
  }

  // Clone command: their private repo once provisioned, else the shared public
  // repo. Always into a `dso576/` folder — the home for every week's repo.
  const myClone =
    repo?.status === "invited" && repo.repo_full_name
      ? `mkdir -p dso576 && cd dso576\ngit clone https://github.com/${repo.repo_full_name}.git\ncd ${repo.repo_full_name.split("/")[1]}\nuv sync`
      : `mkdir -p dso576 && cd dso576\ngit clone ${REPO_CLONE}\ncd ${REPO_FOLDER}\nuv sync`;

  const savedSectionLabel = sectionLabel || loadProfile()?.section_label || "";
  const sectionsReady = sectionsStatus === "ready" && sections.length > 0;

  return (
    <div className="account">
      <ol className="account-steps">
        <li>Link your account</li>
        <li>Get your private repo</li>
        <li>Run the command below (clone + uv sync)</li>
      </ol>
      {editing ? (
        <form className="account-form" onSubmit={onSave}>
          <label>
            Full name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Trojan" required />
          </label>
          <label>
            USC email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jtrojan@usc.edu"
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
              . If you&apos;ve enrolled before, you can still update your GitHub below.
            </div>
          )}
          {sectionsStatus === "ready" && sections.length === 0 && (
            <div className="note">
              No class sections are open for sign-up yet. Check back soon, or contact your instructor.
            </div>
          )}

          {sectionsReady && (
            <>
              <label>
                Professor
                <select value={professor} onChange={(e) => onProfessorChange(e.target.value)} required>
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
              required
            />
          </label>
          {error && <p className="account-err">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={status === "saving" || sectionsStatus === "loading"}>
            {status === "saving" ? "Saving…" : saved ? "Save changes" : "Link my account"}
          </button>
        </form>
      ) : (
        <div className="account-saved">
          <p className="account-linked">
            <b>GitHub linked:</b> @{github} · {name}
            {savedSectionLabel ? ` · ${savedSectionLabel}` : ""}
            <button type="button" className="linklike" onClick={() => setEditing(true)}>
              edit
            </button>
          </p>

          {code && (
            <div className="account-code">
              <span className="account-code-label">Your access code</span>
              <span className="account-code-row">
                <code className="account-code-value">{code}</code>
                <button type="button" className="account-code-copy" onClick={copyCode}>
                  {copied ? "Copied ✓" : "Copy"}
                </button>
              </span>
              <span className="account-code-hint">
                Write this down. You&apos;ll sign into the practice-quiz and in-class apps with it — it&apos;s
                the same code in all three. It&apos;s also pinned (masked) to the top of this page whenever
                you come back.
              </span>
            </div>
          )}

          {pending ? (
            <div className="note">
              Saved on this device. Account sign-in isn&apos;t switched on yet — your instructor will set up your
              repo before class. For now you can use the shared starter project below.
            </div>
          ) : repo?.status === "invited" ? (
            <div className="result">
              <p>
                <span>Your repo:</span>{" "}
                <a href={repo.repo_url ?? "#"} target="_blank" rel="noopener noreferrer">
                  {repo.repo_full_name}
                </a>
              </p>
              <p className="result-accept">
                <b>Accept your two invitations first.</b> GitHub sent them to your USC email and to your{" "}
                <a href="https://github.com/notifications" target="_blank" rel="noopener noreferrer">
                  notifications
                </a>
                : one to <b>join the {orgName ?? "class"} organization</b>, and one for <b>this repo</b>. Click{" "}
                <b>Accept</b> on both — the repo link 404s until you do.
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
          ) : githubEnabled ? (
            <button className="btn btn-primary" type="button" onClick={onProvision} disabled={status === "provisioning"}>
              {status === "provisioning" ? "Creating your repo…" : "Provision my private repo"}
            </button>
          ) : (
            <div className="note">
              You&apos;re all set — your private repo will be created for you before the first class. Use the shared
              starter project below to finish setting up now.
            </div>
          )}

          {error && <p className="account-err">{error}</p>}
        </div>
      )}

      {/* Clone + install — shown once linked, points at the right repo. */}
      {saved && (
        <div className="account-clone">
          <p className="lead2">
            Make a <code>dso576</code> folder — your home for every week&apos;s repo — clone your project into it, and
            install every Python package the course uses (all from one place, so everyone&apos;s setup is identical):
          </p>
          <CommandBlock cmd={{ code: myClone }} />
        </div>
      )}
    </div>
  );
}

function messageFor(code: string | undefined): string {
  switch (code) {
    case "bad_name":
      return "Please enter your full name.";
    case "bad_email":
      return "Use your USC email (the one ending in usc.edu).";
    case "bad_section":
      return "Choose your professor and class section.";
    case "bad_github":
      return "That doesn't look like a GitHub username (letters, numbers, hyphens).";
    case "github_taken":
      return "That GitHub username is already linked to another student — make sure you entered your own username.";
    case "enrollment_closed":
      return "Enrollment is closed for that section — contact your instructor.";
    default:
      return "Something went wrong saving your details. Please try again.";
  }
}
