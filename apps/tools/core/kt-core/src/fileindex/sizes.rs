//! What takes the room, answered from the index: the total of every folder (all that lies below it), a folder's
//! children by size, and the storage page's summary (kinds, the largest and the old files, screenshots, leftovers,
//! installers, files of equal size to look for doubles among). No disk is read. The totals of all folders are summed
//! once per state of the index and kept until it changes.
//!
//! The numbers are as good as the index: `Service::provisional` says whether a walk of that place is still to come.
//! A file rewritten in place since the last walk keeps its old size here, so nothing is ever deleted on these figures
//! alone (the engine reads each file again first).
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::fold::{ext_of, fold, Kind};
use super::store::{EntryId, Index, F_DEAD, F_DIR, F_LINK, NONE};

/// Every folder's total, by slot.
pub struct Totals {
    gen: u64,
    bytes: Vec<u64>,
    files: Vec<u32>,
    folders: Vec<u32>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Total {
    pub bytes: u64,
    pub files: u64,
    pub folders: u64,
}

/// One file or folder in a list; a folder's `size` and `files` are its total.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Row {
    pub name: String,
    pub path: PathBuf,
    pub is_dir: bool,
    pub is_link: bool,
    pub kind: &'static str,
    pub size: u64,
    pub files: u64,
    pub mtime: i64,
}

/// A folder's children, the largest first: `rows` the first of them, `more` what the others hold together.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Children {
    pub total: Total,
    pub rows: Vec<Row>,
    pub more: Total,
}

/// A list's rows (largest first) and what all of its files come to, those not listed included.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Listed {
    pub rows: Vec<Row>,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Clone, Debug)]
pub struct SummaryAsk {
    /// Files last changed before this (milliseconds since 1970) and of `old_min` bytes or more are «old».
    pub old_before: i64,
    pub old_min: u64,
    /// The most rows of a list, and of the folders'.
    pub rows: usize,
    pub folders: usize,
    /// The most groups of files of one size (0: not looked for), of `same_min` bytes or more.
    pub same: usize,
    pub same_min: u64,
}

impl Default for SummaryAsk {
    fn default() -> SummaryAsk {
        SummaryAsk { old_before: 0, old_min: 1 << 20, rows: 60, folders: 40, same: 0, same_min: 64 << 10 }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Summary {
    pub total: Total,
    /// (image, video, audio, doc, archive, apk, other; bytes, files), the largest first, those with no file left out.
    pub kinds: Vec<(&'static str, u64, u64)>,
    pub folders: Vec<Row>,
    pub largest: Listed,
    pub old: Listed,
    pub screenshots: Listed,
    pub leftovers: Listed,
    pub installers: Listed,
    /// Files of one size, the group that could free most first: candidates only, their bytes not compared.
    pub same: Vec<(u64, Vec<Row>)>,
}

/// Installers: a kind of their own on the page, not in the index.
pub(crate) const INSTALLERS: [&str; 10] = ["apk", "apks", "xapk", "apkm", "exe", "msi", "dmg", "deb", "rpm", "appimage"];

/// The kinds under the names the page's analyzer has.
pub(crate) fn kind_word(k: Kind, folded_name: &str) -> &'static str {
    match k {
        Kind::Folder => "folder",
        Kind::Picture => "image",
        Kind::Video => "video",
        Kind::Audio => "audio",
        Kind::Document => "doc",
        Kind::Archive => "archive",
        Kind::Other if INSTALLERS.contains(&ext_of(folded_name)) => "apk",
        Kind::Other => "other",
    }
}
fn kind_name(ix: &Index, id: EntryId) -> &'static str {
    kind_word(ix.kind(id), ix.folded(id))
}
const KINDS: [&str; 7] = ["image", "video", "audio", "doc", "archive", "apk", "other"];

/// The largest few of many.
struct Top {
    most: usize,
    heap: BinaryHeap<Reverse<(u64, Reverse<u32>)>>,
    bytes: u64,
    files: u64,
}
impl Top {
    fn new(most: usize) -> Top {
        Top { most, heap: BinaryHeap::with_capacity(most + 1), bytes: 0, files: 0 }
    }
    fn add(&mut self, size: u64, id: EntryId) {
        self.bytes += size;
        self.files += 1;
        self.heap.push(Reverse((size, Reverse(id))));
        if self.heap.len() > self.most {
            self.heap.pop();
        }
    }
    fn ids(self) -> Vec<EntryId> {
        // (into_sorted_vec: ascending by Reverse — the largest first, the older slot first among equals.)
        self.heap.into_sorted_vec().into_iter().map(|Reverse((_, Reverse(id)))| id).collect()
    }
    fn listed(self, ix: &Index) -> Listed {
        let (bytes, files) = (self.bytes, self.files);
        Listed { rows: self.ids().into_iter().map(|id| ix.size_row(id, None)).collect(), bytes, files }
    }
}

const IN_LEFTOVER: u8 = 1;
const IN_SHOTS: u8 = 2;

impl Index {
    /// Every folder's total, summed once per state of the index.
    pub fn totals(&self) -> Arc<Totals> {
        let mut kept = self.totals.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(t) = kept.as_ref().filter(|t| t.gen == self.gen) {
            return t.clone();
        }
        let n = self.slots();
        let mut t = Totals { gen: self.gen, bytes: vec![0; n], files: vec![0; n], folders: vec![0; n] };
        // Every folder before what is in it, then summed from the last to the first.
        let mut order: Vec<u32> = self.roots.iter().map(|r| r.id).collect();
        let mut at = 0;
        while at < order.len() {
            let d = order[at];
            at += 1;
            for c in self.children(d) {
                let i = c as usize;
                if self.flags[i] & F_DIR != 0 && self.flags[i] & F_LINK == 0 {
                    order.push(c);
                    t.folders[d as usize] += 1;
                } else if self.flags[i] & F_LINK == 0 {
                    t.bytes[d as usize] += self.size[i];
                    t.files[d as usize] += 1;
                }
            }
        }
        for &d in order.iter().rev() {
            let (i, p) = (d as usize, self.parent[d as usize]);
            if p != NONE {
                let p = p as usize;
                t.bytes[p] += t.bytes[i];
                t.files[p] += t.files[i];
                t.folders[p] += t.folders[i];
            }
        }
        let t = Arc::new(t);
        *kept = Some(t.clone());
        t
    }

    fn total_of(&self, t: &Totals, id: EntryId) -> Total {
        let i = id as usize;
        Total { bytes: t.bytes[i], files: t.files[i] as u64, folders: t.folders[i] as u64 }
    }

    /// A folder's total; None when the index has no such folder.
    pub fn folder_total(&self, path: &Path) -> Option<Total> {
        let id = self.lookup(path).filter(|&i| self.meta(i).is_dir)?;
        Some(self.total_of(&self.totals(), id))
    }

    /// Every folder straight in this one, by name, with its total.
    pub fn child_totals(&self, path: &Path) -> Option<Vec<(String, Total)>> {
        let id = self.lookup(path).filter(|&i| self.meta(i).is_dir)?;
        let t = self.totals();
        Some(self.children(id).filter(|&c| self.flags[c as usize] & (F_DIR | F_LINK) == F_DIR).map(|c| (self.name(c), self.total_of(&t, c))).collect())
    }

    fn size_row(&self, id: EntryId, t: Option<&Totals>) -> Row {
        let m = self.meta(id);
        let (size, files) = match t {
            // (A link takes no room of its own: what it points to is counted where it lies.)
            _ if m.is_link => (0, 0),
            Some(t) if m.is_dir => (t.bytes[id as usize], t.files[id as usize] as u64),
            _ => (m.size, 1),
        };
        Row { name: self.name(id), path: self.path_of(id), is_dir: m.is_dir, is_link: m.is_link, kind: kind_name(self, id), size, files, mtime: m.mtime }
    }

    /// The children of a folder by the room they take, at most `limit` of them (0: 200).
    pub fn children_by_size(&self, path: &Path, limit: usize) -> Option<Children> {
        let id = self.lookup(path).filter(|&i| self.meta(i).is_dir)?;
        let t = self.totals();
        let mut kids: Vec<(u64, u32)> = self
            .children(id)
            .map(|c| {
                let i = c as usize;
                (if self.flags[i] & F_LINK != 0 { 0 } else if self.flags[i] & F_DIR != 0 { t.bytes[i] } else { self.size[i] }, c)
            })
            .collect();
        kids.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| self.folded(a.1).cmp(self.folded(b.1))).then(a.1.cmp(&b.1)));
        let limit = if limit == 0 { 200 } else { limit };
        let mut out = Children { total: self.total_of(&t, id), ..Children::default() };
        for (n, &(size, c)) in kids.iter().enumerate() {
            if n < limit {
                out.rows.push(self.size_row(c, Some(&t)));
                continue;
            }
            out.more.bytes += size;
            let i = c as usize;
            if self.flags[i] & F_LINK != 0 {
                continue;
            }
            if self.flags[i] & F_DIR != 0 {
                out.more.files += t.files[i] as u64;
                out.more.folders += t.folders[i] as u64 + 1;
            } else {
                out.more.files += 1;
            }
        }
        Some(out)
    }

    /// The storage page's summary of all that lies below `path`.
    pub fn summary(&self, path: &Path, ask: &SummaryAsk) -> Option<Summary> {
        let top = self.lookup(path).filter(|&i| self.meta(i).is_dir)?;
        let t = self.totals();
        let mut kinds = [(0u64, 0u64); KINDS.len()];
        let (mut largest, mut old, mut shots, mut left, mut inst) = (Top::new(ask.rows), Top::new(ask.rows), Top::new(ask.rows), Top::new(ask.rows), Top::new(ask.rows));
        let mut folders = Top::new(ask.folders);
        let mut sizes: HashMap<u64, u32> = HashMap::new();
        let mut stack: Vec<(u32, u8)> = vec![(top, place_of(path))];
        while let Some((d, place)) = stack.pop() {
            for c in self.children(d) {
                let i = c as usize;
                if self.flags[i] & (F_LINK | F_DEAD) != 0 {
                    continue;
                }
                if self.flags[i] & F_DIR != 0 {
                    if t.files[i] > 0 {
                        folders.add(t.bytes[i], c);
                    }
                    stack.push((c, place | dir_place(self.folded(c))));
                    continue;
                }
                let size = self.size[i];
                let kind = kind_name(self, c);
                if let Some(k) = KINDS.iter().position(|x| *x == kind) {
                    kinds[k].0 += size;
                    kinds[k].1 += 1;
                }
                largest.add(size, c);
                if self.mtime[i] < ask.old_before && size >= ask.old_min {
                    old.add(size, c);
                }
                let name = self.folded(c);
                if place & IN_SHOTS != 0 || name.starts_with("screenshot") {
                    shots.add(size, c);
                }
                if place & IN_LEFTOVER != 0 || matches!(ext_of(name), "part" | "ktpart" | "tmp" | "temp" | "crdownload" | "log") {
                    left.add(size, c);
                }
                if kind == "apk" {
                    inst.add(size, c);
                }
                if ask.same > 0 && size >= ask.same_min.max(1) {
                    *sizes.entry(size).or_insert(0) += 1;
                }
            }
        }
        let mut ks: Vec<(&'static str, u64, u64)> = KINDS.iter().zip(kinds).filter(|(_, k)| k.1 > 0).map(|(n, k)| (*n, k.0, k.1)).collect();
        ks.sort_by(|a, b| b.1.cmp(&a.1));
        Some(Summary {
            total: self.total_of(&t, top),
            kinds: ks,
            folders: folders.ids().into_iter().map(|id| self.size_row(id, Some(&t))).collect(),
            largest: largest.listed(self),
            old: old.listed(self),
            screenshots: shots.listed(self),
            leftovers: left.listed(self),
            installers: inst.listed(self),
            same: if ask.same > 0 { self.same_size(top, sizes, ask.same) } else { Vec::new() },
        })
    }

    /// The groups of files of one size, the one that could free most first.
    fn same_size(&self, top: EntryId, sizes: HashMap<u64, u32>, most: usize) -> Vec<(u64, Vec<Row>)> {
        let mut g: Vec<(u64, u32)> = sizes.into_iter().filter(|x| x.1 > 1).collect();
        g.sort_unstable_by(|a, b| (b.0.saturating_mul(b.1 as u64 - 1)).cmp(&a.0.saturating_mul(a.1 as u64 - 1)).then(b.0.cmp(&a.0)));
        g.truncate(most);
        let mut out: Vec<(u64, Vec<Row>)> = g.iter().map(|x| (x.0, Vec::with_capacity(x.1 as usize))).collect();
        let at: HashMap<u64, usize> = g.iter().enumerate().map(|(i, x)| (x.0, i)).collect();
        let mut stack = vec![top];
        while let Some(d) = stack.pop() {
            for c in self.children(d) {
                let i = c as usize;
                if self.flags[i] & F_LINK != 0 {
                    continue;
                }
                if self.flags[i] & F_DIR != 0 {
                    stack.push(c);
                } else if let Some(&k) = at.get(&self.size[i]) {
                    out[k].1.push(self.size_row(c, None));
                }
            }
        }
        out
    }
}

/// Where the asked folder itself lies (inside a cache, among the screenshots).
fn place_of(path: &Path) -> u8 {
    path.components().fold(0, |p, c| p | dir_place(&fold(&c.as_os_str().to_string_lossy())))
}

/// What a folder of this (folded) name holds: leftovers, screenshots.
fn dir_place(name: &str) -> u8 {
    match name {
        "cache" | ".cache" | ".thumbnails" | ".kurokawa-trash" => IN_LEFTOVER,
        "screenshots" => IN_SHOTS,
        n if n.starts_with(".trash") => IN_LEFTOVER,
        _ => 0,
    }
}
