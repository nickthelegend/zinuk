//! On-chain check of a Bluesky ownership proof (see packages/sdk/src/atproto.ts).
use crate::cbor::{find, without};
use crate::codec::{base32, base58, base64};
use crate::Error;
use alloc::vec::Vec;
use soroban_sdk::{crypto::Hash, Address, Bytes, BytesN, Env, String};

const K256_HALF_N: [u8; 32] = [
    0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x5d, 0x57, 0x6e, 0x73, 0x57,
    0xa4, 0x50, 0x1d, 0xdf, 0xe9, 0x2f, 0x46, 0x68, 0x1b, 0x20, 0xa0,
];
const P256_HALF_N: [u8; 32] = [
    0x7f, 0xff, 0xff, 0xff, 0x80, 0x00, 0x00, 0x00, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xde, 0x73, 0x7d, 0x56, 0xd3,
    0x8b, 0xcf, 0x42, 0x79, 0xdc, 0xe5, 0x61, 0x7e, 0x31, 0x92, 0xa8,
];
const CID_PREFIX: [u8; 4] = [0x01, 0x71, 0x12, 0x20];

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Curve {
    K256,
    P256,
}

pub struct Checked {
    pub rev: Vec<u8>,
}

fn to_vec(b: &Bytes) -> Vec<u8> {
    let mut v = alloc::vec![0u8; b.len() as usize];
    b.copy_into_slice(&mut v);
    v
}

fn sha(env: &Env, data: &[u8]) -> Hash<32> {
    env.crypto().sha256(&Bytes::from_slice(env, data))
}

fn cid_bytes(env: &Env, block: &[u8]) -> [u8; 36] {
    let mut c = [0u8; 36];
    c[..4].copy_from_slice(&CID_PREFIX);
    c[4..].copy_from_slice(&sha(env, block).to_array());
    c
}

/// "did:key:z..." -> (curve, 33-byte compressed key)
pub fn did_key(s: &[u8]) -> Result<(Curve, [u8; 33]), Error> {
    let rest = s.strip_prefix(b"did:key:z").ok_or(Error::BadKey)?;
    let raw = base58(rest).ok_or(Error::BadKey)?;
    let (curve, key) = match raw.as_slice() {
        [0xe7, 0x01, k @ ..] => (Curve::K256, k),
        [0x80, 0x24, k @ ..] => (Curve::P256, k),
        _ => return Err(Error::BadKey),
    };
    let key: [u8; 33] = key.try_into().map_err(|_| Error::BadKey)?;
    Ok((curve, key))
}

fn low_s(sig: &[u8; 64], half: &[u8; 32]) -> bool {
    sig[32..] <= half[..]
}

/// Verifies an ATProto/PLC signature (compact r||s, low-S) over `digest`.
/// secp256k1 uses public-key recovery (both recovery ids are tried and
/// compared to the key); P-256 needs the key's uncompressed form, which the
/// prover supplies and which is checked against the compressed key here.
pub fn verify_sig(env: &Env, curve: Curve, key: &[u8; 33], digest: &Hash<32>, sig: &[u8], p256_keys: &soroban_sdk::Vec<BytesN<65>>) -> Result<(), Error> {
    let sig: [u8; 64] = sig.try_into().map_err(|_| Error::BadSignature)?;
    let odd = match key[0] {
        0x02 => false,
        0x03 => true,
        _ => return Err(Error::BadKey),
    };
    match curve {
        Curve::K256 => {
            if !low_s(&sig, &K256_HALF_N) {
                return Err(Error::BadSignature);
            }
            let s = BytesN::from_array(env, &sig);
            for recid in 0..2u32 {
                let pk = env.crypto().secp256k1_recover(digest, &s, recid).to_array();
                if pk[1..33] == key[1..] && (pk[64] & 1 == 1) == odd {
                    return Ok(());
                }
            }
            Err(Error::BadSignature)
        }
        Curve::P256 => {
            if !low_s(&sig, &P256_HALF_N) {
                return Err(Error::BadSignature);
            }
            for u in p256_keys.iter() {
                let a = u.to_array();
                if a[0] == 0x04 && a[1..33] == key[1..] && (a[64] & 1 == 1) == odd {
                    // Traps (fails the transaction) if the signature is wrong.
                    env.crypto().secp256r1_verify(&u, digest, &BytesN::from_array(env, &sig));
                    return Ok(());
                }
            }
            Err(Error::BadKey)
        }
    }
}

fn text_field<'a>(buf: &'a [u8], k: &[u8]) -> Result<&'a [u8], Error> {
    let (mut r, _, _) = find(buf, k).map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
    r.text().map_err(|_| Error::BadCbor)
}

/// Walks the PLC log; returns the account's current atproto signing key.
pub fn check_plc(env: &Env, did: &[u8], ops: &soroban_sdk::Vec<Bytes>, signers: &soroban_sdk::Vec<u32>, p256: &soroban_sdk::Vec<BytesN<65>>) -> Result<(Curve, [u8; 33]), Error> {
    let suffix = did.strip_prefix(b"did:plc:").ok_or(Error::BadDid)?;
    if ops.is_empty() || ops.len() != signers.len() || ops.len() > 20 {
        return Err(Error::BadPlc);
    }
    let mut prev_rot: Vec<Vec<u8>> = Vec::new();
    let mut prev_cid: Vec<u8> = Vec::new();
    let mut atproto: Vec<u8> = Vec::new();
    let mut unsigned = Vec::new();
    for i in 0..ops.len() {
        let op = to_vec(&ops.get_unchecked(i));
        match text_field(&op, b"type")? {
            b"plc_operation" => {}
            // The older first entry, from Bluesky's first months: other fields,
            // not read yet, so these accounts can't claim.
            b"create" if i == 0 => return Err(Error::EarlyAccount),
            _ => return Err(Error::BadPlc),
        }
        // prev link
        let (prev_r, _, _) = find(&op, b"prev").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
        if i == 0 {
            if !prev_r.is_null() {
                return Err(Error::BadPlc);
            }
            let h = sha(env, &op).to_array();
            let enc = base32(&h);
            if enc.len() < 24 || &enc[..24] != suffix {
                return Err(Error::BadDid);
            }
        } else {
            let mut r = prev_r;
            if r.text().map_err(|_| Error::BadCbor)? != prev_cid.as_slice() {
                return Err(Error::BadPlc);
            }
        }
        // rotation keys of this op
        let (mut rr, _, _) = find(&op, b"rotationKeys").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
        let n = rr.array_len().map_err(|_| Error::BadCbor)?;
        let mut rot: Vec<Vec<u8>> = Vec::new();
        for _ in 0..n {
            rot.push(rr.text().map_err(|_| Error::BadCbor)?.to_vec());
        }
        // who signed: the genesis op signs itself; later ops are signed by the previous op's rotation keys.
        let set = if i == 0 { &rot } else { &prev_rot };
        let who = set.get(signers.get_unchecked(i) as usize).ok_or(Error::BadPlc)?;
        let (curve, key) = did_key(who)?;
        without(&op, b"sig", &mut unsigned).map_err(|_| Error::BadCbor)?;
        let sig = base64(text_field(&op, b"sig")?).ok_or(Error::BadSignature)?;
        verify_sig(env, curve, &key, &sha(env, &unsigned), &sig, p256)?;
        // atproto signing key
        let (vm, _, _) = find(&op, b"verificationMethods").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
        let vm_buf = &op[vm.i..];
        atproto = text_field(vm_buf, b"atproto")?.to_vec();
        // this op's CID as text, for the next op's prev
        let mut c = alloc::vec![b'b'];
        c.extend_from_slice(&base32(&cid_bytes(env, &op)));
        prev_cid = c;
        prev_rot = rot;
    }
    did_key(&atproto)
}

fn cmp(a: &[u8], b: &[u8]) -> core::cmp::Ordering {
    a.cmp(b)
}

/// Checks commit signature + MST path; returns the commit's rev.
pub fn check_repo(
    env: &Env,
    did: &[u8],
    key: &[u8],
    signing: (Curve, [u8; 33]),
    commit: &Bytes,
    nodes: &soroban_sdk::Vec<Bytes>,
    record: &[u8],
    p256: &soroban_sdk::Vec<BytesN<65>>,
) -> Result<Checked, Error> {
    let c = to_vec(commit);
    if text_field(&c, b"did")? != did {
        return Err(Error::BadCommit);
    }
    let (mut vr, _, _) = find(&c, b"version").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
    if vr.uint_val().map_err(|_| Error::BadCbor)? != 3 {
        return Err(Error::BadCommit);
    }
    let (mut dr, _, _) = find(&c, b"data").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
    let data = dr.cid().map_err(|_| Error::BadCbor)?.ok_or(Error::BadCommit)?.to_vec();
    let rev = text_field(&c, b"rev")?.to_vec();
    let (mut sr, _, _) = find(&c, b"sig").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
    let sig = sr.bytes().map_err(|_| Error::BadCbor)?.to_vec();
    let mut unsigned = Vec::new();
    without(&c, b"sig", &mut unsigned).map_err(|_| Error::BadCbor)?;
    verify_sig(env, signing.0, &signing.1, &sha(env, &unsigned), &sig, p256)?;

    // Merkle Search Tree walk from the root to the record.
    let mut expected = data;
    for i in 0..nodes.len() {
        let node = to_vec(&nodes.get_unchecked(i));
        if cid_bytes(env, &node)[..] != expected[..] {
            return Err(Error::BadPath);
        }
        let (mut lr, _, _) = find(&node, b"l").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
        let mut next: Option<Vec<u8>> = lr.cid().map_err(|_| Error::BadCbor)?.map(|x| x.to_vec());
        let (mut er, _, _) = find(&node, b"e").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
        let n = er.array_len().map_err(|_| Error::BadCbor)?;
        let mut prev: Vec<u8> = Vec::new();
        for _ in 0..n {
            let s = er.i;
            er.skip().map_err(|_| Error::BadCbor)?;
            let e = &node[s..er.i];
            let (mut pr, _, _) = find(e, b"p").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
            let p = pr.uint_val().map_err(|_| Error::BadCbor)? as usize;
            let (mut kr, _, _) = find(e, b"k").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
            let k = kr.bytes().map_err(|_| Error::BadCbor)?;
            if p > prev.len() {
                return Err(Error::BadCbor);
            }
            prev.truncate(p);
            prev.extend_from_slice(k);
            match cmp(&prev, key) {
                core::cmp::Ordering::Equal => {
                    let (mut v, _, _) = find(e, b"v").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
                    let v = v.cid().map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
                    if cid_bytes(env, record)[..] != v[..] {
                        return Err(Error::BadRecord);
                    }
                    if i + 1 != nodes.len() {
                        return Err(Error::BadPath);
                    }
                    return Ok(Checked { rev });
                }
                core::cmp::Ordering::Less => {
                    let (mut t, _, _) = find(e, b"t").map_err(|_| Error::BadCbor)?.ok_or(Error::BadCbor)?;
                    next = t.cid().map_err(|_| Error::BadCbor)?.map(|x| x.to_vec());
                }
                core::cmp::Ordering::Greater => break,
            }
        }
        expected = next.ok_or(Error::NotInRepo)?;
    }
    Err(Error::NotInRepo)
}

/// Whether the post's own `text` holds `zinuk:<claimant strkey>`, or `juno:` as
/// in the posts made before the new name. Only that field counts: a link card
/// carries the title and description of somebody else's web page.
pub fn names(record: &[u8], claimant: &Address) -> Result<bool, Error> {
    let (mut r, _, _) = find(record, b"text").map_err(|_| Error::BadCbor)?.ok_or(Error::NoClaimText)?;
    let text = r.text().map_err(|_| Error::BadCbor)?;
    let s: String = claimant.to_string();
    let n = s.len() as usize;
    if n == 0 || n > 69 {
        return Ok(false);
    }
    let mut who = [0u8; 69];
    s.copy_into_slice(&mut who[..n]);
    let who = &who[..n];
    let line = |tag: &[u8]| text.windows(tag.len() + n).any(|w| w[..tag.len()] == *tag && w[tag.len()..] == *who);
    Ok(line(b"zinuk:") || line(b"juno:"))
}

/// The time inside a TID, in seconds: 13 characters of base32-sortable, 53
/// bits of microseconds and 10 bits of clock id under a zero top bit. Repo
/// revs and post keys are TIDs.
pub fn tid_secs(tid: &[u8]) -> Option<u64> {
    if tid.len() != 13 {
        return None;
    }
    let mut v = 0u128;
    for c in tid {
        let d = match c {
            b'2'..=b'7' => c - b'2',
            b'a'..=b'z' => c - b'a' + 6,
            _ => return None,
        };
        v = (v << 5) | d as u128;
    }
    if v >> 63 != 0 {
        return None;
    }
    Some((v >> 10) as u64 / 1_000_000)
}
