//! Tools 0.28: the app's own GIF encoder on the phone (kt-core's gifenc.rs — the one the PC shell uses). ffmpeg is a
//! separate program whose raw frames Java reads from its pipe (KtGifRun.java), so the encoder is a session here, by a
//! number (`h`): `gif.open` creates the file, `bytes.gifFrame` takes one whole RGBA frame, `gif.finish` ends the file
//! and says what was written, `gif.cancel` drops the session and removes the file. A session is taken out of the table
//! while it works, so one GIF never waits for another's frame. No unsafe code.

use crate::dispatch::{boolean, int, num, opt_int, string};
use kt_core::gifenc::{GifFile, Options, Quality};
use kt_core::vidjson::{self, J};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, OnceLock};

struct Run {
    g: GifFile,
    out: PathBuf,
}
struct Table {
    next: i64,
    s: HashMap<i64, Run>,
}
fn table() -> MutexGuard<'static, Table> {
    static T: OnceLock<Mutex<Table>> = OnceLock::new();
    // (Poisoned only by a panic between two whole steps: the table itself is sound.)
    T.get_or_init(|| Mutex::new(Table { next: 1, s: HashMap::new() })).lock().unwrap_or_else(|e| e.into_inner())
}
fn take(h: i64) -> Result<Run, String> {
    table().s.remove(&h).ok_or_else(|| "no such GIF".to_string())
}
fn obj(v: Vec<(&str, J)>) -> J {
    J::Obj(v.into_iter().map(|(k, x)| (k.to_string(), x)).collect())
}
fn side(a: &J, k: &str) -> Result<u16, String> {
    let n = int(a, k)?;
    if !(1..=4096).contains(&n) {
        return Err(format!("args: «{}» out of range", k));
    }
    Ok(n as u16)
}
fn pct(a: &J, k: &str) -> Result<Option<u8>, String> {
    Ok(opt_int(a, k)?.map(|n| n.clamp(0, 100) as u8))
}

pub fn call(m: &str, a: &J) -> Result<J, String> {
    match m {
        // { out, w, h, fpsMilli (frames per 1000 s), quality, motion|null, lossy|null, fast, loop (0 for ever, -1 once, n more) } → h
        "gif.open" => {
            let out = PathBuf::from(string(a, "out")?);
            let (w, h) = (side(a, "w")?, side(a, "h")?);
            let fps = int(a, "fpsMilli")?;
            if !(1..=100_000).contains(&fps) {
                return Err("args: «fpsMilli» out of range".into());
            }
            let opt = Options {
                quality: Quality::parse(&string(a, "quality")?),
                loops: match int(a, "loop")? {
                    n if n < 0 => None,
                    n => Some(n.min(65535) as u16),
                },
                motion: pct(a, "motion")?,
                lossy: pct(a, "lossy")?,
                fast: boolean(a, "fast")?,
            };
            let g = GifFile::create(&out, w, h, fps as f64 / 1000.0, opt).map_err(|e| format!("write: {}", e))?;
            let mut t = table();
            let id = t.next;
            t.next += 1;
            t.s.insert(id, Run { g, out });
            Ok(num(id))
        }
        // { h } → { framesIn, frames, bytes, palettes }
        "gif.finish" => {
            let r = take(int(a, "h")?)?;
            let out = r.out;
            match r.g.finish() {
                Ok(st) => Ok(obj(vec![("framesIn", num(st.frames_in as i64)), ("frames", num(st.frames_out as i64)), ("bytes", num(st.bytes as i64)), ("palettes", num(st.local_palettes as i64))])),
                Err(e) => {
                    let _ = std::fs::remove_file(&out);
                    Err(format!("write: {}", e))
                }
            }
        }
        // { h } → whether it was open
        "gif.cancel" => match take(int(a, "h")?) {
            Ok(r) => {
                drop(r.g);
                let _ = std::fs::remove_file(&r.out);
                Ok(J::Bool(true))
            }
            Err(_) => Ok(J::Bool(false)),
        },
        _ => Err(format!("no such method: {}", m)),
    }
}

/// `bytes.gifFrame` { h } + one RGBA frame → nothing. A frame that cannot be written ends the session (its file removed).
pub fn frame(args: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    let a = vidjson::parse(std::str::from_utf8(args).map_err(|_| "args: not UTF-8".to_string())?)?;
    let h = int(&a, "h")?;
    let mut r = take(h)?;
    match r.g.push(data) {
        Ok(_) => {
            table().s.insert(h, r);
            Ok(Vec::new())
        }
        Err(e) => {
            let out = r.out.clone();
            drop(r);
            let _ = std::fs::remove_file(&out);
            Err(format!("write: {}", e))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(s: &str) -> J {
        vidjson::parse(s).unwrap()
    }
    fn file(n: &str) -> PathBuf {
        std::env::temp_dir().join(format!("kt-gifcall-{}-{}.gif", std::process::id(), n))
    }
    fn open(p: &std::path::Path, more: &str) -> Result<J, String> {
        call("gif.open", &args(&format!(r#"{{"out":{:?},"w":8,"h":4,"fpsMilli":10000,"quality":"best","fast":false,"loop":0{}}}"#, p.to_string_lossy(), more)))
    }
    fn h(j: J) -> i64 {
        int(&obj(vec![("h", j)]), "h").unwrap()
    }

    #[test]
    fn a_gif_made_frame_by_frame() {
        let p = file("a");
        let id = h(open(&p, r#","motion":100,"lossy":0"#).unwrap());
        for k in 0..3u8 {
            let f: Vec<u8> = (0..8 * 4).flat_map(|_| [k * 100, 20, 200, 255]).collect();
            frame(format!(r#"{{"h":{}}}"#, id).as_bytes(), &f).unwrap();
        }
        let r = call("gif.finish", &args(&format!(r#"{{"h":{}}}"#, id))).unwrap();
        assert_eq!((int(&r, "framesIn").unwrap(), int(&r, "frames").unwrap()), (3, 3));
        let b = std::fs::read(&p).unwrap();
        assert_eq!(int(&r, "bytes").unwrap() as usize, b.len());
        assert!(b.starts_with(b"GIF89a") && b.ends_with(&[0x3B]) && b.windows(11).any(|w| w == b"NETSCAPE2.0"));
        assert!(call("gif.finish", &args(&format!(r#"{{"h":{}}}"#, id))).is_err(), "a finished one is gone");
        let _ = std::fs::remove_file(&p);
    }

    #[test]
    fn cancelled_or_broken_leaves_no_file() {
        let p = file("b");
        let id = h(open(&p, "").unwrap());
        assert!(p.exists());
        assert!(matches!(call("gif.cancel", &args(&format!(r#"{{"h":{}}}"#, id))).unwrap(), J::Bool(true)));
        assert!(!p.exists());
        assert!(matches!(call("gif.cancel", &args(&format!(r#"{{"h":{}}}"#, id))).unwrap(), J::Bool(false)));
        // (A part of a frame is refused, and nothing half made is left.)
        let id = h(open(&p, "").unwrap());
        assert!(frame(format!(r#"{{"h":{}}}"#, id).as_bytes(), &[0; 7]).is_err());
        assert!(!p.exists());
    }

    #[test]
    fn refuses_what_it_cannot_make() {
        assert!(call("gif.open", &args(r#"{"out":"/tmp/x.gif","w":0,"h":4,"fpsMilli":10000,"quality":"best","fast":false,"loop":0}"#)).is_err());
        assert!(call("gif.open", &args(r#"{"out":"/no/such/folder/x.gif","w":8,"h":4,"fpsMilli":10000,"quality":"best","fast":false,"loop":0}"#)).unwrap_err().starts_with("write:"));
    }
}
