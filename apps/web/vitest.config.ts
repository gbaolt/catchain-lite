import { fileURLToPath } from "node:url"

import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // The data layer runs its own node:test files until it adopts Vitest.
    exclude: ["src/lib/chain/**", "node_modules/**"],
    setupFiles: ["./vitest.setup.ts"],
    // Pin both read networks so defaults do not depend on the developer's .env.
    env: {
      NEXT_PUBLIC_RPC_URL_31337: "http://127.0.0.1:8545",
      NEXT_PUBLIC_RPC_URL_11155111: "https://sepolia.invalid",
    },
  },
})
