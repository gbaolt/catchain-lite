import {
  createParser,
  parseAsStringLiteral,
  useQueryState,
  useQueryStates,
} from "nuqs"

import { DEFAULT_NETWORK, NETWORK_SLUGS, networkBySlug } from "@/lib/networks"
import { PROJECT_STATES } from "@/lib/project-state"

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

const push = { history: "push" } as const

/**
 * The only URL contract: selections push a history entry so Back restores
 * them; typing in the project search replaces it. Invalid values parse to
 * null and fall back to the default.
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
  scenario: parseAsStringLiteral(SCENARIOS).withDefault("bau").withOptions(push),
}

export function useDashboardQuery() {
  return useQueryStates(dashboardParsers)
}

/** The selected read network. Independent of any connected wallet. */
export function useReadNetwork() {
  const [slug, setSlug] = useQueryState("network", dashboardParsers.network)
  return { network: networkBySlug(slug), setNetwork: setSlug }
}
