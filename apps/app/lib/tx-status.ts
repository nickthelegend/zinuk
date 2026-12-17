/**
 * Follow a transaction until Horizon has it, and say whether it worked.
 *
 * Soroban RPC already reported the transaction included before this runs;
 * this asks Horizon testnet too (`/transactions/<hash>`), the same record a
 * judge opens, and only calls it confirmed when Horizon says `successful`.
 * Resolves with null on success or the failure text; rejects when Horizon
 * has not seen the hash within `timeoutMs`.
 */
import { HORIZON_URL } from "./chain";

export async function confirmTx(hash: string, timeoutMs = 60_000): Promise<string | null> {
  const started = Date.now();
  let attempt = 0;
  let lastProblem = "";
  while (Date.now() - started < timeoutMs) {
    attempt += 1;
    try {
      const response = await fetch(`${HORIZON_URL}/transactions/${hash}`);
      if (response.status === 200) {
        const body = (await response.json()) as { successful?: boolean; result_xdr?: string };
        return body.successful ? null : `Horizon reports transaction ${hash.slice(0, 8)}… failed.`;
      }
      lastProblem = `Horizon HTTP ${response.status}`;
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(3000, 600 * attempt)));
  }
  throw new Error(`Horizon has not seen ${hash.slice(0, 8)}… yet (${lastProblem}).`);
}
