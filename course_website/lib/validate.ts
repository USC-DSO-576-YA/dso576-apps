// Input validation for the public profile endpoint. The site has no login, so
// these gates are the only thing standing between a stranger and the shared
// roster table — keep them strict.
//
// This is now ASYNC (§3.1/§3.1b): section validity comes from the live section
// list (GET /api/sections, via lib/sections), and an enrollment-lifecycle gate
// decides new-signup vs relink by email existence.

import { fetchSectionsData } from "@/lib/sections";
import { getStudentByEmail, type StudentRow } from "@/lib/students";

export interface ProfileInput {
  name: string;
  email: string;
  section: string; // opaque section_id
  professor: string; // submitted instructor_id (soft for existing students)
  github_username: string;
}

export type ValidationResult =
  | { ok: true; value: ProfileInput; existing: StudentRow | null }
  | { ok: false; error: string };

// GitHub usernames: 1–39 chars, alphanumeric or single hyphens, no leading/
// trailing hyphen. (GitHub's own rule.)
const GH_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

/**
 * Validate a submitted profile.
 *
 * ORDER (§3.1b): resolve email existence FIRST. For an EXISTING student this is
 * a relink — the submitted section/professor is IGNORED (never a reject reason);
 * they keep their current/roster-assigned section, and GitHub (re)link is always
 * allowed regardless of the enrollment flag. Only for a NEW email do we require
 * the chosen section to exist, belong to the submitted professor, AND be
 * `enrollment_open=true`; an unknown email into a closed section is rejected with
 * `enrollment_closed`.
 */
export async function validateProfile(raw: unknown): Promise<ValidationResult> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "bad_body" };
  const o = raw as Record<string, unknown>;

  const name = typeof o.name === "string" ? o.name.trim() : "";
  const email = typeof o.email === "string" ? o.email.trim().toLowerCase() : "";
  const section = typeof o.section === "string" ? o.section.trim() : "";
  const professor = typeof o.professor === "string" ? o.professor.trim() : "";
  const github = typeof o.github_username === "string" ? o.github_username.trim().replace(/^@/, "") : "";

  if (name.length < 2 || name.length > 80) return { ok: false, error: "bad_name" };
  // USC email only — this is what ties a record to a real student.
  if (!/^[^@\s]+@(?:[a-z0-9-]+\.)*usc\.edu$/.test(email)) return { ok: false, error: "bad_email" };
  if (!GH_RE.test(github)) return { ok: false, error: "bad_github" };

  // 1) Email existence FIRST (normalized lowercased+trimmed, see above).
  const existing = await getStudentByEmail(email);

  if (existing) {
    // Relink path: section/professor are soft — keep whatever they submitted for
    // the record but never reject on them. upsertProfile preserves the student's
    // current section_id, so these values are not load-bearing here.
    return { ok: true, value: { name, email, section, professor, github_username: github }, existing };
  }

  // 2) NEW email → full section + enrollment gate.
  const { sections } = await fetchSectionsData();
  const chosen = sections.find((s) => s.id === section);
  if (!chosen) return { ok: false, error: "bad_section" };
  // Section must belong to the submitted professor (instructor).
  if (professor && chosen.instructor_id && chosen.instructor_id !== professor) {
    return { ok: false, error: "bad_section" };
  }
  // Enrollment lifecycle gate: a new signup is only allowed into an open section.
  if (!chosen.enrollment_open) return { ok: false, error: "enrollment_closed" };

  return { ok: true, value: { name, email, section, professor, github_username: github }, existing: null };
}
