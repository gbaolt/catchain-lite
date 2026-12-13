import { formatBps } from "@/lib/chain"
import { formatQuantity } from "@/lib/format"

/** "8,000 bps". Zero reads "0 bps", never a dash. */
export function formatScore(bps: bigint): string {
  return `${formatQuantity(bps)} bps`
}

/** "80.00%". */
export function formatPercent(bps: bigint): string {
  return `${formatBps(bps)}%`
}

/** "1 issuance", "9 issuances". */
export function pluralize(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`
}
