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
  /** Comes back once there is test USDC to bid with, and makes the wallet or buys some first if there isn't. Throws when that fails. */
  ready: (usdc?: number) => Promise<void>;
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

  // One at a time: whoever asks while it runs waits for the same one.
  const running = useRef<Promise<void> | null>(null);
  const fund = useCallback((old: Keypair | null) => {
    running.current ??= (async () => {
      setError(null);
      try {
        const k = old ?? Keypair.random();
        if (!old || !(await readBalances(k.publicKey())).exists) {
          setCreating("Asking friendbot for test XLM…");
          await friendbot(k.publicKey());
        }
        if (!old) {
          localStorage.setItem(KEY, JSON.stringify({ secret: k.secret(), created: new Date().toISOString(), network: "testnet" }));
          setKp(k);
        }
        setCreating("Buying test USDC with 25 XLM on the DEX…");
        await buyUsdc(k, "25");
        setBal(await readBalances(k.publicKey()));
      } catch (e) {
        const m = `${old ? "Could not get test USDC" : "Wallet setup stopped"}: ${(e as Error).message}`;
        setError(m);
        throw new Error(m);
      } finally {
        setCreating(null);
        running.current = null;
      }
    })();
    return running.current;
  }, []);
  // These two leave their failure in `error`, where the page shows it.
  const create = useCallback(() => fund(null).catch(() => undefined), [fund]);
  const topUp = useCallback(async () => { if (kp) await fund(kp).catch(() => undefined); }, [kp, fund]);
  const ready = useCallback(async (usdc = 1) => {
    if (running.current) return running.current;
    if (kp && Number((await readBalances(kp.publicKey())).usdc || 0) >= usdc) return;
    return fund(kp);
  }, [kp, fund]);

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
  // Not for opening a bid: the one who was quicker there is our server, with that very bid.
  const onAgain = useCallback((call: string) => { if (call !== "reveal") setLine({ text: "Others were quicker. Sending it again.", at: Date.now() }); }, []);

  const forget = useCallback(() => {
    localStorage.removeItem(KEY);
    setKp(null);
    setBal(null);
  }, []);

  const value = useMemo<WalletCtx>(
    () => ({ address: kp?.publicKey() ?? null, keypair: kp, signer: kp ? { ...keypairSigner(kp), onFee, onAgain } : null, balances: bal, creating, error, create, topUp, ready, refresh, forget }),
    [kp, bal, creating, error, create, topUp, ready, refresh, forget, onFee, onAgain],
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
