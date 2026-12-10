mpv for the Tauri shell on Windows, bundled as resources/mpv/ (tauri.conf.json "bundle.resources"): libmpv-2.dll, its
SOURCE.txt and its version marker (.kurokawa-pack). The program finds it beside itself in mpv/ (vtffmpeg.rs mpv_pack_dir).
The release fills this folder with ../desktop/mpv-pack.cjs --bundle ../desktop-tauri/mpv (the pinned shinchiro build,
checked by SHA-256); the DLL is never committed. This file keeps the folder (and so the build) there without it.
