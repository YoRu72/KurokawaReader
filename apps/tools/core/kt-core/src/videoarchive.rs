//! The videos downloaded before, by their one name (src/video/archiveKey.ts): a line each — name, when, title — in a file
//! the engine keeps, so a list says which of its videos are here already, after a restart and with the page closed. The
//! phone's copy is KtVideoArchive.java.

pub const MAX: usize = 20_000;
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub key: String,
    pub at: u64,
    pub title: String,
}
fn plain(s: &str, max: usize) -> String {
    s.chars().map(|c| if c.is_control() { ' ' } else { c }).take(max).collect::<String>().trim().to_string()
}
/// One line, or none for a name that is none.
pub fn line(key: &str, at: u64, title: &str) -> Option<String> {
    let k = plain(key, 400);
    if k.is_empty() {
        None
    } else {
        Some(format!("{}\t{}\t{}\n", k, at, plain(title, 200)))
    }
}
/// The file read: a name once, where it was written last; a line cut short by a crash is passed over.
pub fn read(text: &str) -> Vec<Entry> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<Entry> = text
        .lines()
        .rev()
        .filter_map(|l| {
            let mut p = l.splitn(3, '\t');
            let (key, at) = (p.next()?.trim(), p.next()?.trim().parse().ok()?);
            if key.is_empty() || !seen.insert(key.to_string()) {
                return None;
            }
            Some(Entry { key: key.to_string(), at, title: p.next().unwrap_or("").to_string() })
        })
        .take(MAX)
        .collect();
    out.reverse();
    out
}
pub fn write(xs: &[Entry]) -> String {
    xs.iter().skip(xs.len().saturating_sub(MAX)).filter_map(|e| line(&e.key, e.at, &e.title)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kept_and_read() {
        let mut f = line("youtube:abc", 5, "A\ttitle\nof two lines").unwrap();
        f.push_str(&line("vimeo:1", 6, "عنوان").unwrap());
        f.push_str(&line("youtube:abc", 9, "Again").unwrap());
        f.push_str("cut sho");
        let xs = read(&f);
        assert_eq!(xs.iter().map(|e| (e.key.as_str(), e.at, e.title.as_str())).collect::<Vec<_>>(), vec![("vimeo:1", 6, "عنوان"), ("youtube:abc", 9, "Again")]);
        assert_eq!(read(&write(&xs)), xs);
        assert_eq!(line(" \n", 1, "x"), None);
    }
    #[test]
    fn never_without_end() {
        let xs: Vec<Entry> = (0..MAX as u64 + 5).map(|i| Entry { key: format!("s:{}", i), at: i, title: String::new() }).collect();
        let back = read(&write(&xs));
        assert_eq!((back.len(), back[0].key.as_str()), (MAX, "s:5"));
    }
}
