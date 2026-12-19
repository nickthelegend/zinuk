//! Factory tests deploy the REAL coin wasm: the committed build in
//! contracts/wasm/out (written by scripts/build-contracts.sh), whose sha256 is
//! the coin wasm hash deployed on testnet (deployments/testnet.json).
extern crate std;

use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger}, token::StellarAssetClient, Address, BytesN, Env, String};

mod coin {
    soroban_sdk::contractimport!(file = "../wasm/out/juno_coin.wasm");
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
