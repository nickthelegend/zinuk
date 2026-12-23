/**
 * Two labelled sample raises on testnet, run by Zinuk's sample accounts:
 *   1. "Paper Boats, the game": the whole life of a raise (private round, public
 *      lottery, two milestones with a veto window, launch, and one buyer who
 *      only claims after it) in demo timings.
 *   2. "Lantern Night, a short film": a public sale left open for 30 days, with
 *      the production 72-hour veto window, so anyone can buy a ticket. Without
 *      the demo label the contract wants an hour between the private round and
 *      the sale, so the first tickets are bought an hour after it opens.
 * Every transaction is kept in deployments/samples.json. The open sale is kept
 * there as soon as it is open, so a run that broke off can be started again.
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
import { cast, inTurn, prepare, root, samplesFile, type Member, type Step } from "./lib/cast.js";

const file = samplesFile();
const kept = (code: string) => file.raises.find((r) => r.code === code);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for a ledger time, with one ledger of slack. */
const until = (unix: number) => sleep(Math.max(0, unix * 1000 - Date.now() + 6000));
const now = () => Math.floor(Date.now() / 1000);
const recorder = (code: string) => {
  const steps: Step[] = [];
  return { steps, log: (m: Member, did: string, tx?: string | null) => { if (tx) { steps.push({ at: new Date().toISOString(), who: m.name, did, tx }); console.log(`  ${code} ${m.name} ${did}  ${tx}`); } } };
};
function keep(r: (typeof file.raises)[number]) {
  file.raises = [...file.raises.filter((x) => x.code !== r.code), r];
  file.raises.sort((a, b) => a.id - b.id);
  file.save();
  const ts = join(root, "packages/sdk/src/samples.ts");
  writeFileSync(ts, readFileSync(ts, "utf8").replace(/raises: \[[^\]]*\]/, `raises: [${file.raises.map((x) => x.id).join(", ")}]`));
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
  if (kept(code)) return;
  const { steps, log } = recorder(code);
  const [cat, fox, bunny, duck] = cast as [Member, Member, Member, Member, Member];
  const saft = await issue(duck, code, log);
  const asset = new Asset(code, saft.issuer);
  await Promise.all([cat, fox, bunny].map((m) => inTurn(m, () => ensureTrustline(m.kp, asset))));
  const t = now();
  const p: RaiseParams = {
    name: "Paper Boats, the game (Zinuk sample)", saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("10"), hard_cap: toUnits("20"), private_cap: toUnits("6"), private_lot: toUnits("1"),
    private_end: BigInt(t + 90), public_start: BigInt(t + 150), public_end: BigInt(t + 240), ticket_size: toUnits("2"), max_tickets: 5, lottery_round: BigInt(roundAt(t + 240) + 5),
    milestones: [{ bps: 4000, title: "First playable race" }, { bps: 6000, title: "Four-player rivers" }], veto_secs: 60n, veto_bps: 3000, refund_bonus: toUnits("1"), demo: true,
  };
  const made = await inTurn(duck, () => createRaise(duck.signer, p, [cat.address]));
  const id = made.result;
  log(duck, `opened raise #${id}`, made.txHash);
  const ticket = sealTicket(cat.address, toUnits("6"));
  log(cat, "sealed a private ticket", (await inTurn(cat, () => commitPrivate(cat.signer, id, ticket.commitment, toUnits("6")))).txHash);
  await until(t + 90);
  log(cat, "opened the private ticket: 6 USDC", (await inTurn(cat, () => revealPrivate(cat.signer, id, cat.address, toUnits("6"), ticket.salt))).txHash);
  await until(t + 150);
  for (const [m, n] of [[fox, 5], [bunny, 4]] as [Member, number][]) log(m, `bought ${n} lottery tickets`, (await enterSale(m.signer, id, n)).txHash);
  await until(Math.max(t + 240, roundTime(Number(p.lottery_round))));
  const beat = await inTurn(duck, () => drand.submitRound(duck.signer, Number(p.lottery_round)));
  log(duck, `put drand round ${p.lottery_round} on chain`, beat?.txHash);
  const d = await inTurn(duck, () => draw(duck.signer, id));
  if (!d.result) throw new Error("the sample raise missed its minimum");
  log(duck, "drew the lottery", d.txHash);
  // Bunny is late: they claim after the launch, and their tokens arrive unfrozen.
  for (const m of [cat, fox]) log(m, "collected the frozen SAFT and any refund", (await inTurn(m, () => claimRaise(m.signer, id, m.address))).txHash);
  for (const i of [0, 1]) {
    log(duck, `claimed milestone ${i + 1}`, (await inTurn(duck, () => claimMilestone(duck.signer, id, i, "Sample milestone, no real product"))).txHash);
    await sleep(68_000);
    log(duck, `milestone ${i + 1} paid, nobody vetoed`, (await inTurn(duck, () => release(duck.signer, id, i))).txHash);
  }
  log(duck, "launched: every SAFT unfroze in one call", (await inTurn(duck, () => launchSaft(duck.signer, id))).txHash);
  log(bunny, "collected the token after the launch, free to trade", (await inTurn(bunny, () => claimRaise(bunny.signer, id, bunny.address))).txHash);
  if ((await getRaise(id))?.status !== 4) throw new Error(`raise #${id} did not end up launched`);
  keep({ id, name: p.name, code, steps });
}

/** Opens the second raise and gives back the step that buys the first tickets, an hour later. */
async function openSale(): Promise<() => Promise<void>> {
  const code = "LNTRN";
  const [, fox, bunny, , owl] = cast as [Member, Member, Member, Member, Member];
  const { steps, log } = recorder(code);
  const open = kept(code);
  if (!open) {
    const saft = await issue(owl, code, log);
    const t = now();
    const end = t + 30 * 86_400;
    const p: RaiseParams = {
      name: "Lantern Night, a short film (Zinuk sample)", saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"), soft_cap: toUnits("20"), hard_cap: toUnits("60"), private_cap: toUnits("10"), private_lot: toUnits("1"),
      private_end: BigInt(t + 60), public_start: BigInt(t + 60 + 3_600), public_end: BigInt(end), ticket_size: toUnits("2"), max_tickets: 5, lottery_round: BigInt(roundAt(end) + 10),
      milestones: [{ bps: 5000, title: "Storyboard and river scout" }, { bps: 5000, title: "Final cut" }], veto_secs: 259_200n, veto_bps: 3000, refund_bonus: toUnits("1"), demo: false,
    };
    const made = await inTurn(owl, () => createRaise(owl.signer, p, []));
    log(owl, `opened raise #${made.result}`, made.txHash);
    keep({ id: made.result, name: p.name, code, steps });
  } else steps.push(...open.steps);
  const { id, name } = kept(code)!;
  return async () => {
    const raise = await getRaise(id);
    if (!raise) throw new Error(`raise #${id} is gone`);
    await until(Number(raise.params.public_start));
    for (const [m, n] of [[fox, 3], [bunny, 4]] as [Member, number][]) {
      if (steps.some((x) => x.who === m.name)) continue;
      log(m, `bought ${n} lottery tickets`, (await inTurn(m, () => enterSale(m.signer, id, n))).txHash);
      keep({ id, name, code, steps });
    }
  };
}

await Promise.all(cast.map((m) => inTurn(m, () => prepare(m, 20))));
const buyFirstTickets = await openSale();
await wholeLife();
await buyFirstTickets();
console.log(`${file.raises.length} sample raises: ${file.raises.map((r) => `#${r.id}`).join(", ")}`);
