/**
 * The coin contract's curve maths, in TypeScript, for quotes while typing.
 * Used by the web app, the phone app and the API (one copy, tested against the
 * Rust fixture numbers in test/unit/opening.test.ts).
 *
 * A line-for-line mirror of contracts/coin/src/curve.rs (16 segments, price
 * from `base` to 100 × `base` over `supply` coins, buys round up, sells round
 * down) and of `quote_buy`, `sell_math` and `redeem` in contracts/coin. The
 * contract simulates every real trade again before it is signed, so a quote
 * here can only ever be shown, never charged. Amounts are 7-decimal units
 * (USDC stroops); coins are whole units.
 */
const WAD = 10n ** 18n;
const CAP = 100n * WAD;
const WEIGHTS = [1000000n, 1200000n, 1440000n, 1728000n, 2073600n, 2488320n, 2985984n, 3583181n, 4299817n, 5159780n, 6191736n, 7430084n, 8916100n, 10699321n, 12839185n, 15407022n];
const WEIGHT_SUM = 87442130n;

function sqrt(x: bigint): bigint {
  if (x < 2n) return x;
  let r = 1n << BigInt((x.toString(2).length + 1) >> 1);
  for (;;) {
    const next = (r + x / r) / 2n;
    if (next >= r) return r;
    r = next;
  }
}

const tables = new Map<string, { prices: bigint[]; sizes: bigint[] }>();
function table(base: bigint, supply: bigint) {
  const key = `${base}:${supply}`;
  const hit = tables.get(key);
  if (hit) return hit;
  let root = CAP;
  for (let i = 0; i < 4; i++) root = sqrt(root * WAD);
  const prices = [base];
  for (let i = 1; i <= 16; i++) {
    const p = prices[i - 1]!;
    const rem = root % WAD;
    prices.push(p * (root / WAD) + (p / WAD) * rem + ((p % WAD) * rem) / WAD);
  }
  const sizes: bigint[] = [];
  let used = 0n;
  for (let i = 0; i < 15; i++) {
    const size = (supply * WEIGHTS[i]!) / WEIGHT_SUM;
    sizes.push(size);
    used += size;
  }
  sizes.push(supply - used);
  const t = { prices, sizes };
  tables.set(key, t);
  return t;
}

/** Cost of coins `sold .. sold + quantity`; null past the end of the curve. */
export function rangeCost(base: bigint, supply: bigint, sold: bigint, quantity: bigint, up = true): bigint | null {
  if (quantity <= 0n || sold < 0n || sold + quantity > supply) return null;
  const { prices, sizes } = table(base, supply);
  const from = sold;
  const to = sold + quantity;
  let start = 0n;
  let total = 0n;
  for (let k = 0; k < 16; k++) {
    if (start >= to) break;
    const end = start + sizes[k]!;
    if (end > from && sizes[k]! > 0n) {
      const lo = from > start ? from : start;
      const hi = to < end ? to : end;
      const x = hi - lo;
      const a = lo - start;
      const numerator = (prices[k + 1]! - prices[k]!) * x * (2n * a + x);
      const denominator = 2n * sizes[k]!;
      total += x * prices[k]! + (up ? (numerator + denominator - 1n) / denominator : numerator / denominator);
    }
    start = end;
  }
  return total;
}

/**
 * `quote_buy`: curve cost, floor part and 1% fee. The floor part is 20% of the
 * curve cost, and never less than what the new coins could take out of the
 * floor vault, so no buy lowers the floor of the others.
 */
export function buyTotal(base: bigint, supply: bigint, sold: bigint, quantity: bigint, vault: bigint, circulating: bigint) {
  const gross = rangeCost(base, supply, sold, quantity, true);
  if (gross === null) return null;
  const share = circulating > 0n ? (vault * quantity + circulating - 1n) / circulating : 0n;
  const floor = share > gross / 5n ? share : gross / 5n;
  const fee = gross / 100n;
  return { gross, floor, fee, total: gross + floor + fee };
}

/** `sell_math`: the curve's price or the floor's share, whichever is higher, minus 1%. */
export function sellPayout(base: bigint, supply: bigint, sold: bigint, quantity: bigint, vault: bigint, circulating: bigint) {
  if (quantity <= 0n || quantity > sold || circulating <= 0n) return null;
  const gross = rangeCost(base, supply, sold - quantity, quantity, false);
  if (gross === null) return null;
  const floorGross = (vault * quantity) / circulating;
  const fromFloor = gross < floorGross;
  const actual = fromFloor ? floorGross : gross;
  return { actual, payout: actual - actual / 100n, fee: actual / 100n, fromFloor };
}

/** `redeem`: a pro-rata share of the floor vault, 1% left behind for the holders who stay. */
export function redeemPayout(vault: bigint, circulating: bigint, quantity: bigint) {
  if (quantity <= 0n || circulating <= 0n) return 0n;
  const proRata = (vault * quantity) / circulating;
  return proRata - proRata / 100n;
}

/** The next coin's marginal price (`spot_price`). */
export function spot(base: bigint, supply: bigint, sold: bigint): bigint {
  if (sold >= supply) return table(base, supply).prices[16]!;
  return rangeCost(base, supply, sold, 1n, true) ?? 0n;
}

/** `floor_price`: what redeeming one coin pays before the 1%. */
export const floorOf = (vault: bigint, circulating: bigint): bigint => (circulating <= 0n ? 0n : vault / circulating);

/** The curve's 17 corner points as plain numbers (coins sold, price), for drawing it. */
export function curvePoints(base: bigint | number, supply: number): [number, number][] {
  const { prices, sizes } = table(BigInt(Math.max(1, Math.round(Number(base)))), BigInt(Math.max(1, supply)));
  const pts: [number, number][] = [[0, Number(prices[0])]];
  let x = 0;
  for (let i = 0; i < 16; i++) {
    x += Number(sizes[i]);
    pts.push([x, Number(prices[i + 1])]);
  }
  return pts;
}
