/**
 * What happens when testnet has no room for a question. Testnet can't be asked
 * to be busy, so a small server on this machine says what it says then, in its
 * own words and codes, and counts how often it is asked and what it is sent.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Address, Keypair, Operation, SorobanDataBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractHandle, keypairSigner } from "../../src/chain.js";
import { BusyError, explain, isBusy } from "../../src/errors.js";
import { landSoroban } from "../../src/fees.js";
import { TESTNET, type ZinukNetwork } from "../../src/network.js";
import { BUSY_WAITS, PatientServer, askAgain, horizonFor } from "../../src/submit.js";

const BUSY = "Testnet is busy. Try again in a moment.";
/** Word for word what testnet's RPC said on Dec 24 2026. */
const FULL = { error: { code: -32000, message: "preflight queue full; retry later" } };
const me = Keypair.random(), token = TESTNET.usdcSac;
const entry = (key: xdr.LedgerKey, val: xdr.LedgerEntryData) => ({ result: { latestLedger: 9, entries: [{ key: key.toXdr("base64"), xdr: val.toXdr("base64"), lastModifiedLedgerSeq: 1 }] } });
const ACCOUNT = entry(
  xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: me.xdrPublicKey() })),
  xdr.LedgerEntryData.account(new xdr.AccountEntry({ accountId: me.xdrPublicKey(), balance: 100_000_000_000n, seqNum: 7n, numSubEntries: 0, inflationDest: null, flags: 0, homeDomain: "", thresholds: new Uint8Array(4), signers: [], ext: xdr.AccountEntryExt.v0() })),
);
const NOBODY = { result: { latestLedger: 9, entries: [] } };
/** The USDC contract, so that the Stellar SDK takes the calls it knows by heart. */
const at = { contract: Address.fromString(token).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent };
const CONTRACT = entry(
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(at)),
  xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({ ...at, ext: xdr.ExtensionPoint.v0(), val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable: xdr.ContractExecutable.contractExecutableStellarAsset(), storage: null })) })),
);
const yes = (val: xdr.ScVal) => ({ result: { latestLedger: 9, minResourceFee: "4711", transactionData: new SorobanDataBuilder().setReadWrite([xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(at))]).build().toXdr("base64"), events: [], results: [{ auth: [], xdr: val.toXdr("base64") }] } });
const PAYS = yes(xdr.ScVal.scvVoid()), SEVEN = yes(nativeToScVal(7n, { type: "i128" }));
const no = (error: string) => ({ result: { latestLedger: 9, error, events: [] } });
const turnedAway = (result: xdr.TransactionResultResult) => ({ result: { status: "ERROR", hash: "00", latestLedger: 9, latestLedgerCloseTime: "1", errorResultXdr: new xdr.TransactionResult({ feeCharged: 100n, result, ext: xdr.TransactionResultExt.v0() }).toXdr("base64") } });

/** What it says to each question, one after the other, and the last one for ever. A number is an HTTP status. */
let says: Record<string, (object | number)[]>, asked: Record<string, number>, sent: string[], srv: http.Server, net: ZinukNetwork;
beforeEach(async () => {
  [asked, sent] = [{}, []];
  srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      const { id, method, params } = b ? JSON.parse(b) : { id: 0, method: "horizon", params: {} };
      const contract = method === "getLedgerEntries" && xdr.LedgerKey.fromXdr(params.keys[0], "base64").type === "contractData";
      if (!contract) asked[method] = (asked[method] ?? 0) + 1;
      if (method === "sendTransaction") sent.push(params.transaction);
      const list = contract ? [CONTRACT] : says[method]!, a = list.length > 1 ? list.shift()! : list[0]!;
      res.writeHead(typeof a === "number" ? a : 200, { "content-type": "application/json" }).end(typeof a === "number" ? "" : JSON.stringify({ jsonrpc: "2.0", id, ...a }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const here = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  net = { ...TESTNET, rpcUrl: here, horizonUrl: here };
  // Every wait is over at once, and written down.
  waited = [];
  const real = setTimeout;
  vi.stubGlobal("setTimeout", (f: () => void, ms = 0, ...a: unknown[]) => (ms < 20_000 && waited.push(ms), real(f, ms < 20_000 ? 0 : ms, ...a)));
});
let waited: number[];
afterEach(() => {
  vi.unstubAllGlobals();
  srv.closeAllConnections();
  srv.close();
});
const usdc = (errors = {}) => ContractHandle.connect(token, errors, keypairSigner(me), net);
const args = { from: me.publicKey(), to: me.publicKey(), amount: 1n };
const pay = async (errors = {}) => (await usdc(errors)).write("transfer", args);

describe("before a payment is signed", () => {
  it("busy twice, then it answers: asked three times, sent once", async () => {
    says = { getLedgerEntries: [FULL, 503, ACCOUNT], simulateTransaction: [FULL, 429, PAYS], sendTransaction: [turnedAway(xdr.TransactionResultResult.txInsufficientBalance())] };
    await expect(pay()).rejects.toMatchObject({ code: "NoXlm" });
    expect(asked).toEqual({ getLedgerEntries: 3, simulateTransaction: 3, sendTransaction: 1 });
  });
  it("busy for ever: five more times in eight seconds, then in our words, and nothing is sent", async () => {
    for (const full of [FULL, no("preflight queue full; retry later"), 504, { error: { code: -32004, message: "too slow" } }]) {
      [asked, waited] = [{}, []];
      says = { getLedgerEntries: [ACCOUNT], simulateTransaction: [full] };
      await expect(pay()).rejects.toMatchObject({ code: "Busy", message: BUSY });
      expect(asked).toEqual({ getLedgerEntries: 1, simulateTransaction: 6 });
      expect(waited.filter((ms) => [500, 1000, 1500, 2000].includes(ms))).toEqual([500, 1000, 1500, 2000]);
    }
    expect(BUSY_WAITS.reduce((a, b) => a + b)).toBe(8000);
  });
  it("a server that needs long to say that it is busy isn't asked five more times", async () => {
    says = { getLedgerEntries: [ACCOUNT], simulateTransaction: [FULL] };
    const c = await usdc(), now = Date.now, clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 6000 * (asked.simulateTransaction ?? 0));
    await expect(c.networkFee("transfer", args)).rejects.toMatchObject({ message: BUSY });
    clock.mockRestore();
    expect(asked.simulateTransaction).toBe(2);
  });
  it("a busy account question never reads \"Account not found\"", async () => {
    says = { getLedgerEntries: [FULL] };
    await expect(pay()).rejects.toMatchObject({ message: BUSY });
    expect(asked).toEqual({ getLedgerEntries: 6 });
    asked = {};
    says = { getLedgerEntries: [NOBODY] };
    await expect(pay()).rejects.toThrow(`Account not found: ${me.publicKey()}`);
    expect(asked).toEqual({ getLedgerEntries: 1 });
  });
  it("a refusal is an answer: asked once, also when it is number 503 and its log says \"retry later\"", async () => {
    const errors = { 16: "Slippage", 503: "SlugTaken" };
    for (const [text, message] of [
      ["HostError: Error(Contract, #16)", "The price moved. Check the new quote and try again."],
      ['HostError: Error(Contract, #503)\n\nEvent log (newest first):\n   0: data:["retry later", 429, 50300000]', "That coin name is taken."],
    ] as const) {
      asked = {};
      says = { getLedgerEntries: [ACCOUNT], simulateTransaction: [no(text)] };
      await expect(pay(errors)).rejects.toMatchObject({ message });
      expect(asked).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
    }
  });
  it("cost, reads and calls that a server of ours pays for have the same patience", async () => {
    const c = await usdc();
    says = { getLedgerEntries: [ACCOUNT], simulateTransaction: [FULL, 502, SEVEN, FULL, SEVEN] };
    expect((await c.cost("balance", { id: me.publicKey() })).ok).toBe(true);
    expect(await c.read("balance", { id: me.publicKey() })).toBe(7n);
    expect(asked.simulateTransaction).toBe(5);
    asked = {};
    says = { getLedgerEntries: [ACCOUNT], simulateTransaction: [no("preflight queue full")] };
    await expect(landSoroban(net, { payer: me, op: Operation.invokeContractFunction({ contract: token, function: "x", args: [] }) })).rejects.toBeInstanceOf(BusyError);
    expect(asked).toEqual({ getLedgerEntries: 1, simulateTransaction: 6 });
  });
  it("Horizon too, for an account before a classic payment", async () => {
    says = { horizon: [503, 429, 504, 502, 503, 503, 503] };
    await expect(askAgain(() => horizonFor(net).loadAccount(me.publicKey()))).rejects.toMatchObject({ message: BUSY });
    expect(asked).toEqual({ horizon: 6 });
  });
});

it("busy when it is sent: the very same signed transaction again, and never \"try again\"", async () => {
  says = { getLedgerEntries: [ACCOUNT], simulateTransaction: [PAYS], sendTransaction: [FULL] };
  const e = await pay().catch((e: unknown) => e);
  expect(e).toMatchObject({ code: "StillPending" });
  expect((e as Error).message).toMatch(/It may still land: check it on the explorer before trying again/);
  expect([sent.length, new Set(sent).size, asked.simulateTransaction]).toEqual([5, 1, 1]);
});

it("only a server's code, its status or its words mean busy, never a number in a text", () => {
  for (const e of [FULL.error, { code: -32004 }, "preflight queue full", new Error("Retry later"), { response: { status: 429 } }, new Error("Service Unavailable")]) expect(isBusy(e), JSON.stringify(e)).toBe(true);
  for (const e of ["HostError: Error(Contract, #503)", { code: -32000, message: "HostError: Error(Contract, #503)" }, "it costs 429 XLM", new Error("sold 503 of 504"), { code: 503, message: "x" }, { code: -32603, message: "internal" }, { response: { status: 500 } }, undefined, null]) expect(isBusy(e), JSON.stringify(e)).toBe(false);
  expect(explain(new Error("sold 503 of 504"), {}).message).toBe("sold 503 of 504");
  expect(explain("HostError: Error(WasmVm, InvalidAction) data:[503]", {}).message).toMatch(/^HostError/);
  expect(new PatientServer(TESTNET.rpcUrl).waits).toBe(BUSY_WAITS);
});
