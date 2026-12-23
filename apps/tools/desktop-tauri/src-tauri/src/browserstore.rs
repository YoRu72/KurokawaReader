// What the in-app browser keeps (`<app data>/browser.json`), the computer's KtBrowserStore.java: the choices for sites
// (allow, block), the ad list's switch, bookmarks, history (the newest HISTORY pages), the tabs open when it was left,
// the words and colours the page gave it. The page reads and changes the first four through kt_browser_data, in the
// shape `op` answers (src/browserData.ts).
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use serde_json::{json, Map, Value};

use crate::popguard;

const HISTORY: usize = 400;

pub struct Store {
    path: Option<PathBuf>,
    v: Value,
}

static STORE: Mutex<Option<Store>> = Mutex::new(None);

fn blank() -> Value {
    json!({ "rules": {}, "adblock": true, "bookmarks": [], "history": [], "tabs": [], "tab": 0, "dress": {} })
}

impl Store {
    pub fn open(path: Option<PathBuf>) -> Store {
        let mut v = blank();
        let read = path.as_ref().and_then(|p| std::fs::read(p).ok()).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        if let Some(Value::Object(m)) = read {
            for (k, x) in m {
                if v.get(&k).map(|d| std::mem::discriminant(d) == std::mem::discriminant(&x)).unwrap_or(false) {
                    v[k] = x;
                }
            }
        }
        Store { path, v }
    }
    /// Written whole beside itself, then put in its place.
    fn save(&self) {
        if let Some(p) = &self.path {
            let tmp = p.with_extension("json.part");
            if let Some(d) = p.parent() {
                let _ = std::fs::create_dir_all(d);
            }
            if std::fs::write(&tmp, self.v.to_string()).is_ok() {
                let _ = std::fs::rename(&tmp, p);
            }
        }
    }
    pub fn rule(&self, site: &str) -> String {
        self.v["rules"].get(site).and_then(|x| x.as_str()).unwrap_or("ask").to_string()
    }
    pub fn set_rule(&mut self, site: &str, rule: &str) {
        let host = site.trim().to_lowercase();
        let host = if host.contains("://") { popguard::host_of(&host) } else { host.split(['/', '?', '#', ':']).next().unwrap_or("").to_string() };
        let s = popguard::site_of(&host);
        if s.is_empty() {
            return;
        }
        if let Some(m) = self.v["rules"].as_object_mut() {
            if rule == "allow" || rule == "block" {
                m.insert(s, json!(rule));
            } else {
                m.remove(&s);
            }
        }
        self.save();
    }
    pub fn adblock(&self) -> bool {
        self.v["adblock"].as_bool().unwrap_or(true)
    }
    pub fn set_adblock(&mut self, on: bool) {
        self.v["adblock"] = json!(on);
        self.save();
    }
    pub fn list(&self, k: &str) -> Vec<Value> {
        self.v[k].as_array().cloned().unwrap_or_default()
    }
    fn without(&self, k: &str, url: &str) -> Vec<Value> {
        self.list(k).into_iter().filter(|x| x["url"].as_str() != Some(url)).collect()
    }
    pub fn marked(&self, url: &str) -> bool {
        self.v["bookmarks"].as_array().map(|a| a.iter().any(|x| x["url"].as_str() == Some(url))).unwrap_or(false)
    }
    pub fn mark(&mut self, url: &str, title: &str, on: bool) {
        let mut l = self.without("bookmarks", url);
        if on {
            l.insert(0, json!({ "url": url, "title": if title.is_empty() { url } else { title } }));
        }
        self.v["bookmarks"] = json!(l);
        self.save();
    }
    pub fn visited(&mut self, url: &str, title: &str, at: u64) {
        let mut l = self.without("history", url);
        l.insert(0, json!({ "url": url, "title": if title.is_empty() { url } else { title }, "at": at }));
        l.truncate(HISTORY);
        self.v["history"] = json!(l);
        self.save();
    }
    pub fn forget(&mut self, url: &str) {
        self.v["history"] = json!(self.without("history", url));
        self.save();
    }
    pub fn clear_history(&mut self) {
        self.v["history"] = json!([]);
        self.save();
    }
    pub fn keep_tabs(&mut self, tabs: Vec<Value>, active: usize) {
        self.v["tabs"] = json!(tabs);
        self.v["tab"] = json!(active);
        self.save();
    }
    pub fn active_tab(&self) -> usize {
        self.v["tab"].as_u64().unwrap_or(0) as usize
    }
    pub fn dress(&self) -> Value {
        self.v["dress"].clone()
    }
    pub fn keep_dress(&mut self, words: &Value, look: &Value) {
        if words.is_object() {
            self.v["dress"] = json!({ "words": words, "look": if look.is_object() { look.clone() } else { json!({}) } });
            self.save();
        }
    }
    /// The page's door: { op: state | rule | adblock | unmark | clearHistory } → everything it may show, after.
    pub fn op(&mut self, o: &Value) -> Value {
        let s = |k: &str| o[k].as_str().unwrap_or("").to_string();
        match o["op"].as_str().unwrap_or("state") {
            "rule" => self.set_rule(&s("site"), &s("rule")),
            "adblock" => self.set_adblock(o["on"].as_bool().unwrap_or(true)),
            "unmark" => self.mark(&s("url"), "", false),
            "clearHistory" => self.clear_history(),
            _ => {}
        }
        let empty = Map::new();
        let mut sites: Vec<(&String, &Value)> = self.v["rules"].as_object().unwrap_or(&empty).iter().collect();
        sites.sort_by(|a, b| a.0.cmp(b.0));
        json!({
            "sites": sites.iter().map(|(k, r)| json!({ "site": k, "rule": r })).collect::<Vec<_>>(),
            "adblock": self.adblock(), "bookmarks": self.v["bookmarks"], "history": self.v["history"],
        })
    }
}

/// The one store of this run, read at its first use.
pub fn with<T>(path: impl FnOnce() -> Option<PathBuf>, f: impl FnOnce(&mut Store) -> T) -> T {
    let mut g: MutexGuard<'_, Option<Store>> = match STORE.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    f(g.get_or_insert_with(|| Store::open(path())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_and_reads_back() {
        let p = std::env::temp_dir().join(format!("kt-browserstore-{}.json", std::process::id()));
        let mut s = Store::open(Some(p.clone()));
        s.set_rule("https://www.Shop.example/x", "allow");
        s.set_rule("ads.example:8080", "block");
        s.set_rule("gone.example", "block");
        s.set_rule("gone.example", "ask");
        s.mark("https://a.example/", "A", true);
        for i in 0..HISTORY + 5 {
            s.visited(&format!("https://a.example/{}", i), "", i as u64);
        }
        s.visited("https://a.example/9", "again", 1);
        let r = Store::open(Some(p.clone())).op(&json!({}));
        let _ = std::fs::remove_file(&p);
        assert_eq!(r["sites"], json!([{ "site": "ads.example", "rule": "block" }, { "site": "shop.example", "rule": "allow" }]));
        assert_eq!(r["history"].as_array().map(|a| a.len()), Some(HISTORY));
        assert_eq!(r["history"][0]["title"], "again");
        assert_eq!((r["bookmarks"][0]["title"].as_str(), r["adblock"].as_bool()), (Some("A"), Some(true)));
        assert_eq!(s.op(&json!({ "op": "clearHistory" }))["history"], json!([]));
    }
    #[test]
    fn a_broken_file_is_a_blank_one() {
        let p = std::env::temp_dir().join(format!("kt-browserstore-bad-{}.json", std::process::id()));
        let _ = std::fs::write(&p, "{\"rules\":5,\"history\":[{\"url\":\"https://a.example/\"}],\"x\":1}");
        let s = Store::open(Some(p.clone()));
        let _ = std::fs::remove_file(&p);
        assert_eq!((s.rule("a.example").as_str(), s.list("history").len()), ("ask", 1));
    }
}
