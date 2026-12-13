import { createParser, parseAsStringLiteral, useQueryStates } from "nuqs"

import { DEFAULT_NETWORK, NETWORK_SLUGS, networkBySlug, type NetworkSlug } from "@/lib/networks"
import { PROJECT_STATES } from "@/lib/chain"

export const DASHBOARD_TABS = ["registry", "ci-history", "nyc"] as const
export type DashboardTab = (typeof DASHBOARD_TABS)[number]

export const SORT_KEYS = [
  "id-asc",
  "id-desc",
  "score-desc",
  "score-asc",
  "issued-desc",
] as const
export type SortKey = (typeof SORT_KEYS)[number]

export const SCENARIOS = ["bau", "us-aligned"] as const
export type Scenario = (typeof SCENARIOS)[number]

// uint256 project ids: positive decimal integers without leading zeros.
const PROJECT_ID_PATTERN = /^[1-9]\d{0,77}$/
const MAX_UINT256 = (1n << 256n) - 1n

function parseProjectId(value: string) {
  if (!PROJECT_ID_PATTERN.test(value)) return null
  const id = BigInt(value)
  return id <= MAX_UINT256 ? id : null
}

const projectIdParser = createParser({
  parse: parseProjectId,
  serialize: (value: bigint) => value.toString(),
  eq: (a, b) => a === b,
})

// Free-text project ID search: digits only, at most uint256 length.
const projectQueryParser = createParser({
  parse: (value) => (/^\d{1,78}$/.test(value) ? value : null),
  serialize: (value: string) => value,
})

// The registry row a page starts from, counted from 1. Pages are 5 rows wide on desktop and 3 on
// phones, so the URL holds a row rather than a page number: it names the same rows at any width.
// Rows past the end are clamped where the rows are known.
const rowParser = createParser({
  parse: (value) => (/^[1-9]\d{0,8}$/.test(value) ? Number(value) : null),
  serialize: (value: number) => value.toString(),
})

const push = { history: "push" } as const

/**
 * The only URL contract: selections push a history entry so Back restores
 * them; typing in the project search replaces it. Invalid values parse to
 * null and fall back to the default. A new search, state, sort or network
 * returns the registry to its first row.
 */
export const dashboardParsers = {
  tab: parseAsStringLiteral(DASHBOARD_TABS).withDefault("registry").withOptions(push),
  network: parseAsStringLiteral(NETWORK_SLUGS)
    .withDefault(DEFAULT_NETWORK.slug)
    .withOptions(push),
  project: projectIdParser.withOptions(push),
  q: projectQueryParser.withOptions({ history: "replace" }),
  state: parseAsStringLiteral(PROJECT_STATES).withOptions(push),
  sort: parseAsStringLiteral(SORT_KEYS).withDefault("id-asc").withOptions(push),
  from: rowParser.withDefault(1).withOptions(push),
  scenario: parseAsStringLiteral(SCENARIOS).withDefault("bau").withOptions(push),
}

export function useDashboardQuery() {
  return useQueryStates(dashboardParsers)
}

const networkParsers = { network: dashboardParsers.network, from: dashboardParsers.from }

/** The selected read network. Independent of any connected wallet. A new network starts on its first row. */
export function useReadNetwork() {
  const [{ network: slug }, setQuery] = useQueryStates(networkParsers)
  return {
    network: networkBySlug(slug),
    setNetwork: (next: NetworkSlug) => {
      // A pending "Back to registry" row hash names a project on the old network.
      if (/^#(project|issuance)-\d+$/.test(window.location.hash)) {
        // A null state lets the App Router take the new URL as its own (see clearHash in the registry).
        window.history.replaceState(null, "", window.location.pathname + window.location.search)
      }
      return setQuery({ network: next, from: null })
    },
  }
}
