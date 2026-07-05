// Client helper: open one of the other course apps and carry the student's
// sign-in with them. The setup site has no session, but it holds the access code;
// this mints a ~60s hand-off token (POST /api/handoff) and lands on the target's
// /sso, which sets that app's session. Falls back to a plain navigation when there
// is no code or the hand-off fails, so links always work.
export async function openWithSso(targetHref: string, code: string | null): Promise<void> {
  const base = targetHref.replace(/\/+$/, "");
  if (code) {
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (res.ok) {
        const b = (await res.json()) as { token?: string };
        if (b.token) {
          window.location.href = `${base}/sso?sso=${encodeURIComponent(b.token)}`;
          return;
        }
      }
    } catch {
      /* fall through to a plain navigation */
    }
  }
  window.location.href = base;
}
