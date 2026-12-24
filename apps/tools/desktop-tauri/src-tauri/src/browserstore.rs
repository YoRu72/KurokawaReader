// What the in-app browser keeps (`<app data>/browser.json`), the computer's KtBrowserStore.java and KtBrowserBook.java:
// the choices for sites (allow, block), the ad list's switch, the book — bookmarks and their folders, history, the tabs
// closed last, a few choices; `change` does to it what KtBrowserBook.apply does (tests/data/navbook.json, run on both) —,
// the tabs open when it was left, the words and colours the page gave it. The page reads and changes the first three
// through kt_browser_data, in the shape `op` answers (src/browserData.ts).
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};

use crate::{browsenav, popguard};

const HISTORY: usize = 1000;
const CLOSED: usize = 25;

/// By their own sites' names; the first is the one until another is chosen (KtBrowserBook.ENGINES: the same).
pub const ENGINES: [(&str, &str); 6] = [
    ("duckduckgo.com", "https://duckduckgo.com/?q="),
    ("google.com", "https://www.google.com/search?q="),
    ("bing.com", "https://www.bing.com/search?q="),
    ("search.brave.com", "https://search.brave.com/search?q="),
    ("startpage.com", "https://www.startpage.com/sp/search?query="),
    ("ecosia.org", "https://www.ecosia.org/search?q="),
];

pub struct Store {
    path: Option<PathBuf>,
    v: Value,
    /// When a page's title told again was last written down: one that changes all the time is not written each time.
    again: Option<Instant>,
}

static STORE: Mutex<Option<Store>> = Mutex::new(None);

fn blank() -> Value {
    json!({ "rules": {}, "adblock": true, "bookmarks": [], "folders": [], "history": [], "closed": [], "prefs": {}, "tabs": [], "tab": 0, "dress": {} })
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
        Store { path, v, again: None }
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
    pub fn count(&self, k: &str) -> usize {
        self.v[k].as_array().map(|a| a.len()).unwrap_or(0)
    }
    pub fn marked(&self, url: &str) -> bool {
        self.v["bookmarks"].as_array().map(|a| a.iter().any(|x| x["url"].as_str() == Some(url))).unwrap_or(false)
    }
    pub fn mark(&mut self, url: &str, title: &str, on: bool) {
        self.change(&json!({ "op": if on { "mark" } else { "unmark" }, "url": url, "title": title }), 0);
    }
    fn rows(&self, k: &str) -> Vec<Value> {
        self.list(k).into_iter().filter(|x| !x["url"].as_str().unwrap_or("").is_empty()).collect()
    }
    fn new_folder(&mut self, name: &str) {
        let known = self.v["folders"].as_array().map(|a| a.iter().any(|x| x.as_str() == Some(name))).unwrap_or(false);
        if !name.is_empty() && !known {
            if let Some(a) = self.v["folders"].as_array_mut() {
                a.push(json!(name));
            }
        }
    }
    /// One change to the book, written down. An op not known here changes nothing.
    pub fn change(&mut self, o: &Value, now: u64) {
        let s = |k: &str| o[k].as_str().unwrap_or("").to_string();
        let at = |l: &[Value], u: &str| l.iter().position(|x| x["url"].as_str() == Some(u));
        // (A title kept only where it says more than the address.)
        let title = |t: &str, url: &str| if browsenav::bare(t).to_lowercase() == browsenav::bare(url).to_lowercase() { String::new() } else { t.trim().to_string() };
        let put_folder = |x: &mut Value, f: &str| {
            if let Some(m) = x.as_object_mut() {
                if f.is_empty() {
                    m.remove("folder");
                } else {
                    m.insert("folder".into(), json!(f));
                }
            }
        };
        let (url, mut folder) = (s("url"), s("folder"));
        match o["op"].as_str().unwrap_or("") {
            // (A page kept: at the top; `at`: where it stood before it was taken off.)
            "mark" if !url.is_empty() => {
                let mut l = self.rows("bookmarks");
                l.retain(|x| x["url"].as_str() != Some(url.as_str()));
                let mut x = json!({ "url": url, "title": title(&s("title"), &url) });
                put_folder(&mut x, &folder);
                self.new_folder(&folder);
                l.insert((o["at"].as_u64().unwrap_or(0) as usize).min(l.len()), x);
                self.v["bookmarks"] = json!(l);
            }
            "unmark" => {
                let mut l = self.rows("bookmarks");
                l.retain(|x| x["url"].as_str() != Some(url.as_str()));
                self.v["bookmarks"] = json!(l);
            }
            // (Its name, its address, its folder changed where it stands.)
            "editMark" => {
                let mut l = self.rows("bookmarks");
                if at(&l, &url).is_none() {
                    return;
                }
                let to = if s("to").is_empty() { url.clone() } else { s("to") };
                if to != url {
                    l.retain(|x| x["url"].as_str() != Some(to.as_str()));
                }
                if let Some(i) = at(&l, &url) {
                    let t = o["title"].as_str().map(String::from).unwrap_or_else(|| l[i]["title"].as_str().unwrap_or("").to_string());
                    l[i]["title"] = json!(title(&t, &to));
                    l[i]["url"] = json!(to);
                    if o.get("folder").is_some() {
                        put_folder(&mut l[i], &folder);
                        self.new_folder(&folder);
                    }
                }
                self.v["bookmarks"] = json!(l);
            }
            // (Dragged: before another one, taking its folder; before none, to the end of `folder`.)
            "moveMark" => {
                let mut l = self.rows("bookmarks");
                let before = s("before");
                let Some(i) = at(&l, &url) else { return };
                if before == url {
                    return;
                }
                let mut x = l.remove(i);
                let next = at(&l, &before);
                if let Some(n) = next {
                    folder = l[n]["folder"].as_str().unwrap_or("").to_string();
                }
                put_folder(&mut x, &folder);
                self.new_folder(&folder);
                l.insert(next.unwrap_or(l.len()), x);
                self.v["bookmarks"] = json!(l);
            }
            "addFolder" => self.new_folder(s("name").trim()),
            "renameFolder" => {
                let to = s("name").trim().to_string();
                let mut f: Vec<String> = self.list("folders").iter().filter_map(|x| x.as_str().map(String::from)).collect();
                let Some(i) = f.iter().position(|x| *x == folder) else { return };
                if to.is_empty() || to == folder {
                    return;
                }
                if f.contains(&to) {
                    f.remove(i);
                } else {
                    f[i] = to.clone();
                }
                self.v["folders"] = json!(f);
                let mut l = self.rows("bookmarks");
                l.iter_mut().filter(|x| x["folder"].as_str() == Some(folder.as_str())).for_each(|x| put_folder(x, &to));
                self.v["bookmarks"] = json!(l);
            }
            // (A folder taken away: what was in it stays, in none.)
            "dropFolder" => {
                self.v["folders"] = json!(self.list("folders").into_iter().filter(|x| x.as_str() != Some(folder.as_str())).collect::<Vec<_>>());
                let mut l = self.rows("bookmarks");
                l.iter_mut().filter(|x| x["folder"].as_str() == Some(folder.as_str())).for_each(|x| put_folder(x, ""));
                self.v["bookmarks"] = json!(l);
            }
            "visited" if !url.is_empty() => {
                let mut l = self.rows("history");
                let (mut n, mut t) = (0, title(&s("title"), &url));
                l.retain(|x| {
                    let same = x["url"].as_str() == Some(url.as_str());
                    if same {
                        n = x["n"].as_u64().unwrap_or(1).max(1);
                        if t.is_empty() {
                            t = x["title"].as_str().unwrap_or("").to_string();
                        }
                    }
                    !same
                });
                // (The same page told twice — its title a moment after it —: one visit.)
                let n = if o["again"].as_bool().unwrap_or(false) { n.max(1) } else { n + 1 };
                l.insert(0, json!({ "url": url, "title": t, "at": now, "n": n }));
                l.truncate(HISTORY);
                self.v["history"] = json!(l);
            }
            "forget" => {
                let mut l = self.rows("history");
                l.retain(|x| x["url"].as_str() != Some(url.as_str()));
                self.v["history"] = json!(l);
            }
            "forgetSite" => {
                let site = popguard::site_of(&s("site").to_lowercase());
                if site.is_empty() {
                    return;
                }
                let mut l = self.rows("history");
                l.retain(|x| popguard::site_of(&popguard::host_of(x["url"].as_str().unwrap_or(""))) != site);
                self.v["history"] = json!(l);
            }
            "clearHistory" => self.v["history"] = json!([]),
            // (Put back: what is there by now stays, the rest among it by its time.)
            "putHistory" => {
                let mut l = self.rows("history");
                for x in o["list"].as_array().into_iter().flatten() {
                    let u = x["url"].as_str().unwrap_or("");
                    if !u.is_empty() && at(&l, u).is_none() {
                        l.push(x.clone());
                    }
                }
                l.sort_by_key(|x| std::cmp::Reverse(x["at"].as_u64().unwrap_or(0)));
                l.truncate(HISTORY);
                self.v["history"] = json!(l);
            }
            "closed" => {
                if o["tab"]["url"].as_str().unwrap_or("").is_empty() {
                    return;
                }
                let mut l = self.rows("closed");
                l.insert(0, o["tab"].clone());
                l.truncate(CLOSED);
                self.v["closed"] = json!(l);
            }
            "reopened" => {
                let mut l = self.rows("closed");
                let i = o["i"].as_u64().unwrap_or(0) as usize;
                if i < l.len() {
                    l.remove(i);
                }
                self.v["closed"] = json!(l);
            }
            "clearClosed" => self.v["closed"] = json!([]),
            "pref" => {
                let k = s("key");
                if ["engine", "bottom", "zoom"].contains(&k.as_str()) {
                    self.v["prefs"][&k] = o["value"].clone();
                }
            }
            _ => return,
        }
        if o["op"] == "visited" && o["again"].as_bool().unwrap_or(false) {
            if self.again.map(|t| t.elapsed() < Duration::from_secs(20)).unwrap_or(false) {
                return;
            }
            self.again = Some(Instant::now());
        }
        self.save();
    }
    /// The search engine chosen, by its site's name: that and its address, the words to come last.
    pub fn engine(&self) -> (&'static str, &'static str) {
        let id = self.v["prefs"]["engine"].as_str().unwrap_or("");
        *ENGINES.iter().find(|e| e.0 == id).unwrap_or(&ENGINES[0])
    }
    pub fn prefs(&self) -> Value {
        self.v["prefs"].clone()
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
    /// The page's door: { op: state | rule | adblock, or one of `change`'s } → everything it may show, after.
    pub fn op(&mut self, o: &Value) -> Value {
        let s = |k: &str| o[k].as_str().unwrap_or("").to_string();
        match o["op"].as_str().unwrap_or("state") {
            "rule" => self.set_rule(&s("site"), &s("rule")),
            "adblock" => self.set_adblock(o["on"].as_bool().unwrap_or(true)),
            "state" => {}
            _ => self.change(o, 0),
        }
        let empty = Map::new();
        let mut sites: Vec<(&String, &Value)> = self.v["rules"].as_object().unwrap_or(&empty).iter().collect();
        sites.sort_by(|a, b| a.0.cmp(b.0));
        json!({
            "sites": sites.iter().map(|(k, r)| json!({ "site": k, "rule": r })).collect::<Vec<_>>(),
            "adblock": self.adblock(), "bookmarks": self.v["bookmarks"], "folders": self.v["folders"], "history": self.v["history"], "prefs": self.v["prefs"],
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
        s.v["history"] = json!((0..HISTORY + 5).rev().map(|i| json!({ "url": format!("https://a.example/{}", i), "title": "", "at": i, "n": 1 })).collect::<Vec<_>>());
        s.change(&json!({ "op": "visited", "url": "https://a.example/9", "title": "again" }), 1);
        let r = Store::open(Some(p.clone())).op(&json!({}));
        let _ = std::fs::remove_file(&p);
        assert_eq!(r["sites"], json!([{ "site": "ads.example", "rule": "block" }, { "site": "shop.example", "rule": "allow" }]));
        assert_eq!(r["history"].as_array().map(|a| a.len()), Some(HISTORY));
        assert_eq!(r["history"][0]["title"], "again");
        assert_eq!((r["bookmarks"][0]["title"].as_str(), r["adblock"].as_bool()), (Some("A"), Some(true)));
        assert_eq!(s.op(&json!({ "op": "clearHistory" }))["history"], json!([]));
    }
    /// The phone's own table.
    #[test]
    fn the_book_as_the_phone_keeps_it() {
        let cases: Value = serde_json::from_str(include_str!("../../../tests/data/navbook.json")).expect("the table");
        for c in cases.as_array().expect("cases") {
            let mut s = Store::open(None);
            for o in c["ops"].as_array().expect("ops") {
                s.change(o, 1000);
            }
            for (k, want) in c["want"].as_object().expect("want") {
                assert_eq!(&s.v[k], want, "{}", c["name"]);
            }
        }
        let mut s = Store::open(None);
        for i in 0..30 {
            s.change(&json!({ "op": "closed", "tab": { "url": format!("https://a.example/{}", i) } }), 1);
        }
        assert_eq!((s.list("closed").len(), s.list("closed")[0]["url"].as_str()), (CLOSED, Some("https://a.example/29")));
        s.change(&json!({ "op": "pref", "key": "engine", "value": "bing.com" }), 1);
        assert_eq!(s.engine().0, "bing.com");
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
