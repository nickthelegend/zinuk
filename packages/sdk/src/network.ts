import { DEPLOYED } from "./deployment.js";

/** Stellar testnet and what Zinuk has deployed there. */
export const TESTNET = {
  network: "testnet" as const,
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  /** Zinuk's contracts, and Lathra's drand quicknet beacon (projects/lathra), reused for lotteries. */
  ...DEPLOYED,
  anchorDomain: "testanchor.stellar.org",
};

export type ZinukNetwork = typeof TESTNET;

export const explorer = {
  tx: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
  contract: (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`,
  account: (g: string) => `https://stellar.expert/explorer/testnet/account/${g}`,
};

/** Token amounts have 7 decimals (USDC, XLM, SAFT). */
export function toUnits(v: string | number, decimals = 7): bigint {
  const s = typeof v === "number" ? v.toFixed(decimals) : v.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`not an amount: ${v}`);
  const [i, f = ""] = s.split(".");
  return BigInt(i) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export function fromUnits(v: bigint | number | string, decimals = 7, digits = 2): string {
  const n = BigInt(v);
  const neg = n < 0n;
  const a = neg ? -n : n;
  const base = 10n ** BigInt(decimals);
  const whole = a / base;
  const frac = (a % base).toString().padStart(decimals, "0").slice(0, digits);
  const w = whole.toLocaleString("en-US");
  return `${neg ? "-" : ""}${w}${digits > 0 ? "." + frac : ""}`;
}
