import { describe, expect, it } from "vitest";
import { explain, wordsOf } from "../../src/errors.js";
import { askAgain } from "../../src/submit.js";

describe("an error from an RPC node", () => {
  it("is a plain object, and still reads as words", () => {
    expect(wordsOf({ code: -32603, message: "could not get ledger" })).toBe("could not get ledger");
    expect(explain({ code: -32603, message: "could not get ledger" }, {}).message).toBe("could not get ledger");
    expect(wordsOf({ odd: 1 })).toBe('{"odd":1}');
  });
});

describe("askAgain", () => {
  it("asks again while a node stumbles, and gives the answer", async () => {
    let n = 0;
    const got = await askAgain(async () => {
      if (++n === 1) throw { code: -32603, message: "internal" };
      if (n === 2) throw new Error("Account not found: G…");
      return "here";
    }, 1);
    expect([got, n]).toEqual(["here", 3]);
  });
  it("gives up after four tries, and at once when the answer is no", async () => {
    let n = 0;
    await expect(askAgain(async () => { n++; throw { message: "internal" }; }, 1)).rejects.toEqual({ message: "internal" });
    expect(n).toBe(4);
    n = 0;
    await expect(askAgain(async () => { n++; throw new Error("bad request"); }, 1)).rejects.toThrow("bad request");
    expect(n).toBe(1);
  });
});
