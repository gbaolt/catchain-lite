// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { NuqsTestingAdapter } from "nuqs/adapters/testing"
import { describe, expect, it } from "vitest"

import { dashboardParsers, useDashboardQuery } from "@/lib/url-state"

const { tab, network, project, q, state, sort, scenario } = dashboardParsers

function readQuery(searchParams: string) {
  const { result } = renderHook(() => useDashboardQuery(), {
    wrapper: ({ children }) => (
      <NuqsTestingAdapter searchParams={searchParams}>{children}</NuqsTestingAdapter>
    ),
  })
  return result.current[0]
}

describe("URL parsers reject invalid links", () => {
  it.each([
    ["tab", tab, "registry", "admin"],
    ["network", network, "sepolia", "mainnet"],
    ["state", state, "REVOKED", "revoked"],
    ["sort", sort, "score-desc", "random"],
    ["scenario", scenario, "us-aligned", "us_aligned"],
  ] as const)("%s accepts %s and rejects %s", (_name, parser, valid, invalid) => {
    expect(parser.parse(valid)).toBe(valid)
    expect(parser.parse(invalid)).toBeNull()
  })

  it("parses project ids as uint256 bigints", () => {
    const maxUint256 = 2n ** 256n - 1n
    expect(project.parse("9")).toBe(9n)
    expect(project.parse(maxUint256.toString())).toBe(maxUint256)
    const twoTo256 = (2n ** 256n).toString()
    for (const bad of ["0", "09", "-1", "1e3", "0x1", " 1", "", twoTo256, "9".repeat(78)]) {
      expect(project.parse(bad)).toBeNull()
    }
  })

  it("round-trips project ids through the URL", () => {
    const id = 12_345_678_901_234_567_890n
    expect(project.parse(project.serialize(id))).toBe(id)
  })

  it("keeps the project search to digits", () => {
    expect(q.parse("09")).toBe("09")
    expect(q.parse("9a")).toBeNull()
  })
})

describe("useDashboardQuery", () => {
  it("returns defaults for an empty URL", () => {
    expect(readQuery("")).toEqual({
      tab: "registry",
      network: "anvil",
      project: null,
      q: null,
      state: null,
      sort: "id-asc",
      scenario: "bau",
    })
  })

  it("replaces invalid values with defaults and keeps valid ones", () => {
    expect(readQuery("?tab=nyc&network=mainnet&project=007&state=ISSUED&sort=bogus")).toMatchObject({
      tab: "nyc",
      network: "anvil",
      project: null,
      state: "ISSUED",
      sort: "id-asc",
    })
  })
})
