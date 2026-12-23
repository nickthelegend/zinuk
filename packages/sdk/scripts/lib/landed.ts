/** What a landed transaction asked the network for, beside what one transaction may (testnet and mainnet, Dec 23 2026). */
import { rpcFor } from "../../src/submit.js";
import { TESTNET } from "../../src/index.js";

export const LIMITS = { instructions: 400_000_000, entries: 400, written: 200, writtenBytes: 132_096, eventBytes: 16_384, transactionBytes: 132_096 };
export type Landed = { tx: string; ledger: number } & Record<keyof typeof LIMITS, number>;

export async function landed(hash: string): Promise<Landed> {
  const t = await rpcFor(TESTNET).getTransaction(hash);
  if (t.status !== "SUCCESS") throw new Error(`${hash} is ${t.status}`);
  const env = t.envelopeXdr as unknown as { type: string; toXDR(): Uint8Array; v1: { tx: { ext: unknown } }; feeBump: { tx: { innerTx: { v1: { tx: { ext: unknown } } } } } };
  const ext = env.type === "envelopeTypeTxFeeBump" ? env.feeBump.tx.innerTx.v1.tx.ext : env.v1.tx.ext;
  const { resources: r } = (JSON.parse(JSON.stringify(ext, (_, v) => (typeof v === "bigint" ? Number(v) : v))) as { v1: { resources: { footprint: { read_only: unknown[]; read_write: unknown[] }; instructions: number; write_bytes: number } } }).v1;
  const events = (t.events?.contractEventsXdr ?? []).flat() as unknown as { toXDR(): Uint8Array }[];
  return {
    tx: hash,
    ledger: t.ledger,
    instructions: Number(r.instructions),
    entries: r.footprint.read_only.length + r.footprint.read_write.length,
    written: r.footprint.read_write.length,
    writtenBytes: Number(r.write_bytes),
    eventBytes: events.reduce((n, e) => n + e.toXDR().length, 0),
    transactionBytes: env.toXDR().length,
  };
}
export const inWords = (l: Landed) =>
  `${(l.instructions / 1e6).toFixed(0)} of 400 million instructions, ${l.entries} of 400 entries, ${l.written} of 200 written, ${(l.writtenBytes / 1000).toFixed(1)} of 132.1 KB written, ${(l.eventBytes / 1000).toFixed(1)} of 16.4 KB of events`;
