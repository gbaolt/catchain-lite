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
// 5. Always: stops the running step and Anvil and waits for them to exit, then restores
//    packages/contracts/src and deletes the deployment file.
//
// Interruptions: SIGINT (Ctrl+C), SIGTERM and SIGHUP run the same cleanup where the platform
// delivers them to Node. Windows delivers only Ctrl+C, so a parent that started this script with
// an IPC channel can also send the message "interrupt" (interrupt-check.mjs does).
//
// Only Anvil's public, well-known test mnemonic is used. Nothing here is committed.

import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { WINDOWS, alive, descendants, listening, sleep, until } from "./processes.mjs"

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
const EXIT_WAIT_MS = 15_000

/**
 * Starts an owned process. On POSIX it leads its own process group, so stopping it also stops
 * what it started (Playwright's next server). Windows has no groups; taskkill /t walks the tree.
 */
function start(command, args, options = {}) {
  // pnpm is a .cmd shim on Windows, which only a shell can start. Its arguments here hold no
  // paths, so the shell's unquoted join is safe; uv and anvil get their arguments as-is.
  const shell = command === "pnpm" && WINDOWS
  const child = spawn(command, args, { stdio: "inherit", shell, detached: !WINDOWS, ...options })
  child.done = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })))
  child.once("error", () => {}) // reported through run()'s own listener
  return child
}

const exited = (child) => child.exitCode !== null || child.signalCode !== null

/**
 * Stops an owned process and every process under it, and resolves once all of them have exited.
 * The tree is read before the kill, because a killed parent no longer links to its children.
 * Throws, naming the survivors, if any is still running after EXIT_WAIT_MS.
 */
async function stop(child) {
  if (child.pid === undefined || exited(child)) return
  const tree = [child.pid, ...descendants(child.pid)]
  if (WINDOWS) {
    const kill = spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { encoding: "utf-8" })
    if (kill.status !== 0 && !exited(child)) throw new Error(`taskkill failed: ${kill.stderr.trim()}`)
  } else {
    signalGroup(child.pid, "SIGTERM")
  }
  const gone = () => exited(child) && tree.every((pid) => !alive(pid))
  if (await until(gone, EXIT_WAIT_MS)) return
  if (!WINDOWS) {
    signalGroup(child.pid, "SIGKILL")
    for (const pid of tree) if (alive(pid)) process.kill(pid, "SIGKILL")
    if (await until(gone, 2_000)) return
  }
  throw new Error(`still running after ${EXIT_WAIT_MS / 1000} s: ${tree.filter(alive).join(", ")}`)
}

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if (error.code !== "ESRCH") throw error
  }
}

let stopping = false // set once cleanup starts; no step may start after it

async function waitForRpc(deadline = Date.now() + 20_000) {
  while (Date.now() < deadline) {
    if (stopping) throw new Error("not waiting for Anvil: cleanup has begun")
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
    await sleep(250)
  }
  throw new Error(`Anvil did not answer on ${RPC}`)
}

async function main() {
  // A server already on either port would serve a stale chain or a stale build.
  for (const port of [RPC_PORT, WEB_PORT]) {
    if (await listening(port)) throw new Error(`port ${port} is in use; stop that process first`)
  }
  if (existsSync(DEPLOYMENT)) throw new Error(`${DEPLOYMENT} already exists; move it aside first`)

  const saved = GENERATED.map((path) => [path, readFileSync(path)])
  const anvil = start("anvil", ["--port", String(RPC_PORT), "--chain-id", "31337", "--accounts", "30", "--mnemonic", MNEMONIC, "--silent"], {
    stdio: "ignore",
  })

  let active = null // the step running now
  let cleanup = null
  // Every step runs even if an earlier one fails. Processes stop first, so none can rewrite a
  // file after it is restored.
  const restore = () =>
    (cleanup ??= (async () => {
      stopping = true
      const steps = [
        ["stop the running step", () => active && stop(active.child)],
        ["stop Anvil", () => stop(anvil)],
        ...saved.map(([path, bytes]) => [`restore ${path}`, () => writeFileSync(path, bytes)]),
        [`remove ${DEPLOYMENT}`, () => rmSync(DEPLOYMENT, { force: true })],
      ]
      const failed = []
      for (const [name, step] of steps) {
        try {
          await step()
        } catch (error) {
          failed.push(`${name}: ${error.message}`)
        }
      }
      if (failed.length === 0) console.log("\nstopped Anvil and the running step, restored packages/contracts/src, removed 31337.json")
      else console.error(`\ncleanup incomplete, fix by hand:\n  ${failed.join("\n  ")}`)
      return failed.length === 0
    })())

  let interrupted = false
  const interrupt = (code) => async () => {
    if (interrupted) return
    interrupted = true
    console.error(`\ninterrupted; cleaning up`)
    await restore()
    process.exit(code)
  }
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) process.once(signal, interrupt(code))
  const cancel = interrupt(130)
  function report(message) {
    process.send?.(message, (error) => {
      if (error) void cancel()
    })
  }

  if (process.send !== undefined) {
    process.once("disconnect", cancel)
    if (!process.connected) return cancel()
    process.on("message", (message) => {
      if (message !== "interrupt" || stopping) return
      // Take the snapshot here, before cleanup, so a late interrupt cannot pass as an earlier stage.
      if (active && !exited(active.child) && alive(active.child.pid)) {
        report({ interrupted: active.stage, pid: active.child.pid, deploymentWritten: existsSync(DEPLOYMENT) })
      }
      void cancel()
    })
  }

  /** Runs one step. `stage` names it to an IPC parent, with the step's pid, once it is running. */
  async function run(stage, command, args, options = {}) {
    if (stopping) throw new Error(`not starting ${stage}: cleanup has begun`)
    console.log(`\n$ ${command} ${args.join(" ")}`)
    const child = start(command, args, options)
    active = { stage, child }
    report({ stage, pid: child.pid })
    const failed = new Promise((_, fail) => child.once("error", fail))
    const { code, signal } = await Promise.race([child.done, failed])
    active = null
    if (code !== 0) throw new Error(`${command} exited with ${code ?? signal}`)
  }

  let exitCode = 1
  try {
    await waitForRpc()
    rmSync(EVIDENCE, { force: true })
    await run("seed", "uv", ["run", "--package", "catchain-chain", "python", "apps/web/e2e/anvil/seed_lifecycle.py", "--rpc", RPC, "--deployment", DEPLOYMENT, "--evidence", EVIDENCE], { cwd: ROOT })
    await run("sync-abi", "uv", ["run", "--package", "catchain-chain", "python", "packages/contracts/sync_abi.py"], { cwd: ROOT })
    await run("playwright", "pnpm", ["exec", "playwright", "test", "--workers=2", "--retries=0", ...process.argv.slice(2)], {
      cwd: WEB,
      env: { ...process.env, CATCHAIN_EVIDENCE: EVIDENCE },
    })
    exitCode = 0
  } catch (error) {
    console.error(`\n${error.message}`)
  }
  const clean = await restore()
  if (interrupted) return // the interrupt handler owns the exit code
  process.exit(clean ? exitCode : 1)
}

// Preflight refusals (a busy port, an existing deployment file) happen before anything changes.
main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
