/**
 * Zinuk's event index: every coin the factory launched and every auction,
 * trade, transfer and burn those coins emitted, read from Soroban RPC
 * getEvents (an auction's winners from the coin's bid book) and kept on disk so history outlives the RPC's 7-day window.
 * A clone made later starts from fixtures/api-seed/events.json, the same index
 * as this repo recorded it, and any coin missing from both is listed from the
 * factory's own storage (without a launch transaction, which only an event has).
 * Each row carries the ledger, close time and transaction hash it came from.
 * Nothing is computed or invented here: a failed read is an error.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { TESTNET, allCoins, bidBook, coinViews, factory } from "@zinuk/sdk";
import { DATA, SEED } from "./env.js";

export type EventKind = "launch" | "commit" | "reveal" | "settle" | "auction" | "buy" | "sell" | "redeem" | "transfer" | "burn";

export interface IndexedEvent {
  id: string;
  coin: string;
  kind: EventKind;
  who?: string;
  to?: string;
  quantity?: string;
  value?: string;
  supply?: string;
  floorVault?: string;
  escrow?: string;
  amount?: string;
  maxPrice?: string;
  clearingPrice?: string;
  sold?: number;
  revealed?: number;
  bids?: number;
  index?: number;
  ledger: number;
  at: string;
  txHash: string;
}

export interface IndexedCoin {
  id: string;
  slug: string;
  creator: string;
  index: number;
  /** Null when only the factory's storage knows the coin. */
  launchTx: string | null;
  launchedAt: string;
  ledger: number;
}

export interface IndexFile {
  /** Whose coins these are. An index of an earlier factory is left aside. */
  factory: string;
  cursor: number;
  coins: IndexedCoin[];
  events: IndexedEvent[];
}

const FILE = () => join(DATA, "events.json");
const server = () => new rpc.Server(TESTNET.rpcUrl);

let state: IndexFile | null = null;
let latestLedger = 0;
let lastSync = 0;
let running: Promise<void> | null = null;

function load(): IndexFile {
  if (state) return state;
  const read = (f: string): IndexFile => {
    const kept = existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as IndexFile) : null;
    return kept?.factory === TESTNET.factory ? kept : { factory: TESTNET.factory, cursor: 0, coins: [], events: [] };
  };
  state = merge(read(FILE()), read(join(SEED, "events.json")));
  return state;
}

/** Joins two indexes. Events are chain facts keyed by id, so the union is safe. */
export function merge(a: IndexFile, b: IndexFile): IndexFile {
  const coins = new Map([...b.coins, ...a.coins].map((c) => [c.id, c]));
  const events = new Map([...b.events, ...a.events].map((e) => [e.id, e]));
  return {
    factory: a.factory,
    cursor: Math.max(a.cursor, b.cursor),
    coins: [...coins.values()].sort((x, y) => x.index - y.index),
    events: [...events.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)),
  };
}

function persist() {
  const f = FILE();
  writeFileSync(f + ".part", JSON.stringify(state));
  renameSync(f + ".part", f);
}

const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v));
const sym = (v: xdr.ScVal | undefined) => {
  try {
    return v ? String(scValToNative(v)) : "";
  } catch {
    return "";
  }
};

/** RPC getEvents scans at most ~10k ledgers per call, so walk the range in windows and page each by cursor. */
async function fetchAll(filters: rpc.Api.EventFilter[], start: number, end: number): Promise<rpc.Api.EventResponse[]> {
  const s = server();
  const out: rpc.Api.EventResponse[] = [];
  const limit = 1000;
  const WINDOW = 9_000;
  for (let from = start; from <= end; from += WINDOW) {
    const to = Math.min(end, from + WINDOW - 1);
    let page = await s.getEvents({ filters, startLedger: from, endLedger: to + 1, limit });
    for (;;) {
      out.push(...page.events.filter((e) => e.ledger >= from && e.ledger <= to));
      if (page.events.length < limit) break;
      page = await s.getEvents({ filters, cursor: page.cursor, limit });
      if (page.events.length && page.events[0].ledger > to) break;
    }
  }
  return out;
}

function decode(e: rpc.Api.EventResponse, coin: string): IndexedEvent | null {
  const t = e.topic;
  const head = sym(t[0]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let v: any;
  try {
    v = scValToNative(e.value);
  } catch {
    return null;
  }
  const base = { id: e.id, coin, ledger: e.ledger, at: new Date(e.ledgerClosedAt).toISOString(), txHash: e.txHash };
  if (head === "juno") {
    const sub = sym(t[1]);
    if (sub === "commit") return { ...base, kind: "commit", who: sym(t[2]), index: Number(v.index), escrow: str(v.escrow) };
    if (sub === "reveal") return { ...base, kind: "reveal", who: sym(t[2]), amount: str(v.amount), maxPrice: str(v.max_price) };
    if (sub === "settle")
      return { ...base, kind: "settle", clearingPrice: str(v.clearing_price), sold: Number(v.sold), revealed: Number(v.revealed), bids: Number(v.bids) };
    if (sub === "trade") {
      const kind = sym(t[2]);
      if (!["auction", "buy", "sell", "redeem"].includes(kind)) return null;
      return { ...base, kind: kind as EventKind, who: sym(t[3]), quantity: str(v.quantity), value: str(v.value), supply: str(v.supply), floorVault: str(v.floor_vault) };
    }
    return null;
  }
  if (head === "transfer") return { ...base, kind: "transfer", who: sym(t[1]), to: sym(t[2]), amount: str(typeof v === "object" && v && "amount" in v ? v.amount : v) };
  if (head === "burn") return { ...base, kind: "burn", who: sym(t[1]), amount: str(typeof v === "object" && v && "amount" in v ? v.amount : v) };
  return null;
}

/** Settling writes one event for the whole auction. Who won how much is in the coin's own bid book. */
async function winners(settled: IndexedEvent): Promise<IndexedEvent[]> {
  const { id, clearingPrice, sold, revealed, bids = 0, kind, ...at } = settled;
  if (!sold) return [];
  const book = await bidBook({ id: settled.coin, state: { bids } });
  return book
    .filter((b) => b.allocated > 0)
    .map((b, i) => ({ ...at, id: `${id}-${String(i).padStart(3, "0")}`, kind: "auction", who: b.bidder, quantity: String(b.allocated), value: String(BigInt(b.allocated) * BigInt(clearingPrice!)) }));
}

async function syncOnce() {
  const st = load();
  const s = server();
  const health = await s.getHealth();
  const latest = health.latestLedger;
  const oldest = (health as unknown as { oldestLedger?: number }).oldestLedger ?? latest - 100_000;
  latestLedger = latest;
  const start = Math.max(st.cursor + 1, oldest + 2, TESTNET.factoryLedger);
  if (start > latest) return;
  // 1. New coins from the factory.
  const launches = await fetchAll([{ type: "contract", contractIds: [TESTNET.factory] }], start, latest);
  for (const e of launches) {
    if (sym(e.topic[0]) !== "juno" || sym(e.topic[1]) !== "launch") continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const v: any = scValToNative(e.value);
    const id = String(v.coin);
    if (st.coins.some((c) => c.id === id)) continue;
    st.coins.push({ id, slug: String(v.slug), creator: sym(e.topic[2]), index: Number(v.index), launchTx: e.txHash, launchedAt: new Date(e.ledgerClosedAt).toISOString(), ledger: e.ledger });
    st.events.push({ id: e.id, coin: id, kind: "launch", who: sym(e.topic[2]), ledger: e.ledger, at: new Date(e.ledgerClosedAt).toISOString(), txHash: e.txHash });
  }
  // 2. Coins whose launch is older than the RPC keeps and in no index file.
  if ((await (await factory()).read<number>("count")) > st.coins.length) {
    const known = new Set(st.coins.map((c) => c.id));
    const list = await allCoins();
    const missing = list.map((c, i) => ({ ...c, index: list.length - 1 - i })).filter((c) => !known.has(c.coin));
    const views = await coinViews(missing.map((c) => c.coin));
    for (const c of missing) {
      const v = views.get(c.coin);
      if (v) st.coins.push({ id: c.coin, slug: c.slug, creator: v.state.creator, index: c.index, launchTx: null, launchedAt: new Date(Number(v.state.opened_at) * 1000).toISOString(), ledger: 0 });
    }
  }
  // 3. Every coin's own events: 5 ids per filter, 5 filters per request.
  const ids = st.coins.map((c) => c.id);
  const seen = new Set(st.events.map((e) => e.id));
  for (let i = 0; i < ids.length; i += 25) {
    const group = ids.slice(i, i + 25);
    const filters: rpc.Api.EventFilter[] = [];
    for (let j = 0; j < group.length; j += 5) filters.push({ type: "contract", contractIds: group.slice(j, j + 5) });
    const events = await fetchAll(filters, start, latest);
    for (const e of events) {
      const coin = typeof e.contractId === "string" ? e.contractId : e.contractId?.contractId();
      if (!coin || !ids.includes(coin) || seen.has(e.id)) continue;
      const d = decode(e, coin);
      if (d) {
        st.events.push(d);
        seen.add(e.id);
        if (d.kind === "settle") st.events.push(...(await winners(d)));
      }
    }
  }
  st.events.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  st.cursor = latest;
  persist();
}

/** Syncs at most every 4 s; concurrent callers share one sync. */
export async function sync(force = false): Promise<void> {
  if (running) return running;
  if (!force && Date.now() - lastSync < 4000) return;
  running = syncOnce()
    .then(() => {
      lastSync = Date.now();
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** The coins of today's factory, as far as the index has read. */
export const knownCoins = () => new Set(load().coins.map((c) => c.id));

export async function market(coin?: string) {
  await sync();
  const st = load();
  return {
    syncedLedger: st.cursor,
    latestLedger,
    coins: st.coins.map(({ ledger: _l, ...c }) => c),
    events: coin ? st.events.filter((e) => e.coin === coin) : st.events,
  };
}

let packed: { tag: string; gz: Buffer } | null = null;
/** The whole list, packed once per change instead of once per visitor. The tag stays the same while nothing new happened. */
export async function marketPacked(): Promise<{ tag: string; gz: Buffer }> {
  const m = await market();
  const tag = `"${m.coins.length}-${m.events.length}-${m.events.at(-1)?.id ?? 0}"`;
  if (packed?.tag !== tag) packed = { tag, gz: gzipSync(JSON.stringify(m)) };
  return packed;
}

export function startIndexer(everyMs = 15_000) {
  const t = setInterval(() => void sync(true).catch((e) => console.error(`indexer: ${(e as Error).message.slice(0, 200)}`)), everyMs);
  t.unref();
  return t;
}
