/**
 * Cuts this process off Stellar's RPC server for as long as the file CUT_WHILE
 * exists: open connections are dropped and new ones refused, like a network that
 * is gone. Everything else goes on as usual. Loaded only by the bell's test.
 *
 * With the word "busy" in that file the line stays, but every question a
 * transaction needs before it is signed gets what testnet says when it has no
 * room for it. What is sent still goes through.
 */
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";

const how = () => (existsSync(process.env.CUT_WHILE) ? readFileSync(process.env.CUT_WHILE, "utf8") : null);
const away = () => how() === "", lines = new Set();
const { connect } = net.Socket.prototype;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0], host = String(o?.servername || o?.host || "");
  if (!host.includes("soroban-testnet")) return connect.apply(this, args);
  if (away()) {
    process.nextTick(() => this.destroy(new Error("the line to testnet is cut")));
    return this;
  }
  lines.add(this);
  this.once("close", () => lines.delete(this));
  return connect.apply(this, args);
};
let said = false;
setInterval(() => {
  if (!away()) return void (said = false);
  if (!said) console.log("the line to testnet is cut");
  said = true;
  for (const s of lines) s.destroy(new Error("the line to testnet is cut"));
}, 100).unref();

const { fetch } = globalThis, before = /"method":"(getLedgerEntries|getLatestLedger|simulateTransaction)"/;
let turnedAway = 0;
globalThis.fetch = async (url, init) => {
  const u = String(url?.url ?? url), body = init?.body ?? (url instanceof Request ? await url.clone().text() : "");
  if (!u.includes("soroban-testnet") || how() !== "busy" || !before.test(String(body))) return fetch(url, init);
  if (++turnedAway % 10 === 1) console.log(`testnet is busy, ${turnedAway} questions turned away`);
  return Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "preflight queue full; retry later" } });
};
