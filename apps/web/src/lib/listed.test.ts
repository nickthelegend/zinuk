import { describe, expect, it } from "vitest";
import { SAMPLES, joinFeed, type CoinView, type StoredMoment } from "@zinuk/sdk";
import { isListed } from "./listed";

const CLIP = "07".repeat(32);
const post = (id: string, coin: string | null, waiting?: boolean): StoredMoment => ({ id, mediaHash: CLIP, coin, author: "G1", ticker: "LILY", waiting });
const coin = (id: string, slug = "LILY", creator = "G1") => ({ id, meta: { slug, media_hash: Buffer.from(CLIP, "hex") }, state: { creator } }) as unknown as CoinView;
/** The coins that a browser lists, given the posts on the server and the launches on chain. */
const lists = (posts: StoredMoment[], coins: CoinView[], posted: string[] = []) => joinFeed(posts, coins).filter((x) => isListed(x, posted)).map((x) => x.coin?.id ?? x.moment!.id);
const OURS = SAMPLES.accounts[0]!.address;

describe("whose lists show a clip", () => {
  it("leaves a post out until somebody has looked at it", () => {
    expect(lists([post("a", "C1", true)], [coin("C1")])).toEqual([]);
    expect(lists([post("a", "C1")], [coin("C1")])).toEqual(["C1"]);
    expect(lists([post("a", null, true), post("b", null)], [])).toEqual(["b"]);
  });
  it("shows it in the browser that posted it, and only that one", () => {
    expect(lists([post("a", "C1", true)], [coin("C1")], ["b", "a"])).toEqual(["C1"]);
    expect(lists([post("a", "C1", true)], [coin("C1")], ["b"])).toEqual([]);
  });
  it("lists our samples and practice launches at once, and our samples while the server is down", () => {
    const ours = [coin("C1", "LILY", OURS), coin("C2", "LILY-7K2", OURS)];
    expect(lists([post("s", "C1")], ours)).toEqual(["C1", "C2"]);
    expect(lists([], ours)).toEqual(["C1", "C2"]);
  });
  it("lists the visitor's own coin while the server is down", () => {
    expect(lists([], [coin("C1"), coin("C2")], ["a", "C2"])).toEqual(["C2"]);
  });
  it("leaves out a coin made without our server, whatever clip and ticker it took", () => {
    const sample = post("s", "C1");
    // With a sample's clip, with a practice ticker or a test's, and with a clip that no post here has.
    for (const slug of ["SCAM", "ABC-234", "E2E123456"]) {
      expect(lists([sample], [coin("C9", slug), coin("C1", "LILY", OURS)])).toEqual(["C1"]);
      expect(lists([], [coin("C9", slug)])).toEqual([]);
    }
    // Nor behind a post of the same clip that has no coin yet.
    expect(lists([post("b", null)], [coin("C9", "SCAM")])).toEqual([]);
  });
  it("never lends a waiting post's words to a practice launch", () => {
    const [practice] = joinFeed([post("theirs", null, true), post("s", "C1")], [coin("C2", "LILY-7K2", OURS)]);
    expect(practice!.moment!.id).toBe("s");
  });
});
