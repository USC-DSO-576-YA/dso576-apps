// Server-side cross-app reads of the shared section/instructor core, owned by
// the quiz app (MIGRATION_PLAN §3.4: read-shared core lives behind HTTP, not a
// copied service-role module). This site fetches the quiz app's endpoints:
//   GET  {quizAppUrl}/api/sections     → { instructors, sections }
//   POST {quizAppUrl}/api/ensure-code  → { code }
// The setup site remains a direct WRITER of `students`/`cw_repos` (its owned
// tables); only the section READ + code MINT are centralized in the quiz app.

import { quizAppUrl, type SectionsResponse, type RealSection } from "@/content/site";

/** Fetch the canonical instructor + section list from the quiz app. Throws on failure. */
export async function fetchSectionsData(): Promise<SectionsResponse> {
  const res = await fetch(`${quizAppUrl()}/api/sections`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`sections ${res.status}: ${await res.text().catch(() => "")}`);
  const data = (await res.json()) as SectionsResponse;
  return {
    instructors: Array.isArray(data.instructors) ? data.instructors : [],
    sections: Array.isArray(data.sections) ? data.sections : [],
  };
}

/** Look up one section by id from the live list (or null). */
export async function findSection(sectionId: string | null): Promise<RealSection | null> {
  if (!sectionId) return null;
  const { sections } = await fetchSectionsData();
  return sections.find((s) => s.id === sectionId) ?? null;
}

/**
 * Ask the quiz app to mint-or-return this student's access code (idempotent —
 * §3.1/E1: the quiz app is the sole code minter). Best-effort: returns null if
 * the quiz app is unreachable so the setup flow never hard-fails on it.
 */
export async function ensureAccessCode(email: string): Promise<string | null> {
  try {
    const res = await fetch(`${quizAppUrl()}/api/ensure-code`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        // S1: server-to-server shared secret. The quiz app's /api/ensure-code is
        // a code minter — gate it so only trusted callers (this setup site) can
        // hit it, not the public internet.
        "x-internal-secret": process.env.INTERNAL_API_SECRET ?? "",
      },
      body: JSON.stringify({ email }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { code?: string };
    return data.code ?? null;
  } catch {
    return null;
  }
}
