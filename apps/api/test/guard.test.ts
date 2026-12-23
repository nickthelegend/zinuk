/** What a stranger may use: who counts as one visitor, the limits, and uploads against a real server on a real disk. */
import { mkdtempSync, readdirSync, utimesSync } from "node:fs";
import type { IncomingMessage, Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "zinuk-guard-"));
process.env.ZINUK_DATA = dir;
process.env.ZINUK_MEDIA_MB = "30";
process.env.ZINUK_PROXY_HEADER = "x-real-ip";
const { Limit, visitor } = await import("../src/guard.ts");
const { sweepMedia } = await import("../src/store.ts");
const { askOutside, isPublic } = await import("../src/outside.ts");

const from = (remoteAddress: string, headers: Record<string, string> = {}) => ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage;

describe("who a visitor is", () => {
  it("ignores a header nobody was told to trust", () => expect(visitor(from("10.0.0.2", { "x-real-ip": "1.2.3.4" }), "")).toBe("10.0.0.2"));
  it("reads the one the proxy sets", () => expect(visitor(from("10.0.0.2", { "x-real-ip": "1.2.3.4" }))).toBe("1.2.3.4"));
  it("counts one IPv6 home as one visitor", () => {
    expect(visitor(from("2001:db8:1:2:aaaa::1"))).toBe(visitor(from("2001:0db8:1:2::9")));
    expect(visitor(from("2001:db8:1:3::1"))).not.toBe(visitor(from("2001:db8:1:2::1")));
  });
  it("sees an IPv4 address through its IPv6 form", () => expect(visitor(from("::ffff:9.8.7.6"))).toBe("9.8.7.6"));
});

describe("asking a server that a visitor names", () => {
  it("knows an inside address when it sees one", () => {
    for (const ip of ["127.0.0.1", "10.0.1.6", "172.18.0.3", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "::ffff:10.0.0.1", "fd47:5992:7aaa::6", "fe80::1", "2002:0a00:0001::1", "64:ff9b::a00:1"]) expect(isPublic(ip), ip).toBe(false);
    for (const ip of ["1.1.1.1", "104.18.2.3", "2606:4700::1111"]) expect(isPublic(ip), ip).toBe(true);
  });
  it("refuses it by address, by name, without https and on another port", async () => {
    for (const u of ["https://127.0.0.1/x", "https://[::1]/x", "https://localhost/x", "https://10-0-0-1.sslip.io/x", "http://plc.directory/x", "https://plc.directory:8443/x", "https://2130706433/x"])
      await expect(askOutside(u), u).rejects.toThrow("can't reach");
  });
  it("reads a public one", async () => expect((await askOutside("https://plc.directory/_health")).status).toBe(200));
});

describe("limits", () => {
  it("stops one visitor and lets the next one in", () => {
    const l = new Limit("uploads", 2, 10);
    l.take("a", 0), l.take("a", 0);
    expect(() => l.take("a", 60_000)).toThrow("That's 2 uploads in an hour. Try again in 59 min.");
    l.take("b", 0);
    l.take("a", 3_600_001);
  });
  it("stops everybody once the day is used up", () => {
    const l = new Limit("uploads", 5, 3);
    for (const v of ["a", "b", "c"]) l.take(v, 0);
    expect(() => l.take("d", 0)).toThrow("used up today's uploads");
    l.take("d", 86_400_001);
  });
});

describe("uploads", () => {
  let server: Server, base = "";
  const put = async (bytes: number, type: string, who: string) => {
    const r = await fetch(`${base}/api/media`, { method: "POST", headers: { "content-type": type, "x-real-ip": who }, body: Buffer.alloc(bytes, who) });
    return { status: r.status, json: (await r.json()) as { hash?: string; url?: string; bytes?: number; error?: string } };
  };
  beforeAll(async () => {
    ({ server } = await import("../src/server.ts"));
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

  it("leaves an idle connection open for the proxy's next call", async () => {
    const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
    let closed = false, got = "";
    socket.on("close", () => (closed = true)).on("data", (d) => (got += d));
    const call = () => socket.write("GET /api/house/run/none HTTP/1.1\r\nhost: x\r\n\r\n");
    call();
    await new Promise((r) => setTimeout(r, 8_000));
    expect(closed).toBe(false);
    call();
    await new Promise((r) => setTimeout(r, 300));
    expect(got.match(/HTTP\/1\.1 404/g)).toHaveLength(2);
    socket.destroy();
  }, 15_000);
  it("keeps a clip under its own hash and serves it back", async () => {
    const r = await put(300_000, "video/mp4", "1.1.1.1");
    expect(r.status).toBe(200);
    expect(r.json.url).toBe(`/media/${r.json.hash}.mp4`);
    expect((await (await fetch(base + r.json.url)).arrayBuffer()).byteLength).toBe(300_000);
    expect(readdirSync(join(dir, "media")).filter((f) => f.endsWith(".part"))).toEqual([]);
  });
  it("says so when a file is too big or empty", async () => {
    expect(await put(5 * 1048576 + 1, "image/png", "1.1.1.2")).toMatchObject({ status: 413, json: { error: "That file is over 5 MB." } });
    expect((await put(10, "image/png", "1.1.1.2")).status).toBe(400);
  });
  it("answers a range past the end instead of hanging", async () => {
    const r = await put(2_000, "video/webm", "1.1.1.3");
    expect((await fetch(base + r.json.url, { headers: { range: "bytes=5000-6000" } })).status).toBe(416);
  });
  it("stops at the total, and a day later clears what nobody posted", async () => {
    expect((await put(20 * 1048576, "video/mp4", "1.1.1.4")).status).toBe(200);
    const full = await put(20 * 1048576, "video/mp4", "1.1.1.5");
    expect(full).toMatchObject({ status: 507, json: { error: "There is no room for new clips here today. Pick a sample clip." } });
    const old = new Date(Date.now() - 2 * 86_400_000);
    for (const f of readdirSync(join(dir, "media"))) utimesSync(join(dir, "media", f), old, old);
    expect(sweepMedia()).toBe(3);
    expect((await put(20 * 1048576, "video/mp4", "1.1.1.5")).status).toBe(200);
  });
});
