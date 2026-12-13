"use client"

import { useEffect, useId, useRef, useState } from "react"
import { FileWarningIcon } from "lucide-react"

import { EmptyState } from "@/components/query-states"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { EmissionsChart, WIDE_MIN_WIDTH } from "@/features/nyc/emissions-chart"
import {
  formatMegatonnes,
  getScenario,
  SCENARIO_LABELS,
  type ScenarioSeries,
} from "@/lib/scenarios"
import { SCENARIOS, useDashboardQuery, type Scenario } from "@/lib/url-state"

const NUMERIC = "text-right tabular-nums"

function ScenarioToggle({
  value,
  onChange,
}: {
  value: Scenario
  onChange: (scenario: Scenario) => void
}) {
  return (
    <ToggleGroup
      aria-label="Scenario"
      variant="outline"
      spacing={0}
      value={[value]}
      onValueChange={(next) => {
        const scenario = SCENARIOS.find((candidate) => candidate === next[0])
        if (scenario) onChange(scenario)
      }}
    >
      {SCENARIOS.map((scenario) => (
        <ToggleGroupItem
          key={scenario}
          value={scenario}
          className="aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary aria-pressed:hover:text-primary-foreground"
        >
          {SCENARIO_LABELS[scenario]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function FinalYearNumbers({ series }: { series: ScenarioSeries }) {
  const { final } = series
  const items = [
    { label: "emissions", milliT: final.emissionsMilliT },
    { label: "goal", milliT: final.goalMilliT },
    { label: "gap", milliT: final.gapMilliT },
  ]
  return (
    <dl className="m-0 grid grid-cols-3 gap-2 py-6 sm:gap-3">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{`${final.year} ${item.label}`}</dt>
          <dd className="m-0 text-[17px] font-[550] tracking-tight tabular-nums sm:text-2xl">
            {formatMegatonnes(item.milliT)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Legend({ lastObservedYear }: { lastObservedYear: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:gap-x-[18px]">
      <span className="flex items-center gap-1.5">
        <i aria-hidden className="block h-[3px] w-3 bg-chart-3" />
        Emissions
      </span>
      <span className="flex items-center gap-1.5">
        <i aria-hidden className="block h-0 w-3 border-t-2 border-dashed border-chart-2" />
        Goal
      </span>
      <small className="text-muted-foreground">
        Shaded area · Projections after {lastObservedYear}
      </small>
    </div>
  )
}

function GapTable({ series }: { series: ScenarioSeries }) {
  const headingId = useId()
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="mb-3.5 min-w-0 text-lg font-semibold sm:text-xl">
          Annual gap
        </h2>
        <small className="text-xs text-muted-foreground">Every year · MtCO₂e</small>
      </div>
      <Table aria-labelledby={headingId}>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="pl-0">
              Year
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Source
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Emissions
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Goal
            </TableHead>
            <TableHead scope="col" className={`${NUMERIC} pr-0`}>
              Gap
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {series.years.map((row) => (
            <TableRow key={row.year}>
              <TableCell className="pl-0 tabular-nums">{row.year}</TableCell>
              <TableCell className={NUMERIC}>{row.observed ? "Observed" : "Projected"}</TableCell>
              <TableCell className={NUMERIC}>{formatMegatonnes(row.emissionsMilliT)}</TableCell>
              <TableCell className={NUMERIC}>{formatMegatonnes(row.goalMilliT)}</TableCell>
              <TableCell className={`${NUMERIC} pr-0 font-bold`}>
                {formatMegatonnes(row.gapMilliT)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <aside className="pt-4 text-[13px] text-muted-foreground">
        The gap is the amount above the annual goal, with a minimum of zero. Values are rounded
        independently.
      </aside>
    </>
  )
}

/**
 * Sizes the chart's viewBox to the figure width so axis text stays at 11px.
 * Before the first measurement (server render, no ResizeObserver) it falls
 * back to the two design sizes chosen by breakpoint.
 */
function ChartFigure({ series }: { series: ScenarioSeries }) {
  const ref = useRef<HTMLElement>(null)
  const [width, setWidth] = useState<number | null>(null)

  useEffect(() => {
    const figure = ref.current
    if (figure === null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      const measured = Math.round(entry.contentRect.width)
      if (measured > 0) setWidth(measured)
    })
    observer.observe(figure)
    return () => observer.disconnect()
  }, [])

  return (
    <figure ref={ref} className="mt-[22px] mb-7 w-full min-w-0">
      {width === null ? (
        <>
          <div className="hidden sm:block">
            <EmissionsChart series={series} width={1360} height={290} />
          </div>
          <div className="sm:hidden">
            <EmissionsChart series={series} width={358} height={236} />
          </div>
        </>
      ) : (
        <EmissionsChart
          series={series}
          width={width}
          height={width >= WIDE_MIN_WIDTH ? 290 : 236}
        />
      )}
    </figure>
  )
}

/** NYC emissions simulation from pinned scenario files. Never reads a chain or RPC. */
export function NycSimulation() {
  const [query, setQuery] = useDashboardQuery()
  const result = getScenario(query.scenario)

  return (
    <section className="px-page min-w-0 pt-5 pb-9 sm:pt-[26px]">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold sm:text-xl">New York City emissions</h2>
          <small className="block text-xs text-muted-foreground">
            Simulation · Million tonnes of CO₂e (MtCO₂e)
          </small>
        </div>
        <ScenarioToggle
          value={query.scenario}
          onChange={(scenario) => void setQuery({ scenario })}
        />
      </div>
      {result.ok ? (
        <>
          <FinalYearNumbers series={result.series} />
          <Legend lastObservedYear={result.series.lastObservedYear} />
          <ChartFigure series={result.series} />
          <GapTable series={result.series} />
        </>
      ) : (
        <EmptyState
          className="mt-6"
          icon={FileWarningIcon}
          title="Scenario data unavailable"
          description={`The pinned ${SCENARIO_LABELS[query.scenario]} scenario failed validation.`}
        />
      )}
    </section>
  )
}
