// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"

import { rememberProjectRow } from "./hash-target"

afterEach(() => {
  window.history.replaceState(null, "", "/")
})

describe("rememberProjectRow", () => {
  it("starts the registry entry from the opened row and names it in the hash, keeping history state", () => {
    const state = { kept: true }
    window.history.replaceState(state, "", "/?network=anvil&sort=id-desc&from=6")
    rememberProjectRow(9n, 8)
    expect(window.location.search).toBe("?network=anvil&sort=id-desc&from=8")
    expect(window.location.hash).toBe("#project-9")
    expect(window.history.state).toBe(state)
  })

  it("leaves the default first row out of the URL", () => {
    window.history.replaceState(null, "", "/?from=6")
    rememberProjectRow(1n, 1)
    expect(window.location.search).toBe("")
    expect(window.location.hash).toBe("#project-1")
  })
})
