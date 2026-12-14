// Lifecycle states in registry order. The data layer (`@/lib/chain`) exports
// the same union; this copy lets the shell build without it.
export const PROJECT_STATES = [
  "REGISTERED",
  "ASSIGNED",
  "VALIDATED",
  "REJECTED",
  "REPORTED",
  "VERIFIED",
  "ISSUED",
  "REVOKED",
] as const

export type ProjectState = (typeof PROJECT_STATES)[number]
