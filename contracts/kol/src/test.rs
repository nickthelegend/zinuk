//! Kol tests.
//!
//! * `bsky-app-post.json` is REAL network data: the PLC audit log of
//!   @bsky.app from plc.directory and a getRecord CAR from its PDS. It has no
//!   claim text, so a correct verifier must pass every cryptographic check and
//!   stop at NoClaimText.
//! * `test-k256.json` / `test-p256.json` are small identities built to the
//!   same specs with fixed test keys (packages/sdk/scripts/make-atproto-test-repo.ts),
//!   whose post does name a Stellar address.
//! * `made` builds more such identities here, for the histories an attacker
//!   would pick: a replaced key, an old post, a link card.
extern crate std;

mod made;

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

struct T {
    env: Env,
    kol: KolClient<'static>,
    tok: TokenClient<'static>,
    mint: StellarAssetClient<'static>,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let id = env.register(Kol, (sac.address(),));
    T { kol: KolClient::new(&env, &id), tok: TokenClient::new(&env, &sac.address()), mint: StellarAssetClient::new(&env, &sac.address()), env }
}

const NOW: u64 = 1_800_000_000;

impl T {
    fn fan(&self, amount: i128) -> Address {
        let a = Address::generate(&self.env);
        self.mint.mint(&a, &amount);
        a
    }
    fn ids(&self, x: &[u64]) -> Vec<u64> {
        Vec::from_slice(&self.env, x)
    }
}

fn s(env: &Env, x: &str) -> String {
    String::from_str(env, x)
}

#[test]
fn real_bluesky_proof_passes_every_check_and_fits_one_transaction() {
    let T { env, kol, .. } = setup();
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
    let T { env, kol, .. } = setup();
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

#[test]
fn k256_identity_binds_and_claims_tips() {
    let t = setup();
    let T { env, kol, tok, .. } = &t;
    let f = load("test-k256");
    let did = s(env, &f.did);
    let creator = Address::from_str(env, f.address.as_ref().unwrap());
    let fan = t.fan(50_000_000);
    // Tips wait for the author before they have ever heard of Zinuk.
    let a = kol.tip(&fan, &did, &20_000_000, &s(env, "at://x/app.bsky.feed.post/1"));
    let b = kol.tip(&fan, &did, &5_000_000, &s(env, ""));
    assert_eq!(kol.pending(&did, &0, &10).len(), 2);
    assert_eq!(kol.waiting(&did), Waiting { count: 2, amount: 25_000_000, next: 2 });
    assert_eq!(kol.try_claim(&did, &t.ids(&[a, b])), Err(Ok(Error::NotBound)));
    // The proof names `creator`; anyone may submit it.
    env.cost_estimate().budget().reset_unlimited();
    let bound = kol.bind(&did, &creator, &proof(env, &f));
    std::println!("bind (2 PLC ops, k256): {} CPU instructions", env.cost_estimate().budget().cpu_instruction_cost());
    assert_eq!(bound.address, creator);
    assert_eq!(kol.bound_to(&did), Some(creator.clone()));
    // An id named twice, an id nobody has: each tip is paid once.
    assert_eq!(kol.claim(&did, &t.ids(&[a, a, 99, b])), 25_000_000);
    assert_eq!(tok.balance(&creator), 25_000_000);
    assert_eq!(kol.waiting(&did), Waiting { count: 0, amount: 0, next: 2 });
    assert_eq!(kol.try_claim(&did, &t.ids(&[a, b])), Err(Ok(Error::NoTip)));
    // Replaying the same proof can't move or refresh the binding.
    assert_eq!(kol.try_bind(&did, &creator, &proof(env, &f)), Err(Ok(Error::StaleProof)));
}

#[test]
fn p256_identity_binds() {
    let T { env, kol, .. } = setup();
    let f = load("test-p256");
    let creator = Address::from_str(&env, f.address.as_ref().unwrap());
    let b = kol.bind(&s(&env, &f.did), &creator, &proof(&env, &f));
    assert_eq!(b.address, creator);
}

#[test]
fn proof_cannot_be_redirected_to_another_address() {
    let T { env, kol, .. } = setup();
    let f = load("test-k256");
    let thief = Address::generate(&env);
    assert_eq!(kol.try_bind(&s(&env, &f.did), &thief, &proof(&env, &f)), Err(Ok(Error::NoClaimText)));
}

#[test]
fn p256_proof_needs_the_matching_uncompressed_key() {
    let T { env, kol, .. } = setup();
    let f = load("test-p256");
    let mut p = proof(&env, &f);
    p.p256_keys = Vec::new(&env);
    let creator = Address::from_str(&env, f.address.as_ref().unwrap());
    assert_eq!(kol.try_bind(&s(&env, &f.did), &creator, &p), Err(Ok(Error::BadKey)));
}

#[test]
fn unclaimed_tips_refund_after_30_days() {
    let t = setup();
    let T { env, kol, tok, .. } = &t;
    let fan = t.fan(10_000_000);
    let did = s(env, "did:plc:jjkkvu4wgg46m3cmmndu2zs5");
    let id = kol.tip(&fan, &did, &10_000_000, &s(env, ""));
    assert_eq!(kol.try_refund(&id), Err(Ok(Error::TooEarly)));
    env.ledger().set_timestamp(NOW + REFUND_AFTER_SECS);
    assert_eq!(kol.refund(&id), 10_000_000);
    assert_eq!(tok.balance(&fan), 10_000_000);
    assert_eq!(kol.waiting(&did), Waiting { count: 0, amount: 0, next: 1 });
    assert_eq!(kol.try_refund(&id), Err(Ok(Error::NotPending)));
}

#[test]
fn tips_only_go_where_somebody_can_claim_them() {
    let t = setup();
    let T { env, kol, .. } = &t;
    let fan = t.fan(10_000_000);
    let good = "did:plc:jjkkvu4wgg46m3cmmndu2zs5";
    for did in ["did:web:x.com", "did:plc:", "did:plc:jjkkvu4wgg46m3cmmndu2zs", "did:plc:jjkkvu4wgg46m3cmmndu2zs55", "did:plc:JJKKVU4WGG46M3CMMNDU2ZS5", "did:plc:jjkkvu4wgg46m3cmmndu2z01"] {
        assert_eq!(kol.try_tip(&fan, &s(env, did), &MIN_TIP, &s(env, "")), Err(Ok(Error::BadDid)), "{did}");
    }
    for amount in [-1, 0, 1, MIN_TIP - 1] {
        assert_eq!(kol.try_tip(&fan, &s(env, good), &amount, &s(env, "")), Err(Ok(Error::BadAmount)));
    }
    assert_eq!(kol.try_tip(&fan, &s(env, good), &MIN_TIP, &s(env, &"u".repeat(301))), Err(Ok(Error::BadUri)));
    kol.tip(&fan, &s(env, good), &MIN_TIP, &s(env, &"u".repeat(300)));
}

// ----------------------------------------------------------------- the list

#[test]
fn nobody_can_fill_an_account_or_keep_its_tips_from_being_paid() {
    let t = setup();
    let T { env, kol, tok, .. } = &t;
    let (did, author) = made::bound(&t);
    let troll = t.fan(300 * MIN_TIP);
    let small: std::vec::Vec<u64> = (0..300).map(|_| kol.tip(&troll, &did, &MIN_TIP, &s(env, ""))).collect();
    let fan = t.fan(20_000_000);
    let real = kol.tip(&fan, &did, &20_000_000, &s(env, ""));
    // 300 of the smallest tips lie in front of the real one. It is claimed in
    // one call all the same, by its own id.
    assert_eq!(kol.get_tip(&real).unwrap().slot, 300);
    assert_eq!(kol.claim(&did, &t.ids(&[real])), 20_000_000);
    assert_eq!(tok.balance(&author), 20_000_000);
    // After every small tip went back, the account still takes tips.
    env.ledger().set_timestamp(NOW + REFUND_AFTER_SECS);
    for id in small {
        kol.refund(&id);
    }
    assert_eq!(tok.balance(&troll), 300 * MIN_TIP);
    let again = kol.tip(&t.fan(MIN_TIP), &did, &MIN_TIP, &s(env, ""));
    assert_eq!(kol.claim(&did, &t.ids(&[again])), MIN_TIP);
}

#[test]
fn a_claim_pays_only_the_named_tips_of_its_own_account() {
    let t = setup();
    let T { env, kol, tok, .. } = &t;
    let (did, author) = made::bound(&t);
    let other = s(env, "did:plc:jjkkvu4wgg46m3cmmndu2zs5");
    let fan = t.fan(20_000_000);
    let theirs = kol.tip(&fan, &other, &5_000_000, &s(env, ""));
    let mine = kol.tip(&fan, &did, &3_000_000, &s(env, ""));
    assert_eq!(kol.try_claim(&did, &t.ids(&[theirs])), Err(Ok(Error::NoTip)));
    assert_eq!(kol.claim(&did, &t.ids(&[theirs, mine])), 3_000_000);
    assert_eq!((tok.balance(&author), tok.balance(&kol.address)), (3_000_000, 5_000_000));
    assert_eq!(kol.get_tip(&theirs).unwrap().status, 0);
    assert_eq!(kol.try_claim(&did, &t.ids(&[0; 31])), Err(Ok(Error::TooManyIds)));
}

#[test]
fn a_tip_between_listing_and_claiming_changes_nothing() {
    let t = setup();
    let T { env, kol, tok, .. } = &t;
    let (did, author) = made::bound(&t);
    let fan = t.fan(1_000_000_000);
    for _ in 0..4 {
        kol.tip(&fan, &did, &MIN_TIP, &s(env, ""));
    }
    let listed = Vec::from_iter(env, kol.pending(&did, &0, &30).iter().map(|x| x.id));
    let late = kol.tip(&fan, &did, &20_000_000, &s(env, ""));
    assert_eq!(kol.claim(&did, &listed), 4 * MIN_TIP);
    assert_eq!(tok.balance(&author), 4 * MIN_TIP);
    // The late one waits for the next claim, behind four empty places.
    assert_eq!(kol.waiting(&did), Waiting { count: 1, amount: 20_000_000, next: 5 });
    let page = kol.pending(&did, &0, &30);
    assert_eq!((page.len(), page.get(0).unwrap().id), (1, late));
    assert_eq!(kol.claim(&did, &t.ids(&[late])), 20_000_000);
}

#[test]
fn a_tip_that_lands_first_does_not_undo_a_claim() {
    // A transaction may only touch the entries its simulation touched. So a
    // claim must need the same ones whether or not another tip came in between.
    let t = setup();
    let T { env, kol, .. } = &t;
    let (did, _) = made::bound(&t);
    let fan = t.fan(1_000_000_000);
    let tip = || kol.tip(&fan, &did, &MIN_TIP, &s(env, ""));
    let (a, b) = (tip(), tip());
    let touched = |claim: u64| {
        kol.claim(&did, &t.ids(&[claim]));
        env.cost_estimate().resources().write_entries
    };
    let first = touched(a);
    for _ in 0..5 {
        tip();
    }
    assert_eq!(touched(b), first);
    for id in [a, b] {
        let x = kol.get_tip(&id).unwrap();
        assert_eq!((x.status, x.slot as u64), (1, id - 1), "a paid tip keeps its place");
    }
    let places: std::vec::Vec<u32> = kol.pending(&did, &0, &30).iter().map(|x| x.slot).collect();
    assert_eq!(places, [2, 3, 4, 5, 6], "the others never moved");
}

#[test]
fn the_waiting_list_stays_right_in_any_order() {
    let t = setup();
    let T { env, kol, tok, .. } = &t;
    env.cost_estimate().budget().reset_unlimited();
    let (did, author) = made::bound(&t);
    let fan = t.fan(1_000_000_000);
    let mut open: std::vec::Vec<(u64, i128)> = std::vec::Vec::new();
    let (mut paid, mut back, mut made, mut dice) = (0i128, 0i128, 0u32, 7u64);
    let mut roll = |n: usize| {
        dice = dice.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (dice >> 33) as usize % n
    };
    for round in 0..120u64 {
        env.ledger().set_timestamp(NOW + round * 86_400);
        if open.len() < 3 || roll(3) > 0 {
            let amount = MIN_TIP + roll(1_000) as i128;
            open.push((kol.tip(&fan, &did, &amount, &s(env, "")), amount));
            made += 1;
        } else if roll(2) == 0 {
            let (a, b) = (open.swap_remove(roll(open.len())), open.swap_remove(roll(open.len())));
            assert_eq!(kol.claim(&did, &t.ids(&[a.0, b.0])), a.1 + b.1);
            paid += a.1 + b.1;
        } else {
            let at = roll(open.len());
            if kol.try_refund(&open[at].0).is_ok() {
                back += open.swap_remove(at).1;
            }
        }
        let sum: i128 = open.iter().map(|x| x.1).sum();
        assert_eq!(kol.waiting(&did), Waiting { count: open.len() as u32, amount: sum, next: made });
        assert_eq!(tok.balance(&kol.address), sum);
        let mut listed: std::vec::Vec<u64> = std::vec::Vec::new();
        for start in (0..made).step_by(30) {
            listed.extend(kol.pending(&did, &start, &30).iter().map(|x| x.id));
        }
        let mut want: std::vec::Vec<u64> = open.iter().map(|x| x.0).collect();
        listed.sort();
        want.sort();
        assert_eq!(listed, want);
    }
    assert!(paid > 0 && back > 0 && tok.balance(&author) == paid);
}

// ------------------------------------------------------- whose post, and when

#[test]
fn a_link_card_does_not_name_an_address() {
    let t = setup();
    let T { env, kol, .. } = &t;
    let id = made::Identity::new();
    let thief = Address::generate(env);
    // Bluesky copies a shared page's description into the post. The page's
    // owner put the line there; the author never wrote it.
    let post = made::post("Lovely read about ponds", Some(&made::line("juno", &thief)));
    let key = "app.bsky.feed.post/3mzjunoclaim2";
    let p = id.proof(&t, key, "3mzjunoclaim2", &[(key, &post)]);
    assert_eq!(kol.try_bind(&s(env, &id.did), &thief, &p), Err(Ok(Error::NoClaimText)));
}

#[test]
fn both_the_new_and_the_old_word_bind() {
    for word in ["zinuk", "juno"] {
        let t = setup();
        let id = made::Identity::new();
        let me = Address::generate(&t.env);
        let post = made::post(&std::format!("Claiming my tips: {} :)", made::line(word, &me)), None);
        let key = "app.bsky.feed.post/3mzjunoclaim2";
        let p = id.proof(&t, key, "3mzjunoclaim2", &[(key, &post)]);
        assert_eq!(t.kol.bind(&s(&t.env, &id.did), &me, &p).address, me);
        // The same words, one letter short.
        let other = Address::generate(&t.env);
        assert_eq!(t.kol.try_verify(&s(&t.env, &id.did), &other, &p), Err(Ok(Error::NoClaimText)));
    }
}

#[test]
fn an_account_from_the_first_months_gets_a_reason() {
    let t = setup();
    let id = made::Identity::early();
    let me = Address::generate(&t.env);
    let post = made::post(&made::line("zinuk", &me), None);
    let key = "app.bsky.feed.post/3mzjunoclaim2";
    let mut p = id.proof(&t, key, "3mzjunoclaim2", &[(key, &post)]);
    p.op_signers = Vec::from_array(&t.env, [1]); // the signing key signed its own entry
    assert_eq!(t.kol.try_bind(&s(&t.env, &id.did), &me, &p), Err(Ok(Error::EarlyAccount)));
}

#[test]
fn only_a_post_counts() {
    let t = setup();
    let id = made::Identity::new();
    let me = Address::generate(&t.env);
    let post = made::post(&made::line("zinuk", &me), None);
    let did = s(&t.env, &id.did);
    for key in ["app.bsky.feed.generator/3mzjunoclaim2", "app.bsky.feed.postgate/3mzjunoclaim2", "3mzjunoclaim2"] {
        let p = id.proof(&t, key, "3mzjunoclaim2", &[(key, &post)]);
        assert_eq!(t.kol.try_bind(&did, &me, &p), Err(Ok(Error::NotAPost)));
    }
}

#[test]
fn an_older_post_cannot_take_the_account_back() {
    let t = setup();
    let T { env, kol, .. } = &t;
    let id = made::Identity::new();
    let did = s(env, &id.did);
    let (old, new) = (Address::generate(env), Address::generate(env));
    let (a, b) = (made::post(&made::line("zinuk", &old), None), made::post(&made::line("zinuk", &new), None));
    let (ka, kb) = ("app.bsky.feed.post/3maaaaaaaaaaa", "app.bsky.feed.post/3mbbbbbbbbbbb");
    kol.bind(&did, &old, &id.proof(&t, ka, "3maaaaaaaaaaa", &[(ka, &a)]));
    // The author changes wallets. The old post is still up.
    kol.bind(&did, &new, &id.proof(&t, kb, "3mbbbbbbbbbbb", &[(ka, &a), (kb, &b)]));
    // Whoever has the old wallet proves the old post against a later commit.
    let p = id.proof(&t, ka, "3mccccccccccc", &[(ka, &a), (kb, &b)]);
    assert_eq!(kol.try_bind(&did, &old, &p), Err(Ok(Error::StaleProof)));
    assert_eq!(kol.bound_to(&did), Some(new));
}

#[test]
fn a_time_ahead_of_now_cannot_lock_the_author_out() {
    let t = setup();
    let T { env, kol, .. } = &t;
    let id = made::Identity::new();
    let did = s(env, &id.did);
    let me = Address::generate(env);
    let post = made::post(&made::line("zinuk", &me), None);
    let good = "3mzjunoclaim2";
    for (rkey, rev) in [("jzzzzzzzzzzzz", good), (good, "jzzzzzzzzzzzz"), ("zzzzzzzzzzzzz", good), (good, "zzzzzzzzzzzzz"), ("claim", good), (good, "1")] {
        let key = std::format!("app.bsky.feed.post/{rkey}");
        let p = id.proof(&t, &key, rev, &[(&key, &post)]);
        assert_eq!(kol.try_bind(&did, &me, &p), Err(Ok(Error::BadTime)), "{rkey} {rev}");
    }
    assert_eq!(proof::tid_secs(b"3n4sllz2yc22e"), Some(1_797_445_490)); // Dec 16 2026, 18:24:50 UTC
}

/// Not a defence, a limit: the contract can't know that a log goes on. Whoever
/// holds a signing key the account has replaced can still make a proof with the
/// log cut off before the change. SECURITY.md says so.
#[test]
fn a_replaced_signing_key_still_counts_when_the_log_is_cut_short() {
    let t = setup();
    let id = made::Identity::new();
    let did = s(&t.env, &id.did);
    let me = Address::generate(&t.env);
    let post = made::post(&made::line("zinuk", &me), None);
    let key = "app.bsky.feed.post/3mzjunoclaim2";
    let mut p = id.proof(&t, key, "3mzjunoclaim2", &[(key, &post)]);
    let next = id.replace_key(0x33);
    p.ops.push_back(Bytes::from_slice(&t.env, &next));
    p.op_signers.push_back(0);
    assert!(t.kol.try_verify(&did, &me, &p).is_err());
    p.ops.pop_back();
    p.op_signers.pop_back();
    assert!(t.kol.try_verify(&did, &me, &p).is_ok());
}
