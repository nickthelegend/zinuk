/**
 * What kind of coin or account the apps are looking at, in one place, so the
 * web app and the phone app label them the same way.
 *
 * - Test coins: launched by our end-to-end runs (names starting E2E, or media
 *   that says TEST FILE). They stay on chain; the apps list them behind a
 *   "test coins" switch.
 * - Practice openings: coins launched from "Start an opening", so one person can
 *   run an auction with Zinuk's sample bidders. Named like TOAST-7K2.
 * - Sample accounts: accounts we run. Each also carries a `juno.sample` data
 *   entry on its own Stellar account, so the label can be read from the chain.
 */
import { SAMPLES } from "./samples.js";

/** `copy`: someone posted one of our sample clips through another copy of Zinuk, so this one has the clip but not their post. */
export type CoinKind = "moment" | "practice" | "test" | "copy";

/** sha256 of the three TEST FILE media files our end-to-end runs posted. */
const TEST_MEDIA = new Set([
  "2d1534e70f85cbe73509f203df37a1353ed7cf8d35bd7b3ce59bde35e072b11c",
  "732fb538c7b4e19df19518e191a8ccab617b4e4d01af1fdd64626bd2c609c6a9",
  "abf54ff4417c895274991fdb89aee4cc8b6e25a7e8e1424594ea8b7ebd35652a",
]);
const hex = (b: Uint8Array | string) => (typeof b === "string" ? b : Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));

export function coinKind(meta: { slug: string; title?: string; media_hash?: Uint8Array | string }): CoinKind {
  if (/^E2E/i.test(meta.slug) || /^E2E\b/i.test(meta.title ?? "") || (meta.media_hash && TEST_MEDIA.has(hex(meta.media_hash)))) return "test";
  if (/^[A-Z0-9]{2,8}-[A-Z0-9]{3}$/.test(meta.slug)) return "practice";
  return "moment";
}
/**
 * Raises our end-to-end runs created name themselves as tests. Our samples say
 * so in their name too, and are listed in samples.ts: with the number given, a
 * raise that only borrows the name, or a sample run that broke off, is a test.
 */
export const isTestRaise = (name: string, id?: number) =>
  /\be2e\b|juno ui raise/i.test(name) || (id !== undefined && /\(zinuk sample\)/i.test(name) && !SAMPLES.raises.includes(id));

export const PRACTICE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** A practice coin's ticker: the moment's ticker plus three characters, e.g. TOAST-7K2. */
export function practiceSlug(ticker: string, rand: () => number = Math.random): string {
  const head = ticker.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  let tail = "";
  for (let i = 0; i < 3; i++) tail += PRACTICE_CHARS[Math.floor(rand() * PRACTICE_CHARS.length)];
  return `${head}-${tail}`;
}

export type Animal = "bunny" | "cat" | "frog" | "bear" | "fox" | "duck" | "owl" | "alien";
export interface SampleAccount {
  address: string;
  name: string;
  animal: Animal;
}
/** The accounts behind the samples in this repo, plus any the local API runs (added with `addSampleAccounts`). */
const known = new Map<string, SampleAccount>(SAMPLES.accounts.map((a) => [a.address, a]));
export function addSampleAccounts(list: SampleAccount[]) {
  for (const a of list) known.set(a.address, a);
}
export const sampleAccount = (address?: string | null): SampleAccount | null => (address ? (known.get(address) ?? null) : null);

const OTHERS: Animal[] = ["frog", "bear", "alien"];
/** The default picture for an account: a sample's own animal. Everyone else gets one no sample uses, so nobody looks like a sample. */
export function avatarOf(address: string): Animal {
  const known = sampleAccount(address)?.animal;
  if (known) return known;
  let h = 0;
  for (const ch of address || "juno") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHERS[h % OTHERS.length]!;
}

/** The data entry every sample account carries on chain. */
export const SAMPLE_DATA_KEY = "juno.sample";
export const SAMPLE_DATA_VALUE = "Sample account run by Juno, not a user";
