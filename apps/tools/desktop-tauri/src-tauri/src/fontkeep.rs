// (FONTNET-E) Fetched fonts installed for the current Windows account — the part with no system in it, so it runs in a
// plain `rustc --test` (tests/fontnetkeep.cjs): the keep rule shared with the page (src/player/fontNet/keep.ts) and the
// phone (KtFontWalk.planKeep), all three on tests/data/fontkeep-cases.txt; the install and uninstall themselves over a
// folder, a key (FontReg) and a hash handed in. fontinstall.rs gives them the real ones: the per-user fonts folder
// (%LOCALAPPDATA%\Microsoft\Windows\Fonts), HKCU\Software\Microsoft\Windows NT\CurrentVersion\Fonts through reg.exe and
// sha256; its self-test variant a folder under TEMP and a key kept as a file there. Nothing here touches HKLM or the
// Windows folder, and nothing needs administrator rights.
#![allow(dead_code)]
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

/// A file there: its name, size, and its bytes' hash when read.
#[derive(Clone, Debug)]
pub struct Have {
    pub name: String,
    pub size: u64,
    pub sha: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Plan {
    Already(String),
    Write(String),
}

/// A flat, safe file name (keep.ts safeName).
pub fn safe_name(name: &str) -> String {
    let mut s = String::new();
    let mut last_bad = false;
    for c in name.chars() {
        let bad = "\\/:*?\"<>|".contains(c) || (c as u32) < 0x20;
        if bad {
            if !last_bad {
                s.push('_');
            }
        } else {
            s.push(c);
        }
        last_bad = bad;
    }
    let s = s.trim_start_matches(|c: char| c == '.' || c.is_whitespace()).trim().to_string();
    if s.is_empty() {
        "font.ttf".to_string()
    } else {
        s
    }
}

pub fn free_name(name: &str, taken: &HashSet<String>) -> String {
    if !taken.contains(&name.to_lowercase()) {
        return name.to_string();
    }
    let (base, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    for n in 2..1000 {
        let c = format!("{} ({}){}", base, n, ext);
        if !taken.contains(&c.to_lowercase()) {
            return c;
        }
    }
    format!("{} (x){}", base, ext)
}

/// Same bytes → already there; same name and size with bytes not read → already there; else written under a free name.
pub fn plan_keep(name: &str, size: u64, sha: &str, have: &[Have]) -> Plan {
    if let Some(h) = have.iter().find(|h| h.sha.as_deref() == Some(sha)) {
        return Plan::Already(h.name.clone());
    }
    if let Some(h) = have.iter().find(|h| h.sha.is_none() && h.size == size && h.name.to_lowercase() == name.to_lowercase()) {
        return Plan::Already(h.name.clone());
    }
    let taken: HashSet<String> = have.iter().map(|h| h.name.to_lowercase()).collect();
    Plan::Write(free_name(name, &taken))
}

/// The per-user fonts key's values (name → data): the real one through reg.exe, the self-test's a file.
pub trait FontReg {
    fn get(&self, name: &str) -> Option<String>;
    fn set(&mut self, name: &str, data: &str) -> Result<(), String>;
    fn del(&mut self, name: &str) -> Result<(), String>;
}

/// The self-test's key: a JSON-less text file of «name\tdata» lines in its own TEMP folder.
pub struct FileReg {
    pub path: PathBuf,
    pub vals: BTreeMap<String, String>,
}
impl FileReg {
    pub fn open(path: PathBuf) -> FileReg {
        let mut vals = BTreeMap::new();
        if let Ok(t) = std::fs::read_to_string(&path) {
            for l in t.lines() {
                if let Some((k, v)) = l.split_once('\t') {
                    vals.insert(k.to_string(), v.to_string());
                }
            }
        }
        FileReg { path, vals }
    }
    fn save(&self) -> Result<(), String> {
        let t: String = self.vals.iter().map(|(k, v)| format!("{}\t{}\n", k, v)).collect();
        std::fs::write(&self.path, t).map_err(|e| e.to_string())
    }
}
impl FontReg for FileReg {
    fn get(&self, name: &str) -> Option<String> {
        self.vals.get(name).cloned()
    }
    fn set(&mut self, name: &str, data: &str) -> Result<(), String> {
        self.vals.insert(name.to_string(), data.to_string());
        self.save()
    }
    fn del(&mut self, name: &str) -> Result<(), String> {
        self.vals.remove(name);
        self.save()
    }
}

/// reg.exe's argument lists for the per-user fonts key (HKCU only).
pub const FONTS_KEY: &str = "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts";
pub fn reg_query_args(name: &str) -> Vec<String> {
    vec!["query".into(), FONTS_KEY.into(), "/v".into(), name.into()]
}
pub fn reg_add_args(name: &str, data: &str) -> Vec<String> {
    vec!["add".into(), FONTS_KEY.into(), "/v".into(), name.into(), "/t".into(), "REG_SZ".into(), "/d".into(), data.into(), "/f".into()]
}
pub fn reg_delete_args(name: &str) -> Vec<String> {
    vec!["delete".into(), FONTS_KEY.into(), "/v".into(), name.into(), "/f".into()]
}
/// The data of value `name` in reg.exe query's output («    <name>    REG_SZ    <data>»).
pub fn parse_reg_query(out: &str, name: &str) -> Option<String> {
    for l in out.lines() {
        let l = l.trim_start();
        if let Some(rest) = l.strip_prefix(name) {
            if let Some(i) = rest.find("REG_SZ") {
                if rest[..i].trim().is_empty() {
                    return Some(rest[i + 6..].trim().to_string());
                }
            }
        }
    }
    None
}

/// The registry value's name for a font: «<Title> (TrueType)»; when another file holds it, «<Title> #n (TrueType)».
pub fn value_name(title: &str, path: &str, reg: &dyn FontReg) -> String {
    let t = {
        let s: String = title.chars().filter(|c| !c.is_control()).collect();
        let s = s.trim().to_string();
        if s.is_empty() {
            "Font".to_string()
        } else {
            s
        }
    };
    for n in 1..100 {
        let v = if n == 1 { format!("{} (TrueType)", t) } else { format!("{} #{} (TrueType)", t, n) };
        match reg.get(&v) {
            None => return v,
            Some(d) if d.eq_ignore_ascii_case(path) => return v,
            _ => {}
        }
    }
    format!("{} #x (TrueType)", t)
}

/// One font installed: kept as «value\tfile path\tsha» in the app's list (only those may be uninstalled).
#[derive(Clone, Debug, PartialEq)]
pub struct Mine {
    pub value: String,
    pub path: String,
    pub sha: String,
}
pub fn read_mine(p: &Path) -> Vec<Mine> {
    std::fs::read_to_string(p)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| {
            let v: Vec<&str> = l.split('\t').collect();
            if v.len() == 3 {
                Some(Mine { value: v[0].into(), path: v[1].into(), sha: v[2].into() })
            } else {
                None
            }
        })
        .collect()
}
pub fn write_mine(p: &Path, m: &[Mine]) -> Result<(), String> {
    if let Some(d) = p.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    std::fs::write(p, m.iter().map(|x| format!("{}\t{}\t{}\n", x.value, x.path, x.sha)).collect::<String>()).map_err(|e| e.to_string())
}

/// What one file came to: installed | alreadyThere | failed(reason).
#[derive(Clone, Debug, PartialEq)]
pub struct Outcome {
    pub name: String,
    pub result: &'static str,
    pub path: String,
    pub reason: String,
}

pub struct Install<'a> {
    pub dir: &'a Path,
    pub list: &'a Path,
    pub hash: &'a dyn Fn(&[u8]) -> String,
    /// The system told of a font added / removed (AddFontResourceW / RemoveFontResourceW); nothing in the self-test.
    pub added: &'a dyn Fn(&Path),
    pub removed: &'a dyn Fn(&Path),
}

fn listing(dir: &Path, sizes: &HashSet<u64>, hash: &dyn Fn(&[u8]) -> String) -> Vec<Have> {
    let mut v = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let md = match e.metadata() {
                Ok(m) if m.is_file() => m,
                _ => continue,
            };
            let name = e.file_name().to_string_lossy().to_string();
            let sha = if sizes.contains(&md.len()) { std::fs::read(e.path()).ok().map(|b| hash(&b)) } else { None };
            v.push(Have { name, size: md.len(), sha });
        }
    }
    v
}

impl<'a> Install<'a> {
    /// Fonts installed: `files` (name, title, bytes). Skipped when already installed: the same bytes in the folder, or
    /// a value for that title pointing at an identical file. Never a file written over.
    pub fn install(&self, files: &[(String, String, Vec<u8>)], reg: &mut dyn FontReg) -> Vec<Outcome> {
        let _ = std::fs::create_dir_all(self.dir);
        let sizes: HashSet<u64> = files.iter().map(|f| f.2.len() as u64).collect();
        let mut have = listing(self.dir, &sizes, self.hash);
        let mut mine = read_mine(self.list);
        let mut out = Vec::new();
        for (name0, title, bytes) in files {
            let name = safe_name(name0);
            let o = |result: &'static str, path: String, reason: String| Outcome { name: name.clone(), result, path, reason };
            if bytes.is_empty() {
                out.push(o("failed", String::new(), "empty".into()));
                continue;
            }
            let sha = (self.hash)(bytes);
            // (A value for this title already pointing at an identical file anywhere: already installed.)
            let first = format!("{} (TrueType)", title.trim());
            if let Some(d) = reg.get(&first) {
                let p = PathBuf::from(&d);
                let p = if p.is_absolute() { p } else { self.dir.join(p) };
                if std::fs::read(&p).map(|b| (self.hash)(&b) == sha).unwrap_or(false) {
                    out.push(o("alreadyThere", p.to_string_lossy().to_string(), String::new()));
                    continue;
                }
            }
            match plan_keep(&name, bytes.len() as u64, &sha, &have) {
                Plan::Already(n) => {
                    let p = self.dir.join(&n);
                    let ps = p.to_string_lossy().to_string();
                    // (The same file there without its value: the value given back, pointing at it.)
                    let v = value_name(title, &ps, reg);
                    if reg.get(&v).is_none() && reg.set(&v, &ps).is_ok() {
                        (self.added)(&p);
                    }
                    out.push(o("alreadyThere", ps, String::new()));
                }
                Plan::Write(n) => {
                    let p = self.dir.join(&n);
                    let part = self.dir.join(format!("{}.part", n));
                    let ps = p.to_string_lossy().to_string();
                    if let Err(e) = std::fs::write(&part, bytes).and_then(|_| std::fs::rename(&part, &p)) {
                        let _ = std::fs::remove_file(&part);
                        out.push(o("failed", String::new(), format!("write: {}", e)));
                        continue;
                    }
                    let v = value_name(title, &ps, reg);
                    if let Err(e) = reg.set(&v, &ps) {
                        let _ = std::fs::remove_file(&p);
                        out.push(o("failed", String::new(), format!("registry: {}", e)));
                        continue;
                    }
                    (self.added)(&p);
                    have.push(Have { name: n, size: bytes.len() as u64, sha: Some(sha.clone()) });
                    mine.retain(|m| !m.path.eq_ignore_ascii_case(&ps));
                    mine.push(Mine { value: v, path: ps.clone(), sha });
                    out.push(o("installed", ps, String::new()));
                }
            }
        }
        let _ = write_mine(self.list, &mine);
        out
    }

    /// Fonts this app installed removed (by their paths; all of them when `paths` is empty): the system told, the file
    /// deleted, then the value. A file in use stays installed (failed: inUse). Anything not on the app's list: notOurs.
    pub fn uninstall(&self, paths: &[String], reg: &mut dyn FontReg) -> Vec<Outcome> {
        let mut mine = read_mine(self.list);
        let want: Vec<String> = if paths.is_empty() { mine.iter().map(|m| m.path.clone()).collect() } else { paths.to_vec() };
        let mut out = Vec::new();
        for w in want {
            let name = Path::new(&w).file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
            let o = |result: &'static str, reason: &str| Outcome { name: name.clone(), result, path: w.clone(), reason: reason.into() };
            let Some(i) = mine.iter().position(|m| m.path.eq_ignore_ascii_case(&w)) else {
                out.push(o("failed", "notOurs"));
                continue;
            };
            let m = mine[i].clone();
            let p = PathBuf::from(&m.path);
            if p.parent().map(|d| d != self.dir).unwrap_or(true) {
                out.push(o("failed", "notOurs"));
                continue;
            }
            (self.removed)(&p);
            if p.exists() {
                if let Err(_) = std::fs::remove_file(&p) {
                    (self.added)(&p);
                    out.push(o("failed", "inUse"));
                    continue;
                }
            }
            if reg.get(&m.value).map(|d| d.eq_ignore_ascii_case(&m.path)).unwrap_or(false) {
                let _ = reg.del(&m.value);
            }
            mine.remove(i);
            out.push(o("removed", ""));
        }
        let _ = write_mine(self.list, &mine);
        out
    }

    /// The fonts this app installed that are still there.
    pub fn installed(&self) -> Vec<Mine> {
        read_mine(self.list).into_iter().filter(|m| Path::new(&m.path).is_file()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn fake_hash(b: &[u8]) -> String {
        let mut h: u64 = 0xcbf29ce484222325;
        for x in b {
            h ^= *x as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        format!("{:016x}", h)
    }

    #[test]
    fn cases_table() {
        let p = std::env::var("KT_FONTKEEP_CASES").unwrap_or_else(|_| format!("{}/../../tests/data/fontkeep-cases.txt", option_env!("CARGO_MANIFEST_DIR").unwrap_or("..")));
        let t = std::fs::read_to_string(&p).expect("cases");
        let mut n = 0;
        for l in t.lines() {
            if l.is_empty() || l.starts_with('#') {
                continue;
            }
            let v: Vec<&str> = l.split('|').collect();
            if v[0] == "safe" {
                let inp = v[1..v.len() - 1].join("|");
                assert_eq!(safe_name(&inp), v[v.len() - 1], "safe {}", inp);
                n += 1;
                continue;
            }
            let f: Vec<&str> = v[1].split(':').collect();
            let have: Vec<Have> = if v[2].is_empty() {
                vec![]
            } else {
                v[2].split(';').map(|h| { let x: Vec<&str> = h.split(':').collect(); Have { name: x[0].into(), size: x[1].parse().unwrap(), sha: if x[2] == "-" { None } else { Some(x[2].into()) } } }).collect()
            };
            let got = match plan_keep(f[0], f[1].parse().unwrap(), f[2], &have) {
                Plan::Already(n) => format!("already:{}", n),
                Plan::Write(n) => format!("write:{}", n),
            };
            assert_eq!(got, v[3], "{}", l);
            n += 1;
        }
        assert!(n >= 10);
    }

    #[test]
    fn reg_args_and_query() {
        assert_eq!(reg_add_args("A (TrueType)", "C:\\f\\a.ttf")[1], FONTS_KEY);
        assert!(FONTS_KEY.starts_with("HKCU\\"));
        let out = "\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts\r\n    Alder Made Up (TrueType)    REG_SZ    C:\\Users\\u\\AppData\\Local\\Microsoft\\Windows\\Fonts\\Alder.ttf\r\n";
        assert_eq!(parse_reg_query(out, "Alder Made Up (TrueType)").as_deref(), Some("C:\\Users\\u\\AppData\\Local\\Microsoft\\Windows\\Fonts\\Alder.ttf"));
        assert_eq!(parse_reg_query(out, "Alder (TrueType)"), None);
    }

    #[test]
    fn install_skip_uninstall() {
        let root = std::env::temp_dir().join(format!("kt-fontkeep-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dir = root.join("Fonts");
        let list = root.join("installed.txt");
        let mut reg = FileReg::open(root.join("reg.txt"));
        std::fs::create_dir_all(&dir).unwrap();
        // (A different file under the same name already there: never written over.)
        std::fs::write(dir.join("Alder.ttf"), b"someone else's").unwrap();
        let adds = Cell::new(0);
        let add = |_: &Path| adds.set(adds.get() + 1);
        let rem = |_: &Path| {};
        let ins = Install { dir: &dir, list: &list, hash: &fake_hash, added: &add, removed: &rem };
        let files = vec![("Alder.ttf".to_string(), "Alder Made Up".to_string(), b"alder bytes".to_vec()), ("Birch.ttf".to_string(), "Birch Made Up".to_string(), b"birch bytes".to_vec()), ("Birch copy.ttf".to_string(), "Birch Made Up".to_string(), b"birch bytes".to_vec())];
        let r = ins.install(&files, &mut reg);
        assert_eq!(r.iter().map(|x| x.result).collect::<Vec<_>>(), vec!["installed", "installed", "alreadyThere"]);
        assert!(r[0].path.ends_with("Alder (2).ttf"));
        assert_eq!(std::fs::read(dir.join("Alder.ttf")).unwrap(), b"someone else's");
        assert_eq!(reg.get("Alder Made Up (TrueType)").as_deref(), Some(r[0].path.as_str()));
        assert_eq!(adds.get(), 2);
        // (Again: already there, nothing written, no value added.)
        let r2 = ins.install(&files, &mut reg);
        assert!(r2.iter().all(|x| x.result == "alreadyThere"), "{:?}", r2);
        assert_eq!(adds.get(), 2);
        assert_eq!(ins.installed().len(), 2);
        // (Uninstall: ours only; the other file stays.)
        let u = ins.uninstall(&[dir.join("Alder.ttf").to_string_lossy().to_string()], &mut reg);
        assert_eq!(u[0].reason, "notOurs");
        let u = ins.uninstall(&[], &mut reg);
        assert!(u.iter().all(|x| x.result == "removed"), "{:?}", u);
        assert!(dir.join("Alder.ttf").is_file() && !dir.join("Alder (2).ttf").exists() && !dir.join("Birch.ttf").exists());
        assert!(reg.get("Alder Made Up (TrueType)").is_none() && reg.get("Birch Made Up (TrueType)").is_none());
        assert!(ins.installed().is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}
