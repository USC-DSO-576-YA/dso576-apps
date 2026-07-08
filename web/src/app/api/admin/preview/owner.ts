import { HttpError } from "@/lib/http";
import type { AdminSession } from "@/lib/auth/session";
import { INSTRUCTOR_IDS } from "@/lib/core/instructors";
import { isPreviewOwner, type PreviewOwner } from "@/lib/core/preview";

// Shared by GET/POST /api/admin/preview and POST /api/admin/preview/reset:
// which preview student does this admin drive?
//
//   scope 'ps' / 'ya' → their OWN preview row, always. An explicit `as` that
//     names the OTHER instructor is refused (403) — ps can never drive ya's
//     preview student, and vice versa.
//   scope 'all'       → any row, chosen by `as` (default: the first instructor).
export function resolvePreviewOwner(
  admin: AdminSession,
  asRaw: unknown
): PreviewOwner {
  if (admin.scope === "all") {
    if (asRaw === undefined || asRaw === null || asRaw === "") return INSTRUCTOR_IDS[0];
    if (!isPreviewOwner(asRaw)) throw new HttpError(400, "bad_as");
    return asRaw;
  }
  if (
    asRaw !== undefined &&
    asRaw !== null &&
    asRaw !== "" &&
    asRaw !== admin.scope
  ) {
    throw new HttpError(403, "forbidden");
  }
  return admin.scope;
}
