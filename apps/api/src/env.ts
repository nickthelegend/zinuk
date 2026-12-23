/**
 * Server configuration. The Anthropic key is read from the environment or
 * ~/.config/grokbot/anthropic.env (ANTHROPIC_API_KEY) and never logged. The
 * fee sponsor is a testnet account kept in .secrets/sponsor.json (gitignored),
 * created and friendbot-funded on first start.
 */
import "./names.js";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { friendbot } from "@zinuk/sdk";

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const DATA = process.env.ZINUK_DATA ?? join(ROOT, "apps/api/data");

/**
 * A clean clone has no apps/api/data (gitignored), so the coins the e2e runs
 * launched would point at media this API never stored. fixtures/api-seed holds
 * the off-chain half: Zinuk's own labelled sample clips with their posters and
 * captions, and what the end-to-end runs recorded (a TEST FILE photo and clip,
 * comments and threads, each signed by the wallet that wrote it). Media files
 * are named by the sha256 each coin stores on chain. Copied only into the default
 * data dir; a data dir from an older clone gets the posts it is missing.
 */
export const SEED = join(ROOT, "fixtures/api-seed");
if (!process.env.ZINUK_DATA && existsSync(SEED)) {
  cpSync(SEED, DATA, { recursive: true, force: false });
  const read = (dir: string) => JSON.parse(readFileSync(join(dir, "moments.json"), "utf8")) as { id: string; createdAt: string; coin: string | null }[];
  // A sample keeps its id when it gets a new coin, so the seed's row counts.
  const seed = read(SEED);
  const have = read(DATA).filter((m) => !seed.some((s) => s.id === m.id && s.coin !== m.coin));
  const missing = seed.filter((m) => !have.some((x) => x.id === m.id));
  if (missing.length) writeFileSync(join(DATA, "moments.json"), JSON.stringify([...have, ...missing].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), null, 1));
}
/** ZINUK_API_PORT is the one the web app's /api proxy also reads; PORT is kept for hosts that set it. */
export const PORT = Number(process.env.ZINUK_API_PORT || process.env.PORT || 8787);
export const MODEL = process.env.ZINUK_MODEL ?? "claude-haiku-5-5";
const ENV_FILE = process.env.ZINUK_ANTHROPIC_ENV ?? join(homedir(), ".config/grokbot/anthropic.env");

export function anthropicKey(): string | null {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (!existsSync(ENV_FILE)) return null;
  const m = /^\s*(?:export\s+)?ANTHROPIC_API_KEY=(.+)$/m.exec(readFileSync(ENV_FILE, "utf8"));
  return m ? m[1].trim().replace(/^['"]|['"]$/g, "") : null;
}

let sponsor: Keypair | null = null;
let making: Promise<Keypair> | null = null;
/** The sponsor if there is one yet. Never waits on testnet. */
export const sponsorNow = () => sponsor;
/** The sponsor account, made on first use. If Friendbot is down this fails, and the next call tries again. */
export function sponsorKey(): Promise<Keypair> {
  making ??= makeSponsor().catch((e) => {
    making = null;
    throw e;
  });
  return making;
}
async function makeSponsor(): Promise<Keypair> {
  const file = join(ROOT, ".secrets/sponsor.json");
  if (process.env.ZINUK_SPONSOR_SECRET) {
    sponsor = Keypair.fromSecret(process.env.ZINUK_SPONSOR_SECRET);
  } else if (existsSync(file)) {
    sponsor = Keypair.fromSecret(JSON.parse(readFileSync(file, "utf8")).secret);
  } else {
    const kp = Keypair.random();
    await friendbot(kp.publicKey());
    mkdirSync(join(ROOT, ".secrets"), { recursive: true });
    writeFileSync(file, JSON.stringify({ public: kp.publicKey(), secret: kp.secret() }), { mode: 0o600 });
    sponsor = kp;
  }
  return sponsor;
}
