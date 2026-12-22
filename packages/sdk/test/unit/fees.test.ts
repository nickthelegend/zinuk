import { describe, expect, it } from "vitest";
import { Account, Keypair, Networks, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { FEE_MARGIN, FeeOverLimit, INCLUSION_FEE, MAX_FEE, feeRanOutIn, feeRefusal, feeText, overLimit, tooDear, withMargin } from "../../src/fees.js";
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
  it("never declares more than the fee field holds, and refuses a call that needs more", () => {
    const nearLimit = withMargin(MAX_FEE - 5n * XLM);
    expect(nearLimit + INCLUSION_FEE).toBeLessThanOrEqual(MAX_FEE);
    expect(nearLimit).toBeGreaterThanOrEqual(MAX_FEE - 5n * XLM);
    expect(() => withMargin(MAX_FEE)).toThrow(FeeOverLimit);
    expect(() => withMargin(500n * XLM)).toThrow("Testnet storage costs too much right now. Nothing was sent. Try again later.");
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

describe("saying it before the form", () => {
  it("is too dear only when no transaction could pay for it", async () => {
    const fee = async (simulated: bigint) => ({ call: "create", simulated, most: withMargin(simulated) });
    expect(await tooDear(() => fee(1_206_000_000n))).toBe(false);
    expect(await tooDear(() => fee(MAX_FEE + 1n))).toBe(true);
    await expect(tooDear(async () => { throw new Error("socket hang up"); })).rejects.toThrow("socket hang up");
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
