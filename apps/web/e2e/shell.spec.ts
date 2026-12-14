import { expect, test, type Page } from "@playwright/test"

import { installFakeWallet, walletRequests } from "./fake-wallet"

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  return errors
}

// Next's route announcer is always a role="alert"; match the wallet alert by text.
const walletAlert = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "Unsupported network" })

const networkButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Read network: ${name}` })

test("loads without a wallet: header, default network, no alert, no errors", async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto("/")

  const header = page.getByRole("banner")
  await expect(header.getByText("CATchain-Lite")).toBeVisible()
  await expect(networkButton(page, "Anvil")).toBeVisible()
  await expect(page.getByRole("button", { name: "Switch theme" })).toBeVisible()
  await expect(walletAlert(page)).toHaveCount(0)

  const mobile = testInfo.project.name === "mobile"
  await expect(header.getByText("Public", { exact: true })).toBeVisible({ visible: !mobile })
  const padding = await header.evaluate((node) => getComputedStyle(node).paddingLeft)
  expect(padding).toBe(mobile ? "16px" : "40px")
  expect(await header.evaluate((node) => getComputedStyle(node).paddingRight)).toBe(padding)

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow).toBe(0)
  expect(errors).toEqual([])
})

test("network menu works from the keyboard and survives reload and Back", async ({ page }) => {
  await page.goto("/")
  const trigger = networkButton(page, "Anvil")
  await expect(trigger).toBeVisible()

  await page.keyboard.press("Tab")
  await expect(trigger).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("menuitemradio", { name: /Sepolia/ })).toBeFocused()
  await page.keyboard.press("Enter")

  await expect(page).toHaveURL(/\?network=sepolia$/)
  await expect(networkButton(page, "Sepolia")).toBeVisible()
  await expect(page.getByRole("menu")).toBeHidden()

  await page.reload()
  await expect(networkButton(page, "Sepolia")).toBeVisible()

  await page.goBack()
  await expect(page).not.toHaveURL(/network=/)
  await expect(networkButton(page, "Anvil")).toBeVisible()

  await page.goForward()
  await expect(networkButton(page, "Sepolia")).toBeVisible()

  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toBeHidden()
})

test("invalid network links fall back to the default", async ({ page }) => {
  await page.goto("/?network=mainnet")
  await expect(networkButton(page, "Anvil")).toBeVisible()
})

test("theme toggles between light and dark and persists", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/")
  const html = page.locator("html")
  await expect(html).not.toHaveClass(/dark/)
  const lightBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.screenshot({ path: testInfo.outputPath("light.png") })

  await page.getByRole("button", { name: "Switch theme" }).click()
  await expect(html).toHaveClass(/dark/)
  const darkBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(darkBackground).not.toBe(lightBackground)
  await page.screenshot({ path: testInfo.outputPath("dark.png") })

  await page.reload()
  await expect(html).toHaveClass(/dark/)
  await page.getByRole("button", { name: "Switch theme" }).click()
  await expect(html).not.toHaveClass(/dark/)
})

test("a wallet on an unsupported chain gets one switch to the read network", async ({ page }) => {
  await installFakeWallet(page, "0x1")
  await page.goto("/?network=sepolia")

  const alert = walletAlert(page)
  await expect(alert).toContainText("Unsupported network")
  // An RPC URL without a generated deployment is not a readable network.
  await expect(alert).toContainText("Public records are read from Sepolia, which is unavailable.")
  await expect(alert.getByRole("button")).toHaveCount(1)
  // Detection must never prompt: no account or permission requests on load.
  const onLoad = await walletRequests(page)
  expect(onLoad).not.toContain("eth_requestAccounts")
  expect(onLoad).not.toContain("wallet_requestPermissions")

  await alert.getByRole("button", { name: "Switch to Sepolia" }).click()
  await expect(walletAlert(page)).toHaveCount(0)
  await expect(networkButton(page, "Sepolia")).toBeVisible()
})

test("a wallet on a supported chain does not change the read network", async ({ page }) => {
  await installFakeWallet(page, "0x7a69")
  await page.goto("/?network=sepolia")
  await expect(networkButton(page, "Sepolia")).toBeVisible()
  await expect(walletAlert(page)).toHaveCount(0)
})
