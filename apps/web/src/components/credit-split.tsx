"use client"

import { Meter, MeterIndicator, MeterLabel, MeterTrack } from "@ui-sdk/react/meter"

import { formatQuantity, shareBps } from "@/lib/format"
import { cn } from "@/lib/utils"

type CreditSplitProps = {
  /** Sum of CreditsIssued.reward: tradeable credits. */
  reward: bigint
  /** Sum of CreditsIssued.buffer: locked buffer credits. */
  buffer: bigint
  unit?: string
  className?: string
}

function percent(bps: number) {
  return `${(bps / 100).toFixed(2)}%`
}

/**
 * Tradeable reward against locked buffer as one bar (chart-4 against chart-1)
 * with the same split written out, so the numbers never depend on color.
 */
export function CreditSplit({ reward, buffer, unit = "tCO₂e", className }: CreditSplitProps) {
  const rewardBps = shareBps(reward, reward + buffer)

  if (rewardBps === null) {
    return <p className={cn("text-xs text-muted-foreground", className)}>No credits issued yet.</p>
  }

  const bufferBps = 10_000 - rewardBps
  const summary = `${percent(rewardBps)} tradeable reward, ${percent(bufferBps)} locked buffer`

  return (
    <Meter value={rewardBps} max={10_000} format={() => summary} className={cn("flex w-full flex-col gap-3", className)}>
      <MeterLabel className="sr-only">Reward and buffer split</MeterLabel>
      <MeterTrack className="h-3 w-full overflow-hidden bg-chart-1">
        <MeterIndicator
          className={cn(
            "h-full bg-chart-4",
            rewardBps > 0 && rewardBps < 10_000 && "border-r-2 border-background"
          )}
        />
      </MeterTrack>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-medium tabular-nums">
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.75 w-3 bg-chart-4" />
          <dt>{percent(rewardBps)} reward</dt>
          <dd className="text-muted-foreground">
            {formatQuantity(reward)} {unit} tradeable
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.75 w-3 bg-chart-1" />
          <dt>{percent(bufferBps)} buffer</dt>
          <dd className="text-muted-foreground">
            {formatQuantity(buffer)} {unit} locked
          </dd>
        </div>
      </dl>
    </Meter>
  )
}
