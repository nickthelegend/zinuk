/**
 * The three things Zinuk on Stellar does besides coins, as data and as
 * approvable steps: launchpad raises (`contracts/raise`), Bluesky tips
 * (`contracts/kol`) and money-home gifts (`contracts/gifts`).
 *
 * Reads go straight to the contracts through `@zinuk/sdk`. Every write is a
 * `TxStep`, so it shows on the approval sheet, is signed on this device and
 * is confirmed on Horizon like every other call in the app. Nothing here is
 * simulated or stored on a server except what the API really keeps (moments,
 * Bluesky lookups, the sponsored gift claim).
 */
import { Platform } from "react-native";
import {
  CLASSIC_FEE,
  claimLink,
  claimMilestone,
  claimRaise,
  checkRaise,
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
  listRaises,
  refundGift,
  refundVetoed,
  release,
  revealPrivate,
  roundAt,
  saftFee,
  sealTicket,
  sureOfRaise,
  sendGift,
  refundTip,
  tipBluesky,
  TESTNET,
  veto,
  type Gift,
  type Position,
  type Raise,
} from "@zinuk/sdk";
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

/** Only raises that pass Zinuk's check (packages/sdk/src/raise-check.ts). */
export const loadRaises = () => listRaises();

export const raised = (r: Raise) => r.private_accepted + r.public_accepted;

export type RaiseDetail = {
  raise: Raise;
  saft: { code: string; issuer: string } | null;
  /** Why Zinuk doesn't list it. Nobody can put money into such a raise from here. */
  problems: string[];
  me: Position | null;
  beaconReady: boolean;
};

export async function loadRaise(id: number, viewer: string | null): Promise<RaiseDetail | null> {
  const raise = await getRaise(id);
  if (!raise) return null;
  const [check, me, beaconReady] = await Promise.all([
    checkRaise(raise),
    viewer ? position(id, viewer).catch(() => null) : Promise.resolve(null),
    drand
      .beaconRandomness(Number(raise.params.lottery_round))
      .then((r) => !!r)
      .catch(() => false),
  ]);
  return { raise, saft: check.token, problems: check.problems, me, beaconReady };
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
      receiverId: "Stellar testnet",
      methodName: "create_account, set_options, create_stellar_asset_contract, take_token",
      args: { Code: input.code, Admin: "the launchpad", Issuer: "locked after setup" },
      spend: "4 XLM",
      fee: async () => (await saftFee(input.founder, input.code)).simulated,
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
      args: { Name: input.name, Price: "0.01 USDC per SAFT", Target: "20 to 40 USDC", Timings: "demo, a few minutes" },
      spend: null,
      run: async (signer) => {
        if (!out.sac) throw new Error("The SAFT was not issued.");
        const now = Math.floor(Date.now() / 1000);
        const sent = await createRaise(
          signer,
          {
            name: input.name,
            saft: out.sac,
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
      },
    },
  ];
  return { steps, out };
}

const TICKETS = "juno-stellar.tickets.v1";
type SavedTicket = { id: number; investor: string; amount: string; salt: string };

const SAMPLE_TAG = / ?\((Juno|Zinuk) sample\)$/i;
/** Our two sample raises say so in their name on chain. The app shows that as a chip. */
export const isSampleRaise = (name: string) => SAMPLE_TAG.test(name);
export const raiseName = (name: string) => name.replace(SAMPLE_TAG, "");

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
    args: { Raise: `#${r.id}`, Bid: "sealed until the reveal", Deposit: "the same for everyone" },
    spend: `${usdcOf(escrow)} USDC`,
    run: async (signer) => {
      await sureOfRaise(r.id);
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
    args: { Raise: `#${r.id}`, Bid: `${usdcOf(ticket.amount)} USDC` },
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
    args: { Raise: `#${r.id}`, Tickets: String(tickets) },
    spend: `${usdcOf(cost)} USDC`,
    run: async (signer) => (await sureOfRaise(r.id), (await enterSale(signer, r.id, tickets)).txHash),
  };
}

export function buildSubmitRound(r: Raise): TxStep {
  return {
    label: "Bring the drand round on chain",
    receiverId: TESTNET.beacon,
    methodName: "submit",
    args: { Round: String(r.params.lottery_round), Check: "signature, on chain" },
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
    args: { Raise: `#${r.id}`, Random: `drand round ${String(r.params.lottery_round)}` },
    spend: null,
    run: async (signer) => (await draw(signer, r.id)).txHash,
  };
}

export function buildClaimRaise(r: Raise, me: Position, investor: string, token: { code: string; issuer: string } | null): TxStep {
  const saft = me.saft > 0n ? token : null;
  return {
    label: me.saft === 0n ? "Claim my refund" : me.refunded ? "Collect my SAFT" : "Claim my SAFT and any refund",
    receiverId: TESTNET.launchpad,
    methodName: "claim",
    args: { Raise: `#${r.id}`, ...(saft ? { Adds: `${saft.code} to your wallet` } : {}) },
    spend: null,
    // The trustline is signed first; the claim itself is asked about again if it costs over 1 XLM.
    ...(saft ? { fee: async () => CLASSIC_FEE } : {}),
    run: async (signer) => {
      if (saft) {
        const kp = await deviceKeypair();
        if (!kp) throw new Error("Sign in to continue.");
        // Only the token needs this. If it fails, the claim still pays the USDC back, and the token can be claimed again.
        await ensureTrustline(kp, new Asset(saft.code, saft.issuer)).catch((e) => { if (me.refunded) throw e; });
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
    args: { Raise: `#${r.id}`, Milestone: r.params.milestones[index]?.title ?? String(index + 1), Evidence: evidence },
    spend: null,
    run: async (signer) => (await claimMilestone(signer, r.id, index, evidence)).txHash,
  };
}

export function buildVeto(r: Raise, index: number): TxStep {
  return { label: "Veto this milestone", receiverId: TESTNET.launchpad, methodName: "veto", args: { Raise: `#${r.id}`, Milestone: String(index + 1) }, spend: null, run: async (s) => (await veto(s, r.id, index)).txHash };
}
export function buildRelease(r: Raise, index: number): TxStep {
  return { label: "Release the milestone", receiverId: TESTNET.launchpad, methodName: "release", args: { Raise: `#${r.id}`, Milestone: String(index + 1) }, spend: null, run: async (s) => (await release(s, r.id, index)).txHash };
}
export function buildRefundVetoed(r: Raise): TxStep {
  return { label: "Take my share back", receiverId: TESTNET.launchpad, methodName: "refund_vetoed", args: { Raise: `#${r.id}` }, spend: null, run: async (s) => (await refundVetoed(s, r.id)).txHash };
}
export function buildLaunchSaft(r: Raise): TxStep {
  return { label: "Launch: unfreeze every holder", receiverId: TESTNET.launchpad, methodName: "launch", args: { Raise: `#${r.id}` }, spend: null, run: async (s) => (await launchSaft(s, r.id)).txHash };
}

/* ------------------------------------------------------------------ */
/* Creators (Bluesky tips)                                             */
/* ------------------------------------------------------------------ */

export type KolProfile = {
  did: string;
  handle: string;
  displayName?: string;
  avatar?: string;
  waiting: { count: number; amount: string };
  bound: string | null;
  /** From Bluesky's first months: it can't claim yet. */
  early: boolean;
};

export const kolProfile = (handle: string) => request<KolProfile>(`/api/kol/profile?handle=${encodeURIComponent(handle.trim().replace(/^@/, ""))}`);

export const kolClaim = (post: string, claimant: string) =>
  request<{ did: string; bindTx: string | null; claimTxs: string[]; claimed: string; left: number }>("/api/kol/claim", {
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
    args: { To: `@${profile.handle}`, Unclaimed: "you can take it back after 30 days" },
    spend: `${amount} USDC`,
    run: async (signer) => (await tipBluesky(signer, profile.did, units, `https://bsky.app/profile/${profile.handle}`)).txHash,
  };
}

/** A tip nobody claimed in 30 days, back to its sender. */
export const buildTipBack = (id: bigint): TxStep => ({
  label: "Take the tip back",
  receiverId: TESTNET.kol,
  methodName: "refund",
  args: { Tip: `#${id}` },
  spend: null,
  run: async (signer) => (await refundTip(signer, id)).txHash,
});

/* ------------------------------------------------------------------ */
/* Money home (gifts)                                                  */
/* ------------------------------------------------------------------ */

export const loadMoments = () => request<{ moments: Moment[] }>("/api/moments").then((r) => r.moments);

const SENT = "juno-stellar.sent.v1";
export type SentGift = { id: string; link: string; amount: string; moment: string; at: number; from: string };
export const sentGifts = async (from: string) => (await readJson<SentGift[]>(SENT, [])).filter((g) => g.from === from);
export const giftStatus = (id: string) => getGift(BigInt(id)).catch(() => undefined);

/** Where the claim page lives: the Zinuk web app's /claim/:id (passkey account, sponsored fee). */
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
    args: { Moment: input.moment.title, Expires: `in ${input.days} day${input.days === 1 ? "" : "s"}`, Opens: "with your link only" },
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
  return { label: "Take the gift back", receiverId: TESTNET.gifts, methodName: "refund", args: { Gift: `#${id}` }, spend: null, run: async (s) => (await refundGift(s, BigInt(id))).txHash };
}
