import { describe, expect, it } from "vitest";
import { isSilent, plain } from "./quiet";

describe("a testnet that doesn't answer", () => {
  it("knows it in every browser's words, in the SDK's and in the server's", () => {
    for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "Request failed with status code 503", "Request failed with status code 429", "timeout of 20000ms exceeded", "Stellar testnet RPC did not answer the event read: fetch failed"]) {
      expect(isSilent(m), m).toBe(true);
      expect(plain(m)).toBe("Stellar testnet isn't answering. Try again in a minute.");
    }
  });
  it("keeps asking while testnet is busy, and says that after a press", () => {
    expect(isSilent("Testnet is busy. Try again in a moment.")).toBe(true);
    expect(plain("Testnet is busy. Try again in a moment.")).toBe("Testnet is busy. Try again in a moment.");
  });
  it("leaves alone what is already said in words, above all when a payment may have gone through", () => {
    for (const m of [
      "Transaction ab12 was sent but isn't in a ledger yet. It may still land: check it on the explorer before trying again.",
      "Testnet stopped answering. It may have gone through. Check before sending again.",
      "Stellar's testnet server kept timing out and the transaction never landed. Nothing was spent. Try again.",
      "Not enough XLM for the network cost. Nothing was sent.",
      "No Zinuk coin at this address on Stellar testnet.",
      "Claude isn't answering. Try again in a minute.",
      "Request failed with status code 400",
    ]) expect(plain(m)).toBe(m);
  });
});
