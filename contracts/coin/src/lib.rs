//! Zinuk moment coin: one contract per moment (or creator, or startup).
//!
//! Life of a coin:
//! 1. **Sealed-bid opening auction.** During the commit window anyone posts a
//!    hash of (bidder, amount, max price, salt) plus an escrow. Nobody can see
//!    the bids, so nobody can snipe them. During the reveal window bidders open
//!    their bids. `settle` sorts the revealed bids by max price and fills
//!    `auction_units` coins at ONE clearing price (the lowest winning max
//!    price), so every winner pays the same. Bids that are never revealed lose
//!    1% of their escrow to the floor vault and get the rest back. Settlement opens
//!    when the reveal window ends, or as soon as every bid has been opened:
//!    no bid can be added or changed after that point, so waiting adds nothing.
//! 2. **Curve.** After settlement the coin trades on Zinuk's 16-segment curve
//!    (see `curve.rs`) in the quote token (USDC on testnet).
//! 3. **Floor vault.** Half the auction proceeds, a floor part on top of every
//!    curve buy (20% of its price, or the vault's share per coin if that is
//!    more) and half of every 1% trade fee go into a floor vault. Any holder can
//!    redeem coins against it pro rata at any time, and a sell never pays less
//!    than the floor (minus the fee). What the vault holds per coin never falls:
//!    see `buy_math`.
//!
//! The coin itself is a SEP-41 token (0 decimals, whole coins), so it can be
//! sent, gifted or held by any Stellar account or contract.
#![no_std]

mod curve;
#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    xdr::ToXdr, Address, Bytes, BytesN, Env, IntoVal, Map, MuxedAddress, String, Symbol, Val, Vec,
};

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 60 * DAY_LEDGERS;
const BUMP: u32 = 30 * DAY_LEDGERS;
/// Unrevealed bids forfeit this share of escrow (basis points).
pub const NO_REVEAL_PENALTY_BPS: i128 = 100;
pub const MAX_BIDS_CAP: u32 = 64;
/// Longest texts, in bytes. They share one 64 KB entry with the list of
/// bidders, so a long text would leave no room for bids.
pub const MAX_SLUG: u32 = 12;
pub const MAX_TITLE: u32 = 200;
pub const MAX_MEDIA: u32 = 300;
/// "did:plc:" and 24 characters.
pub const MAX_DID: u32 = 32;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    CommitClosed = 1,
    DuplicateBid = 2,
    TooManyBids = 3,
    BadEscrow = 4,
    RevealWindow = 5,
    NoBid = 6,
    AlreadyRevealed = 7,
    HashMismatch = 8,
    BadBid = 9,
    EscrowTooSmall = 10,
    SettleWindow = 11,
    AlreadySettled = 12,
    NotSettled = 13,
    NothingToClaim = 14,
    BadQuantity = 15,
    Slippage = 16,
    Balance = 17,
    Allowance = 18,
    NotCreator = 19,
    Reserve = 20,
    BadConfig = 21,
    NotVerified = 22,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Meta {
    /// Short handle, also the token symbol (upper-cased by the app).
    pub slug: String,
    pub title: String,
    /// Where the moment's video lives (app storage URL).
    pub media: String,
    /// sha256 of the video bytes, so the coin pins the exact moment.
    pub media_hash: BytesN<32>,
    /// 0 = moment, 1 = creator coin, 2 = startup.
    pub kind: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Quote token (USDC SAC on testnet).
    pub quote: Address,
    pub commit_secs: u64,
    pub reveal_secs: u64,
    pub auction_units: u32,
    pub curve_units: u32,
    /// Quote stroops per whole coin at the bottom of the curve; also the
    /// minimum auction price.
    pub base_price: i128,
    /// Escrow must be a positive multiple of this (hides the bid inside a lot).
    pub escrow_lot: i128,
    pub max_bids: u32,
    /// Knows which Bluesky account belongs to which address.
    pub kol: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Bid {
    pub bidder: Address,
    pub commitment: BytesN<32>,
    pub escrow: i128,
    pub amount: u32,
    pub max_price: i128,
    pub revealed: bool,
    pub allocated: u32,
    pub refund: i128,
    pub claimed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct State {
    pub creator: Address,
    pub opened_at: u64,
    pub settled: bool,
    pub clearing_price: i128,
    /// The curve starts at the auction clearing price (never below base), so
    /// curve buyers can never pick up coins below what auction winners paid
    /// and sell them into the floor at a profit.
    pub curve_base: i128,
    pub auction_sold: u32,
    pub curve_sold: u32,
    pub supply: i128,
    pub floor_vault: i128,
    pub curve_reserve: i128,
    pub creator_earnings: i128,
    pub bids: u32,
    pub revealed: u32,
    pub volume: i128,
    pub trades: u32,
    /// Bluesky DID proven on chain by the Kol contract, if any.
    pub verified_did: Option<String>,
}

/// A buy in its parts, so a page can show them without doing the sums itself.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuyQuote {
    /// What the coins cost on the curve.
    pub price: i128,
    /// What goes to the floor vault on top.
    pub floor: i128,
    pub fee: i128,
    /// price + floor + fee: what `buy` takes, same as `quote_buy`.
    pub total: i128,
    /// What selling the same coins would pay right after this buy.
    pub back: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Perks {
    pub balance: i128,
    /// >= 1 coin: tips and replies from this holder are shown first.
    pub priority: bool,
    /// >= 10 coins: discounted call minutes with the creator.
    pub call_discount_bps: u32,
    /// >= 25 coins: gated drops.
    pub drops: bool,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Meta,
    Config,
    State,
    Factory,
    /// Who bid, in commit order (instance storage, so it moves with `State`).
    Bidders,
    /// Keyed by bidder, not by a counter: two bids simulated against the same
    /// ledger touch different entries, so both land.
    Bid(Address),
    Balance(Address),
    Allowance(Address, Address),
    AllowanceExp(Address, Address),
}

#[contractevent(topics = ["juno", "commit"])]
pub struct Committed {
    #[topic]
    pub bidder: Address,
    pub index: u32,
    pub escrow: i128,
}

#[contractevent(topics = ["juno", "reveal"])]
pub struct Revealed {
    #[topic]
    pub bidder: Address,
    pub amount: u32,
    pub max_price: i128,
}

#[contractevent(topics = ["juno", "settle"])]
pub struct Settled {
    pub clearing_price: i128,
    pub sold: u32,
    pub revealed: u32,
    pub bids: u32,
    /// Coins per winner, all in this one event: an event for each winner
    /// passes the network's 16 KB of events per transaction near 54 winners,
    /// and an opening that can't settle would keep every escrow.
    pub won: Map<Address, u32>,
}

#[contractevent(topics = ["juno", "trade"])]
pub struct Traded {
    #[topic]
    pub kind: Symbol,
    #[topic]
    pub who: Address,
    pub quantity: i128,
    pub value: i128,
    pub supply: i128,
    pub floor_vault: i128,
}

#[contractevent(topics = ["transfer"])]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent(topics = ["approve"])]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contractevent(topics = ["burn"])]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contract]
pub struct Coin;

fn st(env: &Env) -> State {
    env.storage().instance().get(&Key::State).unwrap()
}
fn put_st(env: &Env, s: &State) {
    env.storage().instance().set(&Key::State, s);
    env.storage().instance().extend_ttl(BUMP, KEEP);
}
fn cfg(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}
fn put_persist<V: IntoVal<Env, Val>>(env: &Env, k: &Key, v: &V) {
    env.storage().persistent().set(k, v);
    env.storage().persistent().extend_ttl(k, BUMP, KEEP);
}
fn bal(env: &Env, who: &Address) -> i128 {
    env.storage().persistent().get(&Key::Balance(who.clone())).unwrap_or(0)
}
fn set_bal(env: &Env, who: &Address, v: i128) {
    put_persist(env, &Key::Balance(who.clone()), &v);
}
fn quote(env: &Env) -> token::Client<'_> {
    token::Client::new(env, &cfg(env).quote)
}
fn now(env: &Env) -> u64 {
    env.ledger().timestamp()
}
fn bidders(env: &Env) -> Vec<Address> {
    env.storage().instance().get(&Key::Bidders).unwrap_or(Vec::new(env))
}
fn bid_entry(env: &Env, who: &Address) -> Option<Bid> {
    env.storage().persistent().get(&Key::Bid(who.clone()))
}
/// 0 commit, 1 reveal, 2 awaiting settle, 3 trading.
fn phase_of(c: &Config, s: &State, t: u64) -> u32 {
    let commit_ends = s.opened_at + c.commit_secs;
    if s.settled {
        3
    } else if t < commit_ends {
        0
    } else if t < commit_ends + c.reveal_secs && s.revealed < s.bids {
        1
    } else {
        2
    }
}

/// The commitment a bidder posts: sha256(bidder XDR || amount u32 BE || max_price i128 BE || salt).
pub fn bid_hash(env: &Env, bidder: &Address, amount: u32, max_price: i128, salt: &BytesN<32>) -> BytesN<32> {
    let mut b: Bytes = bidder.clone().to_xdr(env);
    b.extend_from_array(&amount.to_be_bytes());
    b.extend_from_array(&max_price.to_be_bytes());
    b.extend_from_array(&salt.to_array());
    env.crypto().sha256(&b).to_bytes()
}

impl Coin {
    fn move_bal(env: &Env, from: &Address, to: &Address, amount: i128) {
        if amount < 0 {
            panic_with_error!(env, Error::BadQuantity);
        }
        let fb = bal(env, from);
        if fb < amount {
            panic_with_error!(env, Error::Balance);
        }
        set_bal(env, from, fb - amount);
        set_bal(env, to, bal(env, to) + amount);
        Transfer { from: from.clone(), to: to.clone(), amount }.publish(env);
    }

    fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
        let k = Key::Allowance(from.clone(), spender.clone());
        let exp: u32 = env
            .storage()
            .temporary()
            .get(&Key::AllowanceExp(from.clone(), spender.clone()))
            .unwrap_or(0);
        let a: i128 = if exp < env.ledger().sequence() { 0 } else { env.storage().temporary().get(&k).unwrap_or(0) };
        if a < amount {
            panic_with_error!(env, Error::Allowance);
        }
        env.storage().temporary().set(&k, &(a - amount));
    }

    fn burn_from_balance(env: &Env, from: &Address, amount: i128) {
        let fb = bal(env, from);
        if amount <= 0 || fb < amount {
            panic_with_error!(env, Error::Balance);
        }
        set_bal(env, from, fb - amount);
    }
}

#[contractimpl]
impl Coin {
    pub fn __constructor(env: Env, factory: Address, creator: Address, meta: Meta, config: Config) {
        if config.commit_secs < 30
            || config.reveal_secs < 30
            || config.commit_secs > 30 * 86_400
            || config.reveal_secs > 30 * 86_400
            || config.auction_units == 0
            || config.curve_units < 16
            || config.base_price <= 0
            || config.escrow_lot <= 0
            || config.max_bids == 0
            || config.max_bids > MAX_BIDS_CAP
            || meta.slug.len() > MAX_SLUG
            || meta.title.len() > MAX_TITLE
            || meta.media.len() > MAX_MEDIA
        {
            panic_with_error!(&env, Error::BadConfig);
        }
        env.storage().instance().set(&Key::Factory, &factory);
        env.storage().instance().set(&Key::Meta, &meta);
        env.storage().instance().set(&Key::Config, &config);
        put_st(
            &env,
            &State {
                creator,
                opened_at: now(&env),
                settled: false,
                clearing_price: 0,
                curve_base: config.base_price,
                auction_sold: 0,
                curve_sold: 0,
                supply: 0,
                floor_vault: 0,
                curve_reserve: 0,
                creator_earnings: 0,
                bids: 0,
                revealed: 0,
                volume: 0,
                trades: 0,
                verified_did: None,
            },
        );
    }

    // ---------------------------------------------------------------- auction

    /// Posts a sealed bid. `escrow` (quote stroops, a multiple of the lot) is
    /// pulled now and must cover amount x max_price at reveal.
    pub fn commit(env: Env, bidder: Address, commitment: BytesN<32>, escrow: i128) -> u32 {
        bidder.require_auth();
        let c = cfg(&env);
        let mut s = st(&env);
        if now(&env) >= s.opened_at + c.commit_secs {
            panic_with_error!(&env, Error::CommitClosed);
        }
        if env.storage().persistent().has(&Key::Bid(bidder.clone())) {
            panic_with_error!(&env, Error::DuplicateBid);
        }
        if s.bids >= c.max_bids {
            panic_with_error!(&env, Error::TooManyBids);
        }
        if escrow <= 0 || escrow % c.escrow_lot != 0 {
            panic_with_error!(&env, Error::BadEscrow);
        }
        quote(&env).transfer(&bidder, &env.current_contract_address(), &escrow);
        let index = s.bids;
        put_persist(
            &env,
            &Key::Bid(bidder.clone()),
            &Bid {
                bidder: bidder.clone(),
                commitment,
                escrow,
                amount: 0,
                max_price: 0,
                revealed: false,
                allocated: 0,
                refund: 0,
                claimed: false,
            },
        );
        let mut list = bidders(&env);
        list.push_back(bidder.clone());
        env.storage().instance().set(&Key::Bidders, &list);
        s.bids += 1;
        put_st(&env, &s);
        Committed { bidder, index, escrow }.publish(&env);
        index
    }

    /// Opens a sealed bid. Anyone holding the salt may reveal (so a keeper can
    /// reveal for an offline bidder); the hash binds the bidder's address, so
    /// a copied commitment can't be revealed as someone else's.
    pub fn reveal(env: Env, bidder: Address, amount: u32, max_price: i128, salt: BytesN<32>) {
        let c = cfg(&env);
        let mut s = st(&env);
        let t = now(&env);
        if t < s.opened_at + c.commit_secs || t >= s.opened_at + c.commit_secs + c.reveal_secs {
            panic_with_error!(&env, Error::RevealWindow);
        }
        let mut b = bid_entry(&env, &bidder).unwrap_or_else(|| panic_with_error!(&env, Error::NoBid));
        if b.revealed {
            panic_with_error!(&env, Error::AlreadyRevealed);
        }
        if amount == 0 || amount > c.auction_units || max_price < c.base_price {
            panic_with_error!(&env, Error::BadBid);
        }
        if bid_hash(&env, &bidder, amount, max_price, &salt) != b.commitment {
            panic_with_error!(&env, Error::HashMismatch);
        }
        let cost = (amount as i128).checked_mul(max_price).unwrap_or(i128::MAX);
        if cost > b.escrow {
            panic_with_error!(&env, Error::EscrowTooSmall);
        }
        b.amount = amount;
        b.max_price = max_price;
        b.revealed = true;
        put_persist(&env, &Key::Bid(bidder.clone()), &b);
        s.revealed += 1;
        put_st(&env, &s);
        Revealed { bidder, amount, max_price }.publish(&env);
    }

    /// Clears the auction at one price. Anyone may call, once reveals close or
    /// every bid is open. One sealed bid is enough to keep the window running,
    /// so nobody can be cut off before their time to reveal is up.
    pub fn settle(env: Env) -> i128 {
        let c = cfg(&env);
        let mut s = st(&env);
        if s.settled {
            panic_with_error!(&env, Error::AlreadySettled);
        }
        if phase_of(&c, &s, now(&env)) < 2 {
            panic_with_error!(&env, Error::SettleWindow);
        }
        let who = bidders(&env);
        let mut book: [Option<Bid>; MAX_BIDS_CAP as usize] = core::array::from_fn(|i| who.get(i as u32).and_then(|w| bid_entry(&env, &w)));
        // Order revealed bids by max price, highest first; earlier commits win ties.
        let mut order = [(0usize, 0i128); MAX_BIDS_CAP as usize];
        let mut opened = 0;
        for (i, b) in book.iter().enumerate() {
            let Some(b) = b else { break };
            if !b.revealed {
                continue;
            }
            let mut pos = opened;
            while pos > 0 && order[pos - 1].1 < b.max_price {
                order[pos] = order[pos - 1];
                pos -= 1;
            }
            order[pos] = (i, b.max_price);
            opened += 1;
        }
        let mut left = c.auction_units;
        let mut clearing: i128 = 0;
        for (i, price) in order[..opened].iter() {
            if left == 0 {
                break;
            }
            if let Some(b) = &mut book[*i] {
                b.allocated = if b.amount < left { b.amount } else { left };
                left -= b.allocated;
                clearing = *price;
            }
        }
        let sold = c.auction_units - left;
        let mut proceeds: i128 = 0;
        let mut penalties: i128 = 0;
        let mut won: Map<Address, u32> = Map::new(&env);
        for b in book.iter_mut().flatten() {
            if b.revealed {
                let paid = b.allocated as i128 * clearing;
                b.refund = b.escrow - paid;
                proceeds += paid;
                if b.allocated > 0 {
                    // The first coins there are: nobody has a balance before this.
                    set_bal(&env, &b.bidder, b.allocated as i128);
                    won.set(b.bidder.clone(), b.allocated);
                }
            } else {
                let penalty = b.escrow * NO_REVEAL_PENALTY_BPS / 10_000;
                b.refund = b.escrow - penalty;
                penalties += penalty;
            }
            put_persist(&env, &Key::Bid(b.bidder.clone()), &*b);
        }
        s.supply = sold as i128;
        s.floor_vault += proceeds / 2;
        s.creator_earnings += proceeds - proceeds / 2;
        // Never to the creator while somebody holds coins: a creator who bids
        // from many addresses and opens only one would get the penalty back.
        if sold > 0 {
            s.floor_vault += penalties;
        } else {
            s.creator_earnings += penalties;
        }
        s.volume += proceeds;
        s.auction_sold = sold;
        s.clearing_price = clearing;
        s.curve_base = if clearing > c.base_price { clearing } else { c.base_price };
        s.settled = true;
        put_st(&env, &s);
        Settled { clearing_price: clearing, sold, revealed: s.revealed, bids: s.bids, won }.publish(&env);
        clearing
    }

    /// Pays a bidder's refund (escrow minus what they paid). Anyone may
    /// trigger it; the money only ever goes to the bidder. Once only.
    pub fn claim(env: Env, bidder: Address) -> i128 {
        let s = st(&env);
        if !s.settled {
            panic_with_error!(&env, Error::NotSettled);
        }
        let mut b = bid_entry(&env, &bidder).unwrap_or_else(|| panic_with_error!(&env, Error::NoBid));
        if b.claimed || b.refund == 0 {
            panic_with_error!(&env, Error::NothingToClaim);
        }
        let refund = b.refund;
        b.refund = 0;
        b.claimed = true;
        put_persist(&env, &Key::Bid(bidder.clone()), &b);
        quote(&env).transfer(&env.current_contract_address(), &bidder, &refund);
        refund
    }

    // ---------------------------------------------------------------- curve

    /// (curve cost, floor part, fee) of a buy. The floor part is 20% of the
    /// curve cost, and never less than the share of the floor vault that the
    /// new coins could take out: so no buy lowers the floor per coin, and
    /// buying to redeem or sell at the floor can't pay.
    ///
    /// Don't take `gross` off the share, tempting as it is ("they already pay
    /// that much"): a block of coins is then judged by its average, while each
    /// coin leaves by whichever exit pays more. That paid an attacker up to 28
    /// USDC in 60,000 random runs; this rule never paid (see the tests).
    fn buy_math(env: &Env, c: &Config, s: &State, quantity: u32) -> (i128, i128, i128) {
        let gross = curve::range_cost(s.curve_base as u128, c.curve_units as u128, s.curve_sold as u128, quantity as u128, true)
            .unwrap_or_else(|| panic_with_error!(env, Error::BadQuantity)) as i128;
        let fifth = gross / 5;
        let share = if s.supply > 0 { (s.floor_vault * quantity as i128 + s.supply - 1) / s.supply } else { 0 };
        (gross, if share > fifth { share } else { fifth }, gross / 100)
    }

    /// Books a buy with the parts `buy_math` gave.
    fn book_buy(s: &mut State, quantity: u32, (gross, floor, fee): (i128, i128, i128)) {
        s.floor_vault += floor + (fee - fee / 2);
        s.curve_reserve += gross;
        s.creator_earnings += fee / 2;
        s.curve_sold += quantity;
        s.supply += quantity as i128;
    }

    /// Total a buyer pays for `quantity` coins: curve cost + floor part + 1% fee.
    pub fn quote_buy(env: Env, quantity: u32) -> i128 {
        let (gross, floor, fee) = Self::buy_math(&env, &cfg(&env), &st(&env), quantity);
        gross + floor + fee
    }

    /// The same buy in its parts, and what selling it straight back would pay.
    pub fn quote_buy_parts(env: Env, quantity: u32) -> BuyQuote {
        let (c, mut s) = (cfg(&env), st(&env));
        let parts = Self::buy_math(&env, &c, &s, quantity);
        Self::book_buy(&mut s, quantity, parts);
        let (price, floor, fee) = parts;
        BuyQuote { price, floor, fee, total: price + floor + fee, back: Self::sell_math(&env, &c, &s, quantity).1 }
    }

    /// What a seller receives for `quantity` coins (after the 1% fee).
    pub fn quote_sell(env: Env, quantity: u32) -> i128 {
        Self::sell_math(&env, &cfg(&env), &st(&env), quantity).1
    }

    /// (curve cost, payout, 1% fee) of a sale. The seller gets the curve cost
    /// or their share of the floor vault, whichever is higher, minus the fee.
    fn sell_math(env: &Env, c: &Config, s: &State, quantity: u32) -> (i128, i128, i128) {
        if quantity == 0 || quantity > s.curve_sold || s.supply <= 0 {
            panic_with_error!(env, Error::BadQuantity);
        }
        let gross = curve::range_cost(s.curve_base as u128, c.curve_units as u128, (s.curve_sold - quantity) as u128, quantity as u128, false)
            .unwrap() as i128;
        let share = s.floor_vault * quantity as i128 / s.supply;
        let actual = if share > gross { share } else { gross };
        (gross, actual - actual / 100, actual / 100)
    }

    /// `left` coins will exist. When that is fewer than the curve sold, the
    /// curve's top coins are gone and nobody can sell them back: the money
    /// kept for them joins the floor vault.
    fn close_top(c: &Config, s: &mut State, left: i128) {
        if s.curve_sold as i128 > left {
            let mut kept = curve::range_cost(s.curve_base as u128, c.curve_units as u128, 0, left as u128, true).unwrap_or(0) as i128;
            if kept > s.curve_reserve {
                kept = s.curve_reserve;
            }
            s.floor_vault += s.curve_reserve - kept;
            s.curve_reserve = kept;
            s.curve_sold = left as u32;
        }
    }

    /// With no coin left, the last cents belong to the creator, not to nobody.
    fn close_empty(s: &mut State) {
        if s.supply == 0 {
            s.creator_earnings += s.floor_vault + s.curve_reserve;
            s.floor_vault = 0;
            s.curve_reserve = 0;
        }
    }

    fn burn_supply(env: &Env, amount: i128) {
        let mut s = st(env);
        Self::close_top(&cfg(env), &mut s, s.supply - amount);
        s.supply -= amount;
        Self::close_empty(&mut s);
        put_st(env, &s);
    }

    pub fn buy(env: Env, buyer: Address, quantity: u32, max_cost: i128) -> i128 {
        buyer.require_auth();
        let c = cfg(&env);
        let mut s = st(&env);
        if !s.settled {
            panic_with_error!(&env, Error::NotSettled);
        }
        let parts = Self::buy_math(&env, &c, &s, quantity);
        let total = parts.0 + parts.1 + parts.2;
        if total > max_cost {
            panic_with_error!(&env, Error::Slippage);
        }
        quote(&env).transfer(&buyer, &env.current_contract_address(), &total);
        Self::book_buy(&mut s, quantity, parts);
        s.volume += total;
        s.trades += 1;
        set_bal(&env, &buyer, bal(&env, &buyer) + quantity as i128);
        put_st(&env, &s);
        Traded { kind: Symbol::new(&env, "buy"), who: buyer, quantity: quantity as i128, value: total, supply: s.supply, floor_vault: s.floor_vault }
            .publish(&env);
        total
    }

    pub fn sell(env: Env, seller: Address, quantity: u32, min_out: i128) -> i128 {
        seller.require_auth();
        let mut s = st(&env);
        if !s.settled {
            panic_with_error!(&env, Error::NotSettled);
        }
        let (gross, payout, fee) = Self::sell_math(&env, &cfg(&env), &s, quantity);
        if payout < min_out {
            panic_with_error!(&env, Error::Slippage);
        }
        Self::burn_from_balance(&env, &seller, quantity as i128);
        // The curve's own money first; the floor vault only adds what is missing.
        if s.curve_reserve < gross {
            panic_with_error!(&env, Error::Reserve);
        }
        s.curve_reserve -= gross;
        s.floor_vault -= payout + fee - gross;
        s.creator_earnings += fee / 2;
        s.floor_vault += fee - fee / 2;
        s.supply -= quantity as i128;
        s.curve_sold -= quantity;
        Self::close_empty(&mut s);
        s.volume += payout;
        s.trades += 1;
        put_st(&env, &s);
        quote(&env).transfer(&env.current_contract_address(), &seller, &payout);
        Traded { kind: Symbol::new(&env, "sell"), who: seller, quantity: quantity as i128, value: payout, supply: s.supply, floor_vault: s.floor_vault }
            .publish(&env);
        payout
    }

    /// Burns coins for a pro-rata share of the floor vault (1% stays behind
    /// for the holders who remain). Works any time after settlement.
    pub fn redeem(env: Env, holder: Address, quantity: i128) -> i128 {
        holder.require_auth();
        let mut s = st(&env);
        if !s.settled || quantity <= 0 || s.supply <= 0 {
            panic_with_error!(&env, Error::BadQuantity);
        }
        Self::burn_from_balance(&env, &holder, quantity);
        Self::close_top(&cfg(&env), &mut s, s.supply - quantity);
        let pro_rata = s.floor_vault * quantity / s.supply;
        let payout = pro_rata - pro_rata / 100;
        s.floor_vault -= payout;
        s.supply -= quantity;
        Self::close_empty(&mut s);
        s.trades += 1;
        put_st(&env, &s);
        quote(&env).transfer(&env.current_contract_address(), &holder, &payout);
        Traded { kind: Symbol::new(&env, "redeem"), who: holder, quantity, value: payout, supply: s.supply, floor_vault: s.floor_vault }
            .publish(&env);
        payout
    }

    pub fn withdraw_earnings(env: Env) -> i128 {
        let mut s = st(&env);
        s.creator.require_auth();
        let amount = s.creator_earnings;
        if amount <= 0 {
            panic_with_error!(&env, Error::NothingToClaim);
        }
        s.creator_earnings = 0;
        put_st(&env, &s);
        quote(&env).transfer(&env.current_contract_address(), &s.creator, &amount);
        amount
    }

    /// Marks the coin as belonging to a Bluesky account. The creator signs, and
    /// the Kol contract the factory set at launch is asked who that DID is
    /// bound to (bound only by a proof of the account's own post): it must be
    /// this coin's creator.
    pub fn verify_creator(env: Env, did: String) {
        let mut s = st(&env);
        s.creator.require_auth();
        if did.len() > MAX_DID {
            panic_with_error!(&env, Error::NotVerified);
        }
        let bound: Option<Address> =
            env.invoke_contract(&cfg(&env).kol, &Symbol::new(&env, "bound_to"), soroban_sdk::vec![&env, did.clone().into_val(&env)]);
        if bound != Some(s.creator.clone()) {
            panic_with_error!(&env, Error::NotVerified);
        }
        s.verified_did = Some(did);
        put_st(&env, &s);
    }

    // ---------------------------------------------------------------- views

    pub fn state(env: Env) -> State {
        st(&env)
    }
    pub fn config(env: Env) -> Config {
        cfg(&env)
    }
    pub fn meta(env: Env) -> Meta {
        env.storage().instance().get(&Key::Meta).unwrap()
    }
    pub fn bid(env: Env, index: u32) -> Option<Bid> {
        bidders(&env).get(index).and_then(|who| bid_entry(&env, &who))
    }
    pub fn bid_of(env: Env, bidder: Address) -> Option<Bid> {
        bid_entry(&env, &bidder)
    }
    /// Every bid in commit order. Sealed ones show amount 0 and max price 0.
    pub fn book(env: Env) -> Vec<Bid> {
        let mut out = Vec::new(&env);
        for who in bidders(&env).iter() {
            out.push_back(bid_entry(&env, &who).unwrap());
        }
        out
    }
    /// 0 commit, 1 reveal, 2 awaiting settle, 3 trading.
    pub fn phase(env: Env) -> u32 {
        phase_of(&cfg(&env), &st(&env), now(&env))
    }
    pub fn spot_price(env: Env) -> i128 {
        let c = cfg(&env);
        let s = st(&env);
        curve::spot(s.curve_base as u128, c.curve_units as u128, s.curve_sold as u128) as i128
    }
    /// Floor value of one coin (what redeeming one pays before the 1%).
    pub fn floor_price(env: Env) -> i128 {
        let s = st(&env);
        if s.supply <= 0 {
            0
        } else {
            s.floor_vault / s.supply
        }
    }
    pub fn commitment_for(env: Env, bidder: Address, amount: u32, max_price: i128, salt: BytesN<32>) -> BytesN<32> {
        bid_hash(&env, &bidder, amount, max_price, &salt)
    }
    /// Holder utility, read by the app and by Zinuk's other contracts.
    pub fn perks(env: Env, holder: Address) -> Perks {
        let b = bal(&env, &holder);
        Perks { balance: b, priority: b >= 1, call_discount_bps: if b >= 10 { 2_000 } else { 0 }, drops: b >= 25 }
    }
}

#[contractimpl]
impl token::TokenInterface for Coin {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        let exp: u32 = env.storage().temporary().get(&Key::AllowanceExp(from.clone(), spender.clone())).unwrap_or(0);
        if exp < env.ledger().sequence() {
            0
        } else {
            env.storage().temporary().get(&Key::Allowance(from, spender)).unwrap_or(0)
        }
    }

    fn approve(env: Env, from: Address, spender: Address, amount: i128, expiration_ledger: u32) {
        from.require_auth();
        if amount < 0 || (amount > 0 && expiration_ledger < env.ledger().sequence()) {
            panic_with_error!(&env, Error::Allowance);
        }
        let k = Key::Allowance(from.clone(), spender.clone());
        let ke = Key::AllowanceExp(from.clone(), spender.clone());
        env.storage().temporary().set(&k, &amount);
        env.storage().temporary().set(&ke, &expiration_ledger);
        if amount > 0 {
            let live = expiration_ledger - env.ledger().sequence();
            env.storage().temporary().extend_ttl(&k, live, live);
            env.storage().temporary().extend_ttl(&ke, live, live);
        }
        Approve { from, spender, amount, live_until_ledger: expiration_ledger }.publish(&env);
    }

    fn balance(env: Env, id: Address) -> i128 {
        bal(&env, &id)
    }

    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        Self::move_bal(&env, &from, &to.address(), amount);
    }

    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        Self::spend_allowance(&env, &from, &spender, amount);
        Self::move_bal(&env, &from, &to, amount);
    }

    /// Burning outside `redeem` forfeits the holder's floor share to everyone else.
    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        Self::burn_from_balance(&env, &from, amount);
        Self::burn_supply(&env, amount);
        Burn { from, amount }.publish(&env);
    }

    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        Self::spend_allowance(&env, &from, &spender, amount);
        Self::burn_from_balance(&env, &from, amount);
        Self::burn_supply(&env, amount);
        Burn { from, amount }.publish(&env);
    }

    fn decimals(_env: Env) -> u32 {
        0
    }

    fn name(env: Env) -> String {
        let m: Meta = env.storage().instance().get(&Key::Meta).unwrap();
        m.title
    }

    fn symbol(env: Env) -> String {
        let m: Meta = env.storage().instance().get(&Key::Meta).unwrap();
        m.slug
    }
}
