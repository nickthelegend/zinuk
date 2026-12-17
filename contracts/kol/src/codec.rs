//! Text codecs ATProto identifiers use: base32 (CIDs, did:plc), base58btc
//! (did:key) and base64url (PLC signatures).
use alloc::vec::Vec;

const B32: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";

/// RFC 4648 base32, lowercase, no padding.
pub fn base32(input: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity((input.len() * 8 + 4) / 5);
    let mut buf: u32 = 0;
    let mut bits = 0;
    for &b in input {
        buf = (buf << 8) | b as u32;
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(B32[((buf >> bits) & 31) as usize]);
        }
    }
    if bits > 0 {
        out.push(B32[((buf << (5 - bits)) & 31) as usize]);
    }
    out
}

const B58: &[u8; 58] = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

pub fn base58(input: &[u8]) -> Option<Vec<u8>> {
    let mut out: Vec<u8> = Vec::new();
    for &c in input {
        let mut carry = B58.iter().position(|&x| x == c)? as u32;
        for o in out.iter_mut().rev() {
            carry += (*o as u32) * 58;
            *o = (carry & 0xff) as u8;
            carry >>= 8;
        }
        while carry > 0 {
            out.insert(0, (carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    let zeros = input.iter().take_while(|&&c| c == b'1').count();
    let mut full = Vec::with_capacity(zeros + out.len());
    full.resize(zeros, 0);
    full.extend_from_slice(&out);
    Some(full)
}

fn b64(c: u8) -> Option<u32> {
    Some(match c {
        b'A'..=b'Z' => c - b'A',
        b'a'..=b'z' => c - b'a' + 26,
        b'0'..=b'9' => c - b'0' + 52,
        b'-' | b'+' => 62,
        b'_' | b'/' => 63,
        _ => return None,
    } as u32)
}

/// base64url (or standard) without padding.
pub fn base64(input: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits = 0;
    for &c in input {
        if c == b'=' {
            break;
        }
        buf = (buf << 6) | b64(c)?;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codecs_round_known_vectors() {
        assert_eq!(base32(b"foobar"), b"mzxw6ytboi".to_vec());
        assert_eq!(base64(b"Zm9vYmFy").unwrap(), b"foobar".to_vec());
        assert_eq!(base58(b"2NEpo7TZRRrLZSi2U").unwrap(), b"Hello World!".to_vec());
        assert_eq!(base58(b"11").unwrap(), [0u8, 0].to_vec());
        assert!(base58(b"0OIl").is_none());
    }
}
