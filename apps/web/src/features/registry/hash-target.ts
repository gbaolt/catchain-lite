/**
 * The project id in a "#<prefix>-<id>" hash, which "Back to registry" adds to point at the row
 * the reader left from, or null.
 */
export function hashTarget(prefix: "project" | "issuance"): string | null {
  return new RegExp(`^#${prefix}-(\\d{1,78})$`).exec(window.location.hash)?.[1] ?? null
}

/**
 * Drops a handled hash, so paging on and returning to the tab does not jump to that row again.
 * A null state is what the App Router's history integration expects: it then updates its own URL
 * too, instead of writing the old one, hash included, back on its next commit.
 */
export function clearHash() {
  window.history.replaceState(null, "", window.location.pathname + window.location.search)
}
