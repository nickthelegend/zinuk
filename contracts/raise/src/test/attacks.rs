//! What a founder, a bidder or a stranger could try against a raise. Twenty of
//! these tests failed against the first version of the contract (on testnet from
//! Dec 17 to 23, 2026), seven more against the first draft of the new one, and
//! four more against its second draft. No raise that the page shows ever ran on
//! a draft. The rest passed on the first version too, or test functions and
//! rules that came with the fixes. TESTING.md names the thirty-one.
use super::*;
use soroban_sdk::{testutils::MockAuth, testutils::MockAuthInvoke, xdr, IntoVal, TryFromVal};

const DAY: u64 = 86_400;
const DRAWN: u64 = 1_797_507_060;

/// A raise of 950 USDC by five people, drawn and not yet claimed.
fn drawn(t: &T) -> (u32, Address, std::vec::Vec<Address>) {
    let out = oversubscribed(t);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(t.lp.draw(&out.0));
    out
}
fn text(t: &T, s: &str) -> String {
    String::from_str(&t.env, s)
}
/// Both milestones claimed, waited for and paid out.
fn paid_out(t: &T, id: u32) {
    for i in 0..2 {
        t.lp.claim_milestone(&id, &i, &text(t, "https://example.invalid"));
        t.at(t.env.ledger().timestamp() + 121);
        t.lp.release(&id, &i);
    }
}
fn list(t: &T, who: &[&Address]) -> Vec<Address> {
    let mut v = Vec::new(&t.env);
    for a in who {
        v.push_back((*a).clone());
    }
    v
}

#[test]
fn a_token_belongs_to_one_raise() {
    let t = setup();
    let (_, _, _) = oversubscribed(&t);
    // Another "startup" opens a raise with the same token at one stroop each, to be minted as many as it likes.
    let thief = t.investor(1_000 * USDC);
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.price = 1;
    let now = t.env.ledger().timestamp();
    (p.private_end, p.public_start, p.public_end) = (now + 100, now + 200, T0 + 3_000);
    assert!(t.lp.try_create(&thief, &p, &list(&t, &[&thief])).is_err());
}

#[test]
fn who_claims_after_the_launch_can_trade_too() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    t.lp.claim(&id, &pubs[0]);
    paid_out(&t, id);
    t.lp.launch(&id);
    t.lp.claim(&id, &vip);
    assert!(t.saft.try_transfer(&vip, &pubs[0], &SAFT_UNIT).is_ok());
}

#[test]
fn a_vote_needs_no_claim_first() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    t.lp.claim_milestone(&id, &0, &text(&t, "trust me"));
    // 2,500 of 9,500 tokens, then at least 2,000 more: past the 30%.
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Ok(Ok(false)));
    let other = pubs.iter().find(|a| t.lp.position(&id, a).saft > 0).unwrap();
    assert_eq!(t.lp.try_veto(&id, &0, other), Ok(Ok(true)));
}

#[test]
fn tokens_from_outside_the_raise_have_no_vote() {
    let t = setup();
    // Minted by the founder before the contract became the admin.
    let sac = t.env.register_stellar_asset_contract_v2(t.founder.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let crowd = Address::generate(&t.env);
    let mint = StellarAssetClient::new(&t.env, &sac.address());
    mint.mint(&crowd, &(1_000_000 * SAFT_UNIT));
    hand_over(&t.lp, &sac.address(), &t.founder);
    let buyer = t.investor(1_000 * USDC);
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.saft = sac.address();
    let id = t.lp.create(&t.founder, &p, &Vec::new(&t.env));
    t.at(T0 + 2_500);
    t.lp.enter(&id, &buyer, &3);
    t.at(T0 + 3_100);
    t.publish_round();
    t.lp.draw(&id);
    t.lp.claim_milestone(&id, &0, &text(&t, "beta"));
    assert_eq!(t.lp.try_veto(&id, &0, &crowd), Err(Ok(Error::NoWeight)));
}

#[test]
fn an_unopened_bid_earns_no_bonus() {
    let t = setup();
    let (sly, buyer) = (t.investor(1_000 * USDC), t.investor(1_000 * USDC));
    let id = t.lp.create(&t.founder, &t.params(900 * USDC, 1_000 * USDC), &list(&t, &[&sly]));
    let h = t.lp.ticket_commitment(&sly, &(300 * USDC), &salt(&t.env));
    t.lp.commit_private(&id, &sly, &h, &(300 * USDC));
    t.at(T0 + 2_500);
    t.lp.enter(&id, &buyer, &1);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(!t.lp.draw(&id));
    // Never opened, never at risk: the deposit comes back and nothing more. The buyer gets the whole bonus.
    assert_eq!(t.lp.claim(&id, &sly), 300 * USDC);
    assert_eq!(t.lp.claim(&id, &buyer), 150 * USDC);
}

#[test]
fn opening_a_crumb_of_a_big_deposit_earns_a_crumb() {
    let t = setup();
    let (sly, buyer) = (t.investor(1_000 * USDC), t.investor(1_000 * USDC));
    let id = t.lp.create(&t.founder, &t.params(900 * USDC, 1_000 * USDC), &list(&t, &[&sly]));
    let h = t.lp.ticket_commitment(&sly, &1, &salt(&t.env));
    t.lp.commit_private(&id, &sly, &h, &(400 * USDC));
    t.at(T0 + 1_500);
    t.lp.reveal_private(&id, &sly, &1, &salt(&t.env));
    t.at(T0 + 2_500);
    t.lp.enter(&id, &buyer, &1);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(!t.lp.draw(&id));
    assert!(t.lp.claim(&id, &sly) <= 400 * USDC + 1);
    assert!(t.lp.claim(&id, &buyer) >= 150 * USDC - 1);
}

#[test]
fn a_deposit_that_could_never_be_taken_earns_no_bonus() {
    let t = setup();
    // The founder's friend opens 5,000 USDC into a private round that takes 400: 4,600 of it risks nothing.
    let (friend, buyer) = (t.investor(5_000 * USDC), t.investor(1_000 * USDC));
    let id = t.lp.create(&t.founder, &t.params(900 * USDC, 1_000 * USDC), &list(&t, &[&friend]));
    let h = t.lp.ticket_commitment(&friend, &(5_000 * USDC), &salt(&t.env));
    t.lp.commit_private(&id, &friend, &h, &(5_000 * USDC));
    t.at(T0 + 1_500);
    t.lp.reveal_private(&id, &friend, &(5_000 * USDC), &salt(&t.env));
    t.at(T0 + 2_500);
    t.lp.enter(&id, &buyer, &1);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(!t.lp.draw(&id));
    // 400 and 100 were at risk, so the 50 USDC bonus splits 40 to 10.
    assert_eq!(t.lp.claim(&id, &friend), 5_040 * USDC);
    assert_eq!(t.lp.claim(&id, &buyer), 110 * USDC);
}

#[test]
fn many_friends_never_get_past_the_private_cap() {
    // Six friends open 100 USDC each. At a cap of 400 the last two are left out, at 0 everybody is.
    for (cap, taken) in [(400, 400), (0, 0), (1_000, 600)] {
        let t = setup();
        let friends: std::vec::Vec<Address> = (0..6).map(|_| t.investor(1_000 * USDC)).collect();
        let buyer = t.investor(1_000 * USDC);
        let mut p = t.params(100 * USDC, 1_000 * USDC);
        p.private_cap = cap * USDC;
        let id = t.lp.create(&t.founder, &p, &list(&t, &friends.iter().collect::<std::vec::Vec<_>>()));
        let h: std::vec::Vec<_> = friends.iter().map(|a| t.lp.ticket_commitment(a, &(100 * USDC), &salt(&t.env))).collect();
        for (a, h) in friends.iter().zip(&h) {
            t.lp.commit_private(&id, a, h, &(100 * USDC));
        }
        t.at(T0 + 1_500);
        for a in &friends {
            t.lp.reveal_private(&id, a, &(100 * USDC), &salt(&t.env));
        }
        t.at(T0 + 2_500);
        t.lp.enter(&id, &buyer, &3);
        t.at(T0 + 3_100);
        t.publish_round();
        assert!(t.lp.draw(&id));
        let r = t.lp.raise(&id).unwrap();
        assert_eq!((r.private_accepted, r.public_accepted), (taken * USDC, 300 * USDC));
        for a in friends.iter().chain([&buyer]) {
            t.lp.claim(&id, a);
        }
        // What is left is the raise's own money and the bonus, to the stroop.
        assert_eq!(t.usdc.balance(&t.lp.address), r.escrow + 50 * USDC);
    }
    // A private cap above the whole raise is refused.
    let t = setup();
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.private_cap = 1_000 * USDC + 1;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
}

/// A token that can't wake one of its holders. The real one can't be brought to that: a frozen balance keeps its
/// trustline, and a trustline its account. So the test puts this one in its place, straight into the raise's entry.
#[contract]
struct Moody;
#[contractimpl]
impl Moody {
    pub fn upset(env: Env, holder: Address) {
        env.storage().instance().set(&0u32, &holder);
    }
    pub fn set_authorized(env: Env, id: Address, authorize: bool) {
        if env.storage().instance().get::<_, Address>(&0u32) == Some(id.clone()) {
            panic!("trustline entry is missing");
        }
        env.storage().persistent().set(&id, &authorize);
    }
    pub fn authorized(env: Env, id: Address) -> bool {
        env.storage().persistent().get(&id).unwrap_or(false)
    }
}

#[test]
fn one_holder_in_trouble_does_not_stop_the_launch_for_the_others() {
    let t = setup();
    let all: std::vec::Vec<Address> = (0..3).map(|_| t.investor(1_000 * USDC)).collect();
    let id = t.lp.create(&t.founder, &t.params(100 * USDC, 1_000 * USDC), &Vec::new(&t.env));
    t.at(T0 + 2_500);
    for a in &all {
        t.lp.enter(&id, a, &3);
    }
    t.at(T0 + 3_100);
    t.publish_round();
    t.lp.draw(&id);
    for a in &all {
        t.lp.claim(&id, a);
    }
    paid_out(&t, id);
    let moody = MoodyClient::new(&t.env, &t.env.register(Moody, ()));
    moody.upset(&all[1]);
    let mut r = t.lp.raise(&id).unwrap();
    r.params.saft = moody.address.clone();
    t.env.as_contract(&t.lp.address, || persist(&t.env, &Key::Raise(id), &r));
    assert_eq!(t.lp.try_launch(&id), Ok(Ok(2)));
    assert_eq!((moody.authorized(&all[0]), moody.authorized(&all[1]), moody.authorized(&all[2])), (true, false, true));
}

#[test]
fn a_full_house_always_reaches_the_minimum() {
    let t = setup();
    // Filling every place with one 1 USDC ticket each would keep the others out, miss the minimum and earn the bonus.
    let mut p = t.params(500 * USDC, 1_000 * USDC);
    p.ticket_size = USDC;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    // Places kept for the private round don't count.
    let mut p = t.params(MAX_INVESTORS as i128 * 10 * USDC, 5_000 * USDC);
    p.ticket_size = 10 * USDC;
    assert_eq!(t.lp.try_create(&t.founder, &p, &list(&t, &[&t.founder])), Err(Ok(Error::BadParams)));
    // Only whole tickets are sold, so the last bit up to the maximum can stay empty; the minimum must be below it.
    let p = t.params(950 * USDC, 1_000 * USDC);
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
}

#[test]
fn a_founder_who_stops_can_be_stopped() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    for a in pubs.iter().chain([&vip]) {
        t.lp.claim(&id, a);
    }
    t.lp.claim_milestone(&id, &0, &text(&t, "beta"));
    t.at(DRAWN + 121);
    t.lp.release(&id, &0);
    // The second milestone never comes. For 90 days that is the founder's time.
    t.at(DRAWN + 121 + 90 * DAY - 1);
    assert_eq!(t.lp.try_veto(&id, &1, &vip), Err(Ok(Error::Window)));
    t.at(DRAWN + 121 + 90 * DAY);
    assert_eq!(t.lp.try_veto(&id, &1, &vip), Ok(Ok(false)));
    assert_eq!(t.lp.try_veto(&id, &1, &vip), Err(Ok(Error::AlreadyVoted)));
    let other = pubs.iter().find(|a| t.lp.position(&id, a).saft > 0).unwrap();
    assert_eq!(t.lp.try_veto(&id, &1, other), Ok(Ok(true)));
    // Half was paid out; the other half and the bonus come back.
    assert_eq!(t.lp.refund_vetoed(&id, &vip), (475 + 50) * USDC * 2_500 / 9_500);
}

#[test]
fn a_founder_who_cannot_be_paid_does_not_block_a_release() {
    let t = setup();
    let (id, _, _) = drawn(&t);
    t.lp.claim_milestone(&id, &0, &text(&t, "beta"));
    // As if the founder had closed their USDC line.
    t.usdc_sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    t.usdc_mint.set_authorized(&t.founder, &false);
    t.at(DRAWN + 121);
    assert!(t.lp.try_release(&id, &0).is_ok());
    let r = t.lp.raise(&id).unwrap();
    assert!(r.milestones.get_unchecked(0).released);
    assert_eq!(r.released, 475 * USDC);
}

#[test]
fn a_raise_cannot_outgrow_its_ledger_entry() {
    let t = setup();
    // A name that just fits when the raise opens would make the draw fail, and lock every deposit.
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.name = String::from_bytes(&t.env, &[b'x'; 101]);
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.milestones.set(0, MilestoneSpec { bps: 5_000, title: String::from_bytes(&t.env, &[b'x'; 101]) });
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    let (id, _, _) = drawn(&t);
    assert_eq!(t.lp.try_claim_milestone(&id, &0, &String::from_bytes(&t.env, &[b'x'; 501])), Err(Ok(Error::BadParams)));
}

#[test]
fn a_founder_who_never_launches_cannot_keep_the_tokens_frozen() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    t.lp.claim(&id, &vip);
    paid_out(&t, id);
    let before = t.usdc.balance(&t.founder);
    let last_window = t.env.ledger().timestamp() - 1;
    t.at(last_window + 7 * DAY - 1);
    t.env.set_auths(&[]);
    assert!(t.lp.try_launch(&id).is_err());
    t.at(last_window + 7 * DAY);
    assert!(t.lp.try_launch(&id).is_ok());
    // The bonus is still the founder's.
    assert_eq!(t.usdc.balance(&t.founder), before + 50 * USDC);
    t.env.mock_all_auths();
    t.saft.transfer(&vip, &pubs[0], &SAFT_UNIT);
}

#[test]
fn a_founder_who_cannot_be_paid_does_not_block_the_launch() {
    let t = setup();
    let (id, vip, _) = drawn(&t);
    t.lp.claim(&id, &vip);
    paid_out(&t, id);
    // As if the founder had closed their USDC line.
    t.usdc_sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    t.usdc_mint.set_authorized(&t.founder, &false);
    t.at(t.env.ledger().timestamp() + 8 * DAY);
    assert!(t.lp.try_launch(&id).is_ok());
}

#[test]
fn a_negative_private_cap_is_refused() {
    let t = setup();
    // The founder's friend would "accept" minus 300 and be paid 300 more than they put in, from the public's money.
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.private_cap = -300 * USDC;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
}

#[test]
fn a_token_that_cannot_be_frozen_is_refused() {
    let t = setup();
    // Without the revocable flag every claim would fail, and the founder would still be paid.
    let sac = t.env.register_stellar_asset_contract_v2(t.lp.address.clone());
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.saft = sac.address();
    assert!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)).is_err());
}

#[test]
fn a_price_that_breaks_the_claims_is_refused() {
    let t = setup();
    // More tokens than a Stellar balance can hold: nobody could claim.
    let mut p = t.params(100 * USDC, 1_000_000 * USDC);
    p.price = 1;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    // A ticket that buys nothing.
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.price = 101 * USDC * SAFT_UNIT;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
}

#[test]
fn deposits_cannot_be_locked_for_years() {
    let t = setup();
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.public_end = T0 + 3_650 * DAY;
    p.lottery_round = round_at(p.public_end) + 10;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
    // A window without an end can neither be waited for nor voted in.
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.veto_secs = u64::MAX;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadParams)));
}

#[test]
fn a_raise_nobody_joined_gives_the_bonus_back() {
    let t = setup();
    let id = t.lp.create(&t.founder, &t.params(100 * USDC, 1_000 * USDC), &Vec::new(&t.env));
    assert_eq!(t.usdc.balance(&t.founder), 50 * USDC);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(!t.lp.draw(&id));
    assert_eq!(t.usdc.balance(&t.founder), 100 * USDC);
}

// ---------------------------------------------------------------- a full house

/// An ordinary Stellar account with a trustline for each asset, as every buyer has one on the network.
fn account(t: &T, n: u32, assets: &[xdr::Asset]) -> Address {
    let mut key = [7u8; 32];
    key[..4].copy_from_slice(&n.to_be_bytes());
    let id = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(key)));
    let put = |k: xdr::LedgerKey, data: xdr::LedgerEntryData| {
        let e = xdr::LedgerEntry { data, last_modified_ledger_seq: 0, ext: xdr::LedgerEntryExt::V0 };
        t.env.host().add_ledger_entry(&std::rc::Rc::new(k), &std::rc::Rc::new(e), None).unwrap();
    };
    put(
        xdr::LedgerKey::Account(xdr::LedgerKeyAccount { account_id: id.clone() }),
        xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: id.clone(),
            balance: 100_000_000,
            flags: 0,
            home_domain: Default::default(),
            inflation_dest: None,
            num_sub_entries: 2,
            seq_num: xdr::SequenceNumber(0),
            thresholds: xdr::Thresholds([1; 4]),
            signers: xdr::VecM::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
    );
    for asset in assets.iter().cloned() {
        let asset = match asset {
            xdr::Asset::CreditAlphanum4(a) => xdr::TrustLineAsset::CreditAlphanum4(a),
            xdr::Asset::CreditAlphanum12(a) => xdr::TrustLineAsset::CreditAlphanum12(a),
            xdr::Asset::Native => panic!("not a token"),
        };
        put(
            xdr::LedgerKey::Trustline(xdr::LedgerKeyTrustLine { account_id: id.clone(), asset: asset.clone() }),
            xdr::LedgerEntryData::Trustline(xdr::TrustLineEntry { account_id: id.clone(), asset, balance: 0, limit: i64::MAX, flags: 1, ext: xdr::TrustLineEntryExt::V0 }),
        );
    }
    Address::try_from_val(&t.env, &xdr::ScAddress::Account(id)).unwrap()
}

/// Every place taken, with the built wasm and today's network limits: whoever
/// fills a raise must not be able to stop its draw or its launch.
#[test]
fn a_full_raise_fits_the_networks_limits() {
    let wasm = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../wasm/out/juno_raise.wasm")).expect("run scripts/build-contracts.sh first");
    let t = setup_with(Some(&wasm));
    let mut p = t.params(100 * USDC, 5_000 * USDC);
    (p.ticket_size, p.private_cap, p.private_lot, p.max_tickets) = (10 * USDC, 1_000 * USDC, 10 * USDC, 5);
    // The longest texts a raise can have, so that nothing that grows later can make it too big.
    let long = |n: usize| String::from_bytes(&t.env, &std::vec![b'x'; n]);
    p.name = long(100);
    p.milestones = Vec::new(&t.env);
    for _ in 0..MAX_MILESTONES {
        p.milestones.push_back(MilestoneSpec { bps: 1_250, title: long(100) });
    }
    let all: std::vec::Vec<Address> = (0..MAX_INVESTORS).map(|n| account(&t, n, &t.assets)).collect();
    let half = all.len() / 2;
    // As long an allowlist as the minimum leaves room for.
    let vips = list(&t, &all[..all.len() - 10].iter().collect::<std::vec::Vec<_>>());
    let show = |what: &str| {
        let r = t.env.cost_estimate().resources();
        std::println!(
            "{what:>8}: {:>4}% cpu, {:>4}% memory, {:>3} of 200 disk reads, {:>3} of 200 writes, {:>3} of 400 entries, {:>6} of 132096 bytes written, {:>5} of 16384 bytes of events",
            r.instructions / 4_000_000, r.mem_bytes * 100 / 41_943_040, r.disk_read_entries, r.write_entries, r.disk_read_entries + r.memory_read_entries, r.write_bytes, r.contract_events_size_bytes
        );
        // With room to spare: nothing takes more than three quarters of what the network allows. The events of a launch
        // may take 85%, because their size is fixed: one event of the same length a holder, here with the longest code.
        let events = if what == "launch" { 13_926 } else { 12_288 };
        let ok = r.instructions <= 300_000_000 && r.mem_bytes <= 31_457_280 && r.disk_read_entries <= 150 && r.write_entries <= 150 && r.write_bytes <= 99_072 && r.contract_events_size_bytes <= events;
        assert!(ok, "{what} is too close to a network limit");
    };
    let id = t.lp.create(&t.founder, &p, &vips);
    show("create");
    // Half of the house bids in private and buys public tickets as well.
    for a in &all[..half] {
        t.usdc_mint.mint(a, &(1_000 * USDC));
        let h = t.lp.ticket_commitment(a, &(30 * USDC), &salt(&t.env));
        t.lp.commit_private(&id, a, &h, &(50 * USDC));
    }
    t.at(T0 + 1_500);
    for a in &all[..half] {
        t.lp.reveal_private(&id, a, &(30 * USDC), &salt(&t.env));
    }
    t.at(T0 + 2_500);
    for a in &all {
        t.usdc_mint.mint(a, &(1_000 * USDC));
        t.lp.enter(&id, a, &5);
    }
    show("enter");
    let late = t.investor(1_000 * USDC);
    assert!(t.lp.try_enter(&id, &late, &1).is_err());
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(t.lp.draw(&id));
    show("draw");
    for a in &all {
        t.lp.claim(&id, a);
    }
    show("claim");
    for i in 0..MAX_MILESTONES {
        t.lp.claim_milestone(&id, &i, &long(500));
        t.at(t.env.ledger().timestamp() + 121);
        t.lp.release(&id, &i);
    }
    show("release");
    assert_eq!(t.lp.launch(&id), MAX_INVESTORS);
    show("launch");
    t.saft.transfer(&all[0], &all[1], &SAFT_UNIT);
}

/// The signature a founder gives when opening a raise names the raise, the token and the bonus, nothing else.
#[test]
fn opening_a_raise_needs_the_founder() {
    let t = setup();
    let p = t.params(100 * USDC, 1_000 * USDC);
    let none: Vec<Address> = Vec::new(&t.env);
    let stranger = Address::generate(&t.env);
    let bonus = [MockAuthInvoke {
        contract: &t.usdc.address,
        fn_name: "transfer",
        args: (&t.founder, &t.lp.address, 50 * USDC).into_val(&t.env),
        sub_invokes: &[],
    }];
    let call = MockAuthInvoke { contract: &t.lp.address, fn_name: "create", args: (&t.founder, &p, &none).into_val(&t.env), sub_invokes: &bonus };
    t.env.mock_auths(&[MockAuth { address: &stranger, invoke: &call }]);
    assert!(t.lp.try_create(&t.founder, &p, &none).is_err());
    t.env.mock_auths(&[MockAuth { address: &t.founder, invoke: &call }]);
    assert!(t.lp.try_create(&t.founder, &p, &none).is_ok());
}

// ---------------------------------------------------------------- the money and the token

/// Everything back that wasn't accepted, once, and no token that can't be frozen.
fn money_without_token(t: &T, id: u32, all: &[&Address]) {
    for a in all {
        let p = t.lp.position(&id, a);
        let (before, back) = (t.usdc.balance(a), p.private_escrow + p.public_paid - p.accepted);
        if back > 0 {
            assert_eq!(t.lp.try_claim(&id, a), Ok(Ok(back)));
        }
        // Asked again, it pays nothing more.
        let _ = t.lp.try_claim(&id, a);
        assert_eq!((t.usdc.balance(a), t.saft.balance(a)), (before + back, 0));
    }
    // What is left is the raise's own money and the bonus, to the stroop.
    let r = t.lp.raise(&id).unwrap();
    assert_eq!(t.usdc.balance(&t.lp.address), r.escrow + r.params.refund_bonus);
}
#[test]
fn a_founder_who_breaks_the_token_cannot_keep_the_money() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    let all: std::vec::Vec<&Address> = pubs.iter().chain([&vip]).collect();
    // The issuer was never locked, so the founder can still switch freezing off.
    t.saft_issuer.clear_flag(IssuerFlags::RevocableFlag);
    money_without_token(&t, id, &all);
}
#[test]
fn nor_can_they_after_a_veto() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    let all: std::vec::Vec<&Address> = pubs.iter().chain([&vip]).collect();
    t.saft_issuer.clear_flag(IssuerFlags::RevocableFlag);
    t.lp.claim_milestone(&id, &0, &text(&t, "trust me"));
    for a in &all {
        if t.lp.raise(&id).unwrap().status == 1 && t.lp.position(&id, a).saft > 0 {
            t.lp.veto(&id, &0, a);
        }
    }
    assert_eq!(t.lp.raise(&id).unwrap().status, 3);
    money_without_token(&t, id, &all);
    for a in &all {
        if t.lp.position(&id, a).saft > 0 {
            t.lp.refund_vetoed(&id, a);
        }
    }
    assert!(t.usdc.balance(&t.lp.address) < 10);
}
#[test]
fn whoever_has_not_added_the_token_gets_the_money_first() {
    let t = setup();
    let who = account(&t, 1, &t.assets[..1]);
    t.usdc_mint.mint(&who, &(1_000 * USDC));
    let mut p = t.params(100 * USDC, 200 * USDC);
    p.private_cap = 0;
    let id = t.lp.create(&t.founder, &p, &Vec::new(&t.env));
    t.at(T0 + 2_500);
    t.lp.enter(&id, &who, &3);
    t.at(T0 + 3_100);
    t.publish_round();
    assert!(t.lp.draw(&id));
    assert_eq!(t.lp.try_claim(&id, &who), Ok(Ok(100 * USDC)));
    account(&t, 1, &t.assets[1..]);
    assert_eq!(t.lp.try_claim(&id, &who), Ok(Ok(0)));
    assert_eq!((t.usdc.balance(&who), t.saft.balance(&who)), (800 * USDC, 2_000 * SAFT_UNIT));
    assert!(!t.saft_mint.authorized(&who));
    assert!(t.lp.try_claim(&id, &who).is_err());
}

#[test]
fn nobody_else_can_raise_with_your_token() {
    let t = setup();
    let thief = t.investor(1_000 * USDC);
    let p = t.params(100 * USDC, 1_000 * USDC);
    assert!(t.lp.try_create(&thief, &p, &list(&t, &[&thief])).is_err());
    assert!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)).is_ok());
}
#[test]
fn a_token_handed_over_for_nobody_is_refused() {
    let t = setup();
    let sac = t.env.register_stellar_asset_contract_v2(t.founder.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    StellarAssetClient::new(&t.env, &sac.address()).set_admin(&t.lp.address);
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.saft = sac.address();
    assert!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)).is_err());
}
#[test]
fn a_price_that_buys_next_to_nothing_is_refused() {
    let t = setup();
    let none: Vec<Address> = Vec::new(&t.env);
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    // A ticket of 100 USDC would buy 9,999 of the smallest units, a thousandth of a token.
    p.price = 1_000_000_000_001;
    assert!(t.lp.try_create(&t.founder, &p, &none).is_err());
    p.price -= 1;
    assert!(t.lp.try_create(&t.founder, &p, &none).is_ok());
}
#[test]
fn a_private_bid_that_buys_nothing_is_refused() {
    let t = setup();
    let vip = t.investor(1_000 * USDC);
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.price = 1_000_000_000_000;
    let id = t.lp.create(&t.founder, &p, &list(&t, &[&vip]));
    // One stroop less than the smallest unit costs.
    let h = t.lp.ticket_commitment(&vip, &99_999, &salt(&t.env));
    t.lp.commit_private(&id, &vip, &h, &(50 * USDC));
    t.at(T0 + 1_500);
    assert!(t.lp.try_reveal_private(&id, &vip, &99_999, &salt(&t.env)).is_err());
}

// ---------------------------------------------------------------- when nobody is there any more

#[test]
fn a_large_holder_who_vanishes_with_the_founder_locks_nobody_in() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    for a in pubs.iter().chain([&vip]) {
        t.lp.claim(&id, a);
    }
    // 2,500 of 9,500 tokens. The others are never seen again, and neither is the founder.
    t.at(DRAWN + 90 * DAY);
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Ok(Ok(false)));
    t.at(DRAWN + 360 * DAY - 1);
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Err(Ok(Error::AlreadyVoted)));
    t.at(DRAWN + 360 * DAY);
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Ok(Ok(true)));
    let r = t.lp.raise(&id).unwrap();
    // Counted once, although they voted twice.
    assert_eq!((r.status, r.milestones.get_unchecked(0).veto_weight), (3, 2_500 * SAFT_UNIT));
    assert_eq!(t.lp.refund_vetoed(&id, &vip), (950 + 50) * USDC * 2_500 / 9_500);
    assert_eq!(t.lp.try_refund_vetoed(&id, &vip), Err(Ok(Error::NothingToClaim)));
    // The others' share waits for them, and anybody may send it.
    for a in &pubs {
        if t.lp.position(&id, a).saft > 0 {
            t.lp.refund_vetoed(&id, a);
        }
    }
    assert!(t.usdc.balance(&t.lp.address) < 10);
}
#[test]
fn a_founder_who_vanishes_after_a_step_never_locks_the_rest() {
    let t = setup();
    let (id, vip, _) = drawn(&t);
    t.lp.claim_milestone(&id, &0, &text(&t, "beta"));
    t.at(DRAWN + 121);
    t.lp.release(&id, &0);
    // Counted from the last release. Whoever comes for the first time then is enough as well.
    t.at(DRAWN + 121 + 360 * DAY);
    assert_eq!(t.lp.try_veto(&id, &1, &vip), Ok(Ok(true)));
    assert_eq!(t.lp.refund_vetoed(&id, &vip), (475 + 50) * USDC * 2_500 / 9_500);
}
#[test]
fn nine_of_ten_can_stop_a_founder() {
    let t = setup();
    let none: Vec<Address> = Vec::new(&t.env);
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    // At 100% one friend with one ticket would switch the veto off.
    p.veto_bps = 5_001;
    assert_eq!(t.lp.try_create(&t.founder, &p, &none), Err(Ok(Error::BadParams)));
    p.veto_bps = 5_000;
    assert!(t.lp.try_create(&t.founder, &p, &none).is_ok());
}
#[test]
fn private_bidders_get_time_to_open() {
    for (demo, least) in [(true, 60), (false, 3_600)] {
        let t = setup();
        let none: Vec<Address> = Vec::new(&t.env);
        let mut p = t.params(100 * USDC, 1_000 * USDC);
        (p.demo, p.veto_secs) = (demo, PROD_VETO_SECS);
        p.public_end = T0 + 6_000;
        p.public_start = p.private_end + least - 1;
        assert_eq!(t.lp.try_create(&t.founder, &p, &none), Err(Ok(Error::BadParams)));
        p.public_start += 1;
        assert!(t.lp.try_create(&t.founder, &p, &none).is_ok());
    }
}

// ---------------------------------------------------------------- what the new contract can do on top

/// The last call is for a step that never came, not for one the founder delivered late or one it isn't the turn of.
#[test]
fn one_vote_is_enough_only_when_a_step_is_missing() {
    let t = setup();
    let (id, vip, _) = drawn(&t);
    t.at(DRAWN + 400 * DAY);
    assert_eq!(t.lp.try_veto(&id, &1, &vip), Err(Ok(Error::Window)));
    t.lp.claim_milestone(&id, &0, &text(&t, "beta, a year late"));
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Ok(Ok(false)));
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Err(Ok(Error::AlreadyVoted)));
    t.at(DRAWN + 400 * DAY + 121);
    assert_eq!(t.lp.release(&id, &0), 475 * USDC);
    // The next one has its own 360 days.
    assert_eq!(t.lp.try_veto(&id, &1, &vip), Err(Ok(Error::Window)));
}

#[test]
fn a_draw_that_never_comes_gives_everything_back() {
    let t = setup();
    let (id, vip, pubs) = oversubscribed(&t);
    let due = DRAND_GENESIS + ROUND * DRAND_PERIOD + NO_DRAW_SECS;
    t.at(due - 1);
    assert_eq!(t.lp.try_cancel(&id), Err(Ok(Error::Window)));
    t.at(due);
    t.lp.cancel(&id);
    for a in pubs.iter().chain([&vip]) {
        t.lp.claim(&id, a);
        assert_eq!(t.usdc.balance(a), 1_000 * USDC);
    }
    assert_eq!(t.usdc.balance(&t.founder), 100 * USDC);
    assert_eq!(t.usdc.balance(&t.lp.address), 0);
    // Nothing can happen a second time, even though the round arrives after all.
    t.publish_round();
    t.at(due + 1);
    assert_eq!(t.lp.try_draw(&id), Err(Ok(Error::AlreadyDrawn)));
    assert_eq!(t.lp.try_cancel(&id), Err(Ok(Error::AlreadyDrawn)));
    assert_eq!(t.lp.try_claim(&id, &vip), Err(Ok(Error::AlreadyClaimed)));
    assert_eq!(t.lp.try_pay_founder(&id), Err(Ok(Error::NothingToClaim)));
    // And a raise that was drawn can't be called off.
    let t = setup();
    let (id, _, _) = drawn(&t);
    t.at(due);
    assert_eq!(t.lp.try_cancel(&id), Err(Ok(Error::AlreadyDrawn)));
}

#[test]
fn what_a_founder_cannot_take_waits_for_them() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    let before = t.usdc.balance(&t.founder);
    t.usdc_sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    t.usdc_mint.set_authorized(&t.founder, &false);
    // Both halves of the 950 raised, and the bonus of 50.
    paid_out(&t, id);
    assert_eq!(t.lp.raise(&id).unwrap().owed, 950 * USDC);
    t.lp.launch(&id);
    assert_eq!(t.lp.raise(&id).unwrap().owed, 1_000 * USDC);
    assert!(t.lp.try_pay_founder(&id).is_err());
    // It is set aside: every investor still gets what is theirs.
    for a in pubs.iter().chain([&vip]) {
        t.lp.claim(&id, a);
    }
    assert_eq!(t.usdc.balance(&t.lp.address), 1_000 * USDC);
    t.usdc_mint.set_authorized(&t.founder, &true);
    assert_eq!(t.lp.pay_founder(&id), 1_000 * USDC);
    assert_eq!(t.lp.try_pay_founder(&id), Err(Ok(Error::NothingToClaim)));
    assert_eq!(t.usdc.balance(&t.founder), before + 1_000 * USDC);
}

#[test]
fn money_owed_from_an_earlier_step_goes_out_with_the_next_one() {
    let t = setup();
    let (id, vip, _) = drawn(&t);
    let before = t.usdc.balance(&t.founder);
    t.usdc_sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    t.usdc_mint.set_authorized(&t.founder, &false);
    t.lp.claim_milestone(&id, &0, &text(&t, "beta"));
    t.at(DRAWN + 121);
    t.lp.release(&id, &0);
    // A veto of the next step leaves the money of the first one the founder's.
    t.lp.claim_milestone(&id, &1, &text(&t, "nothing to see"));
    t.lp.veto(&id, &1, &vip);
    for a in t.lp.investors(&id).iter() {
        if t.lp.raise(&id).unwrap().status == 1 && a != vip && t.lp.position(&id, &a).saft > 0 {
            t.lp.veto(&id, &1, &a);
        }
    }
    assert_eq!(t.lp.raise(&id).unwrap().status, 3);
    t.usdc_mint.set_authorized(&t.founder, &true);
    assert_eq!(t.lp.pay_founder(&id), 475 * USDC);
    assert_eq!(t.usdc.balance(&t.founder), before + 475 * USDC);
    // Everybody else shares the other half and the bonus, and it is all there.
    for a in t.lp.investors(&id).iter() {
        t.lp.claim(&id, &a);
        if t.lp.position(&id, &a).saft > 0 {
            t.lp.refund_vetoed(&id, &a);
        }
    }
    assert!(t.usdc.balance(&t.lp.address) < 10);
}

#[test]
fn whoever_the_launch_passed_over_can_be_unfrozen_later() {
    let t = setup();
    let (id, vip, _) = drawn(&t);
    t.lp.claim(&id, &vip);
    // Not before the launch, not by anybody: not while the milestones run, and not when all are paid.
    assert_eq!(t.lp.try_unfreeze(&id, &vip), Err(Ok(Error::NothingToClaim)));
    paid_out(&t, id);
    assert_eq!(t.lp.try_unfreeze(&id, &vip), Err(Ok(Error::NothingToClaim)));
    assert!(!t.saft_mint.authorized(&vip));
    t.lp.launch(&id);
    // As if the launch had passed them over.
    t.env.as_contract(&t.lp.address, || token::StellarAssetClient::new(&t.env, &t.saft.address).set_authorized(&vip, &false));
    assert!(!t.saft_mint.authorized(&vip));
    t.lp.unfreeze(&id, &vip);
    assert!(t.saft_mint.authorized(&vip));
    // A stranger, or somebody who hasn't claimed, has nothing to unfreeze.
    assert_eq!(t.lp.try_unfreeze(&id, &t.founder), Err(Ok(Error::NothingToClaim)));
}

/// Everything a raise leaves behind, once everybody has their tokens and can trade them.
fn after_the_end(one_by_one: bool) -> std::vec::Vec<i128> {
    let t = setup();
    let (id, vip, mut all) = drawn(&t);
    all.push(vip);
    for a in &all {
        t.lp.claim(&id, a);
    }
    paid_out(&t, id);
    t.at(t.env.ledger().timestamp() - 1 + (7 + 30) * DAY);
    let holders: std::vec::Vec<&Address> = all.iter().filter(|a| t.lp.position(&id, a).saft > 0).collect();
    if one_by_one {
        t.lp.launch_one_by_one(&id);
        for a in &holders {
            t.lp.unfreeze(&id, a);
        }
    } else {
        assert_eq!(t.lp.launch(&id), holders.len() as u32);
    }
    // Once ended, neither way works again.
    assert_eq!(t.lp.try_launch(&id), Err(Ok(Error::NotLaunchable)));
    assert_eq!(t.lp.try_launch_one_by_one(&id), Err(Ok(Error::NotLaunchable)));
    let r = t.lp.raise(&id).unwrap();
    assert_eq!(all.iter().map(|a| t.saft.balance(a)).sum::<i128>(), r.saft_total);
    assert!(holders.iter().all(|a| t.saft_mint.authorized(a)));
    let mut end = std::vec![r.status as i128, r.escrow, r.released, r.owed, r.saft_total];
    for a in all.iter().chain([&t.founder, &t.lp.address]) {
        end.extend([t.usdc.balance(a), t.saft.balance(a)]);
    }
    end
}
#[test]
fn both_ways_to_launch_end_the_same() {
    assert_eq!(after_the_end(true), after_the_end(false));
}

#[test]
fn if_the_big_launch_never_comes_holders_free_themselves() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    t.lp.claim(&id, &vip);
    let too_early = t.env.ledger().timestamp() + 90 * DAY;
    t.at(too_early);
    assert_eq!(t.lp.try_launch_one_by_one(&id), Err(Ok(Error::NotLaunchable)));
    t.at(DRAWN);
    paid_out(&t, id);
    let before = t.usdc.balance(&t.founder);
    let due = t.env.ledger().timestamp() - 1 + (7 + 30) * DAY;
    t.at(due - 1);
    assert_eq!(t.lp.try_launch_one_by_one(&id), Err(Ok(Error::Window)));
    t.at(due);
    t.lp.launch_one_by_one(&id);
    assert_eq!(t.usdc.balance(&t.founder), before + 50 * USDC);
    // Over once: neither launch a second time, nor a second bonus.
    assert_eq!(t.lp.try_launch(&id), Err(Ok(Error::NotLaunchable)));
    assert_eq!(t.lp.try_launch_one_by_one(&id), Err(Ok(Error::NotLaunchable)));
    // Whoever has their tokens frees them. Whoever claims now gets them free.
    assert!(!t.saft_mint.authorized(&vip));
    t.lp.unfreeze(&id, &vip);
    t.saft.transfer(&vip, &pubs[0], &SAFT_UNIT);
    let other = pubs.iter().find(|a| t.lp.position(&id, a).saft > 0).unwrap();
    t.lp.claim(&id, other);
    assert!(t.saft_mint.authorized(other));
}

#[test]
fn nobody_is_unfrozen_when_a_raise_ends_without_a_launch() {
    // Called off: there are no tokens, and no way to wake any.
    let t = setup();
    let (id, vip, _) = oversubscribed(&t);
    t.at(DRAND_GENESIS + ROUND * DRAND_PERIOD + NO_DRAW_SECS);
    t.lp.cancel(&id);
    t.lp.claim(&id, &vip);
    assert_eq!(t.saft.balance(&vip), 0);
    assert_eq!(t.lp.try_unfreeze(&id, &vip), Err(Ok(Error::NothingToClaim)));
    // Vetoed: the tokens exist, and they stay frozen.
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    t.lp.claim(&id, &vip);
    t.lp.claim_milestone(&id, &0, &text(&t, "trust me"));
    t.lp.veto(&id, &0, &vip);
    let other = pubs.iter().find(|a| t.lp.position(&id, a).saft > 0).unwrap();
    assert!(t.lp.veto(&id, &0, other));
    assert_eq!(t.lp.try_unfreeze(&id, &vip), Err(Ok(Error::NothingToClaim)));
    assert!(!t.saft_mint.authorized(&vip));
}

#[test]
fn votes_against_a_missing_milestone_do_not_count_against_a_delivered_one() {
    let t = setup();
    let (id, vip, _) = drawn(&t);
    t.at(DRAWN + 90 * DAY);
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Ok(Ok(false)));
    t.lp.claim_milestone(&id, &0, &text(&t, "late, but here"));
    assert_eq!(t.lp.raise(&id).unwrap().milestones.get_unchecked(0).veto_weight, 0);
    // The same holder looks at what was delivered and votes again.
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Ok(Ok(false)));
    assert_eq!(t.lp.try_veto(&id, &0, &vip), Err(Ok(Error::AlreadyVoted)));
}

#[test]
fn the_raise_counts_every_token_it_makes_and_owns_its_token() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    assert_eq!(t.lp.raise_of(&t.saft.address), Some(id));
    assert_eq!(t.lp.raise(&id).unwrap().minted, 0);
    let mut held = 0;
    for a in pubs.iter().chain([&vip]) {
        t.lp.claim(&id, a);
        held += t.saft.balance(a);
        assert_eq!(t.lp.raise(&id).unwrap().minted, held);
    }
    assert_eq!(held, t.lp.raise(&id).unwrap().saft_total);
}

#[test]
fn a_broken_token_still_arrives_after_the_launch() {
    let t = setup();
    let (id, vip, pubs) = drawn(&t);
    t.saft_issuer.clear_flag(IssuerFlags::RevocableFlag);
    t.lp.claim(&id, &vip);
    let p = t.lp.position(&id, &vip);
    assert_eq!((p.refunded, p.claimed), (true, false));
    assert_eq!(t.lp.try_claim(&id, &vip), Err(Ok(Error::TokenNotReady)));
    paid_out(&t, id);
    // Nobody has a token to wake, and that doesn't stop the launch.
    assert_eq!(t.lp.launch(&id), 0);
    let all: std::vec::Vec<&Address> = pubs.iter().chain([&vip]).collect();
    for a in &all {
        let _ = t.lp.try_claim(&id, a);
        assert_eq!(t.saft.balance(a), t.lp.position(&id, a).saft);
        assert_eq!(t.lp.try_claim(&id, a), Err(Ok(Error::AlreadyClaimed)));
    }
    t.saft.transfer(&vip, &pubs[0], &SAFT_UNIT);
    let r = t.lp.raise(&id).unwrap();
    assert_eq!(r.minted, r.saft_total);
    assert_eq!(t.usdc.balance(&t.lp.address), 0);
}

#[test]
fn handing_a_token_over_takes_the_signature_of_whoever_runs_it() {
    let t = setup();
    let (issuer, stranger) = (Address::generate(&t.env), Address::generate(&t.env));
    let token = t.env.register_stellar_asset_contract_v2(issuer.clone()).address();
    let signed = |by: &Address, founder: &Address| {
        let admin = [MockAuthInvoke { contract: &token, fn_name: "set_admin", args: (&t.lp.address,).into_val(&t.env), sub_invokes: &[] }];
        let call = MockAuthInvoke { contract: &t.lp.address, fn_name: "take_token", args: (&token, founder).into_val(&t.env), sub_invokes: &admin };
        t.env.mock_auths(&[MockAuth { address: by, invoke: &call }]);
    };
    signed(&stranger, &stranger);
    assert!(t.lp.try_take_token(&token, &stranger).is_err());
    // A signature for one founder is worth nothing to another.
    signed(&issuer, &t.founder);
    assert!(t.lp.try_take_token(&token, &stranger).is_err());
    signed(&issuer, &t.founder);
    assert_eq!(t.lp.try_take_token(&token, &t.founder), Ok(Ok(())));
    // Handed over once, it stays that founder's.
    t.env.mock_all_auths();
    assert_eq!(t.lp.try_take_token(&token, &stranger), Err(Ok(Error::SaftTaken)));
    // A contract somebody wrote themselves isn't a Stellar asset.
    let own = t.env.register(Moody, ());
    assert_eq!(t.lp.try_take_token(&own, &t.founder), Err(Ok(Error::BadToken)));
    // The money of a raise has to be one as well.
    let mut p = t.params(100 * USDC, 1_000 * USDC);
    p.quote = own;
    assert_eq!(t.lp.try_create(&t.founder, &p, &Vec::new(&t.env)), Err(Ok(Error::BadToken)));
}

// ---------------------------------------------------------------- the founder and the money

#[test]
fn a_founder_gets_no_money_before_the_draw_and_no_step_out_of_order() {
    let t = setup();
    let (id, _, pubs) = oversubscribed(&t);
    let word = text(&t, "done, trust me");
    assert_eq!(t.lp.try_claim_milestone(&id, &0, &word), Err(Ok(Error::MilestoneState)));
    assert_eq!(t.lp.try_release(&id, &0), Err(Ok(Error::MilestoneState)));
    // Nobody draws while tickets are still being sold.
    assert_eq!(t.lp.try_draw(&id), Err(Ok(Error::Window)));
    t.at(T0 + 3_100);
    t.publish_round();
    t.lp.draw(&id);
    t.lp.claim(&id, &pubs[0]);
    assert_eq!(t.lp.try_claim_milestone(&id, &1, &word), Err(Ok(Error::MilestoneState)));
    assert_eq!(t.lp.try_release(&id, &0), Err(Ok(Error::MilestoneState)));
    assert_eq!(t.lp.raise(&id).unwrap().released, 0);
}

#[test]
fn only_the_founder_reports_a_step_and_nobody_prints_tokens() {
    let t = setup();
    let (id, _, _) = drawn(&t);
    let (stranger, word) = (Address::generate(&t.env), text(&t, "done"));
    let signed = |who: &Address, contract: &Address, fn_name: &str, args: Vec<soroban_sdk::Val>| {
        t.env.mock_auths(&[MockAuth { address: who, invoke: &MockAuthInvoke { contract, fn_name, args, sub_invokes: &[] } }]);
    };
    signed(&stranger, &t.lp.address, "claim_milestone", (id, 0u32, &word).into_val(&t.env));
    assert!(t.lp.try_claim_milestone(&id, &0, &word).is_err());
    let before = t.saft.balance(&t.founder);
    signed(&t.founder, &t.saft.address, "mint", (&t.founder, 1_000 * SAFT_UNIT).into_val(&t.env));
    assert!(t.saft_mint.try_mint(&t.founder, &(1_000 * SAFT_UNIT)).is_err());
    assert_eq!(t.saft.balance(&t.founder), before);
    // The same report with the founder's own signature counts.
    signed(&t.founder, &t.lp.address, "claim_milestone", (id, 0u32, &word).into_val(&t.env));
    t.lp.claim_milestone(&id, &0, &word);
}
