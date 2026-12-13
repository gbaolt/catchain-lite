const quantityFormat = new Intl.NumberFormat("en-US")

/** Whole-unit quantity with thousands separators, exact for any bigint. */
export function formatQuantity(value: bigint) {
  return quantityFormat.format(value)
}

/** `0x1234…abcd`: keeps the prefix plus four leading and four trailing digits. */
export function truncateHex(value: string) {
  if (value.length <= 11) return value
  return `${value.slice(0, 6)}…${value.slice(-4)}`
}

/** Share of `whole` in basis points (0 to 10,000), or null when `whole` is zero. */
export function shareBps(part: bigint, whole: bigint): number | null {
  if (whole <= 0n) return null
  return Number((part * 10_000n) / whole)
}
