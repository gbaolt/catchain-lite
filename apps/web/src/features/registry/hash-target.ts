import { useSyncExternalStore, type MouseEvent } from "react"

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
 * A null state is what the App Router's history integration expects: it then updates its own URL
 * too, instead of writing the old one, hash included, back on its next commit.
 */
export function clearHash() {
  window.history.replaceState(null, "", window.location.pathname + window.location.search)
}

/**
 * Tags the registry's history entry with the project row being opened, so browser Back comes back
 * to that row at the reader's width then, as "Back to registry" does: a page counted at another width
 * would show other rows. Next's own history state is kept, so the App Router leaves its URL alone and
 * the navigation that follows pushes the project after this entry. Modified clicks open a new tab
 * and leave the entry alone.
 */
export function rememberProjectRow(event: MouseEvent<HTMLAnchorElement>, id: bigint) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const { pathname, search } = window.location
  window.history.replaceState(window.history.state, "", `${pathname}${search}#project-${id.toString()}`)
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
