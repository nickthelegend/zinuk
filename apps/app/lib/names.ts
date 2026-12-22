import { sampleAccount } from "@juno/sdk";
import { shortAddress as shortAccount } from "./chain";

/**
 * Display names for Stellar accounts.
 *
 * A Stellar account is a G… (or C…) strkey with no name service behind it in
 * Juno, so a handle is the shortened key, the same everywhere it appears.
 * Nothing is invented: no generated nicknames. The accounts Juno runs as
 * samples say so instead, so nobody takes them for users.
 */

export function rememberName(_wallet: string, _name: string) {}

export function shortAddress(wallet: string): string {
  const s = sampleAccount(wallet);
  return s ? `${s.name} (Juno sample)` : shortAccount(wallet);
}

/** For lists, where the name repeats: "Duck · sample". */
export function listName(wallet: string): string {
  const s = sampleAccount(wallet);
  return s ? `${s.name} · sample` : shortAccount(wallet);
}

export function useName(wallet: string | null | undefined): string | null {
  return wallet ? shortAddress(wallet) : null;
}

export function useHandle(wallet: string | null | undefined): string {
  if (!wallet) return "";
  return shortAddress(wallet);
}
