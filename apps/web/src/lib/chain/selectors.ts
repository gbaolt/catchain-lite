import type { ProjectEvent } from "./events"
import type { ProjectRecord, ProjectState, Snapshot } from "./snapshot"

export const PROJECT_SORTS = ["id-asc", "id-desc", "latest"] as const
export type ProjectSort = (typeof PROJECT_SORTS)[number]

export function selectProject(snapshot: Snapshot, id: bigint): ProjectRecord | null {
  return snapshot.projects.get(id) ?? null
}

/** Block of the newest event that touched the project. */
function lastActivity(snapshot: Snapshot, id: bigint): bigint {
  let block = BigInt(0)
  for (const e of snapshot.events) if (e.name !== "Certified" && e.args.id === id) block = e.ref.blockNumber
  return block
}

export function selectProjects(
  snapshot: Snapshot,
  filter: { state?: ProjectState | null; sort?: ProjectSort | null } = {},
): ProjectRecord[] {
  const rows = [...snapshot.projects.values()].filter((p) => !filter.state || p.state === filter.state)
  const sort = filter.sort ?? "id-asc"
  if (sort === "latest") {
    const last = new Map(rows.map((p) => [p.id, lastActivity(snapshot, p.id)]))
    return rows.sort((a, b) => cmp(last.get(b.id)!, last.get(a.id)!) || cmp(b.id, a.id))
  }
  return rows.sort((a, b) => (sort === "id-asc" ? cmp(a.id, b.id) : cmp(b.id, a.id)))
}

/** Ordered events of one project, Retired included. Certified is entity-year and excluded. */
export function selectProjectEvents(snapshot: Snapshot, id: bigint): ProjectEvent[] {
  return snapshot.events.filter((e): e is ProjectEvent => e.name !== "Certified" && e.args.id === id)
}

function cmp(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0
}
