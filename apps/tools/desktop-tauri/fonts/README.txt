Subtitle faces for the Tauri shell, bundled as resources/fonts/ (tauri.conf.json "bundle.resources"): Fredoka,
Vazirmatn and Noto Sans JP. The release fills this folder with ../scripts/fetch-fonts.mjs --dest desktop-tauri/fonts
(each file checked by SHA-256); the fonts are never committed. At start src-tauri/src/fontseed.rs copies them into
mpv's fonts folder. This file keeps the folder (and so the build) there without them.
