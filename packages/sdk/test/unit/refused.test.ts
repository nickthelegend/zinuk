/** Reading the reason out of a failed transaction. The events are testnet's own answers to attacks on our contracts, shortened. */
import { describe, expect, it } from "vitest";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "../../src/index.js";
import { entry, refusalIn, TOKEN_ERRORS } from "../../src/refused.js";

const COIN = "CATN4SB2SZKZBNX3GDVJHTIE37ETM3FQALK2A42OKIPGYSTOKOD23TDS";
const event = (contract_id: string | null, topic: string, error?: Record<string, number | string>) => ({
  in_successful_contract_call: false,
  event: { ext: "v0", contract_id, type: "diagnostic", body: { v0: { topics: [{ symbol: topic }, ...(error ? [{ error }] : [])], data: "void" } } },
});

describe("why a contract refused", () => {
  it("names the coin's own error", () => {
    const events = [event(null, "fn_call"), event(COIN, "error", { contract: 1 }), event(null, "host_fn_failed", { contract: 1 })];
    expect(refusalIn(events, COIN)).toEqual({ name: "CommitClosed", code: 1, by: COIN });
  });
  it("tells the token's no from ours: both count their errors from 1", () => {
    // The deposit's transfer fails inside the bid, and then the bid fails with the same number.
    const events = [event(TESTNET.usdcSac, "error", { contract: 10 }), event(COIN, "error", { contract: 10 }), event(null, "host_fn_failed", { contract: 10 })];
    expect(refusalIn(events, COIN)).toEqual({ name: "BalanceError", code: 10, by: TESTNET.usdcSac });
    expect(refusalIn([event(COIN, "error", { contract: 11 })], COIN, TOKEN_ERRORS)?.name).toBe("BalanceDeauthorizedError");
    expect(refusalIn([event(COIN, "error", { contract: 11 })], COIN)?.name).toBe("SettleWindow");
  });
  it("knows each of our contracts", () => {
    expect(refusalIn([event(TESTNET.launchpad, "error", { contract: 18 })], TESTNET.launchpad)?.name).toBe("Vetoed");
    expect(refusalIn([event(TESTNET.gifts, "error", { contract: 4 })], TESTNET.gifts)?.name).toBe("NotOpen");
    expect(refusalIn([event(TESTNET.kol, "error", { contract: 12 })], TESTNET.kol)?.name).toBe("NotBound");
    expect(refusalIn([event(TESTNET.factory, "error", { contract: 1 })], TESTNET.factory)?.name).toBe("SlugTaken");
  });
  it("says so when the network stopped the call before the contract could", () => {
    expect(refusalIn([event(COIN, "error", { auth: "invalid_action" })], COIN)).toEqual({ name: "Auth, InvalidAction", by: COIN });
    expect(refusalIn([event(TESTNET.gifts, "error", { crypto: "invalid_input" })], TESTNET.gifts)?.name).toBe("Crypto, InvalidInput");
  });
  it("never takes an attempt that broke for a refusal", () => {
    for (const mine of [{ storage: "exceeded_limit" }, { budget: "exceeded_limit" }]) expect(() => refusalIn([event(COIN, "error", mine)], COIN)).toThrow(/broke before a rule/);
    expect(refusalIn([event(null, "fn_call")], COIN)).toBeUndefined();
    expect(refusalIn(undefined, COIN)).toBeUndefined();
  });
  it("builds the key of an entry the way the contract does", () => {
    const k = entry(TESTNET.launchpad, "Voted", xdr.ScVal.scvU32(7), xdr.ScVal.scvU32(0));
    if (k.type !== "contractData") throw new Error(k.type);
    expect(JSON.parse(JSON.stringify(k.contractData.key))).toEqual({ vec: [{ symbol: "Voted" }, { u32: 7 }, { u32: 0 }] });
    expect(StrKey.isValidContract(TESTNET.launchpad)).toBe(true);
  });
});
