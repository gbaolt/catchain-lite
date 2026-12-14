"use client"

import { useLayoutEffect, useRef, useState } from "react"

import { formatQuantity } from "@/lib/format"

import { pluralize } from "./score-text"

export type ChartPoint = { id: bigint; bps: bigint }

const FALLBACK_WIDTH = 1360
const WIDE_MIN_WIDTH = 600
const PLOT_TOP = 20
const PLOT_RIGHT_INSET = 20
const PLOT_BOTTOM_INSET = 34
const LABEL_BASELINE_INSET = 12
const NARROW_LEFT = 36
const WIDE_LEFT = 48
const LABEL_MIN_GAP = 40
const MAX_BPS = 10_000
const TICKS = [0, 25, 50, 75, 100]

function round(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Indexes of the x labels to draw. The first and last always show; each label
 * in between must sit at least minGap from the previous one and from the last.
 */
export function labelIndices(xs: readonly number[], minGap = LABEL_MIN_GAP): number[] {
  if (xs.length === 0) return []
  const last = xs.length - 1
  const kept = [0]
  for (let i = 1; i < last; i += 1) {
    if (xs[i] - xs[kept[kept.length - 1]] >= minGap && xs[last] - xs[i] >= minGap) kept.push(i)
  }
  if (last > 0) kept.push(last)
  return kept
}

function CiChart({ points, width }: { points: readonly ChartPoint[]; width: number }) {
  const height = width >= WIDE_MIN_WIDTH ? 290 : 236
  const left = width >= WIDE_MIN_WIDTH ? WIDE_LEFT : NARROW_LEFT
  const right = width - PLOT_RIGHT_INSET
  const bottom = height - PLOT_BOTTOM_INSET
  const labelY = height - LABEL_BASELINE_INSET

  const xOf = (index: number) =>
    points.length === 1 ? (left + right) / 2 : left + (index / (points.length - 1)) * (right - left)
  const yOf = (bps: bigint) => {
    const clamped = Math.min(MAX_BPS, Math.max(0, Number(bps)))
    return bottom - (clamped / MAX_BPS) * (bottom - PLOT_TOP)
  }
  const xs = points.map((_, index) => xOf(index))

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Credibility index at issuance for ${pluralize(points.length, "project")}, 0 to 100 percent`}
      className="block h-auto w-full"
    >
      {TICKS.map((tick) => {
        const y = round(bottom - (tick / 100) * (bottom - PLOT_TOP))
        return (
          <g key={tick}>
            <line x1={left} y1={y} x2={right} y2={y} stroke="var(--border)" />
            <text x={left - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--muted-foreground)">
              {`${tick}%`}
            </text>
          </g>
        )
      })}
      <polyline
        points={points.map((point, i) => `${round(xs[i])},${round(yOf(point.bps))}`).join(" ")}
        fill="none"
        stroke="var(--chart-3)"
        strokeWidth={2.4}
        strokeLinejoin="round"
      />
      {points.map((point, i) => (
        <circle
          key={point.id.toString()}
          cx={round(xs[i])}
          cy={round(yOf(point.bps))}
          r={4.5}
          fill="var(--chart-3)"
          stroke="var(--background)"
          strokeWidth={2}
        >
          <title>{`#${point.id} · ${formatQuantity(point.bps)} bps`}</title>
        </circle>
      ))}
      {labelIndices(xs).map((i) => (
        <text
          key={points[i].id.toString()}
          x={round(xs[i])}
          y={labelY}
          textAnchor="middle"
          fontSize={11}
          fill="var(--muted-foreground)"
        >
          {`#${points[i].id}`}
        </text>
      ))}
    </svg>
  )
}

/**
 * Credibility index of each issuance, in issuance order. The viewBox follows
 * the measured figure width so axis text stays 11px; before the first
 * measurement (no ResizeObserver) it uses the desktop width.
 */
export function CiHistoryChart({ points }: { points: readonly ChartPoint[] }) {
  const ref = useRef<HTMLElement>(null)
  const [width, setWidth] = useState<number | null>(null)

  // Layout effect: the first paint already uses the real width, so a phone never shows the desktop viewBox.
  useLayoutEffect(() => {
    const figure = ref.current
    if (figure === null) return
    if (figure.clientWidth > 0) setWidth(figure.clientWidth)
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      const measured = Math.round(entry.contentRect.width)
      if (measured > 0) setWidth(measured)
    })
    observer.observe(figure)
    return () => observer.disconnect()
  }, [])

  return (
    <figure ref={ref} className="mt-5 mb-7 w-full min-w-0">
      <CiChart points={points} width={width ?? FALLBACK_WIDTH} />
      <figcaption className="mt-2 text-xs text-muted-foreground">
        Projects in issuance order. Revocation preserves the original score.
      </figcaption>
    </figure>
  )
}
