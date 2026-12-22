import { describe, expect, it } from "vitest";
import http from "node:http";
import { Account, Asset, FeeBumpTransaction, Keypair, Networks, Operation, SorobanDataBuilder, Transaction, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { hashesOf, payWith } from "../../src/fee-bump.js";
import { FEE_MARGIN, FeeOverLimit, INCLUSION_FEE, MAX_FEE, Refused, feeRanOutIn, feeRefusal, feeText, overLimit, sendSoroban, withMargin } from "../../src/fees.js";
import { explain } from "../../src/errors.js";

const XLM = 10_000_000n;
/** A real result as the network encodes it: one failed Soroban operation. */
const failedWith = (r: xdr.InvokeHostFunctionResult) =>
  xdr.TransactionResult.fromXDR(
    new xdr.TransactionResult({
      feeCharged: 100n,
      result: xdr.TransactionResultResult.txFailed([xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(r))]),
      ext: xdr.TransactionResultExt.v0(),
    }).toXDR("base64"),
    "base64",
  );

describe("network fees", () => {
  it("sets a flat margin aside, whatever the call costs", () => {
    expect(withMargin(1_000n)).toBe(1_000n + FEE_MARGIN);
    expect(withMargin(48n * XLM)).toBe(48n * XLM + FEE_MARGIN);
  });
  it("covers one 20% rent step on a coin launch at Dec 22's price", () => {
    const launch = 515n * (XLM / 10n);
    expect(withMargin(launch)).toBeGreaterThan((launch * 120n) / 100n);
  });
  it("keeps the whole margin past the fee field, because a fee bump holds it", () => {
    expect(withMargin(MAX_FEE - 5n * XLM)).toBe(MAX_FEE + 15n * XLM);
    expect(withMargin(500n * XLM)).toBe(520n * XLM);
  });
  it("for a signer that can't sign a fee bump, never declares more than the fee field holds", () => {
    const nearLimit = withMargin(MAX_FEE - 5n * XLM, FEE_MARGIN, false);
    expect(nearLimit + INCLUSION_FEE).toBeLessThanOrEqual(MAX_FEE);
    expect(nearLimit).toBeGreaterThanOrEqual(MAX_FEE - 5n * XLM);
    expect(() => withMargin(MAX_FEE, FEE_MARGIN, false)).toThrow(FeeOverLimit);
    expect(() => withMargin(500n * XLM, FEE_MARGIN, false)).toThrow("Testnet storage costs too much right now. Nothing was sent. Try again later.");
  });
  it("puts the Stellar SDK's own refusal of an oversized fee into the same words", () => {
    let thrown: unknown;
    try {
      new TransactionBuilder(new Account(Keypair.random().publicKey(), "1"), { fee: "9000000000", networkPassphrase: Networks.TESTNET }).addOperation(Operation.bumpSequence({ bumpTo: "5" })).setTimeout(60).build();
    } catch (e) {
      thrown = e;
    }
    expect(overLimit(thrown)).toBeInstanceOf(FeeOverLimit);
    expect(overLimit(new Error("socket hang up"))).toBeNull();
  });
  it("tells a refundable fee that ran out from every other failure", () => {
    expect(feeRanOutIn(failedWith(xdr.InvokeHostFunctionResult.invokeHostFunctionInsufficientRefundableFee()))).toBe(true);
    expect(feeRanOutIn(failedWith(xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped()))).toBe(false);
    expect(feeRanOutIn(failedWith(xdr.InvokeHostFunctionResult.invokeHostFunctionResourceLimitExceeded()))).toBe(false);
  });
  it("explains a refusal about money, and leaves the others alone", () => {
    expect(feeRefusal("tx_insufficient_balance")?.message).toBe("Not enough XLM for the network cost. Nothing was sent.");
    expect(feeRefusal("txInsufficientBalance")?.message).toBe("Not enough XLM for the network cost. Nothing was sent.");
    expect(feeRefusal("txInsufficientFee")?.message).toMatch(/crowded/);
    expect(feeRefusal("txBadAuth")).toBeNull();
  });
  it("writes fees the way people read them", () => {
    expect(feeText(481_300_000n)).toBe("48.1 XLM");
    expect(feeText(41_780_000n)).toBe("4.18 XLM");
    expect(feeText(12_345n)).toBe("under 0.01 XLM");
  });
});

describe("fees past 429 XLM", () => {
  const payer = Keypair.random();
  const call = () =>
    new TransactionBuilder(new Account(payer.publicKey(), "0"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.createStellarAssetContract({ asset: Asset.native() }))
      .setTimeout(60)
      .build();
  const sim = () =>
    ({ _parsed: true, id: "1", latestLedger: 1, events: [], minResourceFee: "1", transactionData: new SorobanDataBuilder(), result: { auth: [], retval: xdr.ScVal.scvVoid() } }) as rpc.Api.SimulateTransactionSuccessResponse;
  const signed = (t: Transaction | FeeBumpTransaction) => t.signatures.length === 1 && payer.verify(t.hash(), t.signatures[0]!.signature);

  it("just under: a normal transaction that offers all its fee field holds", () => {
    const t = payWith(payer, call(), sim(), Number(MAX_FEE) - 100);
    expect(t).toBeInstanceOf(Transaction);
    expect(BigInt(t.fee)).toBe(MAX_FEE);
    expect(signed(t)).toBe(true);
  });
  it("one stroop over: the same call inside a fee bump, both signed by the payer", () => {
    const t = payWith(payer, call(), sim(), Number(MAX_FEE) - 99) as FeeBumpTransaction;
    expect(t).toBeInstanceOf(FeeBumpTransaction);
    expect(BigInt(t.fee)).toBeGreaterThan(MAX_FEE);
    expect(t.innerTransaction.fee).toBe("0");
    expect([signed(t), signed(t.innerTransaction)]).toEqual([true, true]);
    expect(new Set(hashesOf(t)).size).toBe(2);
  });
  it("reads a refundable fee that ran out inside a fee bump too", () => {
    const inside = (code: number) => {
      const b = Buffer.alloc(80); // fee, txFEE_BUMP_INNER_FAILED, the inner hash, then the inner result
      b.writeBigInt64BE(7_000_000_000n, 0);
      b.writeInt32BE(-13, 8);
      [-1, 1, 0, 24, code, 0].forEach((n, i) => b.writeInt32BE(n, 52 + 4 * i));
      return xdr.TransactionResult.fromXDR(b);
    };
    expect(feeRanOutIn(inside(-5))).toBe(true);
    expect(feeRanOutIn(inside(-2))).toBe(false);
  });
  it("names the network's reason when it turns a transaction away", async () => {
    let result = xdr.TransactionResultResult.txBadSeq();
    // A server on this machine that answers as an RPC node does.
    const srv = http.createServer((req, res) => {
      let b = "";
      req.on("data", (d) => (b += d)).on("end", () => {
        const errorResultXdr = new xdr.TransactionResult({ feeCharged: 100n, result, ext: xdr.TransactionResultExt.v0() }).toXDR("base64");
        res.setHeader("content-type", "application/json").end(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(b).id, result: { status: "ERROR", hash: "00", latestLedger: 1, latestLedgerCloseTime: "1", errorResultXdr } }));
      });
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    try {
      const server = new rpc.Server(`http://127.0.0.1:${(srv.address() as { port: number }).port}`, { allowHttp: true });
      const say = () => sendSoroban(server, payWith(payer, call(), sim(), 1000)).catch((e) => e);
      const stale = await say();
      expect(stale).toBeInstanceOf(Refused);
      expect(stale.code).toBe("tx_bad_seq");
      result = xdr.TransactionResultResult.txInsufficientBalance();
      expect(feeRefusal((await say()).code)?.code).toBe("NoXlm");
    } finally {
      srv.close();
    }
  });
});

describe("when testnet is down", () => {
  it("says so in one sentence, and keeps the raw reason underneath", () => {
    for (const raw of ["Request failed with status code 503", "fetch failed", "Failed to fetch", "Network Error", "connect ECONNREFUSED 1.2.3.4:443"]) {
      const e = explain(new Error(raw), {});
      expect(e.message).toBe("Stellar testnet isn't answering right now. Try again in a minute.");
      expect((e.cause as Error).message).toBe(raw);
    }
  });
  it("leaves contract errors and everything else as they were", () => {
    expect(explain("HostError: Error(Contract, #503)", { 503: "SlugTaken" }).message).toBe("That coin name is taken.");
    expect(explain(new Error("something new"), {}).message).toBe("something new");
  });
});
