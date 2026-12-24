import { bidOf, coinView, getRaise, position, revealPrivate, windows, type Signer } from "@zinuk/sdk";
import { Buffer } from "buffer";
import { openBid } from "./bell";
import { savedBids } from "./data";
import { savedTickets } from "./tickets";

/** One sealed bid of yours: where it lives, when it may be opened, and how. Times are the ledger's, in seconds. */
export interface Sealed {
  path: string;
  window: () => Promise<{ from: number; until: number }>;
  state: () => Promise<"none" | "sealed" | "open">;
  /** `null` when somebody else has opened it in the meantime. */
  send: (signer: Signer) => Promise<unknown>;
}
/** Every bid whose secret this browser keeps, the newest first. */
export function sealedOf(me: string): Sealed[] {
  const bids = savedBids().filter((b) => b.bidder === me).map((b): Sealed => ({
    path: `/app/coin/${b.coin}`,
    window: async () => {
      const w = windows(await coinView(b.coin));
      return { from: w.commitEnds, until: w.revealEnds };
    },
    state: async () => {
      const on = await bidOf(b.coin, me);
      return !on ? "none" : on.revealed ? "open" : "sealed";
    },
    send: (signer) => openBid(signer, b),
  }));
  const tickets = savedTickets().filter((t) => t.investor === me).map((t): Sealed => ({
    path: `/app/launch/${t.id}`,
    window: async () => {
      const r = await getRaise(t.id);
      if (!r) return { from: 0, until: 0 };
      return { from: Number(r.params.private_end), until: Number(r.params.public_start) };
    },
    state: async () => {
      const p = await position(t.id, me);
      return !p.commitment ? "none" : p.private_amount ? "open" : "sealed";
    },
    send: (signer) => revealPrivate(signer, t.id, me, BigInt(t.amount), Buffer.from(t.salt, "hex")),
  }));
  return [...bids.reverse(), ...tickets.reverse()];
}

/**
 * Opens what is due. Call it every few seconds; it looks each bid up once and
 * then only watches the clock. `here` is the page you are on: a coin's or a
 * raise's own page opens its bid itself and shows it.
 */
export class Opener {
  private seen = new Map<string, { from: number; until: number }>();
  private through = new Set<string>();
  private at = new Set<string>();
  constructor(private say: (what: "open" | "again", path: string) => void) {}
  async look(jobs: Sealed[], signer: Signer, here: string, now: number) {
    await Promise.all(jobs.map((job) => this.one(job, signer, here, now)));
  }
  private async one(job: Sealed, signer: Signer, here: string, now: number) {
    if (job.path === here || this.through.has(job.path) || this.at.has(job.path)) return;
    this.at.add(job.path);
    try {
      const w = this.seen.get(job.path) ?? (await job.window());
      this.seen.set(job.path, w);
      if (now >= w.until) return void this.through.add(job.path);
      if (now < w.from) return;
      if ((await job.state()) === "sealed") {
        if ((await job.send(signer)) !== null) this.say("open", job.path);
      }
      this.through.add(job.path);
    } catch {
      // Testnet didn't answer, or the ledger's clock is behind ours: the next look tries again.
      if (this.seen.has(job.path) && now >= this.seen.get(job.path)!.from + 12) this.say("again", job.path);
    } finally {
      this.at.delete(job.path);
    }
  }
}
