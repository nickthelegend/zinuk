/**
 * Publishes each sample moment's caption as its author's signed post, the way the
 * phone app does when a person posts, then records those posts in the seed.
 *
 *   npx tsx --conditions=source scripts/seed-captions.ts http://localhost:8790
 *
 * The sample accounts sign with their own keys and the running API checks every
 * signature. Captions only: no likes, follows or replies are made up.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cast, root } from "./lib/cast.js";

interface Post { id: string; wallet: string; body: string; parentId: string | null; coin: string | null; createdAt: string }
const api = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const seed = join(root, "fixtures/api-seed/social.json");
const social = JSON.parse(readFileSync(seed, "utf8")) as { posts: Post[] };
const moments = JSON.parse(readFileSync(join(root, "fixtures/api-seed/moments.json"), "utf8")) as { author: string; coin: string; caption: string; createdAt: string }[];

for (const m of moments) {
  const who = cast.find((c) => c.address === m.author);
  if (!who || social.posts.some((p) => p.coin === m.coin && p.wallet === m.author)) continue;
  const path = "/api/social/posts";
  const raw = JSON.stringify({ body: m.caption, coin: m.coin });
  const ts = String(Date.now());
  const message = `juno-social|POST|${path}|${ts}|${createHash("sha256").update(raw).digest("hex")}`;
  const r = await fetch(api + path, { method: "POST", headers: { "content-type": "application/json", "x-juno-wallet": who.address, "x-juno-ts": ts, "x-juno-sig": Buffer.from(who.kp.sign(Buffer.from(message))).toString("base64") }, body: raw });
  const out = (await r.json()) as { post?: { id: string; createdAt: string }; error?: string };
  if (!r.ok || !out.post) throw new Error(`${who.name}: ${r.status} ${out.error ?? ""}`);
  social.posts.push({ id: out.post.id, wallet: who.address, body: m.caption, parentId: null, coin: m.coin, createdAt: out.post.createdAt });
  console.log(`${who.name} posted "${m.caption}"`);
}
writeFileSync(seed, JSON.stringify(social));
