/**
 * What the launchpad contract can't see, checked before a raise is shown.
 *
 * The contract makes sure that one token belongs to one raise and that only it
 * can mint. It can't look inside the issuing account or tell real USDC from a
 * token somebody made up, so this does:
 *   1. the money is Circle's testnet USDC;
 *   2. the token is a real Stellar asset, behind its own asset contract;
 *   3. its issuing account is locked, so it can't sign anything any more: no
 *      new tokens, no new rules for the token;
 *   4. it left nothing behind that works without its signature: no open sell
 *      offer and no allowance, because both make new tokens when they are used;
 *   5. no more of the token exists than the raise has made. This one is asked
 *      again on every look and right before somebody pays.
 */
import { Address, Asset, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { ContractHandle } from "./chain.js";
import { isTestRaise } from "./labels.js";
import { TESTNET, toUnits, type ZinukNetwork } from "./network.js";
import { getRaise, getRaises, raiseCount, type Raise } from "./raise.js";
import { askAgain, horizonFor, rpcFor } from "./submit.js";

export interface RaiseToken { code: string; issuer: string }
export interface RaiseCheck {
  token: RaiseToken | null;
  /** Why it isn't shown, in plain words. Empty when everything holds. */
  problems: string[];
}

/** What Horizon says about an issuing account. */
export interface IssuerFacts {
  signers: { weight: number }[];
  flags: { auth_required: boolean; auth_revocable: boolean };
  /** Open offers, trustlines and other things the account holds. A new issuer has none. */
  subentry_count: number;
}
export const issuerProblems = (a: IssuerFacts): string[] => [
  ...(a.signers.some((s) => s.weight > 0) ? ["The token's issuer isn't locked: it could make more tokens."] : []),
  ...(a.subentry_count > 0 ? ["The token's issuer left something open, like an offer that sells new tokens."] : []),
  ...(a.flags.auth_revocable ? [] : ["The token can't be frozen, so it could be sold before the launch."]),
  ...(a.flags.auth_required ? ["The token needs its issuer's approval, and nobody could give it."] : []),
];

/** Every token there is, wherever it lies. Horizon counts them by kind of place. */
export interface SupplyFacts {
  balances: { authorized: string; authorized_to_maintain_liabilities: string; unauthorized: string };
  claimable_balances_amount: string;
  liquidity_pools_amount: string;
  contracts_amount: string;
}
export const supplyOf = (s: SupplyFacts) =>
  [s.balances.authorized, s.balances.authorized_to_maintain_liabilities, s.balances.unauthorized, s.claimable_balances_amount, s.liquidity_pools_amount, s.contracts_amount]
    .reduce((sum, x) => sum + toUnits(x), 0n);

/** How many ledgers one question about events covers. The RPC looks at 10,000 at most. */
const WINDOW = 9_000;
/**
 * Has the issuer ever allowed somebody else to spend its tokens? For an issuer,
 * spending means making new ones, and the lock doesn't take an allowance back.
 * The RPC keeps events for about a week, so an older one is only seen once it
 * is used, through the supply.
 */
export async function gaveAllowance(issuer: string, saft: string, net: ZinukNetwork = TESTNET): Promise<boolean> {
  const server = horizonFor(net), chain = rpcFor(net);
  const at = async (order: "asc" | "desc") => (await server.transactions().forAccount(issuer).order(order).limit(1).call()).records[0]?.ledger_attr;
  // Only the time between the account's first and last transaction counts: the lock is one of them, and after it nothing can be signed.
  const [first, last] = await Promise.all([askAgain(() => at("asc")), askAgain(() => at("desc"))]);
  if (!first || !last) throw new Error("Stellar has no history for the token's issuer yet. Try again in a moment.");
  // Horizon can be a ledger ahead of the RPC. An allowance signed right before the lock must not slip through that gap.
  let health = await askAgain(() => chain.getHealth());
  for (let tries = 0; health.latestLedger < last; tries++) {
    if (tries === 10) throw new Error("Stellar's event list is behind. Try again in a moment.");
    await new Promise((done) => setTimeout(done, 1500));
    health = await askAgain(() => chain.getHealth());
  }
  const filters: rpc.Api.EventFilter[] = [
    { type: "contract", contractIds: [saft], topics: [[nativeToScVal("approve", { type: "symbol" }).toXDR("base64"), Address.fromString(issuer).toScVal().toXDR("base64"), "*", "*"]] },
  ];
  for (let from = Math.max(first, health.oldestLedger); from <= last; from += WINDOW) {
    const { events, latestLedger } = await askAgain(() => chain.getEvents({ filters, startLedger: from, endLedger: Math.min(last, from + WINDOW - 1) + 1, limit: 1 }));
    if (events.length) return true;
    // The RPC is several machines, and not every one is equally far.
    if (latestLedger < last) throw new Error("Stellar's event list is behind. Try again in a moment.");
  }
  return false;
}

/** What a locked issuer can't change any more. How many tokens there are isn't in here: that is asked every time. */
const settled = new Set<string>();

export async function checkRaise(r: Raise, net: ZinukNetwork = TESTNET): Promise<RaiseCheck> {
  const { saft, quote } = r.params;
  const problems = quote === net.usdcSac ? [] : ["It doesn't raise real USDC."];
  const name = await (await ContractHandle.connect(saft, {})).read<string>("name").catch(() => "");
  const [code = "", issuer = ""] = name.split(":");
  let asset: Asset | null = null;
  try {
    asset = new Asset(code, issuer);
  } catch {
    // Not CODE:ISSUER, so not an asset contract.
  }
  // Anybody can write a contract that calls itself "ABC:G…". Only the real one sits at the address the network derives from that name.
  if (asset?.contractId(net.passphrase) !== saft) return { token: null, problems: [...problems, "Its token isn't a real Stellar asset."] };
  const server = horizonFor(net);
  if (!settled.has(saft)) {
    // An issuer that closed its account is a finding, not an error: it must not take the whole list down.
    const account = await askAgain(() => server.loadAccount(issuer)).catch((e: { response?: { status?: number } }) => {
      if (e.response?.status === 404) return null;
      throw e;
    });
    const found = account ? issuerProblems(account) : ["The token's issuer closed its account."];
    // Asked after the lock was seen: from then on there can't be a new one.
    if (!found.length && (await gaveAllowance(issuer, saft, net))) found.push("The token's issuer let somebody else make tokens.");
    if (!found.length) settled.add(saft);
    problems.push(...found);
  }
  const supply = async () => {
    const [found] = (await server.assets().forCode(code).forIssuer(issuer).call()).records as unknown as SupplyFacts[];
    return found ? supplyOf(found) : 0n;
  };
  const made = await askAgain(supply);
  // Horizon can be a ledger ahead of this copy of the raise, so a surprise is looked at again with a fresh one.
  if (made > r.minted && made > ((await getRaise(r.id))?.minted ?? 0n)) problems.push("There are more tokens than this raise has made.");
  return { token: { code, issuer }, problems };
}

/** Right before somebody pays into a raise: the raise as it is now, and every check once more. */
export async function sureOfRaise(id: number, net: ZinukNetwork = TESTNET): Promise<void> {
  const r = await getRaise(id);
  if (!r) throw new Error("There is no such raise.");
  const { problems } = await checkRaise(r, net);
  if (problems.length) throw new Error(`Nothing was paid. ${problems.join(" ")}`);
}

/** So many of our own test runs are checked and listed at most. Every sample startup that a visitor stopped is one of them. */
const TESTS_SHOWN = 30;
/** Every raise that passes the check, newest first. Without `tests`, our own test runs are neither checked nor listed. */
export async function listRaises(net: ZinukNetwork = TESTNET, tests = true): Promise<Raise[]> {
  const all = (await getRaises(Array.from({ length: await raiseCount() }, (_, i) => i + 1), net)).reverse();
  let room = tests ? TESTS_SHOWN : 0;
  const shown = all.filter((r) => !isTestRaise(r.params.name, r.id) || room-- > 0);
  const checks = await Promise.all(shown.map((r) => checkRaise(r, net)));
  return shown.filter((_, i) => !checks[i]!.problems.length);
}
