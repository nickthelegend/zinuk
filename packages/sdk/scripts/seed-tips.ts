/**
 * Two labelled sample tips to accounts on Bluesky, waiting in the tip contract
 * for whoever proves the account is theirs. Part of `pnpm seed`.
 */
import { atproto, tipBluesky, toUnits } from "../src/index.js";
import { cast, inTurn, prepare, samplesFile } from "./lib/cast.js";

const file = samplesFile();
const TIPS = [
  { by: "Cat", to: "bsky.app", usdc: "1" },
  { by: "Fox", to: "testaccount.bsky.social", usdc: "0.5" },
];
for (const t of TIPS.slice(file.tips.length)) {
  const m = cast.find((c) => c.name === t.by)!;
  await inTurn(m, () => prepare(m, 5));
  const did = await atproto.resolveHandle(t.to);
  const { txHash } = await inTurn(m, () => tipBluesky(m.signer, did, toUnits(t.usdc), `https://bsky.app/profile/${t.to}`));
  file.tips.push({ at: new Date().toISOString(), who: m.name, did: `tipped @${t.to} ${t.usdc} USDC`, tx: txHash });
  file.save();
  console.log(`${m.name} tipped @${t.to} ${t.usdc} USDC  ${txHash}`);
}
console.log(`${file.tips.length} sample tips in deployments/samples.json`);
