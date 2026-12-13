import { describe, expect, it } from "vitest"

import { formatQuantity, shareBps, truncateHex } from "@/lib/format"

describe("formatQuantity", () => {
  it("groups thousands exactly, beyond Number precision", () => {
    expect(formatQuantity(27_916n)).toBe("27,916")
    expect(formatQuantity(0n)).toBe("0")
    expect(formatQuantity(2n ** 70n)).toBe("1,180,591,620,717,411,303,424")
  })
})

describe("truncateHex", () => {
  it("keeps the prefix, four leading and four trailing digits", () => {
    expect(truncateHex("0x32D8a1b2c3d4e5f60718293a4b5c6d7e8f9032d8")).toBe("0x32D8…32d8")
  })

  it("leaves short values whole", () => {
    expect(truncateHex("0x1234abcd")).toBe("0x1234abcd")
  })
})

describe("shareBps", () => {
  it("returns the share in basis points, rounded down", () => {
    expect(shareBps(22_332n, 27_916n)).toBe(7999n)
    expect(shareBps(1n, 3n)).toBe(3333n)
  })

  it("returns null when nothing was issued, never zero", () => {
    expect(shareBps(0n, 0n)).toBeNull()
  })
})
