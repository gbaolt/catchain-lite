import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { parseDeployment } from "./chains"
import { logKey } from "./events"
import { selectProject, selectProjectEvents, selectProjects } from "./selectors"
import {
  mergeEvents,
  readSnapshot,
  readSnapshotWithRebuild,
  SnapshotError,
  type Snapshot,
} from "./snapshot"
import {
  CRITERIA_P1,
  E1,
  E2,
  HEAD,
  K1,
  K2,
  K3,
  blockHash,
  chainAt,
  deployment,
  doc,
  encodeLogs,
  fakeReader,
  fullChain,
  HISTORY,
  type FakeChain,
} from "./test/fixture"

const b = BigInt

function orderOf(s: Snapshot) {
  return s.events.map((e) => [e.ref.blockNumber, e.ref.logIndex, e.name] as const)
}

function isSnapshotError(code: SnapshotError["code"]) {
  return (error: unknown) => error instanceof SnapshotError && error.code === code
}

async function readFull(chain: FakeChain = fullChain(), chunkSize = b(7)) {
  const { reader } = fakeReader({ chain })
  return readSnapshot(reader, deployment, null, { chunkSize })
}

describe("readSnapshot totals", () => {
  it("sums reward, buffer, retirement and both revocation paths once", async () => {
    const s = await readFull()
    assert.deepEqual(s.totals, {
      projects: 5,
      reward: b(1350),
      buffer: b(650),
      gross: b(2000),
      retired: b(175),
      revokedBurned: b(650),
      revokedFromBuffer: b(100),
      revoked: b(750),
    })
    assert.equal(s.head.number, b(HEAD))
    assert.equal(s.key, `${deployment.key}:${blockHash("main", HEAD)}`)
  })

  it("counts each event kind and ignores transfers, goals and foreign contracts", async () => {
    const s = await readFull()
    assert.deepEqual(s.eventCounts, {
      ProjectRegistered: 5,
      CertifierAssigned: 6,
      ProjectValidated: 4,
      MonitoringReported: 3,
      Verified: 3,
      CreditsIssued: 2,
      Revoked: 2,
      Retired: 3,
      Certified: 1,
    })
    assert.equal(s.events.length, 29)
  })

  it("keeps entity-year certifications apart from project events", async () => {
    const s = await readFull()
    assert.equal(s.certifications.length, 1)
    assert.deepEqual(s.certifications[0].args, { entity: E2, year: b(2027), gap: b(40), retired: b(50) })
    for (const p of s.projects.values()) {
      assert.ok(selectProjectEvents(s, p.id).every((e) => (e.name as string) !== "Certified"))
    }
  })

  it("reports current state counts from projects(id)", async () => {
    const s = await readFull()
    assert.equal(s.stateCounts.REVOKED, 2)
    assert.equal(s.stateCounts.REJECTED, 1)
    assert.equal(s.stateCounts.ASSIGNED, 1)
    assert.equal(s.stateCounts.ISSUED, 1)
    assert.equal(s.stateCounts.REGISTERED, 0)
  })
})

describe("project records", () => {
  it("records a full issuance with separate reward, buffer and serial range", async () => {
    const p = selectProject(await readFull(), b(1))!
    assert.equal(p.state, "REVOKED")
    assert.deepEqual(
      { ...p.issuance!, ref: undefined },
      { ciBps: b(7500), reward: b(750), buffer: b(250), gross: b(1000), serialStart: b(1), serialEnd: b(1000), ref: undefined },
    )
    assert.equal(p.retired, b(100))
    assert.deepEqual({ ...p.revocation!, ref: undefined }, { burned: b(650), fromBuffer: b(100), reason: doc("audit-1"), ref: undefined })
    assert.deepEqual(p.verification!.criteria.map((c) => c.bps), CRITERIA_P1)
    assert.equal(p.verification!.criteria[1].source, "on-chain")
    assert.equal(p.verification!.criteria[3].source, "certifier-attested")
  })

  it("marks rejection from ProjectValidated.ok and leaves issuance missing", async () => {
    const p = selectProject(await readFull(), b(2))!
    assert.equal(p.state, "REJECTED")
    assert.equal(p.validation!.ok, false)
    assert.equal(p.validation!.vHash, doc("reject-2"))
    assert.equal(p.issuance, null)
    assert.equal(p.monitoring, null)
  })

  it("revokes from VERIFIED with nothing burned and no issuance", async () => {
    const p = selectProject(await readFull(), b(3))!
    assert.equal(p.state, "REVOKED")
    assert.equal(p.issuance, null)
    assert.deepEqual({ ...p.revocation!, ref: undefined }, { burned: b(0), fromBuffer: b(0), reason: doc("fraud-3"), ref: undefined })
  })

  it("keeps every reassignment and takes the current certifier from projects(id)", async () => {
    const s = await readFull()
    assert.deepEqual(selectProject(s, b(3))!.assignments.map((a) => a.certifier), [K1, K3])
    assert.equal(selectProject(s, b(3))!.certifier, K3)
    assert.equal(selectProject(s, b(4))!.certifier, K2)
    assert.equal(selectProject(s, b(4))!.issuance, null)
  })

  it("sums retirements per project across holders", async () => {
    assert.equal(selectProject(await readFull(), b(5))!.retired, b(75))
  })

  it("reads projects(id) in batches at the head block", async () => {
    const { reader, calls } = fakeReader({ chain: fullChain() })
    await readSnapshot(reader, deployment, null, { chunkSize: b(7), batchSize: 2 })
    assert.deepEqual(calls.readProjects, [[b(1), b(2)], [b(3), b(4)], [b(5)]])
    assert.deepEqual(calls.stateBlocks, [b(HEAD), b(HEAD), b(HEAD), b(HEAD)])
  })
})

describe("replay", () => {
  it("returns identical totals and order for two overlapping replays", async () => {
    const first = fakeReader({ chain: fullChain() })
    const second = fakeReader({ chain: fullChain() }, { overlap: 3, reverse: true })
    const a = await readSnapshot(first.reader, deployment, null, { chunkSize: b(7) })
    const c = await readSnapshot(second.reader, deployment, null, { chunkSize: b(4) })
    assert.deepEqual(c.totals, a.totals)
    assert.deepEqual(c.eventCounts, a.eventCounts)
    assert.deepEqual(orderOf(c), orderOf(a))
    // Merging both replays adds nothing.
    assert.deepEqual(mergeEvents(a.events, c.events).map((e) => logKey(e.ref)), a.events.map((e) => logKey(e.ref)))
  })

  it("orders by block, then log index within a block", async () => {
    const s = await readFull()
    for (let i = 1; i < s.events.length; i += 1) {
      const [prev, next] = [s.events[i - 1].ref, s.events[i].ref]
      assert.ok(prev.blockNumber < next.blockNumber || (prev.blockNumber === next.blockNumber && prev.logIndex < next.logIndex))
    }
    assert.deepEqual(
      selectProjectEvents(s, b(1)).map((e) => e.name),
      ["ProjectRegistered", "CertifierAssigned", "ProjectValidated", "MonitoringReported", "Verified", "CreditsIssued", "Retired", "Revoked"],
    )
  })

  it("recovers after a failed chunk without losing or doubling rows", async () => {
    const baseline = await readFull()
    const { reader, calls } = fakeReader({ chain: fullChain() }, { failOnce: new Set(["107-113"]) })
    const s = await readSnapshot(reader, deployment, null, { chunkSize: b(7) })
    assert.deepEqual(s.totals, baseline.totals)
    assert.deepEqual(orderOf(s), orderOf(baseline))
    assert.ok(calls.getLogs.includes("107-110") && calls.getLogs.includes("111-113"))
  })

  it("fails instead of publishing a partial read when a block keeps failing", async () => {
    const { reader } = fakeReader({ chain: fullChain() }, { failAlways: new Set(["107-113", "107-110", "107-108", "107-107"]) })
    await assert.rejects(readSnapshot(reader, deployment, null, { chunkSize: b(7) }), /range 107-107 too large/)
  })

  it("drops logs past the fixed head that an RPC returns", async () => {
    const racing = { ...chainAt("main", 112), logs: encodeLogs("main") }
    const { reader } = fakeReader({ chain: racing }, { overlap: 5 })
    const s = await readSnapshot(reader, deployment, null, { chunkSize: b(7) })
    assert.ok(s.events.every((e) => e.ref.blockNumber <= b(112)))
    assert.equal(s.totals.projects, 3)
  })

  for (const [event, id, block] of [
    ["CreditsIssued", b(1), 106],
    ["Retired", b(5), 120],
    ["ProjectValidated", b(2), 103],
    ["Revoked", b(3), 114],
    ["MonitoringReported", b(3), 112],
    ["ProjectValidated", b(3), 111],
    ["CertifierAssigned", b(3), 109],
  ] as const) {
    it(`fails when the ${event} log of project ${id} at block ${block} is missing`, async () => {
      const chain = fullChain()
      const drop = HISTORY.findIndex((e) => e.event === event && e.args.id === id && e.block === block)
      assert.ok(drop >= 0)
      chain.logs = chain.logs.filter((_, i) => i !== drop)
      await assert.rejects(readFull(chain), isSnapshotError("incomplete"))
    })
  }

  it("fails when projects(id) names a certifier no event assigned", async () => {
    const chain = fullChain()
    chain.onChain = new Map([...chain.onChain].map(([id, p]) => [id, id === b(4) ? { ...p, certifier: K3 } : p]))
    await assert.rejects(readFull(chain), isSnapshotError("incomplete"))
  })

  it("fails when logs and next_id disagree", async () => {
    const chain = fullChain()
    chain.logs = chain.logs.filter((l, i) => !(i === 2))
    await assert.rejects(readFull(chain), isSnapshotError("incomplete"))
  })
})

describe("chain changes", () => {
  it("reads only new blocks while the previous head is still canonical", async () => {
    const state = { chain: chainAt("main", 112) }
    const { reader, calls } = fakeReader(state)
    const early = await readSnapshot(reader, deployment, null, { chunkSize: b(7) })
    state.chain = fullChain()
    calls.getLogs.length = 0
    const later = await readSnapshot(reader, deployment, early, { chunkSize: b(7) })
    assert.deepEqual(calls.getLogs, ["113-119", "120-125"])
    const full = await readFull()
    assert.deepEqual(later.totals, full.totals)
    assert.deepEqual(orderOf(later), orderOf(full))
  })

  it("returns the previous snapshot unchanged when the head has not moved", async () => {
    const state = { chain: fullChain() }
    const { reader, calls } = fakeReader(state)
    const s = await readSnapshot(reader, deployment, null)
    calls.getLogs.length = 0
    assert.equal(await readSnapshot(reader, deployment, s), s)
    assert.deepEqual(calls.getLogs, [])
  })

  it("never reuses rows after a local chain reset", async () => {
    const state = { chain: fullChain("before-reset") }
    const { reader, calls } = fakeReader(state)
    const before = await readSnapshot(reader, deployment, null, { chunkSize: b(7) })
    // Reset: same deployment address, new history that is still above the old head.
    const reset = chainAt("after-reset", 104)
    state.chain = { ...reset, head: 130 }
    calls.getLogs.length = 0
    const after = await readSnapshot(reader, deployment, before, { chunkSize: b(50) })
    assert.deepEqual(calls.getLogs, ["100-130"])
    assert.equal(after.totals.projects, 2)
    assert.equal(after.totals.gross, b(0))
    const oldHashes = new Set(before.events.map((e) => e.ref.blockHash))
    assert.ok(after.events.every((e) => !oldHashes.has(e.ref.blockHash)))
    assert.notEqual(after.key, before.key)
  })

  it("rebuilds when the chain is shorter than the previous head", async () => {
    const state = { chain: fullChain("old") }
    const { reader } = fakeReader(state)
    const before = await readSnapshot(reader, deployment, null)
    state.chain = chainAt("new", 106)
    const after = await readSnapshot(reader, deployment, before)
    assert.equal(after.head.number, b(106))
    assert.equal(after.totals.gross, b(1000))
    assert.ok(after.events.every((e) => e.ref.blockHash === blockHash("new", e.ref.blockNumber)))
  })

  it("rejects a read whose head block changed, and rebuilds from scratch", async () => {
    const state = { chain: fullChain("a") }
    let swaps = 0
    const { reader } = fakeReader(state, {
      onRecheck: () => {
        if (swaps++ === 0) state.chain = fullChain("b")
      },
    })
    await assert.rejects(readSnapshot(reader, deployment, null), isSnapshotError("chain-changed"))
    state.chain = fullChain("a")
    swaps = 0
    const s = await readSnapshotWithRebuild(reader, deployment, null)
    assert.equal(s.head.hash, blockHash("b", HEAD))
    assert.ok(s.events.every((e) => e.ref.blockHash === blockHash("b", e.ref.blockNumber)))
  })

  it("rejects head-block logs from another fork", async () => {
    const chain = { ...fullChain("main"), head: 122 }
    chain.logs = chain.logs.filter((l) => l.blockNumber! <= b(122))
    const last = chain.logs[chain.logs.length - 1]
    chain.logs[chain.logs.length - 1] = { ...last, blockHash: blockHash("fork", 122) }
    const { reader } = fakeReader({ chain })
    await assert.rejects(readSnapshot(reader, deployment, null), isSnapshotError("chain-changed"))
  })

  it("does not reuse a snapshot after any deployment address changes", async () => {
    const { reader, calls } = fakeReader({ chain: fullChain() })
    const before = await readSnapshot(reader, deployment, null)
    const moved = parseDeployment({
      chainId: 31337,
      registry: deployment.registry,
      carbonCredit: "0x5555555555555555555555555555555555555555",
      credibilityIndex: deployment.credibilityIndex,
      deployBlock: 100,
    })!
    calls.getLogs.length = 0
    // A fresh read from the deploy block finds no Retired logs at the new
    // address, so the counters disagree and nothing stale is published.
    await assert.rejects(readSnapshot(reader, moved, before, { chunkSize: b(50) }), isSnapshotError("incomplete"))
    assert.deepEqual(calls.getLogs, ["100-125"])
    assert.notEqual(moved.key, before.deployment.key)
  })

  it("rejects two hashes for one block across merged reads", () => {
    const one = [{ name: "Certified", ref: { blockNumber: b(5), blockHash: blockHash("x", 5), transactionHash: doc("t"), logIndex: 0 }, args: { entity: E1, year: b(1), gap: b(0), retired: b(0) } }] as const
    const two = [{ ...one[0], ref: { ...one[0].ref, blockHash: blockHash("y", 5) } }] as const
    assert.throws(() => mergeEvents(one, two), isSnapshotError("chain-changed"))
  })

  it("refuses an RPC that serves another chain", async () => {
    await assert.rejects(readFull({ ...fullChain(), chainId: 11155111 }), isSnapshotError("wrong-chain"))
  })

  it("stops when the read is aborted", async () => {
    const { reader } = fakeReader({ chain: fullChain() })
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(readSnapshot(reader, deployment, null, { signal: controller.signal }), isSnapshotError("aborted"))
  })
})

describe("selectors", () => {
  it("filters by state and sorts", async () => {
    const s = await readFull()
    assert.deepEqual(selectProjects(s, { state: "REVOKED" }).map((p) => p.id), [b(1), b(3)])
    assert.deepEqual(selectProjects(s, { sort: "id-desc" }).map((p) => p.id), [b(5), b(4), b(3), b(2), b(1)])
    assert.deepEqual(selectProjects(s, { sort: "latest" }).map((p) => p.id), [b(5), b(4), b(3), b(1), b(2)])
    assert.equal(selectProject(s, b(99)), null)
    assert.equal(selectProject(s, b(5))!.entity, E2)
  })
})
