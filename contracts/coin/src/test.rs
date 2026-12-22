//! Coin tests. The quote token is the host's real Stellar Asset Contract
//! (register_stellar_asset_contract_v2), not a stand-in.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

const LOT: i128 = 10_000_000; // 1 USDC
const BASE: i128 = 10_000; // 0.001 USDC

struct T {
    env: Env,
    coin: CoinClient<'static>,
    usdc: TokenClient<'static>,
    usdc_admin: StellarAssetClient<'static>,
    creator: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let usdc = TokenClient::new(&env, &sac.address());
    let usdc_admin = StellarAssetClient::new(&env, &sac.address());
    let creator = Address::generate(&env);
    let factory = Address::generate(&env);
    let meta = Meta {
        slug: String::from_str(&env, "SUNSET"),
        title: String::from_str(&env, "Sunset at the pier"),
        media: String::from_str(&env, "/media/abc.webm"),
        media_hash: BytesN::from_array(&env, &[7u8; 32]),
        kind: 0,
    };
    let config = Config {
        quote: sac.address(),
        commit_secs: 600,
        reveal_secs: 600,
        auction_units: 200,
        curve_units: 800,
        base_price: BASE,
        escrow_lot: LOT,
        max_bids: 64,
    };
    let id = env.register(Coin, (factory, creator.clone(), meta, config));
    let coin = CoinClient::new(&env, &id);
    T { env, coin, usdc, usdc_admin, creator }
}

fn salt(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

impl T {
    fn funded(&self, amount: i128) -> Address {
        let a = Address::generate(&self.env);
        self.usdc_admin.mint(&a, &amount);
        a
    }
    fn bid(&self, who: &Address, amount: u32, price: i128, n: u8, escrow: i128) {
        let h = self.coin.commitment_for(who, &amount, &price, &salt(&self.env, n));
        self.coin.commit(who, &h, &escrow);
    }
    fn to_reveal(&self) {
        self.env.ledger().set_timestamp(1_000_000 + 600);
    }
    fn to_settle(&self) {
        self.env.ledger().set_timestamp(1_000_000 + 1_200);
    }
}

#[test]
fn uniform_clearing_price_and_refunds() {
    let t = setup();
    let (a, b, c) = (t.funded(100 * LOT), t.funded(100 * LOT), t.funded(100 * LOT));
    // a: 120 @ 0.05, b: 60 @ 0.04, c: 50 @ 0.03 -> 200 units, c partially filled at 0.03
    t.bid(&a, 120, 500_000, 1, 10 * LOT);
    t.bid(&b, 60, 400_000, 2, 3 * LOT);
    t.bid(&c, 50, 300_000, 3, 2 * LOT);
    // Bids are sealed: the contract only holds hashes + escrow.
    assert_eq!(t.coin.bid_of(&a).unwrap().amount, 0);
    assert_eq!(t.coin.phase(), 0);
    t.to_reveal();
    assert_eq!(t.coin.phase(), 1);
    t.coin.reveal(&a, &120, &500_000, &salt(&t.env, 1));
    t.coin.reveal(&b, &60, &400_000, &salt(&t.env, 2));
    t.coin.reveal(&c, &50, &300_000, &salt(&t.env, 3));
    t.to_settle();
    let clearing = t.coin.settle();
    assert_eq!(clearing, 300_000, "every winner pays the lowest winning price");
    assert_eq!(t.coin.balance(&a), 120);
    assert_eq!(t.coin.balance(&b), 60);
    assert_eq!(t.coin.balance(&c), 20);
    let s = t.coin.state();
    assert_eq!(s.supply, 200);
    assert_eq!(s.auction_sold, 200);
    let proceeds = 200 * 300_000;
    assert_eq!(s.floor_vault, proceeds / 2);
    assert_eq!(s.creator_earnings, proceeds - proceeds / 2);
    // Refunds: escrow minus allocated x clearing.
    assert_eq!(t.coin.claim(&a), 10 * LOT - 120 * 300_000);
    assert_eq!(t.coin.claim(&b), 3 * LOT - 60 * 300_000);
    assert_eq!(t.coin.claim(&c), 2 * LOT - 20 * 300_000);
    assert_eq!(t.usdc.balance(&t.coin.address), proceeds);
    assert_eq!(t.coin.phase(), 3);
}

#[test]
fn undersubscribed_auction_clears_at_the_lowest_bid() {
    let t = setup();
    let a = t.funded(10 * LOT);
    t.bid(&a, 50, 200_000, 1, LOT);
    t.to_reveal();
    t.coin.reveal(&a, &50, &200_000, &salt(&t.env, 1));
    t.to_settle();
    assert_eq!(t.coin.settle(), 200_000);
    assert_eq!(t.coin.state().auction_sold, 50);
}

#[test]
fn snipe_attack_commit_after_window_is_refused() {
    let t = setup();
    let a = t.funded(10 * LOT);
    t.to_reveal();
    let h = t.coin.commitment_for(&a, &10, &BASE, &salt(&t.env, 9));
    assert_eq!(t.coin.try_commit(&a, &h, &LOT), Err(Ok(err(Error::CommitClosed))));
}

#[test]
fn snipe_attack_early_reveal_and_early_curve_buy_are_refused() {
    let t = setup();
    let a = t.funded(10 * LOT);
    t.bid(&a, 10, 100_000, 1, LOT);
    // Revealing during the commit window would let others see and outbid.
    assert_eq!(t.coin.try_reveal(&a, &10, &100_000, &salt(&t.env, 1)), Err(Ok(err(Error::RevealWindow))));
    // Nobody can buy on the curve before the auction price is set.
    assert_eq!(t.coin.try_buy(&a, &1, &LOT), Err(Ok(err(Error::NotSettled))));
    // Nor settle early.
    t.to_reveal();
    assert_eq!(t.coin.try_settle(), Err(Ok(err(Error::SettleWindow))));
}

#[test]
fn settles_as_soon_as_every_bid_is_open() {
    let t = setup();
    let (a, b) = (t.funded(10 * LOT), t.funded(10 * LOT));
    t.bid(&a, 150, 200_000, 1, 3 * LOT);
    t.bid(&b, 100, 100_000, 2, LOT);
    t.to_reveal();
    t.coin.reveal(&a, &150, &200_000, &salt(&t.env, 1));
    // b still holds a sealed bid, so nobody can close the door on it.
    assert_eq!(t.coin.phase(), 1);
    assert_eq!(t.coin.try_settle(), Err(Ok(err(Error::SettleWindow))));
    t.coin.reveal(&b, &100, &100_000, &salt(&t.env, 2));
    // Every envelope is open: nothing can change any more, so it settles now.
    assert_eq!(t.coin.phase(), 2);
    assert_eq!(t.coin.settle(), 100_000);
    assert_eq!((t.coin.balance(&a), t.coin.balance(&b)), (150, 50));
}

#[test]
fn early_settle_attacks_are_refused() {
    let t = setup();
    let a = t.funded(10 * LOT);
    // Before anyone has bid, revealed == bids == 0. That must not count as
    // "every bid is open" while the commit window is still running.
    assert_eq!(t.coin.try_settle(), Err(Ok(err(Error::SettleWindow))));
    t.bid(&a, 10, 100_000, 1, LOT);
    assert_eq!(t.coin.try_settle(), Err(Ok(err(Error::SettleWindow))));
    t.to_reveal();
    t.coin.reveal(&a, &10, &100_000, &salt(&t.env, 1));
    t.coin.settle();
    // After an early settle, inside what was the reveal window, no late bid
    // gets in, nothing opens twice and nothing settles twice.
    let late = t.funded(10 * LOT);
    let h = t.coin.commitment_for(&late, &10, &200_000, &salt(&t.env, 5));
    assert_eq!(t.coin.try_commit(&late, &h, &LOT), Err(Ok(err(Error::CommitClosed))));
    assert_eq!(t.coin.try_reveal(&a, &10, &100_000, &salt(&t.env, 1)), Err(Ok(err(Error::AlreadyRevealed))));
    assert_eq!(t.coin.try_settle(), Err(Ok(err(Error::AlreadySettled))));
}

#[test]
fn an_opening_nobody_bid_on_settles_when_bids_close() {
    let t = setup();
    t.to_reveal();
    assert_eq!(t.coin.phase(), 2);
    assert_eq!(t.coin.settle(), 0);
    let s = t.coin.state();
    assert_eq!((s.supply, s.curve_base, s.floor_vault), (0, BASE, 0));
}

#[test]
fn the_book_lists_every_bid_in_commit_order() {
    let t = setup();
    let (a, b, c) = (t.funded(10 * LOT), t.funded(10 * LOT), t.funded(10 * LOT));
    t.bid(&b, 10, 100_000, 2, LOT);
    t.bid(&a, 20, 200_000, 1, LOT);
    t.bid(&c, 30, 300_000, 3, 2 * LOT);
    let book = t.coin.book();
    assert_eq!(book.len(), 3);
    assert_eq!(book.get(0).unwrap().bidder, b);
    assert_eq!(book.get(1).unwrap().bidder, a);
    assert_eq!(book.get(2).unwrap().escrow, 2 * LOT);
    // The book leaks nothing while bids are sealed.
    assert!(book.iter().all(|x| x.amount == 0 && x.max_price == 0 && !x.revealed));
    assert_eq!(t.coin.bid(&1).unwrap().bidder, a);
    assert_eq!(t.coin.bid(&3), None);
}

#[test]
fn late_reveal_is_refused_and_unrevealed_bid_pays_one_percent() {
    let t = setup();
    let (a, b) = (t.funded(10 * LOT), t.funded(10 * LOT));
    t.bid(&a, 10, 100_000, 1, LOT);
    t.bid(&b, 10, 900_000, 2, 9 * LOT);
    t.to_reveal();
    t.coin.reveal(&a, &10, &100_000, &salt(&t.env, 1));
    t.to_settle();
    // b waited to see the result before revealing: too late.
    assert_eq!(t.coin.try_reveal(&b, &10, &900_000, &salt(&t.env, 2)), Err(Ok(err(Error::RevealWindow))));
    t.coin.settle();
    assert_eq!(t.coin.balance(&b), 0);
    let penalty = 9 * LOT / 100;
    assert_eq!(t.coin.claim(&b), 9 * LOT - penalty);
    assert_eq!(t.coin.state().creator_earnings, penalty + (10 * 100_000 - 10 * 100_000 / 2));
}

#[test]
fn double_claim_is_refused() {
    let t = setup();
    let a = t.funded(10 * LOT);
    t.bid(&a, 10, 100_000, 1, 2 * LOT);
    t.to_reveal();
    t.coin.reveal(&a, &10, &100_000, &salt(&t.env, 1));
    t.to_settle();
    t.coin.settle();
    t.coin.claim(&a);
    assert_eq!(t.coin.try_claim(&a), Err(Ok(err(Error::NothingToClaim))));
    assert_eq!(t.coin.try_settle(), Err(Ok(err(Error::AlreadySettled))));
}

#[test]
fn claim_before_settle_is_refused() {
    let t = setup();
    let a = t.funded(10 * LOT);
    t.bid(&a, 10, 100_000, 1, LOT);
    assert_eq!(t.coin.try_claim(&a), Err(Ok(err(Error::NotSettled))));
}

#[test]
fn copied_commitment_cannot_be_revealed_by_someone_else() {
    let t = setup();
    let (victim, thief) = (t.funded(10 * LOT), t.funded(10 * LOT));
    let h = t.coin.commitment_for(&victim, &10, &100_000, &salt(&t.env, 1));
    t.coin.commit(&victim, &h, &LOT);
    t.coin.commit(&thief, &h, &LOT); // same hash, posted by the thief
    t.to_reveal();
    assert_eq!(t.coin.try_reveal(&thief, &10, &100_000, &salt(&t.env, 1)), Err(Ok(err(Error::HashMismatch))));
}

#[test]
fn reveal_must_fit_escrow_and_match_hash() {
    let t = setup();
    let a = t.funded(10 * LOT);
    let h = t.coin.commitment_for(&a, &100, &500_000, &salt(&t.env, 1));
    t.coin.commit(&a, &h, &LOT); // 1 USDC escrow cannot cover 100 x 0.05
    t.to_reveal();
    assert_eq!(t.coin.try_reveal(&a, &100, &500_001, &salt(&t.env, 1)), Err(Ok(err(Error::HashMismatch))));
    assert_eq!(t.coin.try_reveal(&a, &100, &500_000, &salt(&t.env, 1)), Err(Ok(err(Error::EscrowTooSmall))));
}

#[test]
fn bid_rules() {
    let t = setup();
    let a = t.funded(10 * LOT);
    let h = t.coin.commitment_for(&a, &10, &BASE, &salt(&t.env, 1));
    assert_eq!(t.coin.try_commit(&a, &h, &(LOT + 1)), Err(Ok(err(Error::BadEscrow))));
    t.coin.commit(&a, &h, &LOT);
    assert_eq!(t.coin.try_commit(&a, &h, &LOT), Err(Ok(err(Error::DuplicateBid))));
    let b = t.funded(10 * LOT);
    let hb = t.coin.commitment_for(&b, &10, &(BASE - 1), &salt(&t.env, 2));
    t.coin.commit(&b, &hb, &LOT);
    t.to_reveal();
    assert_eq!(t.coin.try_reveal(&b, &10, &(BASE - 1), &salt(&t.env, 2)), Err(Ok(err(Error::BadBid))));
}

fn settled(t: &T) -> Address {
    let a = t.funded(1_000 * LOT);
    t.bid(&a, 100, 100_000, 1, LOT);
    t.to_reveal();
    t.coin.reveal(&a, &100, &100_000, &salt(&t.env, 1));
    t.to_settle();
    t.coin.settle();
    a
}

#[test]
fn curve_buy_sell_and_floor() {
    let t = setup();
    let _a = settled(&t);
    let buyer = t.funded(1_000 * LOT);
    let cost = t.coin.quote_buy(&50);
    assert_eq!(t.coin.try_buy(&buyer, &50, &(cost - 1)), Err(Ok(err(Error::Slippage))));
    let paid = t.coin.buy(&buyer, &50, &cost);
    assert_eq!(paid, cost);
    assert_eq!(t.coin.balance(&buyer), 50);
    let floor_before = t.coin.state().floor_vault;
    let out = t.coin.quote_sell(&20);
    assert!(out > 0 && out < cost);
    assert_eq!(t.coin.sell(&buyer, &20, &out), out);
    assert_eq!(t.coin.balance(&buyer), 30);
    assert!(t.coin.state().floor_vault >= floor_before, "fees top up the floor");
    // The contract always holds what it owes: floor + reserve + creator earnings.
    let s = t.coin.state();
    assert!(t.usdc.balance(&t.coin.address) >= s.floor_vault + s.curve_reserve + s.creator_earnings);
}

#[test]
fn round_trip_never_profits() {
    let t = setup();
    let _a = settled(&t);
    let buyer = t.funded(1_000 * LOT);
    let start = t.usdc.balance(&buyer);
    let cost = t.coin.quote_buy(&100);
    t.coin.buy(&buyer, &100, &cost);
    let out = t.coin.quote_sell(&100);
    t.coin.sell(&buyer, &100, &out);
    assert!(t.usdc.balance(&buyer) < start);
}

#[test]
fn redeem_pays_pro_rata_from_the_floor() {
    let t = setup();
    let a = settled(&t);
    let s = t.coin.state();
    let expected = s.floor_vault * 40 / s.supply;
    let got = t.coin.redeem(&a, &40);
    assert_eq!(got, expected - expected / 100);
    assert_eq!(t.coin.balance(&a), 60);
    assert_eq!(t.coin.try_redeem(&a, &61), Err(Ok(err(Error::Balance))));
}

#[test]
fn creator_earnings_only_to_creator() {
    let t = setup();
    let _a = settled(&t);
    let earned = t.coin.state().creator_earnings;
    assert_eq!(t.coin.withdraw_earnings(), earned);
    assert_eq!(t.usdc.balance(&t.creator), earned);
    assert_eq!(t.coin.try_withdraw_earnings(), Err(Ok(err(Error::NothingToClaim))));
}

#[test]
fn sep41_transfer_approve_and_perks() {
    let t = setup();
    let a = settled(&t);
    let b = Address::generate(&t.env);
    t.coin.transfer(&a, &b, &30);
    assert_eq!(t.coin.balance(&b), 30);
    let spender = Address::generate(&t.env);
    let exp = t.env.ledger().sequence() + 100;
    t.coin.approve(&b, &spender, &10, &exp);
    t.coin.transfer_from(&spender, &b, &a, &10);
    assert_eq!(t.coin.allowance(&b, &spender), 0);
    assert_eq!(t.coin.try_transfer_from(&spender, &b, &a, &1), Err(Ok(err(Error::Allowance))));
    assert_eq!(t.coin.try_transfer(&b, &a, &21), Err(Ok(err(Error::Balance))));
    let p = t.coin.perks(&b);
    assert!(p.priority && p.call_discount_bps == 2_000 && !p.drops);
    assert!(t.coin.perks(&a).drops);
    assert_eq!(t.coin.decimals(), 0);
}

#[test]
fn bad_config_is_refused() {
    let env = Env::default();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let meta = Meta {
        slug: String::from_str(&env, "X"),
        title: String::from_str(&env, "X"),
        media: String::from_str(&env, ""),
        media_hash: BytesN::from_array(&env, &[0u8; 32]),
        kind: 0,
    };
    let config = Config {
        quote: sac.address(),
        commit_secs: 5,
        reveal_secs: 600,
        auction_units: 200,
        curve_units: 800,
        base_price: BASE,
        escrow_lot: LOT,
        max_bids: 64,
    };
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(Coin, (Address::generate(&env), Address::generate(&env), meta, config));
    }));
    assert!(r.is_err());
}

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

#[test]
fn floor_arbitrage_after_a_rich_auction_is_unprofitable() {
    // A high clearing price puts 0.025 USDC per coin in the floor. If the
    // curve started at base (0.001), a buyer could buy cheap and sell into
    // the floor. The curve starts at the clearing price instead.
    let t = setup();
    let a = t.funded(1_000 * LOT);
    t.bid(&a, 200, 500_000, 1, 10 * LOT);
    t.to_reveal();
    t.coin.reveal(&a, &200, &500_000, &salt(&t.env, 1));
    t.to_settle();
    t.coin.settle();
    assert_eq!(t.coin.state().curve_base, 500_000);
    for q in [1u32, 10, 50, 200] {
        let arb = t.funded(1_000 * LOT);
        let start = t.usdc.balance(&arb);
        let cost = t.coin.quote_buy(&q);
        t.coin.buy(&arb, &q, &cost);
        let out = t.coin.quote_sell(&q);
        t.coin.sell(&arb, &q, &out);
        assert!(t.usdc.balance(&arb) < start, "q={q} profited");
    }
}
