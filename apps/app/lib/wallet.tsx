import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as SecureStore from "expo-secure-store";
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, feeText, friendbot, keypairSigner } from "@zinuk/sdk";

import { bindSigner, type TxStep } from "./api";
import { invalidateMarkets } from "./markets";
import { feedChanged } from "./refresh";
import { describeTxError, EXPLORER_NAME, validAddress, NETWORK_NAME, shortAddress, TxError } from "./chain";
import { confirmTx } from "./tx-status";
import { SignInSheet } from "../components/SignInSheet";
import { ApproveSheet, type ApprovalRequest } from "../components/ApproveSheet";

/**
 * The wallet: a Stellar testnet account whose key stays on this device.
 *
 * Signing in makes a fresh keypair here, asks friendbot for test XLM and buys
 * test USDC with some of it on the testnet DEX (a real path payment, so the
 * first thing a new wallet does is a real trade). The secret lives in the
 * browser's storage on web and in the secure store on a phone; it never
 * leaves the device. It holds no real money and the app says so wherever it
 * shows the wallet.
 *
 * Every transaction is simulated, then shown in the approval sheet — what it
 * does, the contract and method, the USDC it can take, what the network will
 * charge — and nothing is signed until Approve is tapped. Then it is signed here, sent to Soroban RPC, and followed
 * on Horizon until Horizon reports it `successful`.
 */

export type SendProgress = {
  index: number;
  label: string;
  phase: "checking" | "signing" | "confirming" | "confirmed";
  hash?: string;
};

export type SendResult = {
  hashes: string[];
  confirmedAt: Date;
};

export type SignInBridge = {
  /** Null when sign-in can work; otherwise what is missing. */
  setup: string | null;
  /** Make a new testnet wallet on this device. Reports each step. */
  create: (onStep: (text: string) => void) => Promise<void>;
};

export type WalletState = {
  /** The Stellar account (G…), or null when signed out. */
  address: string | null;
  ready: boolean;
  signing: boolean;
  emailLogin: boolean;
  walletLogin: boolean;
  via: "device" | null;
  send: (steps: TxStep[], options?: { onProgress?: (progress: SendProgress) => void }) => Promise<SendResult>;
  connect: () => Promise<string>;
  disconnect: () => Promise<void>;
  walletName: string | null;
  offer: string | null;
  approval: ApprovalRequest | null;
  answerApproval: (approved: boolean) => void;
  hostApprovals: () => () => void;
};

const WalletContext = createContext<WalletState | null>(null);
const ONE_XLM = 10_000_000n;
const STORE_KEY = "juno-stellar-wallet";

type Player = { secret: string; created: string; network: "testnet" };

async function loadPlayer(): Promise<Player | null> {
  try {
    const raw =
      Platform.OS === "web"
        ? typeof localStorage === "undefined"
          ? null
          : localStorage.getItem(STORE_KEY)
        : await SecureStore.getItemAsync(STORE_KEY);
    return raw ? (JSON.parse(raw) as Player) : null;
  } catch {
    return null;
  }
}

async function savePlayer(player: Player | null) {
  const raw = player ? JSON.stringify(player) : null;
  if (Platform.OS === "web") {
    if (typeof localStorage === "undefined") return;
    if (raw) localStorage.setItem(STORE_KEY, raw);
    else localStorage.removeItem(STORE_KEY);
    return;
  }
  if (raw) await SecureStore.setItemAsync(STORE_KEY, raw);
  else await SecureStore.deleteItemAsync(STORE_KEY);
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [player, setPlayer] = useState<Player | null>(null);
  const [ready, setReady] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const pending = useRef<{ resolve: (address: string) => void; reject: (error: Error) => void } | null>(null);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  // A Modal screen (the trade sheet) covers the root view, so while one is open it shows the approval itself.
  const [hosts, setHosts] = useState(0);
  const hostApprovals = useCallback(() => {
    setHosts((n) => n + 1);
    return () => setHosts((n) => n - 1);
  }, []);
  const answer = useRef<((approved: boolean) => void) | null>(null);
  const answerApproval = useCallback((approved: boolean) => answer.current?.(approved), []);

  const keypair = useMemo(() => (player ? Keypair.fromSecret(player.secret) : null), [player]);
  const address = keypair?.publicKey() ?? null;

  useEffect(() => {
    bindSigner(keypair);
  }, [keypair]);

  useEffect(() => {
    let live = true;
    loadPlayer().then((saved) => {
      if (!live) return;
      setPlayer(saved);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const connect = useCallback(async () => {
    if (address) return address;
    pending.current?.reject(new Error("Sign-in replaced"));
    return new Promise<string>((resolve, reject) => {
      pending.current = { resolve, reject };
      setSigningIn(true);
    });
  }, [address]);

  const cancelSignIn = useCallback(() => {
    setSigningIn(false);
    pending.current?.reject(new TxError({ message: "Sign in to continue.", cancelled: true, reason: null }));
    pending.current = null;
  }, []);

  const bridge = useMemo<SignInBridge>(
    () => ({
      setup: null,
      create: async (onStep) => {
        const next = Keypair.random();
        onStep("Asking friendbot for test XLM…");
        await friendbot(next.publicKey());
        const saved: Player = { secret: next.secret(), created: new Date().toISOString(), network: "testnet" };
        await savePlayer(saved);
        onStep("Buying test USDC with 25 XLM on the testnet DEX…");
        try {
          await buyUsdc(next, "25");
        } catch (error) {
          // The account exists and is funded with XLM; USDC can be bought later from the profile.
          onStep(`Wallet made. Buying USDC failed: ${describeTxError(error).message}`);
        }
        setPlayer(saved);
        setSigningIn(false);
        pending.current?.resolve(next.publicKey());
        pending.current = null;
      },
    }),
    [],
  );

  const disconnect = useCallback(async () => {
    await savePlayer(null);
    setPlayer(null);
  }, []);

  const approve = useCallback(
    (step: TxStep, account: string, cost: bigint) =>
      new Promise<void>((resolve, reject) => {
        answer.current = (approved) => {
          answer.current = null;
          setApproval(null);
          if (approved) resolve();
          else reject(new TxError({ message: "", cancelled: true, reason: null }));
        };
        setApproval({
          kind: "tx",
          title: step.label,
          account,
          rows: [
            ...Object.entries(step.args).map(([label, value]) => ({ label, value })),
            ...(step.spend ? [{ label: "Takes", value: step.spend }] : []),
            { label: "Network cost", value: feeText(cost) },
            validAddress(step.receiverId)
              ? { label: "Contract", value: `${shortAddress(step.receiverId)} · ${step.methodName}` }
              : { label: "Where", value: step.receiverId },
          ],
        });
      }),
    [],
  );

  const send = useCallback<WalletState["send"]>(
    async (steps, options = {}) => {
      if (!keypair) throw new TxError({ message: "Sign in to continue.", cancelled: false, reason: null });
      if (steps.length === 0) throw new TxError({ message: "Nothing to send.", cancelled: false, reason: null });
      const progress = options.onProgress ?? (() => undefined);
      const account = keypair.publicKey();
      setSigning(true);
      const hashes: string[] = [];
      try {
        for (const [index, s] of steps.entries()) {
          progress({ index, label: s.label, phase: "checking" });
          // What has been agreed to so far. A cost well above it is asked about again.
          let agreed: bigint | null = null;
          const ask = async (cost: bigint) => {
            if (agreed !== null && cost <= agreed + ONE_XLM) return;
            await approve(s, account, cost);
            agreed = cost;
            progress({ index, label: s.label, phase: "signing" });
          };
          let hash: string;
          try {
            if (s.fee) await ask(await s.fee());
            hash = await s.run({ ...keypairSigner(keypair), onFee: (fee) => ask(fee.simulated) });
          } catch (error) {
            throw new TxError(describeTxError(error));
          }
          progress({ index, label: s.label, phase: "confirming", hash });
          const failure = await confirmTx(hash).catch((error: unknown) => {
            throw new TxError({ message: `${error instanceof Error ? error.message : String(error)} Check it on ${EXPLORER_NAME}.`, cancelled: false, reason: null });
          });
          if (failure) throw new TxError({ message: failure, cancelled: false, reason: null });
          hashes.push(hash);
          progress({ index, label: s.label, phase: "confirmed", hash });
        }
        return { hashes, confirmedAt: new Date() };
      } catch (error) {
        if (error instanceof TxError) throw error;
        throw new TxError({ message: `${describeTxError(error).message} Check your account on ${EXPLORER_NAME} before trying again.`, cancelled: false, reason: null });
      } finally {
        if (hashes.length) {
          invalidateMarkets();
          feedChanged();
        }
        setSigning(false);
      }
    },
    [keypair, approve],
  );

  const value = useMemo<WalletState>(
    () => ({
      address,
      ready,
      signing,
      emailLogin: false,
      walletLogin: false,
      via: address ? "device" : null,
      send,
      connect,
      disconnect,
      walletName: address ? "This device" : null,
      offer: null,
      approval,
      answerApproval,
      hostApprovals,
    }),
    [address, ready, signing, send, connect, disconnect, approval, answerApproval, hostApprovals],
  );

  return (
    <WalletContext.Provider value={value}>
      {children}
      <SignInSheet visible={signingIn} onClose={cancelSignIn} bridge={bridge} />
      <ApproveSheet request={hosts > 0 ? null : approval} onAnswer={answerApproval} />
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletState {
  const context = useContext(WalletContext);
  if (!context) throw new Error("useWallet must be used inside a WalletProvider");
  return context;
}

/** Signs a classic (Horizon) transaction with this device's key: used by Send to pay in XLM. */
export async function deviceKeypair(): Promise<Keypair | null> {
  const p = await loadPlayer();
  return p ? Keypair.fromSecret(p.secret) : null;
}

/** Renders the approval sheet inside a screen that is its own Modal (it would be hidden behind it). */
export function ApprovalOutlet() {
  const wallet = useWallet();
  const { hostApprovals } = wallet;
  useEffect(() => hostApprovals(), [hostApprovals]);
  const shown = useRef(false);
  if (!wallet.approval && !shown.current) return null;
  shown.current = !!wallet.approval;
  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <ApproveSheet request={wallet.approval} onAnswer={wallet.answerApproval} />
    </GestureHandlerRootView>
  );
}

export { NETWORK_NAME };
