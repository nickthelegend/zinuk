/**
 * Moment storage on the API's disk: the clip under its sha256 (the same hash
 * the coin contract stores as media_hash), a poster frame, and a JSON index.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "./env.js";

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
  tipKey: string;
  poster?: string;
}

const MEDIA = join(DATA, "media");
const INDEX = join(DATA, "moments.json");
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
export const MAX_CLIP = 60 * 1024 * 1024;

export function sha256(b: Buffer) {
  return createHash("sha256").update(b).digest("hex");
}

export function saveMedia(body: Buffer, mime: string): { hash: string; file: string } {
  const ext = EXT[mime.split(";")[0]];
  if (!ext) throw new Error(`unsupported media type ${mime}`);
  const hash = sha256(body);
  const file = `${hash}.${ext}`;
  const path = join(MEDIA, file);
  if (!existsSync(path)) {
    writeFileSync(path + ".part", body);
    renameSync(path + ".part", path);
  }
  return { hash, file };
}

export const mediaPath = (file: string) => (/^[0-9a-f]{64}\.(webm|mp4|mov|jpg|png|webp)$/.test(file) ? join(MEDIA, file) : null);

export function listMoments(): Moment[] {
  if (!existsSync(INDEX)) return [];
  return JSON.parse(readFileSync(INDEX, "utf8")) as Moment[];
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
