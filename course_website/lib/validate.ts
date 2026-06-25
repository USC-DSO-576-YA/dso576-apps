// Input validation for the public profile endpoint. The site has no login, so
// these gates are the only thing standing between a stranger and the shared
// roster table — keep them strict.

import { isSection, type SectionId } from "@/content/site";

export interface ProfileInput {
  name: string;
  email: string;
  section: SectionId;
  github_username: string;
}

export type ValidationResult =
  | { ok: true; value: ProfileInput }
  | { ok: false; error: string };

// GitHub usernames: 1–39 chars, alphanumeric or single hyphens, no leading/
// trailing hyphen. (GitHub's own rule.)
const GH_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

export function validateProfile(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "bad_body" };
  const o = raw as Record<string, unknown>;

  const name = typeof o.name === "string" ? o.name.trim() : "";
  const email = typeof o.email === "string" ? o.email.trim().toLowerCase() : "";
  const section = typeof o.section === "string" ? o.section.trim() : "";
  const github = typeof o.github_username === "string" ? o.github_username.trim().replace(/^@/, "") : "";

  if (name.length < 2 || name.length > 80) return { ok: false, error: "bad_name" };
  // USC email only — this is what ties a record to a real student.
  if (!/^[^@\s]+@(?:[a-z0-9-]+\.)*usc\.edu$/.test(email)) return { ok: false, error: "bad_email" };
  if (!isSection(section)) return { ok: false, error: "bad_section" };
  if (!GH_RE.test(github)) return { ok: false, error: "bad_github" };

  return { ok: true, value: { name, email, section, github_username: github } };
}
