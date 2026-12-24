// The rules of «Share over Wi-Fi» without a socket (wifisend.rs has those): what an address asks for, the page filled in,
// the names of what is sent and of what comes back, and the ZIP written while it is sent. The twin of the phone's
// KtShareServer.java: tests/wifisend.cjs runs both on the same cases and compares the ZIP's records byte for byte.
// The idea of one page with Play, Download, «Download all» and sending back is REX Player's web share (Apache-2.0,
// feature/webshare); nothing of it is copied.
//
// Safety, by construction: a file is named only by its number in the list the app made, never by a path; every name on
// the page is escaped and put in once (what a file's name holds is never read as a mark of the page); a name that comes
// from the other device loses its folders before anything else looks at it.
use kt_core::archsafe as names;

use crate::lanlogic::{ct_eq, esc_html, pct_decode, pct_encode};

/// A share nobody asks anything of for this long ends by itself.
pub const IDLE_STOP_SECS: u64 = 30 * 60;
/// The most files of one share (a folder's are counted one by one).
pub const FILES_MAX: usize = 5000;
/// Room left on the disk when a file is taken in.
pub const KEEP_FREE: u64 = 64 << 20;

/// What a request asks for.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Route {
    /// Not under the key, or broken: 404, not counted.
    NotFound,
    /// The key alone, its last slash forgotten: sent on to the page.
    Slash,
    Page,
    /// The file of this number, to keep.
    File(usize),
    /// The same, to show in the browser.
    View(usize),
    /// All of them in one ZIP.
    Zip,
    /// What the open page asks now and then: may it send, how many files are there.
    State,
    /// A file sent back (POST).
    Upload,
    /// Under the key, but nothing there: 404.
    Missing,
}

/// /<key>/ → the page; d/<n>/<name>, v/<n>/<name> → file n; z/<name> → the ZIP; s → the state; u → a file sent back.
/// The key is compared in constant time; the query is ignored; «..», «//» and a backslash are refused anywhere.
pub fn route(target: &str, key: &str, count: usize) -> Route {
    let path = match pct_decode(target.split(['?', '#']).next().unwrap_or("")) {
        Some(p) => p,
        None => return Route::NotFound,
    };
    let rest = match path.strip_prefix('/') {
        Some(r) => r,
        None => return Route::NotFound,
    };
    let (k, after) = match rest.find('/') {
        Some(i) => (&rest[..i], Some(&rest[i + 1..])),
        None => (rest, None),
    };
    if key.is_empty() || !ct_eq(k.as_bytes(), key.as_bytes()) {
        return Route::NotFound;
    }
    let after = match after {
        Some(a) => a,
        None => return Route::Slash,
    };
    if after.is_empty() || after == "index.html" {
        return Route::Page;
    }
    if after.split('/').any(|s| s == ".." || s == ".") || after.contains("//") || after.contains('\\') {
        return Route::Missing;
    }
    let seg: Vec<&str> = after.split('/').collect();
    match (seg[0], seg.len()) {
        ("s", 1) => Route::State,
        ("u", 1) => Route::Upload,
        ("z", 2) => Route::Zip,
        ("d" | "v", n) if n >= 3 => {
            let i = seg[1];
            if i.is_empty() || i.len() > 6 || !i.bytes().all(|c| c.is_ascii_digit()) {
                return Route::Missing;
            }
            match i.parse::<usize>() {
                Ok(i) if i < count => {
                    if seg[0] == "d" {
                        Route::File(i)
                    } else {
                        Route::View(i)
                    }
                }
                _ => Route::Missing,
            }
        }
        _ => Route::Missing,
    }
}

/// A value of the address's query.
pub fn query(target: &str, name: &str) -> Option<String> {
    let q = target.split_once('?')?.1.split('#').next().unwrap_or("");
    q.split('&').find_map(|kv| kv.split_once('=').filter(|(k, _)| *k == name).and_then(|(_, v)| pct_decode(&v.replace('+', " "))))
}

/// What a browser shows by itself: «play» (sound and video), «open» (a picture), or nothing.
pub fn shown_as(name: &str) -> &'static str {
    match ext(name).as_str() {
        "mp4" | "m4v" | "webm" | "mp3" | "m4a" => "play",
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif" => "open",
        _ => "",
    }
}
/// The type of a file shown in the browser.
pub fn shown_type(name: &str) -> &'static str {
    match ext(name).as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}
fn ext(name: &str) -> String {
    let base = name.rsplit('/').next().unwrap_or("");
    match base.rfind('.') {
        Some(i) if i > 0 => base[i + 1..].to_ascii_lowercase(),
        _ => String::new(),
    }
}

/* ---------- the page ---------- */

/// A size in the page's own units (B, KB, MB, GB, TB, in the app's language), as the app writes them.
pub fn size_text(n: u64, units: &[String]) -> String {
    let unit = |i: usize| units.get(i).map(|s| s.as_str()).unwrap_or(["B", "KB", "MB", "GB", "TB"][i]).to_string();
    if n < 1024 {
        return format!("{} {}", n, unit(0));
    }
    let (mut v, mut i) = (n as f64 / 1024.0, 1);
    while v >= 1024.0 && i < 4 {
        v /= 1024.0;
        i += 1;
    }
    if v < 10.0 {
        format!("{:.1} {}", v, unit(i))
    } else {
        format!("{:.0} {}", v, unit(i))
    }
}

/// «a<!--x-->b<!--/x-->c» → (a, b, c).
fn cut<'a>(t: &'a str, mark: &str) -> Option<(&'a str, &'a str, &'a str)> {
    let (open, shut) = (format!("<!--{}-->", mark), format!("<!--/{}-->", mark));
    let a = t.find(&open)?;
    let from = a + open.len();
    let b = from + t[from..].find(&shut)?;
    Some((&t[..a], &t[from..b], &t[b + shut.len()..]))
}
/// The parts of `t` between a pair of marks left out unless kept.
fn part(t: &str, mark: &str, keep: bool) -> String {
    let mut out = String::new();
    let mut rest = t;
    while let Some((a, b, c)) = cut(rest, mark) {
        out.push_str(a);
        if keep {
            out.push_str(b);
        }
        rest = c;
    }
    out + rest
}
/// Every {{name}} replaced once; what is put in is not read again.
fn fill(t: &str, vals: &[(&str, &str)]) -> String {
    let mut out = String::with_capacity(t.len() + 64);
    let mut rest = t;
    while let Some(i) = rest.find("{{") {
        out.push_str(&rest[..i]);
        let after = &rest[i + 2..];
        match after.find("}}") {
            Some(j) => {
                out.push_str(vals.iter().find(|(k, _)| *k == &after[..j]).map(|(_, v)| *v).unwrap_or(""));
                rest = &after[j + 2..];
            }
            None => {
                rest = after;
            }
        }
    }
    out + rest
}

/// The page when the app gave none (the self-test).
pub const PLAIN: &str = "<!doctype html><meta charset=utf-8><title>Kurokawa Tools</title><!--row--><p><a href='{{get}}'>{{name}}</a> {{size}}</p><!--/row-->";

/// The page of the app (wifiPage.ts) with these files (name with its folder, size) in it. The marks: «row» once per
/// file, in it «dir», «play», «open»; «many» with more than one file; {{count}}, {{total}}, {{up}} (1 or 0), {{zip}}.
pub fn page(tpl: &str, files: &[(String, u64)], units: &[String], upload: bool) -> String {
    let t = part(tpl, "many", files.len() > 1);
    let total = size_text(files.iter().map(|f| f.1).sum(), units);
    let (count, zip) = (files.len().to_string(), format!("z/{}", esc_html(&pct_encode(&zip_name(files)))));
    let whole = [("count", count.as_str()), ("total", total.as_str()), ("up", if upload { "1" } else { "0" }), ("zip", zip.as_str())];
    let (head, row, tail) = match cut(&t, "row") {
        Some(x) => x,
        None => return fill(&t, &whole),
    };
    let mut out = fill(head, &whole);
    for (i, (label, size)) in files.iter().enumerate() {
        let (dir, name) = label.rsplit_once('/').unwrap_or(("", label));
        let kind = shown_as(name);
        let r = part(&part(&part(row, "dir", !dir.is_empty()), "play", kind == "play"), "open", kind == "open");
        // (esc_html after pct_encode: an apostrophe is left as it is in an address.)
        let (n, end) = (i.to_string(), esc_html(&pct_encode(name)));
        out.push_str(&fill(&r, &[("i", &n), ("name", &esc_html(name)), ("dir", &esc_html(dir)), ("size", &size_text(*size, units)), ("get", &format!("d/{}/{}", i, end)), ("view", &format!("v/{}/{}", i, end))]));
    }
    out.push_str(&fill(tail, &whole));
    out
}

/* ---------- names ---------- */

fn windows() -> &'static names::Platform {
    names::platform("windows").unwrap_or(&names::PLATFORMS[0])
}
/// One part of a name that every system can hold (the app's one name table, for Windows, the strictest).
fn plain(part: &str) -> String {
    let v = names::name_rule(part, windows());
    if v.action == "refuse" || v.out.is_empty() {
        "file".to_string()
    } else {
        v.out
    }
}
/// The name a file sent back is kept under: its folders cut off («..\\a», «/etc/x»), no dot in front, none of the
/// characters that turn the reading direction (a name that shows another ending than it has).
pub fn kept_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let base: String = base.chars().filter(|c| !names::BIDI.contains(&(*c as u32)) && *c != '\0').collect();
    let name = plain(base.trim().trim_start_matches('.').trim());
    // (239 bytes: what Linux's or a phone's file system holds, with room for a number and the ending while it is written.)
    if name.len() <= 239 {
        return name;
    }
    names::cut_name(&name, 239, false).trim_end_matches(['.', ' ']).to_string()
}
/// «a.mkv» → «a (2).mkv».
pub fn numbered(name: &str, n: usize) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 => format!("{} ({}){}", &name[..i], n, &name[i..]),
        _ => format!("{} ({})", name, n),
    }
}
/// The names inside the ZIP: folders kept, every part one that any system can hold, no two alike (whatever their case).
pub fn zip_names(labels: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    labels
        .iter()
        .map(|l| {
            let parts: Vec<String> = l.split('/').filter(|p| !p.is_empty() && *p != "." && *p != "..").map(plain).collect();
            let (dir, base) = match parts.split_last() {
                Some((b, d)) => (d.iter().map(|x| format!("{}/", x)).collect::<String>(), b.clone()),
                None => (String::new(), "file".to_string()),
            };
            let mut name = format!("{}{}", dir, base);
            let mut n = 2;
            while !seen.insert(name.to_lowercase()) {
                name = format!("{}{}", dir, numbered(&base, n));
                n += 1;
            }
            name
        })
        .collect()
}
/// The ZIP's own name: the folder's when all is out of one, else the app's.
pub fn zip_name(files: &[(String, u64)]) -> String {
    let top = |l: &str| l.split_once('/').map(|x| x.0.to_string());
    let first = files.first().and_then(|f| top(&f.0));
    match first {
        Some(d) if files.iter().all(|f| top(&f.0).as_deref() == Some(d.as_str())) => format!("{}.zip", plain(&d)),
        _ => "Kurokawa.zip".to_string(),
    }
}

/* ---------- the ZIP, written while it is sent ---------- */
// Stored, not compressed (videos and pictures do not get smaller): so its length is known before the first byte, and a
// browser shows how far it is. A file's checksum is only known once it was read, so it follows the file (the «data
// descriptor»), and sizes and places of 4 GB and more are written in the ZIP64 way, for those files only.

const BIG: u64 = 0xffff_ffff;
/// Made on Unix by version 4.5; needed to read: 2.0, or 4.5 for ZIP64. The checksum follows; names in UTF-8.
const FLAGS: u16 = 0x0808;

#[derive(Debug, Clone, PartialEq)]
pub struct ZipFile {
    pub name: String,
    pub size: u64,
    /// The day and time in the ZIP's own way (dos_time).
    pub when: u32,
    pub crc: u32,
    pub at: u64,
}

struct W(Vec<u8>);
impl W {
    fn n2(&mut self, v: u16) -> &mut Self {
        self.0.extend_from_slice(&v.to_le_bytes());
        self
    }
    fn n4(&mut self, v: u32) -> &mut Self {
        self.0.extend_from_slice(&v.to_le_bytes());
        self
    }
    fn n8(&mut self, v: u64) -> &mut Self {
        self.0.extend_from_slice(&v.to_le_bytes());
        self
    }
}

/// Seconds since 1970, already in local time → date and time as a ZIP has them (from 1980, in steps of two seconds).
pub fn dos_time(local_secs: i64) -> u32 {
    let days = local_secs.div_euclid(86_400);
    let secs = local_secs.rem_euclid(86_400);
    // (Howard Hinnant's civil_from_days.)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    if y < 1980 {
        return (1 << 21) | (1 << 16);
    }
    let y = (y - 1980).min(127) as u32;
    (y << 25) | ((m as u32) << 21) | ((d as u32) << 16) | (((secs / 3600) as u32) << 11) | (((secs / 60 % 60) as u32) << 5) | ((secs % 60 / 2) as u32)
}

/// Before a file.
pub fn zip_head(f: &ZipFile) -> Vec<u8> {
    let big = f.size >= BIG;
    let mut w = W(Vec::with_capacity(64 + f.name.len()));
    w.n4(0x0403_4b50).n2(if big { 45 } else { 20 }).n2(FLAGS).n2(0).n4(f.when).n4(0);
    w.n4(if big { u32::MAX } else { 0 }).n4(if big { u32::MAX } else { 0 }).n2(f.name.len() as u16).n2(if big { 20 } else { 0 });
    w.0.extend_from_slice(f.name.as_bytes());
    if big {
        w.n2(1).n2(16).n8(0).n8(0);
    }
    w.0
}
/// After it.
pub fn zip_after(f: &ZipFile) -> Vec<u8> {
    let mut w = W(Vec::with_capacity(24));
    w.n4(0x0807_4b50).n4(f.crc);
    if f.size >= BIG {
        w.n8(f.size).n8(f.size);
    } else {
        w.n4(f.size as u32).n4(f.size as u32);
    }
    w.0
}
/// Its line in the list at the end.
pub fn zip_line(f: &ZipFile) -> Vec<u8> {
    let (big, far) = (f.size >= BIG, f.at >= BIG);
    let more = if big { 16 } else { 0 } + if far { 8 } else { 0 };
    let mut w = W(Vec::with_capacity(80 + f.name.len()));
    w.n4(0x0201_4b50).n2(0x032d).n2(if more > 0 { 45 } else { 20 }).n2(FLAGS).n2(0).n4(f.when).n4(f.crc);
    w.n4(if big { u32::MAX } else { f.size as u32 }).n4(if big { u32::MAX } else { f.size as u32 });
    w.n2(f.name.len() as u16).n2(if more > 0 { more + 4 } else { 0 }).n2(0).n2(0).n2(0).n4(0o100644 << 16).n4(if far { u32::MAX } else { f.at as u32 });
    w.0.extend_from_slice(f.name.as_bytes());
    if more > 0 {
        w.n2(1).n2(more);
    }
    if big {
        w.n8(f.size).n8(f.size);
    }
    if far {
        w.n8(f.at);
    }
    w.0
}
/// The end: how many files, the list's length and place.
pub fn zip_end(count: u64, len: u64, at: u64) -> Vec<u8> {
    let mut w = W(Vec::with_capacity(98));
    if count >= 0xffff || len >= BIG || at >= BIG {
        w.n4(0x0606_4b50).n8(44).n2(0x032d).n2(45).n4(0).n4(0).n8(count).n8(count).n8(len).n8(at);
        w.n4(0x0706_4b50).n4(0).n8(at + len).n4(1);
    }
    w.n4(0x0605_4b50).n2(0).n2(0).n2(count.min(0xffff) as u16).n2(count.min(0xffff) as u16).n4(len.min(BIG) as u32).n4(at.min(BIG) as u32).n2(0);
    w.0
}
/// How long the whole ZIP will be; each file's place is written into it.
pub fn zip_plan(files: &mut [ZipFile]) -> u64 {
    let (mut at, mut list) = (0u64, 0u64);
    for f in files.iter_mut() {
        f.at = at;
        at += zip_head(f).len() as u64 + f.size + zip_after(f).len() as u64;
        list += zip_line(f).len() as u64;
    }
    at + list + zip_end(files.len() as u64, list, at).len() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    const K: &str = "a1b2c3d4e5f6";
    fn at(rest: &str) -> Route {
        route(&format!("/{}{}", K, rest), K, 2)
    }

    #[test]
    fn routes() {
        assert_eq!([at("/"), at("/index.html"), at("/?x=1"), at(""), at("/s"), at("/u?name=a"), at("/z/All.zip")], [Route::Page, Route::Page, Route::Page, Route::Slash, Route::State, Route::Upload, Route::Zip]);
        assert_eq!([at("/d/1/x%20y.mkv?z"), at("/v/0/a.mp4"), at("/d/0/D/a.mp4")], [Route::File(1), Route::View(0), Route::File(0)]);
        for bad in ["/d/2/x", "/d/0", "/d//x", "/d/-1/x", "/d/+1/x", "/d/99999999999999999999/x", "/../../etc/passwd", "/d/0/..%2F..%2Fsecret", "/d/%2e%2e/x", "/d/0\\..\\x", "/z", "/z/a/b", "/s/x", "/x", "/v/a/b"] {
            assert_eq!(at(bad), Route::Missing, "{}", bad);
        }
        assert_eq!([route("/a1b2c3d4e5f7/", K, 2), route("//", "", 2), route("/", K, 2), at("/d/0/a%00b"), at("/d/0/%zz")], [Route::NotFound; 5]);
        assert_eq!(query("/k/u?name=a%20%22b%22.mkv&x=1", "name").as_deref(), Some("a \"b\".mkv"));
        assert_eq!((query("/k/u", "name"), query("/k/u?name=%zz", "name")), (None, None));
    }

    #[test]
    fn pages() {
        let units: Vec<String> = ["B", "KB", "MB", "GB", "TB"].iter().map(|s| s.to_string()).collect();
        let files = [("a<b>&\"c'.mkv".to_string(), 1536), ("مسلسل/الحلقة «1» {{size}}.mp4".to_string(), 5), ("p.png".to_string(), 5 << 30)];
        let t = "{{count}}|{{total}}|{{up}}|<!--many-->{{zip}}<!--/many-->|<!--row-->[{{i}} <!--dir-->({{dir}})<!--/dir-->{{name}} {{size}} {{get}}<!--play--> P:{{view}}<!--/play--><!--open--> O:{{view}}<!--/open-->]<!--/row-->|{{count}}";
        let p = page(t, &files, &units, true);
        assert!(p.starts_with("3|5.0 GB|1|z/Kurokawa.zip|[0 a&lt;b&gt;&amp;&quot;c&#39;.mkv 1.5 KB d/0/a%3Cb%3E%26%22c&#39;.mkv]"), "{}", p);
        assert!(p.contains("[1 (مسلسل)الحلقة «1» {{size}}.mp4 5 B d/1/%D8%A7"), "{}", p);
        assert!(p.contains(" P:v/1/") && p.contains(" O:v/2/p.png]") && !p.contains("P:v/0") && p.ends_with("|3"), "{}", p);
        let one = page(t, &files[..1], &units, false);
        assert!(one.starts_with("1|1.5 KB|0||["), "{}", one);
        assert!(page(PLAIN, &files, &units, false).contains("href='d/0/"));
        assert_eq!([size_text(1000, &units), size_text(150 << 20, &units), size_text(u64::MAX, &units)], ["1000 B", "150 MB", "16777216 TB"]);
        assert_eq!([shown_as("D.x/a.MP4"), shown_as("a.mkv"), shown_as("mp4"), shown_as("x/.png"), shown_as("a.svg"), shown_as("a.html")], ["play", "", "", "", "", ""]);
    }

    #[test]
    fn kept_names() {
        for (raw, want) in [
            ("a.mkv", "a.mkv"), ("..", "file"), ("../../etc/passwd", "passwd"), ("..\\..\\boot.ini", "boot.ini"), ("C:\\x\\a.txt", "a.txt"), ("a/", "file"), ("", "file"), (".nomedia", "nomedia"), ("...", "file"),
            ("حلقة \"1\".mkv", "حلقة _1_.mkv"), ("a:b?.mkv", "a_b_.mkv"), ("nul.txt", "_nul.txt"), ("a\u{202e}gpj.exe", "agpj.exe"), ("a\u{1}b", "a_b"), ("x. ", "x_"),
        ] {
            assert_eq!(kept_name(raw), want, "{:?}", raw);
        }
        let long = kept_name(&format!("{}.mkv", "ص".repeat(400)));
        assert!(long.ends_with("ص.mkv") && (230..=239).contains(&long.len()), "{}", long.len());
        assert_eq!([numbered("a.b.mkv", 2), numbered("a", 3), numbered(".x", 2)], ["a.b (2).mkv", "a (3)", ".x (2)"]);
        let z = zip_names(&["a.mkv", "A.mkv", "a.mkv", "D/a.mkv", "D/../x?.mkv", "/", "D/a (2).mkv", "D/a.mkv"].map(String::from));
        assert_eq!(z, ["a.mkv", "A (2).mkv", "a (3).mkv", "D/a.mkv", "D/x_.mkv", "file", "D/a (2).mkv", "D/a (3).mkv"]);
        let n = |l: &[&str]| zip_name(&l.iter().map(|x| (x.to_string(), 1)).collect::<Vec<_>>());
        assert_eq!([n(&["D/a", "D/b"]), n(&["D/a", "E/b"]), n(&["D/a", "b"]), n(&["a"])], ["D.zip", "Kurokawa.zip", "Kurokawa.zip", "Kurokawa.zip"]);
    }

    #[test]
    fn zip_records() {
        assert_eq!(dos_time(1_798_033_201), dos_time(1_798_033_200));
        assert_eq!(dos_time(1_798_033_200), (46 << 25) | (12 << 21) | (23 << 16) | (13 << 11) | (40 << 5));
        assert_eq!(dos_time(0), (1 << 21) | (1 << 16));
        let f = |name: &str, size: u64| ZipFile { name: name.into(), size, when: 0x5d97_0000, crc: 0x1234_5678, at: 0 };
        // (Below and at the 4 GB mark; the second file's place past it; what the plan says is what is written.)
        let mut l = [f("a", BIG - 1), f("ب", BIG), f("c", 3)];
        let total = zip_plan(&mut l);
        assert_eq!((zip_head(&l[0]).len(), zip_after(&l[0]).len(), zip_line(&l[0]).len()), (31, 16, 47));
        assert_eq!((zip_head(&l[1]).len(), zip_after(&l[1]).len(), zip_line(&l[1]).len()), (30 + 2 + 20, 24, 46 + 2 + 28));
        assert_eq!((l[1].at, zip_line(&l[2]).len()), (31 + BIG - 1 + 16, 47 + 12));
        let list = (47 + 76 + 59) as u64;
        assert_eq!(total, l[2].at + 31 + 3 + 16 + list + 98);
        assert_eq!((zip_end(3, 100, 100).len(), zip_end(0xffff, 1, 1).len(), zip_end(1, 1, BIG).len()), (22, 98, 98));
    }

    /// The records of a few cases, for tests/wifisend.cjs to compare with the phone's.
    #[test]
    fn print_records() {
        let hex = |b: Vec<u8>| b.iter().map(|x| format!("{:02x}", x)).collect::<String>();
        for (name, size, at) in [("a.mkv", 5u64, 0u64), ("مسلسل/1.mkv", BIG - 1, 9), ("b", BIG, 7), ("c", 9 << 32, 5 << 32), ("d", 1, BIG)] {
            let f = ZipFile { name: name.into(), size, when: 0x5d97_1234, crc: 0xfedc_ba98, at };
            println!("REC {} {} {}", hex(zip_head(&f)), hex(zip_after(&f)), hex(zip_line(&f)));
        }
        for (n, len, at) in [(3u64, 100u64, 200u64), (0xffff, 1, 1), (2, 5, BIG), (70_000, 6 << 32, 7 << 32)] {
            println!("REC {}", hex(zip_end(n, len, at)));
        }
    }
}
