import { getServiceClient } from "../db";
import { HttpError } from "../http";
import { escapeCsv } from "./csv";
import { ensurePersonalCode } from "./identity";
import {
  SUPER_ADMIN,
  canActOnSection,
  scopedSectionIds,
  type AdminScope,
} from "./sections";

// core/accounts.ts (FERPA de-identification plan §4.5) — the admin Accounts
// tab's reads/writes on the CORE tables only: accounts, access_codes.
//
// The app is fully pseudonymous: an account is a random public HANDLE plus a
// secret access CODE. This module knows NO name, email, or GitHub username —
// the whole identity-era machinery (roster-CSV import, inline name/email/github
// editing, per-student repo provisioning, on_roster, enrollment_open) is gone.
// Account CREATION is mintAccount (core/identity) — the emergency Add and the
// offline mint_accounts.py. Cross-AREA participation reads (quiz committed,
// in-class rate, check-ins) do NOT live here — the route layer composes them
// (the layer guard forbids core importing feature areas).

export interface RosterAccount {
  id: string;
  handle: string;
  section_id: string | null;
  has_code: boolean;
  created_on: string | null; // Pacific DATE ("YYYY-MM-DD")
  first_login_on: string | null; // null = "Never signed in"
  instructor_note: string | null; // dossier-editable; feeds the note-set flag
}

/**
 * Extract the id from a nested `access_codes(id)` embed. access_codes.account_id
 * is UNIQUE so PostgREST resolves a to-ONE embed (object), but handle the array
 * shape too.
 */
function embeddedCodeId(raw: unknown): string | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return (raw[0] as { id?: string } | undefined)?.id ?? null;
  return (raw as { id?: string }).id ?? null;
}

/** Is this account visible/writable under `scope`? (section → instructor). */
export async function accountInScope(
  scope: AdminScope,
  accountId: string
): Promise<boolean> {
  if (scope === SUPER_ADMIN) return true;
  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select("id, section_id")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;
  const sectionId = (data as { section_id: string | null }).section_id;
  // Sectionless (shared bucket) = visible to all instructors, same rule as the
  // dossier route.
  if (sectionId === null) return true;
  return canActOnSection(scope, sectionId);
}

/**
 * The scope-filtered roster: every account in the caller's sections (plus the
 * shared bucket / sectionless accounts), with code PRESENCE (never the raw code
 * — reveal is a separate explicit call), the activation date + first-login date
 * (the "Never signed in" signal), and the instructor note (the note-set flag).
 * PREVIEW accounts (preview_owner != null) are counted NOWHERE.
 */
export async function listRosterAccounts(scope: AdminScope): Promise<RosterAccount[]> {
  const sectionIds = await scopedSectionIds(scope); // null = super-admin (all)

  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select(
      "id, handle, section_id, created_on, first_login_on, instructor_note, preview_owner, access_codes(id)"
    )
    .order("handle", { ascending: true });
  if (error) throw new Error(error.message);

  const inScope = (data ?? [])
    .filter(
      (s) => ((s as { preview_owner?: string | null }).preview_owner ?? null) === null
    )
    .filter((s) => {
      const sec = (s as { section_id: string | null }).section_id;
      if (sectionIds === null) return true;
      return sec === null || sectionIds.includes(sec);
    });

  return inScope.map((s) => {
    const rec = s as Record<string, unknown>;
    return {
      id: String(rec.id),
      handle: String(rec.handle),
      section_id: (rec.section_id as string | null) ?? null,
      created_on: (rec.created_on as string | null) ?? null,
      first_login_on: (rec.first_login_on as string | null) ?? null,
      instructor_note: (rec.instructor_note as string | null) ?? null,
      has_code: embeddedCodeId(rec.access_codes) !== null,
    };
  });
}

export interface AdminAccount {
  id: string;
  handle: string;
  section_id: string | null;
  created_on: string | null;
  first_login_on: string | null;
  instructor_note: string | null;
  is_preview: boolean;
}

/** One account's admin-facing basics (dossier header + note). Null if missing. */
export async function getAccountForAdmin(accountId: string): Promise<AdminAccount | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select("id, handle, section_id, created_on, first_login_on, instructor_note, preview_owner")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const rec = data as Record<string, unknown>;
  return {
    id: String(rec.id),
    handle: String(rec.handle),
    section_id: (rec.section_id as string | null) ?? null,
    created_on: (rec.created_on as string | null) ?? null,
    first_login_on: (rec.first_login_on as string | null) ?? null,
    instructor_note: (rec.instructor_note as string | null) ?? null,
    is_preview: ((rec.preview_owner as string | null) ?? null) !== null,
  };
}

/** Raw access codes for a set of accounts (CSV export / emailing codes only). */
export async function codesByAccount(accountIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (accountIds.length === 0) return out;
  const db = getServiceClient();
  const { data, error } = await db
    .from("access_codes")
    .select("account_id, code")
    .in("account_id", accountIds);
  if (error) throw new Error(error.message);
  for (const r of data ?? []) {
    out.set(String((r as { account_id: unknown }).account_id), String((r as { code: unknown }).code));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Section move (admin/script only, mirroring official enrollment — plan §2.2.10).
// ---------------------------------------------------------------------------

/**
 * Move an account to another section. Scope-guarded: the account must be in the
 * caller's scope; the move additionally requires the SUPER_ADMIN scope (moving
 * between instructors is a super-admin call) and a real target section within
 * reach. Identity edits (name/email/github) no longer exist — this is the only
 * mutable account field besides the note.
 */
export async function updateAccountSection(
  scope: AdminScope,
  accountId: string,
  sectionId: unknown
): Promise<void> {
  if (typeof sectionId !== "string" || !sectionId.trim()) {
    throw new HttpError(400, "bad_section");
  }
  const target = sectionId.trim();
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  if (scope !== SUPER_ADMIN) throw new HttpError(403, "forbidden");
  if (!(await canActOnSection(scope, target))) throw new HttpError(400, "bad_section");

  const db = getServiceClient();
  const { error } = await db
    .from("accounts")
    .update({ section_id: target })
    .eq("id", accountId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Delete (confirmed drops only — plan §2.2.8 / §4.5). REFUSES preview accounts.
// ---------------------------------------------------------------------------

/**
 * Delete a confirmed-drop account. Cascades clean its access_codes, attempts,
 * attempt_items, icw_submissions, and account_checkins (all FK on delete
 * cascade). REFUSES the two instructor preview accounts (preview_owner IS NOT
 * NULL → 400) — they must survive the term purge. Scope-guarded.
 */
export async function deleteAccount(scope: AdminScope, accountId: string): Promise<void> {
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  const db = getServiceClient();
  const { data, error } = await db
    .from("accounts")
    .select("id, preview_owner")
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, "not_found");
  if (((data as { preview_owner?: string | null }).preview_owner ?? null) !== null) {
    throw new HttpError(400, "preview_account");
  }
  const { error: dErr } = await db.from("accounts").delete().eq("id", accountId);
  if (dErr) throw new Error(dErr.message);
}

// ---------------------------------------------------------------------------
// Instructor note (dossier editor + /me banner — plan §2.4). Handles only.
// ---------------------------------------------------------------------------

const INSTRUCTOR_NOTE_MAX = 2000;

/** Save (or clear, when empty) the instructor note on an account. Scope-guarded. */
export async function setInstructorNote(
  scope: AdminScope,
  accountId: string,
  note: unknown
): Promise<string | null> {
  if (note !== null && typeof note !== "string") throw new HttpError(400, "bad_note");
  if (typeof note === "string" && note.length > INSTRUCTOR_NOTE_MAX) {
    throw new HttpError(400, "note_too_long");
  }
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  const trimmed = typeof note === "string" ? note.trim() : "";
  const value = trimmed.length > 0 ? trimmed : null;
  const db = getServiceClient();
  const { error } = await db
    .from("accounts")
    .update({ instructor_note: value })
    .eq("id", accountId);
  if (error) throw new Error(error.message);
  return value;
}

// ---------------------------------------------------------------------------
// Codes: reveal (mint-if-missing) + re-mint.
// ---------------------------------------------------------------------------

/**
 * Reveal an account's access code (minting one if it somehow has none).
 * Scope-guarded; the raw code is returned to the ADMIN on an explicit click
 * only — the roster list itself never carries codes.
 */
export async function revealCode(scope: AdminScope, accountId: string): Promise<string> {
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  return ensurePersonalCode(accountId);
}

/**
 * RE-MINT: delete the account's code row and mint a fresh one. The old code
 * (and any session cookie carrying its id) stops working immediately —
 * resolveAccountById finds nothing.
 */
export async function remintCode(scope: AdminScope, accountId: string): Promise<string> {
  if (!(await accountInScope(scope, accountId))) throw new HttpError(403, "forbidden");
  const db = getServiceClient();
  const { error } = await db.from("access_codes").delete().eq("account_id", accountId);
  if (error) throw new Error(error.message);
  return ensurePersonalCode(accountId);
}

// ---------------------------------------------------------------------------
// CSV export (pure renderer — the route supplies the composed rows).
// ---------------------------------------------------------------------------

/**
 * Render rows to CSV given an ordered column spec. Cells go through
 * core/csv.ts escapeCsv — RFC-4180 quoting PLUS the spreadsheet
 * formula-injection guard.
 */
export function toCsv<T>(
  columns: { header: string; get: (row: T) => unknown }[],
  rows: T[]
): string {
  const header = columns.map((c) => c.header).join(",");
  const body = rows.map((r) => columns.map((c) => escapeCsv(c.get(r))).join(","));
  return [header, ...body].join("\n") + "\n";
}
