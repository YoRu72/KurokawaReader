//! A torrent on librqbit that stands still, and when its transfers are begun again — for the phone's Rust engine
//! (kt-android-torrent) and the computer's streaming (stream_rqbit.rs), which both pin librqbit 8.1.1. Std only, no
//! clock (`now_ms` given); checked with `rustc --edition 2021 --test torstall.rs`.
//!
//! What librqbit 8.1.1 does wrong (its source read; each made to happen in kt-android-torrent/tests/stall.rs; 9.1.0
//! cures only the third):
//! 1. a pause while a piece's hash is being checked loses the piece: it is no longer «being fetched» (all its blocks
//!    came) and not yet «here», so the pause queues it for nobody and no later peer is asked for it — a download one
//!    piece short for ever;
//! 2. a request a peer never answers is only freed when the connection dies, and a peer that still says it is there
//!    keeps the connection alive;
//! 3. a piece whose peer dropped stays marked «being fetched», so a reader waiting for it is passed over: it comes when
//!    the download, in order, gets there;
//! 4. a peer that dropped is tried again after 10 s, then 60, 360, 2160 …, and a tracker naming it again changes nothing;
//! 5. the wanted files changed under way mark the pieces on their way as wanted again: they come twice, and one whose
//!    hash is being checked just then is counted twice — and a file counted whole is asked for no more.
//!
//! The cures, all through its public calls: every wanted piece that is not here is queued again before a paused torrent
//! goes on (1), the wanted files are changed only while it is paused (5), and a torrent that stands still is paused
//! and taken up again (2, 3, 4) — new connections to every peer, no request or waiting time kept. This file says when.

/// Nothing came for this long and no peer is connected: begin again. (librqbit itself tries a dropped peer once more
/// after 10 s; that is given its chance first.)
pub const ALONE_MS: u64 = 20_000;
/// Nothing came for this long though peers are connected: they may only be choking us, and new connections would lose
/// our place with them, so this is what other clients give a request before they take it for lost.
pub const SILENT_MS: u64 = 60_000;
/// The longest wait between two tries: what the trackers are asked at anyway.
pub const MOST_MS: u64 = 300_000;
/// A reader waited this long for a piece while others came.
pub const READER_MS: u64 = 15_000;

/// A download looked at on every poll: true when nothing at all has come for a while. Each try that brings no whole
/// piece doubles the wait, so a torrent nobody has in full is not begun again and again.
#[derive(Clone, Debug)]
pub struct Still {
    since: u64,
    fetched: u64,
    have: u64,
    tries: u32,
}

impl Still {
    pub fn new(now_ms: u64) -> Still {
        Still { since: now_ms, fetched: 0, have: 0, tries: 0 }
    }

    /// `fetched`: the bytes that came since the torrent last went on (librqbit counts from 0 each time), `have`: its
    /// whole pieces' bytes, `known`: the peers it has heard of (none: beginning again would bring none either), `live`:
    /// those connected.
    pub fn look(&mut self, now_ms: u64, fetched: u64, have: u64, known: u64, live: u64) -> bool {
        if have > self.have {
            self.tries = 0;
        }
        if fetched != self.fetched || have != self.have || known == 0 {
            self.since = now_ms;
            self.fetched = fetched;
            self.have = have;
            return false;
        }
        let first = if live > 0 { SILENT_MS } else { ALONE_MS };
        if now_ms.saturating_sub(self.since) < (first << self.tries.min(8)).min(MOST_MS) {
            return false;
        }
        self.since = now_ms;
        self.tries += 1;
        true
    }
}

/// A read that waits for its piece, looked at about every second: true when the piece was passed over — asked for
/// before all others, and still not among the many that came since.
#[derive(Clone, Debug)]
pub struct Reader {
    since: u64,
    last: u64,
    came: u64,
    wait: u64,
}

impl Reader {
    pub fn new(now_ms: u64, fetched: u64) -> Reader {
        Reader { since: now_ms, last: fetched, came: 0, wait: READER_MS }
    }

    /// `live`: the peers connected. With several of them librqbit gives a piece that takes 10 times a peer's usual to
    /// another peer by itself, which is given its chance (new connections cost more); a single peer gets no such help.
    pub fn look(&mut self, now_ms: u64, fetched: u64, live: u64, piece_len: u64) -> bool {
        if fetched < self.last {
            // (Begun again meanwhile, by the download's own watch or another reader: this one waits anew.)
            self.since = now_ms;
            self.came = 0;
            self.last = 0;
        }
        self.came += fetched - self.last;
        self.last = fetched;
        let many = if live > 1 { 12 * live } else { 2 };
        if now_ms.saturating_sub(self.since) < self.wait || self.came <= many.saturating_mul(piece_len) {
            return false;
        }
        self.since = now_ms;
        self.came = 0;
        self.wait = (self.wait * 2).min(MOST_MS);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The seconds at which a download that stands still from second 0 on is begun again.
    fn tries(live: u64) -> Vec<u64> {
        let mut s = Still::new(0);
        s.look(0, 9_900, 0, 1, live);
        (1..1_000).filter(|t| s.look(t * 1_000, 9_900, 0, 1, live)).collect()
    }

    #[test]
    fn a_download_that_stands_still() {
        assert_eq!(tries(0), [20, 60, 140, 300, 600, 900]);
        assert_eq!(tries(2), [60, 180, 420, 720]);
        // (Bytes keep coming: never.)
        let mut s = Still::new(0);
        assert!((1..1_000).all(|t| !s.look(t * 1_000, 100 * t, 0, 1, 1)));
    }

    #[test]
    fn only_a_whole_piece_makes_the_wait_short_again() {
        let mut s = Still::new(0);
        s.look(0, 50, 0, 1, 0);
        assert!(s.look(20_000, 50, 0, 1, 0));
        // (Begun again: librqbit counts from 0, which is a change; bytes but no whole piece keep the longer wait …)
        assert!(!s.look(21_000, 0, 0, 1, 0));
        assert!(!s.look(22_000, 80, 0, 1, 0));
        assert!(!s.look(61_000, 80, 0, 1, 0));
        // (… a whole piece does not.)
        assert!(!s.look(61_500, 99, 64, 1, 0));
        assert!(!s.look(81_000, 99, 64, 1, 0));
        assert!(s.look(81_500, 99, 64, 1, 0));
    }

    #[test]
    fn nobody_known_is_not_begun_again() {
        let mut s = Still::new(0);
        assert!((1..1_000).all(|t| !s.look(t * 1_000, 0, 0, 0, 0)));
        assert!(!s.look(1_005_000, 0, 0, 2, 0));
        assert!(s.look(1_019_000, 0, 0, 2, 0));
    }

    #[test]
    fn a_reader_passed_over() {
        const P: u64 = 1 << 20;
        // (A slow swarm: the piece itself is what comes — no beginning again, however long.)
        let mut r = Reader::new(0, 500);
        assert!((1..100).all(|t| !r.look(t * 1_000, 500 + t * 10_000, 1, P)));
        // (Others come and it does not: after 15 s, then 30.)
        let mut r = Reader::new(0, 0);
        let at: Vec<u64> = (1..60).filter(|t| r.look(t * 1_000, t * P, 1, P)).collect();
        assert_eq!(at, [15, 45]);
        // (Four peers, a piece a second between them: librqbit's own help would come within 40 s.)
        let mut r = Reader::new(0, 0);
        assert_eq!((1..60).find(|t| r.look(t * 1_000, t * P, 4, P)), Some(49));
        // (Begun again meanwhile by another watch: 15 s from there.)
        let mut r = Reader::new(0, 10 * P);
        assert!(!r.look(14_000, 20 * P, 1, P));
        assert!(!r.look(15_000, 0, 1, P));
        assert!(!r.look(29_000, 3 * P, 1, P));
        assert!(r.look(30_000, 3 * P, 1, P));
    }
}
