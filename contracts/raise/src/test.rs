//! Launchpad tests. The lottery reads a REAL drand quicknet round through the
//! REAL Lathra beacon wasm (fetched from testnet: hash 33dabd73…), and the
//! SAFT and USDC are the host's real Stellar Asset Contracts.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger, StellarAssetContract, StellarAssetIssuer},
    token::{StellarAssetClient, TokenClient},
    xdr, Address, BytesN, Env, String, TryIntoVal, Vec,
};

mod attacks;

mod beacon {
    soroban_sdk::contractimport!(file = "../wasm/lathra_beacon.wasm");
}

const T0: u64 = 1_797_500_000;
const ROUND: u64 = 34_901_231; // published at 1_797_507_057
const USDC: i128 = 10_000_000;

fn unhex(s: &str) -> std::vec::Vec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn round_sig(env: &Env) -> BytesN<96> {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/drand/quicknet.json")).unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let r = v["rounds"].as_array().unwrap().iter().find(|r| r["round"].as_u64() == Some(ROUND)).unwrap();
    BytesN::from_array(env, &unhex(r["signature_uncompressed"].as_str().unwrap()).try_into().unwrap())
}

struct T {
    env: Env,
    lp: LaunchpadClient<'static>,
    beacon: beacon::Client<'static>,
    usdc: TokenClient<'static>,
    usdc_mint: StellarAssetClient<'static>,
    saft: TokenClient<'static>,
    saft_mint: StellarAssetClient<'static>,
    usdc_sac: StellarAssetContract,
    saft_issuer: StellarAssetIssuer,
    /// USDC and the SAFT, as the ledger names them.
    assets: [xdr::Asset; 2],
    founder: Address,
}

fn setup() -> T {
    setup_with(None)
}
/// With the contract's own code, or with a built wasm: only that one meters what the network would.
fn setup_with(wasm: Option<&[u8]>) -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(T0);
    let beacon_id = env.register(beacon::WASM, ());
    let lp_id = match wasm {
        Some(w) => env.register(w, (beacon_id.clone(),)),
        None => env.register(Launchpad, (beacon_id.clone(),)),
    };
    let usdc = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let saft = env.register_stellar_asset_contract_v2(Address::generate(&env));
    saft.issuer().set_flag(IssuerFlags::RevocableFlag);
    let saft_issuer = saft.issuer();
    // The network's limits are checked with the longest code a token can have, because the code is in every event.
    let (saft_asset, saft) = if wasm.is_some() { twelve_letters(&env, &saft) } else { (saft.asset(), saft.address()) };
    let founder = Address::generate(&env);
    hand_over(&LaunchpadClient::new(&env, &lp_id), &saft, &founder);
    StellarAssetClient::new(&env, &usdc.address()).mint(&founder, &(100 * USDC));
    T {
        lp: LaunchpadClient::new(&env, &lp_id),
        beacon: beacon::Client::new(&env, &beacon_id),
        usdc: TokenClient::new(&env, &usdc.address()),
        usdc_mint: StellarAssetClient::new(&env, &usdc.address()),
        saft: TokenClient::new(&env, &saft),
        saft_mint: StellarAssetClient::new(&env, &saft),
        assets: [usdc.asset(), saft_asset],
        usdc_sac: usdc,
        saft_issuer,
        founder,
        env,
    }
}

/// The step in which a startup gives its token to the launchpad.
fn hand_over(lp: &LaunchpadClient, saft: &Address, founder: &Address) {
    lp.take_token(saft, founder);
}

/// A second token of the same issuer, with a twelve-letter code. The test kit only makes "aaa".
fn twelve_letters(env: &Env, like: &StellarAssetContract) -> (xdr::Asset, Address) {
    let xdr::Asset::CreditAlphanum4(a) = like.asset() else { panic!("a four-letter code") };
    let asset = xdr::Asset::CreditAlphanum12(xdr::AlphaNum12 { asset_code: xdr::AssetCode12(*b"TWELVELETTER"), issuer: a.issuer });
    let create = xdr::HostFunction::CreateContract(xdr::CreateContractArgs {
        contract_id_preimage: xdr::ContractIdPreimage::Asset(asset.clone()),
        executable: xdr::ContractExecutable::StellarAsset,
    });
    (asset, env.host().invoke_function(create).unwrap().try_into_val(env).unwrap())
}

impl T {
    fn params(&self, soft: i128, hard: i128) -> Params {
        let e = &self.env;
        let mut ms = Vec::new(e);
        ms.push_back(MilestoneSpec { bps: 5_000, title: String::from_str(e, "Testnet beta") });
        ms.push_back(MilestoneSpec { bps: 5_000, title: String::from_str(e, "Mainnet launch") });
        Params {
            name: String::from_str(e, "Orbit Labs"),
            saft: self.saft.address.clone(),
            quote: self.usdc.address.clone(),
            price: USDC / 10, // 0.1 USDC per SAFT
            soft_cap: soft,
            hard_cap: hard,
            private_cap: 400 * USDC,
            private_lot: 50 * USDC,
            private_end: T0 + 1_000,
            public_start: T0 + 2_000,
            public_end: T0 + 3_000,
            ticket_size: 100 * USDC,
            max_tickets: 3,
            lottery_round: ROUND,
            milestones: ms,
            veto_secs: 120,
            veto_bps: 3_000,
            refund_bonus: 50 * USDC,
            demo: true,
        }
    }
    fn investor(&self, usdc: i128) -> Address {
        let a = Address::generate(&self.env);
        self.usdc_mint.mint(&a, &usdc);
        a
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    fn publish_round(&self) {
        self.at(1_797_507_060);
        self.beacon.submit(&ROUND, &round_sig(&self.env));
    }
}

fn salt(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[5u8; 32])
}

/// Private 250 + 4 public investors x 3 tickets (1,200 demand) into a 1,000 cap.
fn oversubscribed(t: &T) -> (u32, Address, std::vec::Vec<Address>) {
    let vip = t.investor(1_000 * USDC);
    let mut allow = Vec::new(&t.env);
    allow.push_back(vip.clone());
    let id = t.lp.create(&t.founder, &t.params(500 * USDC, 1_000 * USDC), &allow);
    let h = t.lp.ticket_commitment(&vip, &(250 * USDC), &salt(&t.env));
    t.lp.commit_private(&id, &vip, &h, &(300 * USDC));
    t.at(T0 + 1_500);
    t.lp.reveal_private(&id, &vip, &(250 * USDC), &salt(&t.env));
    t.at(T0 + 2_500);
    let mut pubs = std::vec::Vec::new();
    for _ in 0..4 {
        let a = t.investor(1_000 * USDC);
        t.lp.enter(&id, &a, &3);
        pubs.push(a);
    }
    (id, vip, pubs)
}

#[test]
fn lottery_on_a_real_drand_round_then_milestones_then_launch() {
    let t = setup();
    let (id, vip, pubs) = oversubscribed(&t);
    t.at(T0 + 3_100);
    assert_eq!(t.lp.try_draw(&id), Err(Ok(Error::RoundNotPublished)));
    t.publish_round();
    assert!(t.lp.draw(&id));
    let r = t.lp.raise(&id).unwrap();
    assert_eq!(r.private_accepted, 250 * USDC);
    // 750 left for the public: 7 whole tickets of 100.
    assert_eq!(r.public_accepted, 700 * USDC);
    assert_eq!(r.escrow, 950 * USDC);
    assert_eq!(r.randomness, t.beacon.randomness(&ROUND));
    // VIP: 50 USDC unaccepted escrow back, 2,500 SAFT frozen.
    assert_eq!(t.lp.claim(&id, &vip), 50 * USDC);
    assert_eq!(t.saft.balance(&vip), 2_500 * SAFT_UNIT);
    let mut won = 0;
    for a in &pubs {
        let refund = t.lp.claim(&id, a);
        won += 300 * USDC - refund;
    }
    assert_eq!(won, 700 * USDC);
    assert_eq!(t.lp.try_claim(&id, &vip), Err(Ok(Error::AlreadyClaimed)));
    // Frozen: SAFT can't move before launch (this is the vote lock).
    assert!(t.saft.try_transfer(&vip, &pubs[0], &1).is_err());
    // Milestone 1: claimed, then released after the veto window.
    t.lp.claim_milestone(&id, &0, &String::from_str(&t.env, "https://example.invalid/beta"));
    assert_eq!(t.lp.try_release(&id, &0), Err(Ok(Error::Window)));
    assert_eq!(t.lp.try_launch(&id), Err(Ok(Error::NotLaunchable)));
    t.at(1_797_507_060 + 121);
    assert_eq!(t.lp.release(&id, &0), 475 * USDC);
    assert_eq!(t.lp.try_claim_milestone(&id, &0, &String::from_str(&t.env, "again")), Err(Ok(Error::MilestoneState)));
    t.lp.claim_milestone(&id, &1, &String::from_str(&t.env, "https://example.invalid/mainnet"));
    t.at(1_797_507_060 + 300);
    assert_eq!(t.lp.release(&id, &1), 475 * USDC);
    assert_eq!(t.usdc.balance(&t.founder), 100 * USDC - 50 * USDC + 950 * USDC);
    // One flip: every holder becomes tradable; the bonus goes home.
    assert_eq!(t.lp.launch(&id), 1 + pubs.iter().filter(|a| t.saft.balance(a) > 0).count() as u32);
    t.saft.transfer(&vip, &pubs[0], &SAFT_UNIT);
    assert_eq!(t.usdc.balance(&t.founder), 1_050 * USDC);
    assert_eq!(t.lp.raise(&id).unwrap().status, 4);
}

#[test]
fn missed_minimum_refunds_everyone_plus_the_bonus() {
    let t = setup();
    let id = t.lp.create(&t.founder, &t.params(900 * USDC, 1_000 * USDC), &Vec::new(&t.env));
    t.at(T0 + 2_500);
    let a = t.investor(1_000 * USDC);
    let b = t.investor(1_000 * USDC);
    t.lp.enter(&id, &a, &3);
    t.lp.enter(&id, &b, &1);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(!t.lp.draw(&id));
    // a paid 300 of 400 total demand -> 3/4 of the 50 bonus.
    assert_eq!(t.lp.claim(&id, &a), 300 * USDC + 375 * USDC / 10);
    assert_eq!(t.lp.claim(&id, &b), 100 * USDC + 125 * USDC / 10);
    assert_eq!(t.saft.balance(&a), 0);
    assert_eq!(t.lp.try_claim_milestone(&id, &0, &String::from_str(&t.env, "x")), Err(Ok(Error::MilestoneState)));
}

#[test]
fn holder_veto_stops_releases_and_refunds_the_rest() {
    let t = setup();
    let (id, vip, pubs) = oversubscribed(&t);
    t.at(T0 + 3_100);
    t.publish_round();
    t.lp.draw(&id);
    t.lp.claim(&id, &vip);
    for a in &pubs {
        t.lp.claim(&id, a);
    }
    t.lp.claim_milestone(&id, &0, &String::from_str(&t.env, "trust me"));
    // VIP holds 2,500 of 9,500 SAFT (26%): below the 30% veto bar alone.
    assert!(!t.lp.veto(&id, &0, &vip));
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Err(Ok(Error::AlreadyVoted)));
    let holder = pubs.iter().find(|a| t.saft.balance(a) > 0).unwrap();
    assert!(t.lp.veto(&id, &0, holder));
    assert_eq!(t.lp.try_veto(&id, &0, &Address::generate(&t.env)), Err(Ok(Error::MilestoneState)));
    t.at(1_797_507_060 + 500);
    assert_eq!(t.lp.try_release(&id, &0), Err(Ok(Error::Vetoed)));
    // Pool = 950 escrow + 50 bonus, pro rata by SAFT.
    let got = t.lp.refund_vetoed(&id, &vip);
    assert_eq!(got, 1_000 * USDC * 2_500 / 9_500);
    assert_eq!(t.lp.try_refund_vetoed(&id, &vip), Err(Ok(Error::NothingToClaim)));
    assert_eq!(t.lp.try_launch(&id), Err(Ok(Error::NotLaunchable)));
}

#[test]
fn windows_and_allowlist_are_enforced() {
    let t = setup();
    let vip = t.investor(1_000 * USDC);
    let mut allow = Vec::new(&t.env);
    allow.push_back(vip.clone());
    let id = t.lp.create(&t.founder, &t.params(100 * USDC, 1_000 * USDC), &allow);
    let outsider = t.investor(1_000 * USDC);
    let h = t.lp.ticket_commitment(&outsider, &(50 * USDC), &salt(&t.env));
    assert_eq!(t.lp.try_commit_private(&id, &outsider, &h, &(50 * USDC)), Err(Ok(Error::NotAllowlisted)));
    let h = t.lp.ticket_commitment(&vip, &(50 * USDC), &salt(&t.env));
    assert_eq!(t.lp.try_commit_private(&id, &vip, &h, &(49 * USDC)), Err(Ok(Error::BadEscrow)));
    t.lp.commit_private(&id, &vip, &h, &(50 * USDC));
    // Hidden until close: no early reveal.
    assert_eq!(t.lp.try_reveal_private(&id, &vip, &(50 * USDC), &salt(&t.env)), Err(Ok(Error::Window)));
    assert_eq!(t.lp.try_enter(&id, &outsider, &1), Err(Ok(Error::Window)));
    t.at(T0 + 1_500);
    assert_eq!(t.lp.try_reveal_private(&id, &vip, &(60 * USDC), &salt(&t.env)), Err(Ok(Error::HashMismatch)));
    t.at(T0 + 2_500);
    assert_eq!(t.lp.try_enter(&id, &outsider, &4), Err(Ok(Error::TicketLimit)));
    t.at(T0 + 3_000);
    assert_eq!(t.lp.try_enter(&id, &outsider, &1), Err(Ok(Error::Window)));
    // Unrevealed private ticket: full escrow back, no allocation.
    t.publish_round();
    t.lp.draw(&id);
    assert_eq!(t.lp.try_draw(&id), Err(Ok(Error::AlreadyDrawn)));
}

#[test]
fn bad_raises_are_refused() {
    let t = setup();
    // Without the demo label private bids have an hour to open, and holders 72 hours to vote.
    let real = |veto_secs| Params { demo: false, public_start: T0 + 4_600, public_end: T0 + 6_000, veto_secs, ..t.params(100 * USDC, 1_000 * USDC) };
    let p = real(120);
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.lottery_round = round_at(T0 + 3_000); // already known when the sale closes
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.milestones.pop_back();
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    // A SAFT whose SAC is still run by the founder could be minted at will.
    let other = t.env.register_stellar_asset_contract_v2(t.founder.clone());
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.saft = other.address();
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::NotSaftAdmin)));
    t.lp.create(&t.founder, &real(PROD_VETO_SECS), &Vec::new(&t.env));
}
