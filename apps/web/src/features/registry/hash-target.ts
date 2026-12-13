import { useSyncExternalStore } from "react"

/**
 * The project id in a "#<prefix>-<id>" hash, which "Back to registry" adds to point at the row
 * the reader left from, or null.
 */
export function hashTarget(prefix: RowPrefix): string | null {
  return parseHash(window.location.hash, prefix)
}

type RowPrefix = "project" | "issuance"

function parseHash(hash: string, prefix: RowPrefix) {
  return new RegExp(`^#${prefix}-(\\d{1,78})$`).exec(hash)?.[1] ?? null
}

/**
 * Drops a handled hash, so paging on and returning to the tab does not jump to that row again.
 * Given a row (counted from 1), the entry also starts the registry from it, in the same write.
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
 * Called as a project link navigates: starts the registry's history entry from the project's row
 * (counted from 1) and names the row in the hash, so browser Back opens the page that holds it at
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
 * hashTarget as state, so a hash that changes on its own (Back between entries of the same page,
 * an edited hash) re-renders the reader. Navigations and history writes re-render it anyway.
 */
export function useHashTarget(prefix: RowPrefix): string | null {
  return parseHash(useSyncExternalStore(subscribeToHash, currentHash, noHash), prefix)
}
