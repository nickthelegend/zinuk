//! ATProto identities made in the test, signed for real: a PLC log, a one-node
//! repo and its commit, built to the did:plc and repository specs like
//! packages/sdk/src/atproto-testrepo.ts.
extern crate std;

use super::{Proof, T};
use k256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{testutils::Address as _, Address, Bytes, String as SStr, Vec as SVec};
use std::{format, string::String, vec, vec::Vec};

type B = Vec<u8>;

fn head(major: u8, n: usize) -> B {
    match n {
        0..=23 => vec![major << 5 | n as u8],
        24..=255 => vec![major << 5 | 24, n as u8],
        _ => vec![major << 5 | 25, (n >> 8) as u8, n as u8],
    }
}
fn text(s: &str) -> B {
    [head(3, s.len()), s.as_bytes().to_vec()].concat()
}
fn bytes(b: &[u8]) -> B {
    [head(2, b.len()), b.to_vec()].concat()
}
fn arr(x: Vec<B>) -> B {
    [head(4, x.len()), x.concat()].concat()
}
fn map(x: Vec<(&str, B)>) -> B {
    let mut v = head(5, x.len());
    for (k, i) in x {
        v.extend(text(k));
        v.extend(i);
    }
    v
}
const NULL: u8 = 0xf6;
fn sha(b: &[u8]) -> [u8; 32] {
    Sha256::digest(b).into()
}
fn cid(b: &[u8]) -> B {
    [&[0x01, 0x71, 0x12, 0x20][..], &sha(b)].concat()
}
fn link(b: &[u8]) -> B {
    [vec![0xd8, 0x2a], bytes(&[vec![0], cid(b)].concat())].concat()
}
/// Reads `bits` at a time, highest first, as letters of `abc`.
fn letters(b: &[u8], bits: u32, abc: &[u8]) -> String {
    let (mut o, mut buf, mut n) = (String::new(), 0u32, 0);
    for x in b {
        buf = (buf & 0xffff) << 8 | *x as u32;
        n += 8;
        while n >= bits {
            n -= bits;
            o.push(abc[(buf >> n) as usize & ((1 << bits) - 1)] as char);
        }
    }
    if n > 0 {
        o.push(abc[(buf << (bits - n)) as usize & ((1 << bits) - 1)] as char);
    }
    o
}
fn base32(b: &[u8]) -> String {
    letters(b, 5, b"abcdefghijklmnopqrstuvwxyz234567")
}
fn b64(b: &[u8]) -> String {
    letters(b, 6, b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
}
fn base58(b: &[u8]) -> String {
    let mut d: Vec<u32> = vec![];
    for x in b {
        let mut c = *x as u32;
        for y in d.iter_mut() {
            c += *y << 8;
            *y = c % 58;
            c /= 58;
        }
        while c > 0 {
            d.push(c % 58);
            c /= 58;
        }
    }
    d.iter().rev().map(|i| b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[*i as usize] as char).collect()
}
fn did_key(k: &SigningKey) -> String {
    format!("did:key:z{}", base58(&[&[0xe7, 0x01], k.verifying_key().to_encoded_point(true).as_bytes()].concat()))
}
fn sign(k: &SigningKey, m: &[u8]) -> B {
    let s: Signature = k.sign_prehash(&sha(m)).unwrap();
    s.normalize_s().unwrap_or(s).to_bytes().to_vec()
}

fn op(rot: &SigningKey, signing: &SigningKey, prev: Option<&[u8]>) -> B {
    let body = |sig: Option<String>| {
        let mut f = vec![];
        if let Some(s) = sig {
            f.push(("sig", text(&s)));
        }
        f.push(("prev", prev.map_or(vec![NULL], |p| text(&format!("b{}", base32(&cid(p)))))));
        f.push(("type", text("plc_operation")));
        f.push(("rotationKeys", arr(vec![text(&did_key(rot))])));
        f.push(("verificationMethods", map(vec![("atproto", text(&did_key(signing)))])));
        map(f)
    };
    body(Some(b64(&sign(rot, &body(None)))))
}

/// The older first entry: the signing key is one of the two rotation keys.
fn create(recovery: &SigningKey, signing: &SigningKey) -> B {
    let body = |sig: Option<String>| {
        let mut f = vec![];
        if let Some(s) = sig {
            f.push(("sig", text(&s)));
        }
        f.push(("prev", vec![NULL]));
        f.push(("type", text("create")));
        f.push(("handle", text("early.example")));
        f.push(("service", text("https://pds.example")));
        f.push(("signingKey", text(&did_key(signing))));
        f.push(("recoveryKey", text(&did_key(recovery))));
        map(f)
    };
    body(Some(b64(&sign(signing, &body(None)))))
}

pub struct Identity {
    rot: SigningKey,
    signing: SigningKey,
    genesis: B,
    pub did: String,
}

impl Identity {
    pub fn new() -> Self {
        let key = |n| SigningKey::from_slice(&[n; 32]).unwrap();
        let (rot, signing) = (key(0x11), key(0x22));
        let genesis = op(&rot, &signing, None);
        let did = format!("did:plc:{}", &base32(&sha(&genesis))[..24]);
        Identity { rot, signing, genesis, did }
    }

    /// An account whose log starts with "create".
    pub fn early() -> Self {
        let mut id = Identity::new();
        id.genesis = create(&id.rot, &id.signing);
        id.did = format!("did:plc:{}", &base32(&sha(&id.genesis))[..24]);
        id
    }

    /// The log entry that replaces the signing key.
    pub fn replace_key(&self, n: u8) -> B {
        op(&self.rot, &SigningKey::from_slice(&[n; 32]).unwrap(), Some(&self.genesis))
    }

    /// Proof that `key` is one of `posts` (sorted by key) in the commit `rev`.
    pub fn proof(&self, t: &T, key: &str, rev: &str, posts: &[(&str, &B)]) -> Proof {
        let entries = posts.iter().map(|(k, r)| map(vec![("k", bytes(k.as_bytes())), ("p", head(0, 0)), ("t", vec![NULL]), ("v", link(r))]));
        let node = map(vec![("e", arr(entries.collect())), ("l", vec![NULL])]);
        let body = |sig: Option<B>| {
            let mut f = vec![("did", text(&self.did)), ("rev", text(rev))];
            if let Some(s) = sig {
                f.push(("sig", bytes(&s)));
            }
            f.extend([("data", link(&node)), ("prev", vec![NULL]), ("version", head(0, 3))]);
            map(f)
        };
        let commit = body(Some(sign(&self.signing, &body(None))));
        let e = &t.env;
        let b = |x: &[u8]| Bytes::from_slice(e, x);
        Proof {
            key: SStr::from_str(e, key),
            ops: SVec::from_array(e, [b(&self.genesis)]),
            op_signers: SVec::from_array(e, [0]),
            commit: b(&commit),
            nodes: SVec::from_array(e, [b(&node)]),
            record: b(posts.iter().find(|(k, _)| *k == key).unwrap().1),
            p256_keys: SVec::new(e),
        }
    }
}

/// A post, with the description of a link card if there is one.
pub fn post(words: &str, card: Option<&str>) -> B {
    let mut f = vec![("text", text(words)), ("$type", text("app.bsky.feed.post"))];
    if let Some(d) = card {
        let page = map(vec![("uri", text("https://ponds.example/")), ("title", text("Ten quiet ponds")), ("description", text(d))]);
        f.push(("embed", map(vec![("$type", text("app.bsky.embed.external")), ("external", page)])));
    }
    f.push(("createdAt", text("2026-12-20T12:00:00.000Z")));
    map(f)
}

pub fn line(word: &str, a: &Address) -> String {
    format!("{word}:{}", a.to_string())
}

/// An identity already bound to a fresh address: (did, address).
pub fn bound(t: &T) -> (SStr, Address) {
    let id = Identity::new();
    let me = Address::generate(&t.env);
    let p = post(&line("zinuk", &me), None);
    let key = "app.bsky.feed.post/3mzjunoclaim2";
    let did = SStr::from_str(&t.env, &id.did);
    t.kol.bind(&did, &me, &id.proof(t, key, "3mzjunoclaim2", &[(key, &p)]));
    (did, me)
}
