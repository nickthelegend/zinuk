//! Zinuk factory: one call turns a moment into its own coin contract.
//!
//! The factory pins the coin wasm, the quote token (USDC) and the bounds a
//! creator may pick for the opening auction, then deploys a fresh `juno-coin`
//! per moment with its constructor. Slugs are unique, and only capital letters,
//! digits and dashes: no invisible signs, no letters of another alphabet.
#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, xdr::ToXdr, Address, BytesN, Env,
    String, Vec,
};

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 60 * DAY_LEDGERS;
const BUMP: u32 = 30 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    SlugTaken = 1,
    BadSlug = 2,
    BadWindow = 3,
}

/// Mirrors `juno_coin::Meta` (same field names and order, so the XDR matches).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Meta {
    pub slug: String,
    pub title: String,
    pub media: String,
    pub media_hash: BytesN<32>,
    pub kind: u32,
}

/// Mirrors `juno_coin::Config`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub quote: Address,
    pub commit_secs: u64,
    pub reveal_secs: u64,
    pub auction_units: u32,
    pub curve_units: u32,
    pub base_price: i128,
    pub escrow_lot: i128,
    pub max_bids: u32,
    pub kol: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settings {
    pub admin: Address,
    pub coin_wasm: BytesN<32>,
    pub quote: Address,
    pub auction_units: u32,
    pub curve_units: u32,
    pub base_price: i128,
    pub escrow_lot: i128,
    pub max_bids: u32,
    pub min_window: u64,
    pub max_window: u64,
    /// The Kol contract every coin asks for its creator's Bluesky mark.
    pub kol: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Launched {
    pub coin: Address,
    pub creator: Address,
    pub slug: String,
    pub kind: u32,
    pub at: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Settings,
    Count,
    Coin(u32),
    Slug(String),
}

#[contractevent(topics = ["juno", "launch"])]
pub struct Launch {
    #[topic]
    pub creator: Address,
    pub coin: Address,
    pub slug: String,
    pub index: u32,
}

#[contract]
pub struct Factory;

fn settings(env: &Env) -> Settings {
    env.storage().instance().get(&Key::Settings).unwrap()
}

#[contractimpl]
impl Factory {
    pub fn __constructor(env: Env, settings: Settings) {
        env.storage().instance().set(&Key::Settings, &settings);
        env.storage().instance().set(&Key::Count, &0u32);
    }

    /// Deploys a coin for a moment. `commit_secs` / `reveal_secs` must sit
    /// inside the factory's window bounds.
    pub fn launch(env: Env, creator: Address, meta: Meta, commit_secs: u64, reveal_secs: u64) -> Address {
        creator.require_auth();
        let s = settings(&env);
        let n = meta.slug.len();
        if n == 0 || n > 12 {
            panic_with_error!(&env, Error::BadSlug);
        }
        let mut letters = [0u8; 12];
        let letters = &mut letters[..n as usize];
        meta.slug.copy_into_slice(letters);
        if !letters.iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || *b == b'-') {
            panic_with_error!(&env, Error::BadSlug);
        }
        if commit_secs < s.min_window || reveal_secs < s.min_window || commit_secs > s.max_window || reveal_secs > s.max_window {
            panic_with_error!(&env, Error::BadWindow);
        }
        let slug_key = Key::Slug(meta.slug.clone());
        if env.storage().persistent().has(&slug_key) {
            panic_with_error!(&env, Error::SlugTaken);
        }
        let index: u32 = env.storage().instance().get(&Key::Count).unwrap_or(0);
        let mut pre = creator.clone().to_xdr(&env);
        pre.extend_from_array(&index.to_be_bytes());
        let salt = env.crypto().sha256(&pre).to_bytes();
        let config = Config {
            quote: s.quote.clone(),
            commit_secs,
            reveal_secs,
            auction_units: s.auction_units,
            curve_units: s.curve_units,
            base_price: s.base_price,
            escrow_lot: s.escrow_lot,
            max_bids: s.max_bids,
            kol: s.kol.clone(),
        };
        let coin = env.deployer().with_current_contract(salt).deploy_contract(
            soroban_sdk::ContractExecutable::Wasm(s.coin_wasm.clone()),
            (env.current_contract_address(), creator.clone(), meta.clone(), config),
        );
        let rec = Launched { coin: coin.clone(), creator: creator.clone(), slug: meta.slug.clone(), kind: meta.kind, at: env.ledger().timestamp() };
        env.storage().persistent().set(&Key::Coin(index), &rec);
        env.storage().persistent().extend_ttl(&Key::Coin(index), BUMP, KEEP);
        env.storage().persistent().set(&slug_key, &coin);
        env.storage().persistent().extend_ttl(&slug_key, BUMP, KEEP);
        env.storage().instance().set(&Key::Count, &(index + 1));
        env.storage().instance().extend_ttl(BUMP, KEEP);
        Launch { creator, coin: coin.clone(), slug: meta.slug, index }.publish(&env);
        coin
    }

    /// Admin only: point new launches at a new coin wasm (existing coins keep theirs).
    pub fn set_coin_wasm(env: Env, wasm: BytesN<32>) {
        let mut s = settings(&env);
        s.admin.require_auth();
        s.coin_wasm = wasm;
        env.storage().instance().set(&Key::Settings, &s);
    }

    pub fn settings(env: Env) -> Settings {
        settings(&env)
    }
    pub fn count(env: Env) -> u32 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }
    pub fn coin(env: Env, index: u32) -> Option<Launched> {
        env.storage().persistent().get(&Key::Coin(index))
    }
    pub fn by_slug(env: Env, slug: String) -> Option<Address> {
        env.storage().persistent().get(&Key::Slug(slug))
    }
    /// Newest first, `limit` at most 50.
    pub fn recent(env: Env, limit: u32) -> Vec<Launched> {
        let n: u32 = env.storage().instance().get(&Key::Count).unwrap_or(0);
        let lim = if limit > 50 { 50 } else { limit };
        let mut out = Vec::new(&env);
        let mut i = n;
        while i > 0 && out.len() < lim {
            i -= 1;
            if let Some(r) = env.storage().persistent().get::<_, Launched>(&Key::Coin(i)) {
                out.push_back(r);
            }
        }
        out
    }
}
