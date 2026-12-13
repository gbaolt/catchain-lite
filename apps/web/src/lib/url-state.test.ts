import { describe, expect, it } from "vitest"

import {
  networkParser,
  projectIdParser,
  projectQueryParser,
  scenarioParser,
  sortParser,
  stateParser,
  tabParser,
} from "@/lib/url-state"

describe("URL parsers reject invalid links", () => {
  it.each([
    ["tab", tabParser, "registry", "admin"],
    ["network", networkParser, "sepolia", "mainnet"],
    ["state", stateParser, "REVOKED", "revoked"],
    ["sort", sortParser, "score-desc", "random"],
    ["scenario", scenarioParser, "us-aligned", "us_aligned"],
  ] as const)("%s accepts %s and rejects %s", (_name, parser, valid, invalid) => {
    expect(parser.parse(valid)).toBe(valid)
    expect(parser.parse(invalid)).toBeNull()
  })

  it("parses project ids as bigint and rejects zero, signs and leading zeros", () => {
    expect(projectIdParser.parse("9")).toBe(9n)
    expect(projectIdParser.parse("115792089237316195423570985008687907853269984665640564039457584007913129639935")).toBe(
      2n ** 256n - 1n
    )
    for (const bad of ["0", "09", "-1", "1e3", "0x1", " 1", ""]) {
      expect(projectIdParser.parse(bad)).toBeNull()
    }
  })

  it("round-trips project ids through the URL", () => {
    const id = 12_345_678_901_234_567_890n
    expect(projectIdParser.parse(projectIdParser.serialize(id))).toBe(id)
  })

  it("keeps the project search to digits", () => {
    expect(projectQueryParser.parse("09")).toBe("09")
    expect(projectQueryParser.parse("9a")).toBeNull()
  })

  it("falls back to defaults", () => {
    expect(tabParser.defaultValue).toBe("registry")
    expect(networkParser.defaultValue).toBe("anvil")
    expect(sortParser.defaultValue).toBe("id-asc")
    expect(scenarioParser.defaultValue).toBe("bau")
  })
})
