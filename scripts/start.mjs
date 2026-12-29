/**
 * One command for the whole app on Stellar testnet: `pnpm start`.
 *
 * Starts the API and the web app on free ports, waits until both answer, then
 * prints the address. No keys needed: accounts are made on testnet as needed.
 * With ZINUK_PHONE=1 it also builds the phone app, which isn't released, and
 * serves it at /mobile. Ctrl-C stops everything it started.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// Zinuk was called Juno until Dec 23 2026: settings under their old names still count.
for (const [name, value] of Object.entries(process.env)) if (name.startsWith("JUNO_")) process.env[`ZINUK_${name.slice(5)}`] ??= value;

const root = fileURLToPath(new URL("../", import.meta.url));
const say = (s = "") => process.stdout.write(`${s}\n`);
const die = (s) => {
  process.stderr.write(`\n${s}\n`);
  stop(1);
};
const [major] = process.versions.node.split(".").map(Number);
// Nothing runs yet, so there is nothing to stop: say what is missing and leave.
const missing = major < 22 ? `Zinuk needs Node 22 or newer. This is ${process.version}.`
  : !existsSync(join(root, "node_modules")) ? "Setup required: run `pnpm install` first." : "";
if (missing) {
  process.stderr.write(`\n${missing}\n`);
  process.exit(1);
}

/** The first free port at or after `from`, checked the way a browser will reach it. */
const canListen = (port, host) => new Promise((ok) => {
  const s = createServer();
  s.once("error", (e) => ok(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT"));
  s.listen(port, host, () => s.close(() => ok(true)));
});
async function freePort(from) {
  for (let p = from; p < from + 200; p++) if ((await canListen(p, "127.0.0.1")) && (await canListen(p, "::1")) && (await canListen(p, "0.0.0.0"))) return p;
  throw new Error(`no free port between ${from} and ${from + 200}`);
}

const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  // Each child leads its own process group, so this reaches what it started too.
  for (const c of children) if (c.exitCode === null && c.pid) try { process.kill(-c.pid, "SIGTERM"); } catch { /* already gone */ }
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGINT", () => { say("\nStopping Zinuk."); stop(0); });
process.on("SIGTERM", () => stop(0));

function run(name, cwd, cmd, args, env, { quiet = false, needed = true } = {}) {
  const c = spawn(cmd, args, { cwd: join(root, cwd), env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let tail = "";
  const hear = (b) => {
    const t = b.toString();
    tail = (tail + t).slice(-3000);
    if (!quiet) for (const l of t.split("\n")) if (l.trim()) say(`  ${name}  ${l.trimEnd()}`);
  };
  c.stdout.on("data", hear);
  c.stderr.on("data", hear);
  c.on("error", (e) => needed && die(`${name} did not start: ${e.message}`));
  c.on("exit", (code) => { if (!stopping && needed) die(`${name} stopped (exit ${code}).\n${tail}`); });
  children.push(c);
  return c;
}
async function answers(url, secs) {
  const end = Date.now() + secs * 1000;
  while (Date.now() < end && !stopping) {
    if (await fetch(url).then((r) => r.ok, () => false)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

const apiPort = await freePort(Number(process.env.ZINUK_API_PORT ?? 8790));
const webPort = await freePort(Number(process.env.ZINUK_WEB_PORT ?? 5190));
const phoneBuilt = () => existsSync(join(root, "apps/app/dist/index.html"));
const phone = process.env.ZINUK_PHONE === "1";
const buildPhone = phone && !phoneBuilt();
const env = { ZINUK_API_PORT: String(apiPort), ZINUK_WEB_PORT: String(webPort), ...(buildPhone ? { ZINUK_PHONE_BUILDING: "1" } : {}) };

say("Starting Zinuk on Stellar testnet…");
run("api", "apps/api", process.execPath, ["--conditions=source", "--import", "tsx", "src/server.ts"], env);
run("web", "apps/web", process.execPath, ["node_modules/vite/bin/vite.js", "--strictPort"], env, { quiet: true });
const web = `http://localhost:${webPort}`;
if (!(await answers(`${web}/`, 60)) || !(await answers(`${web}/api/moments`, 60))) die("Zinuk did not answer within a minute. The lines above say why.");

say(`
  Zinuk is running

    First page   ${web}
    The app      ${web}/app${phone ? `\n    Phone app    ${web}/mobile/${buildPhone ? "   (building now, usually under a minute)" : ""}` : ""}

  Ctrl-C stops it.
`);

if (buildPhone) {
  // Low priority: the web app and the API come first.
  const c = run("phone", "apps/app", "nice", ["-n", "15", "pnpm", "run", "export:web"], { CI: "1" }, { quiet: true, needed: false });
  c.on("exit", (code) => !stopping && say(code === 0 && phoneBuilt() ? `  Phone app ready: ${web}/mobile/` : "  The phone app did not build. Try `pnpm --filter @zinuk/app export:web` to see why; the web app is not affected."));
}
