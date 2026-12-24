/**
 * Money on the classic side of Stellar: USDC trustlines, balances and path
 * payments (pay in XLM, the recipient gets exact USDC). Testnet USDC is
 * Circle's testnet issuer; there is no faucet, so a wallet buys some on the
 * testnet DEX with friendbot XLM, which is a real trade. Adapted from Lathra's usdc.ts.
 */
import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, type ZinukNetwork } from "./network.js";
import { askAgain, horizonFor, inTurn, submitClassic, whileBusy } from "./submit.js";

export const usdcAsset = (net: ZinukNetwork = TESTNET) => new Asset("USDC", net.usdcIssuer);

export interface Balances {
  exists: boolean;
  xlm: string;
  usdc: string | null;
  other: { code: string; issuer: string; balance: string; authorized: boolean }[];
}

export async function balances(address: string, net: ZinukNetwork = TESTNET): Promise<Balances> {
  const server = horizonFor(net);
  let acc;
  try {
    acc = await server.loadAccount(address);
  } catch (e) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((e as any)?.response?.status === 404) return { exists: false, xlm: "0", usdc: null, other: [] };
    throw e;
  }
  const native = acc.balances.find((b) => b.asset_type === "native");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const credit = acc.balances.filter((b: any) => "asset_code" in b) as any[];
  const u = credit.find((b) => b.asset_code === "USDC" && b.asset_issuer === net.usdcIssuer);
  return {
    exists: true,
    xlm: native ? native.balance : "0",
    usdc: u ? u.balance : null,
    other: credit
      .filter((b) => b !== u)
      .map((b) => ({ code: b.asset_code, issuer: b.asset_issuer, balance: b.balance, authorized: b.is_authorized !== false })),
  };
}

/** Adds a trustline for `asset` if missing. Returns the tx hash, or null if it already existed. */
export async function ensureTrustline(kp: Keypair, asset: Asset, net: ZinukNetwork = TESTNET): Promise<string | null> {
  return inTurn(kp.publicKey(), async () => {
    const server = horizonFor(net);
    const acc = await server.loadAccount(kp.publicKey());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (acc.balances.some((b: any) => b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer())) return null;
    const tx = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: net.passphrase })
      .addOperation(Operation.changeTrust({ asset }))
      .setTimeout(60)
      .build();
    tx.sign(kp);
    return submitClassic(server, tx);
  });
}

/** Swaps `xlm` XLM for USDC on the testnet DEX (strict send, 2% slippage). */
export async function buyUsdc(kp: Keypair, xlm: string, net: ZinukNetwork = TESTNET): Promise<{ txHash: string; usdc: string }> {
  return inTurn(kp.publicKey(), async () => {
    const server = horizonFor(net);
    const usdc = usdcAsset(net);
    const paths = await whileBusy(() => server.strictSendPaths(Asset.native(), xlm, [usdc]).call());
    const best = paths.records.sort((a, b) => Number(b.destination_amount) - Number(a.destination_amount))[0];
    if (!best) throw new Error("No XLM -> USDC route on the testnet DEX right now.");
    // Often this is the account's first transaction, seconds after friendbot made it, and not every Horizon node has seen that yet.
    const acc = await askAgain(() => server.loadAccount(kp.publicKey()).catch((e: { response?: { status?: number } }) => {
      throw e.response?.status === 404 ? new Error("Account not found on testnet.") : e;
    }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hasLine = acc.balances.some((b: any) => b.asset_code === "USDC" && b.asset_issuer === net.usdcIssuer);
    const b = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: net.passphrase });
    if (!hasLine) b.addOperation(Operation.changeTrust({ asset: usdc }));
    b.addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset: Asset.native(),
        sendAmount: xlm,
        destination: kp.publicKey(),
        destAsset: usdc,
        destMin: (Number(best.destination_amount) * 0.98).toFixed(7),
        path: best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code!, p.asset_issuer!))),
      }),
    );
    const tx = b.setTimeout(60).build();
    tx.sign(kp);
    const txHash = await submitClassic(server, tx);
    const after = await balances(kp.publicKey(), net);
    return { txHash, usdc: after.usdc ?? "0" };
  });
}

/** What paying exactly `usdc` USDC costs in XLM right now (best DEX route). */
export async function quoteXlmForUsdc(usdc: string, net: ZinukNetwork = TESTNET): Promise<{ xlm: string; path: Asset[] }> {
  const server = horizonFor(net);
  const paths = await whileBusy(() => server.strictReceivePaths([Asset.native()], usdcAsset(net), usdc).call());
  const best = paths.records.sort((a, b) => Number(a.source_amount) - Number(b.source_amount))[0];
  if (!best) throw new Error("No XLM -> USDC route on the testnet DEX right now.");
  return {
    xlm: best.source_amount,
    path: best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code!, p.asset_issuer!))),
  };
}

/**
 * Path payment: the sender spends XLM, `to` receives exactly `usdc` USDC.
 * `maxXlm` caps the spend (quote + 2% by default). `to` may be the sender
 * (to top up USDC before locking it in a contract).
 */
export async function payInXlm(kp: Keypair, to: string, usdc: string, net: ZinukNetwork = TESTNET, maxXlm?: string): Promise<{ txHash: string; xlm: string }> {
  return inTurn(kp.publicKey(), async () => {
    const server = horizonFor(net);
    const q = await quoteXlmForUsdc(usdc, net);
    const sendMax = maxXlm ?? (Number(q.xlm) * 1.02).toFixed(7);
    const acc = await server.loadAccount(kp.publicKey());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hasLine = acc.balances.some((b: any) => b.asset_code === "USDC" && b.asset_issuer === net.usdcIssuer);
    const b = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: net.passphrase });
    if (to === kp.publicKey() && !hasLine) b.addOperation(Operation.changeTrust({ asset: usdcAsset(net) }));
    b.addOperation(
      Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax, destination: to, destAsset: usdcAsset(net), destAmount: usdc, path: q.path }),
    );
    const tx = b.setTimeout(60).build();
    tx.sign(kp);
    const txHash = await submitClassic(server, tx);
    return { txHash, xlm: q.xlm };
  });
}
