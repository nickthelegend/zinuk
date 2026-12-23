/**
 * A Bluesky record names the server it lives on, so whoever writes the record
 * chooses the address this API asks. It may only be a public one: https, on
 * the usual port, never inside our own network, with a time and a size limit.
 */
import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Refusal } from "./guard.js";

// Two lists: one list would also test an IPv4 address as the IPv6 form of itself, and find it in ::/3.
const v4 = new BlockList();
const v6 = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) v4.addSubnet(net, bits, "ipv4");
// Only 2000::/3 is public. In it, 2002::/16 and 64:ff9b::/96 carry an IPv4 address inside and Teredo tunnels one.
for (const [net, bits] of [["::", 3], ["4000::", 2], ["8000::", 1], ["2002::", 16], ["2001::", 32]] as const) v6.addSubnet(net, bits, "ipv6");
export const isPublic = (ip: string) => {
  const v = isIP(ip);
  return v === 4 ? !v4.check(ip, "ipv4") : v === 6 ? !v6.check(ip, "ipv6") : false;
};

const refuse = () => new Refusal(400, "That Bluesky account is on a server this copy can't reach.");
/** Checked where the connection is made, so a name can't answer with one address now and another one a moment later. */
const publicLookup: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err, "", 0);
    if (!found.length || !found.every((a) => isPublic(a.address))) return done(refuse(), "", 0);
    if (options.all) return done(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });
};

export function askOutside(address: string, ms = 10_000, most = 2 * 1048576): Promise<Response> {
  const u = new URL(address);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password || (isIP(host) && !isPublic(host))) return Promise.reject(refuse());
  return new Promise((ok, no) => {
    // Redirects are not followed: the next address would be the other server's choice too.
    const req = request(u, { lookup: publicLookup, signal: AbortSignal.timeout(ms), headers: { accept: "application/vnd.ipld.car, application/json" } }, (res) => {
      const parts: Buffer[] = [];
      let n = 0;
      res.on("data", (b: Buffer) => {
        n += b.length;
        if (n > most) return req.destroy(new Refusal(400, "That Bluesky record is too big."));
        parts.push(b);
      });
      res.on("end", () => ok(new Response(res.statusCode === 204 ? null : Buffer.concat(parts), { status: res.statusCode ?? 502 })));
      res.on("error", no);
    });
    req.on("error", (e) => no(e instanceof Refusal ? e : e.name === "AbortError" || e.name === "TimeoutError" ? new Refusal(504, "That Bluesky server didn't answer in time.") : e));
    req.end();
  });
}
