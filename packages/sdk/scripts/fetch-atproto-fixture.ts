/**
 * Saves a REAL Bluesky record proof (PLC log + getRecord CAR) as a fixture
 * for the Kol contract tests. Usage:
 *   tsx scripts/fetch-atproto-fixture.ts <handle|did> <rkey> <name>
 */
import { writeFileSync } from "node:fs";
import { recordProof, resolveHandle, verifyCommitOffchain, hex } from "../src/atproto.ts";

const [who, rkey, name] = process.argv.slice(2);
if (!who || !rkey || !name) throw new Error("usage: <handle|did> <rkey> <name>");
const did = await resolveHandle(who);
const p = await recordProof(did, "app.bsky.feed.post", rkey);
if (!verifyCommitOffchain(p)) throw new Error("commit signature does not verify off chain");
const out = {
  source: `at://${did}/app.bsky.feed.post/${rkey}`,
  fetchedAt: new Date().toISOString(),
  did,
  key: p.key,
  rev: p.rev,
  text: p.text,
  ops: p.ops.map(hex),
  opSigners: p.opSigners,
  commit: hex(p.commit),
  nodes: p.nodes.map(hex),
  record: hex(p.record),
  p256Keys: p.p256Keys.map(hex),
};
writeFileSync(new URL(`../../../fixtures/atproto/${name}.json`, import.meta.url), JSON.stringify(out, null, 2));
console.log(`${name}: ${p.ops.length} PLC ops, ${p.nodes.length} MST nodes (${p.nodes.map((n) => n.length).join("+")} B), commit ${p.commit.length} B, record ${p.record.length} B`);
console.log(`text: ${p.text.slice(0, 100)}`);
