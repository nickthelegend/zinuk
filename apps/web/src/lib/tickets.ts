import { Buffer } from "buffer";
import { commitPrivate, sealTicket, sureOfRaise, type RaiseParams, type Signer } from "@zinuk/sdk";

/** Sealed bids in a raise's private round. Like a coin's bid, one can only be opened with its salt, and that lives here. */
export interface SavedTicket {
  id: number;
  investor: string;
  amount: string;
  salt: string;
}
const TICKETS = "juno.tickets.v1";
export const savedTickets = (): SavedTicket[] => {
  try {
    return JSON.parse(localStorage.getItem(TICKETS) ?? "[]");
  } catch {
    return [];
  }
};
export const ticketFor = (id: number, investor: string) => savedTickets().find((x) => x.id === id && x.investor === investor) ?? null;
export const saveTicket = (t: SavedTicket) => localStorage.setItem(TICKETS, JSON.stringify([...savedTickets().filter((x) => !(x.id === t.id && x.investor === t.investor)), t]));
/**
 * Pays into the private round without saying how much of it is the bid. Everyone
 * escrows the same full private cap, so the deposit says nothing about it; the
 * rest comes back at claim. The bid is written down here before anything is paid.
 */
export async function sealPrivate(signer: Signer, id: number, p: Pick<RaiseParams, "private_cap" | "private_lot">, amount: bigint) {
  const lots = (p.private_cap + p.private_lot - 1n) / p.private_lot;
  const sealed = sealTicket(signer.publicKey, amount);
  await sureOfRaise(id);
  saveTicket({ id, investor: signer.publicKey, amount: amount.toString(), salt: Buffer.from(sealed.salt).toString("hex") });
  return commitPrivate(signer, id, sealed.commitment, lots * p.private_lot);
}
