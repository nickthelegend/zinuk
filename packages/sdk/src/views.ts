/**
 * Reading many coins at once.
 *
 * A coin keeps its meta, config and state in contract instance storage, so one
 * `getLedgerEntries` call returns up to 200 coins complete. Six simulated reads
 * per coin (what `coinView` does) made a page of 21 coins 126 requests, and the
 * public RPC dropped some of them. Prices are computed here with the contract's
 * own maths (curve.ts); scripts/check-contracts.ts compares both ways of reading.
 */
import { Buffer } from "buffer";
import { Address, Contract, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { coin, factory, type Bid, type CoinConfig, type CoinMeta, type CoinState, type CoinView, type Launched, type Phase } from "./coin.js";
import { floorOf, spot } from "./curve.js";
import { bytesToHex } from "./bytes.js";
import { TESTNET } from "./network.js";

/** Mirrors the contract's `phase`. A coin on the first wasm waits out the whole reveal window even when every bid is open. */
export function phaseAt(v: { state: CoinState; config: CoinConfig; wasm?: string }, nowSecs = Math.floor(Date.now() / 1000)): Phase {
  const commitEnds = Number(v.state.opened_at) + Number(v.config.commit_secs);
  if (v.state.settled) return "trading";
  if (nowSecs < commitEnds) return "bidding";
  const waits = v.wasm === TESTNET.coinWasmHashV1 || v.state.revealed < v.state.bids;
  return nowSecs < commitEnds + Number(v.config.reveal_secs) && waits ? "revealing" : "settling";
}

/** A coin's view from its contract instance (what `getLedgerEntries` returns). */
export function viewFromInstance(id: string, instance: xdr.ScContractInstance, nowSecs?: number): CoinView {
  const store = new Map<string, unknown>();
  for (const e of instance.storage ?? []) {
    const k = scValToNative(e.key) as unknown;
    if (Array.isArray(k) && k.length === 1) store.set(String(k[0]), scValToNative(e.val));
  }
  const meta = store.get("Meta") as CoinMeta | undefined;
  const config = store.get("Config") as CoinConfig | undefined;
  const state = store.get("State") as CoinState | undefined;
  if (!meta || !config || !state) throw new Error(`${id} is not a Juno coin`);
  const exe = instance.executable;
  const wasm = exe.type === "contractExecutableWasm" ? bytesToHex(exe.wasmHash.value) : undefined;
  const v = { id, meta: { ...meta, media_hash: Buffer.from(meta.media_hash) }, config, state, wasm };
  return {
    ...v,
    phase: phaseAt(v, nowSecs),
    spot: spot(state.curve_base, BigInt(config.curve_units), BigInt(state.curve_sold)),
    floor: floorOf(state.floor_vault, state.supply),
  };
}

/** Every coin asked for, 200 per request. Ids the network doesn't know, or that aren't coins, are left out. */
export async function coinViews(ids: string[]): Promise<Map<string, CoinView>> {
  const out = new Map<string, CoinView>();
  const s = new rpc.Server(TESTNET.rpcUrl);
  for (let i = 0; i < ids.length; i += 200) {
    const res = await s.getLedgerEntries(...ids.slice(i, i + 200).map((id) => new Contract(id).getFootprint()));
    for (const e of res.entries) {
      if (e.val.type !== "contractData") continue;
      const d = e.val.contractData;
      if (d.val.type !== "scvContractInstance") continue;
      const id = Address.fromScAddress(d.contract).toString();
      try {
        out.set(id, viewFromInstance(id, d.val.instance));
      } catch {
        /* a contract that isn't a coin */
      }
    }
  }
  return out;
}

/** One coin, read the same way. */
export async function coinNow(id: string): Promise<CoinView> {
  const v = (await coinViews([id])).get(id);
  if (!v) throw new Error("No Juno coin at this address on Stellar testnet.");
  return v;
}

/** One holder's balance in many coins, in one read per 200 coins. Coins they never held are left out. */
export async function coinBalances(ids: string[], holder: string): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  const s = new rpc.Server(TESTNET.rpcUrl);
  const name = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Balance"), new Address(holder).toScVal()]);
  const keys = ids.map((id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: name, durability: xdr.ContractDataDurability.persistent })));
  for (let i = 0; i < keys.length; i += 200) {
    const r = await s.getLedgerEntries(...keys.slice(i, i + 200));
    for (const e of r.entries) {
      if (e.val.type !== "contractData") continue;
      const d = e.val.contractData;
      out.set(Address.fromScAddress(d.contract).toString(), scValToNative(d.val) as bigint);
    }
  }
  return out;
}

/** Every bid of a coin's opening, in commit order. Sealed bids show amount 0. */
export async function bidBook(v: Pick<CoinView, "id" | "state" | "wasm">): Promise<Bid[]> {
  if (v.state.bids === 0) return [];
  const c = await coin(v.id);
  if (v.wasm !== TESTNET.coinWasmHashV1) return c.read<Bid[]>("book");
  const list = await Promise.all(Array.from({ length: v.state.bids }, (_, index) => c.read<Bid | undefined>("bid", { index })));
  return list.filter((b): b is Bid => !!b);
}

/** Every coin the factory ever launched, newest first, from the factory's own storage. */
export async function allCoins(): Promise<Launched[]> {
  const f = await factory();
  const count = await f.read<number>("count");
  if (count <= 50) return f.read<Launched[]>("recent", { limit: 50 });
  const older = [];
  for (let index = count - 51; index >= 0; index--) older.push(index);
  const [recent, rest] = await Promise.all([f.read<Launched[]>("recent", { limit: 50 }), launchesAt(older)]);
  return [...recent, ...rest];
}

/** Factory records by index, read as ledger entries (200 per request). */
async function launchesAt(indexes: number[]): Promise<Launched[]> {
  const s = new rpc.Server(TESTNET.rpcUrl);
  const out: { index: number; rec: Launched }[] = [];
  const f = new Contract(TESTNET.factory).address().toScAddress();
  for (let i = 0; i < indexes.length; i += 200) {
    const keys = indexes.slice(i, i + 200).map((n) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: f, key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Coin"), xdr.ScVal.scvU32(n)]), durability: xdr.ContractDataDurability.persistent })),
    );
    for (const e of (await s.getLedgerEntries(...keys)).entries) {
      if (e.val.type !== "contractData") continue;
      const k = scValToNative(e.val.contractData.key) as [string, number];
      out.push({ index: Number(k[1]), rec: scValToNative(e.val.contractData.val) as Launched });
    }
  }
  return out.sort((a, b) => b.index - a.index).map((x) => x.rec);
}
