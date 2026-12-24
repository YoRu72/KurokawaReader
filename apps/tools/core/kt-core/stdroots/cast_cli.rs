//! A command-line front for the casting engine, built from the std-only modules (no Cargo), so tests/castengine.cjs can
//! drive it against its fake televisions. Not part of the crate.
//! One JSON line in — {"m":"cast.find","a":{…}} — one out: {"r":…} or {"e":"…"}. Ends with its input.
#[path = "../src/vidjson.rs"]
pub mod vidjson;
#[path = "../src/cast/mod.rs"]
pub mod cast;

use std::io::{BufRead, Write};
use vidjson::J;

fn main() {
    for l in std::io::stdin().lock().lines().map_while(Result::ok) {
        let j = vidjson::parse(&l).unwrap_or(J::Null);
        let r = cast::call(j.get("m").and_then(|x| x.as_str()).unwrap_or(""), j.get("a").unwrap_or(&J::Null));
        let o = match r {
            Ok(r) => J::Obj(vec![("r".into(), r)]),
            Err(e) => J::Obj(vec![("e".into(), J::s(&e))]),
        };
        println!("{}", o.to_json());
        let _ = std::io::stdout().flush();
    }
}
