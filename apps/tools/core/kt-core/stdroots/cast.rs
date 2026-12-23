//! The std-only test root for cast/ (rustc --test with no Cargo): the engine asks vidjson.rs for JSON
//! (`crate::vidjson`), so the two come in here as the modules they are in kt-core's lib.rs. Not part of the crate.
//! Run: rustc --edition 2021 --test stdroots/cast.rs -o /tmp/cast && /tmp/cast
#[path = "../src/vidjson.rs"]
pub mod vidjson;
#[path = "../src/cast/mod.rs"]
pub mod cast;
