import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"

import { textContrast } from "./support/contrast"
import { formatTotal, loadEvidence } from "./support/evidence"

// Runs only under run-loaded.mjs: a fresh Anvil seeded with one T6-01 lifecycle. Every number the
// browser shows is compared with the sums seed_lifecycle.py read from the same deployment and range.
const evidence = loadEvidence()
test.skip(evidence === null, "needs a seeded deployment: node e2e/anvil/run-loaded.mjs")

const ARTIFACTS = fileURLToPath(new URL(".artifacts", import.meta.url))
const RPC = "http://127.0.0.1:8545/**"

function ev() {
  if (evidence === null) throw new Error("unreachable: the file is skipped without evidence")
  return evidence
}

/** The large figure under a registry metric label. */
function metric(page: Page, label: string) {
  return page.locator("dl > div").filter({ has: page.locator("dt", { hasText: label }) }).locator("dd > span").first()
}

/** The value of a reconciliation line. */
function line(page: Page, label: string) {
  return page.locator("section[aria-labelledby=reconciliation-heading] dl > div").filter({ hasText: label }).locator("dd")
}

/** Project rows on screen: table rows on desktop, cards below 48rem. */
function visibleRows(page: Page) {
  return page.locator("[data-project-row]").filter({ visible: true })
}

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
}

/** next-themes resolved the emulated system scheme, so the pass measures the theme it names. */
async function expectTheme(page: Page, scheme: "light" | "dark") {
  await expect(page.locator("html")).toHaveClass(new RegExp(`(^|\\s)${scheme}(\\s|$)`))
}

function pluralize(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`
}

test("registry totals equal the independent Python log sums for the same deployment", async ({ page }, testInfo) => {
  const { totals, counts, endBlock } = ev()
  await page.goto("/")
  await expect(page.getByRole("heading", { name: `Reconciliation · Block ${formatTotal(String(endBlock))}` })).toBeVisible()

  const shown = {
    gross: await metric(page, "Gross issued").innerText(),
    reward: await metric(page, "Reward issued").innerText(),
    buffer: await metric(page, "Buffer issued").innerText(),
    retired: await metric(page, "Retired").innerText(),
    revokedBurned: await line(page, "Revoked · Reward burned").innerText(),
    revokedFromBuffer: await line(page, "Revoked · Locked buffer burned").innerText(),
    outstanding: await line(page, "Outstanding after retirements and revocations").innerText(),
    counts: await page.locator("section[aria-labelledby=reconciliation-heading] > p").innerText(),
  }
  mkdirSync(ARTIFACTS, { recursive: true })
  writeFileSync(join(ARTIFACTS, `browser-totals-${testInfo.project.name}.json`), JSON.stringify(shown, null, 2))

  expect(shown.gross).toBe(formatTotal(totals.gross))
  expect(shown.reward).toBe(formatTotal(totals.reward))
  expect(shown.buffer).toBe(formatTotal(totals.buffer))
  expect(shown.retired).toBe(formatTotal(totals.retired))
  expect(shown.revokedBurned).toBe(`${formatTotal(totals.revokedBurned)} tCO₂e`)
  expect(shown.revokedFromBuffer).toBe(`${formatTotal(totals.revokedFromBuffer)} tCO₂e`)
  expect(shown.outstanding).toBe(`${formatTotal(totals.outstanding)} tCO₂e`)
  expect(shown.counts).toBe(
    [
      pluralize(counts.ProjectRegistered, "registration"),
      pluralize(counts.CreditsIssued, "issuance"),
      pluralize(counts.Certified, "certification"),
      pluralize(counts.Retired, "retirement"),
      pluralize(counts.Revoked, "revocation"),
    ].join(", ")
  )
  // The T6-01 shape this run must have, whatever its own sums are.
  expect(counts).toMatchObject({ ProjectRegistered: 10, CreditsIssued: 9, Revoked: 1, Certified: 2 })
  expect(counts.Retired).toBeGreaterThanOrEqual(4)
  expect(BigInt(totals.gross)).toBe(BigInt(totals.reward) + BigInt(totals.buffer))
  await expect(page.getByText("Gross issued").locator("..").getByText(pluralize(counts.CreditsIssued, "issuance"))).toBeVisible()
  expect(await overflow(page)).toBe(0)
})

test("the list shows 5 rows on desktop and 3 below 48rem, with every state in text", async ({ page }, testInfo) => {
  const { counts, rejected, revoked } = ev()
  const pageSize = testInfo.project.name === "mobile" ? 3 : 5
  await page.goto("/")
  await expect(visibleRows(page)).toHaveCount(pageSize)
  await expect(page.getByText(`1 to ${pageSize} of ${counts.ProjectRegistered} projects`)).toBeVisible()

  await page.goto("/?state=REJECTED")
  await expect(visibleRows(page)).toHaveCount(rejected.length)
  await expect(visibleRows(page).first()).toContainText(`#${rejected[0]}`)
  await expect(visibleRows(page).first().getByText("REJECTED", { exact: true })).toBeVisible()

  await page.goto("/?state=REVOKED")
  await expect(visibleRows(page)).toHaveCount(revoked.length)
  await expect(visibleRows(page).first()).toContainText(`#${revoked[0]}`)
  await expect(visibleRows(page).first().getByText("REVOKED", { exact: true })).toBeVisible()
})

/**
 * The ISSUED list under sort=issued-desc, worked out from the Python evidence rather than the page:
 * issued and not revoked, most credits first, ties by id.
 */
function issuedByCreditsDesc(): string[] {
  const { issuances, revoked } = ev()
  return issuances
    .filter((i) => !revoked.includes(i.id))
    .map((i) => ({ id: i.id, gross: BigInt(i.reward) + BigInt(i.buffer) }))
    .sort((a, b) => (a.gross === b.gross ? Number(BigInt(a.id) - BigInt(b.id)) : a.gross > b.gross ? -1 : 1))
    .map((i) => i.id)
}

async function shownIds(page: Page) {
  return visibleRows(page).evaluateAll((rows) => rows.map((row) => row.getAttribute("data-project-row")))
}

test("Back and Back to registry restore the filter, sort and row", async ({ page }, testInfo) => {
  const pageSize = testInfo.project.name === "mobile" ? 3 : 5
  const order = issuedByCreditsDesc()
  const page2 = order.slice(pageSize, 2 * pageSize)
  // The second row of page 2, counted from one.
  const row = pageSize + 2
  const id = order[row - 1]

  await page.goto("/?state=ISSUED&sort=issued-desc")
  await expect.poll(() => shownIds(page)).toEqual(order.slice(0, pageSize))
  await page.getByRole("button", { name: "Next" }).click()
  await expect(page).toHaveURL(new RegExp(`[?&]from=${pageSize + 1}(&|$)`))
  await expect.poll(() => shownIds(page)).toEqual(page2)

  await page.locator(`[data-project-row="${id}"]`).filter({ visible: true }).locator("a").first().click()
  await expect(page.getByRole("heading", { level: 1, name: `Project #${id}` })).toBeVisible()
  const projectUrl = new URL(page.url())
  expect(projectUrl.pathname).toBe(`/projects/${id}`)
  expect(projectUrl.searchParams.get("state")).toBe("ISSUED")
  expect(projectUrl.searchParams.get("sort")).toBe("issued-desc")
  expect(projectUrl.searchParams.get("from")).toBe(String(row))

  // Leaving through a row saves that row into the list's history entry, so Back reopens on it.
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`[?&]from=${row}(&|$)`))
  await expect(page).toHaveURL(/state=ISSUED/)
  await expect(page).toHaveURL(/sort=issued-desc/)
  await expect.poll(() => shownIds(page)).toEqual(page2)
  await expect(page.locator(`[data-project-row="${id}"]`).filter({ visible: true })).toBeInViewport()

  await page.goForward()
  const back = page.getByRole("link", { name: "Back to registry" })
  await expect(back).toHaveAttribute("href", new RegExp(`from=${row}.*#project-${id}$`))
  await back.click()
  await expect(page).toHaveURL(/state=ISSUED/)
  await expect(page).toHaveURL(/sort=issued-desc/)
  await expect.poll(() => shownIds(page)).toEqual(page2)
  await expect(page.locator(`[data-project-row="${id}"]`).filter({ visible: true })).toBeInViewport()
  // The hash is spent once the row is placed; the row stays in the URL.
  await expect(page).not.toHaveURL(/#project-/)
  await expect(page).toHaveURL(new RegExp(`[?&]from=${row}(&|#|$)`))
})

test("CI history opens a project and Back to registry returns to its issuance row", async ({ page }) => {
  const id = ev().revoked[0]
  await page.goto("/?tab=ci-history")
  const issuance = page.locator(`#issuance-${id}`)
  await expect(issuance.getByText("REVOKED", { exact: true })).toBeVisible()
  await issuance.getByRole("link", { name: `#${id}` }).click()
  await expect(page.getByRole("heading", { level: 1, name: `Project #${id}` })).toBeVisible()

  const back = page.getByRole("link", { name: "Back to registry" })
  await expect(back).toHaveAttribute("href", new RegExp(`tab=ci-history.*#issuance-${id}$`))
  await back.click()
  await expect(page.getByRole("tab", { name: "CI history" })).toHaveAttribute("aria-selected", "true")
  await expect(page.locator(`#issuance-${id}`)).toBeInViewport()
})

test("the PDF check hashes the file in the browser and matches the registered PDD", async ({ page }, testInfo) => {
  const { registered, labelPrefix } = ev()
  const k = 1 // project 2: an issued project whose PDD bytes the seed script knows
  const { id } = registered[k]
  const pdd = Buffer.from(`pdd-${labelPrefix}-${k}`)
  const other = Buffer.from("not the pdd")
  const fileMarks = [pdd, other].flatMap((bytes) => [bytes.toString("latin1"), bytes.toString("base64"), bytes.toString("hex")])
  // After the page loads, the only allowed requests are JSON-RPC reads to the node and body-less
  // same-origin GETs (Next chunks and prefetches). None may carry either file in any encoding,
  // checked on the raw and the URL-decoded request.
  const leaks: string[] = []
  let watching = false
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text.replace(/\+/g, " "))
    } catch {
      return text
    }
  }
  page.on("request", (request) => {
    if (!watching) return
    const url = request.url()
    const body = request.postData() ?? ""
    const rpc = url.startsWith("http://127.0.0.1:8545") && request.method() === "POST" && body.includes('"jsonrpc"')
    const sameOriginGet =
      new URL(url).origin === new URL(page.url()).origin && (request.method() === "GET" || request.method() === "HEAD") && body === ""
    const texts = [url, body, decode(url), decode(body)]
    if (!(rpc || sameOriginGet) || fileMarks.some((mark) => texts.some((text) => text.includes(mark)))) {
      leaks.push(`${request.method()} ${url}`)
    }
  })

  await page.goto(`/projects/${id}`)
  await expect(page.getByRole("heading", { level: 1, name: `Project #${id}` })).toBeVisible()
  // The newest record is selected first; pick the registration's PDD.
  await page.getByRole("combobox", { name: "Recorded document" }).click()
  await page.getByRole("option", { name: "Project design document" }).click()
  const input = page.getByLabel("PDF file to check against the project design document")
  const result = page.getByRole("status", { name: "Document check result" })

  watching = true
  await input.setInputFiles({ name: "pdd.pdf", mimeType: "application/pdf", buffer: pdd })
  await expect(result.getByText("Match", { exact: true })).toBeVisible()
  await input.setInputFiles({ name: "other.pdf", mimeType: "application/pdf", buffer: other })
  const mismatch = result.locator('[data-slot="badge"]').filter({ hasText: /^Mismatch$/ })
  await expect(mismatch).toBeVisible()
  await expect(mismatch).toHaveAttribute("data-variant", "destructive")
  expect(leaks).toEqual([])

  // The real mismatch outcome must read at 4.5:1 in both themes, on its muted result panel.
  const measured: Record<string, string> = {}
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expectTheme(page, scheme)
    const ratio = await textContrast(mismatch)
    measured[scheme] = ratio.toFixed(2)
    expect(ratio, `Mismatch in ${scheme} mode: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
  }
  mkdirSync(ARTIFACTS, { recursive: true })
  writeFileSync(join(ARTIFACTS, `contrast-mismatch-${testInfo.project.name}.json`), JSON.stringify(measured, null, 2))
})

test("an RPC failure offers Retry and Retry recovers the same totals", async ({ page }) => {
  await page.route(RPC, (route) => route.abort())
  await page.goto("/")
  await expect(page.getByText("Could not load registry")).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText("Gross issued")).toHaveCount(0)

  await page.unroute(RPC)
  await page.getByRole("button", { name: "Retry" }).click()
  await expect(metric(page, "Gross issued")).toHaveText(formatTotal(ev().totals.gross))
})

test("the NYC simulation renders while the RPC is down", async ({ page }) => {
  await page.route(RPC, (route) => route.abort())
  await page.goto("/?tab=nyc&scenario=bau")
  await expect(page.getByRole("heading", { name: "New York City emissions" })).toBeVisible()
  await expect(page.getByRole("table", { name: "Annual gap" })).toBeVisible()
  expect(await overflow(page)).toBe(0)
})

test("Sepolia without a deployment reports Deployment unavailable", async ({ page }) => {
  await page.goto("/?network=sepolia")
  await expect(page.getByText("Deployment unavailable")).toBeVisible()
  await expect(page.getByText("Gross issued")).toHaveCount(0)
})

for (const scheme of ["light", "dark"] as const) {
  test(`REJECTED and REVOKED badges reach 4.5:1 in ${scheme} mode`, async ({ page }, testInfo) => {
    const { rejected, revoked } = ev()
    await page.emulateMedia({ colorScheme: scheme })
    const badges = [
      { url: "/?state=REJECTED", text: "REJECTED" },
      { url: "/?state=REVOKED", text: "REVOKED" },
      { url: "/?tab=ci-history", text: "REVOKED" },
      { url: `/projects/${rejected[0]}`, text: "REJECTED" },
      { url: `/projects/${revoked[0]}`, text: "REVOKED" },
    ]
    const measured: { url: string; text: string; ratio: string }[] = []
    for (const { url, text } of badges) {
      await page.goto(url)
      await expectTheme(page, scheme)
      const badge = page.locator('[data-slot="badge"]').filter({ hasText: new RegExp(`^${text}$`), visible: true }).first()
      await expect(badge).toBeVisible()
      await expect(badge).toHaveAttribute("data-variant", "destructive")
      const ratio = await textContrast(badge)
      measured.push({ url, text, ratio: ratio.toFixed(2) })
      expect(ratio, `${text} on ${url} in ${scheme} mode: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    }
    mkdirSync(ARTIFACTS, { recursive: true })
    writeFileSync(join(ARTIFACTS, `contrast-${testInfo.project.name}-${scheme}.json`), JSON.stringify(measured, null, 2))
  })

  test(`release screens render without overflow in ${scheme} mode`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme })
    const screens = [
      { name: "registry", url: "/", ready: page.getByText("Gross issued") },
      { name: "project", url: `/projects/${ev().revoked[0]}`, ready: page.getByRole("heading", { name: "Check a document" }) },
      { name: "ci-history", url: "/?tab=ci-history", ready: page.locator(`#issuance-${ev().revoked[0]}`) },
      { name: "nyc", url: "/?tab=nyc", ready: page.getByRole("table", { name: "Annual gap" }) },
    ]
    for (const screen of screens) {
      await page.goto(screen.url)
      await expectTheme(page, scheme)
      await expect(screen.ready).toBeVisible()
      expect(await overflow(page), `${screen.name} overflows`).toBe(0)
      await page.screenshot({
        path: join(ARTIFACTS, "screens", `${screen.name}-${testInfo.project.name}-${scheme}.png`),
        fullPage: true,
        animations: "disabled",
      })
    }
  })
}
