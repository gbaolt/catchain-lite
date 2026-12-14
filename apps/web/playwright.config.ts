import { defineConfig, devices } from "@playwright/test"

const PORT = 3217

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    // Production build: the same markup and hydration path users get.
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    // Next inlines NEXT_PUBLIC_* at build time; pin both networks for stable defaults.
    env: {
      NEXT_PUBLIC_RPC_URL_31337: "http://127.0.0.1:8545",
      NEXT_PUBLIC_RPC_URL_11155111: "https://sepolia.invalid",
    },
  },
})
