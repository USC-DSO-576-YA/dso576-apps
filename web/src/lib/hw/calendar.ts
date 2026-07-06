import { getServiceClient } from "../db";

// hw/calendar.ts (NEW, plan §4) — per-section calendar reads. calendar_sessions
// is keyed (section_id, sort_order) [R] — NOT session number, because the
// syllabus has "—" (no class) and "Final" rows. Rows are seeded/edited via
// data/calendar.csv → scripts/import_core.py (per-section replace); the app
// only ever READS them. Pure date logic (current-week highlight) lives in
// ./currentWeek.ts so client components can import it without dragging db.ts.

export interface CalendarRow {
  sort_order: number; // PK part — NOT session number (syllabus has "—" and "Final" rows)
  session_label: string; // "1" … "26", "—" (no class), "Final"
  date_text: string; // "Mon 8/24", "Dec 9–16" (display string; year-less in source)
  unit: string; // "Unit II: Decompose & Write"
  note: string; // "Quiz 3 · Project: Vision due"
}

/**
 * One section's full calendar, ordered by sort_order. Empty for sections with
 * no seeded rows (e.g. debug — the page shows "No calendar for this section.",
 * plan §5d).
 */
export async function getCalendarForSection(sectionId: string): Promise<CalendarRow[]> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("calendar_sessions")
    .select("sort_order, session_label, date_text, unit, note")
    .eq("section_id", sectionId)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      sort_order: Number(row.sort_order),
      session_label: String(row.session_label ?? ""),
      date_text: String(row.date_text ?? ""),
      unit: typeof row.unit === "string" ? row.unit : "",
      note: typeof row.note === "string" ? row.note : "",
    };
  });
}
