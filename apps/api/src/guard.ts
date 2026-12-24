/**
 * What keeps a public copy standing: who a visitor is, and how much one
 * visitor, and everybody together, may use of what costs us XLM, disk or AI.
 */
import "./names.js";
import type { IncomingMessage } from "node:http";
import { isIPv6 } from "node:net";

/**
 * The address a request is counted under. Behind a proxy every socket is the
 * proxy's, so ZINUK_PROXY_HEADER names the header it overwrites (Traefik:
 * x-real-ip). Unset, the header is ignored, because anybody can send one.
 * An IPv6 home gets a whole /64, so that is what counts as one visitor.
 */
export function visitor(req: IncomingMessage, header = process.env.ZINUK_PROXY_HEADER): string {
  const named = header ? req.headers[header.toLowerCase()] : undefined;
  const ip = (typeof named === "string" && named.trim()) || req.socket.remoteAddress || "?";
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1]!;
  return isIPv6(ip) ? prefix64(ip) : ip;
}
function prefix64(ip: string): string {
  const [head = "", tail] = ip.split("%")[0]!.split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const all = tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all.slice(0, 4).map((x) => parseInt(x || "0", 16).toString(16)).join(":") + "::/64";
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A plain "no" with its HTTP status: 429 too often, 413 too big, 507 no room. */
export class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** So many an hour for each visitor, so many a day for everybody. */
export class Limit {
  private seen = new Map<string, { n: number; until: number }>();
  private today = { n: 0, until: 0 };
  constructor(private readonly what: string, private readonly each: number, private readonly all: number) {}

  take(who: string, now = Date.now()) {
    if (this.today.until <= now) this.today = { n: 0, until: now + DAY };
    if (this.today.n >= this.all) throw new Refusal(429, `This copy has used up today's ${this.what}. Try again tomorrow.`);
    let v = this.seen.get(who);
    if (!v || v.until <= now) {
      if (this.seen.size > 5000) for (const [k, x] of this.seen) if (x.until <= now) this.seen.delete(k);
      this.seen.set(who, (v = { n: 0, until: now + HOUR }));
    }
    if (v.n >= this.each) throw new Refusal(429, `That's ${this.each} ${this.what} in an hour. Try again in ${Math.max(1, Math.ceil((v.until - now) / 60_000))} min.`);
    v.n++;
    this.today.n++;
  }
}

/** Per visitor and hour, and per day in all. */
export const limits = {
  sponsored: new Limit("sponsored transactions", 40, 1500),
  claims: new Limit("Bluesky claims", 10, 200),
  launches: new Limit("practice launches", 20, 600),
  uploads: new Limit("uploads", 10, 300),
  posts: new Limit("posts", 20, 400),
  words: new Limit("AI texts", 5, 100),
  questions: new Limit("questions", 30, 300),
  bids: new Limit("sealed bids", 60, 3000),
  stops: new Limit("sample startups", 10, 300),
};
