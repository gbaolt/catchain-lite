import { formatMegatonnes, SCENARIO_LABELS, type ScenarioSeries } from "@/lib/scenarios"

const LABEL_MIN_GAP_YEARS = 7
const Y_STEP_MILLI_T = 2_000_000_000
const Y_INTERVALS = 4
const PLOT_TOP = 20
const PLOT_RIGHT_INSET = 20
const PLOT_BOTTOM_INSET = 34
const LABEL_BASELINE_INSET = 12
const NARROW_LEFT = 36
const WIDE_LEFT = 48
export const WIDE_MIN_WIDTH = 600

/**
 * X-axis years: the first, last observed and last years always show. Multiples
 * of 5 are added in ascending order while at least 7 years from every label
 * already accepted.
 */
export function chartYearLabels(
  firstYear: number,
  lastObservedYear: number,
  lastYear: number,
): number[] {
  const accepted = [...new Set([firstYear, lastObservedYear, lastYear])]
  for (let year = Math.ceil(firstYear / 5) * 5; year <= lastYear; year += 5) {
    if (accepted.every((label) => Math.abs(label - year) >= LABEL_MIN_GAP_YEARS)) {
      accepted.push(year)
    }
  }
  return accepted.sort((a, b) => a - b)
}

/** The series maximum rounded up to the next multiple of 2 Mt, at least 2 Mt. */
export function yAxisMaxMilliT(maxMilliT: number): number {
  return Math.max(1, Math.ceil(maxMilliT / Y_STEP_MILLI_T)) * Y_STEP_MILLI_T
}

function tickLabel(milliT: number): string {
  return formatMegatonnes(milliT).replace(/\.?0+$/, "")
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

type EmissionsChartProps = {
  series: ScenarioSeries
  width: number
  height: number
}

/** Emissions and goal lines over a shaded projection region. */
export function EmissionsChart({ series, width, height }: EmissionsChartProps) {
  const { years, lastObservedYear } = series
  const firstYear = years[0].year
  const lastYear = years[years.length - 1].year
  const left = width >= WIDE_MIN_WIDTH ? WIDE_LEFT : NARROW_LEFT
  const right = width - PLOT_RIGHT_INSET
  const top = PLOT_TOP
  const bottom = height - PLOT_BOTTOM_INSET
  const labelY = height - LABEL_BASELINE_INSET

  const maxMilliT = Math.max(...years.map((row) => Math.max(row.emissionsMilliT, row.goalMilliT)))
  const yMax = yAxisMaxMilliT(maxMilliT)
  const span = Math.max(1, lastYear - firstYear)
  const xOf = (year: number) => left + ((year - firstYear) / span) * (right - left)
  const yOf = (milliT: number) => bottom - (milliT / yMax) * (bottom - top)
  const points = (pick: (row: (typeof years)[number]) => number) =>
    years.map((row) => `${round(xOf(row.year))},${round(yOf(pick(row)))}`).join(" ")

  const ticks = Array.from({ length: Y_INTERVALS + 1 }, (_, i) => (yMax / Y_INTERVALS) * i)
  const observedX = xOf(lastObservedYear)

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`New York City emissions and goal in millions of tonnes, ${SCENARIO_LABELS[series.scenario]}, ${firstYear}–${lastYear}`}
      className="block h-auto w-full"
    >
      <rect
        x={round(observedX)}
        y={top}
        width={round(right - observedX)}
        height={bottom - top}
        // Half strength in dark keeps the chart-3 line at 3:1 or more over the shade.
        className="fill-muted dark:fill-muted/50"
      />
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={left}
            y1={round(yOf(tick))}
            x2={right}
            y2={round(yOf(tick))}
            stroke="var(--border)"
          />
          <text
            x={left - 8}
            y={round(yOf(tick)) + 4}
            textAnchor="end"
            fontSize={11}
            fill="var(--muted-foreground)"
          >
            {tickLabel(tick)}
          </text>
        </g>
      ))}
      <line
        x1={round(observedX)}
        y1={top}
        x2={round(observedX)}
        y2={bottom}
        stroke="var(--muted-foreground)"
        strokeDasharray="3 4"
      />
      <polyline
        points={points((row) => row.goalMilliT)}
        fill="none"
        stroke="var(--chart-2)"
        strokeWidth={2.4}
        strokeLinejoin="round"
        strokeDasharray="6 5"
      />
      <polyline
        points={points((row) => row.emissionsMilliT)}
        fill="none"
        stroke="var(--chart-3)"
        strokeWidth={2.4}
        strokeLinejoin="round"
      />
      {chartYearLabels(firstYear, lastObservedYear, lastYear).map((year) => (
        <text
          key={year}
          x={round(xOf(year))}
          y={labelY}
          textAnchor="middle"
          fontSize={11}
          fill="var(--muted-foreground)"
        >
          {year}
        </text>
      ))}
    </svg>
  )
}
