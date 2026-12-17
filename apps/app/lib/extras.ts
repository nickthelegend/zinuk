/**
 * The three things Juno on Stellar does besides coins, as data and as
 * approvable steps: launchpad raises (`contracts/raise`), Bluesky tips
 * (`contracts/kol`) and money-home gifts (`contracts/gifts`).
 *
 * Reads go straight to the contracts through `@juno/sdk`. Every write is a
 * `TxStep`, so it shows on the approval sheet, is signed on this device and
 * is confirmed on Horizon like every other call in the app. Nothing here is
 * simulated or stored on a server except what the API really keeps (moments,
 * Bluesky lookups, the sponsored gift claim).
 */
import { Platform } from "react-native";
import {
  ContractHandle,
  claimLink,
  claimMilestone,
  claimRaise,
  commitPrivate,
  createRaise,
  draw,
  drand,
  enterSale,
  ensureTrustline,
  getGift,
  getRaise,
  issueSaft,
  launchSaft,
  newClaimKey,
  position,
  raiseCount,
  refundGift,
  refundVetoed,
  release,
  revealPrivate,
  roundAt,
  sealTicket,
  sendGift,
  tipBluesky,
  TESTNET,
  veto,
  type Gift,
  type Position,
  type Raise,
} from "@juno/sdk";
import { Asset } from "@stellar/stellar-sdk";
import * as SecureStore from "expo-secure-store";

import { request, type Moment, type TxStep } from "./api";
import { deviceKeypair } from "./wallet";

export type { Gift, Position, Raise };

const UNIT = 10_000_000n;
export const toUnits = (value: string): bigint => {
  const [whole = "0", frac = ""] = value.trim().split(".");
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(frac)) throw new Error("Enter a number.");
  return BigInt(whole || "0") * UNIT + BigInt((frac + "0000000").slice(0, 7));
};
/** 7-decimal units as a number of USDC. */
export const usdcOf = (units: bigint | string | number): number => Number(BigInt(units)) / 1e7;

/* ------------------------------------------------------------------ */
/* Local secrets (a sealed private bid's salt, a gift link's key)      */
/* ------------------------------------------------------------------ */

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = Platform.OS === "web" ? globalThis.localStorage?.getItem(key) : await SecureStore.getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
async function writeJson(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  if (Platform.OS === "web") globalThis.localStorage?.setItem(key, raw);
  else await SecureStore.setItemAsync(key, raw);
}

/* ------------------------------------------------------------------ */
/* Launchpad                                                           */
/* ------------------------------------------------------------------ */

export const RAISE_LABEL = ["Open", "Funded", "Refunding", "Vetoed", "Launched"] as const;

export async function loadRaises(): Promise<Raise[]> {
  const n = await raiseCount();
  const all = await Promise.all(Array.from({ length: n }, (_, i) => getRaise(i + 1).catch(() => undefined)));
  return (all.filter(Boolean) as Raise[]).reverse();
}

export const raised = (r: Raise) => r.private_accepted + r.public_accepted;

export type RaiseDetail = {
  raise: Raise;
  saft: { code: string; issuer: string } | null;
  me: Position | null;
  beaconReady: boolean;
};

export async function loadRaise(id: number, viewer: string | null): Promise<RaiseDetail | null> {
  const raise = await getRaise(id);
  if (!raise) return null;
  const [saft, me, beaconReady] = await Promise.all([
    ContractHandle.connect(raise.params.saft, {})
      .then((c) => c.read<string>("name"))
      .then((n) => {
        const [code, issuer] = n.split(":");
        return code && issuer ? { code, issuer } : null;
      })
      .catch(() => null),
    viewer ? position(id, viewer).catch(() => null) : Promise.resolve(null),
    drand
      .beaconRandomness(Number(raise.params.lottery_round))
      .then((r) => !!r)
      .catch(() => false),
  ]);
  return { raise, saft, me, beaconReady };
}

/** The raise's schedule as a stage: 0 private, 1 reveal, 2 public, 3 lottery, 4 settled. */
export function raiseStage(r: Raise, nowSec: number): 0 | 1 | 2 | 3 | 4 {
  const p = r.params;
  if (r.status !== 0) return 4;
  if (nowSec < Number(p.private_end)) return 0;
  if (nowSec < Number(p.public_start)) return 1;
  if (nowSec < Number(p.public_end)) return 2;
  return 3;
}

/**
 * Starting a raise: issue a SAFT asset (four transactions: issuer account
 * with revocable auth, its asset contract, the launchpad as admin, the issuer
 * locked), then `create` on the launchpad.
 *
 * Demo timings, labelled as such everywhere they show: 2-minute private
 * round, a 90-second reveal gap, a 2-minute public sale and a 60-second
 * holder veto per milestone. The contract refuses windows like these unless
 * the raise is marked `demo`.
 */
export function buildNewRaise(input: { founder: string; name: string; code: string; allowlist: string[] }) {
  const out: { id: number | null; sac: string | null } = { id: null, sac: null };
  const steps: TxStep[] = [
    {
      label: `Issue the ${input.code} SAFT`,
      receiverId: "Stellar classic + SAC",
      methodName: "create_account, set_options, create_stellar_asset_contract, set_admin",
      args: { code: input.code, admin: "the launchpad", issuer: "locked after setup" },
      spend: "4 XLM for the issuer account",
      run: async () => {
        const kp = await deviceKeypair();
        if (!kp || kp.publicKey() !== input.founder) throw new Error("Sign in to continue.");
        const saft = await issueSaft(kp, input.code);
        out.sac = saft.sac;
        return saft.txs.lock;
      },
    },
    {
      label: "Open the raise",
      receiverId: TESTNET.launchpad,
      methodName: "create",
      args: { name: input.name, price: "0.01 USDC per SAFT", "min–max": "20–40 USDC", timings: "demo: 2 min private, 2 min public, 60 s veto" },
      spend: null,
      run: async (signer) => {
        if (!out.sac) throw new Error("The SAFT was not issued.");
        // The launchpad numbers raises from a counter in its instance
        // storage. Two creates simulated in the same ledger both plan to
        // write raise #N; the second to land then writes #N+1, which is not
        // in its footprint, and fails on chain. A fresh simulation picks the
        // next number, so a failure that is not the contract refusing is
        // tried again (twice at most).
        for (let attempt = 0; ; attempt++) {
          try {
            return await openRaise(signer, out.sac);
          } catch (e) {
            const code = (e as { code?: string }).code;
            if (attempt >= 2 || (code && code !== "Network")) throw e;
            await new Promise((r) => setTimeout(r, 6000));
          }
        }
      },
    },
  ];
  async function openRaise(signer: Parameters<TxStep["run"]>[0], sac: string): Promise<string> {
        const now = Math.floor(Date.now() / 1000);
        const sent = await createRaise(
          signer,
          {
            name: input.name,
            saft: sac,
            quote: TESTNET.usdcSac,
            price: toUnits("0.01"),
            soft_cap: toUnits("20"),
            hard_cap: toUnits("40"),
            private_cap: toUnits("10"),
            private_lot: toUnits("1"),
            private_end: BigInt(now + 120),
            public_start: BigInt(now + 210),
            public_end: BigInt(now + 330),
            ticket_size: toUnits("2"),
            max_tickets: 5,
            lottery_round: BigInt(roundAt(now + 330) + 10),
            milestones: [
              { bps: 4000, title: "Testnet beta" },
              { bps: 6000, title: "Mainnet launch" },
            ],
            veto_secs: 60n,
            veto_bps: 3000,
            refund_bonus: toUnits("2"),
            demo: true,
          },
          [input.founder, ...input.allowlist],
        );
        out.id = Number(sent.result);
        return sent.txHash;
  }
  return { steps, out };
}

const TICKETS = "juno-stellar.tickets.v1";
type SavedTicket = { id: number; investor: string; amount: string; salt: string };

export async function savedTicket(id: number, investor: string): Promise<SavedTicket | null> {
  return (await readJson<SavedTicket[]>(TICKETS, [])).find((t) => t.id === id && t.investor === investor) ?? null;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((h) => parseInt(h, 16)));

export function buildPrivateBid(r: Raise, investor: string, amount: string): TxStep {
  const p = r.params;
  const amt = toUnits(amount);
  if (amt <= 0n || amt > p.private_cap) throw new Error(`Bid between 0 and ${usdcOf(p.private_cap)} USDC.`);
  // Everyone escrows the full private cap, so the deposit says nothing about the bid.
  const lots = (p.private_cap + p.private_lot - 1n) / p.private_lot;
  const escrow = lots * p.private_lot;
  return {
    label: "Seal a private bid",
    receiverId: TESTNET.launchpad,
    methodName: "commit_private",
    args: { raise: `#${r.id}`, commitment: "sha256(you, amount, salt)", escrow: `${usdcOf(escrow)} USDC, the same for everyone` },
    spend: `${usdcOf(escrow)} USDC`,
    run: async (signer) => {
      const sealed = sealTicket(investor, amt);
      const list = (await readJson<SavedTicket[]>(TICKETS, [])).filter((t) => !(t.id === r.id && t.investor === investor));
      await writeJson(TICKETS, [...list, { id: r.id, investor, amount: amt.toString(), salt: hex(sealed.salt) }]);
      return (await commitPrivate(signer, r.id, sealed.commitment, escrow)).txHash;
    },
  };
}

export function buildRevealBid(r: Raise, investor: string, ticket: SavedTicket): TxStep {
  return {
    label: "Open my private bid",
    receiverId: TESTNET.launchpad,
    methodName: "reveal_private",
    args: { raise: `#${r.id}`, amount: `${usdcOf(ticket.amount)} USDC` },
    spend: null,
    run: async (signer) => (await revealPrivate(signer, r.id, investor, BigInt(ticket.amount), unhex(ticket.salt))).txHash,
  };
}

export function buildEnterSale(r: Raise, tickets: number): TxStep {
  const cost = r.params.ticket_size * BigInt(tickets);
  return {
    label: `Enter with ${tickets} ticket${tickets === 1 ? "" : "s"}`,
    receiverId: TESTNET.launchpad,
    methodName: "enter",
    args: { raise: `#${r.id}`, tickets: String(tickets) },
    spend: `${usdcOf(cost)} USDC`,
    run: async (signer) => (await enterSale(signer, r.id, tickets)).txHash,
  };
}

export function buildSubmitRound(r: Raise): TxStep {
  return {
    label: "Bring the drand round on chain",
    receiverId: TESTNET.beacon,
    methodName: "submit",
    args: { round: String(r.params.lottery_round), check: "BLS12-381 signature, verified on chain" },
    spend: null,
    run: async (signer) => {
      const sent = await drand.submitRound(signer, Number(r.params.lottery_round));
      if (!sent) throw new Error("That drand round is already on chain. Draw the lottery now.");
      return sent.txHash;
    },
  };
}

export function buildDraw(r: Raise): TxStep {
  return {
    label: "Draw the lottery",
    receiverId: TESTNET.launchpad,
    methodName: "draw",
    args: { raise: `#${r.id}`, randomness: `drand round ${String(r.params.lottery_round)}` },
    spend: null,
    run: async (signer) => (await draw(signer, r.id)).txHash,
  };
}

export function buildClaimRaise(r: Raise, investor: string, saft: { code: string; issuer: string } | null): TxStep {
  return {
    label: r.status === 1 ? "Claim my SAFT and any refund" : "Claim my refund",
    receiverId: TESTNET.launchpad,
    methodName: "claim",
    args: { raise: `#${r.id}`, ...(r.status === 1 && saft ? { trustline: `${saft.code} (added first if missing)` } : {}) },
    spend: null,
    run: async (signer) => {
      if (saft && r.status === 1) {
        const kp = await deviceKeypair();
        if (!kp) throw new Error("Sign in to continue.");
        await ensureTrustline(kp, new Asset(saft.code, saft.issuer));
      }
      return (await claimRaise(signer, r.id, investor)).txHash;
    },
  };
}

export function buildMilestone(r: Raise, index: number, evidence: string): TxStep {
  return {
    label: "Claim the milestone",
    receiverId: TESTNET.launchpad,
    methodName: "claim_milestone",
    args: { raise: `#${r.id}`, milestone: r.params.milestones[index]?.title ?? String(index + 1), evidence },
    spend: null,
    run: async (signer) => (await claimMilestone(signer, r.id, index, evidence)).txHash,
  };
}

export function buildVeto(r: Raise, index: number): TxStep {
  return { label: "Veto this milestone", receiverId: TESTNET.launchpad, methodName: "veto", args: { raise: `#${r.id}`, milestone: String(index + 1) }, spend: null, run: async (s) => (await veto(s, r.id, index)).txHash };
}
export function buildRelease(r: Raise, index: number): TxStep {
  return { label: "Release the milestone", receiverId: TESTNET.launchpad, methodName: "release", args: { raise: `#${r.id}`, milestone: String(index + 1) }, spend: null, run: async (s) => (await release(s, r.id, index)).txHash };
}
export function buildRefundVetoed(r: Raise): TxStep {
  return { label: "Take my share back", receiverId: TESTNET.launchpad, methodName: "refund_vetoed", args: { raise: `#${r.id}` }, spend: null, run: async (s) => (await refundVetoed(s, r.id)).txHash };
}
export function buildLaunchSaft(r: Raise): TxStep {
  return { label: "Launch: unfreeze every holder", receiverId: TESTNET.launchpad, methodName: "launch", args: { raise: `#${r.id}` }, spend: null, run: async (s) => (await launchSaft(s, r.id)).txHash };
}

/* ------------------------------------------------------------------ */
/* Creators (Bluesky tips)                                             */
/* ------------------------------------------------------------------ */

export type KolProfile = {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
  pending: { id: string; amount: string; from: string }[];
  bound: string | null;
};

export const kolProfile = (handle: string) => request<KolProfile>(`/api/kol/profile?handle=${encodeURIComponent(handle.trim().replace(/^@/, ""))}`);

export const kolClaim = (post: string, claimant: string) =>
  request<{ did: string; bindTx: string; claimTx: string | null; claimed: string }>("/api/kol/claim", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ post, claimant }),
  });

export function buildTip(profile: KolProfile, amount: string): TxStep {
  const units = toUnits(amount);
  return {
    label: `Tip @${profile.handle}`,
    receiverId: TESTNET.kol,
    methodName: "tip",
    args: { to: profile.did, handle: `@${profile.handle}`, refund: "yours again after 30 days unclaimed" },
    spend: `${amount} USDC`,
    run: async (signer) => (await tipBluesky(signer, profile.did, units, `https://bsky.app/profile/${profile.handle}`)).txHash,
  };
}

/* ------------------------------------------------------------------ */
/* Money home (gifts)                                                  */
/* ------------------------------------------------------------------ */

export const loadMoments = () => request<{ moments: Moment[] }>("/api/moments").then((r) => r.moments);

const SENT = "juno-stellar.sent.v1";
export type SentGift = { id: string; link: string; amount: string; moment: string; at: number; from: string };
export const sentGifts = async (from: string) => (await readJson<SentGift[]>(SENT, [])).filter((g) => g.from === from);
export const giftStatus = (id: string) => getGift(BigInt(id)).catch(() => undefined);

/** Where the claim page lives: the Juno web app's /claim/:id (passkey account, sponsored fee). */
export function claimOrigin(): string {
  const env = process.env.EXPO_PUBLIC_CLAIM_ORIGIN?.replace(/\/$/, "");
  if (env) return env;
  return Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "";
}

export function buildGift(input: { from: string; moment: Moment; amount: string; days: number }) {
  const out: { link: string | null } = { link: null };
  const units = toUnits(input.amount);
  const step: TxStep = {
    label: `Send ${input.amount} USDC with "${input.moment.title}"`,
    receiverId: TESTNET.gifts,
    methodName: "send",
    args: { moment: input.moment.title, expires: `${input.days} day${input.days === 1 ? "" : "s"}`, claim: "only with the link's one-time key" },
    spend: `${input.amount} USDC`,
    run: async (signer) => {
      const origin = claimOrigin();
      if (!origin) throw new Error("Setup required: EXPO_PUBLIC_CLAIM_ORIGIN (where the claim page is served)");
      const key = newClaimKey();
      const sent = await sendGift(signer, {
        amount: units,
        claimKey: key.publicKey,
        moment: input.moment.id,
        mediaHash: unhex(input.moment.mediaHash),
        expiresIn: input.days * 86_400,
      });
      const link = claimLink(origin, sent.result, key.secret);
      out.link = link;
      const all = await readJson<SentGift[]>(SENT, []);
      await writeJson(SENT, [{ id: String(sent.result), link, amount: input.amount, moment: input.moment.title, at: Date.now(), from: input.from }, ...all]);
      return sent.txHash;
    },
  };
  return { step, out };
}

export function buildRefundGift(id: string): TxStep {
  return { label: "Take the gift back", receiverId: TESTNET.gifts, methodName: "refund", args: { gift: `#${id}` }, spend: null, run: async (s) => (await refundGift(s, BigInt(id))).txHash };
}
