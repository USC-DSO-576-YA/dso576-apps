"use client";

import { useEffect, useState } from "react";
import { CommandBlock } from "@/components/CommandBlock";
import { SECTIONS, REPO_CLONE, REPO_FOLDER, type SectionId } from "@/content/site";
import { loadProfile, saveProfile, type Profile, type RepoState } from "@/lib/profile";

type Status = "idle" | "saving" | "provisioning";

// The interactive "link your GitHub account + get your repo" step. Saves the
// student's name/email/section/github to the shared roster, then provisions
// their private onboarding repo. Degrades gracefully when the backend isn't
// configured yet (shows a friendly note + the shared public repo as fallback).
export function AccountLink() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [section, setSection] = useState<SectionId | "">("");
  const [github, setGithub] = useState("");

  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(true);
  const [status, setStatus] = useState<Status>("idle");
  const [repo, setRepo] = useState<RepoState | null>(null);
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [pending, setPending] = useState(false); // backend not live yet
  const [error, setError] = useState<string | null>(null);

  // Prefill from the locally-saved profile.
  useEffect(() => {
    const p = loadProfile();
    if (p) {
      setName(p.name ?? "");
      setEmail(p.email ?? "");
      setSection((p.section as SectionId) ?? "");
      setGithub(p.github_username ?? "");
      setRepo(p.repo ?? null);
      if (p.email && p.github_username) {
        setSaved(true);
        setEditing(false);
      }
    }
  }, []);

  function persist(next: Partial<Profile>) {
    const merged: Profile = {
      name,
      email,
      section: (section || null) as SectionId | null,
      github_username: github || null,
      repo,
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
        body: JSON.stringify({ name, email, section, github_username: github }),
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
      setSaved(true);
      setEditing(false);
      // Trust server-normalized values.
      const prof = data.profile ?? {};
      saveProfile({
        name: prof.name ?? name,
        email: prof.email ?? email,
        section: prof.section ?? (section || null),
        github_username: prof.github_username ?? github,
        repo: data.repo ?? null,
      });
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
      persist({ repo: next });
    } catch {
      setError("Couldn't reach the server. Try again in a moment.");
    } finally {
      setStatus("idle");
    }
  }

  const sectionLabel = SECTIONS.find((s) => s.id === section)?.label ?? "";

  // Clone command: their private repo once provisioned, else the shared public
  // repo. Always into a `dso576/` folder — the home for every week's repo.
  const myClone =
    repo?.status === "invited" && repo.repo_full_name
      ? `mkdir -p dso576 && cd dso576\ngit clone https://github.com/${repo.repo_full_name}.git\ncd ${repo.repo_full_name.split("/")[1]}\nuv sync`
      : `mkdir -p dso576 && cd dso576\ngit clone ${REPO_CLONE}\ncd ${REPO_FOLDER}\nuv sync`;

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
          <label>
            Section
            <select value={section} onChange={(e) => setSection(e.target.value as SectionId)} required>
              <option value="" disabled>
                Choose your class…
              </option>
              {SECTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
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
          <button className="btn btn-primary" type="submit" disabled={status === "saving"}>
            {status === "saving" ? "Saving…" : saved ? "Save changes" : "Link my account"}
          </button>
        </form>
      ) : (
        <div className="account-saved">
          <p className="account-linked">
            <b>GitHub linked:</b> @{github} · {name} · {sectionLabel}
            <button type="button" className="linklike" onClick={() => setEditing(true)}>
              edit
            </button>
          </p>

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
                : one to <b>join the USC-DSO-576-Shi organization</b>, and one for <b>this repo</b>. Click{" "}
                <b>Accept</b> on both — the repo link 404s until you do. You can also accept the org invite at{" "}
                <a href="https://github.com/orgs/USC-DSO-576-Shi/invitation" target="_blank" rel="noopener noreferrer">
                  github.com/orgs/USC-DSO-576-Shi/invitation
                </a>
                . Then clone it into your <code>dso576</code> folder below.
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
      return "Choose your class section.";
    case "bad_github":
      return "That doesn't look like a GitHub username (letters, numbers, hyphens).";
    default:
      return "Something went wrong saving your details. Please try again.";
  }
}
