//! A minimal DAG-CBOR reader: just enough to read ATProto commits, MST nodes
//! and PLC operations. Definite lengths only (DAG-CBOR forbids indefinite).

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bad;

pub struct R<'a> {
    pub b: &'a [u8],
    pub i: usize,
}

impl<'a> R<'a> {
    pub fn new(b: &'a [u8]) -> Self {
        R { b, i: 0 }
    }

    fn byte(&mut self) -> Result<u8, Bad> {
        let v = *self.b.get(self.i).ok_or(Bad)?;
        self.i += 1;
        Ok(v)
    }

    fn uint(&mut self, n: usize) -> Result<u64, Bad> {
        let mut v = 0u64;
        for _ in 0..n {
            v = (v << 8) | self.byte()? as u64;
        }
        Ok(v)
    }

    /// (major type, argument). Floats come back as major 7 with their bits.
    pub fn head(&mut self) -> Result<(u8, u64), Bad> {
        let ib = self.byte()?;
        let major = ib >> 5;
        let info = ib & 0x1f;
        let arg = match info {
            0..=23 => info as u64,
            24 => self.uint(1)?,
            25 => self.uint(2)?,
            26 => self.uint(4)?,
            27 => self.uint(8)?,
            _ => return Err(Bad),
        };
        Ok((major, arg))
    }

    pub fn peek(&self) -> Result<u8, Bad> {
        self.b.get(self.i).copied().ok_or(Bad)
    }

    fn take(&mut self, n: u64) -> Result<&'a [u8], Bad> {
        let n = n as usize;
        let end = self.i.checked_add(n).ok_or(Bad)?;
        let s = self.b.get(self.i..end).ok_or(Bad)?;
        self.i = end;
        Ok(s)
    }

    pub fn skip(&mut self) -> Result<(), Bad> {
        let (m, a) = self.head()?;
        match m {
            0 | 1 | 7 => Ok(()),
            2 | 3 => self.take(a).map(|_| ()),
            4 => {
                for _ in 0..a {
                    self.skip()?;
                }
                Ok(())
            }
            5 => {
                for _ in 0..a * 2 {
                    self.skip()?;
                }
                Ok(())
            }
            6 => self.skip(),
            _ => Err(Bad),
        }
    }

    pub fn text(&mut self) -> Result<&'a [u8], Bad> {
        match self.head()? {
            (3, n) => self.take(n),
            _ => Err(Bad),
        }
    }

    pub fn bytes(&mut self) -> Result<&'a [u8], Bad> {
        match self.head()? {
            (2, n) => self.take(n),
            _ => Err(Bad),
        }
    }

    pub fn uint_val(&mut self) -> Result<u64, Bad> {
        match self.head()? {
            (0, n) => Ok(n),
            _ => Err(Bad),
        }
    }

    pub fn is_null(&self) -> bool {
        self.peek() == Ok(0xf6)
    }

    /// A CID link (tag 42, bytes 0x00 || cid) or null.
    pub fn cid(&mut self) -> Result<Option<&'a [u8]>, Bad> {
        if self.is_null() {
            self.i += 1;
            return Ok(None);
        }
        match self.head()? {
            (6, 42) => {
                let b = self.bytes()?;
                if b.first() != Some(&0) {
                    return Err(Bad);
                }
                Ok(Some(&b[1..]))
            }
            _ => Err(Bad),
        }
    }

    pub fn map_len(&mut self) -> Result<u64, Bad> {
        match self.head()? {
            (5, n) => Ok(n),
            _ => Err(Bad),
        }
    }

    pub fn array_len(&mut self) -> Result<u64, Bad> {
        match self.head()? {
            (4, n) => Ok(n),
            _ => Err(Bad),
        }
    }
}

/// Position of the value stored under `key` in a top-level map, as a reader
/// positioned at it. Also returns (entry start, entry end) for removal.
pub fn find<'a>(buf: &'a [u8], key: &[u8]) -> Result<Option<(R<'a>, usize, usize)>, Bad> {
    let mut r = R::new(buf);
    let n = r.map_len()?;
    for _ in 0..n {
        let start = r.i;
        let k = r.text()?;
        let vstart = r.i;
        r.skip()?;
        if k == key {
            return Ok(Some((R { b: buf, i: vstart }, start, r.i)));
        }
    }
    Ok(None)
}

/// The encoding of a small map with one entry removed (DAG-CBOR is canonical,
/// so removing `sig` from a signed object gives exactly the bytes that were
/// signed). Only maps of fewer than 24 entries (one-byte header) are allowed.
pub fn without(buf: &[u8], key: &[u8], out: &mut alloc::vec::Vec<u8>) -> Result<(), Bad> {
    let hdr = *buf.first().ok_or(Bad)?;
    if hdr & 0xe0 != 0xa0 || hdr & 0x1f >= 24 || hdr & 0x1f == 0 {
        return Err(Bad);
    }
    let (_, s, e) = find(buf, key)?.ok_or(Bad)?;
    out.clear();
    out.push(hdr - 1);
    out.extend_from_slice(&buf[1..s]);
    out.extend_from_slice(&buf[e..]);
    Ok(())
}
