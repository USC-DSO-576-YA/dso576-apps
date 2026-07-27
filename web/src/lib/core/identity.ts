import { getServiceClient } from "../db";
import { todayPacificDate } from "./pacific";
import { generateCode, generateHandle } from "./identifier";

// THE identity layer (FERPA de-identification plan §2.1/§2.2/§4.1). After the
// de-identification the app is fully pseudonymous: an account is a random
// public HANDLE + a secret 12-char access CODE, and NOTHING here ever touches a
// name, email, or GitHub username. There is NO signup seam and no email/GitHub
// login — the whole self-registration + identity-recovery cluster was DELETED.
//
// Two creation paths only, both minting via the shared identifier fixture
// (§2.1): mintAccount (admin emergency Add) and the offline mint_accounts.py.
// Login is code-only, rate-limited, and the sole unauthenticated write surface.
//
// The pure identifier helpers (alphabet/lengths/classify/format/generators)
// live in ./identifier so client components can import them too — re-exported
// here for the server call sites.

export {
  CODE_ALPHABET,
  CODE_LENGTH,
  HANDLE_PREFIX,
  HANDLE_BODY_LENGTH,
  BAD_CHARS_MESSAGE,
  generateCode,
  generateHandle,
  classifyIdentifierInput,
  formatCodeForDisplay,
  type IdentifierClass,
} from "./identifier";

export interface AccountIdentity {
  access_code_id: string;
  account_id: string;
  /** The public pseudonym (`S-XXXXXX`). Replaces the identity-era name/email. */
  handle: string;
  section_id: string | null;
  active_module_id: string | null; // section's current quiz (pinned module wins)
  /** Instructor-authored note shown to the student on /me (plan §4.1). */
  instructor_note: string | null;
  /** True for the two instructor preview accounts (accounts.preview_owner
   *  IS NOT NULL). Counted NOWHERE; dashboards mark them "(preview)". */
  is_preview: boolean;
}

// ---------------------------------------------------------------------------
// Access codes: 12 chars from the unambiguous alphabet (see ./identifier).
// Uniqueness is enforced by a DB unique constraint; callers retry on collision.
// ---------------------------------------------------------------------------

interface CodeRow {
  id: string;
  code: string;
}

/**
 * Return the account's existing access-code row, or mint one if it has none.
 * Idempotent: one code per account (access_codes.account_id is unique).
 */
async function ensureCodeRow(accountId: string): Promise<CodeRow> {
  const db = getServiceClient();
  const { data: existing } = await db
    .from("access_codes")
    .select("id, code")
    .eq("account_id", accountId)
    .maybeSingle();
  if (existing) return existing as CodeRow;

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateCode();
    const { data, error } = await db
      .from("access_codes")
      .insert({ account_id: accountId, code })
      .select("id, code")
      .maybeSingle();
    if (!error && data) return data as CodeRow;
    if (error) {
      // A concurrent insert may have created this account's code (duplicate on
      // account_id) — re-read before deciding. A code-value collision falls
      // through to retry with a fresh code.
      const { data: now } = await db
        .from("access_codes")
        .select("id, code")
        .eq("account_id", accountId)
        .maybeSingle();
      if (now) return now as CodeRow;
      if (!`${error.message}`.toLowerCase().includes("duplicate")) throw error;
    }
  }
  throw new Error("could not mint a unique code after retries");
}

/** Mint (or return the existing) single personal code for an account. */
export async function ensurePersonalCode(accountId: string): Promise<string> {
  return (await ensureCodeRow(accountId)).code;
}

/**
 * RE-MINT: delete the account's code row so a fresh one is minted next call.
 * The old code (and any session cookie carrying its id) stops working
 * immediately — resolveAccountById finds nothing. Kept for the admin Re-mint
 * path (core/accounts) at the new 12-char length.
 */
export async function remintPersonalCode(accountId: string): Promise<string> {
  const db = getServiceClient();
  const { error } = await db.from("access_codes").delete().eq("account_id", accountId);
  if (error) throw error;
  return ensurePersonalCode(accountId);
}

/**
 * Fetch the raw access-code string for an access_code_id. Used ONLY to show a
 * signed-in student their OWN code (GET /api/auth/my-code reads their session
 * cookie → id → code) and the admin Reveal path. Never a lookup keyed by
 * anything a stranger controls.
 */
export async function getCodeById(accessCodeId: string): Promise<string | null> {
  const db = getServiceClient();
  const id = accessCodeId.trim();
  if (!id) return null;
  const { data, error } = await db
    .from("access_codes")
    .select("code")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data?.code as string | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Minting a whole account (admin emergency Add + parity with mint_accounts.py).
// ---------------------------------------------------------------------------

/**
 * Create ONE account row (random handle, retry on the unique index exactly like
 * ensureCodeRow does for codes) and mint its 12-char code. THE single in-app
 * creation path (plan §4.1) — there is no name/email/github, ever. Returns the
 * new id + handle + the raw code (shown once so the admin can hand it over).
 */
export async function mintAccount(input: {
  section_id: string | null;
}): Promise<{ id: string; handle: string; code: string }> {
  const db = getServiceClient();
  const section_id = input.section_id ?? null;

  let accountId: string | null = null;
  let handle = "";
  for (let attempt = 0; attempt < 10; attempt++) {
    handle = generateHandle();
    const { data, error } = await db
      .from("accounts")
      .insert({ handle, section_id })
      .select("id, handle")
      .maybeSingle();
    if (!error && data) {
      accountId = String((data as { id: unknown }).id);
      handle = String((data as { handle: unknown }).handle);
      break;
    }
    // A handle collision (unique violation) → retry with a fresh handle.
    if (error && !`${error.message}`.toLowerCase().includes("duplicate")) throw error;
  }
  if (!accountId) throw new Error("could not mint a unique handle after retries");

  const code = await ensurePersonalCode(accountId);
  return { id: accountId, handle, code };
}

/**
 * Stamp accounts.first_login_on (Pacific DATE) on the FIRST successful code
 * login and never again — the `.is('first_login_on', null)` guard makes the
 * update a no-op once set (also the "Never signed in" delivery-failure detector,
 * plan §2.2.4). Called ONLY by the login route on a resolved code.
 */
export async function markFirstLogin(accountId: string): Promise<void> {
  const id = accountId.trim();
  if (!id) return;
  const db = getServiceClient();
  const { error } = await db
    .from("accounts")
    .update({ first_login_on: todayPacificDate() })
    .eq("id", id)
    .is("first_login_on", null);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Identity resolution (code login + session refresh).
// ---------------------------------------------------------------------------

const IDENTITY_SELECT =
  "id, accounts(id, handle, section_id, pinned_module_id, preview_owner, instructor_note, sections(current_module_id))";

interface IdentityJoinRow {
  id: string;
  accounts: {
    id: string;
    handle: string;
    section_id: string | null;
    pinned_module_id: string | null;
    preview_owner: string | null;
    instructor_note: string | null;
    sections: { current_module_id: string | null } | null;
  } | null;
}

function toIdentity(row: IdentityJoinRow): AccountIdentity | null {
  if (!row.accounts) return null;
  const a = row.accounts;
  return {
    access_code_id: row.id,
    account_id: a.id,
    handle: a.handle,
    section_id: a.section_id,
    active_module_id: a.pinned_module_id ?? a.sections?.current_module_id ?? null,
    instructor_note: a.instructor_note ?? null,
    is_preview: (a.preview_owner ?? null) !== null,
  };
}

/** Run the single login query for a code. Returns null for an unknown code. */
export async function resolveAccountByCode(
  code: string
): Promise<AccountIdentity | null> {
  const db = getServiceClient();
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return null;

  const { data, error } = await db
    .from("access_codes")
    .select(IDENTITY_SELECT)
    .eq("code", trimmed)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as IdentityJoinRow | null;
  return row ? toIdentity(row) : null;
}

/**
 * Resolve an account from an access_code_id (the session cookie carries only the
 * id, never the raw code). Returns null for an unknown id.
 */
export async function resolveAccountById(
  accessCodeId: string
): Promise<AccountIdentity | null> {
  const db = getServiceClient();
  const id = accessCodeId.trim();
  if (!id) return null;

  const { data, error } = await db
    .from("access_codes")
    .select(IDENTITY_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as IdentityJoinRow | null;
  return row ? toIdentity(row) : null;
}
