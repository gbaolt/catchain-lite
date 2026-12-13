"use client"

import { useMemo, useState, type MouseEvent } from "react"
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

import { useProjectHref } from "./project-href"
import { filterProjects } from "./registry-rows"
import { formatPercent, formatScore, pluralize } from "./score-text"

const PAGE_SIZE = 10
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

/** Projects of one snapshot: filters in the URL, ten rows per page. */
export function ProjectsSection({ snapshot, networkSlug }: { snapshot: Snapshot; networkSlug: string }) {
  const [{ q, state, sort }, setQuery] = useDashboardQuery()
  const rows = useMemo(() => filterProjects(snapshot, { q, state, sort }), [snapshot, q, state, sort])
  const hasProjects = snapshot.projects.size > 0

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
                    void setQuery({ q: digits === "" ? null : digits })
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
                  void setQuery({ state: value === ALL_STATES ? null : value })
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
                  if (value !== null) void setQuery({ sort: value })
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
            <Button variant="outline" onClick={() => void setQuery({ q: null, state: null })}>
              Clear filters
            </Button>
          }
        />
      ) : (
        // Keyed on every input that reorders or narrows the rows, so each starts on page 1.
        <ProjectPages key={`${networkSlug}|${q ?? ""}|${state ?? ""}|${sort}`} rows={rows} />
      )}
    </section>
  )
}

function ProjectPages({ rows }: { rows: ProjectRecord[] }) {
  const [page, setPage] = useState(1)
  const pageCount = Math.ceil(rows.length / PAGE_SIZE)
  const current = Math.min(page, pageCount)
  const first = (current - 1) * PAGE_SIZE
  const visible = rows.slice(first, first + PAGE_SIZE)

  return (
    <>
      <ProjectTable rows={visible} />
      <ProjectCards rows={visible} />
      <div className="flex items-center justify-between gap-3 py-5">
        <small className="text-xs text-muted-foreground tabular-nums">
          {`${first + 1} to ${first + visible.length} of ${pluralize(rows.length, "project")}`}
        </small>
        <div className="flex items-center gap-2">
          <Button variant="outline" disabled={current <= 1} onClick={() => setPage(current - 1)}>
            <ChevronLeftIcon data-icon="inline-start" />
            Previous
          </Button>
          <Button variant="outline" disabled={current >= pageCount} onClick={() => setPage(current + 1)}>
            Next
            <ChevronRightIcon data-icon="inline-end" />
          </Button>
        </div>
      </div>
    </>
  )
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
            <TableRow key={project.id.toString()} className="cursor-pointer" onClick={openRowLink}>
              <TableCell className="pl-0 font-medium tabular-nums">
                <Link href={projectHref(project.id)} className="hover:underline">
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
        <li key={project.id.toString()} className="relative flex min-w-0 flex-col gap-2.5 border-b py-4.5">
          <div className="flex items-center justify-between gap-2">
            <Link href={projectHref(project.id)} className={`${STRETCHED_LINK} text-base font-semibold tabular-nums`}>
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
  const target = event.target as HTMLElement
  if (target.closest("a, button") !== null) return
  if ((window.getSelection()?.toString() ?? "") !== "") return
  event.currentTarget.querySelector("a")?.click()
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
