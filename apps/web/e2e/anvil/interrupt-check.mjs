// Interrupts run-loaded.mjs mid-run and checks that it leaves nothing behind.
//
//   node apps/web/e2e/anvil/interrupt-check.mjs [seed|playwright ...]   (default: both stages)
//
// For each stage it starts the real runner with an IPC channel, waits for the stage, records
// the runner's process tree and the processes listening on 8545 (Anvil) and 3217 (Playwright's
// next server), and sends the
// catchable "interrupt" message. It then requires:
//   - the runner exits with 130 within the deadline,
//   - packages/contracts/src/{abi,deployments}.ts are byte-identical to before the run,
//   - apps/chain/deployments/31337.json is gone,
//   - every recorded pid has exited and both ports are free.
// The summary goes to stdout and e2e/.artifacts/interrupt-check.json.

import { fork, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { alive, descendants, listening, sleep, until as poll } from "./processes.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const WEB = resolve(HERE, "../..")
const ROOT = resolve(WEB, "../..")
const RUNNER = join(HERE, "run-loaded.mjs")
const DEPLOYMENT = join(ROOT, "apps/chain/deployments/31337.json")
const GENERATED = ["abi.ts", "deployments.ts"].map((name) => join(ROOT, "packages/contracts/src", name))
const PORTS = { anvil: 8545, web: 3217 }
const ARTIFACTS = join(WEB, "e2e/.artifacts")

// When each stage is reached: Anvil answers but the seed has not written the deployment yet, or
// Playwright's next server is serving the build that holds the generated deployment.
const STAGES = {
  seed: { ready: async () => (await listening(PORTS.anvil)) && !existsSync(DEPLOYMENT), deadline: 60_000 },
  playwright: { ready: () => listening(PORTS.web), deadline: 600_000 },
}

/** Pids listening on a port: netstat on Windows, lsof elsewhere. */
function listeners(port) {
  if (process.platform === "win32") {
    const out = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf-8" }).stdout
    return [...new Set(out.split("\n").filter((l) => l.includes(`:${port} `) && l.includes("LISTEN")).map((l) => Number(l.trim().split(/\s+/).at(-1))))]
  }
  const out = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf-8" }).stdout
  return out.split("\n").filter(Boolean).map(Number)
}

async function until(check, deadline, what) {
  if (!(await poll(check, deadline))) throw new Error(`timed out waiting for ${what}`)
}

async function checkStage(name) {
  const stage = STAGES[name]
  for (const port of Object.values(PORTS)) if (await listening(port)) throw new Error(`port ${port} is in use before the run`)
  if (existsSync(DEPLOYMENT)) throw new Error(`${DEPLOYMENT} exists before the run`)
  const before = GENERATED.map((path) => readFileSync(path))

  const runner = fork(RUNNER, ["--reporter=dot"], { cwd: WEB, stdio: ["ignore", "ignore", "ignore", "ipc"] })
  const exit = new Promise((done) => runner.once("exit", (code, signal) => done({ code, signal })))
  await until(stage.ready, stage.deadline, `stage ${name}`)

  const owned = { runner: [runner.pid], tree: descendants(runner.pid), anvil: listeners(PORTS.anvil), web: listeners(PORTS.web) }
  const generatedChanged = GENERATED.some((path, i) => !readFileSync(path).equals(before[i]))
  const deploymentWritten = existsSync(DEPLOYMENT)
  const sent = Date.now()
  runner.send("interrupt")
  const result = await Promise.race([exit, sleep(60_000).then(() => ({ code: "timeout" }))])
  const cleanupMs = Date.now() - sent
  if (result.code === "timeout") runner.kill()

  // Give the OS a moment to release the listening sockets of processes that just exited.
  await until(async () => !(await listening(PORTS.anvil)) && !(await listening(PORTS.web)), 10_000, "ports to close").catch(() => {})
  const pids = [...new Set(Object.values(owned).flat())]
  const survivors = pids.filter(alive)
  const checks = {
    "runner exited with 130": result.code === 130,
    "generated files byte-identical": GENERATED.every((path, i) => readFileSync(path).equals(before[i])),
    "31337.json removed": !existsSync(DEPLOYMENT),
    "every recorded pid exited": survivors.length === 0,
    "recorded the runner's children": owned.tree.length > 0,
    "port 8545 free": !(await listening(PORTS.anvil)),
    "port 3217 free": !(await listening(PORTS.web)),
  }
  return { stage: name, exit: result, cleanupMs, owned, survivors, generatedChanged, deploymentWritten, checks, passed: Object.values(checks).every(Boolean) }
}

const stages = process.argv.slice(2).length > 0 ? process.argv.slice(2) : Object.keys(STAGES)
const results = []
for (const name of stages) {
  if (!(name in STAGES)) throw new Error(`unknown stage ${name}; use ${Object.keys(STAGES).join(" or ")}`)
  console.log(`==> interrupting during ${name}`)
  const result = await checkStage(name)
  results.push(result)
  for (const [check, ok] of Object.entries(result.checks)) console.log(`${ok ? "PASS" : "FAIL"}  ${check}`)
  console.log(`    pids ${JSON.stringify(result.owned)}; survivors ${JSON.stringify(result.survivors)}; files changed before interrupt: ${result.generatedChanged}; cleanup ${result.cleanupMs} ms`)
}
mkdirSync(ARTIFACTS, { recursive: true })
writeFileSync(join(ARTIFACTS, "interrupt-check.json"), JSON.stringify({ platform: process.platform, results }, null, 2))
process.exit(results.every((r) => r.passed) ? 0 : 1)
