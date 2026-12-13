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

const FAILED_STATES: ReadonlySet<ProjectState> = new Set(["REJECTED", "REVOKED"])

export function isFailedState(state: ProjectState) {
  return FAILED_STATES.has(state)
}
