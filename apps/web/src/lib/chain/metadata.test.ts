import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { findDeployment, getReadTarget, parseDeployment, parseReadChainSlug } from "./chains"
import { decodeCriteria, formatBps } from "./criteria"
import { compareDigest, digestReferences } from "./digest"
import { readSnapshot } from "./snapshot"
import { CRITERIA_P3, deployment, doc, fakeReader, fullChain, packCriteria } from "./test/fixture"

const valid = {
  chainId: 31337,
  registry: "0x1111111111111111111111111111111111111111",
  carbonCredit: "0x2222222222222222222222222222222222222222",
  credibilityIndex: "0x3333333333333333333333333333333333333333",
  deployBlock: 100,
}

describe("deployment metadata", () => {
  it("accepts a complete entry and keys it by chain, all three addresses and deploy block", () => {
    const d = parseDeployment(valid)!
    assert.equal(d.deployBlock, BigInt(100))
    assert.equal(
      d.key,
      "31337:0x1111111111111111111111111111111111111111:0x2222222222222222222222222222222222222222:0x3333333333333333333333333333333333333333:100",
    )
  })

  it("rejects missing, zero or malformed addresses, unknown chains and bad blocks", () => {
    assert.equal(parseDeployment({ ...valid, registry: undefined }), null)
    assert.equal(parseDeployment({ ...valid, carbonCredit: "0x0000000000000000000000000000000000000000" }), null)
    assert.equal(parseDeployment({ ...valid, credibilityIndex: "0x12" }), null)
    assert.equal(parseDeployment({ ...valid, chainId: 1 }), null)
    assert.equal(parseDeployment({ ...valid, deployBlock: -1 }), null)
    assert.equal(parseDeployment(null), null)
  })

  it("finds one deployment per chain and refuses duplicates", () => {
    assert.equal(findDeployment(31337, [valid])?.chainId, 31337)
    assert.equal(findDeployment(11155111, [valid]), null)
    assert.equal(findDeployment(31337, [valid, { ...valid, deployBlock: 7 }]), null)
  })

  it("reports a missing deployment before a missing RPC URL", () => {
    // The checked-in deployment list is empty and tests set no RPC URL.
    const target = getReadTarget(31337)
    assert.equal(target.status, "unavailable")
    assert.equal(target.status === "unavailable" && target.message, "Deployment unavailable")
  })

  it("maps network slugs to chain ids", () => {
    assert.equal(parseReadChainSlug("anvil"), 31337)
    assert.equal(parseReadChainSlug("sepolia"), 11155111)
    assert.equal(parseReadChainSlug("mainnet"), null)
    assert.equal(parseReadChainSlug(null), null)
  })
})

describe("criteria", () => {
  it("decodes ten 16-bit slots low first", () => {
    const decoded = decodeCriteria(packCriteria(CRITERIA_P3))
    assert.deepEqual(decoded.map((c) => c.bps), CRITERIA_P3)
    assert.deepEqual(decoded.map((c) => c.label), [
      "CRR", "TIME", "FULF", "COMP", "TRAN", "Innovation", "Alignment", "Community", "Consistency", "Long-term",
    ])
  })

  it("formats bps as a percentage with two decimals", () => {
    assert.equal(formatBps(BigInt(7525)), "75.25")
    assert.equal(formatBps(5), "0.05")
    assert.equal(formatBps(10000), "100.00")
    assert.equal(formatBps(0), "0.00")
  })
})

describe("digests", () => {
  it("keeps each event's own digest and drops zero digests", async () => {
    const { reader } = fakeReader({ chain: fullChain() })
    const s = await readSnapshot(reader, deployment, null)
    const refs = digestReferences(s.projects.get(BigInt(3))!)
    assert.deepEqual(
      refs.map((r) => [r.kind, r.digest]),
      [
        ["registration", doc("pdd-3")],
        ["validation", doc("val-3")],
        ["monitoring", null],
        ["verification", doc("verify-3")],
      ],
    )
    assert.equal(digestReferences(s.projects.get(BigInt(4))!)[1].digest, null)
  })

  it("compares all 32 bytes of a SHA-256 digest", async () => {
    const bytes = new TextEncoder().encode("project design document")
    const digest = `0x${Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex")}` as const
    assert.equal(await compareDigest(bytes, digest), "match")
    const flipped = `${digest.slice(0, -1)}${digest.endsWith("0") ? "1" : "0"}` as `0x${string}`
    assert.equal(await compareDigest(bytes, flipped), "mismatch")
    assert.equal(await compareDigest(bytes, null), "no-reference")
    assert.equal(await compareDigest(bytes, `0x${"0".repeat(64)}`), "no-reference")
  })
})
