import type { Issuance, ProjectRecord, ProjectState, Snapshot, Totals } from "@/lib/chain"
import { compareRefs } from "@/lib/chain/events"
import type { SortKey } from "@/lib/url-state"

export type ProjectFilter = {
  /** Digit string: matches ids whose decimal form starts with it. */
  q: string | null
  state: ProjectState | null
  sort: SortKey
}

function compareBigint(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function byId(a: ProjectRecord, b: ProjectRecord): number {
  return compareBigint(a.id, b.id)
}

/**
 * Orders by a field of the issuance. A project without one (never issued) goes
 * after every issued project in both directions; an issuance of 0 is a value.
 */
function byIssuance(pick: (issuance: Issuance) => bigint, direction: 1 | -1) {
  return (a: ProjectRecord, b: ProjectRecord): number => {
    if (a.issuance === null || b.issuance === null) {
      if (a.issuance === b.issuance) return byId(a, b)
      return a.issuance === null ? 1 : -1
    }
    return direction * compareBigint(pick(a.issuance), pick(b.issuance)) || byId(a, b)
  }
}

const COMPARATORS: Record<SortKey, (a: ProjectRecord, b: ProjectRecord) => number> = {
  "id-asc": byId,
  "id-desc": (a, b) => byId(b, a),
  "score-desc": byIssuance((i) => i.ciBps, -1),
  "score-asc": byIssuance((i) => i.ciBps, 1),
  "issued-desc": byIssuance((i) => i.gross, -1),
}

export function filterProjects(snapshot: Snapshot, { q, state, sort }: ProjectFilter): ProjectRecord[] {
  return [...snapshot.projects.values()]
    .filter((p) => (state === null || p.state === state) && (q === null || p.id.toString().startsWith(q)))
    .sort(COMPARATORS[sort])
}

/** Every project that has an issuance, REVOKED ones included, in chain order of issuance. */
export function issuanceHistory(snapshot: Snapshot): { project: ProjectRecord; issuance: Issuance }[] {
  const rows: { project: ProjectRecord; issuance: Issuance }[] = []
  for (const project of snapshot.projects.values()) {
    if (project.issuance !== null) rows.push({ project, issuance: project.issuance })
  }
  return rows.sort((a, b) => compareRefs(a.issuance.ref, b.issuance.ref))
}

/** Verified projects that have no issuance yet, by id. */
export function awaitingIssuance(snapshot: Snapshot): ProjectRecord[] {
  return [...snapshot.projects.values()].filter((p) => p.state === "VERIFIED" && p.issuance === null).sort(byId)
}

/** Credits still held after retirements and revocations. */
export function outstanding(totals: Totals): bigint {
  return totals.gross - totals.retired - totals.revoked
}
