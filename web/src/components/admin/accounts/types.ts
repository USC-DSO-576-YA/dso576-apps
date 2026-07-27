// Client-side shapes for the Roster tab (split out of AccountsTab.tsx). These
// mirror the /api/admin/accounts payload.

export interface SectionInfo {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  enrollment_open: boolean;
  current_quiz: number | null;
}

export interface RosterRow {
  id: string;
  name: string;
  email: string | null;
  section_id: string | null;
  section_label: string | null;
  instructor_name: string | null;
  github_username: string | null;
  on_roster: boolean;
  created_at: string | null;
  has_code: boolean;
  repo_status: string | null;
  repo_url: string | null;
  repo_error: string | null;
  checkin: { status: string; message: string | null; created_at: string } | null;
  in_class: { submitted: number; held: number; rate: number | null };
  quiz: { quiz_number: number | null; committed: number; required: number | null };
}

export interface ImportReport {
  added: number;
  updated: number;
  flagged_absent: number;
  codes_minted: number;
  skipped: { line: number; reason: string }[];
}
