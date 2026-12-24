import { describe, expect, it } from "vitest";
import { price, pricesApart } from "./format";

describe("prices side by side", () => {
  const all = (...v: bigint[]) => v.map(pricesApart(v));
  it("look like any price while they differ anyway", () => {
    expect(all(19_000n, 55_000n, 60_000n)).toEqual(["0.0019", "0.0055", "0.006"]);
  });
  it("get as many digits as it takes to tell two of them apart", () => {
    expect([price(12_345_678n), price(12_345_123n)]).toEqual(["1.235", "1.235"]);
    expect(all(12_345_678n, 12_345_123n)).toEqual(["1.2346", "1.2345"]);
    expect(all(123_456_7891n, 123_456_7890n)).toEqual(["123.4567891", "123.456789"]);
    expect(all(999n, 998n)).toEqual(["9.99e-5", "9.98e-5"]);
  });
  it("stay equal when they are equal", () => {
    expect(all(55_000n, 55_000n, 1n)).toEqual(["0.0055", "0.0055", "1.00e-7"]);
  });
});
