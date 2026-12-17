//! Passkey account tests with real P-256 signatures (p256 crate) over real
//! WebAuthn-shaped authenticatorData / clientDataJSON.
extern crate std;

use super::*;
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature as EcSig, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{testutils::BytesN as _, Bytes, BytesN, Env, IntoVal, Vec};

fn key(n: u8) -> (SigningKey, BytesN<65>, Env) {
    let env = Env::default();
    let sk = SigningKey::from_bytes(&[n; 32].into()).unwrap();
    let pk = sk.verifying_key().to_encoded_point(false);
    let pk = BytesN::from_array(&env, &pk.as_bytes().try_into().unwrap());
    (sk, pk, env)
}

fn assertion(env: &Env, sk: &SigningKey, pk: &BytesN<65>, payload: &[u8; 32], flags: u8) -> Signature {
    let mut ad = std::vec![0u8; 37];
    ad[32] = flags;
    let arr = webauthn::base64url_32(payload);
    let challenge = std::str::from_utf8(&arr).unwrap();
    let cdj = std::format!("{{\"type\":\"webauthn.get\",\"challenge\":\"{challenge}\",\"origin\":\"https://juno.test\"}}");
    let mut h = Sha256::new();
    h.update(&ad);
    h.update(Sha256::digest(cdj.as_bytes()));
    let digest = h.finalize();
    let sig: EcSig = sk.sign_prehash(&digest).unwrap();
    let sig = sig.normalize_s().unwrap_or(sig);
    Signature {
        key: pk.clone(),
        proof: WebAuthnProof {
            authenticator_data: Bytes::from_slice(env, &ad),
            client_data_json: Bytes::from_slice(env, cdj.as_bytes()),
            signature: BytesN::from_array(env, &sig.to_bytes().into()),
        },
    }
}

#[test]
fn passkey_signature_authorizes() {
    let (sk, pk, env) = key(3);
    let id = env.register(Account, (pk.clone(),));
    let payload = BytesN::<32>::random(&env);
    let sig = assertion(&env, &sk, &pk, &payload.to_array(), 0x05);
    let r = env.try_invoke_contract_check_auth::<Error>(&id, &payload, sig.into_val(&env), &Vec::new(&env));
    assert!(r.is_ok());
}

#[test]
fn wrong_payload_or_unknown_key_or_no_presence_fails() {
    let (sk, pk, env) = key(4);
    let id = env.register(Account, (pk.clone(),));
    let payload = BytesN::<32>::random(&env);
    let other = BytesN::<32>::random(&env);
    // Signed for a different payload: the challenge check fails.
    let sig = assertion(&env, &sk, &pk, &other.to_array(), 0x05);
    assert!(env.try_invoke_contract_check_auth::<Error>(&id, &payload, sig.into_val(&env), &Vec::new(&env)).is_err());
    // A key the account doesn't know.
    let (sk2, pk2, _) = key(5);
    let pk2 = BytesN::from_array(&env, &pk2.to_array());
    let sig = assertion(&env, &sk2, &pk2, &payload.to_array(), 0x05);
    assert_eq!(
        env.try_invoke_contract_check_auth::<Error>(&id, &payload, sig.into_val(&env), &Vec::new(&env)),
        Err(Ok(Error::UnknownKey))
    );
    // User-presence flag missing.
    let sig = assertion(&env, &sk, &pk, &payload.to_array(), 0x00);
    assert_eq!(
        env.try_invoke_contract_check_auth::<Error>(&id, &payload, sig.into_val(&env), &Vec::new(&env)),
        Err(Ok(Error::BadWebAuthn))
    );
}

#[test]
fn keys_can_be_added_but_never_all_removed() {
    let (_sk, pk, env) = key(6);
    env.mock_all_auths();
    let id = env.register(Account, (pk.clone(),));
    let c = AccountClient::new(&env, &id);
    assert_eq!(c.try_remove_key(&pk), Err(Ok(Error::LastKey)));
    let (_s2, pk2, _) = key(7);
    let pk2 = BytesN::from_array(&env, &pk2.to_array());
    c.add_key(&pk2);
    assert_eq!(c.keys().len(), 2);
    c.remove_key(&pk);
    assert_eq!(c.keys().len(), 1);
}
