import { shortAddress as shortAccount } from "./chain";

/**
 * Display names for Stellar accounts.
 *
 * A Stellar account is a G… (or C…) strkey with no name service behind it in
 * Juno, so a handle is the shortened key, the same everywhere it appears.
 * Nothing is invented: no generated nicknames.
 */

export function rememberName(_wallet: string, _name: string) {}

export function shortAddress(wallet: string): string {
  return shortAccount(wallet);
}

export function useName(wallet: string | null | undefined): string | null {
  return wallet ? shortAddress(wallet) : null;
}

export function useHandle(wallet: string | null | undefined): string {
  if (!wallet) return "";
  return shortAddress(wallet);
}
