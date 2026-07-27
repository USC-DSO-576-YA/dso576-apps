// Client-side shapes for the Accounts tab (split out of AccountsTab.tsx). These
// mirror the /api/admin/accounts payload (plan §4.5). The app is pseudonymous:
// a row is a HANDLE + section + activity signals — no name/email/github.

export interface SectionInfo {
  id: string;
  label: string;
  instructor_id: string | null;
  instructor_name: string | null;
  current_quiz: number | null;
}

export interface RosterRow {
  id: string;
  handle: string;
  section_id: string | null;
  section_label: string | null;
  instructor_name: string | null;
  has_code: boolean;
  created_on: string | null; // Pacific DATE ("YYYY-MM-DD")
  first_login_on: string | null; // null = never signed in
  instructor_note: string | null;
  checkin: { status: string; message: string | null; created_on: string } | null;
  in_class: { submitted: number; held: number; rate: number | null };
  quiz: { quiz_number: number | null; committed: number; required: number | null };
}
