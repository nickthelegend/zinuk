/**
 * Live SEP-45 + SEP-24 cash-out spike for a passkey account on the SDF test
 * anchor: deploy an account, fund it with 2 USDC, authenticate with SEP-45
 * (passkey-signed web_auth_verify), start an interactive USDC withdrawal.
 * The anchor's KYC page is for the person; this script prints only its host.
 *   tsx scripts/cashout-testnet.ts
 */
import { appendFileSync } from "node:fs";
import { Address, Keypair, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { TESTNET, friendbot, buyUsdc, deployAccount, softwarePasskey, keypairSigner, toUnits, anchor } from "../src/index.ts";
import { ContractHandle } from "../src/chain.ts";


const runs = new URL("../../../deployments/testnet-runs.jsonl", import.meta.url);
const log = (label: string, tx: string, note?: string) => {
  appendFileSync(runs, JSON.stringify({ at: new Date().toISOString(), label, tx, note: note ?? null }) + "\n");
  console.log(`  ${label}: ${tx}${note ? `  (${note})` : ""}`);
};
const sponsor = Keypair.random();
await friendbot(sponsor.publicKey());
const funder = Keypair.random();
await friendbot(funder.publicKey());
log("funder buys USDC with XLM", (await buyUsdc(funder, "10")).txHash);
const pk = softwarePasskey(undefined, "https://testanchor.stellar.org");
const acct = await deployAccount(sponsor, pk.publicKey);
log("deploy passkey account", acct.txHash, acct.contractId);
const usdc = await ContractHandle.connect(TESTNET.usdcSac, {}, keypairSigner(funder));
const t = await usdc.write("transfer", { from: funder.publicKey(), to: acct.contractId, amount: toUnits("2") });
log("fund the passkey account with 2 USDC", t.txHash);

const a = await anchor.loadAnchor();
const limits = await anchor.sep24Limits(a, "USDC");
console.log(`  anchor ${a.domain}: USDC withdraw ${limits.minAmount}-${limits.maxAmount}, SEP-45 contract ${a.webAuthContractId}`);
const latest = (await new rpc.Server(TESTNET.rpcUrl).getLatestLedger()).sequence;
const ch = await anchor.sep45Challenge(a, acct.contractId, latest);
const jwt = await anchor.sep45Token(a, acct.contractId, pk.publicKey, ch, await pk.sign(new Uint8Array(Buffer.from(ch.payload, "hex"))));
const claims = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
console.log(`  SEP-45 JWT issued for sub=${claims.sub} (iss ${claims.iss})`);
const w = await anchor.startWithdraw(a, jwt, { account: acct.contractId, amount: "1", assetCode: "USDC" });
const st = await anchor.getWithdraw(a, jwt, w.id);
console.log(`  SEP-24 withdraw ${w.id}: status ${st.status}; interactive page on ${new URL(w.url).host}`);
void Address; void nativeToScVal;
