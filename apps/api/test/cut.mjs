/**
 * Cuts this process off Stellar's RPC server for as long as the file CUT_WHILE
 * exists: open connections are dropped and new ones refused, like a network that
 * is gone. Everything else goes on as usual. Loaded only by the bell's test.
 */
import { existsSync } from "node:fs";
import net from "node:net";

const away = () => existsSync(process.env.CUT_WHILE), lines = new Set();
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
