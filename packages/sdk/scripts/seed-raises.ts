/**
 * Two labelled sample raises on testnet, run by Zinuk's sample accounts:
 *   1. "Paper Boats, the game": the whole life of a raise (private round, public
 *      lottery, two milestones with a veto window, launch) in demo timings.
 *   2. "Lantern Night, a short film": a public sale left open for 30 days, with
 *      the production 72-hour veto window, so anyone can buy a ticket.
 * Every transaction is kept in deployments/samples.json.
 *
 *   tsx scripts/seed-raises.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Asset } from "@stellar/stellar-sdk";
import {
  TESTNET, claimMilestone, claimRaise, commitPrivate, createRaise, drand, draw, ensureTrustline, enterSale, getRaise, issueSaft, launchSaft, release, revealPrivate, roundAt, roundTime,
  sealTicket, toUnits, type RaiseParams,
} from "../src/index.js";
import { cast, inTurn, prepare, root, type Member } from "./lib/cast.js";

const OUT = join(root, "deployments/samples.json");
interface Step { at: string; who: string; did: string; tx: string }
interface SampleRaise { id: number; name: string; code: string; steps: Step[] }
const file = JSON.parse(readFileSync(OUT, "utf8")) as { raises?: SampleRaise[] };
file.raises ??= [];
const done = (code: string) => file.raises!.some((r) => r.code === code);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for a ledger time, with one ledger of slack. */
const until = (unix: number) => sleep(Math.max(0, unix * 1000 - Date.now() + 6000));
const now = () => Math.floor(Date.now() / 1000);
const recorder = (code: string) => {
  const steps: Step[] = [];
  return { steps, log: (m: Member, did: string, tx?: string | null) => { if (tx) { steps.push({ at: new Date().toISOString(), who: m.name, did, tx }); console.log(`  ${code} ${m.name} ${did}  ${tx}`); } } };
};
function keep(r: SampleRaise) {
  file.raises!.push(r);
  file.raises!.sort((a, b) => a.id - b.id);
  writeFileSync(OUT, JSON.stringify(file, null, 2) + "\n");
  const ts = join(root, "packages/sdk/src/samples.ts");
  writeFileSync(ts, readFileSync(ts, "utf8").replace(/raises: \[[^\]]*\],?\n?\};/, `raises: [${file.raises!.map((x) => x.id).join(", ")}],\n};`));
}
async function issue(m: Member, code: string, log: (m: Member, did: string, tx?: string | null) => void) {
  const saft = await inTurn(m, () => issueSaft(m.kp, code));
  log(m, `issued the frozen SAFT ${code}`, saft.txs.issuer);
  log(m, "gave its admin to the launchpad", saft.txs.admin);
  log(m, "locked the issuer for good", saft.txs.lock);
  return saft;
}

async function wholeLife() {
  const code = "PBOAT";
  if (done(code)) return;
  const { steps, log } = recorder(code);
  const [cat, fox, bunny, duck] = cast as [Member, Member, Member, Member, Member];
  const saft = await issue(duck, code, log);
  const asset = new Asset(code, saft.issuer);
  await Promise.all([cat, fox, bunny].map((m) => inTurn(m, () => ensureTrustline(m.kp, asset))));
  const t = now();
  const p: RaiseParams = {
    name: "Paper Boats, the game (Juno sample)", saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("10"), hard_cap: toUnits("20"), private_cap: toUnits("6"), private_lot: toUnits("1"),
    private_end: BigInt(t + 90), public_start: BigInt(t + 105), public_end: BigInt(t + 195), ticket_size: toUnits("2"), max_tickets: 5, lottery_round: BigInt(roundAt(t + 195) + 5),
    milestones: [{ bps: 4000, title: "First playable race" }, { bps: 6000, title: "Four-player rivers" }], veto_secs: 60n, veto_bps: 3000, refund_bonus: toUnits("1"), demo: true,
  };
  const made = await inTurn(duck, () => createRaise(duck.signer, p, [cat.address]));
  const id = made.result;
  log(duck, `opened raise #${id}`, made.txHash);
  const ticket = sealTicket(cat.address, toUnits("6"));
  log(cat, "sealed a private ticket", (await inTurn(cat, () => commitPrivate(cat.signer, id, ticket.commitment, toUnits("6")))).txHash);
  await until(t + 90);
  log(cat, "opened the private ticket: 6 USDC", (await inTurn(cat, () => revealPrivate(cat.signer, id, cat.address, toUnits("6"), ticket.salt))).txHash);
  await until(t + 105);
  for (const [m, n] of [[fox, 5], [bunny, 4]] as [Member, number][]) log(m, `bought ${n} lottery tickets`, (await enterSale(m.signer, id, n)).txHash);
  await until(Math.max(t + 195, roundTime(Number(p.lottery_round))));
  const beat = await inTurn(duck, () => drand.submitRound(duck.signer, Number(p.lottery_round)));
  log(duck, `put drand round ${p.lottery_round} on chain`, beat?.txHash);
  const d = await inTurn(duck, () => draw(duck.signer, id));
  if (!d.result) throw new Error("the sample raise missed its minimum");
  log(duck, "drew the lottery", d.txHash);
  for (const m of [cat, fox, bunny]) log(m, "collected the frozen SAFT and any refund", (await inTurn(m, () => claimRaise(m.signer, id, m.address))).txHash);
  for (const i of [0, 1]) {
    log(duck, `claimed milestone ${i + 1}`, (await inTurn(duck, () => claimMilestone(duck.signer, id, i, "Sample milestone, no real product"))).txHash);
    await sleep(68_000);
    log(duck, `milestone ${i + 1} paid, nobody vetoed`, (await inTurn(duck, () => release(duck.signer, id, i))).txHash);
  }
  log(duck, "launched: every SAFT unfroze in one call", (await inTurn(duck, () => launchSaft(duck.signer, id))).txHash);
  if ((await getRaise(id))?.status !== 4) throw new Error(`raise #${id} did not end up launched`);
  keep({ id, name: p.name, code, steps });
}

async function openSale() {
  const code = "LNTRN";
  if (done(code)) return;
  const { steps, log } = recorder(code);
  const [, fox, bunny, , owl] = cast as [Member, Member, Member, Member, Member];
  const saft = await issue(owl, code, log);
  const t = now();
  const end = t + 30 * 86_400;
  const p: RaiseParams = {
    name: "Lantern Night, a short film (Juno sample)", saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("20"), hard_cap: toUnits("60"), private_cap: toUnits("10"), private_lot: toUnits("1"),
    private_end: BigInt(t + 40), public_start: BigInt(t + 50), public_end: BigInt(end), ticket_size: toUnits("2"), max_tickets: 5, lottery_round: BigInt(roundAt(end) + 10),
    milestones: [{ bps: 5000, title: "Storyboard and river scout" }, { bps: 5000, title: "Final cut" }], veto_secs: 259_200n, veto_bps: 3000, refund_bonus: toUnits("1"), demo: false,
  };
  const made = await inTurn(owl, () => createRaise(owl.signer, p, []));
  const id = made.result;
  log(owl, `opened raise #${id}`, made.txHash);
  await until(t + 50);
  for (const [m, n] of [[fox, 3], [bunny, 4]] as [Member, number][]) log(m, `bought ${n} lottery tickets`, (await enterSale(m.signer, id, n)).txHash);
  keep({ id, name: p.name, code, steps });
}

await Promise.all(cast.map((m) => inTurn(m, () => prepare(m, 20))));
await openSale();
await wholeLife();
console.log(`${file.raises.length} sample raises: ${file.raises.map((r) => `#${r.id}`).join(", ")}`);
