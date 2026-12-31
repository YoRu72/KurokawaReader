// Run after `npx cap add android`: adds the document intent filters (so the
// app appears in "Open with" for EPUB/PDF/DOCX/…), the Arabic app name, the
// PROCESS_TEXT plugin and release signing (one APK for every processor: no ABI splits).
import { promises as fs } from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const app = path.join(root, 'android', 'app');
const pkgDir = path.join(app, 'src/main/java/app/kurokawa/reader');

const MIMES = [
  'application/epub+zip', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/x-fictionbook+xml', 'application/vnd.comicbook+zip', 'application/x-cbz', 'application/vnd.comicbook-rar', 'application/x-cbr', 'application/x-cb7', 'application/x-cbt',
  // (Word, Excel and PowerPoint's other kinds: with macros, a template, a show. In small letters, as Android gives them.)
  'application/vnd.ms-word.document.macroenabled.12', 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  'application/vnd.ms-excel.sheet.macroenabled.12', 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  'text/plain', 'text/markdown', 'text/html', 'application/xhtml+xml', 'text/csv', 'text/comma-separated-values',
  'application/x-mobipocket-ebook', 'application/vnd.amazon.ebook', 'application/vnd.amazon.mobi8-ebook', 'application/x-mobi8-ebook', 'application/apkg', 'application/vnd.anki',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4b', 'audio/aac', 'audio/ogg', 'audio/opus', 'audio/flac', 'audio/x-flac', 'audio/wav', 'audio/x-wav',
  'font/ttf', 'font/otf', 'font/woff', 'font/woff2', 'application/x-font-ttf', 'application/x-font-opentype', 'application/font-sfnt', 'application/vnd.ms-opentype', 'application/font-woff',
];
// Offered only when shared to the app, not from "Open with": archives — an APK is a ZIP to some file managers and
// installers, and the reader appeared in the menu of every APK; a comic in one is told by its content on import —,
// pictures — or the reader would stand beside the gallery for every photo; shared, one is a page for the scanner —, and
// whatever its sender has no type for (Kindle's azw3, fb2, cb7, an Anki deck): the page looks inside, and says so when
// it is nothing the app opens.
const SHARE_ONLY = [
  'application/zip', 'application/x-zip-compressed', 'application/rar', 'application/x-rar-compressed', 'application/vnd.rar', 'application/x-7z-compressed', 'application/x-tar', 'application/x-gtar-compressed',
  'image/*', 'text/*', 'application/octet-stream',
];

const data = (attrs) => `        <data ${attrs} />`;
const intentFilters = `
      <!-- Open documents from other apps (file managers, WhatsApp, browsers…) -->
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
${MIMES.map((m) => data(`android:mimeType="${m}"`)).join('\n')}
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="content" />
        <data android:scheme="file" />
        <!-- (Files whose type the sender does not know — not */*, which put the reader in the chooser for things it
             cannot open, an APK being installed among them. Nor by their extensions: Android looks at a path only
             together with a host, and these addresses have the sender's.) -->
        <data android:mimeType="application/octet-stream" />
        <data android:mimeType="application/x-zip" />
        <data android:mimeType="text/*" />
      </intent-filter>
      <!-- "Share to…" from other apps -->
      <intent-filter>
        <action android:name="android.intent.action.SEND" />
        <action android:name="android.intent.action.SEND_MULTIPLE" />
        <category android:name="android.intent.category.DEFAULT" />
${[...MIMES, ...SHARE_ONLY].map((m) => data(`android:mimeType="${m}"`)).join('\n')}
      </intent-filter>
`;

const manifestPath = path.join(app, 'src/main/AndroidManifest.xml');
let manifest = await fs.readFile(manifestPath, 'utf8');
if (!manifest.includes('android:scheme="kurokawareader"')) {
  manifest = manifest.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/, `$1
      <!-- OAuth redirects for cloud sync -->
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="kurokawareader" />
      </intent-filter>
`);
}
if (!manifest.includes('android:mimeType="application/pdf"')) {
  // Insert after the MAIN/LAUNCHER intent filter of the main activity.
  manifest = manifest.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/, `$1\n${intentFilters}`);
}
if (!manifest.includes('REQUEST_INSTALL_PACKAGES')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <!-- Whole-device scanning uses the ordinary read permission on Android 10 and older; from Android 11,
         "All files access", which the reader grants in system settings only if they choose to. -->
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <application`);
  if (!manifest.includes('xmlns:tools')) manifest = manifest.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
}
// The scanner's own camera (the web view asks for it; Capacitor turns that into the permission prompt).
if (!manifest.includes('android.permission.CAMERA')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <application`);
}
// Text-to-speech engines must be visible to the app (Android 11+), or TextToSpeech finds none.
// Conversions go on behind other apps: a foreground service ("data sync") with a progress notification.
if (!manifest.includes('KrJobService')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <application`);
  manifest = manifest.replace('</application>', `    <service android:name=".KrJobService" android:exported="false" android:foregroundServiceType="dataSync" />
    </application>`);
}
// The app lock: the device's biometrics (fingerprint, face) or its screen lock.
if (!manifest.includes('USE_BIOMETRIC')) manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.USE_BIOMETRIC" />
    <application`);
// Read aloud with the screen off: a foreground service of the "media playback" kind, with a media notification.
if (!manifest.includes('KrTtsService')) {
  manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <application`);
  manifest = manifest.replace('</application>', `    <service android:name=".KrTtsService" android:exported="false" android:foregroundServiceType="mediaPlayback" />
    </application>`);
}
if (!manifest.includes('android.intent.action.TTS_SERVICE')) {
  if (manifest.includes('<queries>')) manifest = manifest.replace('<queries>', `<queries>\n    <intent>\n      <action android:name="android.intent.action.TTS_SERVICE" />\n    </intent>`);
  else manifest = manifest.replace('</manifest>', `  <queries>\n    <intent>\n      <action android:name="android.intent.action.TTS_SERVICE" />\n    </intent>\n  </queries>\n</manifest>`);
}
if (!manifest.includes('app.kurokawa.tools')) {
  const q = `    <package android:name="app.kurokawa.tools" />`;
  manifest = manifest.includes('<queries>') ? manifest.replace('<queries>', `<queries>\n${q}`) : manifest.replace('</manifest>', `  <queries>\n${q}\n  </queries>\n</manifest>`);
}
if (!manifest.includes('android.intent.action.PROCESS_TEXT')) {
  const q = `    <intent>\n      <action android:name="android.intent.action.PROCESS_TEXT" />\n      <data android:mimeType="text/plain" />\n    </intent>`;
  manifest = manifest.includes('<queries>') ? manifest.replace('<queries>', `<queries>\n${q}`) : manifest.replace('</manifest>', `  <queries>\n${q}\n  </queries>\n</manifest>`);
}
manifest = manifest.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"');
if (!manifest.includes('android:launchMode')) manifest = manifest.replace('<activity', '<activity\n      android:launchMode="singleTask"');
// The text size or the display size changed in the system's settings (Samsung's font and screen zoom): handled by
// the WebView as it is — not the activity made again, which loaded the app afresh, in the library, a book closed.
manifest = manifest.replace(/android:configChanges="([^"]*)"/, (_m, v) => `android:configChanges="${[...new Set([...v.split('|'), 'fontScale', 'density'])].join('|')}"`);
// Launcher name the reader can choose: the MAIN/LAUNCHER filter moves off MainActivity onto
// activity-aliases — one that follows the system language, and one per supported language —
// and the plugin enables exactly one of them (setAppName).
if (!manifest.includes('android:name=".LauncherAuto"')) {
  manifest = manifest.replace(/\s*<intent-filter>\s*<action android:name="android.intent.action.MAIN" \/>\s*<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>/, '');
  const alias = (name, label, enabled) => `
        <activity-alias android:name=".${name}" android:targetActivity=".MainActivity" android:label="${label}" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round" android:exported="true" android:enabled="${enabled}">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>`;
  const aliases = [
    alias('LauncherAuto', '@string/app_name', 'true'),
    alias('LauncherEn', 'KurokawaReader', 'false'),
    alias('LauncherAr', '@string/app_name_ar', 'false'),
    alias('LauncherJa', '@string/app_name_ja', 'false'),
    alias('LauncherZh', '@string/app_name_zh', 'false'),
    alias('LauncherKo', '@string/app_name_ko', 'false'),
  ].join('');
  manifest = manifest.replace('</application>', `${aliases}\n    </application>`);
}
// Words selected in another app: «Look up in Kurokawa» in the menu beside Copy (KurokawaPlugin.processText is the other way
// round). An alias, for a label of its own; MainActivity makes them the address that shared words come with.
if (!manifest.includes('android:name=".LookUp"')) manifest = manifest.replace('</application>', `
        <activity-alias android:name=".LookUp" android:targetActivity=".MainActivity" android:label="@string/look_up" android:icon="@mipmap/ic_launcher" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.PROCESS_TEXT" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
        </activity-alias>
    </application>`);
// "All files access" (Android 11+), asked for only when the reader chooses to find books on the whole device
// or in Download — the folder Android's picker refuses to hand out.
if (!manifest.includes('MANAGE_EXTERNAL_STORAGE')) manifest = manifest.replace('<application', `<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" tools:ignore="ScopedStorage" />\n    <application`);
if (!manifest.includes('xmlns:tools')) manifest = manifest.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
// Back: Capacitor's App plugin takes it through AndroidX's OnBackPressedDispatcher (a callback that is always on) and
// hands it to the page as `backButton`; the page decides (src/ui/backstack.ts, "Back twice to leave a book"). The
// template leaves predictive back off (its targetSdk is below 36, where it would become the default); it is said
// here, so the Back the page receives stays the same when the template's targetSdk is raised: the press arrives when
// the gesture is let go, never a system animation back to the launcher half-way through a book.
if (!manifest.includes('enableOnBackInvokedCallback')) manifest = manifest.replace(/<application\b/, '<application android:enableOnBackInvokedCallback="false"');
await fs.writeFile(manifestPath, manifest);

// App name follows the system language: KurokawaReader by default, قارئ كروكاوا on Arabic devices.
const stringsPath = path.join(app, 'src/main/res/values/strings.xml');
let strings = await fs.readFile(stringsPath, 'utf8');
const NAMES = { ar: 'قارئ كروكاوا', ja: '黒川リーダー', zh: '黑川阅读器', ko: '쿠로카와 리더' };
const LOOK_UP = { ar: 'ابحث في كروكاوا', ja: '黒川で調べる', zh: '在黑川中查找', ko: '쿠로카와에서 찾기' };
strings = strings.replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">KurokawaReader</string>')
  .replace(/<string name="title_activity_main">[^<]*<\/string>/, '<string name="title_activity_main">KurokawaReader</string>');
// Fixed-language names for the chosen-name launcher aliases (same in every locale).
for (const [code, name] of Object.entries(NAMES)) if (!strings.includes(`app_name_${code}`)) strings = strings.replace('</resources>', `    <string name="app_name_${code}">${name}</string>\n</resources>`);
if (!strings.includes('"look_up"')) strings = strings.replace('</resources>', '    <string name="look_up">Look up in Kurokawa</string>\n</resources>');
await fs.writeFile(stringsPath, strings);
// Localised default name (the "follow the system" alias) per language.
for (const [code, name] of Object.entries(NAMES)) {
  await fs.mkdir(path.join(app, `src/main/res/values-${code}`), { recursive: true });
  await fs.writeFile(path.join(app, `src/main/res/values-${code}/strings.xml`), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">${name}</string>\n    <string name="title_activity_main">${name}</string>\n    <string name="look_up">${LOOK_UP[code]}</string>\n</resources>\n`);
}

// FileProvider paths: the update APK lives in the cache directory.
const fpPath = path.join(app, 'src/main/res/xml/file_paths.xml');
try {
  let fp = await fs.readFile(fpPath, 'utf8');
  if (!fp.includes('cache-path')) fp = fp.replace('</paths>', '    <cache-path name="kr_cache" path="." />\n</paths>');
  await fs.writeFile(fpPath, fp);
} catch { /* Capacitor template always ships it */ }

// Plugin + MainActivity
await fs.mkdir(pkgDir, { recursive: true });
// The app's own icon (native/icon/render.cjs draws it): the adaptive layers, the themed layer, the older launchers'.
await fs.cp(path.join(root, 'native/android/res'), path.join(root, 'android/app/src/main/res'), { recursive: true, force: true });
await fs.copyFile(path.join(root, 'native/android/KurokawaPlugin.java'), path.join(pkgDir, 'KurokawaPlugin.java'));
await fs.copyFile(path.join(root, 'native/android/MainActivity.java'), path.join(pkgDir, 'MainActivity.java'));
await fs.copyFile(path.join(root, 'native/android/KrWebView.java'), path.join(pkgDir, 'KrWebView.java'));
await fs.copyFile(path.join(root, 'native/android/KrJobService.java'), path.join(pkgDir, 'KrJobService.java'));
await fs.copyFile(path.join(root, 'native/android/KrTtsService.java'), path.join(pkgDir, 'KrTtsService.java'));
await fs.copyFile(path.join(root, 'native/android/KrBrowser.java'), path.join(pkgDir, 'KrBrowser.java'));
await fs.copyFile(path.join(root, 'native/android/KrPrint.java'), path.join(pkgDir, 'KrPrint.java'));
// (The window under the system's bars while a book is read: the Tools app's own class, package renamed, as its archive engine below.)
await fs.writeFile(path.join(pkgDir, 'KtReadBars.java'), (await fs.readFile(path.join(root, '..', 'tools', 'native', 'android', 'KtReadBars.java'), 'utf8')).replace(/^package app\.kurokawa\.tools;/m, 'package app.kurokawa.reader;'));
await fs.copyFile(path.join(root, 'native/android/KrDownloader.java'), path.join(pkgDir, 'KrDownloader.java'));
// The archive engine is the Tools app's (one engine, both apps — HatchZip's ways in one place): its source taken
// from there and renamed into this package at build time; native/android/KrArchive.java is the fallback when the
// Tools tree is absent (a checkout of this app alone).
{ const shared = path.join(root, '..', 'tools', 'native', 'android', 'KtArchive.java'); let src = null; try { src = await fs.readFile(shared, 'utf8'); } catch { /* none */ }
  if (src) { await fs.writeFile(path.join(pkgDir, 'KrArchive.java'), src.replace(/^package app\.kurokawa\.tools;/m, 'package app.kurokawa.reader;').replace(/\bKtArchive\b/g, 'KrArchive').replace(/\bKtFiles\.keepBoth\b/g, 'KrArchive.keepBothFile'));
    // What the engine asks of comes along, package renamed, class name kept: its name rules (KtNameSafe) and the putting
    // of a finished file over the old one (KtFileJobs) — both plain Java and org.json.
    for (const c of ['KtNameSafe', 'KtFileJobs']) await fs.writeFile(path.join(pkgDir, `${c}.java`), (await fs.readFile(path.join(root, '..', 'tools', 'native', 'android', `${c}.java`), 'utf8')).replace(/^package app\.kurokawa\.tools;/m, 'package app.kurokawa.reader;')); }
  else await fs.copyFile(path.join(root, 'native/android/KrArchive.java'), path.join(pkgDir, 'KrArchive.java')); }
await fs.copyFile(path.join(root, 'native/android/KrDoh.java'), path.join(pkgDir, 'KrDoh.java'));
await fs.copyFile(path.join(root, 'native/android/KrDohWeb.java'), path.join(pkgDir, 'KrDohWeb.java'));
await fs.copyFile(path.join(root, 'native/android/KrInstaller.java'), path.join(pkgDir, 'KrInstaller.java'));
// (The print job's callbacks can only be made from the android.print package: that one class lives there.)
const printDir = path.join(app, 'src/main/java/android/print');
await fs.mkdir(printDir, { recursive: true });
await fs.copyFile(path.join(root, 'native/android/KrPdfPrint.java'), path.join(printDir, 'KrPdfPrint.java'));
// Swap Capacitor's WebView for ours (suppresses the system selection menu). BridgeActivity
// inflates the library's bridge_layout_main; an app resource of the same name overrides it.
await fs.writeFile(path.join(app, 'src/main/res/layout/bridge_layout_main.xml'), `<?xml version="1.0" encoding="utf-8"?>
<androidx.coordinatorlayout.widget.CoordinatorLayout xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    tools:context="com.getcapacitor.BridgeActivity">

    <app.kurokawa.reader.KrWebView
        android:id="@+id/webview"
        android:layout_width="fill_parent"
        android:layout_height="fill_parent" />

</androidx.coordinatorlayout.widget.CoordinatorLayout>
`);

// Signing config read from environment variables set by CI. One APK for every processor (app-release.apk): the
// release publishes only the universal one, so no ABI splits are built.
const gradlePath = path.join(app, 'build.gradle');
let gradle = await fs.readFile(gradlePath, 'utf8');
// versionCode / versionName follow package.json so each release installs over the last.
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const [maj, min, pat] = pkg.version.split('.').map((n) => parseInt(n, 10) || 0);
gradle = gradle.replace(/versionCode \d+/, `versionCode ${maj * 10000 + min * 100 + pat}`).replace(/versionName "[^"]*"/, `versionName "${pkg.version}"`);
if (!gradle.includes('KR_KEYSTORE')) {
  gradle = gradle.replace(/android \{/, `android {
    signingConfigs {
        release {
            if (System.getenv("KR_KEYSTORE") != null) {
                storeFile file(System.getenv("KR_KEYSTORE"))
                storePassword System.getenv("KR_KEYSTORE_PASSWORD")
                keyAlias System.getenv("KR_KEY_ALIAS")
                keyPassword System.getenv("KR_KEY_PASSWORD")
            }
        }
    }`);
  gradle = gradle.replace(/buildTypes \{\s*release \{/, `buildTypes {
        release {
            signingConfig signingConfigs.release`);
}
// R8: the code shrunk and the resources with it (the libraries' unused classes are most of the dex — a third of
// the APK). Capacitor's own rules keep the plugins; ours keep the app's classes (the WebView bridge, the
// receivers, the services named in the manifest) as they are.
if (!gradle.includes('minifyEnabled true')) {
  gradle = gradle.replace(/minifyEnabled false/, 'minifyEnabled true\n            shrinkResources true');
  if (!gradle.includes('proguard-kr.pro')) gradle = gradle.replace(/proguardFiles getDefaultProguardFile\('proguard-android.txt'\), 'proguard-rules.pro'/, "proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro', 'proguard-kr.pro'");
  await fs.writeFile(path.join(app, 'proguard-kr.pro'), [
    '-keep class app.kurokawa.reader.** { *; }',
    '-keep class com.getcapacitor.** { *; }',
    '-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }',
    '-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod',
    '-dontwarn org.apache.commons.compress.**', '-dontwarn org.tukaani.xz.**', '-dontwarn com.github.junrar.**', '-dontwarn org.brotli.**', '-dontwarn com.github.luben.zstd.**',
    '-dontwarn javax.annotation.**', '-dontwarn org.bouncycastle.**', '-dontwarn org.conscrypt.**', '-dontwarn org.openjsse.**', '-dontwarn org.slf4j.**', '-dontwarn java.beans.**', '-dontwarn javax.naming.**',
  ].join('\n') + '\n');
}
// Archives (the Tools app's engine, shared): zip is read by the app itself; 7z/tar/gz/xz/bz2, rar and encrypted
// zips through their libraries.
if (!gradle.includes('commons-compress')) gradle = gradle.replace(/dependencies \{/, `dependencies {
    implementation "org.apache.commons:commons-compress:1.27.1"
    implementation "org.tukaani:xz:1.10"
    implementation "com.github.junrar:junrar:7.5.5"
    implementation "net.lingala.zip4j:zip4j:2.11.5"`);
const proPath = path.join(app, 'proguard-rules.pro');
try { let pro = await fs.readFile(proPath, 'utf8'); if (!pro.includes('commons.compress')) await fs.writeFile(proPath, pro + '\n-dontwarn org.apache.commons.compress.**\n-dontwarn org.tukaani.xz.**\n-dontwarn com.github.junrar.**\n-dontwarn org.brotli.**\n-dontwarn com.github.luben.zstd.**\n'); } catch { /* no proguard file */ }
await fs.writeFile(gradlePath, gradle);
console.log('Android overlay applied');
