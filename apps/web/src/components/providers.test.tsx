// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { APP_SCROLL_CONTAINER_ID, ScrollReset } from "./providers"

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

  it("resets both the app scroll container and window when the pathname changes without a hash", () => {
    const { rerender, getByTestId } = render(
      <>
        <ScrollReset />
        <main id={APP_SCROLL_CONTAINER_ID} data-testid="scroll-container" />
      </>,
    )
    const container = getByTestId("scroll-container")
    container.scrollTop = 420
    container.scrollLeft = 24

    nav.pathname = "/projects/2"
    rerender(
      <>
        <ScrollReset />
        <main id={APP_SCROLL_CONTAINER_ID} data-testid="scroll-container" />
      </>,
    )
    expect(container.scrollTop).toBe(0)
    expect(container.scrollLeft).toBe(0)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it("preserves explicit hash navigation when returning to a row", () => {
    const { rerender, getByTestId } = render(
      <>
        <ScrollReset />
        <main id={APP_SCROLL_CONTAINER_ID} data-testid="scroll-container" />
      </>,
    )
    const container = getByTestId("scroll-container")
    container.scrollTop = 300
    window.history.replaceState(null, "", "/#project-2")
    nav.pathname = "/projects/2"
    rerender(
      <>
        <ScrollReset />
        <main id={APP_SCROLL_CONTAINER_ID} data-testid="scroll-container" />
      </>,
    )
    expect(container.scrollTop).toBe(300)
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
