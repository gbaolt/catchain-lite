/**
 * The project id in a "#<prefix>-<id>" hash, which "Back to registry" adds to point at the row
 * the reader left from, or null.
 */
export function hashTarget(prefix: "project" | "issuance"): string | null {
  return new RegExp(`^#${prefix}-(\\d{1,78})$`).exec(window.location.hash)?.[1] ?? null
}

/** Drops a handled hash, so paging on and returning to the tab does not jump to that row again. */
export function clearHash() {
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
}
