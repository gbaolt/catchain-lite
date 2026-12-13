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

export const projectIdParser = createParser({
  parse: (value) => (PROJECT_ID_PATTERN.test(value) ? BigInt(value) : null),
  serialize: (value: bigint) => value.toString(),
  eq: (a, b) => a === b,
})

// Free-text project ID search: digits only, trimmed to uint256 length.
export const projectQueryParser = createParser({
  parse: (value) => (/^\d{1,78}$/.test(value) ? value : null),
  serialize: (value: string) => value,
})

export const tabParser = parseAsStringLiteral(DASHBOARD_TABS).withDefault("registry")
export const networkParser = parseAsStringLiteral(NETWORK_SLUGS).withDefault(
  DEFAULT_NETWORK.slug
)
export const stateParser = parseAsStringLiteral(PROJECT_STATES)
export const sortParser = parseAsStringLiteral(SORT_KEYS).withDefault("id-asc")
export const scenarioParser = parseAsStringLiteral(SCENARIOS).withDefault("bau")

// Selections push a history entry so Back restores them; typing replaces.
export const dashboardParsers = {
  tab: tabParser.withOptions({ history: "push" }),
  network: networkParser.withOptions({ history: "push" }),
  project: projectIdParser.withOptions({ history: "push" }),
  q: projectQueryParser.withOptions({ history: "replace" }),
  state: stateParser.withOptions({ history: "push" }),
  sort: sortParser.withOptions({ history: "push" }),
  scenario: scenarioParser.withOptions({ history: "push" }),
}

export function useDashboardQuery() {
  return useQueryStates(dashboardParsers)
}

/** The selected read network. Independent of any connected wallet. */
export function useReadNetwork() {
  const [slug, setSlug] = useQueryState("network", dashboardParsers.network)
  return { network: networkBySlug(slug), setNetwork: setSlug }
}
