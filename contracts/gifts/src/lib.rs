//! Zinuk gifts: money inside a moment.
//!
//! * **Send money home with a video.** A sender locks any SEP-41 token (USDC,
//!   a creator's coin, ...) against a moment and a one-time *claim key*. The
//!   claim key's secret travels only in the link's `#fragment`, so the server
//!   never sees it. The recipient signs "pay gift N to address X" with it, and
//!   the contract checks that ed25519 signature on chain. Because the
//!   signature names the destination, a watcher who copies the claim
//!   transaction can't redirect the money. Unclaimed gifts go back to the
//!   sender after expiry.
//! * **Tips.** A direct transfer to a moment's creator, recorded per moment so
//!   the feed can show real tip totals from chain events.
#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token, xdr::ToXdr, Address, Bytes,
    BytesN, Env, String,
};

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 90 * DAY_LEDGERS;
const BUMP: u32 = 30 * DAY_LEDGERS;
pub const CLAIM_DOMAIN: &[u8] = b"juno-gift-claim-v1";
pub const MIN_EXPIRY_SECS: u64 = 3_600;
pub const MAX_EXPIRY_SECS: u64 = 90 * 86_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    BadExpiry = 2,
    NoGift = 3,
    NotOpen = 4,
    Expired = 5,
    NotExpired = 6,
    SelfTip = 7,
    KeyReused = 8,
}

/// 0 open, 1 claimed, 2 refunded.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Gift {
    pub id: u64,
    pub from: Address,
    pub token: Address,
    pub amount: i128,
    pub claim_key: BytesN<32>,
    /// The moment (video) the money is attached to: app moment id.
    pub moment: String,
    /// sha256 of the moment's video, so the gift pins the exact clip.
    pub media_hash: BytesN<32>,
    pub created_at: u64,
    pub expires_at: u64,
    pub status: u32,
    pub claimed_by: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TipTotals {
    pub count: u32,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Next,
    Gift(u64),
    KeyUsed(BytesN<32>),
    Tips(String, Address),
}

#[contractevent(topics = ["juno", "gift"])]
pub struct GiftSent {
    #[topic]
    pub from: Address,
    pub id: u64,
    pub token: Address,
    pub amount: i128,
    pub moment: String,
}

#[contractevent(topics = ["juno", "claim"])]
pub struct GiftClaimed {
    #[topic]
    pub to: Address,
    pub id: u64,
    pub amount: i128,
}

#[contractevent(topics = ["juno", "refund"])]
pub struct GiftRefunded {
    #[topic]
    pub from: Address,
    pub id: u64,
    pub amount: i128,
}

#[contractevent(topics = ["juno", "tip"])]
pub struct Tipped {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub token: Address,
    pub amount: i128,
    pub moment: String,
}

#[contract]
pub struct Gifts;

/// The message a claim key signs: domain || contract || id || destination.
pub fn claim_message(env: &Env, id: u64, to: &Address) -> Bytes {
    let mut m = Bytes::from_slice(env, CLAIM_DOMAIN);
    m.append(&env.current_contract_address().to_xdr(env));
    m.extend_from_array(&id.to_be_bytes());
    m.append(&to.clone().to_xdr(env));
    m
}

fn load(env: &Env, id: u64) -> Gift {
    env.storage().persistent().get(&Key::Gift(id)).unwrap_or_else(|| panic_with_error!(env, Error::NoGift))
}
fn save(env: &Env, g: &Gift) {
    let k = Key::Gift(g.id);
    env.storage().persistent().set(&k, g);
    env.storage().persistent().extend_ttl(&k, BUMP, KEEP);
}

#[contractimpl]
impl Gifts {
    /// Locks `amount` of `token` for whoever holds the claim key's secret.
    pub fn send(
        env: Env,
        from: Address,
        token: Address,
        amount: i128,
        claim_key: BytesN<32>,
        moment: String,
        media_hash: BytesN<32>,
        expires_in: u64,
    ) -> u64 {
        from.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        if expires_in < MIN_EXPIRY_SECS || expires_in > MAX_EXPIRY_SECS {
            panic_with_error!(&env, Error::BadExpiry);
        }
        // One gift per claim key, so a leaked old link can't open a new gift.
        let used = Key::KeyUsed(claim_key.clone());
        if env.storage().persistent().has(&used) {
            panic_with_error!(&env, Error::KeyReused);
        }
        env.storage().persistent().set(&used, &true);
        env.storage().persistent().extend_ttl(&used, BUMP, KEEP);
        token::Client::new(&env, &token).transfer(&from, &env.current_contract_address(), &amount);
        let id: u64 = env.storage().instance().get(&Key::Next).unwrap_or(1);
        env.storage().instance().set(&Key::Next, &(id + 1));
        env.storage().instance().extend_ttl(BUMP, KEEP);
        let now = env.ledger().timestamp();
        save(
            &env,
            &Gift {
                id,
                from: from.clone(),
                token: token.clone(),
                amount,
                claim_key,
                moment: moment.clone(),
                media_hash,
                created_at: now,
                expires_at: now + expires_in,
                status: 0,
                claimed_by: None,
            },
        );
        GiftSent { from, id, token, amount, moment }.publish(&env);
        id
    }

    /// Pays the gift to `to`. `signature` is the claim key's ed25519
    /// signature over `claim_message(id, to)`. Anyone may submit it (a fee
    /// sponsor does, so the recipient needs no XLM).
    pub fn claim(env: Env, id: u64, to: Address, signature: BytesN<64>) -> i128 {
        let mut g = load(&env, id);
        if g.status != 0 {
            panic_with_error!(&env, Error::NotOpen);
        }
        if env.ledger().timestamp() >= g.expires_at {
            panic_with_error!(&env, Error::Expired);
        }
        // Traps if the signature is wrong.
        env.crypto().ed25519_verify(&g.claim_key, &claim_message(&env, id, &to), &signature);
        g.status = 1;
        g.claimed_by = Some(to.clone());
        save(&env, &g);
        token::Client::new(&env, &g.token).transfer(&env.current_contract_address(), &to, &g.amount);
        GiftClaimed { to, id, amount: g.amount }.publish(&env);
        g.amount
    }

    /// After expiry, an unclaimed gift goes back to its sender.
    pub fn refund(env: Env, id: u64) -> i128 {
        let mut g = load(&env, id);
        if g.status != 0 {
            panic_with_error!(&env, Error::NotOpen);
        }
        if env.ledger().timestamp() < g.expires_at {
            panic_with_error!(&env, Error::NotExpired);
        }
        g.status = 2;
        save(&env, &g);
        token::Client::new(&env, &g.token).transfer(&env.current_contract_address(), &g.from, &g.amount);
        GiftRefunded { from: g.from.clone(), id, amount: g.amount }.publish(&env);
        g.amount
    }

    /// Tips a moment's creator directly and records it against the moment.
    pub fn tip(env: Env, from: Address, to: Address, token: Address, amount: i128, moment: String) {
        from.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        if from == to {
            panic_with_error!(&env, Error::SelfTip);
        }
        token::Client::new(&env, &token).transfer(&from, &to, &amount);
        let k = Key::Tips(moment.clone(), token.clone());
        let mut t: TipTotals = env.storage().persistent().get(&k).unwrap_or(TipTotals { count: 0, amount: 0 });
        t.count += 1;
        t.amount += amount;
        env.storage().persistent().set(&k, &t);
        env.storage().persistent().extend_ttl(&k, BUMP, KEEP);
        Tipped { from, to, token, amount, moment }.publish(&env);
    }

    pub fn gift(env: Env, id: u64) -> Option<Gift> {
        env.storage().persistent().get(&Key::Gift(id))
    }
    pub fn tips(env: Env, moment: String, token: Address) -> TipTotals {
        env.storage().persistent().get(&Key::Tips(moment, token)).unwrap_or(TipTotals { count: 0, amount: 0 })
    }
    pub fn next_id(env: Env) -> u64 {
        env.storage().instance().get(&Key::Next).unwrap_or(1)
    }
    /// The exact bytes a claim key must sign (for clients).
    pub fn message(env: Env, id: u64, to: Address) -> Bytes {
        claim_message(&env, id, &to)
    }
}
