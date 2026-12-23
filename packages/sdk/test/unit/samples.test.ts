/** The samples a clean clone shows: labelled accounts, clips that match what their coins store, and how posts join coins. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SAMPLES, addSampleAccounts, coinKind, isTestRaise, joinFeed, momentFor, practiceSlug, sampleAccount, type CoinView } from "../../src/index.js";

const root = new URL("../../../../", import.meta.url);
const json = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const file = json("deployments/samples.json") as { accounts: { address: string }[]; coins: { slug: string; coin: string; mediaHash: string; steps: { tx: string }[] }[]; raises: { id: number; name: string; steps: { tx: string }[] }[] };
const moments = json("fixtures/api-seed/moments.json") as { id: string; mediaHash: string; mime: string; poster: string; author: string; coin: string; ticker: string; note: string }[];

/** Just enough of a coin for the join: it reads the id, the media hash, the slug and the creator. */
const coinOf = (id: string, slug: string, hash: string, creator: string) => ({ id, meta: { slug, media_hash: Buffer.from(hash, "hex") }, state: { creator } }) as unknown as CoinView;

describe("sample moments", () => {
  it("the SDK's list is the one the seed scripts recorded", () => {
    expect(SAMPLES.accounts.map((a) => a.address)).toEqual(file.accounts.map((a) => a.address));
    expect(SAMPLES.coins).toEqual(file.coins.map(({ slug, coin }) => ({ slug, coin })));
    expect(SAMPLES.raises).toEqual(file.raises.map((r) => r.id));
    for (const x of [...file.coins, ...file.raises]) for (const s of x.steps) expect(s.tx).toMatch(/^[0-9a-f]{64}$/);
  });

  it("every sample's clip and poster are in the repo and hash to what its coin stores", () => {
    for (const c of file.coins) {
      const m = moments.find((x) => x.coin === c.coin)!;
      expect(m.note).toBe("Sample made by Zinuk");
      expect(sampleAccount(m.author)).not.toBeNull();
      const clip = new URL(`fixtures/api-seed/media/${c.mediaHash}.mp4`, root);
      expect(createHash("sha256").update(readFileSync(clip)).digest("hex")).toBe(c.mediaHash);
      expect(existsSync(new URL(`fixtures/api-seed${m.poster}`, root))).toBe(true);
    }
  });

  it("no sample is taken for a test coin, and test coins are never taken for moments", () => {
    for (const m of moments) expect(coinKind({ slug: m.ticker, media_hash: m.mediaHash })).toBe(m.note === "Sample made by Zinuk" ? "moment" : "test");
    for (const r of file.raises) expect(isTestRaise(r.name, r.id)).toBe(false);
    expect(isTestRaise(file.raises[0]!.name, 4_000_000)).toBe(true); // borrows a sample's name
    expect(isTestRaise("E2E test raise (not a real project)")).toBe(true);
  });
});

describe("joining posts to coins", () => {
  const [a, b] = moments;
  it("prefers the linked post, then one with the same clip", () => {
    expect(momentFor(moments, a!.coin, a!.mediaHash)?.id).toBe(a!.id);
    expect(momentFor(moments, "a practice coin", b!.mediaHash)?.mediaHash).toBe(b!.mediaHash);
    expect(momentFor(moments, "unknown", "00".repeat(32))).toBeNull();
  });

  it("labels samples and practice coins, and keeps posts that have no coin yet", () => {
    const practice = practiceSlug(a!.ticker, () => 0.5);
    const waiting = { ...b!, id: "waiting", coin: null as string | null, mediaHash: "ab".repeat(32) };
    const feed = joinFeed([{ ...a!, coin: a!.coin as string | null }, waiting], [coinOf(a!.coin, a!.ticker, a!.mediaHash, a!.author), coinOf("P", practice, a!.mediaHash, "GSOMEONE")]);
    expect(feed.map((x) => [x.coin?.id ?? null, x.moment?.id, x.kind, x.sample])).toEqual([
      [a!.coin, a!.id, "moment", true],
      ["P", a!.id, "practice", false],
      [null, "waiting", "moment", true],
    ]);
  });

  it("shows a sample once, however many people posted its clip from other copies of Zinuk", () => {
    const elsewhere = coinOf("ELSEWHERE", "PAPERBOAB6W", a!.mediaHash, "GSOMEONE");
    const mine = coinOf("MINE", "PAPERBOAN4P", a!.mediaHash, "GME");
    const feed = joinFeed([{ ...a!, id: "mine", coin: "MINE", author: "GME" }, a!], [elsewhere, mine, coinOf(a!.coin, a!.ticker, a!.mediaHash, a!.author)]);
    expect(feed.map((x) => [x.coin!.id, x.kind])).toEqual([["ELSEWHERE", "copy"], ["MINE", "moment"], [a!.coin, "moment"]]);
    const cards = feed.filter((x) => x.kind === "moment").map((x) => x.moment!.id);
    expect(new Set(cards).size).toBe(cards.length);
  });

  it("takes on the sample bidders a local API runs", () => {
    expect(sampleAccount("GHOUSE")).toBeNull();
    addSampleAccounts([{ address: "GHOUSE", name: "Owl", animal: "owl" }]);
    expect(sampleAccount("GHOUSE")?.name).toBe("Owl");
  });
});
