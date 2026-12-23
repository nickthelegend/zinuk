/**
 * Live testnet run of every Zinuk slice, against the deployed contracts.
 * Every transaction is appended to deployments/testnet-runs.jsonl and the run
 * is written to deployments/e2e/<timestamp>.json. Fresh friendbot accounts are
 * used; their keys go to .secrets/ (gitignored) and are never printed.
 *
 *   tsx scripts/e2e-testnet.ts [coins|gifts|kol|raise|all]
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { Asset, Horizon, Keypair, Operation, TransactionBuilder, nativeToScVal, Address } from "@stellar/stellar-sdk";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  TESTNET, keypairSigner, friendbot, buyUsdc, payInXlm, balances, ensureTrustline, toUnits, fromUnits,
  launchMoment, sealBid, escrowFor, commitBid, revealBid, settle, claimRefund, coinView, quoteBuy, buy, quoteSell, sell, redeem, withdrawEarnings, coinBalance, windows,
  newClaimKey, sendGift, signClaim, claimGift, getGift, tip, tipTotals,
  tipBluesky, bindBluesky, claimBluesky, verifyCost, pendingTips, boundTo,
  issueSaft, createRaise, sealTicket, commitPrivate, revealPrivate, enterSale, draw, claimRaise, claimMilestone, release, launchSaft, getRaise, roundAt, roundTime,
  deployAccount, softwarePasskey, invokeAsAccount, drand,
} from "../src/index.ts";
import { buildTestRepo, tid } from "../src/atproto-testrepo.ts";
import { recordProof } from "../src/atproto.ts";

const root = new URL("../../../", import.meta.url);
const runsFile = new URL("deployments/testnet-runs.jsonl", root);
const started = new Date().toISOString();
const report: { label: string; tx: string; note?: string }[] = [];
const facts: Record<string, unknown> = {};

function log(label: string, tx: string | null | undefined, note?: string) {
  if (!tx) return;
  report.push({ label, tx, note });
  appendFileSync(runsFile, JSON.stringify({ at: new Date().toISOString(), label, tx, note: note ?? null }) + "\n");
  console.log(`  ${label}: ${tx}${note ? `  (${note})` : ""}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(unix: number, why: string) {
  const ms = unix * 1000 - Date.now() + 6000; // + one ledger of slack
  if (ms > 0) {
    console.log(`  ... waiting ${Math.ceil(ms / 1000)} s (${why})`);
    await sleep(ms);
  }
}

async function wallet(name: string, usdcXlm = "60") {
  const kp = Keypair.random();
  await friendbot(kp.publicKey());
  const { txHash, usdc } = await buyUsdc(kp, usdcXlm);
  log(`${name}: buy USDC with XLM on the DEX (path payment)`, txHash, `${usdc} USDC`);
  return kp;
}

const secrets: Record<string, string> = {};
function keep(name: string, kp: Keypair) {
  secrets[name] = kp.secret();
  mkdirSync(new URL(".secrets/", root), { recursive: true });
  writeFileSync(new URL(`.secrets/e2e-${started.replace(/[:.]/g, "-")}.json`, root), JSON.stringify(secrets));
}

async function coins(creator: Keypair, a: Keypair, b: Keypair) {
  console.log("\n# Moment coin: sealed-bid opening auction -> curve -> floor vault");
  const cs = keypairSigner(creator), as = keypairSigner(a), bs = keypairSigner(b);
  const slug = `E2E${Date.now().toString(36).slice(-6).toUpperCase()}`;
  const media = new TextEncoder().encode(`e2e moment ${slug}`);
  const launched = await launchMoment(cs, { slug, title: "Testnet e2e moment", media: "", media_hash: Buffer.from(sha256(media)), kind: 0 }, 60, 60);
  const id = launched.result;
  facts.coin = id;
  log(`launch coin ${slug} via factory`, launched.txHash, id);
  let v = await coinView(id);
  const lot = v.config.escrow_lot;
  const bidA = sealBid(a.publicKey(), 120, 30_000n); // 120 coins at <= 0.003 USDC
  const bidB = sealBid(b.publicKey(), 100, 20_000n); // 100 coins at <= 0.002 USDC
  log("A commits a sealed bid", (await commitBid(as, id, bidA.commitment, escrowFor(120, 30_000n, lot))).txHash);
  log("B commits a sealed bid", (await commitBid(bs, id, bidB.commitment, escrowFor(100, 20_000n, lot))).txHash);
  try {
    await revealBid(as, id, a.publicKey(), 120, 30_000n, bidA.salt);
    throw new Error("early reveal was accepted");
  } catch (e) {
    facts.earlyReveal = (e as Error).message;
    console.log(`  early reveal refused: ${(e as Error).message}`);
  }
  const w = windows(v);
  await until(w.commitEnds, "commit window");
  log("A reveals", (await revealBid(as, id, a.publicKey(), 120, 30_000n, bidA.salt)).txHash);
  log("B reveals", (await revealBid(bs, id, b.publicKey(), 100, 20_000n, bidB.salt)).txHash);
  await until(w.revealEnds, "reveal window");
  const s = await settle(cs, id);
  log("settle at one clearing price", s.txHash, `clearing ${fromUnits(s.result, 7, 4)} USDC`);
  log("A claims refund", (await claimRefund(cs, id, a.publicKey())).txHash);
  log("B claims refund", (await claimRefund(cs, id, b.publicKey())).txHash);
  const { total: cost } = await quoteBuy(id, 20);
  log("A buys 20 on the curve", (await buy(as, id, 20, cost)).txHash, `${fromUnits(cost, 7, 4)} USDC`);
  const out = await quoteSell(id, 5);
  log("A sells 5", (await sell(as, id, 5, out)).txHash, `${fromUnits(out, 7, 4)} USDC`);
  log("B redeems 10 against the floor vault", (await redeem(bs, id, 10n)).txHash);
  log("creator withdraws earnings", (await withdrawEarnings(cs, id)).txHash);
  v = await coinView(id);
  facts.coinState = { clearing: String(v.state.clearing_price), supply: String(v.state.supply), floor: String(v.state.floor_vault), a: String(await coinBalance(id, a.publicKey())) };
}

async function gifts(sender: Keypair, creator: Keypair, sponsor: Keypair) {
  console.log("\n# Money home: USDC on a moment, claimed by a passkey account through a link");
  const ss = keypairSigner(sender);
  // Pay in XLM: the creator receives exactly 1 USDC.
  const pp = await payInXlm(sender, creator.publicKey(), "1");
  log("pay a creator 1 USDC, sender spends XLM (path payment strict receive)", pp.txHash, `${pp.xlm} XLM`);
  log("tip a moment 0.5 USDC (recorded per moment)", (await tip(ss, creator.publicKey(), toUnits("0.5"), "e2e-moment")).txHash);
  facts.tips = await tipTotals("e2e-moment");
  const key = newClaimKey();
  const sent = await sendGift(ss, { amount: toUnits("2"), claimKey: key.publicKey, moment: "e2e-moment", mediaHash: sha256(new TextEncoder().encode("e2e")), expiresIn: 86_400 });
  log("send 2 USDC home attached to a moment", sent.txHash, `gift #${sent.result}`);
  // Recipient: a passkey smart account (software passkey in this script).
  const pk = softwarePasskey();
  const acct = await deployAccount(sponsor, pk.publicKey);
  log("deploy the recipient's passkey account (fee sponsored)", acct.txHash, acct.contractId);
  facts.passkeyAccount = acct.contractId;
  const sig = signClaim(key.keypair, sent.result, acct.contractId);
  log("claim the gift into the passkey account (link key signature)", (await claimGift(keypairSigner(sponsor), sent.result, acct.contractId, sig)).txHash);
  facts.gift = await getGift(sent.result);
  // The passkey account spends: it sends 0.5 USDC on (passkey-signed, sponsor pays the fee).
  const spend = await invokeAsAccount(sponsor, { contractId: acct.contractId, ...pk }, TESTNET.usdcSac, "transfer", [
    nativeToScVal(Address.fromString(acct.contractId)),
    nativeToScVal(Address.fromString(creator.publicKey())),
    nativeToScVal(toUnits("0.5"), { type: "i128" }),
  ]);
  log("passkey account sends 0.5 USDC (WebAuthn-signed, fee sponsored)", spend.txHash);
}

async function kol(tipper: Keypair, claimant: Keypair, sponsor: Keypair) {
  console.log("\n# Kol: tip a Bluesky account, claim with an ATProto proof verified on chain");
  // 1) Real Bluesky data: the verifier's cost on the deployed contract (simulation).
  const real = await recordProof("did:plc:z72i7hdynmk6r22z27h6tvur", "app.bsky.feed.post", "3n4sllz2yc22e");
  const cost = await verifyCost(real.did, claimant.publicKey(), real);
  facts.realBlueskyVerify = { did: real.did, ops: real.ops.length, nodes: real.nodes.length, ...cost, note: "expected NoClaimText: every signature/hash/Merkle check passed, the post doesn't name an address" };
  console.log(`  real @bsky.app proof on the deployed verifier: ${JSON.stringify(facts.realBlueskyVerify)}`);
  // 2) Synthetic test identity (labelled): full tip -> bind -> claim on testnet.
  const repo = buildTestRepo(claimant.publicKey(), { rotate: true, seeds: [21, 22, 23], rev: tid(Date.now()) });
  facts.syntheticDid = repo.did;
  const t = await tipBluesky(keypairSigner(tipper), repo.did, toUnits("0.75"), `at://${repo.did}/${repo.key}`);
  log("tip a Bluesky DID 0.75 USDC (synthetic test identity)", t.txHash, repo.did);
  facts.pendingBefore = (await pendingTips(repo.did)).length;
  const b = await bindBluesky(keypairSigner(sponsor), repo.did, claimant.publicKey(), repo);
  log("bind the DID with an ATProto signed-commit proof (verified on chain)", b.txHash);
  facts.boundTo = await boundTo(repo.did);
  log("claim the DID's tips to the bound address", (await claimBluesky(keypairSigner(sponsor), repo.did)).txHashes[0]!);
}

async function raise(founder: Keypair, vip: Keypair, b: Keypair, c: Keypair) {
  console.log("\n# Launchpad: frozen SAFT, hidden private round, drand lottery, milestone veto window, one-flip launch");
  const code = `ORB${Date.now().toString(36).slice(-5).toUpperCase()}`;
  const saft = await issueSaft(founder, code);
  log(`create SAFT issuer ${code} (AUTH_REVOCABLE)`, saft.txs.issuer, saft.issuer);
  log("deploy the SAFT's Stellar Asset Contract", saft.txs.sac, saft.sac);
  log("hand the SAC admin to the launchpad", saft.txs.admin);
  log("lock the issuer (master weight 0)", saft.txs.lock);
  facts.saft = saft;
  const asset = new Asset(code, saft.issuer);
  for (const [n, kp] of [["vip", vip], ["b", b], ["c", c]] as const) log(`${n}: SAFT trustline`, await ensureTrustline(kp, asset));
  const now = Math.floor(Date.now() / 1000);
  const p = {
    name: "Orbit Labs (e2e)",
    saft: saft.sac,
    quote: TESTNET.usdcSac,
    price: toUnits("0.01"),
    soft_cap: toUnits("3"),
    hard_cap: toUnits("5"),
    private_cap: toUnits("2"),
    private_lot: toUnits("1"),
    private_end: BigInt(now + 75),
    public_start: BigInt(now + 135),
    public_end: BigInt(now + 225),
    ticket_size: toUnits("1"),
    max_tickets: 3,
    lottery_round: BigInt(roundAt(now + 225) + 5),
    milestones: [
      { bps: 5000, title: "Testnet beta" },
      { bps: 5000, title: "Mainnet launch" },
    ],
    veto_secs: 60n,
    veto_bps: 3000,
    refund_bonus: toUnits("0.5"),
    demo: true,
  };
  const fs = keypairSigner(founder);
  const created = await createRaise(fs, p, [vip.publicKey()]);
  const id = created.result;
  facts.raiseId = id;
  log(`create raise #${id} (DEMO config: 60 s veto window; production is 72 h)`, created.txHash);
  const t = sealTicket(vip.publicKey(), toUnits("2"));
  log("vip commits a hidden private ticket", (await commitPrivate(keypairSigner(vip), id, t.commitment, toUnits("2"))).txHash);
  await until(now + 75, "private round close");
  log("vip reveals the private ticket after close", (await revealPrivate(keypairSigner(vip), id, vip.publicKey(), toUnits("2"), t.salt)).txHash);
  await until(now + 135, "public sale start");
  log("b enters the public sale (3 tickets)", (await enterSale(keypairSigner(b), id, 3)).txHash);
  log("c enters the public sale (2 tickets) -> oversubscribed", (await enterSale(keypairSigner(c), id, 2)).txHash);
  await until(Math.max(now + 225, roundTime(Number(p.lottery_round))), "sale close + drand round");
  const sub = await drand.submitRound(fs, Number(p.lottery_round));
  log(`submit drand round ${p.lottery_round} to the Lathra beacon (BLS-verified)`, sub?.txHash);
  const d = await draw(fs, id);
  log("draw the lottery from the drand round", d.txHash, d.result ? "raise funded" : "minimum missed");
  for (const [n, kp] of [["vip", vip], ["b", b], ["c", c]] as const) log(`${n} claims (refund + frozen SAFT)`, (await claimRaise(fs, id, kp.publicKey())).txHash);
  const frozen = await balances(vip.publicKey());
  facts.frozenBeforeLaunch = frozen.other.find((x) => x.code === code);
  log("founder claims milestone 1", (await claimMilestone(fs, id, 0, "https://example.invalid/testnet-beta")).txHash);
  await sleep(66_000);
  log("release milestone 1 after the veto window", (await release(fs, id, 0)).txHash);
  log("founder claims milestone 2", (await claimMilestone(fs, id, 1, "https://example.invalid/mainnet")).txHash);
  await sleep(66_000);
  log("release milestone 2", (await release(fs, id, 1)).txHash);
  log("launch: one call re-authorizes every SAFT holder", (await launchSaft(fs, id)).txHash);
  facts.raise = await getRaise(id);
  const after = await balances(vip.publicKey());
  facts.authorizedAfterLaunch = after.other.find((x) => x.code === code);
  // Tradable on SDEX now: the VIP lists some SAFT for USDC.
  const server = new Horizon.Server(TESTNET.horizonUrl);
  const acc = await server.loadAccount(vip.publicKey());
  const tx = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.manageSellOffer({ selling: asset, buying: new Asset("USDC", TESTNET.usdcIssuer), amount: "10", price: "0.02" }))
    .setTimeout(60)
    .build();
  tx.sign(vip);
  log("vip lists 10 SAFT for USDC on SDEX (tradable after launch)", (await server.submitTransaction(tx)).hash);
}

const which = process.argv[2] ?? "all";
console.log(`Zinuk testnet e2e (${which}) - ${started}`);
const creator = await wallet("creator");
const a = await wallet("fan A");
const b = await wallet("fan B");
const sponsor = Keypair.random();
await friendbot(sponsor.publicKey());
keep("creator", creator);
keep("a", a);
keep("b", b);
keep("sponsor", sponsor);
try {
  if (which === "all" || which === "coins") await coins(creator, a, b);
  if (which === "all" || which === "gifts") await gifts(a, creator, sponsor);
  if (which === "all" || which === "kol") await kol(a, b, sponsor);
  if (which === "all" || which === "raise") {
    const c = await wallet("fan C");
    keep("c", c);
    await raise(creator, a, b, c);
  }
} finally {
  mkdirSync(new URL("deployments/e2e/", root), { recursive: true });
  const f = new URL(`deployments/e2e/${started.replace(/[:.]/g, "-")}-${which}.json`, root);
  writeFileSync(f, JSON.stringify({ started, finished: new Date().toISOString(), which, factory: TESTNET.factory, accounts: { creator: creator.publicKey(), a: a.publicKey(), b: b.publicKey(), sponsor: sponsor.publicKey() }, txs: report, facts }, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log(`\nwrote ${decodeURIComponent(f.pathname)} (${report.length} txs)`);
}
