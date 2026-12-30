/**
 * What a coin gives the people who hold it. The coin answers perks(holder), and
 * its last line is a drop for everybody with 25 coins or more. The founder
 * writes the drop before the launch, and the coin's media address carries its
 * fingerprint, which nobody can change afterwards. The drop itself isn't on
 * chain, where anybody could read it: Zinuk's server keeps it, asks the
 * contract about each wallet, and whoever opens it can check the fingerprint.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { coin } from "./coin.js";
import { ZinukError } from "./errors.js";

/** Fixed in the coin contract, for every coin. */
export const DROP_COINS = 25;
export const MAX_DROP_TITLE = 60, MAX_DROP = 500;

export interface Drop {
  /** Everybody reads this. */
  title: string;
  /** Text or a link, for holders only. */
  content: string;
  /** Keeps a short content from being guessed from its fingerprint. */
  salt: string;
}
export interface Perks {
  balance: bigint;
  priority: boolean;
  call_discount_bps: number;
  drops: boolean;
}

export function makeDrop(title: string, content: string): Drop {
  const d = { title: title.trim(), content: content.trim(), salt: bytesToHex(randomBytes(16)) };
  if (!isDrop(d)) throw new ZinukError("BadConfig", `A drop needs a title of up to ${MAX_DROP_TITLE} characters and a text or link of up to ${MAX_DROP}.`);
  return d;
}
export function isDrop(x: unknown): x is Drop {
  const d = x as Drop | null;
  const text = (s: unknown, most: number) => typeof s === "string" && s.length > 0 && s.length <= most && s === s.trim();
  return !!d && text(d.title, MAX_DROP_TITLE) && !/[\r\n]/.test(d.title) && text(d.content, MAX_DROP) && typeof d.salt === "string" && /^[0-9a-f]{32}$/.test(d.salt);
}
export const dropPrint = (d: Drop): string => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([d.title, d.content, d.salt]))));

const MARK = "#holders=";
/** The media address of a coin with a drop. What follows the # is never sent to a server, so the clip loads as before. */
export const withDrop = (media: string, d: Drop): string => media + MARK + dropPrint(d);
/** The fingerprint a coin carries, if its founder promised a drop. */
export const promisedDrop = (media: string): string | null => /#holders=([0-9a-f]{64})$/.exec(media)?.[1] ?? null;

/** The contract's own answer about one wallet. */
export async function perksOf(id: string, holder: string): Promise<Perks> {
  return (await coin(id)).read<Perks>("perks", { holder });
}
