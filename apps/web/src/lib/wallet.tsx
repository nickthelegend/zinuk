/**
 * The Zinuk wallet: a Stellar testnet account whose key stays in this browser
 * (localStorage). Creating one asks friendbot for test XLM, then buys test
 * USDC with XLM on the testnet DEX (a real path payment). It holds no real
 * money and the UI says so wherever it shows the wallet.
 *
 * Every contract call shows its simulated network cost before this key signs:
 * a sheet to approve from 1 XLM up, one line for the small ones.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import { balances as readBalances, buyUsdc, FeeDeclined, feeText, friendbot, keypairSigner, type Balances, type NetworkFee, type Signer } from "@zinuk/sdk";
import { FeeLine, FeeSheet } from "../components/fee";

const KEY = "juno.wallet.v1";

export interface WalletCtx {
  address: string | null;
  keypair: Keypair | null;
  signer: Signer | null;
  balances: Balances | null;
  creating: string | null;
  error: string | null;
  create: () => Promise<void>;
  /** Buys more test USDC on the DEX, asking friendbot for XLM first if the account is out. */
  topUp: () => Promise<void>;
  refresh: () => Promise<void>;
  forget: () => void;
}

/** From here up the cost is a decision, so it is asked about. */
const ASK_FROM = 10_000_000n;

const Ctx = createContext<WalletCtx | null>(null);

function load(): Keypair | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return s?.secret ? Keypair.fromSecret(s.secret) : null;
  } catch {
    return null;
  }
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [kp, setKp] = useState<Keypair | null>(() => load());
  const [bal, setBal] = useState<Balances | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** The last failed balance read. The next good one clears it, and only it. */
  const readError = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    if (!kp) return;
    try {
      setBal(await readBalances(kp.publicKey()));
      setError((now) => (now === readError.current ? null : now));
      readError.current = null;
    } catch (e) {
      const m = `Could not read your balance: ${(e as Error).message}. Trying again.`;
      readError.current = m;
      setError((now) => now ?? m);
    }
  }, [kp]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  const create = useCallback(async () => {
    setError(null);
    const next = Keypair.random();
    try {
      setCreating("Asking friendbot for test XLM…");
      await friendbot(next.publicKey());
      localStorage.setItem(KEY, JSON.stringify({ secret: next.secret(), created: new Date().toISOString(), network: "testnet" }));
      setKp(next);
      setCreating("Buying test USDC with 25 XLM on the DEX…");
      await buyUsdc(next, "25");
      setBal(await readBalances(next.publicKey()));
    } catch (e) {
      setError(`Wallet setup stopped: ${(e as Error).message}`);
    } finally {
      setCreating(null);
    }
  }, []);

  const topUp = useCallback(async () => {
    if (!kp) return;
    setError(null);
    try {
      setCreating("Buying test USDC with 25 XLM on the DEX…");
      const b = await readBalances(kp.publicKey());
      if (!b.exists) await friendbot(kp.publicKey());
      await buyUsdc(kp, "25");
      setBal(await readBalances(kp.publicKey()));
    } catch (e) {
      setError(`Could not get test USDC: ${(e as Error).message}`);
    } finally {
      setCreating(null);
    }
  }, [kp]);

  // The cost of the call being sent: `ask` waits for an answer, `line` just says it.
  const [ask, setAsk] = useState<{ fee: NetworkFee; answer: (ok: boolean) => void } | null>(null);
  const [line, setLine] = useState<{ text: string; at: number } | null>(null);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 5_000);
    return () => clearTimeout(t);
  }, [line]);
  const onFee = useCallback(async (fee: NetworkFee) => {
    // An envelope opens by itself after bidding closes. Waiting for an answer there could cost its owner the bid.
    if (fee.simulated < ASK_FROM || fee.call === "reveal") return setLine({ text: `Network cost: ${feeText(fee.simulated)}`, at: Date.now() });
    const ok = await new Promise<boolean>((answer) => setAsk({ fee, answer }));
    setAsk(null);
    if (!ok) throw new FeeDeclined();
  }, []);

  const forget = useCallback(() => {
    localStorage.removeItem(KEY);
    setKp(null);
    setBal(null);
  }, []);

  const value = useMemo<WalletCtx>(
    () => ({ address: kp?.publicKey() ?? null, keypair: kp, signer: kp ? { ...keypairSigner(kp), onFee } : null, balances: bal, creating, error, create, topUp, refresh, forget }),
    [kp, bal, creating, error, create, topUp, refresh, forget, onFee],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      <FeeLine text={line?.text ?? null} />
      <FeeSheet fee={ask?.fee ?? null} onAnswer={(ok) => ask?.answer(ok)} />
    </Ctx.Provider>
  );
}

export function useWallet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
}
