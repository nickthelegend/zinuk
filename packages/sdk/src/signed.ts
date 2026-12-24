import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/** What a wallet signs for one write to Zinuk's server: the method, the path, the time in milliseconds and the hash of the body. */
export function writeMessage(method: string, pathname: string, ts: string, body: Uint8Array | string): string {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return `juno-social|${method.toUpperCase()}|${pathname}|${ts}|${bytesToHex(sha256(bytes))}`;
}
