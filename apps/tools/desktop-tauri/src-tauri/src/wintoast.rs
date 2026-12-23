// The original system, piece 1 (A, Windows — ../../PORTING.md «The original Rust system — piece by piece»): a
// notice as a toast made from Rust through WinRT (the `windows` crate: the 0.62 copy wry's webview2-com
// already brings), in place of the hybrid's PowerShell 5.1 script host started for each notice. Behind the
// `native-toast` feature (off until the self-test proves it); notifier.rs calls it first and, when it answers Err,
// shows PowerShell's toast as before — chosen at run time, per notice.
//
//  - Shown under the AppUserModelID app.kurokawa.tools (CreateToastNotifierWithId); a portable copy or a bare program
//    sets it as its own at start (`set_process_app_id`) — the installed one's shortcut carries it. The ID's entry under
//    HKCU\Software\Classes\AppUserModelId (its display name, what lets an unpackaged program's toasts show) is written
//    only when missing (notifier.rs ensure_app_id). Nothing removes it when a portable copy's folder is deleted — a
//    program that is not running cannot notice that; it is one small key of this user's, named after the app.
//  - Its click: a foreground activation, so the toast's Activated event reaches THIS process while it runs — what
//    was pressed is done in-process, no second launch, the kurokawatools: links not needed (a portable copy's toasts work
//    too). The toast objects are kept (MAX_KEPT) while their handler must live.
//  - When the program quits, this run's toasts still in the Action Center are either shown again silently as protocol
//    toasts with the same tag — a press then starts the program with kurokawatools://note?id=… (main.rs → desktop.rs
//    queue → notices.rs address → kept until the page asks) — where those links open THIS
//    program, or removed (a portable copy: nothing could take their click). A crash skips this: those toasts' clicks
//    then reach nothing.
//
// Every WinRT call is fallible and answered as Err(why); nothing here panics. Rules: noticelogic.rs, gaplogic.rs section 5.
use std::sync::Mutex;

use tauri::AppHandle;
use windows::core::{IInspectable, Interface, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{NotificationSetting, ToastActivatedEventArgs, ToastNotification, ToastNotificationManager};

use crate::gaplogic as logic;
use crate::noticelogic::{self as notes, Notice};

struct Kept {
    tag: String,
    group: String,
    n: Notice,
    // (Held so its Activated handler lives; never read.)
    #[allow(dead_code)]
    toast: ToastNotification,
}

static KEPT: Mutex<logic::Ring<Kept>> = Mutex::new(logic::Ring::new());

fn err(e: windows::core::Error) -> String {
    format!("WinRT: {}", e)
}

/// (A portable copy, a bare program) this process's AppUserModelID set to the app's — at start, before any window.
pub fn set_process_app_id() -> Result<(), String> {
    unsafe { windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(windows::core::w!("app.kurokawa.tools")) }.map_err(err)
}

fn toast(xml: &str, n: &Notice) -> windows::core::Result<ToastNotification> {
    let doc = XmlDocument::new()?;
    doc.LoadXml(&HSTRING::from(xml))?;
    let t = ToastNotification::CreateToastNotification(&doc)?;
    t.SetTag(&HSTRING::from(notes::tag_of(&n.id)))?;
    t.SetGroup(&HSTRING::from(notes::group_of(&n.id)))?;
    if n.still {
        t.SetSuppressPopup(true)?;
    }
    Ok(t)
}

/// Toasts, their click and buttons wired in-process → Ok, or Err(why) (notifier.rs then tries PowerShell's). One with
/// the same id takes the earlier one's place.
pub fn show(app: &AppHandle, app_id: &str, l: &[Notice]) -> Result<(), String> {
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id)).map_err(err)?;
    // (Off in the system's settings, for this app or for all: nothing would show — the stand-in instead.)
    if let Ok(s) = notifier.Setting() {
        if s != NotificationSetting::Enabled {
            return Err("this app's notices are off in the system's settings".to_string());
        }
    }
    let key = crate::notices::key();
    for n in l {
        let t = toast(&notes::toast_xml(n, &key, &logic::xml_escape, false), n).map_err(err)?;
        let a2 = app.clone();
        t.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, e| {
            // (Which button: the address it carries; the toast itself carries «open».)
            if let Some(a) = e.as_ref().and_then(|x| x.cast::<ToastActivatedEventArgs>().ok()).and_then(|x| x.Arguments().ok()) {
                crate::notices::address(&a2, &a.to_string());
            }
            Ok(())
        }))
        .map_err(err)?;
        notifier.Show(&t).map_err(err)?;
        if let Ok(mut g) = KEPT.lock() {
            let _ = g.push(Kept { tag: notes::tag_of(&n.id), group: notes::group_of(&n.id).to_string(), n: n.clone(), toast: t }, logic::MAX_KEPT);
        }
    }
    Ok(())
}

/// Taken out of the Action Center (`task.*`: the whole group).
pub fn gone(app_id: &str, ids: &[String]) -> Result<(), String> {
    let h = ToastNotificationManager::History().map_err(err)?;
    for id in ids {
        // (One that is not there any more answers an error: as wished.)
        let (group, app) = (HSTRING::from(notes::group_of(id)), HSTRING::from(app_id));
        if id.ends_with(".*") {
            let _ = h.RemoveGroupWithId(&group, &app);
        } else {
            let _ = h.RemoveGroupedTagWithId(&HSTRING::from(notes::tag_of(id)), &group, &app);
        }
    }
    Ok(())
}

/// The tags of this app's toasts in the Action Center now.
fn present(app_id: &str) -> windows::core::Result<Vec<String>> {
    let list = ToastNotificationManager::History()?.GetHistoryWithId(&HSTRING::from(app_id))?;
    let mut out: Vec<String> = Vec::new();
    for i in 0..list.Size()? {
        if let Ok(t) = list.GetAt(i) {
            if let Ok(tag) = t.Tag() {
                out.push(tag.to_string());
            }
        }
    }
    Ok(out)
}

/// The program quits: this run's toasts still shown re-posted as protocol toasts (`link_ours`: the kurokawatools:
/// links open this program) or removed — gaplogic.rs exit_plan.
pub fn at_exit(app_id: &str, link_ours: bool) {
    let kept: Vec<Kept> = match KEPT.lock() {
        Ok(mut g) => g.take_all(),
        Err(_) => return,
    };
    match logic::exit_plan(link_ours, kept.len()) {
        logic::ExitPlan::Nothing => {}
        logic::ExitPlan::Remove => {
            let _ = gone(app_id, &kept.iter().map(|k| k.n.id.clone()).collect::<Vec<_>>());
        }
        logic::ExitPlan::Repost => {
            let tags: Vec<String> = kept.iter().map(|k| k.tag.clone()).collect();
            let still = logic::still_shown(&tags, &present(app_id).unwrap_or_default());
            let notifier = match ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id)) {
                Ok(n) => n,
                Err(_) => return,
            };
            let key = crate::notices::key();
            for (i, k) in kept.iter().enumerate().filter(|(_, k)| still.contains(&k.tag)) {
                // (Shown again with something more in it: the last of them.)
                if kept[i + 1..].iter().any(|o| o.tag == k.tag && o.group == k.group) {
                    continue;
                }
                let n = Notice { still: true, ..k.n.clone() };
                if let Ok(t) = toast(&notes::toast_xml(&n, &key, &logic::xml_escape, true), &n) {
                    let _ = notifier.Show(&t);
                }
            }
        }
    }
}

/// (Self-test) how many toasts are kept alive here.
pub fn kept() -> usize {
    KEPT.lock().map(|g| g.len()).unwrap_or(0)
}
