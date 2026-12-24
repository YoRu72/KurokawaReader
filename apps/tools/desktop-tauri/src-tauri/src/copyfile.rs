// A file put on the clipboard as a file, to be pasted into a chat or a folder (the page: ui/copyFile.ts, a finished
// GIF). Handed to the system's own tool, the path never inside a script's text; std only.
use std::path::Path;
use std::process::{Command, Stdio};

#[cfg(windows)]
fn job(p: &Path) -> Vec<Command> {
    use std::os::windows::process::CommandExt;
    let shell = std::env::var_os("SystemRoot")
        .map(|r| Path::new(&r).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe"))
        .filter(|x| x.is_file())
        .unwrap_or_else(|| "powershell.exe".into());
    let mut c = Command::new(shell);
    c.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", "Set-Clipboard -LiteralPath $env:KT_COPY_FILE -ErrorAction Stop"])
        .env("KT_COPY_FILE", p)
        .creation_flags(0x0800_0000);
    vec![c]
}

#[cfg(target_os = "macos")]
fn job(p: &Path) -> Vec<Command> {
    let mut c = Command::new("osascript");
    c.args(["-e", "on run a", "-e", "set the clipboard to (POSIX file (item 1 of a))", "-e", "end run"]).arg(p);
    vec![c]
}

/// The path as a file: address (what is not a plain letter or digit written %XX).
#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn address(p: &str) -> String {
    let mut s = String::from("file://");
    for b in p.bytes() {
        if b.is_ascii_alphanumeric() || b"/-._~".contains(&b) {
            s.push(b as char);
        } else {
            s.push_str(&format!("%{b:02X}"));
        }
    }
    s
}

#[cfg(all(unix, not(target_os = "macos")))]
fn job(p: &Path) -> Vec<Command> {
    let a = format!("{}\r\n", address(&p.to_string_lossy()));
    let mut w = Command::new("wl-copy");
    w.args(["--type", "text/uri-list", "--", &a]);
    // (xclip reads the address from what is written to it; `sh` only passes it on.)
    let mut x = Command::new("sh");
    x.args(["-c", "printf %s \"$1\" | xclip -selection clipboard -t text/uri-list", "sh", &a]);
    if std::env::var_os("WAYLAND_DISPLAY").is_some() { vec![w, x] } else { vec![x, w] }
}

/// The file at `path` on the clipboard.
pub fn copy(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    if !p.is_absolute() || !p.is_file() {
        return Err("notFound".into());
    }
    let mut why = String::from("unsupported");
    for mut c in job(p) {
        match c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status() {
            Ok(s) if s.success() => return Ok(()),
            Ok(s) => why = format!("clipboard {}", s.code().unwrap_or(-1)),
            Err(e) => why = e.to_string(),
        }
    }
    Err(why)
}

#[cfg(test)]
mod tests {
    #[test]
    fn addresses() {
        assert_eq!(super::address("/a b/ç#1.gif"), "file:///a%20b/%C3%A7%231.gif");
    }
    #[test]
    fn only_a_file_that_is_there() {
        assert_eq!(super::copy("nowhere.gif"), Err("notFound".into()));
        assert_eq!(super::copy("/no/such/file.gif"), Err("notFound".into()));
    }
}
