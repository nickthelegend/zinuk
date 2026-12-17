//! WebAuthn (passkey) assertion check. Reused from Pitayon (projects/pitayon/contracts/vault/src/webauthn.rs).
//!
//! The browser signs `authenticatorData || sha256(clientDataJSON)`, and the
//! auth payload travels as the base64url `challenge` inside clientDataJSON.
use crate::{Error, WebAuthnProof};
use soroban_sdk::{crypto::Hash, Bytes, BytesN, Env};

const MAX_CLIENT_DATA: usize = 1024;
const CHALLENGE_LEN: usize = 43; // base64url(32 bytes), no padding
const CHALLENGE_KEY: &[u8] = b"\"challenge\":\"";
const TYPE_GET: &[u8] = b"\"type\":\"webauthn.get\"";
const B64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn base64url_32(input: &[u8; 32]) -> [u8; CHALLENGE_LEN] {
    let mut out = [0u8; CHALLENGE_LEN];
    let mut o = 0;
    let mut i = 0;
    while i + 3 <= 32 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | input[i + 2] as u32;
        out[o] = B64URL[(n >> 18) as usize & 63];
        out[o + 1] = B64URL[(n >> 12) as usize & 63];
        out[o + 2] = B64URL[(n >> 6) as usize & 63];
        out[o + 3] = B64URL[n as usize & 63];
        o += 4;
        i += 3;
    }
    // 32 = 30 + 2 remaining bytes -> 3 characters
    let n = ((input[30] as u32) << 16) | ((input[31] as u32) << 8);
    out[o] = B64URL[(n >> 18) as usize & 63];
    out[o + 1] = B64URL[(n >> 12) as usize & 63];
    out[o + 2] = B64URL[(n >> 6) as usize & 63];
    out
}

fn contains(hay: &[u8], needle: &[u8]) -> bool {
    if needle.len() > hay.len() {
        return false;
    }
    hay.windows(needle.len()).any(|w| w == needle)
}

pub fn verify(
    env: &Env,
    public_key: &BytesN<65>,
    payload: &Hash<32>,
    proof: &WebAuthnProof,
) -> Result<(), Error> {
    let ad = &proof.authenticator_data;
    // rpIdHash (32) + flags (1) + signCount (4)
    if ad.len() < 37 {
        return Err(Error::BadWebAuthn);
    }
    // User Presence flag must be set.
    if ad.get(32).unwrap_or(0) & 0x01 == 0 {
        return Err(Error::BadWebAuthn);
    }

    let cdj = &proof.client_data_json;
    let n = cdj.len() as usize;
    if n == 0 || n > MAX_CLIENT_DATA {
        return Err(Error::BadWebAuthn);
    }
    let mut buf = [0u8; MAX_CLIENT_DATA];
    cdj.copy_into_slice(&mut buf[..n]);
    let json = &buf[..n];

    if !contains(json, TYPE_GET) {
        return Err(Error::BadWebAuthn);
    }
    let mut needle = [0u8; 13 + CHALLENGE_LEN + 1];
    needle[..13].copy_from_slice(CHALLENGE_KEY);
    needle[13..13 + CHALLENGE_LEN].copy_from_slice(&base64url_32(&payload.to_array()));
    needle[13 + CHALLENGE_LEN] = b'"';
    if !contains(json, &needle) {
        return Err(Error::BadWebAuthn);
    }

    let mut msg = Bytes::new(env);
    msg.append(ad);
    msg.append(&env.crypto().sha256(cdj).into());
    let digest = env.crypto().sha256(&msg);
    // Traps (the auth fails) when the signature does not verify.
    env.crypto().secp256r1_verify(public_key, &digest, &proof.signature);
    Ok(())
}
