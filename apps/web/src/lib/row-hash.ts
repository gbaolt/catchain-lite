import { useSyncExternalStore } from "react"

/** The dashboard rows a hash can name: a registry project row, or a CI history issuance row. */
export type RowPrefix = "project" | "issuance"

/**
 * The project id in a "#<prefix>-<id>" hash, which "Back to registry" and project links add to point
 * at the row the reader left from, or null.
 */
export function hashTarget(prefix: RowPrefix): string | null {
  return parseHash(window.location.hash, prefix)
}

/** Whether the hash names any dashboard row. */
export function hasRowHash() {
  return hashTarget("project") !== null || hashTarget("issuance") !== null
}

function parseHash(hash: string, prefix: RowPrefix) {
  return new RegExp(`^#${prefix}-(\\d{1,78})$`).exec(hash)?.[1] ?? null
}

/**
 * Drops a handled hash, so paging on and returning to the tab does not jump to that row again.
 * Given a registry row (counted from 1), it also becomes the row the shown page holds, in the same
 * write.
 * A null state is what the App Router's history integration expects: it then takes this URL as its
 * own, and nuqs follows it, instead of writing the old one, hash included, back on its next commit.
 */
export function clearHash(from?: number) {
  const params = new URLSearchParams(window.location.search)
  if (from === 1) params.delete("from")
  else if (from !== undefined) params.set("from", from.toString())
  const search = params.size > 0 ? `?${params.toString()}` : ""
  window.history.replaceState(null, "", `${window.location.pathname}${search}`)
}

/**
 * Drops a row hash just before a nuqs URL update, which then carries the URL without it to the App
 * Router. Next's own history state is kept, so the router does not take this interim URL and resync
 * nuqs, which would discard the queued update.
 */
export function dropRowHashBeforeUpdate() {
  if (!hasRowHash()) return
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`)
}

/**
 * Called as a project link navigates: points the registry's history entry at the project's row
 * (counted from 1) and names the project in the hash, so browser Back opens the page that holds it at
 * the reader's width then and scrolls to it, as "Back to registry" does. Next's own history state is
 * kept, so the App Router leaves its URL alone and pushes the project after this entry.
 */
export function rememberProjectRow(id: bigint, row: number) {
  const params = new URLSearchParams(window.location.search)
  if (row === 1) params.delete("from")
  else params.set("from", row.toString())
  const search = params.size > 0 ? `?${params.toString()}` : ""
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}#project-${id.toString()}`)
}

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange)
  window.addEventListener("popstate", onChange)
  return () => {
    window.removeEventListener("hashchange", onChange)
    window.removeEventListener("popstate", onChange)
  }
}

const currentHash = () => window.location.hash
const noHash = () => ""

/**
 * hashTarget as state, so a hash that changes on its own (Back between entries of the same page, an
 * edited hash) re-renders the reader. The writes here fire no event on purpose: clearHash hands its
 * URL to the App Router, whose re-render reads the new hash together with the row nuqs then reports.
 * Re-rendering earlier would show the old row's page for a frame.
 */
export function useHashTarget(prefix: RowPrefix): string | null {
  return parseHash(useSyncExternalStore(subscribeToHash, currentHash, noHash), prefix)
}
