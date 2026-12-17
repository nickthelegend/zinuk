//! Juno Kol: tip anyone on Bluesky; they claim with a proof from their own
//! Bluesky server, checked on chain.
//!
//! * `tip` locks a token for a Bluesky DID (resolved from the handle by the
//!   app at tip time; the DID is the stable identity, the handle can change).
//! * `bind` takes a public proof that the DID published a record containing
//!   `juno:<stellar address>`: the DID's PLC audit log (genesis hash = the DID,
//!   every rotation-key signature and prev link), the repo's signed commit and
//!   the MST path to the record. Everything is checked here with Soroban's
//!   sha256 / secp256k1 / secp256r1 host functions: no OAuth, no relayer and
//!   no oracle is trusted. Anyone may submit a proof.
//! * `claim` pays a DID's tips to the address it is bound to.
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
pub const MAX_TIPS_PER_DID: u32 = 200;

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
    TooManyTips = 17,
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
    pub token: Address,
    pub amount: i128,
    /// at:// URI of the post being tipped, or empty for the account.
    pub uri: String,
    pub at: u64,
    pub status: u32,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Next,
    Tip(u64),
    DidTips(String),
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
    pub id: u64,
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

#[contractimpl]
impl Kol {
    /// Checks a proof without storing anything; returns the commit rev.
    pub fn verify(env: Env, did: String, claimant: Address, proof: Proof) -> Result<String, Error> {
        let d = to_vec(&did);
        let signing = proof::check_plc(&env, &d, &proof.ops, &proof.op_signers, &proof.p256_keys)?;
        let record = bytes_vec(&proof.record);
        let checked = proof::check_repo(&env, &d, &to_vec(&proof.key), signing, &proof.commit, &proof.nodes, &record, &proof.p256_keys)?;
        if !proof::names(&record, &claimant) {
            return Err(Error::NoClaimText);
        }
        Ok(String::from_bytes(&env, &checked.rev))
    }

    /// Binds `did` to `claimant` if the proof holds. A later proof (newer
    /// repo rev) can move the binding, e.g. after the author changes wallets.
    pub fn bind(env: Env, did: String, claimant: Address, proof: Proof) -> Result<Binding, Error> {
        let rev = Self::verify(env.clone(), did.clone(), claimant.clone(), proof.clone())?;
        let k = Key::Bind(did.clone());
        if let Some(old) = env.storage().persistent().get::<_, Binding>(&k) {
            if to_vec(&rev) <= to_vec(&old.rev) {
                return Err(Error::StaleProof);
            }
        }
        let b = Binding { did: did.clone(), address: claimant.clone(), rev: rev.clone(), record_key: proof.key, bound_at: env.ledger().timestamp() };
        persist(&env, &k, &b);
        Bound { did, address: claimant, rev }.publish(&env);
        Ok(b)
    }

    pub fn tip(env: Env, from: Address, did: String, token: Address, amount: i128, uri: String) -> Result<u64, Error> {
        from.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if !to_vec(&did).starts_with(b"did:plc:") {
            return Err(Error::BadDid);
        }
        let lk = Key::DidTips(did.clone());
        let mut list: Vec<u64> = env.storage().persistent().get(&lk).unwrap_or(Vec::new(&env));
        if list.len() >= MAX_TIPS_PER_DID {
            return Err(Error::TooManyTips);
        }
        token::Client::new(&env, &token).transfer(&from, &env.current_contract_address(), &amount);
        let id: u64 = env.storage().instance().get(&Key::Next).unwrap_or(1);
        env.storage().instance().set(&Key::Next, &(id + 1));
        env.storage().instance().extend_ttl(BUMP, KEEP);
        let t = Tip { id, from: from.clone(), did: did.clone(), token: token.clone(), amount, uri: uri.clone(), at: env.ledger().timestamp(), status: 0 };
        persist(&env, &Key::Tip(id), &t);
        list.push_back(id);
        persist(&env, &lk, &list);
        Tipped { did, from, id, token, amount, uri }.publish(&env);
        Ok(id)
    }

    /// Pays every pending tip for `did` to its bound address. Anyone may call.
    pub fn claim(env: Env, did: String) -> Result<i128, Error> {
        let b: Binding = env.storage().persistent().get(&Key::Bind(did.clone())).ok_or(Error::NotBound)?;
        let lk = Key::DidTips(did.clone());
        let list: Vec<u64> = env.storage().persistent().get(&lk).unwrap_or(Vec::new(&env));
        let mut total = 0i128;
        for id in list.iter() {
            let mut t: Tip = env.storage().persistent().get(&Key::Tip(id)).unwrap();
            if t.status != 0 {
                continue;
            }
            t.status = 1;
            persist(&env, &Key::Tip(id), &t);
            token::Client::new(&env, &t.token).transfer(&env.current_contract_address(), &b.address, &t.amount);
            total += t.amount;
            Claimed { did: did.clone(), to: b.address.clone(), id, amount: t.amount }.publish(&env);
        }
        // Settled tips leave the pending list.
        persist(&env, &lk, &Vec::<u64>::new(&env));
        if total == 0 {
            return Err(Error::NoTip);
        }
        Ok(total)
    }

    /// A tip nobody claimed in 30 days goes back to the tipper.
    pub fn refund(env: Env, id: u64) -> Result<i128, Error> {
        let mut t: Tip = env.storage().persistent().get(&Key::Tip(id)).ok_or(Error::NoTip)?;
        if t.status != 0 {
            return Err(Error::NotPending);
        }
        if env.ledger().timestamp() < t.at + REFUND_AFTER_SECS {
            return Err(Error::TooEarly);
        }
        t.status = 2;
        persist(&env, &Key::Tip(id), &t);
        token::Client::new(&env, &t.token).transfer(&env.current_contract_address(), &t.from, &t.amount);
        Ok(t.amount)
    }

    pub fn bound_to(env: Env, did: String) -> Option<Address> {
        env.storage().persistent().get::<_, Binding>(&Key::Bind(did)).map(|b| b.address)
    }
    pub fn binding(env: Env, did: String) -> Option<Binding> {
        env.storage().persistent().get(&Key::Bind(did))
    }
    pub fn get_tip(env: Env, id: u64) -> Option<Tip> {
        env.storage().persistent().get(&Key::Tip(id))
    }
    pub fn pending(env: Env, did: String) -> Vec<Tip> {
        let list: Vec<u64> = env.storage().persistent().get(&Key::DidTips(did)).unwrap_or(Vec::new(&env));
        let mut out = Vec::new(&env);
        for id in list.iter() {
            let t: Tip = env.storage().persistent().get(&Key::Tip(id)).unwrap();
            if t.status == 0 {
                out.push_back(t);
            }
        }
        out
    }
}
