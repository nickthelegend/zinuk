/** The drop for holders: what the coin carries of it, and what counts as one. */
import { describe, expect, it } from "vitest";
import { DROP_COINS, dropPrint, isDrop, makeDrop, MAX_MEDIA, promisedDrop, withDrop } from "../../src/index.js";

const MEDIA = `https://zinuk-stellar.vercel.app/media/${"ab".repeat(32)}.webm`;

describe("a drop for holders", () => {
  it("fits into the coin's media address and is read back from it", () => {
    const d = makeDrop("The uncut clip", "https://example.com/uncut");
    const media = withDrop(MEDIA, d);
    expect(media.length).toBeLessThan(MAX_MEDIA);
    expect(promisedDrop(media)).toBe(dropPrint(d));
    expect(new URL(media).pathname).toBe(new URL(MEDIA).pathname);
    expect(promisedDrop(MEDIA)).toBeNull();
  });
  it("shows when anything about it was changed", () => {
    const d = makeDrop("The uncut clip", "https://example.com/uncut");
    for (const other of [{ ...d, title: "The clip" }, { ...d, content: "https://example.com/other" }, { ...d, salt: "0".repeat(32) }]) expect(dropPrint(other)).not.toBe(dropPrint(d));
    // The parts can't be shifted into each other.
    expect(dropPrint({ title: "ab", content: "c", salt: d.salt })).not.toBe(dropPrint({ title: "a", content: "bc", salt: d.salt }));
  });
  it("has a new salt each time, so a short text can't be guessed from the coin", () => {
    expect(dropPrint(makeDrop("A word", "yes"))).not.toBe(dropPrint(makeDrop("A word", "yes")));
  });
  it("needs both a title and something behind it", () => {
    expect(() => makeDrop("", "x")).toThrow(/needs a title/);
    expect(() => makeDrop("x", "   ")).toThrow(/needs a title/);
    expect(() => makeDrop("x".repeat(61), "x")).toThrow();
    expect(() => makeDrop("x", "x".repeat(501))).toThrow();
    for (const no of [null, {}, { title: "a", content: "b" }, { title: "a\nb", content: "c", salt: "0".repeat(32) }, { title: "a", content: 5, salt: "0".repeat(32) }]) expect(isDrop(no)).toBe(false);
  });
  it("opens at the number the contract holds", async () => {
    const { readFileSync } = await import("node:fs");
    const lib = readFileSync(new URL("../../../../contracts/coin/src/lib.rs", import.meta.url), "utf8");
    expect(lib).toContain(`drops: b >= ${DROP_COINS}`);
  });
});
