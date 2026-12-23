/**
 * Writes the synthetic Kol test fixtures (see src/atproto-testrepo.ts).
 *   tsx scripts/make-atproto-test-repo.ts
 */
import { writeFileSync } from "node:fs";
import { StrKey } from "@stellar/stellar-sdk";
import { buildTestRepo } from "../src/atproto-testrepo.ts";
import { hex } from "../src/atproto.ts";

// A contract address, like a Zinuk passkey account (C...).
const address = StrKey.encodeContract(Buffer.alloc(32, 7));
for (const [name, signCurve, rotCurve, rotate] of [["test-k256", "k256", "k256", true], ["test-p256", "p256", "p256", false]] as const) {
  const p = buildTestRepo(address, { signCurve, rotCurve, rotate });
  const out = { source: "synthetic test identity (packages/sdk/src/atproto-testrepo.ts)", did: p.did, key: p.key, rev: p.rev, address, text: p.text,
    ops: p.ops.map(hex), opSigners: p.opSigners, commit: hex(p.commit), nodes: p.nodes.map(hex), record: hex(p.record), p256Keys: p.p256Keys.map(hex) };
  writeFileSync(new URL(`../../../fixtures/atproto/${name}.json`, import.meta.url), JSON.stringify(out, null, 2));
  console.log(name, p.did);
}
