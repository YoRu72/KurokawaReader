// The player on the computer's own surfaces while a video is open (src/player/deskSession.ts sends its state): the
// watch progress on the taskbar button (paused shown as paused; it takes the bar from the downloads meanwhile —
// desktop.rs player_progress), the cover as the window's icon (appicon.rs set_art), and on Windows the taskbar
// thumbnail's buttons (previous, back, play/pause, forward, next, mute — drawn by winlogic.rs, no picture files) and,
// for mpv, which plays outside the page so WebView2 shows the system nothing, the system's media controls
// (SystemMediaTransportControls: the media keys, the volume flyout, the lock screen). A button or a media key comes
// back to the page as kt:playbar { action } (or { action: "seek", to }).
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::winlogic as logic;

/// What the page sent last (the Windows parts read it on their thread).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
    pub active: bool,
    pub playing: bool,
    pub muted: bool,
    pub has_prev: bool,
    pub has_next: bool,
    pub pos: f64,
    pub dur: f64,
    /// mpv plays (the page's own <video> has WebView2's media controls already).
    pub mpv: bool,
    pub title: String,
    pub subtitle: String,
    pub art: String,
    /// The buttons' words: play, pause, previous, next, back, forward, mute, unmute.
    pub words: Vec<String>,
}

fn parse(o: &Value) -> State {
    let b = |k: &str| o.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    let f = |k: &str| o.get(k).and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let s = |k: &str| o.get(k).and_then(|x| x.as_str()).unwrap_or("").chars().filter(|c| !c.is_control()).take(256).collect::<String>();
    let words = ["play", "pause", "previous", "next", "back", "forward", "mute", "unmute"]
        .iter()
        .map(|k| o.get("words").and_then(|w| w.get(*k)).and_then(|x| x.as_str()).unwrap_or(k).chars().take(80).collect())
        .collect();
    State { active: b("active"), playing: b("playing"), muted: b("muted"), has_prev: b("hasPrev"), has_next: b("hasNext"), pos: f("pos"), dur: f("dur"), mpv: b("mpv"), title: s("title"), subtitle: s("subtitle"), art: s("art"), words }
}

/// A button, a media key or a place asked for on the system's timeline → the page.
pub fn tell(app: &AppHandle, action: &str, to: Option<f64>) {
    let _ = app.emit("kt:playbar", match to {
        Some(t) => json!({ "action": action, "to": t }),
        None => json!({ "action": action }),
    });
}

/// kt:playbar: the player's state (see State; `{ active: false }` when it closes).
#[tauri::command]
pub async fn kt_playbar(app: AppHandle, o: Value) -> Result<Value, String> {
    let st = parse(&o);
    let bar = if st.active { logic::watch_progress(st.pos, st.dur, !st.playing) } else { None };
    let a2 = app.clone();
    let st2 = st.clone();
    let _ = app.run_on_main_thread(move || {
        crate::desktop::player_progress(&a2, bar);
        #[cfg(all(windows, feature = "deskplay"))]
        win::update(&a2, &st2);
        #[cfg(not(all(windows, feature = "deskplay")))]
        let _ = st2;
    });
    Ok(json!({ "thumbbar": cfg!(all(windows, feature = "deskplay")), "smtc": cfg!(all(windows, feature = "deskplay")) && st.mpv }))
}

/// kt:playbarArt: `{ rgba: base64, size }` → the window's icon is the cover; `{}` → the chosen or the app's own back.
#[tauri::command]
pub async fn kt_playbar_art(app: AppHandle, o: Value) -> Result<bool, String> {
    let art = match (o.get("rgba").and_then(|x| x.as_str()), o.get("size").and_then(|x| x.as_u64())) {
        (Some(b), Some(n)) => Some((kurokawa_shell::util::b64_decode(b), n as u32)),
        _ => None,
    };
    let (tx, rx) = std::sync::mpsc::channel();
    let a2 = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(crate::appicon::set_art(&a2, art));
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())??;
    Ok(true)
}

#[cfg(all(windows, feature = "deskplay"))]
mod win {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use std::sync::{Mutex, OnceLock};

    use tauri::{AppHandle, Manager};
    use windows::core::HSTRING;
    use windows::Foundation::{TimeSpan, TypedEventHandler, Uri};
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, PlaybackPositionChangeRequestedEventArgs, SystemMediaTransportControls, SystemMediaTransportControlsButton,
        SystemMediaTransportControlsButtonPressedEventArgs, SystemMediaTransportControlsTimelineProperties,
    };
    use windows::Storage::Streams::RandomAccessStreamReference;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_DISABLED, THBF_ENABLED, THBF_HIDDEN, THBN_CLICKED, THB_FLAGS, THB_ICON, THB_TOOLTIP, THUMBBUTTON,
        THUMBBUTTONFLAGS, THUMBBUTTONMASK,
    };
    use windows::Win32::UI::WindowsAndMessaging::{CreateIconFromResourceEx, RegisterWindowMessageW, HICON, LR_DEFAULTCOLOR, WM_COMMAND};

    use super::State;
    use crate::winlogic::{self as logic, Glyph};

    const SUBCLASS_ID: usize = 0x4B54_5042;
    const IDS: [u32; 6] = [1, 2, 3, 4, 5, 6];
    static APP: OnceLock<AppHandle> = OnceLock::new();
    static HOOKED: AtomicBool = AtomicBool::new(false);
    static ADDED: AtomicBool = AtomicBool::new(false);
    static CREATED_MSG: AtomicIsize = AtomicIsize::new(0);
    static LAST: Mutex<Option<State>> = Mutex::new(None);

    struct Bar(ITaskbarList3);
    unsafe impl Send for Bar {}
    unsafe impl Sync for Bar {}
    static BAR: OnceLock<Option<Bar>> = OnceLock::new();

    struct Icons(Vec<HICON>);
    unsafe impl Send for Icons {}
    unsafe impl Sync for Icons {}
    static ICONS: OnceLock<Icons> = OnceLock::new();

    struct Smtc(SystemMediaTransportControls);
    unsafe impl Send for Smtc {}
    unsafe impl Sync for Smtc {}
    static SMTC: OnceLock<Option<Smtc>> = OnceLock::new();
    static SMTC_ON: AtomicBool = AtomicBool::new(false);

    const ORDER: [Glyph; 8] = [Glyph::Prev, Glyph::Back, Glyph::Play, Glyph::Pause, Glyph::Forward, Glyph::Next, Glyph::Sound, Glyph::Mute];

    fn icons() -> &'static Icons {
        ICONS.get_or_init(|| {
            Icons(
                ORDER
                    .iter()
                    .map(|g| {
                        let res = logic::icon_resource(&logic::glyph_rgba(*g, 20, (255, 255, 255)), 20);
                        unsafe { CreateIconFromResourceEx(&res, true, 0x0003_0000, 16, 16, LR_DEFAULTCOLOR) }.unwrap_or_default()
                    })
                    .collect(),
            )
        })
    }

    fn tip(text: &str) -> [u16; 260] {
        let mut b = [0u16; 260];
        for (slot, u) in b.iter_mut().zip(text.encode_utf16().take(259)) {
            *slot = u;
        }
        b
    }

    fn button(id: u32, icon: HICON, text: &str, flags: THUMBBUTTONFLAGS) -> THUMBBUTTON {
        THUMBBUTTON { dwMask: THUMBBUTTONMASK(THB_ICON.0 | THB_TOOLTIP.0 | THB_FLAGS.0), iId: id, iBitmap: 0, hIcon: icon, szTip: tip(text), dwFlags: flags }
    }

    /// The six buttons (a button once added is never taken away, only hidden: so all six always).
    fn buttons(s: &State) -> [THUMBBUTTON; 6] {
        let i = &icons().0;
        let w = |n: usize| s.words.get(n).map(|x| x.as_str()).unwrap_or("");
        let show = |on: bool| if !s.active { THBF_HIDDEN } else if on { THBF_ENABLED } else { THBF_DISABLED };
        [
            button(IDS[0], i[0], w(2), show(s.has_prev)),
            button(IDS[1], i[1], w(4), show(true)),
            if s.playing { button(IDS[2], i[3], w(1), show(true)) } else { button(IDS[2], i[2], w(0), show(true)) },
            button(IDS[3], i[4], w(5), show(true)),
            button(IDS[4], i[5], w(3), show(s.has_next)),
            if s.muted { button(IDS[5], i[7], w(7), show(true)) } else { button(IDS[5], i[6], w(6), show(true)) },
        ]
    }

    fn hwnd(app: &AppHandle) -> Option<HWND> {
        let w = app.get_webview_window("main")?;
        let h = w.hwnd().ok()?;
        Some(HWND(h.0 as *mut c_void))
    }

    fn bar() -> Option<&'static ITaskbarList3> {
        BAR.get_or_init(|| unsafe {
            match CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_ALL) {
                Ok(b) if b.HrInit().is_ok() => Some(Bar(b)),
                _ => None,
            }
        })
        .as_ref()
        .map(|b| &b.0)
    }

    fn apply(h: HWND, s: &State) {
        let Some(b) = bar() else { return };
        // (Nothing added before a video first plays: the taskbar thumbnail stays as it was.)
        if !s.active && !ADDED.load(Ordering::SeqCst) {
            return;
        }
        let set = buttons(s);
        unsafe {
            if ADDED.load(Ordering::SeqCst) {
                let _ = b.ThumbBarUpdateButtons(h, &set);
            } else if b.ThumbBarAddButtons(h, &set).is_ok() {
                ADDED.store(true, Ordering::SeqCst);
            }
        }
    }

    unsafe extern "system" fn proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
        let created = CREATED_MSG.load(Ordering::SeqCst);
        if created != 0 && msg as isize == created {
            // (Explorer started again: the buttons are gone with the old taskbar — added afresh.)
            ADDED.store(false, Ordering::SeqCst);
            let last = LAST.lock().unwrap_or_else(|p| p.into_inner()).clone();
            if let Some(s) = last {
                apply(h, &s);
            }
        }
        if msg == WM_COMMAND && ((wp.0 >> 16) & 0xffff) as u32 == THBN_CLICKED {
            let action = match (wp.0 & 0xffff) as u32 {
                1 => Some("previous"),
                2 => Some("back"),
                3 => Some("toggle"),
                4 => Some("forward"),
                5 => Some("next"),
                6 => Some("mute"),
                _ => None,
            };
            if let (Some(a), Some(app)) = (action, APP.get()) {
                super::tell(app, a, None);
                return LRESULT(0);
            }
        }
        DefSubclassProc(h, msg, wp, lp)
    }

    fn smtc(app: &AppHandle, h: HWND) -> Option<&'static SystemMediaTransportControls> {
        SMTC.get_or_init(|| {
            let made = (|| -> windows::core::Result<SystemMediaTransportControls> {
                let interop = windows::core::factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?;
                let c: SystemMediaTransportControls = unsafe { interop.GetForWindow(h)? };
                c.SetIsPlayEnabled(true)?;
                c.SetIsPauseEnabled(true)?;
                c.SetIsStopEnabled(true)?;
                c.SetIsEnabled(false)?;
                let a1 = app.clone();
                c.ButtonPressed(&TypedEventHandler::new(move |_, args: windows::core::Ref<'_, SystemMediaTransportControlsButtonPressedEventArgs>| {
                    if let Some(a) = args.as_ref() {
                        let name = match a.Button()? {
                            SystemMediaTransportControlsButton::Play => "play",
                            SystemMediaTransportControlsButton::Pause => "pause",
                            SystemMediaTransportControlsButton::Next => "next",
                            SystemMediaTransportControlsButton::Previous => "previous",
                            SystemMediaTransportControlsButton::Stop => "stop",
                            SystemMediaTransportControlsButton::FastForward => "forward",
                            SystemMediaTransportControlsButton::Rewind => "back",
                            _ => return Ok(()),
                        };
                        super::tell(&a1, name, None);
                    }
                    Ok(())
                }))?;
                let a2 = app.clone();
                c.PlaybackPositionChangeRequested(&TypedEventHandler::new(move |_, args: windows::core::Ref<'_, PlaybackPositionChangeRequestedEventArgs>| {
                    if let Some(a) = args.as_ref() {
                        let ticks = a.RequestedPlaybackPosition()?.Duration;
                        super::tell(&a2, "seek", Some(ticks as f64 / 1e7));
                    }
                    Ok(())
                }))?;
                Ok(c)
            })();
            match made {
                Ok(c) => Some(Smtc(c)),
                Err(e) => {
                    eprintln!("[kt::playbar] media controls: {e:?}");
                    None
                }
            }
        })
        .as_ref()
        .map(|s| &s.0)
    }

    fn span(s: f64) -> TimeSpan {
        TimeSpan { Duration: (s.max(0.0) * 1e7) as i64 }
    }

    fn smtc_update(app: &AppHandle, h: HWND, s: &State, last: Option<&State>) {
        let want = s.active && s.mpv;
        if !want && !SMTC_ON.load(Ordering::SeqCst) {
            return;
        }
        let Some(c) = smtc(app, h) else { return };
        let r = (|| -> windows::core::Result<()> {
            if !want {
                SMTC_ON.store(false, Ordering::SeqCst);
                c.SetPlaybackStatus(MediaPlaybackStatus::Closed)?;
                let du = c.DisplayUpdater()?;
                du.ClearAll()?;
                du.Update()?;
                return c.SetIsEnabled(false);
            }
            let first = !SMTC_ON.swap(true, Ordering::SeqCst);
            c.SetIsEnabled(true)?;
            c.SetIsNextEnabled(s.has_next)?;
            c.SetIsPreviousEnabled(s.has_prev)?;
            c.SetIsFastForwardEnabled(true)?;
            c.SetIsRewindEnabled(true)?;
            c.SetPlaybackStatus(if s.playing { MediaPlaybackStatus::Playing } else { MediaPlaybackStatus::Paused })?;
            if s.dur > 0.0 {
                let tl = SystemMediaTransportControlsTimelineProperties::new()?;
                tl.SetStartTime(span(0.0))?;
                tl.SetMinSeekTime(span(0.0))?;
                tl.SetEndTime(span(s.dur))?;
                tl.SetMaxSeekTime(span(s.dur))?;
                tl.SetPosition(span(s.pos.min(s.dur)))?;
                c.UpdateTimelineProperties(&tl)?;
            }
            let same = last.map(|l| (l.title.as_str(), l.subtitle.as_str(), l.art.as_str()) == (s.title.as_str(), s.subtitle.as_str(), s.art.as_str())).unwrap_or(false);
            if first || !same {
                let du = c.DisplayUpdater()?;
                du.SetType(MediaPlaybackType::Video)?;
                let vp = du.VideoProperties()?;
                vp.SetTitle(&HSTRING::from(s.title.as_str()))?;
                vp.SetSubtitle(&HSTRING::from(s.subtitle.as_str()))?;
                if s.art.starts_with("https://") {
                    let uri = Uri::CreateUri(&HSTRING::from(s.art.as_str()))?;
                    du.SetThumbnail(&RandomAccessStreamReference::CreateFromUri(&uri)?)?;
                } else {
                    du.SetThumbnail(None)?;
                }
                du.Update()?;
            }
            Ok(())
        })();
        if let Err(e) = r {
            eprintln!("[kt::playbar] media controls update: {e:?}");
        }
    }

    /// Main thread: the buttons and the media controls brought to the page's state.
    pub fn update(app: &AppHandle, s: &State) {
        let _ = APP.set(app.clone());
        let Some(h) = hwnd(app) else { return };
        if !HOOKED.swap(true, Ordering::SeqCst) {
            unsafe {
                let name: Vec<u16> = "TaskbarButtonCreated".encode_utf16().chain(std::iter::once(0)).collect();
                CREATED_MSG.store(RegisterWindowMessageW(windows::core::PCWSTR(name.as_ptr())) as isize, Ordering::SeqCst);
                let _ = SetWindowSubclass(h, Some(proc), SUBCLASS_ID, 0);
            }
        }
        let last = {
            let mut g = LAST.lock().unwrap_or_else(|p| p.into_inner());
            let was = g.clone();
            *g = Some(s.clone());
            was
        };
        let changed = |f: &dyn Fn(&State) -> (bool, bool, bool, bool, bool)| last.as_ref().map(f) != Some(f(s));
        if changed(&|x| (x.active, x.playing, x.muted, x.has_prev, x.has_next)) || last.as_ref().map(|l| l.words != s.words).unwrap_or(true) {
            apply(h, s);
        }
        smtc_update(app, h, s, last.as_ref());
    }
}
