//! kt:saveBytes's path rule: a file the page writes (a saved frame) goes only under the app's download folder.
//! `dir` is relative to that folder («Screenshots/<Show>», «/» or «\» between parts); `name` is one file name.
use std::path::{Path, PathBuf};

const BAD: &[char] = &['<', '>', ':', '"', '|', '?', '*'];

fn part_ok(s: &str) -> bool {
    !s.is_empty() && s != "." && s != ".." && s.len() <= 255 && !s.chars().any(|c| c.is_control() || BAD.contains(&c)) && !s.ends_with(' ') && !s.ends_with('.')
}

/// `root`/`dir`/`name`, or why not: no `..`, no absolute `dir` (nor a drive), no separator in `name`.
pub fn confine(root: &Path, dir: &str, name: &str) -> Result<PathBuf, String> {
    if name.contains('/') || name.contains('\\') || !part_ok(name) {
        return Err(format!("not a file name: {}", name));
    }
    if dir.starts_with('/') || dir.starts_with('\\') || dir.contains(':') || Path::new(dir).is_absolute() {
        return Err(format!("not a folder inside the download folder: {}", dir));
    }
    let mut p = root.to_path_buf();
    for s in dir.split(|c| c == '/' || c == '\\').filter(|s| !s.is_empty()) {
        if !part_ok(s) {
            return Err(format!("not a folder inside the download folder: {}", dir));
        }
        p.push(s);
    }
    p.push(name);
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inside_the_root() {
        let r = Path::new("/d/Kurokawa");
        assert_eq!(confine(r, "Screenshots/Frieren", "a 01.02.003.png").unwrap(), Path::new("/d/Kurokawa/Screenshots/Frieren/a 01.02.003.png"));
        assert_eq!(confine(r, "Screenshots\\فريرن", "x.png").unwrap(), Path::new("/d/Kurokawa/Screenshots/فريرن/x.png"));
        assert_eq!(confine(r, "", "x.png").unwrap(), Path::new("/d/Kurokawa/x.png"));
    }

    #[test]
    fn refused() {
        let r = Path::new("/d/Kurokawa");
        for (d, n) in [("..", "x.png"), ("Screenshots/../..", "x.png"), ("/etc", "x.png"), ("\\x", "x.png"), ("C:/x", "x.png"), ("C:", "x.png"), ("a/./b", "x.png"), ("Screenshots", "a/b.png"), ("Screenshots", "a\\b.png"), ("Screenshots", ".."), ("Screenshots", ""), ("Screenshots", "a\u{0}.png"), ("Screenshots", "c:x.png")] {
            assert!(confine(r, d, n).is_err(), "{} {}", d, n);
        }
    }
}
