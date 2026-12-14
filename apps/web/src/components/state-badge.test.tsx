// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { StateBadge } from "@/components/state-badge"
import { PROJECT_STATES } from "@/lib/project-state"

describe("StateBadge", () => {
  it.each(PROJECT_STATES)("labels %s in text", (state) => {
    render(<StateBadge state={state} />)
    expect(screen.getByText(state)).toBeInTheDocument()
  })

  it("uses the destructive badge only for REJECTED and REVOKED", () => {
    const destructive = PROJECT_STATES.filter((state) => {
      const { container, unmount } = render(<StateBadge state={state} />)
      const variant = container.querySelector("[data-variant]")?.getAttribute("data-variant")
      unmount()
      return variant === "destructive"
    })
    expect(destructive).toEqual(["REJECTED", "REVOKED"])
  })
})
