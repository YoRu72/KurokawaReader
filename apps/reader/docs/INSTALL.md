## Installing

### Android
1. Download the APK that matches your phone — `arm64-v8a` fits almost every phone made since 2016; `armeabi-v7a` is for older 32‑bit devices; `universal` works everywhere but is larger.
2. Open the file. If Android asks, allow installing from this source (Settings → Apps → Special access → Install unknown apps).
3. Updates install over the previous version and keep your library; the app offers them itself (*Settings → App updates*).

### Windows
Run `KurokawaReader-<version>-windows-x64.exe` (about 13 MB): one screen — **Install**, with *Options* for the folder, a desktop shortcut, opening EPUB, PDF and other books with KurokawaReader, and opening it when done. It installs for you only, in a few seconds, with no administrator prompt. `…-windows-x64-setup.exe` is the classic installer (silent installs: `/S`); `…-windows-x64-portable.zip` runs from any folder and never updates itself. SmartScreen may warn because the build is not code‑signed — choose *More info → Run anyway*.
**Coming from the previous KurokawaReader?** Update it from inside the app (*Settings → App updates*): it prepares your library, checks it, then installs the new app, which brings everything over on its first start. Nothing is deleted from your library. If you install the new app by hand while the previous one is still there, the previous one is kept beside it until you open it once and let it update.

### Updates
The app updates itself from *Settings → App updates*: it downloads the new version, checks it against the release's SHA-256, and installs it in place (Windows). The portable zip is updated by hand.

### The previous build (old engine)
Each release also repeats the last copy of the previous program (`…-win-x64.exe`, `latest.yml`) — not as a download to choose, only so that a copy of it still on someone's computer can update itself to this app, which brings its library over. Its own data folder is left as it is.

### Web
The hosted app at **https://yoru72.github.io/KurokawaReader/** installs from any browser (Chrome, Edge: *Install app* / *Add to Home Screen*) and updates itself. To self-host, unzip `KurokawaReader-web.zip` onto any static host served over HTTPS — it works from a sub-folder too.
