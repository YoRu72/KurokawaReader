//! The computer's crash report for the next start: a panic hook that writes what panicked, where and the backtrace
//! to `<dir>/panic.txt` (bounded), and a «running» marker written at start and removed at a normal exit — so the next
//! start can tell «it crashed» (the report) from «it did not close normally» (the marker alone: killed, the power
//! gone). The shell (src-tauri crashreport glue in main.rs) calls `start` in its setup, `clean_exit` at RunEvent::Exit
//! and hands `take` to the page as kt:lastCrash → { text, unclean }. std only:
//! `rustc --edition 2021 --test src/crashlog.rs`.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

pub const PANIC_FILE: &str = "panic.txt";
pub const RUNNING_FILE: &str = "running";
const MAX_REPORT: usize = 64 * 1024;

/// What the last run left: its panic report, and whether it ended without a normal exit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Previous {
    pub text: Option<String>,
    pub unclean: bool,
}

static PENDING: OnceLock<Mutex<Option<Previous>>> = OnceLock::new();
static DIR: OnceLock<PathBuf> = OnceLock::new();

/// `s` cut to at most `max` bytes, on a character's edge.
pub fn cap(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    let mut end = max;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n[cut at {} bytes]", &s[..end], max)
}

/// The report's text, as the page shows and sends it.
pub fn report_text(version: &str, platform: &str, message: &str, location: Option<&str>, backtrace: &str) -> String {
    let mut out = format!("Rust panic in Kurokawa Tools {} on {}\n", cap(version, 128), cap(platform, 128));
    out.push_str(&format!("message: {}\n", cap(message, 4096)));
    if let Some(l) = location {
        out.push_str(&format!("at: {}\n", cap(l, 1024)));
    }
    let bt = backtrace.trim();
    if !bt.is_empty() && bt != "disabled backtrace" {
        out.push_str("backtrace:\n");
        out.push_str(&cap(bt, 48 * 1024));
        out.push('\n');
    }
    cap(&out, MAX_REPORT)
}

/// What `dir` holds from the last run (read before this run's marker is written).
pub fn read_previous(dir: &Path) -> Previous {
    let text = std::fs::read(dir.join(PANIC_FILE)).ok().filter(|b| !b.is_empty()).map(|b| {
        let from = b.len().saturating_sub(MAX_REPORT);
        String::from_utf8_lossy(&b[from..]).into_owned()
    });
    Previous { text, unclean: dir.join(RUNNING_FILE).exists() }
}

/// At start: the last run's report kept for `take`, this run's marker written, the panic hook installed (once).
pub fn start(dir: &Path, version: &str, platform: &str) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("crash folder: {e}"))?;
    let prev = read_previous(dir);
    let _ = PENDING.set(Mutex::new(Some(prev)));
    // (Held now; the file cleared so this run's own panic is written whole.)
    let _ = std::fs::remove_file(dir.join(PANIC_FILE));
    let _ = DIR.set(dir.to_path_buf());
    std::fs::write(dir.join(RUNNING_FILE), std::process::id().to_string()).map_err(|e| format!("running marker: {e}"))?;
    install_hook(dir.join(PANIC_FILE), version.to_string(), platform.to_string());
    Ok(())
}

fn install_hook(path: PathBuf, version: String, platform: String) {
    static INSTALLED: OnceLock<()> = OnceLock::new();
    if INSTALLED.set(()).is_err() {
        return;
    }
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let p = info.payload();
        let message = p
            .downcast_ref::<&str>()
            .map(|s| (*s).to_string())
            .or_else(|| p.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "Rust panic".to_string());
        let location = info.location().map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()));
        let thread = std::thread::current().name().unwrap_or("unnamed").to_string();
        let bt = std::backtrace::Backtrace::force_capture().to_string();
        let text = report_text(&version, &platform, &format!("{message} (thread {thread})"), location.as_deref(), &bt);
        // (The first panic kept: a second one, from unwinding, would hide the cause.)
        static WROTE: AtomicBool = AtomicBool::new(false);
        if !WROTE.swap(true, Ordering::SeqCst) {
            let _ = std::fs::write(&path, text.as_bytes());
        }
        previous(info);
    }));
}

/// A normal exit: the marker removed.
pub fn clean_exit() {
    if let Some(d) = DIR.get() {
        let _ = std::fs::remove_file(d.join(RUNNING_FILE));
    }
}

/// The last run's report, once.
pub fn take() -> Previous {
    PENDING.get().and_then(|m| m.lock().ok().and_then(|mut g| g.take())).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kt-crashlog-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn report_is_bounded_and_named() {
        let t = report_text("0.27.5", "windows", &"x".repeat(10_000), Some("src/a.rs:1:2"), "0: main\n1: start");
        assert!(t.starts_with("Rust panic in Kurokawa Tools 0.27.5 on windows\n"));
        assert!(t.contains("at: src/a.rs:1:2\n") && t.contains("backtrace:\n0: main"));
        assert!(t.contains("[cut at 4096 bytes]"));
        assert!(!report_text("1", "linux", "m", None, "disabled backtrace").contains("backtrace:"));
        let big = report_text("1", "linux", "m", None, &"é".repeat(100_000));
        assert!(big.len() <= MAX_REPORT + 40);
    }

    #[test]
    fn cap_keeps_char_edges() {
        assert_eq!(cap("abc", 5), "abc");
        assert!(cap("ééé", 3).starts_with("é\n"));
    }

    #[test]
    fn previous_run_read() {
        let d = tmp("prev");
        assert_eq!(read_previous(&d), Previous { text: None, unclean: false });
        std::fs::write(d.join(RUNNING_FILE), "1").unwrap();
        assert_eq!(read_previous(&d), Previous { text: None, unclean: true });
        std::fs::write(d.join(PANIC_FILE), "boom").unwrap();
        assert_eq!(read_previous(&d), Previous { text: Some("boom".into()), unclean: true });
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn hook_writes_then_next_start_takes_it_once() {
        let d = tmp("hook");
        std::fs::write(d.join(RUNNING_FILE), "old").unwrap();
        std::fs::write(d.join(PANIC_FILE), "last run's panic").unwrap();
        start(&d, "9.9.9", "testos").unwrap();
        // (This run's marker written; the last run's left-over marker seen.)
        assert!(d.join(RUNNING_FILE).exists());
        let r = std::panic::catch_unwind(|| panic!("kaboom {}", 42));
        assert!(r.is_err());
        let text = std::fs::read_to_string(d.join(PANIC_FILE)).unwrap();
        assert!(text.contains("Kurokawa Tools 9.9.9 on testos") && text.contains("message: kaboom 42"), "{text}");
        assert!(text.contains("crashlog.rs:"), "{text}");
        let first = take();
        assert_eq!(first, Previous { text: Some("last run's panic".into()), unclean: true });
        assert_eq!(take(), Previous::default());
        clean_exit();
        assert!(!d.join(RUNNING_FILE).exists());
        // (The next start would see this run's report.)
        assert!(read_previous(&d).text.unwrap().contains("kaboom 42"));
        let _ = std::fs::remove_dir_all(&d);
    }
}
