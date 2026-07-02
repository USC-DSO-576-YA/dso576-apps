import { NextRequest, NextResponse } from "next/server";
import { errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { listRoster, rosterToCsv } from "@/lib/adminRoster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/roster/export — the scoped roster as a CSV download.
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);
    const rows = await listRoster(admin.scope);
    const csv = rosterToCsv(rows);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="dso576-roster-${date}.csv"`,
      },
    });
  });
}
