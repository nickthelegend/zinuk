//! Factory tests deploy the REAL coin and Kol wasm: the committed builds in
//! contracts/wasm/out (written by scripts/build-contracts.sh). They also hold
//! every call with a growing list against testnet's limits per transaction.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{cost_estimate::InvocationResources, Address as _, Ledger},
    token::StellarAssetClient,
    Address, Bytes, BytesN, Env, String, Vec,
};

mod coin {
    soroban_sdk::contractimport!(file = "../wasm/out/juno_coin.wasm");
}
mod kol {
    soroban_sdk::contractimport!(file = "../wasm/out/juno_kol.wasm");
}

fn setup() -> (Env, FactoryClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(5_000);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let wasm = env.deployer().upload_contract_wasm(coin::WASM);
    let s = Settings {
        admin: Address::generate(&env),
        coin_wasm: wasm,
        quote: sac.address(),
        auction_units: 200,
        curve_units: 800,
        base_price: 10_000,
        escrow_lot: 10_000_000,
        max_bids: 64,
        min_window: 60,
        max_window: 7 * 86_400,
        kol: env.register(kol::WASM, (sac.address(),)),
    };
    let id = env.register(Factory, (s,));
    (env.clone(), FactoryClient::new(&env, &id), sac.address())
}

fn meta(env: &Env, slug: &str) -> Meta {
    Meta {
        slug: String::from_str(env, slug),
        title: String::from_str(env, "First light"),
        media: String::from_str(env, "/media/x.webm"),
        media_hash: BytesN::from_array(env, &[1u8; 32]),
        kind: 0,
    }
}

#[test]
fn launch_deploys_a_working_coin() {
    let (env, f, usdc) = setup();
    let creator = Address::generate(&env);
    let addr = f.launch(&creator, &meta(&env, "LIGHT"), &120, &120);
    let c = coin::Client::new(&env, &addr);
    assert_eq!(c.symbol(), String::from_str(&env, "LIGHT"));
    assert_eq!(c.config().quote, usdc);
    assert_eq!(c.config().kol, f.settings().kol);
    assert_eq!(c.state().creator, creator);
    assert_eq!(c.phase(), 0);
    // The deployed coin takes a real sealed bid.
    let bidder = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&bidder, &100_000_000);
    let salt = BytesN::from_array(&env, &[3u8; 32]);
    let h = c.commitment_for(&bidder, &10, &20_000, &salt);
    c.commit(&bidder, &h, &10_000_000);
    assert_eq!(f.count(), 1);
    assert_eq!(f.by_slug(&String::from_str(&env, "LIGHT")), Some(addr.clone()));
    assert_eq!(f.recent(&10).get(0).unwrap().coin, addr);
}

#[test]
fn slugs_are_unique_and_windows_bounded() {
    let (env, f, _) = setup();
    let creator = Address::generate(&env);
    f.launch(&creator, &meta(&env, "ONE"), &120, &120);
    assert_eq!(f.try_launch(&creator, &meta(&env, "ONE"), &120, &120), Err(Ok(err(Error::SlugTaken))));
    assert_eq!(f.try_launch(&creator, &meta(&env, "TWO"), &10, &120), Err(Ok(err(Error::BadWindow))));
    assert_eq!(f.try_launch(&creator, &meta(&env, "THIRTEENCHARS"), &120, &120), Err(Ok(err(Error::BadSlug))));
    let two = f.launch(&creator, &meta(&env, "TWO"), &120, &120);
    assert_ne!(two, f.by_slug(&String::from_str(&env, "ONE")).unwrap());
    assert_eq!(f.recent(&1).len(), 1);
}

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

#[test]
fn names_that_look_alike_are_refused() {
    let (env, f, _) = setup();
    let creator = Address::generate(&env);
    f.launch(&creator, &meta(&env, "SUNSET-2"), &120, &120);
    for s in ["sunset", "SUNSET ", "SUNS\u{0415}T", "\u{200b}SUNSET", " ", "\n", "$SUNSET"] {
        assert_eq!(f.try_launch(&creator, &meta(&env, s), &120, &120), Err(Ok(err(Error::BadSlug))), "{s:?}");
    }
}

// ------------------------------------------------------------ the Bluesky mark

/// The test identity of fixtures/atproto/test-k256.json: (did, address in its post, proof).
fn identity(env: &Env) -> (String, Address, kol::Proof) {
    let path = std::format!("{}/../../fixtures/atproto/test-k256.json", env!("CARGO_MANIFEST_DIR"));
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let hex = |x: &serde_json::Value| {
        let s = x.as_str().unwrap();
        let b: std::vec::Vec<u8> = (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect();
        Bytes::from_slice(env, &b)
    };
    let list = |k: &str| Vec::from_iter(env, v[k].as_array().unwrap().iter().map(hex));
    let text = |k: &str| String::from_str(env, v[k].as_str().unwrap());
    let proof = kol::Proof {
        key: text("key"),
        ops: list("ops"),
        op_signers: Vec::from_iter(env, v["opSigners"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as u32)),
        commit: hex(&v["commit"]),
        nodes: list("nodes"),
        record: hex(&v["record"]),
        p256_keys: Vec::new(env),
    };
    (text("did"), Address::from_str(env, v["address"].as_str().unwrap()), proof)
}

#[test]
fn only_the_factorys_kol_and_the_creator_can_set_the_bluesky_mark() {
    let (env, f, _) = setup();
    env.ledger().set_timestamp(1_800_000_000);
    let (did, author, proof) = identity(&env);
    let k = kol::Client::new(&env, &f.settings().kol);
    let own = coin::Client::new(&env, &f.launch(&author, &meta(&env, "OWN"), &120, &120));
    let other = coin::Client::new(&env, &f.launch(&Address::generate(&env), &meta(&env, "OTHER"), &120, &120));
    // Not proven yet.
    assert!(own.try_verify_creator(&did).is_err());
    k.bind(&did, &author, &proof);
    // Proven for the author, so not for somebody else's coin.
    assert!(other.try_verify_creator(&did).is_err());
    // Nobody marks a coin without its creator, and no text longer than a DID is stored.
    env.set_auths(&[]);
    assert!(own.try_verify_creator(&did).is_err());
    env.mock_all_auths();
    assert!(own.try_verify_creator(&String::from_str(&env, &"d".repeat(60_000))).is_err());
    assert_eq!(own.state().verified_did, None);
    own.verify_creator(&did);
    assert_eq!(own.state().verified_did, Some(did));
}

// ------------------------------------------- does it fit into one transaction?

/// Testnet's limits per transaction, read from its settings on Dec 23 2026
/// (`stellar network settings --network testnet`). Every call here must stay
/// under three quarters of each.
fn fits(env: &Env, what: &str) {
    let r: InvocationResources = env.cost_estimate().resources();
    let rows = [
        ("instructions", r.instructions as u64, 400_000_000),
        ("memory bytes", r.mem_bytes as u64, 41_943_040),
        ("entries read from disk", r.disk_read_entries as u64, 200),
        ("entries touched", (r.disk_read_entries + r.memory_read_entries + r.write_entries) as u64, 400),
        ("entries written", r.write_entries as u64, 200),
        ("bytes read from disk", r.disk_read_bytes as u64, 200_000),
        ("bytes written", r.write_bytes as u64, 132_096),
        ("bytes of events", r.contract_events_size_bytes as u64, 16_384),
    ];
    std::println!("{what}: {}", rows.map(|(n, v, max)| std::format!("{n} {v} ({}%)", v * 100 / max)).join(", "));
    for (n, v, max) in rows {
        assert!(v * 4 <= max * 3, "{what}: {n} {v} of {max}");
    }
}

#[test]
fn a_full_book_fits_into_testnets_transactions() {
    let (env, f, usdc) = setup();
    let mint = StellarAssetClient::new(&env, &usdc);
    // The longest texts a launch may carry.
    let mut m = meta(&env, "TWELVECHARS1");
    m.title = String::from_str(&env, &"t".repeat(200));
    m.media = String::from_str(&env, &"m".repeat(300));
    let c = coin::Client::new(&env, &f.launch(&Address::generate(&env), &m, &120, &120));
    fits(&env, "launch");
    let salt = BytesN::from_array(&env, &[3u8; 32]);
    let who: std::vec::Vec<Address> = (0..64).map(|_| Address::generate(&env)).collect();
    for a in &who {
        mint.mint(a, &10_000_000);
        let h = c.commitment_for(a, &3, &10_000, &salt);
        c.commit(a, &h, &10_000_000);
    }
    fits(&env, "commit, the 64th");
    let late = Address::generate(&env);
    mint.mint(&late, &10_000_000);
    assert!(c.try_commit(&late, &salt, &10_000_000).is_err());
    env.ledger().set_timestamp(5_120);
    for a in &who {
        c.reveal(a, &3, &10_000, &salt);
    }
    fits(&env, "reveal, the 64th");
    c.settle();
    fits(&env, "settle, 64 winners");
    c.book();
    fits(&env, "book, 64 bids");
    c.claim(&who[63]);
    fits(&env, "claim of a refund");
    mint.mint(&late, &1_000_000_000_000);
    c.buy(&late, &800, &1_000_000_000_000);
    fits(&env, "buy, the whole curve");
    c.sell(&late, &400, &0);
    fits(&env, "sell");
    c.redeem(&late, &400);
    fits(&env, "redeem");
}

#[test]
fn a_claim_of_many_tips_fits_into_testnets_transactions() {
    let (env, f, usdc) = setup();
    env.ledger().set_timestamp(1_800_000_000);
    let (did, author, proof) = identity(&env);
    let k = kol::Client::new(&env, &f.settings().kol);
    k.bind(&did, &author, &proof);
    fits(&env, "bind");
    let fan = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&fan, &1_000_000_000);
    let uri = String::from_str(&env, &"u".repeat(300));
    let ids: std::vec::Vec<u64> = (0..90).map(|_| k.tip(&fan, &did, &1_000_000, &uri)).collect();
    fits(&env, "tip, the 90th");
    assert_eq!(k.pending(&did, &30, &100).len(), 30);
    fits(&env, "pending, 30 tips");
    // The worst case: every paid tip has another one moved into its place.
    let first = Vec::from_iter(&env, ids[..30].iter().copied());
    assert_eq!(k.claim(&did, &first), 30_000_000);
    fits(&env, "claim, 30 tips");
    env.ledger().set_timestamp(1_800_000_000 + 30 * 86_400);
    k.refund(&ids[45]);
    fits(&env, "refund of a tip");
    let w = k.waiting(&did);
    assert_eq!((w.count, w.amount), (59, 59_000_000));
}
