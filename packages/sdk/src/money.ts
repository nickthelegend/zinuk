/**
 * Money on the classic side of Stellar: USDC trustlines, balances and path
 * payments (pay in XLM, the recipient gets exact USDC). Testnet USDC is
 * Circle's testnet issuer; there is no faucet, so a wallet buys some on the
 * testnet DEX with friendbot XLM, which is a real trade. Adapted from Lathra's usdc.ts.
 */
import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, type JunoNetwork } from "./network.js";

export const usdcAsset = (net: JunoNetwork = TESTNET) => new Asset("USDC", net.usdcIssuer);

export interface Balances {
  exists: boolean;
  xlm: string;
  usdc: string | null;
  other: { code: string; issuer: string; balance: string; authorized: boolean }[];
}

export async function balances(address: string, net: JunoNetwork = TESTNET): Promise<Balances> {
  const server = new Horizon.Server(net.horizonUrl);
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

async function submit(server: Horizon.Server, tx: ReturnType<TransactionBuilder["build"]>) {
  try {
    return await server.submitTransaction(tx);
  } catch (e) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const codes = (e as any)?.response?.data?.extras?.result_codes;
    throw new Error(codes ? `Stellar refused the payment: ${JSON.stringify(codes)}` : (e as Error).message);
  }
}

/** Adds a trustline for `asset` if missing. Returns the tx hash, or null if it already existed. */
export async function ensureTrustline(kp: Keypair, asset: Asset, net: JunoNetwork = TESTNET): Promise<string | null> {
  const server = new Horizon.Server(net.horizonUrl);
  const acc = await server.loadAccount(kp.publicKey());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (acc.balances.some((b: any) => b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer())) return null;
  const tx = new TransactionBuilder(acc, { fee: "1000", networkPassphrase: net.passphrase })
    .addOperation(Operation.changeTrust({ asset }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  return (await submit(server, tx)).hash;
}

/** Swaps `xlm` XLM for USDC on the testnet DEX (strict send, 2% slippage). */
export async function buyUsdc(kp: Keypair, xlm: string, net: JunoNetwork = TESTNET): Promise<{ txHash: string; usdc: string }> {
  const server = new Horizon.Server(net.horizonUrl);
  const usdc = usdcAsset(net);
  const paths = await server.strictSendPaths(Asset.native(), xlm, [usdc]).call();
  const best = paths.records.sort((a, b) => Number(b.destination_amount) - Number(a.destination_amount))[0];
  if (!best) throw new Error("No XLM -> USDC route on the testnet DEX right now.");
  const acc = await server.loadAccount(kp.publicKey());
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
  const res = await submit(server, tx);
  const after = await balances(kp.publicKey(), net);
  return { txHash: res.hash, usdc: after.usdc ?? "0" };
}

/** What paying exactly `usdc` USDC costs in XLM right now (best DEX route). */
export async function quoteXlmForUsdc(usdc: string, net: JunoNetwork = TESTNET): Promise<{ xlm: string; path: Asset[] }> {
  const server = new Horizon.Server(net.horizonUrl);
  const paths = await server.strictReceivePaths([Asset.native()], usdcAsset(net), usdc).call();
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
export async function payInXlm(kp: Keypair, to: string, usdc: string, net: JunoNetwork = TESTNET, maxXlm?: string): Promise<{ txHash: string; xlm: string }> {
  const server = new Horizon.Server(net.horizonUrl);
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
  const res = await submit(server, tx);
  return { txHash: res.hash, xlm: q.xlm };
}
