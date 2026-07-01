import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { errorJson, guard } from "@/lib/http";
import { readAdmin } from "@/lib/auth";
import { buildSectionExport, buildStudentExport, quizFileToken } from "@/lib/adminExport";
import { loadRealSections, isInScope } from "@/lib/sections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/download — admin only, SCOPED. Export committed quiz work as
// Markdown with explicit <YOUR_ANSWER> markers (effort-checking + parsing).
//   ?section=<id>&quiz=<n>&student=<id>  -> that one student's .md
//   ?section=<id>&quiz=<n>               -> a ZIP of every per-student .md
export async function GET(req: NextRequest) {
  return guard(async () => {
    const admin = readAdmin(req);
    if (!admin) return errorJson("unauthorized", 401);

    const url = new URL(req.url);
    const section = url.searchParams.get("section") ?? "";
    const quiz = Number(url.searchParams.get("quiz"));
    const studentId = url.searchParams.get("student");

    const target = (await loadRealSections()).find((s) => s.id === section);
    if (!target) return errorJson("bad_section", 400);
    if (!isInScope(admin.scope, target)) return errorJson("forbidden", 403);
    if (!Number.isInteger(quiz) || quiz < 1 || quiz > 13) {
      return errorJson("bad_quiz", 400);
    }

    // Single student -> a plain .md attachment.
    if (studentId) {
      const exp = await buildStudentExport(section, quiz, studentId);
      if (!exp) return errorJson("not_found", 404);
      return new NextResponse(exp.markdown, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="${exp.filename}"`,
        },
      });
    }

    // Whole section -> a ZIP of one .md per student with an attempt.
    const exports = await buildSectionExport(section, quiz);
    const zip = new JSZip();
    if (exports.length === 0) {
      zip.file(
        "README.txt",
        `No students in section "${section}" have an attempt for Quiz ${quiz} yet.\n`
      );
    } else {
      for (const e of exports) zip.file(e.filename, e.markdown);
    }
    const buf = await zip.generateAsync({ type: "nodebuffer" });
    const zipName = `${quizFileToken(quiz)}-${section}-progress.zip`;

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${zipName}"`,
      },
    });
  });
}
