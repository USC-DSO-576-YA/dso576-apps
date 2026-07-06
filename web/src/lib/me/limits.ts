// Client-safe me/ constants + types (no DB import — client components may
// import THIS module, never ./profile, which pulls in the service-role client).
// The server-side validation in ./profile uses these same values, so the UI
// maxLength caps and the API rejections can never drift apart.

export type CheckinStatus = "going_well" | "getting_by" | "struggling";

export const CHECKIN_STATUSES: readonly CheckinStatus[] = [
  "going_well",
  "getting_by",
  "struggling",
];

/** Free-text field caps (server-enforced; the UI mirrors them as maxLength). */
export const PROFILE_FIELD_MAX = 2000;
export const PREFERRED_NAME_MAX = 80;
export const CHECKIN_MESSAGE_MAX = 2000;
