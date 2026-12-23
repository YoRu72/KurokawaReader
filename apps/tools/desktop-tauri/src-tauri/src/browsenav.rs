// Getting around in the computer's browser, without Tauri: what a page is called and what is said under it, what fits
// the words typed in the address field — the phone's KtBrowserNav.java answers the same (tests/data/navsuggest.tsv) —,
// and the pages of a tab, with those Back passes over.

/// The start page's own address: a blank page, on which the app draws it (browsehome.js).
pub const START: &str = "about:blank";
pub fn is_start(url: &str) -> bool {
    url.is_empty() || url.starts_with(START)
}

/// An address as it is read: no scheme, no «www.», no last «/».
pub fn bare(url: &str) -> String {
    let cut = |s: &str, p: &str| if s.get(..p.len()).map(|h| h.eq_ignore_ascii_case(p)).unwrap_or(false) { s[p.len()..].to_string() } else { s.to_string() };
    let mut u = cut(&cut(url.trim(), "https://"), "http://");
    u = cut(&u, "www.");
    if u.find('/') == Some(u.len().wrapping_sub(1)) {
        u.pop();
    }
    u
}
pub fn host(url: &str) -> String {
    bare(url).split(['/', '?', '#']).next().unwrap_or("").to_lowercase()
}
/// A page's name: its title; without one — or where the title is only the address — its site.
pub fn name(title: &str, url: &str) -> String {
    let t = title.trim();
    if t.is_empty() || bare(t).to_lowercase() == bare(url).to_lowercase() {
        host(url)
    } else {
        t.to_string()
    }
}
/// What is said under the name: the site, or where on the site when the name is the site already; never the same twice.
pub fn under(title: &str, url: &str) -> String {
    let h = host(url);
    if name(title, url).to_lowercase() != h {
        return h;
    }
    bare(url).get(h.len()..).unwrap_or("").to_string()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Page {
    /// tab, mark, seen.
    pub kind: &'static str,
    pub id: String,
    pub url: String,
    pub title: String,
    pub n: u64,
}
/// How well a page fits: 3 its site starts so, 2 a word of its title does, 1 the words are in it somewhere, 0 not at all.
fn fit(q: &str, url: &str, title: &str) -> u8 {
    let (b, t, h) = (bare(url).to_lowercase(), title.to_lowercase(), host(url));
    let ws: Vec<&str> = q.split_whitespace().collect();
    if ws.iter().any(|w| !b.contains(w) && !t.contains(w)) {
        return 0;
    }
    if ws.len() == 1 && (b.starts_with(q) || h.match_indices('.').any(|(i, _)| h[i + 1..].starts_with(q) && h[i + 1..].contains('.'))) {
        return 3;
    }
    let first = ws.first().copied().unwrap_or("");
    if t.match_indices(first).any(|(i, _)| t[..i].chars().last().map(|c| !c.is_alphanumeric()).unwrap_or(true)) {
        2
    } else {
        1
    }
}
/// Open tabs, then bookmarks, then what was opened before (each: the better fit, then the more used, then the newer), an address once.
pub fn suggest(typed: &str, all: &[Page], max: usize) -> Vec<Page> {
    let q = bare(typed).to_lowercase();
    let q = q.trim();
    let mut out: Vec<Page> = vec![];
    if q.is_empty() {
        return out;
    }
    let mut seen = std::collections::HashSet::new();
    for (kind, most) in [("tab", 2), ("mark", 3), ("seen", max)] {
        let mut l: Vec<(u8, &Page)> = all.iter().filter(|p| p.kind == kind).map(|p| (fit(q, &p.url, &p.title), p)).filter(|x| x.0 > 0).collect();
        l.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.n.cmp(&a.1.n)));
        let mut left = most;
        for (_, p) in l {
            // (Pages of one site with one name cannot be told apart in a list: the most used stands for them.)
            let named = format!("{}\n{}", host(&p.url), p.title);
            if left > 0 && out.len() < max && (p.title.is_empty() || !seen.contains(&named)) && seen.insert(bare(&p.url).to_lowercase()) {
                out.push(p.clone());
                left -= 1;
                seen.insert(named);
            }
        }
    }
    out
}

/// A tab's pages as they came (address, title), each with whether Back passes over it: one that went on to another by
/// itself, without a touch — a redirect, an address pushed to keep the user there —, is no place to come back to.
/// (The web views tell no list of their own pages: this one is kept from what each says as it goes.)
#[derive(Clone, Default)]
pub struct Steps {
    pages: Vec<(String, String, bool)>,
    at: usize,
    pub touched: bool,
}
const STEPS: usize = 50;
impl Steps {
    pub fn new(url: &str, title: &str) -> Steps {
        Steps { pages: vec![(url.to_string(), title.to_string(), false)], at: 0, touched: false }
    }
    pub fn url(&self) -> &str {
        self.pages.get(self.at).map(|p| p.0.as_str()).unwrap_or("")
    }
    /// The address `by` pages from here.
    pub fn at(&self, by: i64) -> String {
        self.pages.get((self.at as i64 + by).max(0) as usize).map(|p| p.0.clone()).unwrap_or_default()
    }
    /// The same pages, stood `by` further.
    pub fn from(&self, by: i64) -> Steps {
        let at = (self.at as i64 + by).clamp(0, self.pages.len().max(1) as i64 - 1) as usize;
        Steps { at, ..self.clone() }
    }
    /// Which way an address lies, and how far: behind before ahead; one not known, the page before.
    pub fn toward(&self, url: &str) -> i64 {
        let here = self.at as i64;
        let far = |i: usize| i as i64 - here;
        (0..self.at).rev().find(|i| self.pages[*i].0 == url).map(far).or_else(|| (self.at + 1..self.pages.len()).find(|i| self.pages[*i].0 == url).map(far)).unwrap_or(-1)
    }
    pub fn touch(&mut self) {
        self.touched = true;
    }
    /// A page came: `how` new (one more, those ahead gone), same (its address changed where it stands, or loaded again), or by how many it moved.
    pub fn came(&mut self, url: &str, how: Came) {
        if self.pages.is_empty() {
            *self = Steps::new(url, "");
            return;
        }
        match how {
            Came::New => {
                self.pages[self.at].2 = !self.touched;
                self.pages.truncate(self.at + 1);
                self.pages.push((url.to_string(), String::new(), false));
                if self.pages.len() > STEPS {
                    self.pages.remove(0);
                }
                self.at = self.pages.len() - 1;
            }
            Came::Same => {
                if self.pages[self.at].0 != url {
                    self.pages[self.at] = (url.to_string(), String::new(), false);
                }
            }
            // (One it knows, sought from where it stands: the web view's own way back may have passed over some itself.)
            Came::Moved(by) => {
                let near = (self.at as i64 + by).clamp(0, self.pages.len() as i64 - 1) as usize;
                let found = if self.pages[near].0 == url { Some(near) } else if by < 0 { (0..self.at).rev().find(|i| self.pages[*i].0 == url) } else { (self.at + 1..self.pages.len()).find(|i| self.pages[*i].0 == url) };
                self.at = found.unwrap_or(near);
                if found.is_none() {
                    self.pages[self.at].0 = url.to_string();
                }
            }
        }
        self.touched = false;
    }
    pub fn title(&mut self, title: &str) {
        if let Some(p) = self.pages.get_mut(self.at) {
            p.1 = title.to_string();
        }
    }
    /// By how many Back goes; None: no page left before this one.
    pub fn back(&self) -> Option<i64> {
        (0..self.at).rev().find(|i| !self.pages[*i].2).map(|i| i as i64 - self.at as i64)
    }
    pub fn forward(&self) -> Option<i64> {
        let last = self.pages.len().saturating_sub(1);
        (self.at + 1..self.pages.len()).find(|i| !self.pages[*i].2 || *i == last).map(|i| i as i64 - self.at as i64)
    }
    /// The pages behind (nearest first) or ahead, those passed over left out: by how many, address, title.
    pub fn places(&self, back: bool) -> Vec<(i64, String, String)> {
        let last = self.pages.len().saturating_sub(1);
        let one = |i: usize| (i as i64 - self.at as i64, self.pages[i].0.clone(), self.pages[i].1.clone());
        if back {
            (0..self.at).rev().filter(|i| !self.pages[*i].2).map(one).collect()
        } else {
            (self.at + 1..self.pages.len()).filter(|i| !self.pages[*i].2 || *i == last).map(one).collect()
        }
    }
}
pub enum Came {
    New,
    Same,
    Moved(i64),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suggestions_and_names_as_on_the_phone() {
        let (mut all, mut n) = (vec![], 0);
        for line in include_str!("../../../tests/data/navsuggest.tsv").lines().filter(|l| !l.starts_with('#') && !l.is_empty()) {
            let c: Vec<&str> = line.split('\t').collect();
            match c[0] {
                "P" => all.push(Page { kind: ["tab", "mark", "seen"].into_iter().find(|k| *k == c[1]).expect("kind"), id: String::new(), url: c[3].into(), title: c[4].into(), n: c[2].parse().expect("times") }),
                "Q" => {
                    n += 1;
                    let got: Vec<String> = suggest(c[1], &all, 6).iter().map(|p| format!("{}:{}", p.kind, p.url)).collect();
                    assert_eq!(got, c[2..].to_vec(), "«{}»", c[1]);
                }
                _ => {
                    n += 1;
                    assert_eq!((name(c[1], c[2]), under(c[1], c[2])), (c[3].to_string(), c[4].to_string()));
                }
            }
        }
        assert!(n > 12);
    }
    #[test]
    fn back_passes_over_what_was_not_touched() {
        let mut s = Steps::new("about:blank", "");
        s.touch();
        s.came("a", Came::New);
        assert_eq!(s.back(), Some(-1));
        s.touch();
        s.came("hop", Came::New);
        s.came("trap", Came::New);
        s.came("trap#1", Came::New);
        assert_eq!((s.back(), s.places(true).len()), (Some(-3), 2));
        s.came("a", Came::Moved(-3));
        assert_eq!((s.back(), s.forward()), (Some(-1), Some(3)));
        assert_eq!((s.from(3).back(), s.from(-1).back(), s.from(-9).forward()), (Some(-3), None, Some(1)));
        s.touch();
        s.came("b", Came::New);
        s.touch();
        s.came("b?x", Came::Same);
        s.touch();
        s.came("c", Came::New);
        assert_eq!((s.back(), s.places(true)[0].1.as_str(), s.forward()), (Some(-1), "b?x", None));
        // The web view passed over one of its own accord: the page is found by its address.
        s.came("a", Came::Moved(-1));
        assert_eq!((s.at, s.forward()), (1, Some(1)));
        for i in 0..60 {
            s.touch();
            s.came(&format!("p{}", i), Came::New);
        }
        assert_eq!((s.pages.len(), s.at, s.back()), (STEPS, STEPS - 1, Some(-1)));
    }
}
