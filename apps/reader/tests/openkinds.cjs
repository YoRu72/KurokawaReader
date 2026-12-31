// node tests/openkinds.cjs: the lists by which the systems offer the app for a file, held against the kinds it opens
// (src/formats/detect.ts) — no browser.
//  android — the manifest native/android/overlay.mjs makes of Capacitor's own template, its filters matched as Android
//            matches them (IntentFilter.matchData): every kind, with the type Android gives it, is offered in Share, and
//            in «Open with» unless left out there on purpose; an app package, a ZIP and a picture are never in «Open
//            with»; «Open as» Text, Audio and Any find it; words selected in another app find «Look up in Kurokawa», and
//            nothing the app hands out itself is offered back to it;
//  computer — the kinds a launch may carry (openargs.rs DOC_EXT) and the web app's file_handlers hold every kind too.
const fs = require('fs'); const os = require('os'); const path = require('path'); const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'); const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 900))); if (!c) fails++; };

const EXT = Object.keys(eval(`({${/EXT: Record<string, Format> = \{([\s\S]*?)\n\};/.exec(read('src', 'formats', 'detect.ts'))[1]}})`));
ok('detect.ts read', EXT.length > 50 && EXT.includes('epub') && EXT.includes('wav'), EXT.length);
const FONTS = ['ttf', 'otf', 'woff', 'woff2'];
const PICS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp'];
// Android's type for each extension (AOSP's mime.types and android.mime.types, in the small letters MimeMap gives them);
// one that is not here has none there, and travels as application/octet-stream (AndroidX's FileProvider).
const OCTET = 'application/octet-stream';
const TYPE = {
  epub: 'application/epub+zip', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docm: 'application/vnd.ms-word.document.macroenabled.12',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsm: 'application/vnd.ms-excel.sheet.macroenabled.12',
  csv: 'text/comma-separated-values', tsv: 'text/tab-separated-values', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  txt: 'text/plain', text: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', html: 'text/html', htm: 'text/html', xhtml: 'application/xhtml+xml', odt: 'application/vnd.oasis.opendocument.text',
  cbz: 'application/x-cbz', cbr: 'application/x-cbr', rar: 'application/rar', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', tgz: 'application/x-gtar-compressed',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/x-ms-bmp',
  mobi: 'application/x-mobipocket-ebook', prc: 'application/x-mobipocket-ebook', mp3: 'audio/mpeg', m4a: 'audio/mpeg', m4b: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', wav: 'audio/x-wav',
  ttf: 'font/ttf', otf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2',
};
// Not in «Open with», on purpose: pictures (the app would stand beside the gallery for every photo) and plain archives
// (a ZIP is an app package to some file managers). Share takes them.
const NOT_VIEW = new Set([...PICS, 'zip', 'rar', '7z', 'tar', 'tgz']);

/* ---------- the manifest, made as the build makes it ---------- */
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-openkinds-'));
let xml = ''; const strings = {};
try {
  const app = path.join(work, 'apps', 'reader'); fs.mkdirSync(path.join(app, 'android'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'native'), path.join(app, 'native'), { recursive: true }); fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(app, 'package.json'));
  fs.cpSync(path.join(ROOT, '..', 'tools', 'native', 'android'), path.join(work, 'apps', 'tools', 'native', 'android'), { recursive: true });
  execFileSync('tar', ['xzf', path.join(path.dirname(require.resolve('@capacitor/cli/package.json', { paths: [ROOT] })), 'assets', 'android-template.tar.gz'), '-C', path.join(app, 'android')]);
  execFileSync(process.execPath, [path.join(app, 'native', 'android', 'overlay.mjs')], { stdio: 'pipe' });
  const main = path.join(app, 'android', 'app', 'src', 'main');
  xml = fs.readFileSync(path.join(main, 'AndroidManifest.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const c of ['', '-ar', '-ja', '-zh', '-ko']) strings[c] = fs.readFileSync(path.join(main, 'res', `values${c}`, 'strings.xml'), 'utf8');
} finally { fs.rmSync(work, { recursive: true, force: true }); }
const attr = (s, k) => new RegExp(`android:${k}="([^"]*)"`).exec(s)?.[1];
const parts = [...xml.matchAll(/<(activity|activity-alias)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map((m) => ({ name: attr(m[2], 'name'), head: m[2], filters: [...m[3].matchAll(/<intent-filter[^>]*>([\s\S]*?)<\/intent-filter>/g)].map((f) => {
  const all = (tag, k) => [...f[1].matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map((x) => attr(x[0], k)).filter(Boolean);
  return { actions: all('action', 'name').map((a) => a.split('.').pop()), cats: all('category', 'name').map((a) => a.split('.').pop()), types: all('data', 'mimeType'), schemes: all('data', 'scheme'), hosts: all('data', 'host'), paths: all('data', 'path(?:Pattern|Prefix|)') };
}) }));
const main = parts.find((p) => p.name === '.MainActivity');
ok('the overlay\'s manifest: the activity and its filters', !!main && main.filters.length >= 4, parts.map((p) => [p.name, p.filters.length]));
// (IntentFilter.findMimeType: the filter's type itself, a filter's «text/*», an intent's «audio/*» against any of that
// family, and an intent's «*/*» against any type at all. A path is looked at only together with a host.)
const typeFits = (types, t) => types.includes(t) || (t === '*/*' && types.length > 0) || types.some((x) => x.endsWith('/*') ? t.startsWith(x.slice(0, -1)) : t.endsWith('/*') && x.startsWith(t.slice(0, -1)));
const fits = (f, action, type) => f.actions.includes(action) && f.cats.includes('DEFAULT') && typeFits(f.types, type)
  // (An address of a content provider; Share carries none.)
  && (action === 'VIEW' ? (!f.schemes.length || f.schemes.includes('content')) && !f.hosts.length : !f.schemes.length);
const offered = (action, type, part = main) => part.filters.some((f) => fits(f, action, type));
const typeOf = (e) => TYPE[e] ?? OCTET;

const kinds = [...EXT, ...FONTS, 'zip'];
{ const t = { ...TYPE, zip: 'application/zip' }; const of = (e) => t[e] ?? OCTET;
  for (const a of ['SEND', 'SEND_MULTIPLE']) { const miss = kinds.filter((e) => !offered(a, of(e))); ok(`Share (${a}): offered for every kind`, !miss.length, miss); }
  const miss = kinds.filter((e) => !NOT_VIEW.has(e) && !offered('VIEW', of(e))); ok('«Open with»: offered for every kind but those left out on purpose', !miss.length, miss);
  const over = [...NOT_VIEW].filter((e) => offered('VIEW', of(e))); ok('…pictures and plain archives left out', !over.length, over); }
ok('an app package: not in «Open with»', !offered('VIEW', 'application/vnd.android.package-archive') && !offered('VIEW', 'application/zip') && !offered('VIEW', 'video/mp4'));
ok('«Open as» Text, Audio, Any: offered; Image, Video: not', ['text/plain', 'audio/*', '*/*'].every((x) => offered('VIEW', x)) && ['image/*', 'video/*'].every((x) => !offered('VIEW', x)));
ok('Share of words, a photo, a file of unknown type', ['text/plain', 'image/heic', OCTET, '*/*', 'image/*'].every((x) => offered('SEND', x)));
ok('no path without a host (Android would not look at it)', main.filters.every((f) => !f.paths.length || f.hosts.length), main.filters.map((f) => f.paths.length));
ok('types in small letters (Android compares them letter by letter)', parts.every((p) => p.filters.every((f) => f.types.every((x) => x === x.toLowerCase()))));

/* ---------- words selected in another app ---------- */
const look = parts.find((p) => p.filters.some((f) => f.actions.includes('PROCESS_TEXT')));
ok('selected words: an entry of its own, on the app\'s one activity', !!look && look.name === '.LookUp' && attr(look.head, 'targetActivity') === '.MainActivity' && attr(look.head, 'exported') === 'true' && fits(look.filters[0], 'PROCESS_TEXT', 'text/plain'), look);
ok('…and not a launcher\'s icon', !!look && look.filters.every((f) => !f.cats.includes('LAUNCHER')));
const label = /@string\/(\w+)/.exec(attr(look?.head ?? '', 'label') ?? '')?.[1]; const said = Object.values(strings).map((s) => new RegExp(`<string name="${label}">([^<]+)</string>`).exec(s)?.[1]);
ok('…its label in the five languages', said.every(Boolean) && new Set(said).size === 5, said);
const plugin = read('native', 'android', 'KurokawaPlugin.java'); const activity = read('native', 'android', 'MainActivity.java');
const method = (name) => plugin.slice(plugin.indexOf(`public void ${name}(PluginCall call)`)).split('\n    }\n')[0];
ok('the app\'s own lists of other apps leave the app itself out', /EXTRA_EXCLUDE_COMPONENTS/.test(plugin) && /choose\(intent, "LookUp"\)/.test(method('processText')) && /choose\(intent, "MainActivity"\)/.test(method('openWith')));
ok('the activity reads the words, every file and its type; the page is answered url, urls and type', /ACTION_PROCESS_TEXT/.test(activity) && /EXTRA_PROCESS_TEXT\b/.test(activity) && /getClipData\(\)/.test(activity) && ['url', 'urls', 'type'].every((k) => plugin.includes(`ret.put("${k}", ${k === 'url' ? 'files.get(0)' : k}`)) && /OPENED\.getAndSet\(null\)/.test(method('takeOpened')));

/* ---------- a computer, the web app ---------- */
{ const m = /pub const DOC_EXT: \[&str; (\d+)\] = \[([\s\S]*?)\];/.exec(read('desktop-tauri', 'src-tauri', 'src', 'openargs.rs')); const list = [...m[2].matchAll(/"(\w+)"/g)].map((x) => x[1]);
  const all = [...kinds, 'json']; ok('openargs.rs DOC_EXT: every kind, the fonts, a zip, a backup — and no other', list.length === Number(m[1]) && JSON.stringify([...list].sort()) === JSON.stringify([...all].sort()), { miss: all.filter((e) => !list.includes(e)), more: list.filter((e) => !all.includes(e)) });
  const assoc = JSON.parse(read('desktop-tauri', 'src-tauri', 'tauri.conf.json')).bundle.fileAssociations.flatMap((a) => a.ext); const odd = assoc.filter((e) => !list.includes(e)); ok('what the installer gives to the app, the app takes', !odd.length, odd); }
{ const accept = JSON.parse(read('public', 'manifest.webmanifest')).file_handlers.map((f) => f.accept); const list = accept.flatMap((a) => Object.values(a).flat()).map((e) => e.replace(/^\./, ''));
  const miss = kinds.filter((e) => !list.includes(e)); const more = list.filter((e) => !kinds.includes(e)); ok('the web app\'s file_handlers: every kind, once', !miss.length && !more.length && new Set(list).size === list.length, { miss, more });
  ok('…under types that are types', accept.every((a) => Object.keys(a).every((k) => /^[a-z]+\/[a-z0-9.+-]+$/.test(k)))); }

console.log(fails ? `${fails} FAILED` : 'All passed'); process.exit(fails ? 1 : 0);
