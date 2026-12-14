// Process and port helpers shared by run-loaded.mjs and interrupt-check.mjs.

import { spawnSync } from "node:child_process"
import { createConnection } from "node:net"

export const WINDOWS = process.platform === "win32"

export function listening(port) {
  return new Promise((done) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    socket.once("connect", () => (socket.destroy(), done(true)))
    socket.once("error", () => done(false))
  })
}

export function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === "EPERM"
  }
}

/** Every process descended from pid, read from the OS process table. */
export function descendants(pid) {
  const table = WINDOWS
    ? spawnSync("powershell", ["-NoProfile", "-Command", 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'], { encoding: "utf-8" }).stdout
    : spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf-8" }).stdout
  const children = new Map()
  for (const line of table.split("\n")) {
    const [child, parent] = line.trim().split(/\s+/).map(Number)
    if (Number.isInteger(child) && Number.isInteger(parent)) children.set(parent, [...(children.get(parent) ?? []), child])
  }
  const found = []
  const queue = [pid]
  while (queue.length > 0) {
    for (const child of children.get(queue.shift()) ?? []) {
      found.push(child)
      queue.push(child)
    }
  }
  return found
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Polls check until it holds; resolves false if the deadline passes first. */
export async function until(check, ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return true
    await sleep(100)
  }
  return false
}
