"use client"

import { useEffect, useMemo, useRef, useSyncExternalStore, type MouseEvent } from "react"
import Link from "next/link"
import { ChevronLeftIcon, ChevronRightIcon, InboxIcon, SearchIcon, SearchXIcon } from "lucide-react"

import { APP_SCROLL_CONTAINER_ID } from "@/components/providers"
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
import { clearHash, hashTarget, rememberProjectRow, useHashTarget } from "@/lib/row-hash"
import { SORT_KEYS, useDashboardQuery, type SortKey } from "@/lib/url-state"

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
  "outline-none after:absolute after:inset-0 hover:underline focus-visible:after:ring-2 focus-visible:after:ring-foreground focus-visible:after:ring-inset"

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
                    if (next !== q) void setQuery({ q: next, from: null }, { history: "replace" })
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
                  void setQuery({ state: value === ALL_STATES ? null : value, from: null })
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
                  if (value !== null) void setQuery({ sort: value, from: null })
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
            <Button variant="outline" onClick={() => void setQuery({ q: null, state: null, from: null })}>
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
  const [{ from }, setQuery] = useDashboardQuery()
  // A project returned to by "Back to registry" or browser Back. Its row in the URL was right when it
  // was opened, but a poll since can move it, so place the page by the project itself.
  const returnTo = useHashTarget("project")
  const returnRow = returnTo === null ? -1 : rows.findIndex((project) => project.id.toString() === returnTo)
  // React can mount with the server snapshot during a client navigation. The rows only render in the
  // browser, after the snapshot loads, so both snapshots read the real width.
  const pageSize = useSyncExternalStore(subscribeToWidth, currentPageSize, currentPageSize)
  const pageCount = Math.ceil(rows.length / pageSize)
  // The page that holds the row in the URL, at this width. A row past the end, from an old link or a
  // shorter list, shows the last page.
  const anchor = returnRow >= 0 ? returnRow : Math.min(from, rows.length) - 1
  const current = Math.floor(anchor / pageSize) + 1
  const first = (current - 1) * pageSize
  const visible = rows.slice(first, first + pageSize)
  const goTo = (page: number) => void setQuery({ from: page === 1 ? null : (page - 1) * pageSize + 1 })

  useKeepRowOnScreen(rows[anchor]?.id)
  useScrollToReturnedRow(returnTo, returnRow)

  return (
    <>
      <ProjectTable rows={visible} first={first} />
      <ProjectCards rows={visible} first={first} />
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

/** The copy of a project's row on screen: the table and the cards both render every visible row. */
function shownRow(id: bigint | string) {
  return Array.from(document.querySelectorAll<HTMLElement>(`[data-project-row="${id.toString()}"]`)).find(
    (element) => element.getClientRects().length > 0,
  )
}

/**
 * Resizing keeps the row in the URL on the page, since the page is worked out from it, but the layout
 * still reflows: cards replace table rows below the breakpoint, and narrower cards grow taller. A row
 * the reader could see can then move below the fold, so after each change of width bring it back. A row the
 * reader had scrolled away from is left alone.
 */
function useKeepRowOnScreen(anchorId: bigint | undefined) {
  const anchor = useRef(anchorId)
  const wasOnScreen = useRef(false)
  useEffect(() => {
    anchor.current = anchorId
    wasOnScreen.current = rowOnScreen(anchorId)
  }, [anchorId])
  useEffect(() => {
    let resizing = false
    let frame = 0
    let width = window.innerWidth
    // A resize reflows the page, and the scroll position the browser adjusts for it is not the reader's.
    const onScroll = () => {
      if (!resizing) wasOnScreen.current = rowOnScreen(anchor.current)
    }
    const onResize = () => {
      // Only a new width reflows the rows. Height-only resizes come from mobile browser bars and
      // on-screen keyboards, often while the reader scrolls or types; leave those alone.
      if (window.innerWidth === width) return
      width = window.innerWidth
      resizing = true
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        resizing = false
        const id = anchor.current
        if (id !== undefined && wasOnScreen.current && !rowOnScreen(id)) {
          shownRow(id)?.scrollIntoView({ block: "nearest" })
        }
        wasOnScreen.current = rowOnScreen(id)
      })
    }
    const scrollContainer = document.getElementById(APP_SCROLL_CONTAINER_ID)
    scrollContainer?.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onResize)
    return () => {
      cancelAnimationFrame(frame)
      scrollContainer?.removeEventListener("scroll", onScroll)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onResize)
    }
  }, [])
}

// Boxes land on fractional pixels at display scales such as 125%, so a row scrolled flush with an
// edge can measure a fraction of a pixel past it.
const EDGE_TOLERANCE = 1

function rowOnScreen(id: bigint | undefined) {
  const box = id === undefined ? undefined : shownRow(id)?.getBoundingClientRect()
  if (box === undefined) return false
  const containerBox = document.getElementById(APP_SCROLL_CONTAINER_ID)?.getBoundingClientRect()
  const hasViewport = containerBox !== undefined && containerBox.height > 0
  const top = hasViewport ? containerBox.top : 0
  const bottom = hasViewport ? containerBox.bottom : window.innerHeight
  return box.top >= top - EDGE_TOLERANCE && box.bottom <= bottom + EDGE_TOLERANCE
}

/**
 * Once the returned project's page is laid out, scroll to its row. Then drop the hash, so paging on
 * or switching tabs does not jump back to it, and save the project's current row in the same write.
 * A project no longer in the list keeps the row in the URL.
 */
function useScrollToReturnedRow(id: string | null, row: number) {
  useEffect(() => {
    if (id === null) return
    const frame = requestAnimationFrame(() => {
      // Back may have brought another entry, whose hash is its own to handle.
      if (hashTarget("project") !== id) return
      if (row === -1) {
        clearHash()
        return
      }
      shownRow(id)?.scrollIntoView({ block: "center" })
      clearHash(row + 1)
    })
    return () => cancelAnimationFrame(frame)
  }, [id, row])
}

function ProjectTable({ rows, first }: { rows: ProjectRecord[]; first: number }) {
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
          {rows.map((project, index) => (
            <TableRow
              key={project.id.toString()}
              data-project-row={project.id.toString()}
              className="cursor-pointer"
              onClick={openRowLink}
            >
              <TableCell className="pl-0 font-medium tabular-nums">
                <Link
                  href={projectHref(project.id, first + index + 1)}
                  className="hover:underline"
                  onNavigate={() => rememberProjectRow(project.id, first + index + 1)}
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

function ProjectCards({ rows, first }: { rows: ProjectRecord[]; first: number }) {
  const projectHref = useProjectHref()
  return (
    <ul aria-label="Projects" className="flex flex-col md:hidden">
      {rows.map((project, index) => (
        <li
          key={project.id.toString()}
          data-project-row={project.id.toString()}
          className="relative flex min-w-0 flex-col gap-2.5 border-b py-4.5"
        >
          <div className="flex items-center justify-between gap-2">
            <Link
              href={projectHref(project.id, first + index + 1)}
              className={`${STRETCHED_LINK} text-base font-semibold tabular-nums`}
              onNavigate={() => rememberProjectRow(project.id, first + index + 1)}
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
  if (event.defaultPrevented || event.altKey) return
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
