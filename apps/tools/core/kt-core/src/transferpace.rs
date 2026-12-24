// How fast a file job goes and how long it still takes, from its progress reports: the speed over the last few seconds,
// the time left over a longer stretch (a calmer number), both told anew at most once a second so the line can be read.
// Pure: moments come in as seconds. KtPace.java is the phone's twin (the same table of moments in both tests). Std only:
// `rustc --edition 2021 --test src/transferpace.rs`.
//
// The moving average (a window whose start is interpolated between two close reports, a silence that counts as a stop)
// is adapted from RustyFiles' crates/rf-core/src/transfer.rs (SpeedMeter, eta_secs):
//   MIT License — Copyright (c) 2026 Özer Güzel (gelenmedya)
use std::collections::VecDeque;

/// How far back the speed looks: one small file landing in the disk's cache does not make it jump, and a real change
/// shows within seconds.
pub const SPEED_SECS: f64 = 5.0;
/// How far back the time left looks.
pub const LEFT_SECS: f64 = 20.0;
/// No rate before the reports span this long.
const MIN_SPAN: f64 = 0.75;
/// No report for this long: the job stands still.
const STALL: f64 = 1.5;
/// A time left past this is no estimate.
const MAX_LEFT: f64 = 100.0 * 3600.0;
/// Reports closer than this are one (a job may report every file).
const CLOSE: f64 = 0.1;

#[derive(Debug, Clone, Default)]
pub struct Pace {
    /// (seconds, bytes done), oldest first; one at or before the window's start is kept, as its base.
    samples: VecDeque<(f64, u64)>,
    told: Option<(f64, Option<u64>, Option<u64>)>,
}

impl Pace {
    /// A report: `done` bytes at `t`. A counter that goes back is a new stretch, a clock that goes back is not heard.
    pub fn push(&mut self, t: f64, done: u64) {
        if let Some(&(lt, ld)) = self.samples.back() {
            if t < lt {
                return;
            }
            if done < ld {
                self.rest();
            }
        }
        let n = self.samples.len();
        if n >= 2 && t - self.samples[n - 2].0 < CLOSE {
            self.samples[n - 1] = (t, done);
        } else {
            self.samples.push_back((t, done));
        }
        while self.samples.len() >= 2 && self.samples[1].0 <= t - LEFT_SECS {
            self.samples.pop_front();
        }
    }

    /// The job waited (a question to the reader): the time spent is not the disk's.
    pub fn rest(&mut self) {
        self.samples.clear();
        self.told = None;
    }

    /// Bytes a second over the last `window` seconds up to `now`; None while there is too little to go on, 0 once the
    /// reports have stopped.
    pub fn rate(&self, now: f64, window: f64) -> Option<f64> {
        let &(end_t, end_d) = self.samples.back()?;
        let cut = now - window;
        let at = self.samples.partition_point(|s| s.0 <= cut);
        let (base_t, base_d) = if at == 0 {
            *self.samples.front()?
        } else {
            let (t0, d0) = self.samples[at - 1];
            let d = match self.samples.get(at) {
                Some(&(t1, d1)) if t1 - t0 <= STALL => d0 + ((d1 - d0) as f64 * (cut - t0) / (t1 - t0)) as u64,
                _ => d0,
            };
            (cut, d)
        };
        let moved = end_d.saturating_sub(base_d) as f64;
        if now - end_t >= STALL {
            return Some(if base_t >= end_t { 0.0 } else { moved / (now - base_t).max(MIN_SPAN) });
        }
        let span = now.max(end_t) - base_t;
        if end_t <= base_t || span < MIN_SPAN {
            return None;
        }
        Some(moved / span)
    }

    /// Seconds still to go for `rest` bytes; None when it cannot be said.
    pub fn left(&self, now: f64, rest: u64) -> Option<f64> {
        let r = self.rate(now, LEFT_SECS)?;
        if rest == 0 || r <= 0.0 {
            return None;
        }
        let s = rest as f64 / r;
        (s <= MAX_LEFT).then_some(s)
    }

    /// The report taken in, and what is shown with it: bytes a second and seconds left, the same for a second.
    pub fn tell(&mut self, t: f64, done: u64, total: u64) -> (Option<u64>, Option<u64>) {
        self.push(t, done);
        if let Some((at, s, l)) = self.told {
            if t - at < 1.0 && s.is_some() {
                return (s, l);
            }
        }
        let speed = self.rate(t, SPEED_SECS).filter(|r| *r >= 1.0).map(|r| r.round() as u64);
        let left = speed.and_then(|_| self.left(t, total.saturating_sub(done))).map(|s| s.ceil() as u64);
        self.told = Some((t, speed, left));
        (speed, left)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MB: u64 = 1_000_000;

    #[test]
    fn a_steady_copy_has_its_speed_and_its_time_left() {
        let mut p = Pace::default();
        assert_eq!(p.tell(0.0, 0, 100 * MB), (None, None), "one report says nothing");
        assert_eq!(p.tell(0.2, 2 * MB, 100 * MB), (None, None), "nor do two close ones");
        for i in 2..=50u64 {
            p.tell(i as f64 * 0.2, i * 2 * MB, 100 * MB);
        }
        assert_eq!(p.rate(10.0, SPEED_SECS).map(|r| r.round()), Some(10_000_000.0));
        let mut q = Pace::default();
        for i in 0..=25u64 {
            q.push(i as f64 * 0.2, i * 2 * MB);
        }
        assert_eq!(q.left(5.0, 50 * MB).map(|s| s.round()), Some(5.0));
    }

    #[test]
    fn what_is_told_stands_for_a_second() {
        let mut p = Pace::default();
        let (mut said, mut last) = (0, (None, None));
        for i in 0..=50u64 {
            // (Fast and slow pieces in turn: the number told must not run with them.)
            let now = p.tell(i as f64 * 0.2, i * MB + (i % 3) * 200_000, 1000 * MB);
            if now != last {
                said += 1;
                last = now;
            }
        }
        assert!(said <= 11, "told anew {} times in ten seconds", said);
        assert!(last.0.is_some() && last.1.is_some());
    }

    #[test]
    fn a_silence_is_a_stop_and_a_question_is_not() {
        let mut p = Pace::default();
        for i in 0..=20u64 {
            p.push(i as f64 * 0.2, i * 2 * MB);
        }
        assert!(p.rate(30.0, SPEED_SECS) == Some(0.0), "nothing for 26 seconds");
        assert_eq!(p.left(60.0, MB), None);
        p.rest();
        p.push(100.0, 40 * MB);
        assert_eq!(p.rate(100.0, SPEED_SECS), None, "the wait is not in it");
        p.push(101.0, 50 * MB);
        assert_eq!(p.rate(101.0, SPEED_SECS), Some(10_000_000.0));
    }

    #[test]
    fn a_counter_that_starts_again_and_a_clock_that_goes_back() {
        let mut p = Pace::default();
        p.push(0.0, 0);
        p.push(5.0, 50 * MB);
        p.push(4.0, 60 * MB);
        assert_eq!(p.rate(5.0, SPEED_SECS), Some(10_000_000.0));
        p.push(6.0, 0);
        assert_eq!(p.rate(6.0, SPEED_SECS), None);
        assert_eq!(p.tell(7.0, MB, 0), (Some(MB), None), "no total, no time left");
    }
}
