// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ScrollReset } from "./providers"

const nav = vi.hoisted(() => ({ pathname: "/" }))
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
}))

describe("ScrollReset", () => {
  let scrollTo: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    nav.pathname = "/"
    window.history.replaceState(null, "", "/")
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "auto"
    }
    scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {})
  })

  afterEach(() => {
    scrollTo.mockRestore()
  })

  it("sets manual scroll restoration and does not scroll on initial mount", () => {
    render(<ScrollReset />)
    if ("scrollRestoration" in window.history) {
      expect(window.history.scrollRestoration).toBe("manual")
    }
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it("resets scroll to top when the pathname changes without a hash", () => {
    const { rerender } = render(<ScrollReset />)
    nav.pathname = "/projects/2"
    rerender(<ScrollReset />)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it("preserves explicit hash navigation when returning to a row", () => {
    const { rerender } = render(<ScrollReset />)
    window.history.replaceState(null, "", "/#project-2")
    nav.pathname = "/projects/2"
    rerender(<ScrollReset />)
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
