// The main window's page ended by itself (its web process crashed or was closed for memory), as native/android's
// onRenderProcessGone has it on a phone: WebView2 shows its own error page and says so — the picture mpv draws outside
// the page is stopped (it played on, unseen and with nothing left to stop it), and the page opened again where it was,
// once: a page that ends again within a minute stays on WebView2's error page rather than turning in a circle.
// (Downloads live in this program, not in the page: they go on either way.)
use tauri::AppHandle;

/// Whether a page that ended `now` is opened again, the last time that was done being `last` (both in ms).
#[cfg_attr(not(all(windows, feature = "wv2", kt_wv2_single)), allow(dead_code))]
pub fn again(last: Option<u64>, now: u64) -> bool {
    last.map_or(true, |l| now.saturating_sub(l) > 60_000)
}

pub fn watch(app: &AppHandle) {
    #[cfg(all(windows, feature = "wv2", kt_wv2_single))]
    {
        use tauri::Manager;
        if let Some(w) = app.get_webview_window("main") {
            let a = app.clone();
            let _ = w.with_webview(move |pw| wv2(pw, a));
        }
    }
    let _ = app;
}

#[cfg(all(windows, feature = "wv2", kt_wv2_single))]
fn wv2(pw: tauri::webview::PlatformWebview, app: AppHandle) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED};
    let t0 = std::time::Instant::now();
    let mut last: Option<u64> = None;
    unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        let handler = webview2_com::ProcessFailedEventHandler::create(Box::new(move |sender, args| {
            let (Some(sender), Some(args)) = (sender, args) else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            args.ProcessFailedKind(&mut kind)?;
            if kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                return Ok(());
            }
            let now = t0.elapsed().as_millis() as u64;
            eprintln!("[kt::page] the page's process ended");
            let a = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::mpvwin::kt_mpv_close(a).await;
            });
            if again(last, now) {
                last = Some(now);
                sender.Reload()?;
            }
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.add_ProcessFailed(&handler, &mut token);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn opened_again_once_a_minute() {
        assert!(super::again(None, 5));
        assert!(!super::again(Some(1_000), 40_000));
        assert!(super::again(Some(1_000), 62_000));
    }
}
