import { json, errorJson, guard } from "@/lib/http";
import { fetchSectionsData } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/sections — thin same-origin proxy of the quiz app's GET /api/sections
// (MIGRATION_PLAN §3.1/§3.4). The client (AccountLink) fetches THIS so it never
// needs the quiz app's origin, and closed sections stay visible with their
// `enrollment_open` flag. Returns { instructors, sections }.
export async function GET() {
  return guard(async () => {
    try {
      const data = await fetchSectionsData();
      return json({ ok: true, ...data });
    } catch (e) {
      console.error("[api/sections] upstream fetch failed:", e);
      // Surface a distinct upstream error so the form shows a real error state
      // instead of silently rendering zero sections (§3.1).
      return errorJson("sections_unavailable", 502);
    }
  });
}
