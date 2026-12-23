/** Zinuk's live testnet deployment (mirrors deployments/testnet.json; a unit test keeps them in sync). */
export const TESTNET = {
  network: "testnet" as const,
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  /** Lathra's drand quicknet beacon (projects/lathra), reused for lotteries. */
  beacon: "CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7",
  factory: "CC356IAZX4LX55EMU33R6WKYTCMEM66DADBWWL26CQCJGPIGGP4YJNDK",
  gifts: "CBIS7Q4TXMSGRFYZS5TD56KOAZN3XXD7ONHPLLNUFSFB65RYQ2ZIKUH7",
  kol: "CC2VJ44DOGSX7CLKQJ6TN3X52XUACQYQUUF2YUPZG2D36W25HQZASM26",
  launchpad: "CAXHNY6GTSDOGQJJEHS6DNI425PQSO5CN4LIJHXYDMFA5GV2NABTNVGO",
  coinWasmHash: "9a2c889ea77f7f6ca3f5921702f585ac8784e44face1440574474144d8ae8abd",
  /** Coins launched before Dec 22 2026 keep this one: their auctions always wait out the reveal window. */
  coinWasmHashV1: "19c6fd87a5ce52289e80192167c845d223f726e9feac8b7c3d0726c7fe465306",
  accountWasmHash: "ae84d2fe7b41c75260a51d9eceb69e8a88ae2a4d2dabd3b9153256d19dfb7624",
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
