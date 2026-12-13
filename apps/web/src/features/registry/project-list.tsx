"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type MouseEvent } from "react"
import Link from "next/link"
import { ChevronLeftIcon, ChevronRightIcon, InboxIcon, SearchIcon, SearchXIcon } from "lucide-react"

import { EmptyState } from "@/components/query-states"
import { HexValue } from "@/components/hex-value"
import { StateBadge } from "@/components/state-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PROJECT_STATES, type ProjectRecord, type ProjectState, type Snapshot } from "@/lib/chain"
import { formatQuantity } from "@/lib/format"
import { SORT_KEYS, useDashboardQuery, type SortKey } from "@/lib/url-state"

import { clearHash, hashTarget, rememberProjectRow, useHashTarget } from "./hash-target"
import { useProjectHref } from "./project-href"
import { filterProjects } from "./registry-rows"
import { formatPercent, formatScore, pluralize } from "./score-text"

// Rows per page, as in the Doop registry frames. The desktop query is Tailwind's md breakpoint,
// the same one that swaps the stacked cards for the table.
const DESKTOP_PAGE_SIZE = 5
const MOBILE_PAGE_SIZE = 3
const DESKTOP_QUERY = "(min-width: 48rem)"
const ALL_STATES = "all"

const STATE_ITEMS: { value: ProjectState | typeof ALL_STATES; label: string }[] = [
  { value: ALL_STATES, label: "All states" },
  ...PROJECT_STATES.map((state) => ({ value: state, label: state })),
]

const SORT_LABELS: Record<SortKey, string> = {
  "id-asc": "ID ascending",
  "id-desc": "ID descending",
  "score-desc": "Score high to low",
  "score-asc": "Score low to high",
  "issued-desc": "Most issued",
}
const SORT_ITEMS = SORT_KEYS.map((key) => ({ value: key, label: SORT_LABELS[key] }))

const NUMERIC = "text-right tabular-nums"
const STRETCHED_LINK =
  "outline-none after:absolute after:inset-0 hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"

/** Projects of one snapshot: filters and page in the URL, five rows per page on desktop and three on mobile. */
export function ProjectsSection({ snapshot }: { snapshot: Snapshot }) {
  const [{ q, state, sort }, setQuery] = useDashboardQuery()
  const rows = useMemo(() => filterProjects(snapshot, { q, state, sort }), [snapshot, q, state, sort])
  const hasProjects = snapshot.projects.size > 0

  // With no rows to return to, drop the hash now, so clearing the filters later does not jump to it.
  const returnTo = useHashTarget("project")
  useEffect(() => {
    if (rows.length === 0 && returnTo !== null) clearHash()
  }, [rows.length, returnTo])

  return (
    <section aria-labelledby="projects-heading" className="px-page min-w-0 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
        <div className="flex items-center gap-2.5">
          <h2 id="projects-heading" className="text-lg font-semibold">
            Projects
          </h2>
          <Badge variant="secondary">{rows.length.toLocaleString("en-US")}</Badge>
        </div>
        {hasProjects ? (
          // Inline-size containment would collapse the auto-width group to zero.
          <FieldGroup className="w-full flex-row flex-wrap items-center gap-2 sm:w-auto sm:[container-type:normal]">
            <Field className="w-full sm:w-57">
              <InputGroup>
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
                <InputGroupInput
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={78}
                  placeholder="Find project ID"
                  aria-label="Find project ID"
                  value={q ?? ""}
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, "")
                    const next = digits === "" ? null : digits
                    // A stripped letter leaves the search as it was; keep the page too.
                    if (next !== q) void setQuery({ q: next, page: null }, { history: "replace" })
                  }}
                />
              </InputGroup>
            </Field>
            <Field className="w-auto">
              <Select<ProjectState | typeof ALL_STATES>
                value={state ?? ALL_STATES}
                items={STATE_ITEMS}
                onValueChange={(value) => {
                  if (value === null) return
                  void setQuery({ state: value === ALL_STATES ? null : value, page: null })
                }}
              >
                <SelectTrigger aria-label="Filter by state" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATE_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field className="w-auto">
              <Select<SortKey>
                value={sort}
                items={SORT_ITEMS}
                onValueChange={(value) => {
                  if (value !== null) void setQuery({ sort: value, page: null })
                }}
              >
                <SelectTrigger aria-label="Sort projects" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
        ) : null}
      </div>
      {!hasProjects ? (
        <EmptyState
          icon={InboxIcon}
          title="No projects yet"
          description="This registry has no registered projects."
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={SearchXIcon}
          title="No matching projects"
          description="Try another project ID or state."
          action={
            <Button variant="outline" onClick={() => void setQuery({ q: null, state: null, page: null })}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <ProjectPages rows={rows} />
      )}
    </section>
  )
}

function subscribeToWidth(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {}
  const media = window.matchMedia(DESKTOP_QUERY)
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}

function currentPageSize() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return DESKTOP_PAGE_SIZE
  return window.matchMedia(DESKTOP_QUERY).matches ? DESKTOP_PAGE_SIZE : MOBILE_PAGE_SIZE
}


function ProjectPages({ rows }: { rows: ProjectRecord[] }) {
  const [{ page }, setQuery] = useDashboardQuery()
  // React can mount with the server snapshot during a client navigation, which would count the page
  // in desktop rows for one render and misread it as a resize. The rows only render in the browser,
  // after the snapshot loads, so both snapshots read the real width.
  const pageSize = useSyncExternalStore(subscribeToWidth, currentPageSize, currentPageSize)
  const pageCount = Math.ceil(rows.length / pageSize)
  // A page past the end, from an old link or a shorter list, shows the last page.
  const current = Math.min(page, pageCount)
  const first = (current - 1) * pageSize
  const visible = rows.slice(first, first + pageSize)
  const goTo = (next: number) => void setQuery({ page: next === 1 ? null : next })

  // Crossing the breakpoint changes the page size. Keep the first row the reader saw on the page,
  // and on screen: the stacked cards are taller than table rows, so it can move below the fold.
  const shown = useRef({ pageSize, first })
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = { pageSize, first }
    if (before.pageSize === pageSize) return
    const next = Math.floor(before.first / pageSize) + 1
    shown.current = { pageSize, first: (next - 1) * pageSize }
    if (next !== page) void setQuery({ page: next === 1 ? null : next }, { history: "replace" })
    const kept = rows[before.first]
    if (kept === undefined) return
    const frame = requestAnimationFrame(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-project-row="${kept.id}"]`)).find(
        (element) => element.getClientRects().length > 0,
      )
      const box = row?.getBoundingClientRect()
      if (box !== undefined && (box.top < 0 || box.bottom > window.innerHeight)) {
        row?.scrollIntoView({ block: "nearest" })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [pageSize, first, page, setQuery, rows])

  useScrollToProjectHash(rows, pageSize, page, setQuery)

  return (
    <>
      <ProjectTable rows={visible} />
      <ProjectCards rows={visible} />
      <div className="flex items-center justify-between gap-3 py-5">
        <small className="text-xs text-muted-foreground tabular-nums">
          {`${first + 1} to ${first + visible.length} of ${pluralize(rows.length, "project")}`}
        </small>
        <div className="flex items-center gap-2">
          <Button variant="outline" disabled={current <= 1} onClick={() => goTo(current - 1)}>
            <ChevronLeftIcon data-icon="inline-start" />
            Previous
          </Button>
          <Button variant="outline" disabled={current >= pageCount} onClick={() => goTo(current + 1)}>
            Next
            <ChevronRightIcon data-icon="inline-end" />
          </Button>
        </div>
      </div>
    </>
  )
}

/**
 * "Back to registry" links to #project-<id>. The page in its URL was counted at the width the project
 * was opened at, and fresh data can move rows, so find the project in the full list, open its page,
 * then scroll to it. The table and the cards both render every visible row, so neither can own that
 * id: scroll to whichever copy of the row is on screen.
 */
function useScrollToProjectHash(
  rows: ProjectRecord[],
  pageSize: number,
  urlPage: number,
  setQuery: ReturnType<typeof useDashboardQuery>[1],
) {
  // The page write in flight. nuqs writes the URL after a short throttle; dropping the hash before
  // then would replace the URL with the old page, and nuqs would sync back to it.
  const pageWrite = useRef<Promise<unknown>>(Promise.resolve())
  // The hash as it is now: Back or a new link can replace it while work is pending, and only the
  // project it names now may move the page or be scrolled to.
  const id = useHashTarget("project")
  useEffect(() => {
    if (id === null) return
    const index = rows.findIndex((project) => project.id.toString() === id)
    if (index === -1) {
      clearHash()
      return
    }
    const page = Math.floor(index / pageSize) + 1
    // Compare with the page in the URL, not the clamped one shown, so a stale page past the end
    // cannot come back into range when the list grows.
    if (page !== urlPage) {
      // Write in the next frame: on a client navigation this effect runs in the commit that brings the
      // new URL, before nuqs syncs to it, and that sync would discard a write made now.
      const frame = requestAnimationFrame(() => {
        if (hashTarget("project") !== id) return
        pageWrite.current = setQuery({ page: page === 1 ? null : page }, { history: "replace" })
      })
      return () => cancelAnimationFrame(frame)
    }
    // Once the page is in the URL and the rows around it are laid out, scroll and drop the hash.
    // A refetch, resize or Back in between reruns this effect, which cancels this continuation and
    // works from the new state.
    let cancelled = false
    let frame = 0
    void pageWrite.current.then(() => {
      if (cancelled) return
      frame = requestAnimationFrame(() => {
        // The reader may have left for another entry whose hash is not ours to drop.
        if (hashTarget("project") !== id) return
        Array.from(document.querySelectorAll<HTMLElement>(`[data-project-row="${id}"]`))
          .find((element) => element.getClientRects().length > 0)
          ?.scrollIntoView({ block: "center" })
        clearHash()
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [id, rows, pageSize, urlPage, setQuery])
}

function ProjectTable({ rows }: { rows: ProjectRecord[] }) {
  const projectHref = useProjectHref()
  return (
    <div className="hidden md:block">
      <Table aria-label="Projects">
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="pl-0">
              Project
            </TableHead>
            <TableHead scope="col">Entity</TableHead>
            <TableHead scope="col">Year</TableHead>
            <TableHead scope="col">State</TableHead>
            <TableHead scope="col">Credibility index</TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Reward (tCO₂e)
            </TableHead>
            <TableHead scope="col" className={NUMERIC}>
              Buffer (locked, tCO₂e)
            </TableHead>
            <TableHead scope="col" className="w-8 pr-0">
              <span className="sr-only">Open project</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((project) => (
            <TableRow
              key={project.id.toString()}
              data-project-row={project.id.toString()}
              className="cursor-pointer"
              onClick={openRowLink}
            >
              <TableCell className="pl-0 font-medium tabular-nums">
                <Link
                  href={projectHref(project.id)}
                  className="hover:underline"
                  onClick={(event) => rememberProjectRow(event, project.id)}
                >
                  #{project.id.toString()}
                </Link>
              </TableCell>
              <TableCell className="max-w-48">
                <HexValue value={project.entity} label="entity address" />
              </TableCell>
              <TableCell className="tabular-nums">{project.year.toString()}</TableCell>
              <TableCell>
                <StateBadge state={project.state} />
              </TableCell>
              <TableCell>
                <Score project={project} />
              </TableCell>
              <TableCell className={NUMERIC}>
                <Credits value={project.issuance?.reward ?? null} />
              </TableCell>
              <TableCell className={NUMERIC}>
                <Credits value={project.issuance?.buffer ?? null} />
              </TableCell>
              <TableCell className="pr-0">
                <ChevronRightIcon aria-hidden className="ml-auto size-4 text-muted-foreground" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function ProjectCards({ rows }: { rows: ProjectRecord[] }) {
  const projectHref = useProjectHref()
  return (
    <ul aria-label="Projects" className="flex flex-col md:hidden">
      {rows.map((project) => (
        <li
          key={project.id.toString()}
          data-project-row={project.id.toString()}
          className="relative flex min-w-0 flex-col gap-2.5 border-b py-4.5"
        >
          <div className="flex items-center justify-between gap-2">
            <Link
              href={projectHref(project.id)}
              className={`${STRETCHED_LINK} text-base font-semibold tabular-nums`}
              onClick={(event) => rememberProjectRow(event, project.id)}
            >
              Project #{project.id.toString()}
            </Link>
            <StateBadge state={project.state} />
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <HexValue value={project.entity} label="entity address" className="relative z-10" />
            <small className="text-xs text-muted-foreground tabular-nums">{project.year.toString()}</small>
          </div>
          <div className="flex items-center justify-between gap-3 text-xs">
            <small className="text-xs text-muted-foreground">Credibility index</small>
            <Score project={project} />
          </div>
          <div className="flex gap-8">
            <div className="flex flex-col">
              <small className="text-xs text-muted-foreground">Reward</small>
              <b className="font-semibold tabular-nums">
                <Credits value={project.issuance?.reward ?? null} unit />
              </b>
            </div>
            <div className="flex flex-col">
              <small className="text-xs text-muted-foreground">Buffer (locked)</small>
              <b className="font-semibold tabular-nums">
                <Credits value={project.issuance?.buffer ?? null} unit />
              </b>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * A click anywhere on a table row opens its project through the row's own link.
 * Safari does not position a stretched link against a <tr>, so the table cannot use one.
 * Clicks on controls inside the row and text selections are left alone.
 */
function openRowLink(event: MouseEvent<HTMLTableRowElement>) {
  if (!(event.target instanceof Element) || event.target.closest("a, button") !== null) return
  if ((window.getSelection()?.toString() ?? "") !== "") return
  const link = event.currentTarget.querySelector("a")
  if (link === null) return
  // A modified click opens the project in a new tab, as it would on the link itself.
  if (event.metaKey || event.ctrlKey || event.shiftKey) window.open(link.href, "_blank", "noopener")
  else link.click()
}

/** The issued score, or why there is none. A score of 0 is a score. */
function Score({ project }: { project: ProjectRecord }) {
  const { issuance, state } = project
  if (issuance === null) {
    return (
      <span className="text-muted-foreground">{state === "VERIFIED" ? "Awaiting issuance" : "Not issued"}</span>
    )
  }
  return (
    <span className="tabular-nums">
      {formatScore(issuance.ciBps)} <span className="ml-1.5 text-muted-foreground">{formatPercent(issuance.ciBps)}</span>
    </span>
  )
}

/** Issued credits, or a dash for a project that has none. Zero stays "0". */
function Credits({ value, unit = false }: { value: bigint | null; unit?: boolean }) {
  if (value === null) {
    return (
      <>
        <span aria-hidden>–</span>
        <span className="sr-only">not issued</span>
      </>
    )
  }
  return unit ? `${formatQuantity(value)} tCO₂e` : formatQuantity(value)
}
