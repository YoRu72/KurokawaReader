//! kt-android: Kurokawa Tools' Android library (docs/RUST-PORT.md §5, stages M0–M6). kt-core's rules called from
//! Java through ONE native method (src/jni.rs — the only unsafe code) and a table of named methods (src/dispatch.rs);
//! each later stage adds methods to that table, never a JNI signature. Java's side is
//! apps/tools/native/android/KtCore.java; how it all fits: ANDROID-PORT.md beside this file.

mod jni;
pub mod dispatch;
// (Stage M2: the downloader's `http.*` methods and `bytes.megaCtr`.)
mod httpcall;
// (Stage M3: the torrent director's `tdir.*` methods and `tor.choose` / `tor.onFail`.)
mod m3call;
// (Stage M4: the screen translator's `bytes.scrTrack` / `bytes.moShift` / `bytes.inpaint`, HLS, lettering's rules.)
mod m4call;
// (Stage M5: the file jobs' `fj.*`, archives' `ar.*`, the vault's `vt.*`, network storages' `rm.*`.)
mod m5call;
// (The phone's file index: `fx.*`. Its code is kt-core's own files, compiled here a second time: this crate is built
// small (Cargo.toml: opt-level «z»), kt-core fast, and built fast the index alone would put the library over its budget
// — 565 KB against 522 KB compressed, for searches that take the same time.)
mod fxcall;
use kt_core::vidjson;
#[path = "../../kt-core/src/fileindex/mod.rs"]
#[allow(dead_code, unused_imports)]
mod fileindex;
// (0.28: the app's own GIF encoder's `gif.*` and `bytes.gifFrame`.)
mod gifcall;

/// The answer as Java reads it: one status byte (0 ok, 1 error), then the payload (the method's answer, or a UTF-8
/// error message).
pub fn frame(r: Result<Vec<u8>, String>) -> Vec<u8> {
    match r {
        Ok(mut b) => {
            b.insert(0, 0u8);
            b
        }
        Err(e) => {
            let mut b = Vec::with_capacity(e.len() + 1);
            b.push(1u8);
            b.extend_from_slice(e.as_bytes());
            b
        }
    }
}

/// What a caught panic said, for the error answer.
pub fn panic_text(p: &Box<dyn std::any::Any + Send>) -> String {
    if let Some(s) = p.downcast_ref::<&str>() {
        format!("panic: {}", s)
    } else if let Some(s) = p.downcast_ref::<String>() {
        format!("panic: {}", s)
    } else {
        "panic".to_string()
    }
}
