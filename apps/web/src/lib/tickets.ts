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
