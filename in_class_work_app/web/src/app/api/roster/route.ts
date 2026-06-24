import { json, guard } from "@/lib/http";
import { rosterNames } from "@/lib/roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/roster (public). Returns the class name list for the student
// autocomplete. An empty list means free-text name entry.
export async function GET() {
  return guard(async () => {
    const names = rosterNames();
    return json({ names, hasRoster: names.length > 0 });
  });
}
