//! Gift tests sign claims with real ed25519 keys (ed25519-dalek) and pay in
//! the host's real Stellar Asset Contract.
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

struct T {
    env: Env,
    g: GiftsClient<'static>,
    usdc: TokenClient<'static>,
    mint: StellarAssetClient<'static>,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(10_000);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let id = env.register(Gifts, ());
    T {
        g: GiftsClient::new(&env, &id),
        usdc: TokenClient::new(&env, &sac.address()),
        mint: StellarAssetClient::new(&env, &sac.address()),
        env,
    }
}

fn key(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}

impl T {
    fn send(&self, from: &Address, k: &SigningKey, amount: i128) -> u64 {
        self.g.send(
            from,
            &self.usdc.address,
            &amount,
            &BytesN::from_array(&self.env, &k.verifying_key().to_bytes()),
            &String::from_str(&self.env, "m_42"),
            &BytesN::from_array(&self.env, &[9u8; 32]),
            &86_400,
        )
    }
    fn sign(&self, k: &SigningKey, id: u64, to: &Address) -> BytesN<64> {
        let msg = self.g.message(&id, to);
        let mut buf = std::vec![0u8; msg.len() as usize];
        msg.copy_into_slice(&mut buf);
        BytesN::from_array(&self.env, &k.sign(&buf).to_bytes())
    }
}

#[test]
fn send_and_claim_with_the_link_key() {
    let t = setup();
    let from = Address::generate(&t.env);
    t.mint.mint(&from, &50_000_000);
    let k = key(1);
    let id = t.send(&from, &k, 25_000_000);
    assert_eq!(t.usdc.balance(&t.g.address), 25_000_000);
    let home = Address::generate(&t.env); // e.g. the recipient's passkey account
    let sig = t.sign(&k, id, &home);
    assert_eq!(t.g.claim(&id, &home, &sig), 25_000_000);
    assert_eq!(t.usdc.balance(&home), 25_000_000);
    let gift = t.g.gift(&id).unwrap();
    assert_eq!(gift.status, 1);
    assert_eq!(gift.claimed_by, Some(home));
}

#[test]
fn copied_claim_cannot_be_redirected() {
    let t = setup();
    let from = Address::generate(&t.env);
    t.mint.mint(&from, &10_000_000);
    let k = key(2);
    let id = t.send(&from, &k, 10_000_000);
    let home = Address::generate(&t.env);
    let thief = Address::generate(&t.env);
    let sig = t.sign(&k, id, &home);
    // The thief replays the recipient's signature with their own address.
    assert!(t.g.try_claim(&id, &thief, &sig).is_err());
    // A signature from the wrong key fails too.
    let wrong = t.sign(&key(3), id, &thief);
    assert!(t.g.try_claim(&id, &thief, &wrong).is_err());
    assert_eq!(t.usdc.balance(&thief), 0);
    t.g.claim(&id, &home, &sig);
}

#[test]
fn double_claim_is_refused() {
    let t = setup();
    let from = Address::generate(&t.env);
    t.mint.mint(&from, &10_000_000);
    let k = key(4);
    let id = t.send(&from, &k, 10_000_000);
    let home = Address::generate(&t.env);
    let sig = t.sign(&k, id, &home);
    t.g.claim(&id, &home, &sig);
    assert_eq!(t.g.try_claim(&id, &home, &sig), Err(Ok(err(Error::NotOpen))));
}

#[test]
fn expiry_refunds_the_sender_and_blocks_late_claims() {
    let t = setup();
    let from = Address::generate(&t.env);
    t.mint.mint(&from, &10_000_000);
    let k = key(5);
    let id = t.send(&from, &k, 10_000_000);
    assert_eq!(t.g.try_refund(&id), Err(Ok(err(Error::NotExpired))));
    t.env.ledger().set_timestamp(10_000 + 86_400);
    let home = Address::generate(&t.env);
    let sig = t.sign(&k, id, &home);
    assert_eq!(t.g.try_claim(&id, &home, &sig), Err(Ok(err(Error::Expired))));
    assert_eq!(t.g.refund(&id), 10_000_000);
    assert_eq!(t.usdc.balance(&from), 10_000_000);
    assert_eq!(t.g.try_refund(&id), Err(Ok(err(Error::NotOpen))));
}

#[test]
fn claim_keys_are_single_use_and_inputs_checked() {
    let t = setup();
    let from = Address::generate(&t.env);
    t.mint.mint(&from, &30_000_000);
    let k = key(6);
    t.send(&from, &k, 10_000_000);
    let pk = BytesN::from_array(&t.env, &k.verifying_key().to_bytes());
    let m = String::from_str(&t.env, "m");
    let h = BytesN::from_array(&t.env, &[0u8; 32]);
    assert_eq!(t.g.try_send(&from, &t.usdc.address, &1, &pk, &m, &h, &86_400), Err(Ok(err(Error::KeyReused))));
    let pk2 = BytesN::from_array(&t.env, &key(7).verifying_key().to_bytes());
    assert_eq!(t.g.try_send(&from, &t.usdc.address, &0, &pk2, &m, &h, &86_400), Err(Ok(err(Error::BadAmount))));
    assert_eq!(t.g.try_send(&from, &t.usdc.address, &1, &pk2, &m, &h, &60), Err(Ok(err(Error::BadExpiry))));
}

#[test]
fn tips_move_money_and_count_per_moment() {
    let t = setup();
    let fan = Address::generate(&t.env);
    let creator = Address::generate(&t.env);
    t.mint.mint(&fan, &10_000_000);
    let m = String::from_str(&t.env, "m_7");
    t.g.tip(&fan, &creator, &t.usdc.address, &2_000_000, &m);
    t.g.tip(&fan, &creator, &t.usdc.address, &1_000_000, &m);
    assert_eq!(t.usdc.balance(&creator), 3_000_000);
    let tot = t.g.tips(&m, &t.usdc.address);
    assert_eq!((tot.count, tot.amount), (2, 3_000_000));
    assert_eq!(t.g.try_tip(&fan, &fan, &t.usdc.address, &1, &m), Err(Ok(err(Error::SelfTip))));
}

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}
