// The app's AndroidManifest.xml, patched (called by overlay.mjs after `npx cap add android`; a pure function so
// tests/openwith.cjs can run it on a fixture): permissions, services, the hand-written intent filters (magnets,
// .torrent files, links shared, the installer, the player, «Save to device», the picker) and the activity-aliases of
// «Open with» written from openwith.json — each with its own switch in Settings → Files.
import { readFileSync } from 'node:fs';
import { A11Y_SERVICE } from './a11y.mjs';

/** The «Open with» table (openwith.json). */
export const OPEN_WITH = JSON.parse(readFileSync(new URL('./openwith.json', import.meta.url), 'utf8'));

/** Path patterns for these extensions, as the manifest writes them (`\\.` is a dot to aapt and to Android's glob):
 *  lower and upper case, the name with up to three more dots before the extension (Android's `.*` stops at the first
 *  dot it can, so «[Group] Show.S01.E03.zip» needs the longer forms — ZArchiver's ladder, four steps here). */
export function pathPatterns(exts) {
  const dot = '\\\\.'; const out = [];
  for (const e of exts) for (const x of [...new Set([e.toLowerCase(), e.toUpperCase()])]) for (let n = 0; n < 4; n++) out.push(`.*${(dot + '.*').repeat(n)}${dot}${x}`);
  return out;
}
const CAT = (c) => `        <category android:name="android.intent.category.${c}" />`;
/** One entry of the table as an activity-alias of KtOpenActivity (the invisible activity that stays in the calling
 *  app's task and hands the files to the page). Off ones are written android:enabled="false": the switch in
 *  Settings → Files turns them on (PackageManager.setComponentEnabledSetting). */
export function aliasXml(e, target = OPEN_WITH.target) {
  const filters = e.filters.map((f) => {
    const lines = [`      <intent-filter android:label="@string/${e.res}">`, ...f.actions.map((a) => `        <action android:name="${a}" />`), CAT('DEFAULT')];
    for (const s of f.schemes ?? []) lines.push(`        <data android:scheme="${s}" />`);
    if (f.host) lines.push(`        <data android:host="${f.host}" />`);
    for (const m of f.mimes ?? []) lines.push(`        <data android:mimeType="${m}" />`);
    for (const p of f.exts ? pathPatterns(f.exts) : []) lines.push(`        <data android:pathPattern="${p}" />`);
    return [...lines, '      </intent-filter>'].join('\n');
  });
  return [`    <activity-alias android:name=".${e.alias}" android:targetActivity="${target}" android:enabled="${e.on ? 'true' : 'false'}" android:exported="true" android:label="@string/${e.res}" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">`, ...filters, '    </activity-alias>'].join('\n');
}
/** The «Open with» part of the manifest: the target activity and every generated alias, between two marks. */
export function openWithXml(table = OPEN_WITH) {
  return ['    <!-- open-with:start (written from native/android/openwith.json) -->',
    `    <activity android:name="${table.target}" android:exported="true" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:excludeFromRecents="true" android:noHistory="false" android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize" />`,
    ...table.entries.filter((e) => e.generated).map((e) => aliasXml(e, table.target)),
    '    <!-- open-with:end -->'].join('\n');
}
/** What the manifest's components claim, read back: for each, its name and its filters' actions, MIME types,
 *  schemes, hosts and path patterns. */
export function readFilters(xml) {
  const out = [];
  for (const m of xml.matchAll(/<(activity-alias|activity|service|receiver)(?=[\s>])([^>]*?)(?<!\/)>([\s\S]*?)<\/\1>/g)) {
    const name = /android:name="([^"]+)"/.exec(m[2])?.[1] ?? '?'; const enabled = !/android:enabled="false"/.test(m[2]); const target = /android:targetActivity="([^"]+)"/.exec(m[2])?.[1] ?? '';
    for (const f of m[3].matchAll(/<intent-filter\b([^>]*)>([\s\S]*?)<\/intent-filter>/g)) {
      const attr = (a) => [...f[2].matchAll(new RegExp(`android:${a}="([^"]*)"`, 'g'))].map((x) => x[1]);
      const actions = [...f[2].matchAll(/<action android:name="([^"]+)"/g)].map((x) => x[1]);
      out.push({ tag: m[1], component: name, enabled, target, label: /android:label="([^"]+)"/.exec(f[1])?.[1] ?? '', actions, mimes: attr('mimeType'), schemes: attr('scheme'), hosts: attr('host'), patterns: attr('pathPattern') });
    }
  }
  return out;
}
/** The build's own check: no path pattern without a host in its filter (Android would ignore it and match every
 *  file of that type), and no two activities claiming the same action + type + pattern (each would show twice in
 *  the same list, and one could never be told apart — but for a text shared, which goes to the app or, by a name of its
 *  own, to the app's browser). Services (quick-settings tiles) are not «Open with» entries. */
export function checkFilters(xml) {
  const faults = []; const seen = new Map();
  // (One name twice: the build would stop at it, or one entry silently take the other's place.)
  const names = [...xml.matchAll(/<activity(?:-alias)?(?=[\s>])[^>]*?android:name="([^"]+)"/g)].map((m) => m[1]); for (const n of new Set(names.filter((x, i) => names.indexOf(x) !== i))) faults.push(`${n}: declared twice`);
  for (const f of readFilters(xml)) {
    if (f.tag !== 'activity' && f.tag !== 'activity-alias') continue;
    if (f.patterns.length && !f.hosts.length) faults.push(`${f.component}: pathPattern without android:host`);
    for (const a of f.actions.filter((x) => x !== 'android.intent.action.MAIN')) for (const m of f.mimes.length ? f.mimes : ['']) for (const p of f.patterns.length ? f.patterns : ['']) {
      const k = `${a}|${m}|${p}`; const who = seen.get(k);
      if (who && who !== f.component && !(f.component === '.KtBrowserShare' && k === 'android.intent.action.SEND|text/plain|') && !(f.component === '.KtSend' && who === '.KtSave') /* (the Share menu's two entries, both for anything: «Save to device», «Share over Wi-Fi») */) faults.push(`${f.component} and ${who} both claim ${a} ${m || '(no type)'} ${p}`.trim()); else seen.set(k, f.component);
    }
  }
  return faults;
}

export function patchManifest(manifest, { a11y = false } = {}) {
if (!manifest.includes('xmlns:tools')) manifest = manifest.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
if (!manifest.includes('FOREGROUND_SERVICE_DATA_SYNC')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.SET_WALLPAPER" />
    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <application`);
  manifest = manifest.replace('</application>', `    <service android:name=".KtService" android:exported="false" android:foregroundServiceType="dataSync|specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Downloads and torrents the user started, kept going while the app is in the background" /></service>
    <service android:name=".KtService$Capture" android:exported="false" android:foregroundServiceType="dataSync|specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Capture runs (pictures taken from a video) the user started, kept going while the app is in the background" /></service>
    <service android:name=".KtFileService" android:exported="false" android:foregroundServiceType="dataSync|specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Copying, moving and archiving files the user started, kept going while the app is in the background" /></service>
    <receiver android:name=".KtFileService$Actions" android:exported="false" />
    <activity android:name=".KtAuthActivity" android:exported="false" android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize" android:windowSoftInputMode="adjustResize" />
    <activity android:name=".KtBrowserActivity" android:exported="false" android:configChanges="orientation|screenSize|keyboard|keyboardHidden|navigation|uiMode|density|screenLayout|smallestScreenSize" android:windowSoftInputMode="adjustResize" />
    <!-- The Manga section's engine and the sites' own pages: a process of their own (KtMangaService) -->
    <service android:name=".KtMangaService" android:exported="false" android:process=":manga" android:foregroundServiceType="dataSync|specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Chapters the user chose to download, kept going while the app is in the background" /></service>
    <activity android:name=".KtMangaPageActivity" android:exported="false" android:process=":manga" android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize|uiMode" android:windowSoftInputMode="adjustResize" />
    <!-- Kurokawa Tools in every app's file picker (Open / Save), and «Save to device» in every app's share sheet -->
    <provider android:name=".KtDocumentsProvider" android:authorities="app.kurokawa.tools.documents" android:exported="true" android:grantUriPermissions="true" android:permission="android.permission.MANAGE_DOCUMENTS">
      <intent-filter><action android:name="android.content.action.DOCUMENTS_PROVIDER" /></intent-filter>
    </provider>
    <activity-alias android:name=".KtSave" android:targetActivity=".MainActivity" android:exported="true" android:label="@string/kt_save" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">
      <intent-filter android:label="@string/kt_save">
        <action android:name="android.intent.action.SEND" />
        <action android:name="android.intent.action.SEND_MULTIPLE" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:mimeType="*/*" />
      </intent-filter>
    </activity-alias>
    <activity-alias android:name=".KtBrowserShare" android:targetActivity=".MainActivity" android:exported="true" android:label="@string/kt_browse" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">
      <intent-filter android:label="@string/kt_browse">
        <action android:name="android.intent.action.SEND" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:mimeType="text/plain" />
      </intent-filter>
    </activity-alias>
    <activity-alias android:name=".KtSend" android:targetActivity=".MainActivity" android:exported="true" android:label="@string/kt_send" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">
      <intent-filter android:label="@string/kt_send">
        <action android:name="android.intent.action.SEND" />
        <action android:name="android.intent.action.SEND_MULTIPLE" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:mimeType="*/*" />
      </intent-filter>
    </activity-alias>
    </application>`);
}
// (The app's icon held: res/xml/shortcuts.xml, on the launcher's activity.)
if (!manifest.includes('android.app.shortcuts')) manifest = manifest.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/, `$1
      <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />`);
if (!manifest.includes('android:scheme="magnet"')) {
  manifest = manifest.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/, `$1
      <!-- Magnet links, .torrent files, and links shared to the app -->
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="magnet" />
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:mimeType="application/x-bittorrent" />
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="content" />
        <data android:scheme="file" />
        <data android:host="*" />
        <data android:mimeType="application/octet-stream" />
${pathPatterns(['torrent']).map((p) => `        <data android:pathPattern="${p}" />`).join('\n')}
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.SEND" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:mimeType="text/plain" />
        <data android:mimeType="application/x-bittorrent" />
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="kurokawatools" />
      </intent-filter>
      <!-- The «add this repository» link on the page of a repository of manga extensions: looked at first, added when the reader says so -->
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="tachiyomi" android:host="add-repo" />
        <data android:scheme="mihon" android:host="add-repo" />
      </intent-filter>
      <!-- An anime's or a manga's page on AniList, MyAnimeList or MangaDex: offered to open in the app (its page there) -->
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="https" />
        <data android:host="anilist.co" android:pathPrefix="/anime/" />
        <data android:host="myanimelist.net" android:pathPrefix="/anime/" />
        <data android:host="anilist.co" android:pathPrefix="/manga/" />
        <data android:host="myanimelist.net" android:pathPrefix="/manga/" />
        <data android:host="mangadex.org" android:pathPrefix="/title/" />
      </intent-filter>
`);
}
// --- device battery on the phone (0.21 P2, KtBattery): the PAIRED devices and the levels Android knows. «Nearby devices»
// (BLUETOOTH_CONNECT, Android 12+, asked on the page) — never BLUETOOTH_SCAN (nothing is searched for, so neither
// location nor neverForLocation), never BLUETOOTH_ADMIN (nothing is paired). The old BLUETOOTH up to Android 11 only.
// Bluetooth is not required: a phone without it still installs the app (the page says so calmly). ---
// Each line added on its own: a manifest that already names one of them (a plugin's BLUETOOTH_CONNECT, say) still gets
// the others, and none twice.
{
  const bt = [];
  if (!/android:name="android\.permission\.BLUETOOTH"/.test(manifest)) bt.push('<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />');
  if (!/android:name="android\.permission\.BLUETOOTH_CONNECT"/.test(manifest)) bt.push('<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />');
  if (!/<uses-feature android:name="android\.hardware\.bluetooth"/.test(manifest)) bt.push('<uses-feature android:name="android.hardware.bluetooth" android:required="false" />');
  if (bt.length) manifest = manifest.replace('<application', `${bt.join('\n    ')}\n    <application`);
}
// --- (0.27.5) the player in the phone's media controls: playing on in the background with its media notification
// (KtMediaSession: a foreground service of type mediaPlayback only then) and the notification's buttons ---
if (!manifest.includes('KtMediaSession')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <application`);
  manifest = manifest.replace('</application>', `    <service android:name=".KtMediaSession$Svc" android:exported="false" android:foregroundServiceType="mediaPlayback" />
    <receiver android:name=".KtMediaSession$Buttons" android:exported="false" />
    </application>`);
}
// --- the notices' buttons (KtNotify) and the check for news while the app is closed (KtUpdateJob: a job of the system's
// scheduler, planned again by the system after a restart; no foreground service and nothing exact) ---
if (!manifest.includes('KtUpdateJob')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <application`);
  manifest = manifest.replace('</application>', `    <service android:name=".KtUpdateJob" android:exported="false" android:permission="android.permission.BIND_JOB_SERVICE" />
    <receiver android:name=".KtNotify$Press" android:exported="false" />
    </application>`);
}
// --- the screen translator (the «Translate on screen» add-on): appearing over other apps, reading the screen's text
// (accessibility service) or a picture of it (screen capture), its foreground service and quick-settings tile ---
if (!manifest.includes('KtScreenService')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" tools:ignore="ScopedStorage" />
    <application`);
  manifest = manifest.replace('</application>', `    <service android:name=".KtScreenService" android:exported="false" android:foregroundServiceType="specialUse|mediaProjection"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="A floating translator bubble the user opened over other apps" /></service>
${a11y ? A11Y_SERVICE : ''}    <service android:name=".KtDownloadsTile" android:exported="true" android:label="@string/kt_downloads_tile" android:icon="@android:drawable/stat_sys_download" android:permission="android.permission.BIND_QUICK_SETTINGS_TILE">
      <intent-filter><action android:name="android.service.quicksettings.action.QS_TILE" /></intent-filter>
    </service>
    <receiver android:name=".KtService$Actions" android:exported="false" />
    <receiver android:name=".KtHome" android:exported="false" android:label="@string/kt_home_widget">
      <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
      <meta-data android:name="android.appwidget.provider" android:resource="@xml/kt_home_widget" />
    </receiver>
    <provider android:name="rikka.shizuku.ShizukuProvider" android:authorities="app.kurokawa.tools.shizuku" android:multiprocess="false" android:enabled="true" android:exported="true" android:permission="android.permission.INTERACT_ACROSS_USERS_FULL" />
    <service android:name=".KtFolderShare$Fg" android:exported="false" android:foregroundServiceType="specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Folder shared on the local network" /></service>
    <service android:name=".KtShare$Fg" android:exported="false" android:foregroundServiceType="specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Files the user chose, sent to another device on the local network" /></service>
    <service android:name=".KtFolderShare$TileSvc" android:exported="true" android:label="@string/kt_share_tile" android:icon="@android:drawable/stat_sys_upload" android:permission="android.permission.BIND_QUICK_SETTINGS_TILE">
      <intent-filter><action android:name="android.service.quicksettings.action.QS_TILE" /></intent-filter>
    </service>
    <service android:name=".KtScreenTile" android:exported="true" android:label="@string/kt_screen_tile" android:icon="@android:drawable/ic_menu_view" android:permission="android.permission.BIND_QUICK_SETTINGS_TILE">
      <intent-filter><action android:name="android.service.quicksettings.action.QS_TILE" /></intent-filter>
      <meta-data android:name="android.service.quicksettings.TOGGLEABLE_TILE" android:value="true" />
    </service>
    <activity-alias android:name=".KtInstaller" android:targetActivity=".MainActivity" android:exported="true" android:label="@string/kt_installer" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">
      <intent-filter android:label="@string/kt_installer">
        <action android:name="android.intent.action.VIEW" />
        <action android:name="android.intent.action.INSTALL_PACKAGE" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:scheme="content" />
        <data android:scheme="file" />
        <data android:mimeType="application/vnd.android.package-archive" />
      </intent-filter>
      <intent-filter android:label="@string/kt_installer">
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:scheme="content" />
        <data android:scheme="file" />
        <data android:mimeType="application/octet-stream" />
        <data android:mimeType="application/zip" />
        <data android:host="*" />
        <data android:pathPattern=".*\\\\.apks" />
        <data android:pathPattern=".*\\\\.xapk" />
        <data android:pathPattern=".*\\\\.apkm" />
      </intent-filter>
    </activity-alias>
    <!-- «Kurokawa Player»: videos and sound opened with the app from a file manager, a browser or another app
         (MX Player's extras honoured: position, title, subs, headers; the position handed back when it closes). -->
    <activity-alias android:name=".KtPlayer" android:targetActivity=".MainActivity" android:exported="true" android:label="@string/kt_player" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round">
      <intent-filter android:label="@string/kt_player">
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="content" />
        <data android:scheme="file" />
        <data android:scheme="http" />
        <data android:scheme="https" />
        <data android:scheme="rtsp" />
        <data android:mimeType="video/*" />
        <data android:mimeType="audio/*" />
        <data android:mimeType="application/vnd.apple.mpegurl" />
        <data android:mimeType="application/x-mpegurl" />
        <data android:mimeType="application/mp4" />
      </intent-filter>
    </activity-alias>
    <activity android:name=".KtScreenLaunch" android:exported="true" android:enabled="false" android:label="@string/kt_screen_tile" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:excludeFromRecents="true" android:noHistory="true" android:taskAffinity="app.kurokawa.tools.screen" android:launchMode="singleInstance">
      <intent-filter><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent-filter>
    </activity>
    <!-- «Kurokawa Tools» as a file picker for other apps (Open / Attach a file): GET_CONTENT and PICK, one file or
         several; the answer carried back by this invisible activity in the caller's task. -->
    <activity android:name=".KtPickActivity" android:exported="true" android:label="@string/kt_pick" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:excludeFromRecents="true" android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize">
      <intent-filter android:label="@string/kt_pick">
        <action android:name="android.intent.action.GET_CONTENT" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.OPENABLE" />
        <data android:mimeType="*/*" />
      </intent-filter>
      <intent-filter android:label="@string/kt_pick">
        <action android:name="android.intent.action.GET_CONTENT" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:mimeType="*/*" />
      </intent-filter>
      <intent-filter android:label="@string/kt_pick">
        <action android:name="android.intent.action.PICK" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:mimeType="*/*" />
      </intent-filter>
    </activity>
    <activity android:name=".KtScreenCapture$Consent" android:exported="false" android:theme="@android:style/Theme.Translucent.NoTitleBar" android:excludeFromRecents="true" android:taskAffinity="app.kurokawa.tools.capture" android:launchMode="singleInstance" />
    </application>`);
}
manifest = manifest.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"');
if (!manifest.includes('android:launchMode')) manifest = manifest.replace('<activity', '<activity\n      android:launchMode="singleTask"');
// (Predictive Back, Android 14 and later: this activity alone — its Back is taken by KtBack.java and the App plugin —;
// for the whole app it would silence the older onBackPressed of the in-app browser, KtBrowserActivity.)
if (!manifest.includes('android:enableOnBackInvokedCallback')) manifest = manifest.replace('<activity', '<activity\n      android:enableOnBackInvokedCallback="true"');
// (The player's floating window: the main activity may shrink into picture in picture.)
if (!manifest.includes('android:supportsPictureInPicture')) manifest = manifest.replace('<activity', '<activity\n      android:supportsPictureInPicture="true"');
if (!manifest.includes('android:usesCleartextTraffic')) manifest = manifest.replace('<application', '<application android:usesCleartextTraffic="true"');
if (!manifest.includes('android:requestLegacyExternalStorage')) manifest = manifest.replace('<application', '<application android:requestLegacyExternalStorage="true"');
// (The other Kurokawa app is looked for by its package name: Android 11+ must be told.)
if (!manifest.includes('app.kurokawa.reader')) manifest = manifest.replace('</manifest>', `  <queries>\n    <package android:name="app.kurokawa.reader" />\n    <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>\n  </queries>\n</manifest>`);
  // «Open with»: the aliases of openwith.json, and Android 11's package visibility for the app chooser of Files
  // («Always open .mkv with…»: the apps that open a type, asked with queryIntentActivities).
  if (!manifest.includes('open-with:start')) manifest = manifest.replace('</application>', `${openWithXml()}\n    </application>`);
  if (!manifest.includes('<data android:mimeType="*/*" /></intent>')) manifest = manifest.replace('  </queries>', '    <intent><action android:name="android.intent.action.VIEW" /><data android:mimeType="*/*" /></intent>\n  </queries>');
  // Android TV: the app on the television's launcher row (LEANBACK_LAUNCHER on the main activity's own launcher filter,
  // the banner tvBannerXml() draws), and installable on a TV — no touch screen required. The page's TV mode turns on by
  // itself there (no touch screen and no mouse: src/main.ts).
  if (!manifest.includes('LEANBACK_LAUNCHER')) {
    manifest = manifest.replace(/(<action android:name="android\.intent\.action\.MAIN" \/>\s*<category android:name="android\.intent\.category\.LAUNCHER" \/>)/, '$1\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />');
    manifest = manifest.replace('<application', `<uses-feature android:name="android.software.leanback" android:required="false" />
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
    <application android:banner="@drawable/kt_tv_banner"`);
  }
  const faults = checkFilters(manifest);
  if (faults.length) throw new Error(`AndroidManifest.xml: ${faults.join('; ')}`);
  return manifest;
}

/** The Android TV banner (320×180 dp, res/drawable/kt_tv_banner.xml): the app's mark (native/icon/foreground.svg's
 *  arrows) on the dark ground of its icon, drawn as a vector so no picture is committed. */
/** The small picture of a notice of new chapters and episodes: an open book, one colour (Android tints it). */
export const noteIconXml = () => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M11,6.2C9.2,5 6.6,4.4 3.6,4.4C2.7,4.4 2,5.1 2,6v11.2c0,0.9 0.7,1.6 1.6,1.6c2.8,0 5.3,0.5 7.4,1.8zM13,6.2v14.4c2.1,-1.3 4.6,-1.8 7.4,-1.8c0.9,0 1.6,-0.7 1.6,-1.6V6c0,-0.9 -0.7,-1.6 -1.6,-1.6C17.4,4.4 14.8,5 13,6.2z" />
</vector>
`;
export function tvBannerXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="320dp" android:height="180dp" android:viewportWidth="320" android:viewportHeight="180">
  <path android:fillColor="#101722" android:pathData="M0,0h320v180h-320z" />
  <group android:pivotX="51.5" android:pivotY="51.5" android:scaleX="1.7" android:scaleY="1.7" android:translateX="108.5" android:translateY="38.5">
    <path android:strokeColor="#1F7FE0" android:strokeWidth="12" android:strokeLineCap="round" android:fillColor="#00000000" android:pathData="M38,26v46" />
    <path android:strokeColor="#1F7FE0" android:strokeWidth="12" android:strokeLineCap="round" android:strokeLineJoin="round" android:fillColor="#00000000" android:pathData="M27,62l11,13 11,-13" />
    <path android:strokeColor="#55B6FF" android:strokeWidth="12" android:strokeLineCap="round" android:fillColor="#00000000" android:pathData="M76,27L53,52" />
    <path android:strokeColor="#55B6FF" android:strokeWidth="12" android:strokeLineCap="round" android:fillColor="#00000000" android:pathData="M56,49l20,28" />
  </group>
</vector>
`;
}
