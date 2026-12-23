//! Zinuk Kol: tip anyone on Bluesky; they claim with a proof from their own
//! Bluesky server, checked on chain.
//!
//! * `tip` locks USDC (the one token set at deployment) for a Bluesky DID
//!   (resolved from the handle by the app at tip time; the DID is the stable
//!   identity, the handle can change).
//! * `bind` takes a public proof that the DID published a post whose text holds
//!   `zinuk:<stellar address>`: the DID's PLC log (genesis hash = the DID,
//!   every rotation-key signature and prev link), the repo's signed commit and
//!   the MST path to the post. Everything is checked here with Soroban's
//!   sha256 / secp256k1 / secp256r1 host functions: no OAuth, no relayer and
//!   no oracle is trusted. Anyone may submit a proof. What this can't see: that
//!   the log goes on after the last operation it was given, so a signing key
//!   the account has since replaced still counts.
//! * `claim` pays the tips you name to the address their DID is bound to, a
//!   few at a time, so no tip can stand in the way of another.
//! * `bound_to` lets other contracts (the coin's creator badge) ask who a DID
//!   belongs to.
#![no_std]
extern crate alloc;

mod cbor;
mod codec;
mod proof;
#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Bytes, BytesN, Env, String, Vec,
};

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 90 * DAY_LEDGERS;
const BUMP: u32 = 30 * DAY_LEDGERS;
/// Unclaimed tips can be taken back by the tipper after this long.
pub const REFUND_AFTER_SECS: u64 = 30 * 86_400;
/// The smallest tip: 0.10 USDC.
pub const MIN_TIP: i128 = 1_000_000;
/// Most tips one `claim` pays, and most that one `pending` lists: what fits
/// into a transaction with room to spare (test in contracts/factory).
pub const MAX_IDS: u32 = 30;
/// Longest link of a tip, in bytes.
pub const MAX_URI: u32 = 300;
/// How far a post's or commit's own clock may run ahead of the ledger's.
pub const CLOCK_SLACK_SECS: u64 = 600;
const POSTS: &[u8] = b"app.bsky.feed.post/";

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    BadCbor = 1,
    BadKey = 2,
    BadSignature = 3,
    BadDid = 4,
    BadPlc = 5,
    BadCommit = 6,
    BadPath = 7,
    BadRecord = 8,
    NotInRepo = 9,
    NoClaimText = 10,
    StaleProof = 11,
    NotBound = 12,
    BadAmount = 13,
    NoTip = 14,
    NotPending = 15,
    TooEarly = 16,
    TooManyIds = 17,
    NotAPost = 18,
    BadTime = 19,
    BadUri = 20,
    /// The account is from Bluesky's first months (log starts with `create`).
    EarlyAccount = 21,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proof {
    /// "collection/rkey" of the claim record.
    pub key: String,
    /// Signed PLC operations, genesis first (DAG-CBOR).
    pub ops: Vec<Bytes>,
    /// For each op, the index of the rotation key that signed it.
    pub op_signers: Vec<u32>,
    pub commit: Bytes,
    /// MST nodes from the root to the node holding `key`.
    pub nodes: Vec<Bytes>,
    pub record: Bytes,
    /// Uncompressed forms of any P-256 keys involved (checked against the
    /// compressed did:key before use).
    pub p256_keys: Vec<BytesN<65>>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Binding {
    pub did: String,
    pub address: Address,
    pub rev: String,
    pub record_key: String,
    pub bound_at: u64,
}

/// status: 0 pending, 1 claimed, 2 refunded.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tip {
    pub id: u64,
    pub from: Address,
    pub did: String,
    pub amount: i128,
    /// at:// URI of the post being tipped, or empty for the account.
    pub uri: String,
    pub at: u64,
    pub status: u32,
    /// Its place in the account's list. It never moves.
    pub slot: u32,
}

/// What waits for one account.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Waiting {
    pub count: u32,
    pub amount: i128,
    /// The next free place on its list: `pending` has nothing from here on.
    pub next: u32,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Next,
    Tip(u64),
    Waiting(String),
    /// The list of an account, one entry a waiting tip: (account, place) -> tip
    /// id. No entry grows, so nobody can fill it. A place is emptied when its
    /// tip is paid and never used again: nothing else moves, so a new tip that
    /// lands a moment earlier doesn't undo a claim already on its way.
    Slot(String, u32),
    Bind(String),
}

#[contractevent(topics = ["kol", "tip"])]
pub struct Tipped {
    #[topic]
    pub did: String,
    pub from: Address,
    pub id: u64,
    pub token: Address,
    pub amount: i128,
    pub uri: String,
}

#[contractevent(topics = ["kol", "bind"])]
pub struct Bound {
    #[topic]
    pub did: String,
    pub address: Address,
    pub rev: String,
}

#[contractevent(topics = ["kol", "claim"])]
pub struct Claimed {
    #[topic]
    pub did: String,
    pub to: Address,
    pub ids: Vec<u64>,
    pub amount: i128,
}

#[contract]
pub struct Kol;

fn to_vec(s: &String) -> alloc::vec::Vec<u8> {
    let mut v = alloc::vec![0u8; s.len() as usize];
    s.copy_into_slice(&mut v);
    v
}

fn bytes_vec(b: &Bytes) -> alloc::vec::Vec<u8> {
    let mut v = alloc::vec![0u8; b.len() as usize];
    b.copy_into_slice(&mut v);
    v
}

fn persist<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, k: &Key, v: &V) {
    env.storage().persistent().set(k, v);
    env.storage().persistent().extend_ttl(k, BUMP, KEEP);
}

fn usdc(env: &Env) -> token::Client<'_> {
    token::Client::new(env, &env.storage().instance().get::<_, Address>(&Key::Token).unwrap())
}

fn waiting(env: &Env, did: &String) -> Waiting {
    env.storage().persistent().get(&Key::Waiting(did.clone())).unwrap_or(Waiting { count: 0, amount: 0, next: 0 })
}

fn tip_entry(env: &Env, id: u64) -> Option<Tip> {
    env.storage().persistent().get(&Key::Tip(id))
}

/// Takes a waiting tip off the list.
fn close(env: &Env, w: &mut Waiting, mut t: Tip, status: u32) {
    w.count -= 1;
    w.amount -= t.amount;
    env.storage().persistent().remove(&Key::Slot(t.did.clone(), t.slot));
    t.status = status;
    persist(env, &Key::Tip(t.id), &t);
}

/// "did:plc:" and 24 characters of base32: the only accounts that can ever claim.
fn is_plc(did: &String) -> bool {
    if did.len() != 32 {
        return false;
    }
    let mut d = [0u8; 32];
    did.copy_into_slice(&mut d);
    d.starts_with(b"did:plc:") && d[8..].iter().all(|b| matches!(b, b'a'..=b'z' | b'2'..=b'7'))
}

#[contractimpl]
impl Kol {
    /// `token` is the only one tips can be made in (USDC): with any token
    /// allowed, worthless ones could be shown as money waiting.
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage().instance().extend_ttl(BUMP, KEEP);
    }

    /// Checks a proof without storing anything; returns the commit rev.
    pub fn verify(env: Env, did: String, claimant: Address, proof: Proof) -> Result<String, Error> {
        let d = to_vec(&did);
        let key = to_vec(&proof.key);
        let rkey = key.strip_prefix(POSTS).ok_or(Error::NotAPost)?;
        let signing = proof::check_plc(&env, &d, &proof.ops, &proof.op_signers, &proof.p256_keys)?;
        let record = bytes_vec(&proof.record);
        let checked = proof::check_repo(&env, &d, &key, signing, &proof.commit, &proof.nodes, &record, &proof.p256_keys)?;
        // A time ahead of now would beat every later proof.
        let latest = env.ledger().timestamp() + CLOCK_SLACK_SECS;
        for tid in [rkey, checked.rev.as_slice()] {
            if proof::tid_secs(tid).ok_or(Error::BadTime)? > latest {
                return Err(Error::BadTime);
            }
        }
        if !proof::names(&record, &claimant)? {
            return Err(Error::NoClaimText);
        }
        Ok(String::from_bytes(&env, &checked.rev))
    }

    /// Binds `did` to `claimant` if the proof holds. A later post in a later
    /// commit can move the binding, e.g. after the author changes wallets. An
    /// earlier post can't, even against today's commit: it is still there.
    pub fn bind(env: Env, did: String, claimant: Address, proof: Proof) -> Result<Binding, Error> {
        let rev = Self::verify(env.clone(), did.clone(), claimant.clone(), proof.clone())?;
        let k = Key::Bind(did.clone());
        if let Some(old) = env.storage().persistent().get::<_, Binding>(&k) {
            if to_vec(&rev) <= to_vec(&old.rev) || to_vec(&proof.key) <= to_vec(&old.record_key) {
                return Err(Error::StaleProof);
            }
        }
        let b = Binding { did: did.clone(), address: claimant.clone(), rev: rev.clone(), record_key: proof.key, bound_at: env.ledger().timestamp() };
        persist(&env, &k, &b);
        Bound { did, address: claimant, rev }.publish(&env);
        Ok(b)
    }

    pub fn tip(env: Env, from: Address, did: String, amount: i128, uri: String) -> Result<u64, Error> {
        from.require_auth();
        if amount < MIN_TIP {
            return Err(Error::BadAmount);
        }
        if !is_plc(&did) {
            return Err(Error::BadDid);
        }
        if uri.len() > MAX_URI {
            return Err(Error::BadUri);
        }
        let mut w = waiting(&env, &did);
        let id: u64 = env.storage().instance().get(&Key::Next).unwrap_or(1);
        env.storage().instance().set(&Key::Next, &(id + 1));
        env.storage().instance().extend_ttl(BUMP, KEEP);
        let t = Tip { id, from: from.clone(), did: did.clone(), amount, uri: uri.clone(), at: env.ledger().timestamp(), status: 0, slot: w.next };
        persist(&env, &Key::Tip(id), &t);
        persist(&env, &Key::Slot(did.clone(), w.next), &id);
        w.next += 1;
        w.count += 1;
        w.amount += amount;
        persist(&env, &Key::Waiting(did.clone()), &w);
        let usdc = usdc(&env);
        usdc.transfer(&from, &env.current_contract_address(), &amount);
        Tipped { did, from, id, token: usdc.address, amount, uri }.publish(&env);
        Ok(id)
    }

    /// Pays the named tips of `did` to its bound address, all in one transfer.
    /// Anyone may call. Ids that aren't waiting for this account are passed
    /// over, so a claim that landed a moment earlier doesn't undo this one.
    pub fn claim(env: Env, did: String, ids: Vec<u64>) -> Result<i128, Error> {
        if ids.len() > MAX_IDS {
            return Err(Error::TooManyIds);
        }
        let b: Binding = env.storage().persistent().get(&Key::Bind(did.clone())).ok_or(Error::NotBound)?;
        let mut w = waiting(&env, &did);
        let mut paid = Vec::new(&env);
        let mut total = 0i128;
        for id in ids.iter() {
            let Some(t) = tip_entry(&env, id) else { continue };
            if t.status != 0 || t.did != did {
                continue;
            }
            total += t.amount;
            close(&env, &mut w, t, 1);
            paid.push_back(id);
        }
        if total == 0 {
            return Err(Error::NoTip);
        }
        persist(&env, &Key::Waiting(did.clone()), &w);
        usdc(&env).transfer(&env.current_contract_address(), &b.address, &total);
        Claimed { did, to: b.address, ids: paid, amount: total }.publish(&env);
        Ok(total)
    }

    /// A tip nobody claimed in 30 days goes back to the tipper. Anyone may call.
    pub fn refund(env: Env, id: u64) -> Result<i128, Error> {
        let t = tip_entry(&env, id).ok_or(Error::NoTip)?;
        if t.status != 0 {
            return Err(Error::NotPending);
        }
        if env.ledger().timestamp() < t.at + REFUND_AFTER_SECS {
            return Err(Error::TooEarly);
        }
        let (did, from, amount) = (t.did.clone(), t.from.clone(), t.amount);
        let mut w = waiting(&env, &did);
        close(&env, &mut w, t, 2);
        persist(&env, &Key::Waiting(did), &w);
        usdc(&env).transfer(&env.current_contract_address(), &from, &amount);
        Ok(amount)
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }
    pub fn bound_to(env: Env, did: String) -> Option<Address> {
        env.storage().persistent().get::<_, Binding>(&Key::Bind(did)).map(|b| b.address)
    }
    pub fn binding(env: Env, did: String) -> Option<Binding> {
        env.storage().persistent().get(&Key::Bind(did))
    }
    pub fn get_tip(env: Env, id: u64) -> Option<Tip> {
        tip_entry(&env, id)
    }
    /// How many tips wait for `did`, and what they add up to.
    pub fn waiting(env: Env, did: String) -> Waiting {
        waiting(&env, &did)
    }
    /// The tips waiting at places `start` to `start + limit` (30 at most) of
    /// the list of `did`. Places whose tip was paid are left out, so a page can
    /// come back short or empty: go on until `waiting(did).next`.
    pub fn pending(env: Env, did: String, start: u32, limit: u32) -> Vec<Tip> {
        let end = waiting(&env, &did).next.min(start.saturating_add(limit.min(MAX_IDS)));
        let mut out = Vec::new(&env);
        for i in start..end {
            if let Some(id) = env.storage().persistent().get::<_, u64>(&Key::Slot(did.clone(), i)) {
                out.push_back(tip_entry(&env, id).unwrap());
            }
        }
        out
    }
}
