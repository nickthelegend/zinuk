/** What the page checks about a raise because the contract can't. */
import { describe, expect, it } from "vitest";
import { issuerProblems, supplyOf } from "../../src/raise-check.js";

const locked = { signers: [{ weight: 0 }], flags: { auth_required: false, auth_revocable: true }, subentry_count: 0 };

describe("the account behind a raise's token", () => {
  it("passes when it is locked and its token can be frozen", () => {
    expect(issuerProblems(locked)).toEqual([]);
  });
  it("fails while any signer could still mint", () => {
    expect(issuerProblems({ ...locked, signers: [{ weight: 0 }, { weight: 1 }] })).toEqual([expect.stringContaining("isn't locked")]);
  });
  it("fails when the token can't be frozen, or needs an approval nobody can give", () => {
    expect(issuerProblems({ ...locked, flags: { auth_required: false, auth_revocable: false } })).toEqual([expect.stringContaining("can't be frozen")]);
    expect(issuerProblems({ ...locked, flags: { auth_required: true, auth_revocable: true } })).toEqual([expect.stringContaining("approval")]);
  });
  it("fails while it still has an open offer, because that makes tokens without a signature", () => {
    expect(issuerProblems({ ...locked, subentry_count: 1 })).toEqual([expect.stringContaining("left something open")]);
  });
});

describe("how many of a token there are", () => {
  it("counts every place it can lie in, so none is a hiding place", () => {
    expect(
      supplyOf({
        balances: { authorized: "1.0000000", authorized_to_maintain_liabilities: "0.0000001", unauthorized: "95.0000000" },
        claimable_balances_amount: "2.0000000", liquidity_pools_amount: "3.0000000", contracts_amount: "4.0000000",
      }),
    ).toBe(1_050_000_001n);
  });
});
