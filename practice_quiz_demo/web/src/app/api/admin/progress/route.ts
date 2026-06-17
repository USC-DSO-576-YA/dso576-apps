import { NextRequest } from "next/server";
import { json, errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { getModuleProgress } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/progress?module=<slug> — admin only.
export async function GET(req: NextRequest) {
  return guard(async () => {
    if (!readAdmin(req)) return errorJson("unauthorized", 401);

    const slug = (req.nextUrl.searchParams.get("module") ?? "").trim();
    if (!slug) return errorJson("invalid_module", 400);

    const rows = await getModuleProgress(slug);
    return json({ ok: true, module: slug, rows });
  });
}
