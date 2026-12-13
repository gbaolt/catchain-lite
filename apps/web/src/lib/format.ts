const quantityFormat = new Intl.NumberFormat("en-US")

/** Whole-unit quantity with thousands separators, exact for any bigint. */
export function formatQuantity(value: bigint) {
  return quantityFormat.format(value)
}

/** `0x1234…abcd`: keeps the prefix plus `lead` and `tail` hex digits. */
export function truncateHex(value: string, lead = 4, tail = 4) {
  if (value.length <= 2 + lead + tail + 1) return value
  return `${value.slice(0, 2 + lead)}…${value.slice(-tail)}`
}

/** Reward share of gross in basis points, or null when nothing was issued. */
export function shareBps(part: bigint, whole: bigint): bigint | null {
  if (whole <= 0n) return null
  return (part * 10_000n) / whole
}
