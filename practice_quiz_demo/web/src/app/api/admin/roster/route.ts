import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { importRoster, type RosterCsvRow } from "@/lib/admin";
import { loadRealSections, isInScope } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Parse a simple `name,email,section` CSV (optional header). `writable` is the
 *  set of section ids the caller may import into (scoped). */
function parseRosterCsv(
  text: string,
  writable: Set<string>
): { rows: RosterCsvRow[]; errors: string[] } {
  const errors: string[] = [];
  const rows: RosterCsvRow[] = [];
  const allowed = [...writable].sort().join(", ") || "(none in scope)";
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const cells = line.split(",").map((c) => c.trim());
    // Skip a header row.
    if (i === 0 && /name/i.test(cells[0]) && /section/i.test(cells[2] ?? "")) continue;
    const [name, email, section] = cells;
    if (!name || !section) {
      errors.push(`Line ${i + 1}: need name and section`);
      continue;
    }
    if (!writable.has(section)) {
      errors.push(`Line ${i + 1}: section must be one of ${allowed} (got "${section}")`);
      continue;
    }
    rows.push({ name, email: email || null, section });
  }
  return { rows, errors };
}

// POST /api/admin/roster { csv }  — admin only, SCOPED. Bulk import name,email,
// section. Section is validated against the caller's in-scope real sections.
export async function POST(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const body = (await req.json().catch(() => null)) as { csv?: unknown } | null;
    const csv = typeof body?.csv === "string" ? body.csv : "";
    if (!csv.trim()) return errorJson("bad_request", 400);

    const writable = new Set(
      (await loadRealSections())
        .filter((s) => isInScope(admin.scope, s))
        .map((s) => s.id)
    );
    const { rows, errors } = parseRosterCsv(csv, writable);
    if (rows.length === 0) {
      return json({ ok: false, errors: errors.length ? errors : ["no rows"] }, 400);
    }
    const imported = await importRoster(rows);
    return json({ ok: true, imported, errors });
  });
}
