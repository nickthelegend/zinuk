//! Zinuk's 16-segment weighted bonding curve.
//!
//! Ported from the NEAR edition (projects/juno-near/packages/contract/src/curve.rs),
//! which in turn ports juno-wif/stylus/curve-math. The only change: the base
//! price is a parameter (quote-token stroops per whole coin) instead of a
//! constant, so the same maths prices a moment coin in USDC on Stellar.
//!
//! Price climbs from `base` to 100 x `base` across `supply` whole coins in 16
//! segments whose sizes grow by 1.2x. Within a segment price is linear, so a
//! range costs a trapezoid. Buys round up and sells round down, so a round
//! trip can never pay out more than it took in.

const WAD: u128 = 1_000_000_000_000_000_000;
const CAP: u128 = 100 * WAD;
const WEIGHTS: [u128; 16] = [
    1000000, 1200000, 1440000, 1728000, 2073600, 2488320, 2985984, 3583181, 4299817, 5159780,
    6191736, 7430084, 8916100, 10699321, 12839185, 15407022,
];
const WEIGHT_SUM: u128 = 87442130;

fn sqrt(x: u128) -> u128 {
    if x < 2 {
        return x;
    }
    let mut r = 1u128 << ((128 - x.leading_zeros() + 1) / 2);
    loop {
        let next = (r + x / r) / 2;
        if next >= r {
            return r;
        }
        r = next;
    }
}

/// Segment boundary prices (17) and segment sizes (16) for `supply` coins.
pub fn table(base: u128, supply: u128) -> ([u128; 17], [u128; 16]) {
    // 16th root of 100 (four nested square roots), as a WAD fixed point.
    let mut root = CAP;
    for _ in 0..4 {
        root = sqrt(root * WAD);
    }
    let mut prices = [0u128; 17];
    prices[0] = base;
    for i in 1..=16 {
        let p = prices[i - 1];
        let rem = root % WAD;
        prices[i] = p * (root / WAD) + (p / WAD) * rem + (p % WAD) * rem / WAD;
    }
    let mut sizes = [0u128; 16];
    let mut used = 0;
    for i in 0..15 {
        sizes[i] = supply * WEIGHTS[i] / WEIGHT_SUM;
        used += sizes[i];
    }
    sizes[15] = supply - used;
    (prices, sizes)
}

fn seg_cost(p: u128, dp: u128, s: u128, a: u128, x: u128, up: bool) -> u128 {
    let base = x * p;
    let numerator = dp * x * (2 * a + x);
    let denominator = 2 * s;
    base + if up {
        (numerator + denominator - 1) / denominator
    } else {
        numerator / denominator
    }
}

/// Cost of coins `sold .. sold + quantity` on a curve of `supply` coins.
/// Returns None if the range runs past the curve.
pub fn range_cost(base: u128, supply: u128, sold: u128, quantity: u128, up: bool) -> Option<u128> {
    if quantity == 0 || sold + quantity > supply {
        return None;
    }
    let (prices, sizes) = table(base, supply);
    let from = sold;
    let to = sold + quantity;
    let mut start = 0;
    let mut total = 0;
    for k in 0..16 {
        if start >= to {
            break;
        }
        let end = start + sizes[k];
        if end > from && sizes[k] > 0 {
            let lo = if from > start { from } else { start };
            let hi = if to < end { to } else { end };
            total += seg_cost(prices[k], prices[k + 1] - prices[k], sizes[k], lo - start, hi - lo, up);
        }
        start = end;
    }
    Some(total)
}

/// Spot price of the next coin (the marginal price at `sold`).
pub fn spot(base: u128, supply: u128, sold: u128) -> u128 {
    if sold >= supply {
        return table(base, supply).0[16];
    }
    range_cost(base, supply, sold, 1, true).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Same fixture values as the NEAR edition (base 1e20, 800 coins), so the
    /// port is checked number for number.
    #[test]
    fn matches_the_near_edition_exactly() {
        let base = 100_000_000_000_000_000_000u128;
        let (prices, sizes) = table(base, 800);
        assert_eq!(sizes.iter().sum::<u128>(), 800);
        assert!(prices.windows(2).all(|w| w[1] >= w[0]));
        assert_eq!(range_cost(base, 800, 0, 1, true), Some(101852896845351800139));
        assert_eq!(range_cost(base, 800, 100, 25, true), Some(18539463988387537570164));
        assert_eq!(range_cost(base, 800, 799, 1, true), Some(9991663140311081779785));
    }

    #[test]
    fn sells_never_pay_more_than_buys_cost() {
        let base = 10_000u128; // 0.001 USDC in stroops
        for sold in (0..775).step_by(25) {
            assert!(range_cost(base, 800, sold, 25, false).unwrap() <= range_cost(base, 800, sold, 25, true).unwrap());
        }
        assert_eq!(range_cost(base, 800, 790, 11, true), None);
        assert_eq!(range_cost(base, 800, 0, 0, true), None);
    }

    #[test]
    fn whole_curve_costs_a_testnet_sized_amount() {
        // Buying all 800 coins at base 0.001 USDC costs ~19 USDC.
        let total = range_cost(10_000, 800, 0, 800, true).unwrap();
        assert!(total > 100_000_000 && total < 500_000_000, "total {total}");
    }
}
