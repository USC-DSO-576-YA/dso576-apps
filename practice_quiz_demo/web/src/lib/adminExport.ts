import { getServiceClient } from "./supabase";
import { getModuleById, getAttemptState, type AttemptRow, type ModuleRow } from "./attempt";
import { buildDownloadMarkdown, slugifyName } from "./download";

// Admin export (v2): render each student's COMMITTED quiz work as the same
// Markdown they can download themselves, PLUS explicit <YOUR_ANSWER> markers
// (markAnswers:true) for effort-checking and programmatic parsing. Used by the
// admin download route for one student (.md) or a whole section (.zip).

/**
 * Filename token for downloads: `quiz01`, `quiz13`, … (zero-padded, NO hyphen).
 * Distinct from the module slug (`quiz-01`) on purpose — this is the requested
 * `quiz<NN>-<usc_email_prefix>.md` nomenclature.
 */
export function quizFileToken(quizNumber: number): string {
  return `quiz${String(quizNumber).padStart(2, "0")}`;
}

export interface StudentExport {
  studentId: string;
  name: string;
  emailPrefix: string; // usc email local part (or slugified name), sanitized
  filename: string; // quiz<NN>-<emailPrefix>.md, de-duped
  markdown: string;
}

interface ExportStudentRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
}

/**
 * usc.edu email local part, lowercased + sanitized to [a-z0-9-]. Falls back to
 * the slugified name when there is no email. Empty result -> "student".
 */
export function emailPrefixFor(name: string, email: string | null): string {
  const local = (email ?? "").split("@")[0] ?? "";
  const sanitized = local
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized.length > 0 ? sanitized : slugifyName(name);
}

/** Resolve the module for a quiz number, or null if it doesn't exist. */
async function moduleForQuiz(quizNumber: number): Promise<ModuleRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("modules")
    .select("id")
    .eq("quiz_number", quizNumber)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return getModuleById(data.id as string);
}

/**
 * Build the per-student exports for one section + quiz. Lists REAL students in
 * the section, and for each WITH an attempt for that module renders the marked
 * Markdown. Students without an attempt are skipped. Filenames are de-duped with
 * a numeric suffix. Returns [] if the quiz/module doesn't exist.
 */
export async function buildSectionExport(
  sectionId: string,
  quizNumber: number
): Promise<StudentExport[]> {
  const db = getServiceClient();
  const mod = await moduleForQuiz(quizNumber);
  if (!mod) return [];

  // Real students in this section.
  const { data: students, error: sErr } = await db
    .from("students")
    .select("id, name, email, section_id, sections!inner(is_real)")
    .eq("sections.is_real", true)
    .eq("section_id", sectionId)
    .order("name", { ascending: true });
  if (sErr) throw sErr;

  const roster = (students ?? []) as unknown as ExportStudentRow[];
  if (roster.length === 0) return [];

  // Their attempts for this module.
  const studentIds = roster.map((s) => s.id);
  const { data: attempts, error: aErr } = await db
    .from("attempts")
    .select("id, student_id, module_id")
    .eq("module_id", mod.id)
    .in("student_id", studentIds);
  if (aErr) throw aErr;
  const attemptByStudent = new Map<string, AttemptRow>(
    (attempts ?? []).map((a) => [a.student_id as string, a as AttemptRow])
  );

  const dateISO = new Date().toISOString().slice(0, 10);
  const usedNames = new Map<string, number>();
  const out: StudentExport[] = [];

  for (const s of roster) {
    const attempt = attemptByStudent.get(s.id);
    if (!attempt) continue; // skip students with no attempt

    const state = await getAttemptState(attempt, mod, {
      name: s.name,
      section_id: s.section_id,
    });

    const markdown = buildDownloadMarkdown({
      studentName: s.name,
      moduleSlug: mod.slug,
      moduleLabel: mod.label,
      quizNumber: mod.quiz_number,
      dateISO,
      items: state.items,
      markAnswers: true,
    });

    const prefix = emailPrefixFor(s.name, s.email);
    const base = `${quizFileToken(mod.quiz_number)}-${prefix}`;
    const seen = usedNames.get(base) ?? 0;
    usedNames.set(base, seen + 1);
    const filename = seen === 0 ? `${base}.md` : `${base}-${seen + 1}.md`;

    out.push({
      studentId: s.id,
      name: s.name,
      emailPrefix: prefix,
      filename,
      markdown,
    });
  }

  return out;
}

/**
 * Build the export for a single student in a section + quiz; null if the student
 * isn't a real student in that section or has no attempt for the quiz.
 */
export async function buildStudentExport(
  sectionId: string,
  quizNumber: number,
  studentId: string
): Promise<StudentExport | null> {
  const db = getServiceClient();
  const mod = await moduleForQuiz(quizNumber);
  if (!mod) return null;

  const { data: student, error: sErr } = await db
    .from("students")
    .select("id, name, email, section_id, sections!inner(is_real)")
    .eq("sections.is_real", true)
    .eq("section_id", sectionId)
    .eq("id", studentId)
    .maybeSingle();
  if (sErr) throw sErr;
  if (!student) return null;
  const s = student as unknown as ExportStudentRow;

  const { data: attempt, error: aErr } = await db
    .from("attempts")
    .select("id, student_id, module_id")
    .eq("module_id", mod.id)
    .eq("student_id", studentId)
    .maybeSingle();
  if (aErr) throw aErr;
  if (!attempt) return null;

  const state = await getAttemptState(attempt as AttemptRow, mod, {
    name: s.name,
    section_id: s.section_id,
  });
  const markdown = buildDownloadMarkdown({
    studentName: s.name,
    moduleSlug: mod.slug,
    moduleLabel: mod.label,
    quizNumber: mod.quiz_number,
    dateISO: new Date().toISOString().slice(0, 10),
    items: state.items,
    markAnswers: true,
  });

  const prefix = emailPrefixFor(s.name, s.email);
  return {
    studentId: s.id,
    name: s.name,
    emailPrefix: prefix,
    filename: `${quizFileToken(mod.quiz_number)}-${prefix}.md`,
    markdown,
  };
}
