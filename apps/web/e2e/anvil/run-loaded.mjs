// Runs the e2e suite against a fresh, seeded Anvil deployment, then puts every generated file back.
//
//   node apps/web/e2e/anvil/run-loaded.mjs [extra playwright args]
//
// 1. Starts Anvil on 127.0.0.1:8545 (the RPC the e2e build pins) with Ape's 30 test accounts.
// 2. seed_lifecycle.py runs one T6-01 lifecycle and writes apps/chain/deployments/31337.json
//    and e2e/.artifacts/anvil-evidence.json with independent Python log sums.
// 3. sync_abi.py regenerates packages/contracts/src from that deployment.
// 4. Playwright builds the app and runs with 2 workers and no retries; CATCHAIN_EVIDENCE turns
//    on the loaded specs and turns off the checks that need a missing deployment.
// 5. Always: restores packages/contracts/src, deletes the deployment file and stops Anvil.
//
// Only Anvil's public, well-known test mnemonic is used. Nothing here is committed.

import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createConnection } from "node:net"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const WEB = resolve(HERE, "../..")
const ROOT = resolve(WEB, "../..")
const RPC_PORT = 8545
const WEB_PORT = 3217 // playwright.config.ts
const RPC = `http://127.0.0.1:${RPC_PORT}`
const DEPLOYMENT = join(ROOT, "apps/chain/deployments/31337.json")
const EVIDENCE = join(WEB, "e2e/.artifacts/anvil-evidence.json")
const GENERATED = ["abi.ts", "deployments.ts"].map((name) => join(ROOT, "packages/contracts/src", name))
const MNEMONIC = "test test test test test test test test test test test junk"

function portInUse(port) {
  return new Promise((done) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    socket.once("connect", () => (socket.destroy(), done(true)))
    socket.once("error", () => done(false))
  })
}

// The child running now, so a signal can stop it before files are restored.
let active = null

/** Stops a child and everything it started: pnpm on Windows runs under a cmd shell. */
function stopTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" })
  else child.kill("SIGTERM")
}

// pnpm is a .cmd shim on Windows, which only a shell can start. Its arguments here hold no paths,
// so the shell's unquoted join is safe; uv and anvil are executables and get their arguments as-is.
// Async, so signal handlers run while the child works.
function run(command, args, options = {}) {
  console.log(`\n$ ${command} ${args.join(" ")}`)
  const shell = command === "pnpm" && process.platform === "win32"
  return new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: "inherit", shell, ...options })
    active = child
    child.once("error", (error) => ((active = null), fail(error)))
    child.once("exit", (code, signal) => {
      active = null
      if (code === 0) done()
      else fail(new Error(`${command} exited with ${code ?? signal}`))
    })
  })
}

async function waitForRpc(deadline = Date.now() + 20_000) {
  while (Date.now() < deadline) {
    try {
      const res = await fetch(RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      })
      if (res.ok) return
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Anvil did not answer on ${RPC}`)
}

async function main() {
  // A server already on either port would serve a stale chain or a stale build.
  for (const port of [RPC_PORT, WEB_PORT]) {
    if (await portInUse(port)) throw new Error(`port ${port} is in use; stop that process first`)
  }
  if (existsSync(DEPLOYMENT)) throw new Error(`${DEPLOYMENT} already exists; move it aside first`)

  const saved = GENERATED.map((path) => [path, readFileSync(path)])
  const anvil = spawn("anvil", ["--port", String(RPC_PORT), "--chain-id", "31337", "--accounts", "30", "--mnemonic", MNEMONIC, "--silent"], {
    stdio: "ignore",
  })
  let restored = false
  // Each step runs even if an earlier one throws (a locked file on Windows), so Anvil always stops.
  const restore = () => {
    if (restored) return true
    restored = true
    // Stop the running step first, so it cannot rewrite a file after it is restored.
    const steps = [
      ["stop the running step", () => active && stopTree(active)],
      ...saved.map(([path, bytes]) => [`restore ${path}`, () => writeFileSync(path, bytes)]),
      [`remove ${DEPLOYMENT}`, () => rmSync(DEPLOYMENT, { force: true })],
      ["stop Anvil", () => stopTree(anvil)],
    ]
    const failed = []
    for (const [name, step] of steps) {
      try {
        step()
      } catch (error) {
        failed.push(`${name}: ${error.message}`)
      }
    }
    if (failed.length === 0) console.log("\nrestored packages/contracts/src, removed 31337.json, stopped Anvil")
    else console.error(`\ncleanup incomplete, fix by hand:\n  ${failed.join("\n  ")}`)
    return failed.length === 0
  }
  // Signals skip finally blocks; restore before exiting.
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) {
    process.once(signal, () => (restore(), process.exit(code)))
  }
  let exitCode = 1
  try {
    await waitForRpc()
    rmSync(EVIDENCE, { force: true })
    await run("uv", ["run", "--package", "catchain-chain", "python", "apps/web/e2e/anvil/seed_lifecycle.py", "--rpc", RPC, "--deployment", DEPLOYMENT, "--evidence", EVIDENCE], { cwd: ROOT })
    await run("uv", ["run", "--package", "catchain-chain", "python", "packages/contracts/sync_abi.py"], { cwd: ROOT })
    await run("pnpm", ["exec", "playwright", "test", "--workers=2", "--retries=0", ...process.argv.slice(2)], {
      cwd: WEB,
      env: { ...process.env, CATCHAIN_EVIDENCE: EVIDENCE },
    })
    exitCode = 0
  } catch (error) {
    console.error(`\n${error.message}`)
  } finally {
    if (!restore()) exitCode = 1
  }
  process.exit(exitCode)
}

// Preflight refusals (a busy port, an existing deployment file) happen before anything changes.
main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
