// The two course sections ("cohorts"). Students who aren't on the roster pick
// one when they add themselves; it rides along with their submission so the
// instructor can match them. Shared by the client picker and the submit route
// (server validates the id and stores the human label in the CSV).

export interface Cohort {
  id: string;
  label: string;
}

export const COHORTS: Cohort[] = [
  { id: "mon-wed", label: "Mon–Wed 12:30pm" },
  { id: "tue-thu", label: "Tue–Thu 9:30am" },
];

const BY_ID = new Map(COHORTS.map((c) => [c.id, c]));
const BY_LABEL = new Map(COHORTS.map((c) => [c.label, c]));

/** Resolve a cohort id OR label to its canonical human label, or null. */
export function cohortLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  return BY_ID.get(v)?.label ?? BY_LABEL.get(v)?.label ?? null;
}
