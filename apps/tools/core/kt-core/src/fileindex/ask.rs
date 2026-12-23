//! The index asked in JSON, one door for both shells (the phone's `fx.*` methods in kt-android, the computer's
//! command): the page gets the same questions and the same answers everywhere.
//!
//! An entry: { name, path, dir, size, mtime, kind, ext? (a file's), files? (a folder's, with its total as `size`),
//! link? }. `kind`: folder, image, video, audio, doc, archive, apk, other. `sure: false` beside figures: a walk of
//! that place is still to come, so they can change.
use std::path::{Path, PathBuf};

use super::fold::{ext_of, fold, Kind};
use super::query::{Query, SortKey};
use super::service::Service;
use super::sizes::{kind_word, Children, Listed, Row, Summary, SummaryAsk, Total, INSTALLERS};
use super::store::{Change, NONE};
use super::walk::{Fs, StdFs};
use crate::vidjson::J;

fn num(n: u64) -> J {
    J::num(n as f64)
}
fn obj(v: Vec<(&str, J)>) -> J {
    J::Obj(v.into_iter().map(|(k, x)| (k.to_string(), x)).collect())
}
fn text(p: &Path) -> J {
    J::Str(p.to_string_lossy().into_owned())
}
fn int(a: &J, k: &str) -> Option<i64> {
    match a.get(k) {
        Some(J::Num(n, _)) if n.is_finite() => Some(*n as i64),
        _ => None,
    }
}
fn natural(a: &J, k: &str) -> Option<u64> {
    int(a, k).filter(|n| *n >= 0).map(|n| n as u64)
}
fn flag(a: &J, k: &str) -> bool {
    a.get(k).is_some_and(|x| x.truthy())
}
fn path(a: &J, k: &str) -> Option<PathBuf> {
    a.get(k).and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(PathBuf::from)
}
fn list(a: &J, k: &str) -> Vec<String> {
    a.get(k).and_then(|x| x.as_arr()).map(|v| v.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

/// The methods `call` answers (the shells list them with their own beside).
pub const ASKS: [&str; 8] = ["status", "search", "sizes", "children", "summary", "changed", "refresh", "pause"];

pub fn call(s: &Service, m: &str, a: &J) -> Result<J, String> {
    match m {
        "status" => Ok(status(s)),
        // { text, under?, hidden?, kinds?, sizeMin?, sizeMax?, after?, before?, sort?, desc?, limit? }
        //   → { total, entries, sure } | { cancelled: true } when a newer search began meanwhile
        "search" => {
            let q = query(a);
            let sure = !q.under.as_deref().map_or_else(|| { let st = s.status(); st.busy || st.pending }, |p| s.provisional(p));
            Ok(match s.search(&q) {
                Err(_) => obj(vec![("cancelled", J::Bool(true))]),
                Ok(r) => obj(vec![
                    ("total", num(r.total as u64)),
                    ("entries", J::Arr(r.hits.iter().map(|h| entry(&h.name, &h.path, h.is_dir, h.is_link, kind_word(h.kind, &fold(&h.name)), h.size, None, h.mtime)).collect())),
                    ("sure", J::Bool(sure)),
                    ("micros", num(r.micros)),
                ]),
            })
        }
        // (A folder asked for by `dir` is on the screen: when its own date is not the one the index has, it is listed again
        // now, and what is new in it is walked.)
        // { dir } → { known, sure, total: { size, files, folders }, sizes: { <child folder's name>: [size, files, folders] } }
        // { paths } → { sizes: { <path>: [size, files, folders, sure] } } (a folder the index does not know: left out)
        "sizes" => Ok(match path(a, "dir") {
            Some(d) => {
                look(s, &d);
                // (Asked before the figures are read: a change taken in between the two would call the old ones sure.)
                let sure = !s.provisional(&d);
                let got = s.with(|ix| Some((ix.folder_total(&d)?, ix.child_totals(&d)?)));
                match got {
                    None => obj(vec![("known", J::Bool(false))]),
                    Some((t, kids)) => obj(vec![
                        ("known", J::Bool(true)),
                        ("sure", J::Bool(sure)),
                        ("total", total(&t)),
                        ("sizes", J::Obj(kids.into_iter().map(|(n, t)| (n, triple(&t, None))).collect())),
                    ]),
                }
            }
            None => {
                let ps = list(a, "paths");
                let got: Vec<(String, Total)> = s.with(|ix| ps.into_iter().filter_map(|p| ix.folder_total(Path::new(&p)).map(|t| (p, t))).collect());
                obj(vec![("sizes", J::Obj(got.into_iter().map(|(p, t)| { let sure = !s.provisional(Path::new(&p)); (p, triple(&t, Some(sure))) }).collect()))])
            }
        }),
        // { path, limit? } → { known, sure, total, entries (the largest first), more: { size, files, folders } }
        "children" => {
            let p = path(a, "path").ok_or("args: «path» missing")?;
            let sure = !s.provisional(&p);
            Ok(match s.with(|ix| ix.children_by_size(&p, natural(a, "limit").unwrap_or(0) as usize)) {
                None => obj(vec![("known", J::Bool(false))]),
                Some(c) => children(&c, sure),
            })
        }
        // { path, oldBefore?, oldMin?, rows?, folders?, same?, sameMin? } → the storage page's summary (KtFileWalk.analyze's
        // shape), `sure`, and `same`: [{ size, files }] — files of one size, not compared
        "summary" => {
            let p = path(a, "path").ok_or("args: «path» missing")?;
            let d = SummaryAsk::default();
            let ask = SummaryAsk {
                old_before: int(a, "oldBefore").unwrap_or(d.old_before),
                old_min: natural(a, "oldMin").unwrap_or(d.old_min),
                rows: natural(a, "rows").map_or(d.rows, |n| n.min(2000) as usize),
                folders: natural(a, "folders").map_or(d.folders, |n| n.min(2000) as usize),
                same: natural(a, "same").map_or(d.same, |n| n.min(2000) as usize),
                same_min: natural(a, "sameMin").unwrap_or(d.same_min),
            };
            let sure = !s.provisional(&p);
            Ok(match s.with(|ix| ix.summary(&p, &ask)) {
                None => obj(vec![("known", J::Bool(false))]),
                Some(x) => summary(&x, sure),
            })
        }
        // { paths } the shell's own work ended at these places: each is looked at again (a folder with all in it)
        "changed" => {
            let mut ch = Vec::new();
            for p in list(a, "paths").into_iter().map(PathBuf::from) {
                match StdFs.lstat(&p) {
                    Ok(meta) => {
                        ch.push(Change::Created { path: p.clone(), meta });
                        if meta.is_dir && !meta.is_link {
                            ch.push(Change::Overflow { dir: p });
                        }
                    }
                    Err(_) => ch.push(Change::Removed { path: p }),
                }
            }
            let n = ch.len() as u64;
            if n > 0 {
                s.push_changes(ch);
            }
            Ok(num(n))
        }
        // { olderThan? } the storages last walked longer ago than that (ms; all when left out) are walked again
        "refresh" => Ok(num(s.refresh(int(a, "olderThan").unwrap_or(-1)) as u64)),
        "pause" => {
            s.set_paused(flag(a, "on"));
            Ok(J::Bool(true))
        }
        _ => Err(format!("no such method: {m}")),
    }
}

/// One folder compared with the disk by its date, and listed again when that differs (a storage's top: always).
fn look(s: &Service, d: &Path) {
    let Some((mtime, top)) = s.with(|ix| ix.lookup(d).map(|id| (ix.meta(id).mtime, ix.parent_of(id) == NONE))) else { return };
    let Ok(now) = StdFs.lstat(d) else { return };
    if !now.is_dir || now.is_link || (now.mtime == mtime && !top) {
        return;
    }
    let mut items = Vec::new();
    if StdFs.read_dir(d, &mut |n, m| items.push((n, m))).is_err() {
        return;
    }
    // (A folder in it keeps the date the index read it at: taken over here, what changed inside it would not be seen when
    // it is opened itself — and NTFS writes a folder's date into its parent's listing late, so a top never was sure.)
    s.with(|ix| {
        for (n, m) in items.iter_mut().filter(|(_, m)| m.is_dir) {
            if let Some(was) = ix.lookup(&d.join(&*n)).map(|c| ix.meta(c)).filter(|w| w.is_dir) {
                m.mtime = was.mtime;
            }
        }
    });
    // (Nothing new in a storage's top: nothing to change, so its figures stay sure.)
    let same = top && s.with(|ix| ix.lookup(d).is_some_and(|id| ix.children(id).count() == items.len() && items.iter().all(|(n, m)| ix.lookup(&d.join(n)).is_some_and(|c| ix.meta(c) == *m))));
    if !same {
        s.push_changes(vec![Change::Listed { dir: d.to_path_buf(), items }, Change::Modified { path: d.to_path_buf(), meta: now }]);
    }
}

fn status(s: &Service) -> J {
    let st = s.status();
    obj(vec![
        ("open", J::Bool(true)),
        ("busy", J::Bool(st.busy || st.pending)),
        ("paused", J::Bool(st.progress.paused)),
        // Every storage walked at least once: what is not found is not there.
        ("ready", J::Bool(!st.roots.is_empty() && st.roots.iter().all(|r| r.walked))),
        ("entries", num(st.stats.entries)),
        ("files", num(st.stats.files)),
        ("folders", num(st.stats.folders)),
        ("walked", num(st.progress.entries)),
        ("current", text(&st.progress.current_root)),
        ("fileBytes", num(st.file_bytes)),
        ("roots", J::Arr(st.roots.iter().map(|r| obj(vec![("path", text(&r.path)), ("entries", num(r.entries)), ("walked", J::Bool(r.walked)), ("at", J::num(r.last_walk_ms as f64)), ("unreadable", num(r.unreadable))])).collect())),
    ])
}

/// The page's question as a query (unknown words left aside).
pub fn query(a: &J) -> Query {
    let mut words = list(a, "kinds");
    let mut exts = list(a, "exts");
    if words.len() == 1 && words[0] == "apk" {
        words.clear();
        exts.extend(INSTALLERS.iter().map(|x| x.to_string()));
    }
    let kinds = words
        .iter()
        .filter_map(|w| match w.as_str() {
            "image" => Some(Kind::Picture),
            "doc" => Some(Kind::Document),
            "apk" => Some(Kind::Other),
            w => Kind::parse(w),
        })
        .collect();
    let mut t = a.get("text").and_then(|x| x.as_str()).unwrap_or("").to_string();
    t.truncate(t.char_indices().nth(512).map_or(t.len(), |(i, _)| i));
    Query {
        text: t,
        exts,
        kinds,
        under: path(a, "under"),
        // (Asked with `hidden: false`: names that begin with a dot, and all that lies in such a folder, stay out.)
        visible: a.get("hidden").is_some_and(|x| !x.truthy()),
        size_min: natural(a, "sizeMin"),
        size_max: natural(a, "sizeMax"),
        mtime_min: int(a, "after"),
        mtime_max: int(a, "before"),
        sort: match a.get("sort").and_then(|x| x.as_str()).unwrap_or("") {
            "name" => SortKey::Name,
            "path" => SortKey::Path,
            "size" => SortKey::Size,
            "date" => SortKey::Modified,
            _ => SortKey::Relevance,
        },
        descending: flag(a, "desc"),
        limit: natural(a, "limit").map_or(200, |n| n.clamp(1, 5000) as usize),
        ..Query::default()
    }
}

#[allow(clippy::too_many_arguments)]
fn entry(name: &str, path: &Path, dir: bool, link: bool, kind: &str, size: u64, files: Option<u64>, mtime: i64) -> J {
    let mut v = vec![("name", J::s(name)), ("path", text(path)), ("dir", J::Bool(dir)), ("size", num(size)), ("mtime", J::num(mtime as f64)), ("kind", J::s(kind))];
    if !dir {
        v.push(("ext", J::s(ext_of(&name.to_lowercase()))));
    }
    if let Some(n) = files {
        v.push(("files", num(n)));
    }
    if link {
        v.push(("link", J::Bool(true)));
    }
    obj(v)
}
fn row(r: &Row) -> J {
    entry(&r.name, &r.path, r.is_dir, r.is_link, r.kind, r.size, if r.is_dir { Some(r.files) } else { None }, r.mtime)
}
fn rows(v: &[Row]) -> J {
    J::Arr(v.iter().map(row).collect())
}
fn total(t: &Total) -> J {
    obj(vec![("size", num(t.bytes)), ("files", num(t.files)), ("folders", num(t.folders))])
}
fn triple(t: &Total, sure: Option<bool>) -> J {
    let mut v = vec![num(t.bytes), num(t.files), num(t.folders)];
    v.extend(sure.map(J::Bool));
    J::Arr(v)
}
fn children(c: &Children, sure: bool) -> J {
    obj(vec![("known", J::Bool(true)), ("sure", J::Bool(sure)), ("total", total(&c.total)), ("entries", rows(&c.rows)), ("more", total(&c.more))])
}
fn summary(x: &Summary, sure: bool) -> J {
    let part = |l: &Listed| (rows(&l.rows), num(l.bytes), num(l.files));
    let (shots, shots_size, shots_n) = part(&x.screenshots);
    let (temp, temp_size, temp_n) = part(&x.leftovers);
    let (old, old_size, old_n) = part(&x.old);
    let (apks, apks_size, apks_n) = part(&x.installers);
    obj(vec![
        ("known", J::Bool(true)),
        ("sure", J::Bool(sure)),
        ("total", num(x.total.bytes)),
        ("files", num(x.total.files)),
        ("kinds", J::Arr(x.kinds.iter().map(|(k, b, n)| obj(vec![("kind", J::s(k)), ("size", num(*b)), ("count", num(*n))])).collect())),
        ("folders", J::Arr(x.folders.iter().map(|r| obj(vec![("path", text(&r.path)), ("size", num(r.size)), ("count", num(r.files))])).collect())),
        ("largest", rows(&x.largest.rows)),
        ("old", old),
        ("oldSize", old_size),
        ("oldCount", old_n),
        ("screenshots", shots),
        ("screenshotsSize", shots_size),
        ("screenshotsCount", shots_n),
        ("temp", temp),
        ("tempSize", temp_size),
        ("tempCount", temp_n),
        ("apks", apks),
        ("apksSize", apks_size),
        ("apksCount", apks_n),
        ("same", J::Arr(x.same.iter().map(|(b, f)| obj(vec![("size", num(*b)), ("files", rows(f))])).collect())),
    ])
}
