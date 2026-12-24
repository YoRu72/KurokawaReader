// The rules of the app's notices on a computer, std only (`rustc --test`): where one goes (the page's table,
// ../../../src/notify/rules.ts), a toast's XML with its picture and buttons, the address a button leads to and its secret,
// which downloads have just failed, and which ones end together. What asks the system is notices.rs.
use std::collections::HashMap;

pub const KINDS: [&str; 9] = ["chapters", "episodes", "videos", "done", "failed", "site", "lists", "app", "test"];
pub const ACTS: [&str; 10] = ["open", "read", "markRead", "play", "download", "again", "folder", "signin", "install", "later"];
/// A download's own notice is `task.<its id>`: the shell tells of those by itself while the window is not in front.
pub const TASK: &str = "task";
const LINK: &str = "kurokawatools://note?";

pub struct Here {
    pub front: bool,
    pub busy: bool,
    pub looking: bool,
    pub access: bool,
    pub daily: bool,
}
pub fn where_to(kind: &str, h: &Here, off: bool, digest: bool) -> &'static str {
    if kind == "test" {
        return if h.access { "system" } else { "page" };
    }
    if h.front && h.looking {
        return "seen";
    }
    if off {
        return "bell";
    }
    if digest && !h.daily && (kind == "chapters" || kind == "episodes") {
        return "wait";
    }
    if h.front {
        return if h.busy { "hold" } else { "page" };
    }
    if h.access {
        "system"
    } else {
        "bell"
    }
}
/// Minutes from midnight; the hours may go over it, and two times alike are the whole day.
pub fn is_quiet(on: bool, from: u32, to: u32, m: u32) -> bool {
    on && (from == to || if from < to { m >= from && m < to } else { m >= from || m < to })
}

/// `<kind>.<letters>` as the page makes them, or a download's.
pub fn note_ok(id: &str) -> bool {
    match id.split_once('.') {
        Some((k, rest)) => (KINDS.contains(&k) || k == TASK) && !rest.is_empty() && rest.len() <= 120 && rest.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-')),
        None => false,
    }
}
/// (Windows) a toast is found again by its tag (64 letters at most) in its group.
pub fn tag_of(id: &str) -> String {
    let t: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')).collect();
    if t.len() <= 60 {
        return t;
    }
    let mut h: u64 = 0xcbf29ce484222325;
    for b in id.bytes() {
        h = (h ^ u64::from(b)).wrapping_mul(0x100000001b3);
    }
    format!("{}-{:016x}", &t[..40], h)
}
pub fn group_of(id: &str) -> &str {
    id.split('.').next().unwrap_or("kt")
}

/// The address behind a notice or its button. The secret is this program's own: a page of the web that knows how such an
/// address is made can still not press a button.
pub fn link(id: &str, act: &str, key: &str) -> String {
    format!("{}id={}&act={}&k={}", LINK, id.replace(':', "%3A"), act, key)
}
/// What an address (a launch argument, a toast's argument) presses; None when it is not one of ours.
pub fn pressed(arg: &str, key: &str) -> Option<(String, String)> {
    let a = arg.trim();
    if a.len() < LINK.len() || !a.is_char_boundary(LINK.len()) || !a[..LINK.len()].eq_ignore_ascii_case(LINK) {
        return None;
    }
    let mut q: HashMap<&str, String> = HashMap::new();
    for p in a[LINK.len()..].split(|c| c == '&' || c == '#') {
        if let Some((k, v)) = p.split_once('=') {
            q.insert(k, v.replace("%3A", ":").replace("%3a", ":"));
        }
    }
    let (id, act) = (q.get("id")?.clone(), q.get("act")?.clone());
    let good = !key.is_empty() && q.get("k").map(|k| k.trim_end_matches('/') == key).unwrap_or(false);
    if good && note_ok(&id) && ACTS.contains(&act.as_str()) {
        Some((id, act))
    } else {
        None
    }
}
/// Whether an argument is a notice's address at all (then it is never handed to the page as a link, pressed or not).
pub fn is_link(arg: &str) -> bool {
    let a = arg.trim();
    a.len() >= LINK.len() && a.is_char_boundary(LINK.len()) && a[..LINK.len()].eq_ignore_ascii_case(LINK)
}

/// A notice as the system is given it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Notice {
    pub id: String,
    pub title: String,
    pub body: String,
    /// A line each, under the body: at most four are shown.
    pub lines: Vec<String>,
    /// The kind's name: Windows keeps those of one kind together under it.
    pub header: String,
    /// A picture on this computer.
    pub pic: String,
    /// (id, label), five at most.
    pub acts: Vec<(String, String)>,
    pub silent: bool,
    /// Put among the others without popping up.
    pub still: bool,
    pub rtl: bool,
}
pub fn body_of(n: &Notice) -> String {
    let mut l: Vec<&str> = Vec::new();
    if !n.body.is_empty() {
        l.push(&n.body);
    }
    l.extend(n.lines.iter().take(4).map(|s| s.as_str()));
    l.join("\n")
}
/// The toast. `protocol`: its presses start the program with the address (for one left behind when the program quits);
/// else they reach the running one.
pub fn toast_xml(n: &Notice, key: &str, esc: &dyn Fn(&str) -> String, protocol: bool) -> String {
    let how = if protocol { " activationType=\"protocol\"" } else { "" };
    let lang = if n.rtl { " lang=\"ar\"" } else { "" };
    let mut x = format!("<toast{} launch=\"{}\">", how, esc(&link(&n.id, "open", key)));
    if !n.header.is_empty() {
        x.push_str(&format!("<header id=\"{}\" title=\"{}\" arguments=\"{}\"{}/>", group_of(&n.id), esc(&n.header), esc(&link(&format!("{}.sum", group_of(&n.id)), "open", key)), how));
    }
    x.push_str(&format!("<visual{}><binding template=\"ToastGeneric\"><text>{}</text>", lang, esc(&n.title)));
    let body = body_of(n);
    if !body.is_empty() {
        x.push_str(&format!("<text>{}</text>", esc(&body)));
    }
    if !n.pic.is_empty() {
        x.push_str(&format!("<image placement=\"appLogoOverride\" src=\"{}\"/>", esc(&n.pic)));
    }
    x.push_str("</binding></visual>");
    if !n.acts.is_empty() {
        x.push_str("<actions>");
        for (id, label) in n.acts.iter().take(5) {
            x.push_str(&format!("<action{} content=\"{}\" arguments=\"{}\"/>", how, esc(label), esc(&link(&n.id, id, key))));
        }
        x.push_str("</actions>");
    }
    if n.silent {
        x.push_str("<audio silent=\"true\"/>");
    }
    x.push_str("</toast>");
    x
}
/// A press whose work is done without looking at the app: its window stays where it is. (An episode's download asks
/// which file first.)
pub fn in_place(id: &str, act: &str) -> bool {
    matches!(act, "markRead" | "later" | "again" | "folder") || (act == "download" && matches!(group_of(id), "chapters" | "videos"))
}
/// Windows gets them all: one pops up, the works stand still under their kind's name with buttons of their own. A system
/// that has no such groups gets the one that holds them together, and nothing when nothing in it is new.
pub fn for_plain(l: Vec<Notice>) -> Vec<Notice> {
    let sum = l.iter().any(|n| n.id.ends_with(".sum"));
    l.into_iter().filter(|n| !n.still && (!sum || n.id.ends_with(".sum"))).collect()
}

/// Windows PowerShell 5.1 (it alone projects WinRT) showing the notices in KT_TOAST_XML0… under the AppUserModelID in
/// KT_TOAST_APP, each with its tag and group (KT_TOAST_TAG0…: «group|tag|1 when it stays still»), and taking away those
/// in KT_TOAST_GONE («group|tag;group|»: an empty tag is the whole group). All from the environment, never pasted into
/// the script. 3: this app's notices are off in the system.
pub const TOASTS_PS: &str = "$ErrorActionPreference='Stop';try{\
$null=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime];\
$null=[Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom.XmlDocument,ContentType=WindowsRuntime];\
$m=[Windows.UI.Notifications.ToastNotificationManager];$a=$env:KT_TOAST_APP;\
foreach($g in ([string]$env:KT_TOAST_GONE).Split(';')){if($g){$p=$g.Split('|');try{if($p[1]){$m::History.Remove($p[1],$p[0],$a)}else{$m::History.RemoveGroup($p[0],$a)}}catch{}}};\
$c=[int]$env:KT_TOAST_N;if($c -gt 0){$n=$m::CreateToastNotifier($a);\
$s='Enabled';try{$s=[string]$n.Setting}catch{};if($s -ne 'Enabled'){exit 3};\
for($i=0;$i -lt $c;$i++){$x=New-Object Windows.Data.Xml.Dom.XmlDocument;$x.LoadXml([Environment]::GetEnvironmentVariable('KT_TOAST_XML'+$i));\
$t=New-Object Windows.UI.Notifications.ToastNotification $x;$p=[Environment]::GetEnvironmentVariable('KT_TOAST_TAG'+$i).Split('|');\
$t.Group=$p[0];$t.Tag=$p[1];$t.SuppressPopup=($p[2] -eq '1');$n.Show($t)}};exit 0}catch{exit 4}";
/// One to be taken away, as that script is told: `task.*` is the whole group.
pub fn gone_of(id: &str) -> String {
    if id.ends_with(".*") {
        format!("{}|", group_of(id))
    } else {
        format!("{}|{}", group_of(id), tag_of(id))
    }
}

/// A small picture as the page hands it: `data:image/jpeg;base64,…` → its bytes (none: not one, or over 400 KB).
pub fn picture(data: &str) -> Option<Vec<u8>> {
    let b = data.strip_prefix("data:image/jpeg;base64,")?;
    if b.len() > 550_000 {
        return None;
    }
    let mut out = Vec::with_capacity(b.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in b.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => break,
            _ => return None,
        };
        acc = (acc << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    if out.starts_with(&[0xff, 0xd8]) {
        Some(out)
    } else {
        None
    }
}

/// `{n}` and the like put into the page's words.
pub fn fill(text: &str, kv: &[(&str, &str)]) -> String {
    let mut s = text.to_string();
    for (k, v) in kv {
        s = s.replace(&format!("{{{}}}", k), v);
    }
    s
}

/// A download that ended, as it is told.
#[derive(Clone, Debug, PartialEq)]
pub struct End {
    pub id: String,
    pub name: String,
    pub ok: bool,
    pub why: String,
}
/// Which ones have failed since the last list: under way before, failed now. (Finished ones desklogic.rs finds.)
#[derive(Default)]
pub struct Failing {
    was: HashMap<String, bool>,
}
impl Failing {
    /// (id, name, state, why, not the person's own) of every download.
    pub fn step(&mut self, list: &[(String, String, String, String, bool)]) -> Vec<End> {
        let mut out = Vec::new();
        let mut now = HashMap::with_capacity(list.len());
        for (id, name, state, why, quiet) in list {
            let failed = state == "failed";
            if failed && !quiet && self.was.get(id) == Some(&false) {
                out.push(End { id: id.clone(), name: name.clone(), ok: false, why: why.clone() });
            }
            now.insert(id.clone(), failed);
        }
        self.was = now;
        out
    }
}

/// The words this needs, in the page's language (English before the page has said any).
pub struct Words {
    pub done_one: String,
    pub done_n: String,
    pub fail_one: String,
    pub fail_n: String,
    pub more: String,
    pub folder: String,
    pub again: String,
    pub names: (String, String),
    pub hide: bool,
    pub silent: bool,
    pub rtl: bool,
}
/// Those that ended within a few seconds of each other: one alone with its button; more, one notice with a line each.
pub fn ended(l: &[End], w: &Words) -> Vec<Notice> {
    let mut out = Vec::new();
    for ok in [true, false] {
        let of: Vec<&End> = l.iter().filter(|x| x.ok == ok).collect();
        let (one, many, name) = if ok { (&w.done_one, &w.done_n, &w.names.0) } else { (&w.fail_one, &w.fail_n, &w.names.1) };
        let say = |x: &End| if x.why.is_empty() { x.name.clone() } else { format!("{} · {}", x.name, x.why) };
        let base = Notice { header: name.clone(), silent: w.silent, rtl: w.rtl, ..Notice::default() };
        match of.len() {
            0 => {}
            1 => out.push(Notice {
                id: format!("{}.{}", TASK, of[0].id),
                title: one.clone(),
                body: if w.hide { String::new() } else { say(of[0]) },
                acts: vec![if ok { ("folder".to_string(), w.folder.clone()) } else { ("again".to_string(), w.again.clone()) }],
                ..base
            }),
            n => {
                let mut lines: Vec<String> = if w.hide { Vec::new() } else { of.iter().take(if n > 4 { 3 } else { 4 }).map(|x| say(x)).collect() };
                if !w.hide && n > 4 {
                    lines.push(fill(&w.more, &[("n", &(n - 3).to_string())]));
                }
                out.push(Notice { id: format!("{}.sum-{}", TASK, if ok { "done" } else { "failed" }), title: fill(many, &[("n", &n.to_string())]), lines, ..base });
            }
        }
    }
    out
}

/// The clock went on without the program: the computer slept (a tick a minute, more than two and a half since the last).
pub fn slept(before_ms: u64, now_ms: u64) -> bool {
    now_ms > before_ms && now_ms - before_ms > 150_000
}

#[cfg(test)]
mod tests {
    use super::*;
    fn esc(s: &str) -> String {
        s.replace('&', "&amp;").replace('<', "&lt;").replace('"', "&quot;")
    }
    #[test]
    fn the_pages_tables() {
        for l in include_str!("../../../tests/data/notify/where.tsv").lines().filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let c: Vec<&str> = l.split('\t').collect();
            let b = |i: usize| c[i] == "1";
            assert_eq!(where_to(c[0], &Here { front: b(1), busy: b(2), looking: b(3), access: b(4), daily: b(5) }, b(6), b(7)), c[8], "{}", l);
        }
        for l in include_str!("../../../tests/data/notify/quiet.tsv").lines().filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let c: Vec<u32> = l.split('\t').map(|x| x.parse().unwrap()).collect();
            assert_eq!(is_quiet(c[0] == 1, c[1], c[2], c[3]), c[4] == 1, "{}", l);
        }
    }
    #[test]
    fn links() {
        let u = link("task.g:1", "again", "ab12");
        assert_eq!(pressed(&u, "ab12"), Some(("task.g:1".into(), "again".into())));
        assert_eq!(pressed(&format!("{}/", u), "ab12"), Some(("task.g:1".into(), "again".into())), "Windows puts a slash at its end");
        assert_eq!(pressed(&u, "other"), None);
        assert_eq!(pressed(&u, ""), None);
        assert!(is_link(&u) && !is_link("kurokawatools://task?id=1") && !is_link("magnet:?xt=1"));
        assert_eq!(pressed("kurokawatools://note?id=evil.x&act=open&k=ab12", "ab12"), None);
        assert_eq!(pressed("kurokawatools://note?id=chapters.x&act=delete&k=ab12", "ab12"), None);
        assert!(note_ok("chapters.0abc") && note_ok("chapters.sum") && !note_ok("chapters") && !note_ok("chapters.") && !note_ok("task.a/../b") && !note_ok("g1"));
        assert!(tag_of(&format!("task.{}", "a".repeat(110))).len() <= 64);
        assert_ne!(tag_of(&format!("task.{}b", "a".repeat(110))), tag_of(&format!("task.{}c", "a".repeat(110))));
    }
    #[test]
    fn toasts() {
        let n = Notice { id: "chapters.a1".into(), title: "A <b> & c".into(), body: "Chapters 12–14".into(), header: "New chapters".into(), pic: "file:///C:/t/a.jpg".into(), acts: vec![("read".into(), "Read".into()), ("markRead".into(), "Mark as read".into()), ("later".into(), "Later".into())], silent: true, rtl: false, ..Notice::default() };
        let x = toast_xml(&n, "k1", &esc, false);
        assert!(x.starts_with("<toast launch=\"kurokawatools://note?id=chapters.a1&amp;act=open&amp;k=k1\"><header id=\"chapters\" title=\"New chapters\""), "{}", x);
        assert!(x.contains("<text>A &lt;b> &amp; c</text><text>Chapters 12–14</text><image placement=\"appLogoOverride\" src=\"file:///C:/t/a.jpg\"/>"));
        assert!(x.contains("<action content=\"Read\"") && x.contains("<action content=\"Mark as read\"") && x.ends_with("</actions><audio silent=\"true\"/></toast>"));
        let p = toast_xml(&n, "k1", &esc, true);
        assert_eq!(p.matches("activationType=\"protocol\"").count(), 5);
        assert!(in_place("chapters.a1", "download") && !in_place("episodes.a1", "download") && !in_place("chapters.a1", "read") && in_place("task.g1", "folder"));
        let s = |id: &str, still: bool| Notice { id: id.into(), still, ..Notice::default() };
        let left = |l: Vec<Notice>| for_plain(l).into_iter().map(|n| n.id).collect::<Vec<_>>();
        assert_eq!(left(vec![s("chapters.a", true), s("chapters.b", true), s("chapters.sum", false)]), vec!["chapters.sum"]);
        assert_eq!(left(vec![s("chapters.a", false)]), vec!["chapters.a"]);
        assert!(left(vec![s("chapters.a", true), s("chapters.sum", true)]).is_empty(), "a change without news draws nothing anew");
        assert!(gone_of("task.*") == "task|" && gone_of("chapters.a1") == "chapters|chapters.a1");
        let many = Notice { id: "chapters.sum".into(), title: "New chapters".into(), lines: (0..7).map(|i| format!("l{}", i)).collect(), rtl: true, ..Notice::default() };
        let m = toast_xml(&many, "k1", &esc, false);
        assert!(m.contains("<text>l0\nl1\nl2\nl3</text>") && m.contains("lang=\"ar\"") && !m.contains("<actions>") && !m.contains("<header"));
    }
    #[test]
    fn pictures() {
        assert_eq!(picture("data:image/jpeg;base64,/9j/4A=="), Some(vec![0xff, 0xd8, 0xff, 0xe0]));
        assert_eq!(picture("data:image/jpeg;base64,AAAA"), None);
        assert_eq!(picture("data:image/svg+xml;base64,/9j/4A=="), None);
        assert_eq!(picture("https://x.invalid/a.jpg"), None);
        assert_eq!(picture("data:image/jpeg;base64,/9j/<"), None);
    }
    fn w() -> Words {
        Words { done_one: "Finished".into(), done_n: "Finished: {n}".into(), fail_one: "Failed".into(), fail_n: "Failed: {n}".into(), more: "and {n} more".into(), folder: "Open folder".into(), again: "Retry".into(), names: ("Finished downloads".into(), "Failed downloads".into()), hide: false, silent: false, rtl: false }
    }
    #[test]
    fn downloads() {
        let t = |id: &str, st: &str, q: bool| (id.to_string(), format!("{}.mkv", id), st.to_string(), if st == "failed" { "no space".to_string() } else { String::new() }, q);
        let mut f = Failing::default();
        assert!(f.step(&[t("a", "failed", false), t("b", "downloading", false), t("s", "downloading", true)]).is_empty(), "failed before the program began: old");
        let l = f.step(&[t("a", "failed", false), t("b", "failed", false), t("s", "failed", true)]);
        assert_eq!(l, vec![End { id: "b".into(), name: "b.mkv".into(), ok: false, why: "no space".into() }], "a stream's own is nobody's download");
        assert!(f.step(&[t("b", "failed", false)]).is_empty());
        assert!(f.step(&[t("b", "downloading", false)]).is_empty());
        assert_eq!(f.step(&[t("b", "failed", false)]).len(), 1, "tried again, failed again");
        let e = |id: &str, ok: bool| End { id: id.into(), name: format!("{}.mkv", id), ok, why: String::new() };
        let one = ended(&[l[0].clone()], &w());
        assert!(one.len() == 1 && one[0].id == "task.b" && one[0].body == "b.mkv · no space" && one[0].acts == vec![("again".to_string(), "Retry".to_string())]);
        let many = ended(&[e("1", true), e("2", true), e("3", true), e("4", true), e("5", true), e("x", false)], &w());
        assert!(many.len() == 2 && many[0].id == "task.sum-done" && many[0].title == "Finished: 5" && many[0].lines == vec!["1.mkv", "2.mkv", "3.mkv", "and 2 more"] && many[1].id == "task.x");
        let hidden = ended(&[e("1", true), e("2", true)], &Words { hide: true, ..w() });
        assert!(hidden[0].lines.is_empty() && hidden[0].title == "Finished: 2");
        assert!(slept(1000, 200_000) && !slept(1000, 61_000) && !slept(61_000, 1000));
    }
}
