//! Zinuk launchpad: startup raises whose money unlocks step by step.
//!
//! * **Pre-ICO SAFT as a real Stellar asset.** The startup issues a classic
//!   asset, deploys its Stellar Asset Contract and hands it over with
//!   `take_token`: from then on THIS contract is the SAC admin, and only the
//!   founder named there can raise with it. One asset belongs to one raise for
//!   good. Every SAFT is minted here and immediately frozen
//!   (`set_authorized(false)`), so nobody can sell it before launch. `launch` re-authorizes every holder in one transaction, so
//!   nobody can sell before the others, and the asset trades on SDEX. Whoever
//!   claims later gets it unfrozen.
//! * **Private round, hidden until close.** Allowlisted investors post a hash of
//!   their ticket plus an escrow; amounts open only after the round closes.
//!   (OZ Confidential Token was evaluated first: a contract can receive it but
//!   can't spend it without an off-chain secret key, so it can't hold tickets
//!   trustlessly here. See docs/LAUNCHPAD.md.)
//! * **Public sale with an oversubscription lottery** drawn from a drand
//!   quicknet round verified on chain by the Lathra beacon contract. The round
//!   is fixed at creation and must come after the sale closes.
//! * **Anti-rug.** Raised money stays here and is released milestone by
//!   milestone. Each claimed milestone opens a veto window (72 h in
//!   production). The vote weighs what the raise sold you, claimed or not, so
//!   tokens from elsewhere don't count and nobody votes twice. A veto stops all
//!   further releases and returns what is left to holders pro rata, with the
//!   founder's refund bonus.
//! * **A founder who disappears.** 90 days without a new milestone and holders
//!   may veto it unclaimed. After 360 days one holder's vote is enough, so that
//!   others who have lost their key can't keep the money in here for good.
//!   Seven days after the last window anyone may launch.
//! * **The money never waits for the token.** `claim` pays back what wasn't
//!   accepted first. If the token can't be handed over yet, because the investor
//!   hasn't added it or the founder broke it, that is claimed again later.
//! * **Refund bonus.** The founder posts a bonus up front. If the minimum is
//!   missed, everyone gets their money back, and the bonus is shared by those
//!   whose money was at risk: opened bids up to the private cap, and tickets.
#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address, Bytes, BytesN, Env, Executable, IntoVal,
    String, Symbol, Val, Vec,
};

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 120 * DAY_LEDGERS;
const BUMP: u32 = 60 * DAY_LEDGERS;
pub const DRAND_GENESIS: u64 = 1_692_803_367;
pub const DRAND_PERIOD: u64 = 3;
pub const PROD_VETO_SECS: u64 = 72 * 3_600;
/// Measured, not guessed: with every place taken, `draw` and `launch` stay clear
/// of every network limit (`a_full_raise_fits_the_networks_limits`). It was 100
/// until Dec 23 2026, and a full raise could never have launched: unfreezing 100
/// holders writes more events than one transaction may.
pub const MAX_INVESTORS: u32 = 64;
pub const MAX_MILESTONES: u32 = 8;
/// Deposits wait for the draw, so the sale has to end, and so does a veto window.
pub const MAX_SALE_SECS: u64 = 90 * 86_400;
pub const MAX_VETO_SECS: u64 = 30 * 86_400;
/// After this long without a new milestone, holders may veto it unclaimed.
pub const IDLE_SECS: u64 = 90 * 86_400;
/// After this long a single vote stops the raise, whatever share it needed before.
pub const LAST_CALL_SECS: u64 = 360 * 86_400;
/// More than half the tokens is never needed for a veto: a friend with one ticket could make everybody necessary.
pub const MAX_VETO_BPS: u32 = 5_000;
/// Private bids can only be opened between the two rounds, so there is time to do it.
pub const MIN_OPEN_SECS: u64 = 60;
pub const PROD_OPEN_SECS: u64 = 3_600;
/// A draw that still hasn't happened this long after its drand round can be
/// called off, so no deposit is ever stuck, whatever the reason.
pub const NO_DRAW_SECS: u64 = 30 * 86_400;
/// Texts have a limit, so that a raise can't outgrow its ledger entry later.
pub const MAX_TITLE: u32 = 100;
pub const MAX_EVIDENCE: u32 = 500;
/// After this long past the last veto window, anyone may launch.
pub const LAUNCH_GRACE_SECS: u64 = 7 * 86_400;
/// If nobody could launch for this long after that, holders unfreeze themselves one by one.
pub const ONE_BY_ONE_SECS: u64 = 30 * 86_400;
pub const SAFT_UNIT: i128 = 10_000_000; // classic assets have 7 decimals
/// A ticket buys at least 0.001 token. At an absurd price somebody would pay, get nothing and have no vote.
pub const MIN_TICKET_UNITS: i128 = 10_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    BadParams = 1,
    NotSaftAdmin = 2,
    NoRaise = 3,
    NotAllowlisted = 4,
    Window = 5,
    Duplicate = 6,
    BadEscrow = 7,
    HashMismatch = 8,
    TooManyInvestors = 9,
    TicketLimit = 10,
    RoundNotPublished = 11,
    AlreadyDrawn = 12,
    NotDrawn = 13,
    AlreadyClaimed = 14,
    NothingToClaim = 15,
    BadMilestone = 16,
    MilestoneState = 17,
    Vetoed = 18,
    AlreadyVoted = 19,
    NoWeight = 20,
    NotLaunchable = 21,
    Failed = 22,
    NotVetoed = 23,
    SaftTaken = 24,
    /// Not a Stellar asset's own contract.
    BadToken = 25,
    /// The money is out already; the token can't be handed over yet.
    TokenNotReady = 26,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneSpec {
    pub bps: u32,
    pub title: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Params {
    pub name: String,
    /// The SAFT asset's Stellar Asset Contract (this contract must be its admin).
    pub saft: Address,
    /// USDC SAC.
    pub quote: Address,
    /// Quote stroops per whole SAFT.
    pub price: i128,
    pub soft_cap: i128,
    pub hard_cap: i128,
    /// Private round takes at most this much.
    pub private_cap: i128,
    pub private_lot: i128,
    pub private_end: u64,
    pub public_start: u64,
    pub public_end: u64,
    pub ticket_size: i128,
    pub max_tickets: u32,
    /// drand quicknet round that draws the lottery; must be published after public_end.
    pub lottery_round: u64,
    pub milestones: Vec<MilestoneSpec>,
    pub veto_secs: u64,
    /// Share of SAFT supply (basis points) whose veto stops the raise.
    pub veto_bps: u32,
    /// Posted by the founder; paid to investors if the minimum is missed or a milestone is vetoed.
    pub refund_bonus: i128,
    /// Must be true when veto_secs < 72 h. Shown as "demo config" in the app.
    pub demo: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneState {
    pub claimed_at: u64,
    pub evidence: String,
    pub veto_weight: i128,
    pub released: bool,
}

/// status: 0 open, 1 succeeded (drawn), 2 failed (minimum missed), 3 vetoed, 4 launched.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Raise {
    pub id: u32,
    pub founder: Address,
    pub params: Params,
    pub status: u32,
    pub private_committed: i128,
    pub private_accepted: i128,
    pub public_demand: i128,
    pub public_accepted: i128,
    pub randomness: Option<BytesN<32>>,
    pub saft_total: i128,
    pub escrow: i128,
    pub released: i128,
    pub milestones: Vec<MilestoneState>,
    pub investors: u32,
    /// When money last moved (the draw or the last release): the founder's 90 days start here.
    pub idle_since: u64,
    /// What the founder is owed because their account couldn't take it when it was due.
    pub owed: i128,
    /// SAFT this contract has minted. More than this in circulation means somebody minted before the raise.
    pub minted: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub commitment: Option<BytesN<32>>,
    pub private_escrow: i128,
    pub private_amount: i128,
    pub tickets: u32,
    pub public_paid: i128,
    /// Quote accepted after the private cap / lottery (set at draw).
    pub accepted: i128,
    pub saft: i128,
    /// What wasn't accepted has been paid back.
    pub refunded: bool,
    /// The token has been handed over too, or there is none.
    pub claimed: bool,
    pub vetoed_refund: bool,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Next,
    Raise(u32),
    Allow(u32, Address),
    Pos(u32, Address),
    Investors(u32),
    Voted(u32, u32, Address),
    /// The founder a SAFT was handed over for, and the raise it belongs to.
    Owner(Address),
    Saft(Address),
    Beacon,
}

#[contractevent(topics = ["raise", "created"])]
pub struct Created {
    #[topic]
    pub id: u32,
    pub founder: Address,
    pub saft: Address,
    pub demo: bool,
}

#[contractevent(topics = ["raise", "drawn"])]
pub struct Drawn {
    #[topic]
    pub id: u32,
    pub success: bool,
    pub raised: i128,
    pub round: u64,
}

#[contractevent(topics = ["raise", "milestone"])]
pub struct MilestoneEvent {
    #[topic]
    pub id: u32,
    pub index: u32,
    pub action: Symbol,
    pub amount: i128,
}

#[contractevent(topics = ["raise", "launch"])]
pub struct Launched {
    #[topic]
    pub id: u32,
    pub holders: u32,
}

#[contract]
pub struct Launchpad;

fn persist<V: IntoVal<Env, Val>>(env: &Env, k: &Key, v: &V) {
    env.storage().persistent().set(k, v);
    env.storage().persistent().extend_ttl(k, BUMP, KEEP);
}

fn load(env: &Env, id: u32) -> Result<Raise, Error> {
    env.storage().persistent().get(&Key::Raise(id)).ok_or(Error::NoRaise)
}

fn pos(env: &Env, id: u32, who: &Address) -> Position {
    env.storage().persistent().get(&Key::Pos(id, who.clone())).unwrap_or(Position {
        commitment: None,
        private_escrow: 0,
        private_amount: 0,
        tickets: 0,
        public_paid: 0,
        accepted: 0,
        saft: 0,
        refunded: false,
        claimed: false,
        vetoed_refund: false,
    })
}

pub fn round_at(ts: u64) -> u64 {
    if ts < DRAND_GENESIS {
        0
    } else {
        (ts - DRAND_GENESIS) / DRAND_PERIOD + 1
    }
}

pub fn ticket_hash(env: &Env, investor: &Address, amount: i128, salt: &BytesN<32>) -> BytesN<32> {
    let mut b: Bytes = investor.clone().to_xdr(env);
    b.extend_from_array(&amount.to_be_bytes());
    b.extend_from_array(&salt.to_array());
    env.crypto().sha256(&b).to_bytes()
}

fn now(env: &Env) -> u64 {
    env.ledger().timestamp()
}

/// Pays the founder. If their account can't take it, the money stays here for
/// `pay_founder`: no release, launch or refund ever waits for a founder's account.
fn pay_or_owe(env: &Env, r: &mut Raise, amount: i128) {
    r.owed += amount;
    if r.owed > 0 && matches!(token::Client::new(env, &r.params.quote).try_transfer(&env.current_contract_address(), &r.founder, &r.owed), Ok(Ok(()))) {
        r.owed = 0;
    }
}

/// Mints an investor's SAFT, frozen until the launch. False if the token or the
/// investor's account doesn't allow it now. That never stops the money.
fn hand_out(env: &Env, r: &Raise, to: &Address, amount: i128) -> bool {
    let sac = token::StellarAssetClient::new(env, &r.params.saft);
    let set = |free: bool| matches!(sac.try_set_authorized(to, &free), Ok(Ok(())));
    let launched = r.status == 4;
    // Before the launch nobody gets a token that can't be frozen again.
    if (!launched && !set(false)) || !set(true) {
        return false;
    }
    let minted = matches!(sac.try_mint(to, &amount), Ok(Ok(())));
    if !launched {
        // It worked a moment ago. If it ever didn't, nothing of this may stand.
        sac.set_authorized(to, &false);
    }
    minted
}

/// Both ways to end a raise that has paid every milestone. They differ in one
/// thing: whether the holders are unfrozen here, or later one by one.
fn finish(env: &Env, id: u32, all_at_once: bool) -> Result<u32, Error> {
    let mut r = load(env, id)?;
    if r.status != 1 || r.milestones.iter().any(|m| !m.released) {
        return Err(Error::NotLaunchable);
    }
    let anyone = r.milestones.last().ok_or(Error::NotLaunchable)?.claimed_at + r.params.veto_secs + LAUNCH_GRACE_SECS;
    if !all_at_once && now(env) < anyone + ONE_BY_ONE_SECS {
        return Err(Error::Window);
    }
    if now(env) < anyone {
        r.founder.require_auth();
    }
    let mut holders = 0u32;
    if all_at_once {
        let list: Vec<Address> = env.storage().persistent().get(&Key::Investors(id)).unwrap_or(Vec::new(env));
        let sac = token::StellarAssetClient::new(env, &r.params.saft);
        for a in list.iter() {
            let p = pos(env, id, &a);
            // One holder's trouble never stops the others.
            if p.saft > 0 && p.claimed && matches!(sac.try_set_authorized(&a, &true), Ok(Ok(()))) {
                holders += 1;
            }
        }
    }
    r.status = 4;
    let bonus = r.params.refund_bonus;
    pay_or_owe(env, &mut r, bonus);
    persist(env, &Key::Raise(id), &r);
    Launched { id, holders }.publish(env);
    Ok(holders)
}

fn add_investor(env: &Env, id: u32, r: &mut Raise, who: &Address, p: &Position) -> Result<(), Error> {
    let fresh = p.commitment.is_none() && p.tickets == 0;
    if fresh {
        if r.investors >= MAX_INVESTORS {
            return Err(Error::TooManyInvestors);
        }
        let mut list: Vec<Address> = env.storage().persistent().get(&Key::Investors(id)).unwrap_or(Vec::new(env));
        list.push_back(who.clone());
        persist(env, &Key::Investors(id), &list);
        r.investors += 1;
    }
    Ok(())
}

#[contractimpl]
impl Launchpad {
    pub fn __constructor(env: Env, beacon: Address) {
        env.storage().instance().set(&Key::Beacon, &beacon);
    }

    /// Takes a token over for one founder, in place of the asset's plain
    /// `set_admin`. Whoever runs the token signs, and until there is a raise
    /// only that founder can open one with it.
    pub fn take_token(env: Env, saft: Address, founder: Address) -> Result<(), Error> {
        // A token contract somebody wrote themselves could make every claim fail, and the money with it.
        if saft.executable() != Some(Executable::StellarAsset) {
            return Err(Error::BadToken);
        }
        let sac = token::StellarAssetClient::new(&env, &saft);
        let admin = sac.admin();
        if admin == env.current_contract_address() {
            return Err(Error::SaftTaken);
        }
        admin.require_auth();
        sac.set_admin(&env.current_contract_address());
        persist(&env, &Key::Owner(saft), &founder);
        Ok(())
    }

    pub fn create(env: Env, founder: Address, p: Params, allowlist: Vec<Address>) -> Result<u32, Error> {
        founder.require_auth();
        let t = now(&env);
        let mut bps = 0u32;
        for m in p.milestones.iter() {
            if m.bps == 0 || m.title.len() > MAX_TITLE {
                return Err(Error::BadParams);
            }
            bps += m.bps;
        }
        if bps != 10_000
            || p.name.len() > MAX_TITLE
            || p.milestones.len() > MAX_MILESTONES
            || p.price <= 0
            || p.soft_cap <= 0
            || p.hard_cap < p.soft_cap
            || p.hard_cap > i64::MAX as i128
            // Whole tickets fill the raise up to the maximum, or to less than one ticket below it.
            || p.ticket_size <= 0
            || p.soft_cap + p.ticket_size > p.hard_cap
            // One ticket in every place already reaches the minimum, so taking all places can't fail a raise.
            || allowlist.len() > MAX_INVESTORS
            || p.ticket_size * ((MAX_INVESTORS - allowlist.len()) as i128) < p.soft_cap
            // A classic balance is an i64.
            || p.hard_cap * SAFT_UNIT / p.price > i64::MAX as i128
            || p.ticket_size * SAFT_UNIT / p.price < MIN_TICKET_UNITS
            || p.private_cap < 0
            || p.private_cap > p.hard_cap
            || p.private_lot <= 0
            || p.max_tickets == 0
            || !(t < p.private_end && p.private_end < p.public_start && p.public_start < p.public_end)
            || p.public_end > t + MAX_SALE_SECS
            || p.public_start < p.private_end + if p.demo { MIN_OPEN_SECS } else { PROD_OPEN_SECS }
            || round_at(p.public_end) + 2 > p.lottery_round
            || p.lottery_round > round_at(p.public_end) + 28_800
            || p.veto_secs < 60
            || p.veto_secs > MAX_VETO_SECS
            || (p.veto_secs < PROD_VETO_SECS && !p.demo)
            || p.veto_bps == 0
            || p.veto_bps > MAX_VETO_BPS
            || p.refund_bonus < 0
            || p.refund_bonus > i64::MAX as i128
        {
            return Err(Error::BadParams);
        }
        // The SAFT must have been handed over to this contract, and for this founder: its real name draws the investors.
        let owner: Address = env.storage().persistent().get(&Key::Owner(p.saft.clone())).ok_or(Error::NotSaftAdmin)?;
        if owner != founder {
            return Err(Error::SaftTaken);
        }
        // The money has to be a Stellar asset as well. Then the books hold, whatever it is worth.
        if p.quote.executable() != Some(Executable::StellarAsset) {
            return Err(Error::BadToken);
        }
        // Two raises sharing a token could mint each other's: votes for one, sales for the other.
        let sk = Key::Saft(p.saft.clone());
        if env.storage().persistent().has(&sk) {
            return Err(Error::SaftTaken);
        }
        // Freezing needs the issuer's revocable flag. Without it this call is refused, and so is the raise.
        token::StellarAssetClient::new(&env, &p.saft).set_authorized(&env.current_contract_address(), &false);
        if p.refund_bonus > 0 {
            token::Client::new(&env, &p.quote).transfer(&founder, &env.current_contract_address(), &p.refund_bonus);
        }
        let id: u32 = env.storage().instance().get(&Key::Next).unwrap_or(1);
        env.storage().instance().set(&Key::Next, &(id + 1));
        env.storage().instance().extend_ttl(BUMP, KEEP);
        persist(&env, &sk, &id);
        for a in allowlist.iter() {
            persist(&env, &Key::Allow(id, a), &true);
        }
        let mut ms = Vec::new(&env);
        for _ in p.milestones.iter() {
            ms.push_back(MilestoneState { claimed_at: 0, evidence: String::from_str(&env, ""), veto_weight: 0, released: false });
        }
        let r = Raise {
            id,
            founder: founder.clone(),
            params: p.clone(),
            status: 0,
            private_committed: 0,
            private_accepted: 0,
            public_demand: 0,
            public_accepted: 0,
            randomness: None,
            saft_total: 0,
            escrow: 0,
            released: 0,
            milestones: ms,
            investors: 0,
            idle_since: 0,
            owed: 0,
            minted: 0,
        };
        persist(&env, &Key::Raise(id), &r);
        Created { id, founder, saft: p.saft, demo: p.demo }.publish(&env);
        Ok(id)
    }

    // ------------------------------------------------------------ private round

    pub fn commit_private(env: Env, id: u32, investor: Address, commitment: BytesN<32>, escrow: i128) -> Result<(), Error> {
        investor.require_auth();
        let mut r = load(&env, id)?;
        if now(&env) >= r.params.private_end {
            return Err(Error::Window);
        }
        if !env.storage().persistent().has(&Key::Allow(id, investor.clone())) {
            return Err(Error::NotAllowlisted);
        }
        let mut p = pos(&env, id, &investor);
        if p.commitment.is_some() {
            return Err(Error::Duplicate);
        }
        if escrow <= 0 || escrow % r.params.private_lot != 0 {
            return Err(Error::BadEscrow);
        }
        add_investor(&env, id, &mut r, &investor, &p)?;
        token::Client::new(&env, &r.params.quote).transfer(&investor, &env.current_contract_address(), &escrow);
        p.commitment = Some(commitment);
        p.private_escrow = escrow;
        r.private_committed += escrow;
        persist(&env, &Key::Pos(id, investor), &p);
        persist(&env, &Key::Raise(id), &r);
        Ok(())
    }

    /// Opens a private ticket once the private round has closed.
    pub fn reveal_private(env: Env, id: u32, investor: Address, amount: i128, salt: BytesN<32>) -> Result<(), Error> {
        let r = load(&env, id)?;
        let t = now(&env);
        if t < r.params.private_end || t >= r.params.public_start {
            return Err(Error::Window);
        }
        let mut p = pos(&env, id, &investor);
        let c = p.commitment.clone().ok_or(Error::NothingToClaim)?;
        if p.private_amount > 0 {
            return Err(Error::Duplicate);
        }
        if ticket_hash(&env, &investor, amount, &salt) != c {
            return Err(Error::HashMismatch);
        }
        if amount <= 0 || amount > p.private_escrow || amount * SAFT_UNIT / r.params.price == 0 {
            return Err(Error::BadEscrow);
        }
        p.private_amount = amount;
        persist(&env, &Key::Pos(id, investor), &p);
        Ok(())
    }

    // ------------------------------------------------------------ public sale

    pub fn enter(env: Env, id: u32, investor: Address, tickets: u32) -> Result<(), Error> {
        investor.require_auth();
        let mut r = load(&env, id)?;
        let t = now(&env);
        if t < r.params.public_start || t >= r.params.public_end {
            return Err(Error::Window);
        }
        let mut p = pos(&env, id, &investor);
        if tickets == 0 || p.tickets + tickets > r.params.max_tickets {
            return Err(Error::TicketLimit);
        }
        add_investor(&env, id, &mut r, &investor, &p)?;
        let cost = tickets as i128 * r.params.ticket_size;
        token::Client::new(&env, &r.params.quote).transfer(&investor, &env.current_contract_address(), &cost);
        p.tickets += tickets;
        p.public_paid += cost;
        r.public_demand += cost;
        persist(&env, &Key::Pos(id, investor), &p);
        persist(&env, &Key::Raise(id), &r);
        Ok(())
    }

    // ------------------------------------------------------------ draw

    /// Allocates the raise. Private tickets fill first (in commit order, up to
    /// the private cap); the public sale fills the rest, by lottery if it is
    /// oversubscribed. Needs the lottery round on the Lathra beacon (anyone can
    /// submit it there; the beacon verifies drand's BLS signature).
    pub fn draw(env: Env, id: u32) -> Result<bool, Error> {
        let mut r = load(&env, id)?;
        if r.status != 0 {
            return Err(Error::AlreadyDrawn);
        }
        if now(&env) < r.params.public_end {
            return Err(Error::Window);
        }
        let beacon: Address = env.storage().instance().get(&Key::Beacon).unwrap();
        let rand: Option<BytesN<32>> = env.invoke_contract(&beacon, &Symbol::new(&env, "randomness"), soroban_sdk::vec![&env, r.params.lottery_round.into_val(&env)]);
        let rand = rand.ok_or(Error::RoundNotPublished)?;
        let list: Vec<Address> = env.storage().persistent().get(&Key::Investors(id)).unwrap_or(Vec::new(&env));
        let mut positions: Vec<Position> = Vec::new(&env);
        for a in list.iter() {
            positions.push_back(pos(&env, id, &a));
        }
        // Private: revealed tickets in commit order up to the private cap.
        let mut private_left = r.params.private_cap;
        for i in 0..positions.len() {
            let mut p = positions.get_unchecked(i);
            if p.private_amount > 0 {
                let take = if p.private_amount < private_left { p.private_amount } else { private_left };
                p.accepted += take;
                private_left -= take;
                r.private_accepted += take;
                positions.set(i, p);
            }
        }
        // Public: whole entries in a drand-shuffled order until the cap is hit.
        let mut public_left = r.params.hard_cap - r.private_accepted;
        let n = positions.len();
        let mut order: Vec<u32> = Vec::new(&env);
        for i in 0..n {
            order.push_back(i);
        }
        let mut seed = rand.clone();
        let mut i = n;
        while i > 1 {
            let mut b = Bytes::from_array(&env, &seed.to_array());
            b.extend_from_array(&i.to_be_bytes());
            seed = env.crypto().sha256(&b).to_bytes();
            let arr = seed.to_array();
            let x = u32::from_be_bytes([arr[0], arr[1], arr[2], arr[3]]);
            let j = x % i;
            let a = order.get_unchecked(i - 1);
            order.set(i - 1, order.get_unchecked(j));
            order.set(j, a);
            i -= 1;
        }
        for k in order.iter() {
            let mut p = positions.get_unchecked(k);
            if p.public_paid > 0 && public_left > 0 {
                // Fill in whole tickets.
                let room = public_left / r.params.ticket_size;
                let take = room.min(p.tickets as i128) * r.params.ticket_size;
                p.accepted += take;
                public_left -= take;
                r.public_accepted += take;
                positions.set(k, p);
            }
        }
        let raised = r.private_accepted + r.public_accepted;
        let success = raised >= r.params.soft_cap;
        for i in 0..n {
            let mut p = positions.get_unchecked(i);
            if success {
                p.saft = p.accepted * SAFT_UNIT / r.params.price;
                r.saft_total += p.saft;
            }
            // If the minimum was missed, `accepted` stays: what the raise would have taken decides the bonus share.
            // No rent is paid here for others, so a price jump can't stop a draw. Every position outlives the draw.
            env.storage().persistent().set(&Key::Pos(id, list.get_unchecked(i)), &p);
        }
        r.randomness = Some(rand);
        r.status = if success { 1 } else { 2 };
        r.escrow = if success { raised } else { 0 };
        r.idle_since = now(&env);
        if !success && raised == 0 {
            // Nobody took part, so there is nobody to share the bonus.
            let bonus = r.params.refund_bonus;
            pay_or_owe(&env, &mut r, bonus);
        }
        persist(&env, &Key::Raise(id), &r);
        Drawn { id, success, raised, round: r.params.lottery_round }.publish(&env);
        Ok(success)
    }

    /// If the draw never happened (drand stood still, say), anyone may call the
    /// raise off after 30 days. Every deposit comes back, and so does the bonus.
    /// Nobody can bring this about alone: from the end of the sale on, anyone may
    /// put the drand round on the beacon and draw. It takes no signature of the
    /// founder's, and one draw ends the way to a call-off for good.
    pub fn cancel(env: Env, id: u32) -> Result<(), Error> {
        let mut r = load(&env, id)?;
        if r.status != 0 {
            return Err(Error::AlreadyDrawn);
        }
        if now(&env) < DRAND_GENESIS + r.params.lottery_round * DRAND_PERIOD + NO_DRAW_SECS {
            return Err(Error::Window);
        }
        r.status = 2;
        let bonus = r.params.refund_bonus;
        pay_or_owe(&env, &mut r, bonus);
        persist(&env, &Key::Raise(id), &r);
        Drawn { id, success: false, raised: 0, round: 0 }.publish(&env);
        Ok(())
    }

    /// After the draw: pays back what wasn't accepted (plus a bonus share if the
    /// raise failed), once, and then hands over the investor's SAFT. If only the
    /// token fails, the money is out and the token can be claimed again; a call
    /// that can do neither is refused. Returns what was paid back this time.
    /// Anyone may call it for anyone: it only ever pays the investor.
    pub fn claim(env: Env, id: u32, investor: Address) -> Result<i128, Error> {
        let mut r = load(&env, id)?;
        if r.status == 0 {
            return Err(Error::NotDrawn);
        }
        let mut p = pos(&env, id, &investor);
        if p.claimed {
            return Err(Error::AlreadyClaimed);
        }
        let paid = p.private_escrow + p.public_paid;
        if paid == 0 {
            return Err(Error::NothingToClaim);
        }
        let raised = r.private_accepted + r.public_accepted;
        let refund = if p.refunded {
            0
        } else if r.status != 2 {
            paid - p.accepted
        } else if raised > 0 {
            // The bonus is for money that was at risk. A bid that stayed sealed, or lay above the private cap, wasn't.
            paid + r.params.refund_bonus * p.accepted / raised
        } else {
            paid
        };
        p.refunded = true;
        persist(&env, &Key::Pos(id, investor.clone()), &p);
        if refund > 0 {
            token::Client::new(&env, &r.params.quote).transfer(&env.current_contract_address(), &investor, &refund);
        }
        if p.saft == 0 || hand_out(&env, &r, &investor, p.saft) {
            p.claimed = true;
            persist(&env, &Key::Pos(id, investor), &p);
            if p.saft > 0 {
                r.minted += p.saft;
                persist(&env, &Key::Raise(id), &r);
            }
        } else if refund == 0 {
            return Err(Error::TokenNotReady);
        }
        Ok(refund)
    }

    // ------------------------------------------------------------ milestones

    pub fn claim_milestone(env: Env, id: u32, index: u32, evidence: String) -> Result<(), Error> {
        let mut r = load(&env, id)?;
        r.founder.require_auth();
        if r.status != 1 {
            return Err(Error::MilestoneState);
        }
        let mut m = r.milestones.get(index).ok_or(Error::BadMilestone)?;
        if m.claimed_at != 0 {
            return Err(Error::MilestoneState);
        }
        // Milestones go in order.
        if index > 0 && !r.milestones.get_unchecked(index - 1).released {
            return Err(Error::MilestoneState);
        }
        if evidence.len() > MAX_EVIDENCE {
            return Err(Error::BadParams);
        }
        m.claimed_at = now(&env);
        // Votes against a missing milestone don't count against a delivered one.
        m.veto_weight = 0;
        m.evidence = evidence;
        r.milestones.set(index, m);
        persist(&env, &Key::Raise(id), &r);
        MilestoneEvent { id, index, action: Symbol::new(&env, "claimed"), amount: 0 }.publish(&env);
        Ok(())
    }

    /// A holder vetoes a claimed milestone during its window. If the founder has
    /// stopped, holders can veto as well: when the next milestone still isn't
    /// claimed 90 days after the draw or the last release. After 360 days any one
    /// holder's vote stops the raise, also one given before. The weight is what
    /// the raise sold them, claimed or not.
    pub fn veto(env: Env, id: u32, index: u32, holder: Address) -> Result<bool, Error> {
        holder.require_auth();
        let mut r = load(&env, id)?;
        if r.status != 1 {
            return Err(Error::MilestoneState);
        }
        let mut m = r.milestones.get(index).ok_or(Error::BadMilestone)?;
        let t = now(&env);
        let claimed = m.claimed_at != 0;
        let open = if claimed {
            t < m.claimed_at + r.params.veto_secs
        } else {
            (index == 0 || r.milestones.get_unchecked(index - 1).released) && t >= r.idle_since + IDLE_SECS
        };
        if !open {
            return Err(Error::Window);
        }
        // A vote against a missing milestone isn't one against the delivered one.
        let vk = Key::Voted(id, if claimed { index } else { MAX_MILESTONES + index }, holder.clone());
        let voted = env.storage().persistent().has(&vk);
        // Whoever voted at 90 days may be the only one still there, so the last call takes their vote again.
        let last_call = !claimed && t >= r.idle_since + LAST_CALL_SECS;
        if voted && !last_call {
            return Err(Error::AlreadyVoted);
        }
        let w = pos(&env, id, &holder).saft;
        if w <= 0 {
            return Err(Error::NoWeight);
        }
        if !voted {
            persist(&env, &vk, &true);
            m.veto_weight += w;
        }
        let stopped = last_call || m.veto_weight * 10_000 >= r.saft_total * r.params.veto_bps as i128;
        r.milestones.set(index, m);
        if stopped {
            r.status = 3;
            MilestoneEvent { id, index, action: Symbol::new(&env, "vetoed"), amount: r.escrow - r.released }.publish(&env);
        }
        persist(&env, &Key::Raise(id), &r);
        Ok(stopped)
    }

    /// Pays a milestone to the founder once its veto window has passed. Anyone
    /// may call it, and it never fails because of the founder's account.
    pub fn release(env: Env, id: u32, index: u32) -> Result<i128, Error> {
        let mut r = load(&env, id)?;
        if r.status == 3 {
            return Err(Error::Vetoed);
        }
        if r.status != 1 {
            return Err(Error::MilestoneState);
        }
        let mut m = r.milestones.get(index).ok_or(Error::BadMilestone)?;
        if m.claimed_at == 0 || m.released {
            return Err(Error::MilestoneState);
        }
        if now(&env) < m.claimed_at + r.params.veto_secs {
            return Err(Error::Window);
        }
        let last = index + 1 == r.milestones.len();
        let amount = if last { r.escrow - r.released } else { r.escrow * r.params.milestones.get_unchecked(index).bps as i128 / 10_000 };
        m.released = true;
        r.milestones.set(index, m);
        r.released += amount;
        r.idle_since = now(&env);
        pay_or_owe(&env, &mut r, amount);
        persist(&env, &Key::Raise(id), &r);
        MilestoneEvent { id, index, action: Symbol::new(&env, "released"), amount }.publish(&env);
        Ok(amount)
    }

    /// After a veto: a holder's pro-rata share of the unreleased money plus the bonus.
    pub fn refund_vetoed(env: Env, id: u32, holder: Address) -> Result<i128, Error> {
        let r = load(&env, id)?;
        if r.status != 3 {
            return Err(Error::NotVetoed);
        }
        let mut p = pos(&env, id, &holder);
        if p.vetoed_refund || p.saft == 0 {
            return Err(Error::NothingToClaim);
        }
        p.vetoed_refund = true;
        persist(&env, &Key::Pos(id, holder.clone()), &p);
        let pool = r.escrow - r.released + r.params.refund_bonus;
        let amount = pool * p.saft / r.saft_total;
        token::Client::new(&env, &r.params.quote).transfer(&env.current_contract_address(), &holder, &amount);
        Ok(amount)
    }

    /// One flip: re-authorizes every SAFT holder so the asset trades on SDEX,
    /// and returns the refund bonus. Only after every milestone is released. For
    /// seven days after the last veto window the moment is the founder's; then
    /// anyone may launch, and the bonus is still the founder's.
    pub fn launch(env: Env, id: u32) -> Result<u32, Error> {
        finish(&env, id, true)
    }

    /// The way out if the one big launch should ever stop fitting into a
    /// transaction, because the network changed its limits, say. 30 days after
    /// anyone could have launched, this ends the raise without touching a
    /// holder, and `unfreeze` frees them one by one. Anyone may call it.
    pub fn launch_one_by_one(env: Env, id: u32) -> Result<(), Error> {
        finish(&env, id, false).map(|_| ())
    }

    /// Unfreezes one holder after the launch, should the launch have had to pass
    /// them over. Anyone may call it.
    pub fn unfreeze(env: Env, id: u32, holder: Address) -> Result<(), Error> {
        let r = load(&env, id)?;
        let p = pos(&env, id, &holder);
        if r.status != 4 || p.saft == 0 || !p.claimed {
            return Err(Error::NothingToClaim);
        }
        token::StellarAssetClient::new(&env, &r.params.saft).set_authorized(&holder, &true);
        Ok(())
    }

    /// Pays the founder what their account couldn't take before. Anyone may call it.
    pub fn pay_founder(env: Env, id: u32) -> Result<i128, Error> {
        let mut r = load(&env, id)?;
        let due = r.owed;
        if due == 0 {
            return Err(Error::NothingToClaim);
        }
        r.owed = 0;
        persist(&env, &Key::Raise(id), &r);
        token::Client::new(&env, &r.params.quote).transfer(&env.current_contract_address(), &r.founder, &due);
        Ok(due)
    }

    // ------------------------------------------------------------ views

    pub fn raise(env: Env, id: u32) -> Option<Raise> {
        env.storage().persistent().get(&Key::Raise(id))
    }
    pub fn position(env: Env, id: u32, investor: Address) -> Position {
        pos(&env, id, &investor)
    }
    pub fn investors(env: Env, id: u32) -> Vec<Address> {
        env.storage().persistent().get(&Key::Investors(id)).unwrap_or(Vec::new(&env))
    }
    /// The raise a SAFT belongs to, if any.
    pub fn raise_of(env: Env, saft: Address) -> Option<u32> {
        env.storage().persistent().get(&Key::Saft(saft))
    }
    pub fn allowed(env: Env, id: u32, who: Address) -> bool {
        env.storage().persistent().has(&Key::Allow(id, who))
    }
    pub fn count(env: Env) -> u32 {
        env.storage().instance().get::<_, u32>(&Key::Next).unwrap_or(1) - 1
    }
    pub fn beacon(env: Env) -> Address {
        env.storage().instance().get(&Key::Beacon).unwrap()
    }
    pub fn ticket_commitment(env: Env, investor: Address, amount: i128, salt: BytesN<32>) -> BytesN<32> {
        ticket_hash(&env, &investor, amount, &salt)
    }
    pub fn drand_round_at(_env: Env, ts: u64) -> u64 {
        round_at(ts)
    }
}
