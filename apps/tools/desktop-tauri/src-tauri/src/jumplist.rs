// The menu of the app's button on the taskbar (Windows): what to go on watching, today's episodes, the downloads — the
// page's list (src/home/push.ts), written through ICustomDestinationList. Each entry starts this program with a
// kurokawatools://go/… address, which the single-instance plugin hands to the running one (desktop.rs → the page's
// #/add?u=…, src/home/go.ts). An entry the user removed from the menu is left out, as Windows asks. Elsewhere: nothing.
use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub title: String,
    pub sub: String,
    pub link: String,
}
/// «title» empty: the tasks at the end of the menu.
#[derive(Debug, Clone, PartialEq)]
pub struct Group {
    pub title: String,
    pub items: Vec<Item>,
}

fn line(v: Option<&Value>, max: usize) -> String {
    v.and_then(|x| x.as_str()).unwrap_or("").chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}
/// (The address becomes the program's argument: only the page's own, with nothing that would end or split it.)
fn link_ok(s: &str) -> bool {
    s.starts_with("kurokawatools://go/") && s.len() < 300 && s.chars().all(|c| c.is_ascii_alphanumeric() || ":/%._-~".contains(c))
}
pub fn parse(o: &Value) -> Vec<Group> {
    let empty = Vec::new();
    o.get("groups")
        .and_then(|x| x.as_array())
        .unwrap_or(&empty)
        .iter()
        .take(4)
        .map(|g| Group {
            title: line(g.get("title"), 60),
            items: g
                .get("items")
                .and_then(|x| x.as_array())
                .unwrap_or(&empty)
                .iter()
                .map(|i| Item { title: line(i.get("title"), 120), sub: line(i.get("sub"), 200), link: line(i.get("link"), 300) })
                .filter(|i| !i.title.is_empty() && link_ok(&i.link))
                .take(8)
                .collect(),
        })
        .collect()
}

/// `{ groups: [{ title, items: [{ title, sub?, link }] }] }` → `{ on }`: whether this build writes the menu. No groups:
/// the menu is as Windows makes it.
#[tauri::command]
pub async fn kt_jump_list(o: Value) -> Result<Value, String> {
    let groups = parse(&o);
    #[cfg(all(windows, feature = "deskplay"))]
    {
        let r = tauri::async_runtime::spawn_blocking(move || win::write(&groups)).await.map_err(|e| e.to_string())?;
        r.map(|_| json!({ "on": true })).map_err(|e| e.to_string())
    }
    #[cfg(not(all(windows, feature = "deskplay")))]
    {
        let _ = groups;
        Ok(json!({ "on": false }))
    }
}

#[cfg(all(windows, feature = "deskplay"))]
mod win {
    use windows::core::{Interface, Result, HSTRING, PCWSTR};
    use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{DestinationList, EnumerableObjectCollection, GetCurrentProcessExplicitAppUserModelID, ICustomDestinationList, IShellLinkW, ShellLink};

    use super::{Group, Item};

    /// On its own thread (spawn_blocking): COM is taken up and let go here.
    pub fn write(groups: &[Group]) -> Result<()> {
        unsafe {
            let own = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let r = apply(groups);
            if own {
                CoUninitialize();
            }
            r
        }
    }
    unsafe fn apply(groups: &[Group]) -> Result<()> {
        let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
        // (A copy that named itself to the taskbar: the menu is that name's. Else Windows knows it by its shortcut.)
        if let Ok(id) = GetCurrentProcessExplicitAppUserModelID() {
            let set = list.SetAppID(PCWSTR(id.0));
            CoTaskMemFree(Some(id.0 as *const _));
            set?;
        }
        if groups.iter().all(|g| g.items.is_empty()) {
            return list.DeleteList(PCWSTR::null());
        }
        let mut slots = 0u32;
        let removed: IObjectArray = list.BeginList(&mut slots)?;
        let gone = links_of(&removed);
        let exe = HSTRING::from(std::env::current_exe().unwrap_or_default().as_os_str());
        for g in groups {
            let all: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
            let mut n = 0;
            for i in g.items.iter().filter(|i| !gone.contains(&i.link)) {
                all.AddObject(&entry(&exe, i)?)?;
                n += 1;
            }
            if n == 0 {
                continue;
            }
            let arr: IObjectArray = all.cast()?;
            // (Refused where the user switched «recently opened items» off: the tasks still show.)
            let _ = if g.title.is_empty() { list.AddUserTasks(&arr) } else { list.AppendCategory(&HSTRING::from(g.title.as_str()), &arr) };
        }
        list.CommitList()
    }
    unsafe fn entry(exe: &HSTRING, i: &Item) -> Result<IShellLinkW> {
        let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        l.SetPath(exe)?;
        l.SetArguments(&HSTRING::from(i.link.as_str()))?;
        l.SetIconLocation(exe, 0)?;
        if !i.sub.is_empty() {
            l.SetDescription(&HSTRING::from(i.sub.as_str()))?;
        }
        let p: IPropertyStore = l.cast()?;
        p.SetValue(&PKEY_Title, &PROPVARIANT::from(i.title.as_str()))?;
        p.Commit()?;
        Ok(l)
    }
    unsafe fn links_of(a: &IObjectArray) -> Vec<String> {
        let mut out = Vec::new();
        for k in 0..a.GetCount().unwrap_or(0) {
            if let Ok(l) = a.GetAt::<IShellLinkW>(k) {
                let mut buf = [0u16; 320];
                if l.GetArguments(&mut buf).is_ok() {
                    out.push(String::from_utf16_lossy(&buf[..buf.iter().position(|c| *c == 0).unwrap_or(0)]));
                }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pages_list() {
        let g = parse(&json!({ "groups": [
            { "title": "Continue\nwatching", "items": [
                { "title": "A show", "sub": "Episode 3", "link": "kurokawatools://go/play/anime%3A1/_/3" },
                { "title": "", "link": "kurokawatools://go/today" },
                { "title": "No", "link": "kurokawatools://go/play/x\" --bad" },
                { "title": "No", "link": "https://example.org/" } ] },
            { "title": "", "items": [{ "title": "Downloads", "link": "kurokawatools://go/downloads" }] } ] }));
        assert_eq!(g.len(), 2);
        assert_eq!(g[0].title, "Continuewatching");
        assert_eq!(g[0].items.len(), 1);
        assert_eq!(g[1].items[0].sub, "");
        assert!(parse(&json!({})).is_empty());
    }
}
