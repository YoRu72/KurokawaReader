// Kurokawa Tools — the Tauri shell (stages P1–P3, beside the Electron one in ../../desktop): the same web UI
// (../../dist) in a window made here, with bridge.js run before the page's own scripts on every load so the page finds
// the same `window.kurokawaTools` the Electron preload gives it, and the download engine (aria2c beside the app,
// engine.rs) started in the background (see ../PORTING.md for what is ported so far). What both apps' shells share is
// the shared crate's (shared/shell-rs, `kurokawa_shell`); Tools' engine rules are kt-core's (apps/tools/core/kt-core).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// (Stage P6 part: the app's icon of the user's choosing — the shared crate's appicon.rs.)
mod appicon;
// (The bundled subtitle faces put in mpv's fonts folder at start.)
mod fontseed;
// (Stage P7: archives — the shared crate's archive.rs under Tools' kt:archive* channels.)
mod archives;
// (Tools 0.21 P11: the safe-extraction engine's commands over kt-core's extractjob.rs.)
mod extractcmds;
// (Tools 0.21: fast file search — kt-core's fileindex for the Files page's «Everywhere in my folders».)
mod filesearch;
// (0.21, device battery: the page's commands over kt-battery, its background, tray part, notices and start with the
// system — GPL-3.0-or-later, ../../../NOTICE.md.)
mod battery;
// (0.21 W3: the user's own device definitions and «Teach me this device» — listened to only.)
mod batdefs;
// (0.21, device battery, piece W4: «Report a device» and the command line, --battery-json and --battery-help.)
mod batreport;
mod sevenparse;
mod commands;
// (A file on the clipboard, to be pasted as a file.)
mod copyfile;
// (The torrent network check's UDP half — std only: a UDP tracker's connect, the DHT routers' find_node.)
mod netcheck;
// (0.21 P9: DNS over HTTPS — kt-core's dohchain put to work, the proxy aria2 uses.)
mod dohtools;
// (Stage P6: the computer's side of the downloads — tray, notices, hotkeys, keep-awake, when done, taskbar progress, the
// mini window, launches handed over, a Mac's menu bar; desklogic.rs its rules, std only.)
mod desklogic;
mod desktop;
// (Settings → Window and the tray's switches: on top, pause when minimised / in the background, the graphics back
// end, stremio: links, the memory line — winextras.rs; their rules winlogic.rs.)
mod winextras;
#[allow(dead_code)]
mod winlogic;
// (The player on the taskbar, the window's icon, the system's media controls — playbar.rs —; Discord's «Watching» —
// discord.rs.)
mod discord;
mod playbar;
// (The menu of the app's button on the taskbar: what to go on watching.)
mod jumplist;
// (Stage P6: kt:captureUrl and kt:siteWindow — the sign-in window and the site window.)
mod sitewin;
// (Stage P7: the in-app browser, kt:browse — its rules in the shared crate's browserlogic.rs.)
mod browser;
// (Its rules for what a page may open — the phone's too — and what it keeps.)
mod browsenav;
mod browserstore;
mod popguard;
// (Stage P8: the Wi-Fi share, the local API, the antivirus check — lanlogic.rs their rules, std only.)
mod lanlogic;
mod lanshare;
mod manga;
mod mangajobs;
mod mangarun;
// («Share over Wi-Fi»: sharelogic.rs its rules, the twin of the phone's KtShareServer.java.)
mod sharelogic;
mod wifisend;
// (The phone remote and the LAN finder — remotelogic.rs their rules, std only.)
mod remote;
mod remotelogic;
mod engine;
// (Stage P3: the recycle bin, free space, fonts, MEGA, the Files page's jobs.)
mod filecmds;
// (FONTNET-E: fetched fonts installed for this Windows account — the rule and steps, then the commands.)
mod fontkeep;
mod fontinstall;
// (FONTNET-G: a source's check page in a window of its own whose downloads the app picks up — rules, then commands.)
mod fontwin;
mod fontwindow;
// (Settings → Storage: the app's own temporary files, their size and «Clear»; swept at start — kt-core's tempsweep.rs.)
mod tempfiles;
mod rpc;
mod selftest;
// (Stage P3: the window's own title bar, the Reader's — the page draws it, src/ui/winbar.ts.)
mod titlebar;
mod trash;
// (Stage P8: the in-app updater — kt-core's updatelogic.rs decides.)
mod update;
// (Stage P4: torrent streaming and the local stream server — the engine behind one trait (aria2 today; librqbit only
// with `--features rqbit`), the server, its ffmpeg and proxy routes, the self-test's torrent and swarm.)
mod stream_engine;
// (Stage P4, the hybrid engine: aria2 for downloads, librqbit for a watched torrent's far seeks — hybridlogic.rs decides.)
mod hybridlogic;
mod stream_hybrid;
#[cfg(feature = "rqbit")]
mod stream_rqbit;
mod streamproxy;
mod castlink;
mod extplayer;
mod relaylogic;
mod streamserver;
mod streamtest;
mod torrentmake;
// (Stage P5: the video tools — yt-dlp, gallery-dl, ffmpeg and its pack, the transcode stream; kt-core's videotools.rs
// and vidjson.rs decide. vtfake.rs: the self-test's stand-in programs, active only in a self-test run. The transcode
// stream's /video and /audio are routes of P4's stream server — streamproxy.rs —, no server of their own.)
mod vtfake;
mod vtfetch;
mod vtffmpeg;
// (Tools 0.24: the Capture editor's clips — the planner, std only, and its job.)
mod burnplan;
mod vtburn;
// (Tools 0.24: the app's own GIF encoder's two-stage job — frames from ffmpeg, then the GIF by kt-core's gifenc.rs.)
mod vtgif;
// (Tools 0.24: the High-quality GIF add-on — a separate program from its own pack, run as a child; never linked in.)
mod vtgifpack;
mod vtarchive;
mod vtjobs;
mod vtkeep;
mod vtlive;
mod vtnext;
mod vtools;
mod vtproc;
mod vtselftest;
// (Screen translator — the last 8 channels: screentr.rs its windows, keys, tray, OCR helpers; screencap.rs the
// capture by each system's own facility; the rules in kt-core's screenlogic.rs.)
mod screencap;
mod screentr;
mod subpop;
mod svp;
// (Stage P9: the hand-over from the Electron build — its reading half, the engine's files carried before aria2c starts,
// CI's hand-over check (KTH_SELFTEST); kt-core's handoverlogic.rs decides.)
mod handover;
// (PC mpv, Windows: mpv inside the main window, under the page — the Android engine's twin; kt-core mpvrules.rs its rules.)
mod mpvwin;
mod pagefail;
// (Stage P9, after the hand-over: one program runs the downloads both sessions name — the owner file, its heartbeat;
// kt-core's ownerlogic.rs decides.)
mod ownerlock;
// (Start-up timing and the window's colour before the page paints — the Reader's boot.rs with Tools' names; its rules
// the Reader's bootlogic.rs, read in place.)
mod boot;
#[path = "../../../../reader/desktop-tauri/src-tauri/src/bootlogic.rs"]
mod bootlogic;
// (The hybrid — four losses against Electron closed by whichever native piece each system has, with an honest
// fallback; ../PORTING.md «Closed by the hybrid»: notifier.rs a notice's click, mediawatch.rs media told by content
// type, cookiecarry.rs the browser's sign-ins carried at the hand-over, packadopt.rs Electron's programs taken over;
// their rules in gaplogic.rs (std only); hybridtest.rs the self-test's side.)
mod cookiecarry;
mod gaplogic;
mod hybridtest;
mod mediawatch;
mod noticelogic;
mod notices;
mod notifier;
mod packadopt;
// (The original system — ../PORTING.md «The original Rust system — piece by piece»: the native pieces that replace the
// hybrid's stop-gaps, each behind its Cargo feature — wintoast.rs a toast from Rust (WinRT), macnotice.rs a Mac's
// notice centre with its delegate.)
#[cfg(all(windows, feature = "native-toast"))]
mod wintoast;
#[cfg(all(target_os = "macos", feature = "mac-unc"))]
mod macnotice;

use std::path::PathBuf;

use kurokawa_shell::{util, winstate};
use tauri::Manager;

/// desktop/main.cjs's createWindow: 1100×780 when nothing was saved, at least 420×560.
pub const WINDOW: winstate::Defaults = winstate::Defaults {
    width: 1100.0,
    height: 780.0,
    min_width: 420.0,
    min_height: 560.0,
};

/// The window kept inside its screen's work area — a size left on a bigger screen, or the default on a small one, never
/// past the screen nor under the taskbar.
fn fit_work_area(w: &tauri::WebviewWindow) {
    if w.is_maximized().unwrap_or(false) {
        return;
    }
    let Some(m) = w.current_monitor().ok().flatten().or_else(|| w.primary_monitor().ok().flatten()) else { return };
    let (Ok(outer), Ok(inner), Ok(pos)) = (w.outer_size(), w.inner_size(), w.outer_position()) else { return };
    let a = m.work_area();
    let (aw, ah) = (a.size.width as i32, a.size.height as i32);
    let (ow, oh) = (outer.width as i32, outer.height as i32);
    let (fw, fh) = (ow.min(aw), oh.min(ah));
    if (fw, fh) != (ow, oh) {
        let (dw, dh) = (ow - inner.width as i32, oh - inner.height as i32);
        let _ = w.set_size(tauri::PhysicalSize::new((fw - dw).max(1) as u32, (fh - dh).max(1) as u32));
    }
    let x = pos.x.clamp(a.position.x, a.position.x + aw - fw);
    let y = pos.y.clamp(a.position.y, a.position.y + ah - fh);
    if (x, y) != (pos.x, pos.y) {
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

/// The page's bridge (../../bridge.js), injected as the window's initialization script.
const BRIDGE_JS: &str = include_str!("../../bridge.js");

/// (Windows) The main window's WebView2 arguments when WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS is set (wry's defaults with
/// them after): a later window of the same profile must ask for the very same ones, or WebView2 refuses to make it
/// (0x8007139F) — mpvwin/pip.rs's floating window.
#[cfg(windows)]
pub fn main_browser_args() -> Option<String> {
    let extra = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok()?;
    let extra = extra.trim();
    if extra.is_empty() { None } else { Some(format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection {}", extra)) }
}

fn main() {
    // (Start-up timing: counted from here.)
    boot::mark_start();
    // (Stage P5, self-test runs only: this program started under the name yt-dlp / gallery-dl / ffmpeg / ffprobe
    // answers as that program and ends here — vtfake.rs; None at once otherwise. First, before any plugin: a stand-in
    // must never reach the single-instance hand-over.)
    if let Some(code) = vtfake::maybe_run() {
        std::process::exit(code);
    }
    // (Device battery, piece W4: --battery-json prints the devices and --battery-help the help, then the program ends —
    // before the single-instance guard, the window, the tray, the start with the system: a running copy is left alone.)
    if let Some(code) = batreport::run_cli() {
        std::process::exit(code);
    }
    // (SVP, when the user installed it: VapourSynth's script library made known to mpv before any player starts — svp.rs.)
    svp::prime_svp_env();
    let mut builder = tauri::Builder::default();
    // (Stage P6: a second launch hands its magnets, links and .torrent files to this window and ends — main.cjs's
    // requestSingleInstanceLock / second-instance. Registered first, as the plugin asks; on Linux only with a D-Bus
    // session bus, else each launch is its own window.)
    if desktop::single_instance_possible() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            desktop::second_launch(app, argv, cwd);
        }));
    }
    // (Stage P6: the clipboard hotkeys — where build.rs found the plugin's API, and on Linux with an X display.)
    #[cfg(kt_shortcuts)]
    {
        if desktop::shortcuts_possible() {
            builder = builder.plugin(desktop::shortcuts_plugin());
        }
    }
    builder
        // (Stage P6: notices when a download finishes — from Rust only, no JS permission granted.)
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::kt_state,
            commands::kt_engine_retry,
            commands::kt_list,
            commands::kt_add,
            commands::kt_pause,
            commands::kt_resume,
            commands::kt_remove,
            commands::kt_set_files,
            commands::kt_set_url,
            commands::kt_move,
            commands::kt_set_limits,
            commands::kt_configure,
            commands::kt_torrent_info,
            commands::kt_rename,
            commands::kt_default_dir,
            commands::kt_roots,
            commands::kt_list_dir,
            commands::kt_path_info,
            commands::kt_exists,
            commands::kt_siblings,
            commands::kt_read_file,
            commands::kt_write_text,
            commands::kt_write_temp,
            tempfiles::kt_temp_usage,
            tempfiles::kt_temp_clear,
            tempfiles::kt_temp_drop,
            commands::kt_write_temp_bytes,
            commands::kt_write_bytes,
            fontseed::kt_mpv_font_remove,
            commands::kt_save_bytes,
            commands::kt_reveal_path,
            commands::kt_remove_file,
            commands::kt_hash_file,
            commands::kt_open_path,
            commands::kt_open_external,
            commands::kt_open,
            commands::kt_pick_dir,
            commands::kt_pick_file,
            commands::kt_save_text,
            commands::kt_last_crash,
            commands::kt_clipboard_text,
            commands::kt_copy_file,
            commands::kt_http,
            commands::kt_net_check,
            commands::kt_check_update,
            commands::kt_set_doh,
            commands::kt_doh_probe,
            commands::kt_doh_status,
            commands::kt_doh_used,
            update::kt_install_update,
            update::kt_update_download,
            update::kt_update_install,
            update::kt_selftest_updatedl,
            filecmds::kt_delete_path,
            filecmds::kt_archive_free,
            filecmds::kt_font_dirs,
            filecmds::kt_font_index,
            filecmds::kt_mega_decrypt,
            filecmds::kt_screen_font_add,
            filecmds::kt_screen_font_remove,
            fontinstall::kt_font_install,
            fontinstall::kt_font_uninstall,
            fontinstall::kt_font_installed,
            fontwindow::kt_font_window,
            fontwindow::kt_font_window_files,
            fontwindow::kt_font_window_go,
            fontwindow::kt_font_window_clear,
            fontwindow::kt_selftest_fontwin,
            filecmds::kt_files_job,
            filecmds::kt_files_cancel,
            filecmds::kt_files_answer,
            filecmds::kt_home_dir,
            filecmds::kt_files_roots,
            filecmds::kt_files_stat,
            filecmds::kt_files_mkdir,
            filecmds::kt_files_rename,
            appicon::kt_app_icon,
            appicon::kt_selftest_icon,
            archives::kt_archive_list,
            archives::kt_archive_extract,
            archives::kt_archive_test,
            archives::kt_archive_restore,
            archives::kt_archive_existing,
            archives::kt_archive_cancel,
            extractcmds::kt_archive_preflight,
            extractcmds::kt_archive_shelf,
            extractcmds::kt_archive_job,
            filesearch::kt_fsearch_status,
            filesearch::kt_fsearch_query,
            filesearch::kt_fsearch_ask,
            filesearch::kt_fsearch_add,
            filesearch::kt_fsearch_remove,
            filesearch::kt_fsearch_exclude,
            filesearch::kt_fsearch_rebuild,
            filesearch::kt_fsearch_forget,
            filesearch::kt_fsearch_pause,
            archives::kt_archive_create,
            archives::kt_selftest_7z,
            archives::kt_selftest_write,
            titlebar::kt_title_bar,
            desktop::kt_desktop_prefs,
            desktop::kt_mini,
            desktop::kt_open_take,
            desktop::kt_register_magnet,
            winextras::kt_win_prefs,
            winextras::kt_scheme,
            winextras::kt_proc_memory,
            playbar::kt_playbar,
            playbar::kt_playbar_art,
            jumplist::kt_jump_list,
            discord::kt_discord,
            desktop::kt_selftest_desk,
            sitewin::kt_capture_url,
            sitewin::kt_site_window,
            sitewin::kt_selftest_site,
            browser::kt_browse,
            browser::kt_browser_data,
            browser::kt_selftest_browse,
            wifisend::kt_share_wifi,
            wifisend::kt_share_wifi_stop,
            wifisend::kt_share_wifi_status,
            lanshare::kt_local_api,
            lanshare::kt_av_scan,
            lanshare::kt_av_available,
            remote::kt_remote,
            remote::kt_remote_push,
            remote::kt_lan_identity,
            remote::kt_lan_find,
            lanshare::kt_selftest_lan,
            selftest::kt_selftest_progress,
            selftest::kt_selftest_done,
            // (Stage P4.)
            streamserver::kt_stream_url,
            streamserver::kt_stream_done,
            streamserver::kt_stream_stats,
            streamserver::kt_file_url,
            streamserver::kt_audio_url,
            streamserver::kt_video_url,
            streamserver::kt_proxy_url,
            extplayer::kt_relay_open,
            extplayer::kt_relay_close,
            extplayer::kt_relay_status,
            extplayer::kt_ext_player_choose,
            extplayer::kt_ext_player_args,
            extplayer::kt_ext_player_forget,
            extplayer::kt_ext_player_drop_sub,
            extplayer::kt_ext_players,
            extplayer::kt_ext_player_start,
            extplayer::kt_ext_player_status,
            extplayer::kt_ext_player_stop,
            castlink::kt_cast,
            streamtest::kt_selftest_stream,
            // (Stage P5: the video tools.)
            vtools::kt_video_info,
            vtools::kt_video_js_runtime,
            vtools::kt_video_cookies,
            vtools::kt_video_ready,
            vtools::kt_video_version,
            vtools::kt_video_update,
            vtools::kt_video_rollback,
            vtools::kt_video_binary,
            vtarchive::kt_video_archive,
            vtarchive::kt_video_subs,
            vtools::kt_is_video_host,
            vtools::kt_gallery_list,
            vtools::kt_gallery_ready,
            vtffmpeg::kt_ffmpeg_available,
            vtffmpeg::kt_ffmpeg,
            vtffmpeg::kt_ffmpeg_cancel,
            vtffmpeg::kt_ffprobe,
            vtffmpeg::kt_pack_status,
            vtffmpeg::kt_pack_install,
            vtffmpeg::kt_pack_cancel,
            vtffmpeg::kt_pack_remove,
            vtburn::kt_burn,
            vtburn::kt_burn_cancel,
            vtburn::kt_burn_encoders,
            vtgif::kt_gif,
            vtgif::kt_gif_stills,
            vtgif::kt_gif_cancel,
            vtgifpack::kt_gif_addon,
            vtgifpack::kt_gif_addon_cancel,
            vtgifpack::kt_gif_addon_status,
            manga::kt_manga_start,
            manga::kt_manga_stop,
            manga::kt_manga_page,
            manga::kt_manga_page_close,
            mangajobs::kt_manga_job_add,
            mangajobs::kt_manga_job_pause,
            mangajobs::kt_manga_job_resume,
            mangajobs::kt_manga_job_remove,
            mangajobs::kt_manga_job_list,
            vtselftest::kt_selftest_vt,
            // (Screen translator.)
            screentr::kt_screen_config,
            mpvwin::kt_music_play,
            mpvwin::kt_music_command,
            mpvwin::kt_music_stop,
            svp::kt_svp_status,
            svp::kt_svp_launch,
            svp::kt_svp_ensure_running,
            svp::kt_svp_apply,
            subpop::kt_subpop_open,
            subpop::kt_subpop_close,
            subpop::kt_subpop_push,
            subpop::kt_subpop_is_open,
            subpop::kt_subpop_ready,
            subpop::kt_subpop_size,
            screentr::kt_screen_status,
            screentr::kt_screen_action,
            screentr::kt_screen_job,
            screentr::kt_screen_region,
            screentr::kt_screen_close,
            screentr::kt_screen_ocr_langs,
            screentr::kt_screen_caption,
            screentr::kt_selftest_screen,
            // (Stage P9: the hand-over.)
            handover::kt_handover_find,
            handover::kt_handover_verify,
            handover::kt_handover_read,
            handover::kt_handover_mark,
            handover::kt_handover_free,
            handover::kt_handover_open_old,
            handover::kt_handover_check_progress,
            handover::kt_handover_check_done,
            ownerlock::kt_downloads_owner,
            ownerlock::kt_downloads_take,
            boot::kt_boot_mark,
            boot::kt_boot_times,
            // (The hybrid's self-test side.)
            hybridtest::kt_selftest_hybrid,
            // (The original system: a notice's click kept until the page listens — the bridge's onOpenTask.)
            notifier::kt_task_take,
            notices::kt_note_show,
            notices::kt_note_gone,
            notices::kt_note_words,
            notices::kt_note_take,
            // (0.21, device battery: battery.rs over kt-battery.)
            battery::kt_battery_list,
            battery::kt_battery_refresh,
            battery::kt_battery_settings,
            battery::kt_battery_history,
            battery::kt_battery_history_clear,
            // (W3: device definitions and «Teach me this device».)
            batdefs::kt_battery_defs,
            batdefs::kt_battery_def_import,
            batdefs::kt_battery_def_export,
            batdefs::kt_battery_def_remove,
            batdefs::kt_battery_def_set,
            batdefs::kt_battery_teach_list,
            batdefs::kt_battery_teach_start,
            batdefs::kt_battery_teach_stop,
            batdefs::kt_battery_teach_state,
            batdefs::kt_battery_teach_mark,
            batdefs::kt_battery_teach_save,
            batdefs::kt_battery_teach_close,
            // (Piece W4: «Report a device».)
            batreport::kt_battery_report,
            // (Piece 3: connecting Bluetooth devices.)
            battery::kt_bt_list,
            battery::kt_bt_scan,
            battery::kt_bt_act,
            battery::kt_bt_settings,
            // (0.21, piece S1: the system on the taskbar — what this computer gives.)
            battery::kt_sysmon_probe,
            // (PC mpv: mpvwin.rs.)
            mpvwin::kt_mpv_available,
            mpvwin::kt_mpv_open,
            mpvwin::kt_mpv_command,
            mpvwin::kt_mpv_set,
            mpvwin::kt_mpv_get,
            mpvwin::kt_mpv_close,
            mpvwin::kt_mpv_time_rate,
            mpvwin::kt_mpv_shot,
            mpvwin::kt_mpv_frame,
            mpvwin::kt_mpv_audio_devices,
            mpvwin::kt_mpv_log,
            mpvwin::kt_mpv_rect,
            mpvwin::kt_mpv_box,
            mpvwin::kt_mpv_still,
            mpvwin::kt_mpv_bg,
            mpvwin::kt_mpv_pip_enter,
            mpvwin::kt_mpv_pip_exit,
            mpvwin::kt_mpv_pip_fullscreen,
            mpvwin::kt_mpv_monitors,
            mpvwin::kt_mpv_window_front
        ])
        .on_window_event(|window, event| {
            winstate::on_event(window, event);
            winextras::on_event(window, event);
            titlebar::on_event(window, event);
            desktop::on_event(window, event);
            sitewin::on_event(window, event);
            browser::on_event(window, event);
            // (Screen translator: close to the tray while it is on; its windows' focus and ends.)
            screentr::on_event(window, event);
            // (Device battery: close to the tray while it keeps running in the background.)
            battery::on_event(window, event);
            // (PC mpv: its child kept on the page's video rectangle — mpvwin.rs.)
            mpvwin::on_event(window, event);
        })
        .setup(|app| {
            // (First: a panic from here on written down for the next start, and this run marked as running until its
            // normal exit — kt-core crashlog.rs; the page asks for it with kt:lastCrash, ui/crash.ts.)
            if let Ok(dir) = app.path().app_data_dir() {
                if let Err(e) = kt_core::crashlog::start(&dir.join("crash-recovery"), &app.package_info().version.to_string(), std::env::consts::OS) {
                    eprintln!("[kt::crash] {}", e);
                }
            }
            // (Before any request: the app's own requests named as Tools' (shared crate's net.rs), the cookies sites
            // set kept between runs in <app data>/cookies.txt, as Electron's session keeps them.)
            kurokawa_shell::net::configure(format!(
                "Mozilla/5.0 (compatible) KurokawaTools/{} (Tauri)",
                app.handle().package_info().version
            ));
            if let Ok(dir) = app.path().app_data_dir() {
                kurokawa_shell::net::configure_cookies(dir.join("cookies.txt"));
            }
            // (mpv's playback cache: what a killed session left behind, older than six hours, swept in the background.)
            if let Ok(base) = app.path().app_cache_dir() {
                std::thread::spawn(move || {
                    let freed = kt_core::mpvrules::sweep_mpv_cache_at(&base.join("mpv-cache"), std::time::SystemTime::now());
                    if freed > 0 {
                        eprintln!("[kt::mpv] playback cache: {} bytes swept", freed);
                    }
                });
            }
            // (The app's own temporary files a day old — a crash's leftovers — swept in the background: tempfiles.rs.)
            tempfiles::sweep_at_start(app.handle());
            // (The subtitle faces the program carries — resources/fonts/ — into mpv's fonts folder: fontseed.rs.)
            fontseed::seed_at_start(app.handle());
            // The engine: its files in the app's data folder, aria2c looked for in the resource folder (then beside
            // the executable, then on the PATH), started in the background.
            let handle = app.handle().clone();
            // (Stage P9: before the video tools and the engine read their files — the downloads an Electron build handed
            // over put in place, once, when this build has none of its own; handover.rs engine_prestart.)
            handover::engine_prestart(&handle);
            // (Stage P9: the handed-over downloads' owner taken — or, another live owner holding them, their entries paused
            // in this build's session before aria2 reads it; ownerlock.rs.)
            ownerlock::before_engine(&handle);
            // (Stage P7: where the shipped 7-Zip is; Tools' parts of the shared archive code switched on.)
            archives::init(&handle);
            // (Stage P5: the video tools' folders and jobs; yt-dlp brought up to date now and then, as main.cjs does.)
            vtools::init(&handle);
            vtools::schedule_updates();
            // (The hybrid: yt-dlp, gallery-dl and the ffmpeg pack the Electron build fetched, taken over when a trusted
            // list names them — packadopt.rs, in the background —; cookie files left in old hand-overs wiped.)
            packadopt::at_start(&handle);
            {
                let h2 = handle.clone();
                let _ = std::thread::Builder::new().name("kt-handover-tidy".into()).spawn(move || handover::cookies_at_start(&h2));
            }
            let data_dir = match app.path().app_data_dir() {
                Ok(d) => d,
                Err(_) => std::env::temp_dir().join("kurokawa-tools"),
            };
            // (Stage P4's ffmpeg routes find ffmpeg as the video tools do — vtffmpeg::binary(), set up by vtools::init.)
            let mut res_dirs: Vec<PathBuf> = Vec::new();
            if let Ok(r) = app.path().resource_dir() {
                res_dirs.push(r);
            }
            if let Ok(exe) = std::env::current_exe() {
                if let Some(d) = exe.parent() {
                    res_dirs.push(d.to_path_buf());
                }
            }
            // (0.21 P9: the DoH choice kept beside the engine's files, read before aria2 starts.)
            dohtools::set_data_dir(&data_dir);
            engine::init(
                handle.clone(),
                data_dir,
                commands::default_dir(&handle),
                res_dirs,
            );
            // (Chapters that were left half downloaded go on a little later.)
            mangajobs::at_start(&handle);
            // (What Electron's preload knows before the first call: the OS and the CPU, in Node's words.)
            let boot =
                serde_json::json!({ "os": util::node_platform(), "arch": util::node_arch() });
            let mut script: String = format!("window.__KT_BOOT__ = {};\n{}", boot, BRIDGE_JS);
            // (Stage P9: window.kurokawaHandover — the hand-over's reading half — after the bridge.)
            script.push('\n');
            script.push_str(handover::BRIDGE_JS);
            // (Stage P6: the mini window runs the page without the self-test.)
            let _ = desktop::WEB_SCRIPT.set(script.clone());
            // (Stage P9, only with KTH_SELFTEST set: CI's hand-over check, after the bridges.)
            if let Some(t) = handover::check_script(&handle) {
                script.push('\n');
                script.push_str(&t);
            }
            // (Only with KT_SELFTEST set: the self-test, after the bridge.)
            if kurokawa_shell::selftest::out_path("KT").is_some() {
                let found = engine::get().and_then(|e| e.find_binary());
                if let Some(t) = selftest::script(found) {
                    script.push('\n');
                    script.push_str(&t);
                }
            }
            // (The window of desktop/main.cjs's createWindow: 1100×780 or as it was left, at least 420×560 — with the
            // app's own title bar unless the system's was chosen (titlebar.rs, as the Reader's): no system frame on
            // Windows and Linux, the page draws the bar and its buttons; on a Mac the system's lights over the page,
            // its title hidden. Made here rather than in tauri.conf.json so it can carry the initialization script.)
            let own = titlebar::own_at_start(&handle);
            let saved = winstate::load(&handle, &WINDOW);
            // (Nothing saved yet: the first window is fitted to its screen — winextras.rs.)
            let first = winstate::file(&handle).map(|f| !f.exists()).unwrap_or(false);
            // (The graphics back end's flags, before the web view reads them.)
            winextras::before_window(&handle);
            let mut b = tauri::WebviewWindowBuilder::new(
                app.handle(),
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("Kurokawa Tools")
            .inner_size(saved.width, saved.height)
            .min_inner_size(WINDOW.min_width, WINDOW.min_height)
            .disable_drag_drop_handler()
            .initialization_script(script.as_str());
            if let (Some(x), Some(y)) = (saved.x, saved.y) {
                b = b.position(x, y);
            }
            // (WebView2's own WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS — e.g. tests/drive/mpvwin.mjs's remote debugging — is
            // dropped once wry passes its arguments: added after wry's defaults here. Unset, nothing changes.)
            #[cfg(windows)]
            if let Some(args) = main_browser_args() {
                b = b.additional_browser_args(&args);
            }
            #[cfg(not(target_os = "macos"))]
            {
                b = b.decorations(!own);
            }
            #[cfg(target_os = "macos")]
            {
                if own {
                    b = b
                        .title_bar_style(tauri::TitleBarStyle::Overlay)
                        .hidden_title(true);
                }
            }
            if saved.maximized {
                b = b.maximized(true);
            }
            // (The window opens in the interface's own colour — kept from the last run — so nothing flashes white before
            // the page paints; where this build's Tauri has background_color: boot.rs, the Reader's bootdetect.rs.)
            #[cfg(kr_bg_color)]
            {
                let (r, g, bl) = boot::splash(&handle);
                b = b.background_color(tauri::utils::config::Color(r, g, bl, 255));
            }
            fit_work_area(&b.build()?);
            winextras::after_window(&handle, first);
            mpvwin::at_start(&handle);
            // (The page's own process gone: the player's picture stopped, the page opened again.)
            pagefail::watch(&handle);
            // (Stage P6 part: the icon of the user's choosing put on again — window, taskbar, shortcuts, entry.)
            appicon::at_start(&handle);
            // (The original system: a portable copy's AppUserModelID, a Mac's notice delegate — before this launch's
            // own address is read, which may be a notice's click.)
            notifier::at_start(&handle);
            notices::at_start(&handle);
            // (Stage P6: magnets, links and .torrent files this launch was given, kept for the page.)
            desktop::at_start(&handle);
            // (Screen translator: its settings read, its keys / tray / start-with-the-computer applied; a --hidden
            // start left in the tray when chosen.)
            screentr::init(&handle);
            // (Fast file search: started now only when folders were chosen before, on a thread of its own.)
            filesearch::at_start(&handle);
            // (Device battery, piece 2: with its background on, its loop and its part of the tray from the start; a
            // --hidden start with the system left in the tray.)
            battery::init(&handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Kurokawa Tools")
        .run(|app, event| {
            // (Stage P6: a Mac hands magnets, kurokawatools: links and .torrent files over as Apple Events.)
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = &event {
                desktop::opened(app, urls.iter().map(|u| u.to_string()).collect());
            }
            // (Quitting: aria2c's session saved and aria2c stopped; an update downloaded in the background and not
            // installed is installed quietly — update.rs, as electron-updater's autoInstallOnAppQuit.)
            if let tauri::RunEvent::Exit = event {
                // (A normal exit: not reported as a crash at the next start.)
                kt_core::crashlog::clean_exit();
                // (Copies and moves under way stopped as Cancel stops them: nothing half-written stays.)
                kt_core::filejobs::stop_all(std::time::Duration::from_secs(2));
                // (Stage P4: the stream server stopped — its port and files let go, its ffmpegs ended.)
                castlink::at_exit();
                streamserver::stop();
                if let Some(e) = engine::get() {
                    e.stop();
                }
                // (Stage P9: the handed-over downloads released, while this build owns them.)
                ownerlock::at_exit();
                // (Stage P5: running video jobs ended with their trees.)
                vtjobs::stop_all();
                // (The manga engine: told to end, and ended a moment later when it has not.)
                manga::stop(std::time::Duration::from_millis(700));
                // (Screen translator: «auto» and its OCR helpers ended.)
                screentr::at_exit();
                // (Fast file search: its index saved, its threads stopped.)
                filesearch::at_exit();
                // (Device battery: its loop told to stop.)
                battery::at_exit();
                // (The original system: this run's toasts left in the Action Center made to start this program, or
                // removed.)
                notifier::at_exit();
                update::at_exit(app);
            }
        });
}
