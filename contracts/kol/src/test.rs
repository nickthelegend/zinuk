//! Kol tests.
//!
//! * `bsky-app-post.json` is REAL network data: the PLC audit log of
//!   @bsky.app from plc.directory and a getRecord CAR from its PDS. It has no
//!   claim text, so a correct verifier must pass every cryptographic check and
//!   stop at NoClaimText.
//! * `test-k256.json` / `test-p256.json` are small identities built to the
//!   same specs with fixed test keys (packages/sdk/scripts/make-atproto-test-repo.ts),
//!   whose post does name a Stellar address.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, String, Vec,
};
use std::string::String as S;

struct Fx {
    did: S,
    key: S,
    address: Option<S>,
    ops: std::vec::Vec<std::vec::Vec<u8>>,
    signers: std::vec::Vec<u32>,
    commit: std::vec::Vec<u8>,
    nodes: std::vec::Vec<std::vec::Vec<u8>>,
    record: std::vec::Vec<u8>,
    p256: std::vec::Vec<std::vec::Vec<u8>>,
}

fn unhex(s: &str) -> std::vec::Vec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn load(name: &str) -> Fx {
    let path = std::format!("{}/../../fixtures/atproto/{name}.json", env!("CARGO_MANIFEST_DIR"));
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let list = |k: &str| v[k].as_array().unwrap().iter().map(|x| unhex(x.as_str().unwrap())).collect::<std::vec::Vec<_>>();
    Fx {
        did: v["did"].as_str().unwrap().into(),
        key: v["key"].as_str().unwrap().into(),
        address: v["address"].as_str().map(|s| s.into()),
        ops: list("ops"),
        signers: v["opSigners"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as u32).collect(),
        commit: unhex(v["commit"].as_str().unwrap()),
        nodes: list("nodes"),
        record: unhex(v["record"].as_str().unwrap()),
        p256: list("p256Keys"),
    }
}

fn proof(env: &Env, f: &Fx) -> Proof {
    let mut ops = Vec::new(env);
    for o in &f.ops {
        ops.push_back(Bytes::from_slice(env, o));
    }
    let mut signers = Vec::new(env);
    for s in &f.signers {
        signers.push_back(*s);
    }
    let mut nodes = Vec::new(env);
    for n in &f.nodes {
        nodes.push_back(Bytes::from_slice(env, n));
    }
    let mut p256 = Vec::new(env);
    for k in &f.p256 {
        p256.push_back(BytesN::<65>::from_array(env, &k.clone().try_into().unwrap()));
    }
    Proof {
        key: String::from_str(env, &f.key),
        ops,
        op_signers: signers,
        commit: Bytes::from_slice(env, &f.commit),
        nodes,
        record: Bytes::from_slice(env, &f.record),
        p256_keys: p256,
    }
}

fn setup() -> (Env, KolClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let id = env.register(Kol, ());
    (env.clone(), KolClient::new(&env, &id))
}

fn s(env: &Env, x: &str) -> String {
    String::from_str(env, x)
}

#[test]
fn real_bluesky_proof_passes_every_check_and_fits_one_transaction() {
    let (env, kol) = setup();
    let f = load("bsky-app-post");
    let p = proof(&env, &f);
    env.cost_estimate().budget().reset_unlimited();
    let r = kol.try_verify(&s(&env, &f.did), &Address::generate(&env), &p);
    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
    let mem = env.cost_estimate().budget().memory_bytes_cost();
    std::println!("real @bsky.app proof: {} PLC ops, {} MST nodes -> {cpu} CPU instructions, {mem} bytes", f.ops.len(), f.nodes.len());
    // Every signature, hash link and Merkle step held; the post just doesn't name a Stellar address.
    assert_eq!(r, Err(Ok(Error::NoClaimText)));
    // Soroban testnet allows 400,000,000 instructions per transaction.
    assert!(cpu < 100_000_000, "cpu {cpu}");
}

#[test]
fn tampering_with_the_real_proof_is_caught() {
    let (env, kol) = setup();
    let f = load("bsky-app-post");
    let did = s(&env, &f.did);
    let who = Address::generate(&env);

    let mut p = proof(&env, &f);
    let mut rec = f.record.clone();
    rec[20] ^= 1;
    p.record = Bytes::from_slice(&env, &rec);
    assert_eq!(kol.try_verify(&did, &who, &p), Err(Ok(Error::BadRecord)));

    let mut p = proof(&env, &f);
    let mut c = f.commit.clone();
    let n = c.len();
    c[n - 60] ^= 1; // inside the signature bytes
    p.commit = Bytes::from_slice(&env, &c);
    assert!(kol.try_verify(&did, &who, &p).is_err());

    let mut p = proof(&env, &f);
    let mut node = f.nodes[2].clone();
    node[10] ^= 1;
    p.nodes.set(2, Bytes::from_slice(&env, &node));
    assert_eq!(kol.try_verify(&did, &who, &p), Err(Ok(Error::BadPath)));

    // Someone else's DID with this account's log.
    let p = proof(&env, &f);
    assert_eq!(kol.try_verify(&s(&env, "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa"), &who, &p), Err(Ok(Error::BadDid)));

    // A forged middle op (tampered PLC history) breaks its signature check.
    let mut p = proof(&env, &f);
    let mut op = f.ops[1].clone();
    let at = op.windows(4).position(|w| w == b"http").unwrap();
    op[at + 7] ^= 1;
    p.ops.set(1, Bytes::from_slice(&env, &op));
    assert!(kol.try_verify(&did, &who, &p).is_err());

    // Dropping the genesis op breaks the DID derivation.
    let mut p = proof(&env, &f);
    p.ops.remove(0);
    p.op_signers.remove(0);
    assert!(kol.try_verify(&did, &who, &p).is_err());

    // Asking for a record key that isn't the one proven.
    let mut p = proof(&env, &f);
    p.key = s(&env, "app.bsky.feed.post/3n4sllz2yc22f");
    assert!(kol.try_verify(&did, &who, &p).is_err());
}

fn usdc(env: &Env) -> (TokenClient<'static>, StellarAssetClient<'static>) {
    let sac = env.register_stellar_asset_contract_v2(Address::generate(env));
    (TokenClient::new(env, &sac.address()), StellarAssetClient::new(env, &sac.address()))
}

#[test]
fn k256_identity_binds_and_claims_tips() {
    let (env, kol) = setup();
    let f = load("test-k256");
    let did = s(&env, &f.did);
    let creator = Address::from_str(&env, f.address.as_ref().unwrap());
    let (tok, mint) = usdc(&env);
    let fan = Address::generate(&env);
    mint.mint(&fan, &50_000_000);
    // Tips wait for the author before they have ever heard of Juno.
    kol.tip(&fan, &did, &tok.address, &20_000_000, &s(&env, "at://x/app.bsky.feed.post/1"));
    kol.tip(&fan, &did, &tok.address, &5_000_000, &s(&env, ""));
    assert_eq!(kol.pending(&did).len(), 2);
    assert_eq!(kol.try_claim(&did), Err(Ok(Error::NotBound)));
    // The proof names `creator`; anyone may submit it.
    env.cost_estimate().budget().reset_unlimited();
    let b = kol.bind(&did, &creator, &proof(&env, &f));
    std::println!("bind (2 PLC ops, k256): {} CPU instructions", env.cost_estimate().budget().cpu_instruction_cost());
    assert_eq!(b.address, creator);
    assert_eq!(kol.bound_to(&did), Some(creator.clone()));
    assert_eq!(kol.claim(&did), 25_000_000);
    assert_eq!(tok.balance(&creator), 25_000_000);
    assert_eq!(kol.try_claim(&did), Err(Ok(Error::NoTip)));
    // Replaying the same proof can't move or refresh the binding.
    assert_eq!(kol.try_bind(&did, &creator, &proof(&env, &f)), Err(Ok(Error::StaleProof)));
}

#[test]
fn p256_identity_binds() {
    let (env, kol) = setup();
    let f = load("test-p256");
    let creator = Address::from_str(&env, f.address.as_ref().unwrap());
    let b = kol.bind(&s(&env, &f.did), &creator, &proof(&env, &f));
    assert_eq!(b.address, creator);
}

#[test]
fn proof_cannot_be_redirected_to_another_address() {
    let (env, kol) = setup();
    let f = load("test-k256");
    let thief = Address::generate(&env);
    assert_eq!(kol.try_bind(&s(&env, &f.did), &thief, &proof(&env, &f)), Err(Ok(Error::NoClaimText)));
}

#[test]
fn p256_proof_needs_the_matching_uncompressed_key() {
    let (env, kol) = setup();
    let f = load("test-p256");
    let mut p = proof(&env, &f);
    p.p256_keys = Vec::new(&env);
    let creator = Address::from_str(&env, f.address.as_ref().unwrap());
    assert_eq!(kol.try_bind(&s(&env, &f.did), &creator, &p), Err(Ok(Error::BadKey)));
}

#[test]
fn unclaimed_tips_refund_after_30_days() {
    let (env, kol) = setup();
    let (tok, mint) = usdc(&env);
    let fan = Address::generate(&env);
    mint.mint(&fan, &10_000_000);
    let did = s(&env, "did:plc:jjkkvu4wgg46m3cmmndu2zs5");
    let id = kol.tip(&fan, &did, &tok.address, &10_000_000, &s(&env, ""));
    assert_eq!(kol.try_refund(&id), Err(Ok(Error::TooEarly)));
    env.ledger().set_timestamp(1_800_000_000 + REFUND_AFTER_SECS);
    assert_eq!(kol.refund(&id), 10_000_000);
    assert_eq!(tok.balance(&fan), 10_000_000);
    assert_eq!(kol.try_refund(&id), Err(Ok(Error::NotPending)));
    assert_eq!(kol.try_tip(&fan, &s(&env, "did:web:x.com"), &tok.address, &1, &s(&env, "")), Err(Ok(Error::BadDid)));
    assert_eq!(kol.try_tip(&fan, &did, &tok.address, &0, &s(&env, "")), Err(Ok(Error::BadAmount)));
}
