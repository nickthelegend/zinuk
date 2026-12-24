/**
 * Testnet's public servers sometimes don't answer. What was asked for then is
 * neither missing nor empty, so no page may say so: pages stay as they are,
 * one line says why (`Quiet` in components/ui.tsx), and useAsync asks again.
 */
import { useSyncExternalStore } from "react";

const SILENT = /failed to fetch|load failed|networkerror|network error|fetch failed|status code (429|5\d\d)|timeout of \d+|timed out|did not answer the event read|err_network|econn/i;
/** What the SDK says after it has asked for eight seconds. A page that only reads goes on asking; a press shows the sentence as it is. */
export const BUSY = "Testnet is busy. Try again in a moment.";
export const isSilent = (message: string) => message === BUSY || SILENT.test(message);
export const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** A failed request in words. What Zinuk or the network said in words of its own stays. */
export const plain = (message: string) => (message === BUSY || !isSilent(message) ? message : offline() ? "You're offline." : "Stellar testnet isn't answering. Try again in a minute.");

const waiting = new Set<object>();
const listeners = new Set<() => void>();
export function setWaiting(who: object, is: boolean) {
  if (waiting.has(who) === is) return;
  if (is) waiting.add(who);
  else waiting.delete(who);
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** True while something on the page still waits for testnet. */
export const useWaiting = () => useSyncExternalStore(subscribe, () => waiting.size > 0);
