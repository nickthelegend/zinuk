//! Zinuk passkey account: a smart wallet controlled by the phone's passkey.
//!
//! The recipient of "money home" opens the claim link, makes a passkey (Face
//! ID / fingerprint) and gets this contract as their Stellar account, with no
//! extension, no seed phrase and no XLM: Zinuk's fee sponsor submits the
//! transactions, and every spend still needs a fresh passkey signature
//! checked here with secp256r1_verify. The WebAuthn check is reused from
//! Pitayon.
#![no_std]

mod webauthn;
#[cfg(test)]
mod test;

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

const DAY_LEDGERS: u32 = 17_280;
const KEEP: u32 = 180 * DAY_LEDGERS;
const BUMP: u32 = 90 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    BadWebAuthn = 1,
    UnknownKey = 2,
    LastKey = 3,
    TooManyKeys = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WebAuthnProof {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    /// Compact (r || s) P-256 signature, s normalized to the low half.
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signature {
    pub key: BytesN<65>,
    pub proof: WebAuthnProof,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Keys,
}

#[contract]
pub struct Account;

fn keys(env: &Env) -> Vec<BytesN<65>> {
    env.storage().instance().get(&Key::Keys).unwrap()
}

#[contractimpl]
impl Account {
    pub fn __constructor(env: Env, key: BytesN<65>) {
        let mut v = Vec::new(&env);
        v.push_back(key);
        env.storage().instance().set(&Key::Keys, &v);
        env.storage().instance().extend_ttl(BUMP, KEEP);
    }

    /// Adds another passkey (e.g. a second phone). Needs a passkey signature.
    pub fn add_key(env: Env, key: BytesN<65>) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        let mut v = keys(&env);
        if v.len() >= 5 {
            return Err(Error::TooManyKeys);
        }
        if !v.contains(&key) {
            v.push_back(key);
        }
        env.storage().instance().set(&Key::Keys, &v);
        Ok(())
    }

    pub fn remove_key(env: Env, key: BytesN<65>) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        let v = keys(&env);
        if v.len() <= 1 {
            return Err(Error::LastKey);
        }
        let i = v.first_index_of(&key).ok_or(Error::UnknownKey)?;
        let mut v = v;
        v.remove(i);
        env.storage().instance().set(&Key::Keys, &v);
        Ok(())
    }

    pub fn keys(env: Env) -> Vec<BytesN<65>> {
        keys(&env)
    }
}

#[contractimpl]
impl CustomAccountInterface for Account {
    type Signature = Signature;
    type Error = Error;

    fn __check_auth(env: Env, payload: Hash<32>, sig: Signature, _contexts: Vec<Context>) -> Result<(), Error> {
        env.storage().instance().extend_ttl(BUMP, KEEP);
        if !keys(&env).contains(&sig.key) {
            return Err(Error::UnknownKey);
        }
        webauthn::verify(&env, &sig.key, &payload, &sig.proof)
    }
}
