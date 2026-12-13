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
}

function percent(bps: number) {
  return `${(bps / 100).toFixed(2)}%`
}

/**
 * Tradeable reward against locked buffer as one bar (chart-4 against chart-1)
 * with the same split written out, so the numbers never depend on color.
 */
export function CreditSplit({ reward, buffer, unit = "tCO₂e" }: CreditSplitProps) {
  const rewardBps = shareBps(reward, reward + buffer)

  if (rewardBps === null) {
    return <p className="text-xs text-muted-foreground">No credits issued yet.</p>
  }

  const reward100 = Number(rewardBps)
  const buffer100 = 10_000 - reward100
  const summary = `${percent(reward100)} tradeable reward, ${percent(buffer100)} locked buffer`

  return (
    <Meter value={reward100} max={10_000} format={() => summary} className="flex w-full flex-col gap-3">
      <MeterLabel className="sr-only">Reward and buffer split</MeterLabel>
      <MeterTrack className="h-3 w-full overflow-hidden bg-chart-1">
        <MeterIndicator
          className={cn(
            "h-full bg-chart-4",
            reward100 > 0 && reward100 < 10_000 && "border-r-2 border-background"
          )}
        />
      </MeterTrack>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-medium tabular-nums">
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.75 w-3 bg-chart-4" />
          <dt>{percent(reward100)} reward</dt>
          <dd className="text-muted-foreground">
            {formatQuantity(reward)} {unit} tradeable
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.75 w-3 bg-chart-1" />
          <dt>{percent(buffer100)} buffer</dt>
          <dd className="text-muted-foreground">
            {formatQuantity(buffer)} {unit} locked
          </dd>
        </div>
      </dl>
    </Meter>
  )
}
