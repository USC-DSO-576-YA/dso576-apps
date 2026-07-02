import crypto from "node:crypto";

// Minimal HMAC-signed cookie payloads. We avoid a JWT dependency; the payload is
// a JSON object, signed with SESSION_SECRET. Tampering is detected by a
// constant-time signature comparison.

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

/**
 * Sign an arbitrary JSON-serialisable payload into a `<body>.<sig>` token.
 * If `expiresInSeconds` is given, an `exp` (epoch seconds) is embedded in the
 * SIGNED payload so verify() can reject expired tokens (tamper-proof, unlike
 * the cookie's own `expires`/`maxAge` which the client controls).
 */
export function sign(payload: object, expiresInSeconds?: number): string {
  const withExp =
    typeof expiresInSeconds === "number"
      ? { ...payload, exp: Math.floor(Date.now() / 1000) + expiresInSeconds }
      : payload;
  const body = b64url(Buffer.from(JSON.stringify(withExp), "utf8"));
  const sig = b64url(
    crypto.createHmac("sha256", secret()).update(body).digest()
  );
  return `${body}.${sig}`;
}

/**
 * Verify a token and return its payload, or null if missing/tampered/expired.
 * If the signed payload carries an `exp` (epoch seconds) in the past, returns
 * null.
 */
export function verify<T = Record<string, unknown>>(
  token: string | undefined | null
): T | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  const expected = b64url(
    crypto.createHmac("sha256", secret()).update(body).digest()
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8")
    ) as T & { exp?: number };
    if (
      typeof payload.exp === "number" &&
      Math.floor(Date.now() / 1000) >= payload.exp
    ) {
      return null;
    }
    return payload as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Cross-app SSO hand-off (plan §3.4). A hand-off token is just a short-lived
// HMAC-signed { access_code_id } tagged kind:"handoff" so it can't be replayed
// as a full session cookie (and vice versa). SESSION_SECRET + token format are
// identical across the quiz + in-class apps, so either app can mint a token the
// other verifies. Keep signHandoff/verifyHandoff byte-identical across the two
// cookies.ts copies — enforced by copySync.test.ts.
// ---------------------------------------------------------------------------

export interface HandoffPayload {
  access_code_id: string;
}

/** Mint a ~60s hand-off token for the given access code. */
export function signHandoff(payload: HandoffPayload): string {
  return sign({ ...payload, kind: "handoff" }, 60);
}

/** Verify a hand-off token; returns the payload only if valid AND kind==="handoff". */
export function verifyHandoff(token: string | undefined | null): HandoffPayload | null {
  const p = verify<HandoffPayload & { kind?: string }>(token);
  if (!p || p.kind !== "handoff" || typeof p.access_code_id !== "string" || !p.access_code_id) {
    return null;
  }
  return { access_code_id: p.access_code_id };
}

// ---------------------------------------------------------------------------
// Cross-app ADMIN hand-off. Mirrors the student hand-off above, but carries the
// admin `scope` instead of an access code, tagged kind:"admin_handoff". Lets an
// admin logged into one app open another app's admin without re-entering the
// password (the target app verifies the shared-secret signature and sets its own
// admin cookie). Kept byte-identical across all three apps' cookies.ts copies.
// SECURITY: readAdmin() in each app rejects any token carrying a `kind`, so a
// leaked/replayed hand-off ticket can never stand in for a real admin cookie.
// ---------------------------------------------------------------------------

export interface AdminHandoffPayload {
  scope: string;
}

/** Mint a ~60s admin hand-off token carrying the caller's scope. */
export function signAdminHandoff(payload: AdminHandoffPayload): string {
  return sign({ ...payload, kind: "admin_handoff" }, 60);
}

/** Verify an admin hand-off token; returns the payload only if valid AND kind==="admin_handoff". */
export function verifyAdminHandoff(
  token: string | undefined | null
): AdminHandoffPayload | null {
  const p = verify<AdminHandoffPayload & { kind?: string }>(token);
  if (!p || p.kind !== "admin_handoff" || typeof p.scope !== "string" || !p.scope) {
    return null;
  }
  return { scope: p.scope };
}

/**
 * Constant-time string compare (used for the admin password). To avoid leaking
 * the length difference via an early return, both inputs are first HMACed to
 * fixed-length (32-byte) digests, then compared with timingSafeEqual.
 */
export function safeEqual(a: string, b: string): boolean {
  const key = secret();
  const da = crypto.createHmac("sha256", key).update(a, "utf8").digest();
  const db = crypto.createHmac("sha256", key).update(b, "utf8").digest();
  // da and db are always 32 bytes, so timingSafeEqual never throws on length.
  // Equal HMAC digests imply equal inputs (collisions are infeasible), and the
  // comparison time no longer depends on input length.
  return crypto.timingSafeEqual(da, db);
}
