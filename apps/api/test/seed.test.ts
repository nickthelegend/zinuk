/** What a fresh clone shows: the seed in fixtures/api-seed, served by the API as it is, with nothing added by an earlier run. */
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SAMPLES } from "@zinuk/sdk";

const seed = fileURLToPath(new URL("../../../fixtures/api-seed", import.meta.url));
process.env.ZINUK_DATA = mkdtempSync(join(tmpdir(), "juno-seed-"));
cpSync(seed, process.env.ZINUK_DATA, { recursive: true });
let base = "";
let server: Server;
const get = async (path: string) => {
  const r = await fetch(base + path);
  expect(r.status, path).toBe(200);
  return (await r.json()) as any;
};

beforeAll(async () => {
  ({ server } = await import("../src/server.ts"));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

it("every sample moment is listed with its clip, poster and its author's caption post", async () => {
  const { moments } = await get("/api/moments");
  const { posts } = await get("/api/social/posts?limit=100");
  for (const { coin } of SAMPLES.coins) {
    const m = moments.find((x: any) => x.coin === coin);
    for (const file of [`/media/${m.mediaHash}.mp4`, m.poster]) {
      const r = await fetch(base + file);
      expect(r.status, file).toBe(200);
      expect((await r.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    }
    const post = posts.find((x: any) => x.coin === coin && x.author.wallet === m.author);
    expect(post.body).toBe(m.caption);
    await get(`/api/social/posts/${post.id}`);
  }
});

it("every seeded post and comment has an id, a wallet and a time", () => {
  const social = JSON.parse(readFileSync(join(seed, "social.json"), "utf8"));
  for (const x of [...social.posts, ...social.comments]) {
    expect(x.id).toMatch(/^[0-9a-f]{16}$/);
    expect(x.wallet).toMatch(/^G[A-Z2-7]{55}$/);
    expect(Number.isNaN(Date.parse(x.createdAt))).toBe(false);
  }
});
