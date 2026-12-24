#!/usr/bin/env node
// Checks every stellar.expert testnet transaction linked from the given
// markdown files against Horizon: each must exist and be successful. One that
// is shown because it failed has the title "failed", [text](link "failed"), and
// has to have failed.
// Usage: node scripts/check-txs.mjs README.md [more.md ...]
import { readFileSync } from "node:fs";

const HORIZON = process.env.HORIZON ?? "https://horizon-testnet.stellar.org";
const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: node scripts/check-txs.mjs FILE.md [...]");
  process.exit(2);
}
const hashes = new Map();
for (const f of files) {
  for (const m of readFileSync(f, "utf8").matchAll(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})( "failed")?/g)) hashes.set(m[1], !m[2]);
}
let bad = 0;
const list = [...hashes.keys()];
for (let i = 0; i < list.length; i += 8) {
  await Promise.all(
    list.slice(i, i + 8).map(async (h) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch(`${HORIZON}/transactions/${h}`);
          if (r.status === 404) throw new Error("not found on Horizon");
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const t = await r.json();
          if (t.successful !== hashes.get(h)) throw new Error(t.successful ? "transaction succeeded, and the text says it failed" : "transaction failed");
          console.log(`ok   ${h}  ledger ${t.ledger}  ${t.created_at}`);
          return;
        } catch (e) {
          if (attempt === 2 || String(e.message).startsWith("not found") || String(e.message).startsWith("transaction")) {
            console.log(`FAIL ${h}  ${e.message}`);
            bad++;
            return;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    }),
  );
}
console.log(`\n${list.length - bad}/${list.length} transactions verified on ${HORIZON}`);
process.exit(bad ? 1 : 0);
