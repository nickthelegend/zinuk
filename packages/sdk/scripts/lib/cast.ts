/** Zinuk's five sample accounts: keys in .secrets/samples.json (gitignored), a `juno.sample` label on chain. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { SAMPLE_DATA_KEY, SAMPLE_DATA_VALUE, TESTNET, balances, buyUsdc, friendbot, keypairSigner, type Animal, type Signer } from "../../src/index.js";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));
const CAST: { name: string; animal: Animal }[] = [
  { name: "Cat", animal: "cat" }, { name: "Fox", animal: "fox" }, { name: "Bunny", animal: "bunny" }, { name: "Duck", animal: "duck" }, { name: "Owl", animal: "owl" },
];
const keyFile = join(root, ".secrets/samples.json");
let secrets: string[];
if (existsSync(keyFile)) secrets = JSON.parse(readFileSync(keyFile, "utf8")) as string[];
else {
  secrets = CAST.map(() => Keypair.random().secret());
  mkdirSync(join(root, ".secrets"), { recursive: true });
  writeFileSync(keyFile, JSON.stringify(secrets), { mode: 0o600 });
}
export const cast = CAST.map((c, i) => {
  const kp = Keypair.fromSecret(secrets[i]!);
  return { ...c, kp, address: kp.publicKey(), signer: keypairSigner(kp) as Signer };
});
export type Member = (typeof cast)[number];
export interface Step { at: string; who: string; did: string; tx: string }
interface SamplesFile {
  note: string;
  /** The contracts these belong to. */
  factory: string;
  launchpad: string;
  kol: string;
  accounts: { address: string; name: string; animal: Animal }[];
  coins: { slug: string; coin: string; title: string; author: string; mediaHash: string; clearingPrice: string; steps: Step[] }[];
  raises: { id: number; name: string; code: string; steps: Step[] }[];
  tips: Step[];
}
/** deployments/samples.json. What belongs to an earlier contract is left out: git and docs/TESTNET.md still have it. */
export function samplesFile() {
  const path = join(root, "deployments/samples.json");
  const old = JSON.parse(readFileSync(path, "utf8")) as Partial<SamplesFile>;
  const { factory, launchpad, kol } = TESTNET;
  const data: SamplesFile = {
    note: "Sample accounts, coins, raises and tips run by Zinuk on Stellar testnet. They are not users.",
    factory, launchpad, kol,
    accounts: cast.map(({ address, name, animal }) => ({ address, name, animal })),
    coins: old.factory === factory ? old.coins ?? [] : [],
    raises: old.launchpad === launchpad ? old.raises ?? [] : [],
    tips: old.kol === kol ? old.tips ?? [] : [],
  };
  return Object.assign(data, { save: () => writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`) });
}
/** One transaction at a time per account, so sequence numbers never clash. */
const tails = new Map<string, Promise<unknown>>();
export function inTurn<T>(m: Member, run: () => Promise<T>): Promise<T> {
  const next = (tails.get(m.address) ?? Promise.resolve()).then(run, run);
  tails.set(m.address, next.catch(() => undefined));
  return next;
}
/** Funds an account and writes its on-chain label. */
export async function prepare(m: Member, usdc = 20) {
  const b = await balances(m.address);
  if (!b.exists) await friendbot(m.address);
  if (Number(b.usdc ?? 0) < usdc) await buyUsdc(m.kp, "60");
  const server = new Horizon.Server(TESTNET.horizonUrl);
  const acc = await server.loadAccount(m.address);
  if ((acc.data_attr as Record<string, string>)[SAMPLE_DATA_KEY]) return;
  const tx = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: TESTNET.passphrase }).addOperation(Operation.manageData({ name: SAMPLE_DATA_KEY, value: SAMPLE_DATA_VALUE })).setTimeout(60).build();
  tx.sign(m.kp);
  await server.submitTransaction(tx);
}
