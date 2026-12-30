//! Coin tests. The quote token is the host's real Stellar Asset Contract
//! (register_stellar_asset_contract_v2), not a stand-in.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal, String,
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
        kol: Address::generate(&env),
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
    // The penalty goes to the holders, not to the creator.
    let s = t.coin.state();
    assert_eq!((s.creator_earnings, s.floor_vault), (500_000, 500_000 + penalty));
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

#[test]
fn a_bid_without_the_money_behind_it_is_refused() {
    let t = setup();
    let a = t.funded(10 * LOT);
    let h = t.coin.commitment_for(&a, &10, &BASE, &salt(&t.env, 1));
    for none in [0, -LOT] {
        assert_eq!(t.coin.try_commit(&a, &h, &none), Err(Ok(err(Error::BadEscrow))));
    }
    // The deposit is taken with the bid, so a promise isn't enough.
    assert!(t.coin.try_commit(&a, &h, &(11 * LOT)).is_err());
    assert!(t.coin.bid_of(&a).is_none());
    assert_eq!((t.coin.state().bids, t.usdc.balance(&a)), (0, 10 * LOT));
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

/// A thief signs everything with their own key. It opens nobody else's pocket.
#[test]
fn a_strangers_signature_takes_neither_coins_nor_earnings() {
    let t = setup();
    let a = settled(&t);
    let thief = Address::generate(&t.env);
    let before = (t.coin.balance(&a), t.coin.state());
    let signed = |fn_name: &str, args: soroban_sdk::Vec<soroban_sdk::Val>| {
        t.env.mock_auths(&[MockAuth { address: &thief, invoke: &MockAuthInvoke { contract: &t.coin.address, fn_name, args, sub_invokes: &[] } }]);
    };
    signed("transfer", (&a, &thief, 60i128).into_val(&t.env));
    assert!(t.coin.try_transfer(&a, &thief, &60).is_err());
    signed("redeem", (&a, 60i128).into_val(&t.env));
    assert!(t.coin.try_redeem(&a, &60).is_err());
    signed("withdraw_earnings", ().into_val(&t.env));
    assert!(t.coin.try_withdraw_earnings().is_err());
    assert_eq!((t.coin.balance(&a), t.coin.state()), before);
}

#[test]
fn nobody_cashes_in_coins_that_are_not_there() {
    let t = setup();
    let a = settled(&t);
    let empty = Address::generate(&t.env);
    assert_eq!(t.coin.try_redeem(&empty, &50), Err(Ok(err(Error::Balance))));
    // The winner has 100 coins, but the curve has sold none yet, so it has no money to buy any back with.
    assert_eq!(t.coin.try_sell(&a, &60, &0), Err(Ok(err(Error::BadQuantity))));
    let buyer = t.funded(1_000 * LOT);
    t.coin.buy(&buyer, &20, &t.coin.quote_buy(&20));
    assert_eq!(t.coin.try_sell(&a, &21, &0), Err(Ok(err(Error::BadQuantity))));
    assert_eq!(t.coin.try_sell(&empty, &20, &0), Err(Ok(err(Error::Balance))));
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
        kol: Address::generate(&env),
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

// ------------------------------------------------------------- a full book

#[test]
fn a_full_book_of_winners_settles() {
    // Tests run under the network's limits. One event for each winner took
    // `settle` past 16 KB of events near 54 winners, and with it every escrow.
    let t = setup();
    let who: std::vec::Vec<Address> = (0..64).map(|_| t.funded(LOT)).collect();
    for (i, a) in who.iter().enumerate() {
        t.bid(a, 3, BASE + 64 - i as i128, i as u8, LOT);
    }
    t.to_reveal();
    for (i, a) in who.iter().enumerate() {
        t.coin.reveal(a, &3, &(BASE + 64 - i as i128), &salt(&t.env, i as u8));
    }
    assert_eq!(t.coin.settle(), BASE + 1);
    let r = t.env.cost_estimate().resources();
    std::println!("settle, 64 winners: {} bytes of events, {} entries written, {} bytes written", r.contract_events_size_bytes, r.write_entries, r.write_bytes);
    assert!(r.contract_events_size_bytes < 8_192 && r.write_entries < 150);
    for a in &who {
        assert_eq!((t.coin.balance(a), t.coin.claim(a)), (3, LOT - 3 * (BASE + 1)));
    }
    let s = t.coin.state();
    assert_eq!((s.supply, s.auction_sold), (192, 192));
    assert_eq!(t.usdc.balance(&t.coin.address), 192 * (BASE + 1));
}

#[test]
fn a_creator_who_opens_one_of_many_bids_pays_for_the_others() {
    let t = setup();
    let fan = t.funded(100 * LOT);
    t.bid(&fan, 100, 500_000, 1, 5 * LOT);
    let mine: std::vec::Vec<Address> = (0..5).map(|_| t.funded(100 * LOT)).collect();
    for (i, a) in mine.iter().enumerate() {
        t.bid(a, 100, 90_000 * (i as i128 + 1), 10 + i as u8, 5 * LOT);
    }
    t.to_reveal();
    t.coin.reveal(&fan, &100, &500_000, &salt(&t.env, 1));
    t.coin.reveal(&mine[4], &100, &450_000, &salt(&t.env, 14));
    t.to_settle();
    t.coin.settle();
    // 4 closed bids x 5 USDC x 1%: into the floor, none of it to the creator.
    let s = t.coin.state();
    assert_eq!(s.creator_earnings, 200 * 450_000 / 2);
    assert_eq!(s.floor_vault, 200 * 450_000 / 2 + 4 * 5 * LOT / 100);
}

/// Not a defence, a limit, and SECURITY.md quotes it: bids are opened one by
/// one, so a creator with ten sealed bids can wait and open the one just below
/// a fan's. The fan pays more, though never more than their own bid.
#[test]
fn a_creator_who_waits_can_raise_the_price_up_to_a_fans_own_bid() {
    let opening = |ladder: bool| {
        let t = setup();
        let (a, b) = (t.funded(5 * LOT), t.funded(LOT));
        t.bid(&a, 100, 500_000, 1, 5 * LOT); // up to 5.00 USDC for 100 coins
        t.bid(&b, 100, 100_000, 2, LOT); // up to 1.00 USDC
        let mine: std::vec::Vec<Address> = (0..if ladder { 10 } else { 0 }).map(|_| t.funded(5 * LOT)).collect();
        for (i, x) in mine.iter().enumerate() {
            t.bid(x, 100, 49_000 * (i as i128 + 1), 10 + i as u8, 5 * LOT);
        }
        t.to_reveal();
        t.coin.reveal(&a, &100, &500_000, &salt(&t.env, 1));
        t.coin.reveal(&b, &100, &100_000, &salt(&t.env, 2));
        if ladder {
            t.coin.reveal(&mine[9], &100, &490_000, &salt(&t.env, 19));
        }
        t.to_settle();
        t.coin.settle();
        for x in [&a, &b].into_iter().chain(&mine) {
            let _ = t.coin.try_claim(x);
        }
        t.coin.withdraw_earnings();
        let spent = mine.iter().map(|x| 5 * LOT - t.usdc.balance(x)).sum::<i128>() - t.usdc.balance(&t.creator);
        (5 * LOT - t.usdc.balance(&a), t.coin.balance(&b), spent)
    };
    let (fair, b_coins, _) = opening(false);
    assert_eq!((fair, b_coins), (10_000_000, 100));
    let (raised, b_coins, spent) = opening(true);
    assert_eq!((raised, b_coins), (49_000_000, 0));
    assert!(raised <= 100 * 500_000);
    // Nine closed bids cost the creator 1% each; their own coins cost nothing,
    // because half of everything paid is theirs.
    assert_eq!(spent, 9 * 5 * LOT / 100);
}

#[test]
fn penalties_go_to_the_creator_when_nobody_holds_a_coin() {
    let t = setup();
    let a = t.funded(LOT);
    t.bid(&a, 10, BASE, 1, LOT);
    t.to_settle();
    t.coin.settle();
    let s = t.coin.state();
    assert_eq!((s.creator_earnings, s.floor_vault, s.supply), (LOT / 100, 0, 0));
}

#[test]
fn long_texts_that_would_leave_no_room_for_bids_are_refused() {
    let t = setup();
    for (title, media) in [(201, 0), (0, 301), (0, 60_000)] {
        let env = &t.env;
        let meta = Meta {
            slug: String::from_str(env, "X"),
            title: String::from_str(env, &"t".repeat(title)),
            media: String::from_str(env, &"m".repeat(media)),
            media_hash: BytesN::from_array(env, &[0u8; 32]),
            kind: 0,
        };
        let c = t.coin.config();
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(Coin, (Address::generate(env), Address::generate(env), meta, c));
        }));
        assert!(r.is_err());
    }
}

// ------------------------------------------------- the floor against the curve

const RICH: i128 = 1_000_000 * LOT;

/// An opening of `sold` coins at `price`, all to one bidder, who has collected.
fn opened(sold: u32, price: i128) -> (T, Address) {
    let t = setup();
    t.env.cost_estimate().budget().reset_unlimited();
    let a = t.funded(RICH);
    let lots = sold as i128 * price / LOT + 1;
    t.bid(&a, sold, price, 1, lots * LOT);
    t.to_reveal();
    t.coin.reveal(&a, &sold, &price, &salt(&t.env, 1));
    t.coin.settle();
    t.coin.claim(&a);
    (t, a)
}

/// The same, but somebody else sealed a bid and never opened it, and nobody has
/// collected yet. With `sold` 0 that sealed bid is the only one.
fn opened_with_a_sealed_bid(sold: u32, price: i128) -> (T, [Address; 2]) {
    let t = setup();
    t.env.cost_estimate().budget().reset_unlimited();
    let (a, b) = (t.funded(RICH), t.funded(LOT));
    t.bid(&b, 1, BASE, 2, LOT);
    if sold > 0 {
        t.bid(&a, sold, price, 1, (sold as i128 * price / LOT + 1) * LOT);
    }
    t.to_reveal();
    if sold > 0 {
        t.coin.reveal(&a, &sold, &price, &salt(&t.env, 1));
    }
    t.to_settle();
    t.coin.settle();
    (t, [a, b])
}

#[test]
fn a_page_can_show_every_part_of_a_buy() {
    let (t, _) = opened(200, BASE);
    let a = t.funded(RICH);
    // Right after an opening the floor part is the coins' share of the floor,
    // half the opening price; far up the curve it is a fifth of the price.
    let first = t.coin.quote_buy_parts(&1);
    assert!(first.price > BASE && first.price < BASE + BASE / 20);
    assert_eq!((first.floor, first.fee), (BASE / 2, first.price / 100));
    let mut a_fifth = false;
    for q in [1u32, 30, 200, 400, 1, 168] {
        let parts = t.coin.quote_buy_parts(&q);
        assert_eq!(parts.total, parts.price + parts.floor + parts.fee);
        assert_eq!(parts.total, t.coin.quote_buy(&q));
        a_fifth |= parts.floor == parts.price / 5;
        assert_eq!(t.coin.buy(&a, &q, &parts.total), parts.total);
        assert_eq!(t.coin.quote_sell(&q), parts.back);
        assert!(parts.back < parts.total);
    }
    assert!(a_fifth);
    assert!(t.coin.try_quote_buy_parts(&1).is_err(), "the curve is sold out");
    let q = 100;
    t.coin.sell(&a, &q, &0);
    let parts = t.coin.quote_buy_parts(&q);
    t.coin.buy(&a, &q, &parts.total);
    assert_eq!(t.coin.sell(&a, &q, &parts.back), parts.back);
}

#[test]
fn the_last_two_cannot_gain_from_the_reserve_that_a_redeem_releases() {
    for held in [1u32, 20, 300] {
        let (t, fan) = opened(200, BASE);
        let (a, b) = (t.funded(RICH), t.funded(RICH));
        t.coin.buy(&a, &held, &RICH);
        t.coin.redeem(&fan, &200);
        // `a` holds every coin there is, all from the curve. Whoever buys and
        // redeems now leaves the curve with fewer coins than it sold.
        for q in [1u32, 5, 150, 500] {
            for who in [&b, &a] {
                let before = (t.usdc.balance(who), t.coin.balance(who), t.coin.state());
                t.coin.buy(who, &q, &RICH);
                t.coin.redeem(who, &(q as i128));
                let s = sound(&t, &before.2);
                assert_eq!((t.coin.balance(who), s.curve_sold), (before.1, held));
                assert!(t.usdc.balance(who) < before.0, "{q} coins, {held} held");
            }
        }
        t.coin.redeem(&a, &(held as i128));
        t.coin.withdraw_earnings();
        assert_eq!(t.usdc.balance(&t.coin.address), 0);
    }
}

#[test]
fn an_opening_nobody_won_still_trades_and_empties() {
    let (t, [a, late]) = opened_with_a_sealed_bid(0, 0);
    let s = t.coin.state();
    assert_eq!((s.clearing_price, s.supply, s.floor_vault, s.creator_earnings), (0, 0, 0, LOT / 100));
    assert_eq!(t.coin.floor_price(), 0);
    assert!(t.coin.try_quote_sell(&1).is_err());
    assert!(t.coin.try_redeem(&a, &1).is_err());
    // The first buy meets a supply of 0.
    let parts = t.coin.quote_buy_parts(&7);
    assert_eq!(parts.floor, parts.price / 5);
    assert_eq!(t.coin.buy(&a, &7, &parts.total), parts.total);
    sound(&t, &s);
    t.coin.sell(&a, &3, &0);
    t.coin.redeem(&a, &4);
    let s = sound(&t, &s);
    assert_eq!((s.supply, s.curve_sold, s.floor_vault, s.curve_reserve), (0, 0, 0, 0));
    t.coin.withdraw_earnings();
    assert_eq!(t.coin.claim(&late), LOT - LOT / 100);
    assert_eq!(t.usdc.balance(&t.coin.address), 0);
}

#[test]
fn after_a_rise_and_a_fall_nobody_drains_the_floor() {
    let (t, fan) = opened(200, BASE);
    let crowd = t.funded(RICH);
    for _ in 0..32 {
        t.coin.buy(&crowd, &25, &RICH);
    }
    for _ in 0..30 {
        t.coin.sell(&crowd, &25, &0);
    }
    let s = t.coin.state();
    let share = s.floor_vault * 200 / s.supply;
    // The floor per coin is above the curve's price now: the place to buy
    // cheap and sell to the floor, in small steps, in a block, or by redeeming.
    let thief = t.funded(RICH);
    for q in [1u32, 7, 40, 250, 750] {
        let q = q.min(800 - t.coin.state().curve_sold);
        let cost = t.coin.quote_buy(&q);
        assert_eq!(t.coin.buy(&thief, &q, &cost), cost);
        for i in 0..q {
            if i % 2 == 0 && t.coin.state().curve_sold > 0 {
                t.coin.sell(&thief, &1, &0);
            } else {
                t.coin.redeem(&thief, &1);
            }
        }
        assert!(t.usdc.balance(&thief) < RICH, "{q} coins at once made money");
    }
    let s = t.coin.state();
    assert!(s.floor_vault * 200 / s.supply >= share);
    assert!(t.coin.redeem(&fan, &200) >= share - share / 100 - 1);
}

#[test]
fn when_everybody_leaves_nothing_stays_behind() {
    for last_redeems in [false, true] {
        let (t, fan) = opened(200, BASE);
        let crowd = t.funded(RICH);
        for _ in 0..20 {
            t.coin.buy(&crowd, &25, &RICH);
        }
        if last_redeems {
            t.coin.redeem(&crowd, &500);
            t.coin.redeem(&fan, &200);
        } else {
            t.coin.redeem(&fan, &200);
            while t.coin.balance(&crowd) > 0 {
                t.coin.sell(&crowd, &25, &0);
            }
        }
        t.coin.withdraw_earnings();
        let s = t.coin.state();
        assert_eq!((s.supply, s.curve_sold, s.floor_vault, s.curve_reserve), (0, 0, 0, 0));
        assert_eq!(t.usdc.balance(&t.coin.address), 0);
        // And the coin still trades: the next buyer pays the curve from its start.
        t.coin.buy(&crowd, &10, &RICH);
        assert_eq!(t.coin.state().supply, 10);
    }
}

/// Known, and written into SECURITY.md: whoever holds every coin there is gets
/// more by redeeming than by selling. `sell` pays the curve's price and leaves
/// the floor, which then goes to the creator; `redeem` pays out both.
#[test]
fn the_holder_of_every_coin_gets_more_by_redeeming_than_by_selling() {
    let leave = |redeem: bool| {
        let (t, [a, _]) = opened_with_a_sealed_bid(0, 0);
        t.coin.buy(&a, &5, &RICH);
        let s = t.coin.state();
        let (all, quoted) = (s.floor_vault + s.curve_reserve, t.coin.quote_sell(&5));
        let paid = if redeem { t.coin.redeem(&a, &5) } else { t.coin.sell(&a, &5, &0) };
        let to_creator = t.coin.state().creator_earnings - s.creator_earnings;
        assert_eq!(paid + to_creator, all, "nothing is lost, it only goes elsewhere");
        (paid, all, quoted)
    };
    let ((sold, all, quoted), (redeemed, ..)) = (leave(false), leave(true));
    assert_eq!(sold, quoted);
    assert_eq!(redeemed, all - all / 100);
    assert!(redeemed > sold);
}

/// xorshift: the same runs every time.
struct Dice(u64);
impl Dice {
    fn roll(&mut self, n: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % n
    }
}

/// What every step must keep, whoever makes it.
fn sound(t: &T, before: &State) -> State {
    let s = t.coin.state();
    assert!(s.floor_vault >= 0 && s.curve_reserve >= 0 && s.supply >= s.curve_sold as i128);
    let owed: i128 = t.coin.book().iter().map(|b| b.refund).sum();
    assert_eq!(t.usdc.balance(&t.coin.address), s.floor_vault + s.curve_reserve + s.creator_earnings + owed);
    if s.supply > 0 && before.supply > 0 {
        assert!(s.floor_vault * before.supply >= before.floor_vault * s.supply, "the floor per coin fell");
    }
    s
}

/// One random step of one of `who`. 0-3 buy, 4-5 sell, 6 redeem, 7 transfer, 8 burn.
fn step(t: &T, d: &mut Dice, who: &[Address], burns: bool) {
    let a = &who[d.roll(who.len() as u64) as usize];
    let s = t.coin.state();
    let have = t.coin.balance(a);
    let size = [1u32, 2, 9, 40, 160, 400][d.roll(6) as usize];
    match d.roll(if burns { 9 } else { 8 }) {
        0..=3 => {
            let q = size.min(800 - s.curve_sold);
            if q > 0 {
                let cost = t.coin.quote_buy(&q);
                assert_eq!(t.coin.buy(a, &q, &cost), cost);
            }
        }
        4..=5 => {
            let q = size.min(s.curve_sold).min(have as u32);
            if q > 0 {
                let out = t.coin.quote_sell(&q);
                assert_eq!(t.coin.sell(a, &q, &out), out);
            }
        }
        6 if have > 0 => {
            t.coin.redeem(a, &have.min(size as i128));
        }
        7 if have > 0 => t.coin.transfer(a, &who[0], &have.min(size as i128)),
        8 if have > 0 => t.coin.burn(a, &have.min(size as i128)),
        _ => {}
    }
}

/// Everybody in `who` leaves, by whatever pays more for the next coin.
fn leave(t: &T, d: &mut Dice, who: &[Address]) {
    for a in who {
        while t.coin.balance(a) > 0 {
            let (s, have) = (t.coin.state(), t.coin.balance(a));
            let q = (1 + d.roll(60) as i128).min(have);
            if s.curve_sold > 0 && t.coin.quote_sell(&1) >= t.coin.floor_price() - t.coin.floor_price() / 100 - 1 {
                t.coin.sell(a, &(q as u32).min(s.curve_sold), &0);
            } else {
                t.coin.redeem(a, &q);
            }
            sound(t, &s);
        }
    }
}

/// Why no round trip can pay: no call lowers floor_vault / supply (a buy brings
/// at least its share, a sale or redeem takes at most its share), and a sale
/// takes from the reserve what the curve says and no more. So once somebody
/// who came with no coins has left with none, supply is what it was, and both
/// the vault and the reserve hold at least what they held.
///
/// The rule this replaced, "a fifth, or the share minus the curve price", lost
/// up to 28.49 USDC to one attacker in 60,000 random runs of a copy of this
/// maths, and the floor per coin fell in 657 of them. This one: never.
#[test]
fn no_round_trip_pays_and_everything_can_be_taken_out() {
    for seed in 1..=60u64 {
        let mut d = Dice(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let price = [BASE, 12_345, 500_000][d.roll(3) as usize];
        let (t, [fan, late]) = opened_with_a_sealed_bid([0, 1, 3, 50, 200][d.roll(5) as usize], price);
        let crowd = [fan, t.funded(RICH), t.funded(RICH)];
        for _ in 0..d.roll(25) {
            let before = t.coin.state();
            step(&t, &mut d, &crowd, true);
            sound(&t, &before);
        }
        // One attacker, two accounts, nobody in between.
        let bad = [t.funded(RICH), t.funded(RICH)];
        let start = t.coin.state();
        for _ in 0..1 + d.roll(20) {
            let before = t.coin.state();
            step(&t, &mut d, &bad, false);
            sound(&t, &before);
        }
        leave(&t, &mut d, &bad);
        sound(&t, &start);
        assert!(t.usdc.balance(&bad[0]) + t.usdc.balance(&bad[1]) <= 2 * RICH, "seed {seed}: a round trip paid");
        leave(&t, &mut d, &crowd);
        // The refunds of the opening, collected last of all.
        t.coin.claim(&late);
        if t.coin.bid_of(&crowd[0]).is_some() {
            t.coin.claim(&crowd[0]);
        }
        t.coin.withdraw_earnings();
        assert_eq!(t.usdc.balance(&t.coin.address), 0, "seed {seed}: money stayed behind");
    }
}
