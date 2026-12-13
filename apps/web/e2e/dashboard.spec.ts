import { expect, test, type Page } from "@playwright/test"

import { loadEvidence } from "./support/evidence"

// By default no deployment is generated, so every chain read reports Deployment unavailable.
// These checks cover the host, tabs and the NYC simulation, which needs no RPC. Under
// run-loaded.mjs the Anvil reads succeed, so the checks that expect the missing deployment skip;
// reconciliation.spec.ts covers that run.
const loaded = loadEvidence() !== null

async function pageOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
}

test("registry tab reports the missing deployment instead of zeros", async ({ page }) => {
  test.skip(loaded, "the seeded run has an Anvil deployment")
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1, name: "Credit registry" })).toBeVisible()
  await expect(page.getByRole("tab", { name: "Registry" })).toHaveAttribute("aria-selected", "true")
  await expect(page.getByText("Deployment unavailable")).toBeVisible()
  await expect(page.getByText("Gross issued")).toHaveCount(0)
  expect(await pageOverflow(page)).toBe(0)
})

test("tabs live in the URL and survive reload and Back", async ({ page }) => {
  test.skip(loaded, "the seeded run has an Anvil deployment")
  await page.goto("/")
  await page.getByRole("tab", { name: "CI history" }).click()
  await expect(page).toHaveURL(/tab=ci-history/)
  await expect(page.getByText("Deployment unavailable")).toBeVisible()

  await page.getByRole("tab", { name: "NYC simulation" }).click()
  await expect(page).toHaveURL(/tab=nyc/)
  await expect(page.getByRole("heading", { name: "New York City emissions" })).toBeVisible()
  await expect(page.getByText("Simulation", { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByRole("tab", { name: "NYC simulation" })).toHaveAttribute("aria-selected", "true")

  await page.goBack()
  await expect(page).toHaveURL(/tab=ci-history/)
  await expect(page.getByRole("tab", { name: "CI history" })).toHaveAttribute("aria-selected", "true")
})

test("NYC simulation works with no RPC and fits the viewport", async ({ page }) => {
  await page.goto("/?tab=nyc&scenario=us-aligned")
  await expect(page.getByRole("button", { name: "US-aligned" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("table", { name: "Annual gap" })).toBeVisible()
  await expect(page.getByText("Deployment unavailable")).toHaveCount(0)
  expect(await pageOverflow(page)).toBe(0)
})
