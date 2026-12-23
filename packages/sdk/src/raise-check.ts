/**
 * What the launchpad contract can't see, checked before a raise is shown.
 *
 * The contract makes sure that one token belongs to one raise and that only it
 * can mint. It can't look inside the issuing account or tell real USDC from a
 * token somebody made up, so this does:
 *   1. the money is Circle's testnet USDC;
 *   2. the token is a real Stellar asset, behind its own asset contract;
 *   3. its issuing account is locked, so nobody can mint past the contract or
 *      change the rules of the token later;
 *   4. no more of it exists than the raise has made, so nothing was minted
 *      before the raise began.
 */
import { Asset } from "@stellar/stellar-sdk";
import { ContractHandle } from "./chain.js";
import { TESTNET, toUnits, type ZinukNetwork } from "./network.js";
import { getRaise, raiseCount, type Raise } from "./raise.js";
import { askAgain, horizonFor } from "./submit.js";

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
}
export const issuerProblems = (a: IssuerFacts): string[] => [
  ...(a.signers.some((s) => s.weight > 0) ? ["The token's issuer isn't locked: it could make more tokens."] : []),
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

/** A locked issuer and a contract that owns its token can't change any more, so a raise that passed once has passed for good. */
const passed = new Map<string, RaiseCheck>();

export async function checkRaise(r: Raise, net: ZinukNetwork = TESTNET): Promise<RaiseCheck> {
  const known = passed.get(r.params.saft);
  if (known) return known;
  const problems = r.params.quote === net.usdcSac ? [] : ["It doesn't raise real USDC."];
  const name = await (await ContractHandle.connect(r.params.saft, {})).read<string>("name").catch(() => "");
  const [code = "", issuer = ""] = name.split(":");
  let asset: Asset | null = null;
  try {
    asset = new Asset(code, issuer);
  } catch {
    // Not CODE:ISSUER, so not an asset contract.
  }
  // Anybody can write a contract that calls itself "ABC:G…". Only the real one sits at the address the network derives from that name.
  if (asset?.contractId(net.passphrase) !== r.params.saft) return { token: null, problems: [...problems, "Its token isn't a real Stellar asset."] };
  const server = horizonFor(net);
  // An issuer that closed its account is a finding, not an error: it must not take the whole list down.
  const account = await askAgain(() => server.loadAccount(issuer)).catch((e: { response?: { status?: number } }) => {
    if (e.response?.status === 404) return null;
    throw e;
  });
  problems.push(...(account ? issuerProblems(account) : ["The token's issuer closed its account."]));
  const supply = async () => {
    const [found] = (await server.assets().forCode(code).forIssuer(issuer).call()).records as unknown as SupplyFacts[];
    return found ? supplyOf(found) : 0n;
  };
  const made = await askAgain(supply);
  // Horizon can be a ledger ahead of this copy of the raise, so a surprise is looked at again with a fresh one.
  if (made > r.minted && made > ((await getRaise(r.id))?.minted ?? 0n)) problems.push("Tokens were made before the raise began.");
  const check = { token: { code, issuer }, problems };
  if (!problems.length) passed.set(r.params.saft, check);
  return check;
}

/** Every raise that passes the check, newest first. */
export async function listRaises(net: ZinukNetwork = TESTNET): Promise<Raise[]> {
  const n = await raiseCount();
  const all = (await Promise.all(Array.from({ length: n }, (_, i) => getRaise(i + 1)))).filter((r) => r !== undefined);
  const checks = await Promise.all(all.map((r) => checkRaise(r, net)));
  return all.filter((_, i) => !checks[i]!.problems.length).reverse();
}
