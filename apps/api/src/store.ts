/**
 * Moment storage on the API's disk: the clip under its sha256 (the same hash
 * the coin contract stores as media_hash), a poster frame, and a JSON index.
 */
import "./names.js";
import { createHash, randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { PRACTICE_CHARS, practiceSlug, sampleAccount } from "@zinuk/sdk";
import { DATA, SEED } from "./env.js";
import { Refusal } from "./guard.js";

export interface Moment {
  id: string;
  mediaHash: string;
  mime: string;
  bytes: number;
  seconds: number;
  dual: boolean;
  author: string;
  note: string;
  title: string;
  caption: string;
  summary: string;
  tags: string[];
  ticker: string;
  createdAt: string;
  coin: string | null;
  /** The factory that made the coin. A coin of an earlier one is no longer shown. */
  factory?: string;
  tipKey: string;
  poster?: string;
}

const MEDIA = join(DATA, "media");
const INDEX = join(DATA, "moments.json");
/** The files that were taken down, by sha256, so that the same file can't come back. `src/takedown.ts` writes it. */
const REMOVED = join(DATA, "removed.json");
/** The posts somebody has looked at, by id. `src/look.ts` writes it. */
const LOOKED = join(DATA, "looked.json");
const TAKEN_DOWN = "This clip was taken down here.";
mkdirSync(MEDIA, { recursive: true });

export const EXT: Record<string, string> = {
  "video/webm": "webm",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const MEDIA_TYPES: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([type, ext]) => [ext, type]));
const MB = 1024 * 1024;
export const MAX_CLIP = 20 * MB;
export const MAX_PICTURE = 5 * MB;
/** Everything people may put on this disk together. */
const ROOM = { bytes: Number(process.env.ZINUK_MEDIA_MB || 2048) * MB, files: 2000 };
const AT_ONCE = 2;

/** What the media folder holds, counted once and kept up to date from then on. */
let held: { bytes: number; files: number } | null = null;
function space() {
  if (held) return held;
  held = { bytes: 0, files: 0 };
  for (const f of readdirSync(MEDIA)) {
    // A half-written file from before a restart never becomes a clip.
    if (f.endsWith(".part")) rmSync(join(MEDIA, f), { force: true });
    else (held.bytes += statSync(join(MEDIA, f)).size), held.files++;
  }
  return held;
}
function roomFor(bytes: number) {
  const s = space();
  if (s.files + 1 > ROOM.files || s.bytes + bytes > ROOM.bytes) throw new Refusal(507, "There is no room for new clips here today. Pick a sample clip.");
}

const kept = new Map<string, { at: number; keys: Set<string> }>();
/** What a command wrote down. Read again when the file changes: the command runs beside the server. */
function noted(file: string): Set<string> {
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  let k = kept.get(file);
  if (k?.at !== at) kept.set(file, (k = { at, keys: new Set(at ? Object.keys(JSON.parse(readFileSync(file, "utf8")) as object) : []) }));
  return k!.keys;
}
function note(file: string, keys: string[], what: object) {
  const list = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : {};
  for (const k of keys) list[k] ??= { at: new Date().toISOString(), ...what };
  writeFileSync(file + ".part", JSON.stringify(list, null, 1));
  renameSync(file + ".part", file);
}
const takenDown = (hash: string) => noted(REMOVED).has(hash);

const seeded = existsSync(join(SEED, "moments.json")) ? (JSON.parse(readFileSync(join(SEED, "moments.json"), "utf8")) as Moment[]) : [];
const SEEDED = new Set(seeded.map((m) => m.id));
/** Our own sample clips, by their hash. Anybody may post one again. */
const OURS = new Map(seeded.filter((m) => sampleAccount(m.author)).map((m) => [m.mediaHash, m]));
/** The picture that belongs to one of our clips, whatever the post brought along. */
export const ourPoster = (hash: string) => OURS.get(hash)?.poster;
const wordsOf = (m: Moment) => JSON.stringify([m.title, m.caption, m.summary, m.tags]);
/** One of our clips under our own words, and with a ticker as the page fills it in: the sample's first letters and three characters. */
function isOurSample(m: Moment): boolean {
  const s = OURS.get(m.mediaHash);
  if (!s || wordsOf(m) !== wordsOf(s)) return false;
  return new RegExp(`^${practiceSlug(s.ticker).slice(0, -4)}[${PRACTICE_CHARS}]{3}$`).test(m.ticker);
}
/**
 * A stranger's clip waits until somebody has looked at it, and so do a
 * stranger's words on one of our clips. Whoever has the link sees the post at
 * once; other people's lists leave it out.
 */
export const isWaiting = (m: Moment) => !isOurSample(m) && !SEEDED.has(m.id) && !noted(LOOKED).has(m.id);
export const waitingPosts = () => listMoments().filter(isWaiting);
/** Somebody looked at this post: from now on everybody's lists show it. `what` is its coin's address or its id. */
export function letIn(what: string): Moment {
  const m = listMoments().find((x) => x.coin === what || x.id === what);
  if (!m) throw new Error(`Nothing here is called "${what}". Give a coin's address or a post's id.`);
  note(LOOKED, [m.id], {});
  return m;
}
const nameOfFile = (address = "") => address.split("/").pop()!;

/**
 * Takes a clip down for good: its file, its poster, its title and its words.
 * `what` is a coin's address, a post's id, or the clip's own address or sha256.
 * The coin is a contract that nobody can delete, so it stays, without them.
 */
export function takeDown(what: string, why = ""): { clip: string; posts: string[]; files: string[] } {
  const hash = /[0-9a-f]{64}/.exec(what)?.[0];
  const all = listMoments();
  const clip = hash ?? all.find((m) => m.coin === what || m.id === what)?.mediaHash;
  if (!clip) throw new Error(`Nothing here is called "${what}". Give a coin's address, a post's id or a clip's address.`);
  const posts = all.filter((m) => m.mediaHash === clip);
  const hashes = [...new Set([clip, ...posts.map((m) => nameOfFile(m.poster).split(".")[0]!)])].filter(Boolean);
  note(REMOVED, hashes, { why });
  const files = readdirSync(MEDIA).filter((f) => hashes.includes(f.split(".")[0]!));
  for (const f of files) rmSync(join(MEDIA, f), { force: true });
  return { clip, posts: posts.map((m) => m.title), files };
}

let arriving = 0;
/** Writes an upload to disk as it arrives, so its size never sits in memory. */
export async function receiveMedia(body: Readable, mime: string, declared = 0): Promise<{ hash: string; file: string; bytes: number }> {
  const type = mime.split(";")[0]!;
  const ext = EXT[type];
  if (!ext) throw new Error(`unsupported media type ${mime}`);
  const most = type.startsWith("image/") ? MAX_PICTURE : MAX_CLIP;
  const tooBig = new Refusal(413, `That file is over ${most / MB} MB.`);
  // Said before the file is sent: once the upload is cut off, the answer can no longer reach the browser.
  if (declared > most) throw tooBig;
  if (arriving >= AT_ONCE) throw new Refusal(503, "Two clips are arriving right now. Try again in a few seconds.");
  roomFor(most * (arriving + 1));
  arriving++;
  const part = join(MEDIA, `${randomBytes(8).toString("hex")}.part`);
  const sum = createHash("sha256");
  let bytes = 0;
  try {
    const count = new Transform({
      transform(chunk: Buffer, _enc, done) {
        bytes += chunk.length;
        if (bytes > most) return done(tooBig);
        sum.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(body, count, createWriteStream(part));
    if (bytes < (type.startsWith("image/") ? 200 : 1000)) throw new Refusal(400, "empty file");
    const hash = sum.digest("hex");
    if (takenDown(hash)) throw new Refusal(403, TAKEN_DOWN);
    const file = `${hash}.${ext}`;
    if (!existsSync(join(MEDIA, file))) {
      renameSync(part, join(MEDIA, file));
      space().bytes += bytes;
      space().files++;
    }
    return { hash, file, bytes };
  } finally {
    arriving--;
    rmSync(part, { force: true });
  }
}

/** Deletes uploads older than a day that no post uses. Returns how many. */
export function sweepMedia(now = Date.now()): number {
  const used = new Set(listMoments().flatMap((m) => [`${m.mediaHash}.${EXT[m.mime.split(";")[0]!]}`, m.poster?.split("/").pop() ?? ""]));
  let swept = 0;
  for (const f of readdirSync(MEDIA)) {
    if (used.has(f) || f.endsWith(".part")) continue;
    const s = statSync(join(MEDIA, f));
    if (now - s.mtimeMs < 86_400_000) continue;
    rmSync(join(MEDIA, f), { force: true });
    space().bytes -= s.size;
    space().files--;
    swept++;
  }
  return swept;
}

export function sha256(b: Buffer) {
  return createHash("sha256").update(b).digest("hex");
}

export function saveMedia(body: Buffer, mime: string): { hash: string; file: string } {
  const ext = EXT[mime.split(";")[0]];
  if (!ext) throw new Error(`unsupported media type ${mime}`);
  const hash = sha256(body);
  if (takenDown(hash)) throw new Refusal(403, TAKEN_DOWN);
  const file = `${hash}.${ext}`;
  const path = join(MEDIA, file);
  if (!existsSync(path)) {
    roomFor(body.length);
    writeFileSync(path + ".part", body);
    renameSync(path + ".part", path);
    space().bytes += body.length;
    space().files++;
  }
  return { hash, file };
}

export const mediaPath = (file: string) => (/^[0-9a-f]{64}\.(webm|mp4|mov|jpg|png|webp)$/.test(file) && !takenDown(file.slice(0, 64)) ? join(MEDIA, file) : null);

export function listMoments(): Moment[] {
  if (!existsSync(INDEX)) return [];
  return (JSON.parse(readFileSync(INDEX, "utf8")) as Moment[]).filter((m) => !takenDown(m.mediaHash));
}

function save(all: Moment[]) {
  writeFileSync(INDEX + ".part", JSON.stringify(all, null, 1));
  renameSync(INDEX + ".part", INDEX);
}

export function addMoment(m: Moment) {
  const all = listMoments();
  if (all.some((x) => x.id === m.id)) throw new Error("this clip is already posted");
  all.unshift(m);
  save(all);
}

export function updateMoment(id: string, patch: Partial<Moment>): Moment {
  const all = listMoments();
  const i = all.findIndex((m) => m.id === id);
  if (i < 0) throw new Error("no such moment");
  all[i] = { ...all[i], ...patch };
  save(all);
  return all[i];
}
