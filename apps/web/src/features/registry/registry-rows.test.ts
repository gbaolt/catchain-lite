import { describe, expect, it } from "vitest"

import type { SortKey } from "@/lib/url-state"

import { awaitingIssuance, filterProjects, issuanceHistory, outstanding } from "./registry-rows"
import { projectOf, ref, registrySnapshot } from "./test-fixtures"

const spec = (ciBps: bigint, reward: bigint, buffer: bigint, block?: number, logIndex?: number) => ({
  ciBps,
  reward,
  buffer,
  block,
  logIndex,
})

// Scores 9: 8000, 4: 9200, 2: 0 (a real zero), 6 and 1: never issued. Ties on 8000: 3 and 9.
const snapshot = registrySnapshot([
  projectOf(1, null),
  projectOf(2, spec(0n, 0n, 100n, 810)),
  projectOf(3, spec(8000n, 400n, 100n, 805)),
  projectOf(4, spec(9200n, 900n, 50n, 820)),
  projectOf(6, null, { state: "REGISTERED" }),
  projectOf(9, spec(8000n, 2400n, 600n, 802), { state: "REVOKED", revocation: { burned: 1n, fromBuffer: 1n, reason: `0x${"ab".repeat(32)}`, ref: ref(900) } }),
  projectOf(10, spec(5000n, 50n, 50n, 805, 1)),
])

const ids = (sort: SortKey, q: string | null = null, state = null as Parameters<typeof filterProjects>[1]["state"]) =>
  filterProjects(snapshot, { q, state, sort }).map((p) => Number(p.id))

describe("filterProjects sort", () => {
  it.each<[SortKey, number[]]>([
    ["id-asc", [1, 2, 3, 4, 6, 9, 10]],
    ["id-desc", [10, 9, 6, 4, 3, 2, 1]],
    // Missing issuance (1, 6) sorts last; 0 bps is a real score and the lowest one.
    ["score-desc", [4, 3, 9, 10, 2, 1, 6]],
    ["score-asc", [2, 10, 3, 9, 4, 1, 6]],
    // gross: 4 -> 950, 9 -> 3000, 3 -> 500, 10 -> 100, 2 -> 100 (tie broken by id)
    ["issued-desc", [9, 4, 3, 2, 10, 1, 6]],
  ])("%s", (sort, expected) => {
    expect(ids(sort)).toEqual(expected)
  })

  it("breaks score ties by ascending id in both directions", () => {
    const high = ids("score-desc").filter((id) => id === 3 || id === 9)
    const low = ids("score-asc").filter((id) => id === 3 || id === 9)
    expect(high).toEqual([3, 9])
    expect(low).toEqual([3, 9])
  })

  it("keeps ids in bigint order beyond the safe integer range", () => {
    const big = registrySnapshot([projectOf(1, null), { ...projectOf(2, null), id: 2n ** 80n }, { ...projectOf(3, null), id: 2n ** 79n }])
    expect(filterProjects(big, { q: null, state: null, sort: "id-desc" }).map((p) => p.id)).toEqual([2n ** 80n, 2n ** 79n, 1n])
  })
})

describe("filterProjects filters", () => {
  it("matches ids whose decimal string starts with q", () => {
    expect(ids("id-asc", "1")).toEqual([1, 10])
    expect(ids("id-asc", "10")).toEqual([10])
    expect(ids("id-asc", "5")).toEqual([])
    expect(ids("id-asc", "01")).toEqual([])
  })

  it("filters by project state", () => {
    expect(ids("id-asc", null, "VERIFIED")).toEqual([1])
    expect(ids("id-asc", null, "REVOKED")).toEqual([9])
    expect(ids("id-asc", null, "REJECTED")).toEqual([])
  })

  it("combines q and state", () => {
    expect(ids("id-asc", "1", "ISSUED")).toEqual([10])
  })
})

describe("issuanceHistory", () => {
  it("lists every issued project in chain order, revoked ones included", () => {
    // Blocks: 9 -> 802, 3 -> 805 (log 0), 10 -> 805 (log 1), 2 -> 810, 4 -> 820.
    const history = issuanceHistory(snapshot)
    expect(history.map(({ project }) => Number(project.id))).toEqual([9, 3, 10, 2, 4])
    expect(history.find(({ project }) => project.id === 9n)?.project.state).toBe("REVOKED")
    expect(history.find(({ project }) => project.id === 9n)?.issuance.ciBps).toBe(8000n)
    expect(history.every(({ project, issuance }) => project.issuance === issuance)).toBe(true)
  })

  it("leaves out projects that were never issued", () => {
    const rows = issuanceHistory(registrySnapshot([projectOf(1, null), projectOf(2, null, { state: "REGISTERED" })]))
    expect(rows).toEqual([])
  })
})

describe("awaitingIssuance", () => {
  it("returns verified projects without an issuance by ascending id", () => {
    const rows = registrySnapshot([projectOf(5, null), projectOf(3, null), projectOf(4, null, { state: "REGISTERED" }), projectOf(2, spec(1n, 1n, 1n))])
    expect(awaitingIssuance(rows).map((p) => Number(p.id))).toEqual([3, 5])
  })
})

describe("outstanding", () => {
  it("subtracts retirements and revocations from the gross total", () => {
    expect(
      outstanding({
        projects: 3,
        reward: 22_332n,
        buffer: 5_584n,
        gross: 27_916n,
        retired: 1_420n,
        revokedBurned: 1_500n,
        revokedFromBuffer: 0n,
        revoked: 1_500n,
      }),
    ).toBe(24_996n)
  })
})
