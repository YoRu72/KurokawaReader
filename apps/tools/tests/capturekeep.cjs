// node tests/capturekeep.cjs: Tools 0.25.1 — what Capture keeps only in the app, checked in the sources (no device):
// the Android working folder is the app's private files (getFilesDir, never a public folder) with a .nomedia beside the
// results, so the media scanner and the gallery never see them; the page asks for it first (a cache folder only on an
// older build); a run made there is never told to the media index; a video from a link kept in the cache goes under
// the same private folder; «Save to phone» of a picture or a video goes through the existing media-store route
// (mediaSave: Images or Video by the file's type, written pending then published), and «Save to…» copies only what is
// not saved there already. Read-only, made-up nothing.
const fs = require('node:fs'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
const A = path.join(__dirname, '..'); const read = (p) => fs.readFileSync(path.join(A, p), 'utf8');
const java = read('native/android/KtPlugin.java');
/** A method's body: from its signature to the brace that closes it. */
const method = (src, name) => { const i = src.indexOf(`public void ${name}(`); if (i < 0) return ''; let k = src.indexOf('{', i), d = 0; for (let j = k; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(i, j + 1); } return ''; };

const cwd = method(java, 'captureWorkDir');
ok('captureWorkDir is a plugin method', /@PluginMethod public void captureWorkDir\(/.test(java));
ok('…in the app\'s private files (getFilesDir()/capture-work)', /new File\(getContext\(\)\.getFilesDir\(\), "capture-work"\)/.test(cwd), cwd.slice(0, 200));
ok('…never a public or shared folder', !/Environment\.|getExternalStorage|getExternalFilesDir|MediaStore|DIRECTORY_/.test(cwd));
ok('…a .nomedia made beside the results', /new File\(d, "\.nomedia"\)/.test(cwd) && /createNewFile\(\)/.test(cwd));
ok('…never told to the media scanner', !/MediaScanner|mediaScan/.test(cwd));
const fp = read('native/android/overlay.mjs');
ok('the app\'s FileProvider covers its private files (Share and Open of an unsaved result)', /<files-path name="kt_int" path="\." \/>/.test(fp));

const io = read('src/capture/io.ts');
ok('the page asks the phone for its private folder first', /captureWorkDir\?\.\(\)/.test(io) && io.indexOf('captureWorkDir') < io.indexOf("tempBytes('.nomedia'"));
ok('…an older build: the app\'s own temporary folder, with a .nomedia', /tempBytes\('\.nomedia', new Uint8Array\(0\), WORK_SUB\)/.test(io));
const job = read('src/capture/job.ts');
ok('a run with auto-save off writes in the working folder', /work \? await workDir\(\)/.test(job));
ok('…and is never told to the media index', /if \(!work\) void scanMedia\(files\)/.test(job));
const ops = read('src/capture/ops.ts');
ok('«Pick again» tells the media index only of results on the device', /x\.at >= stamp && !x\.work/.test(ops));
const links = read('src/links/capture.ts');
ok('a video from a link kept in the cache goes under the private folder (videos)', /IO\.workDir\(\)/.test(links) && /join\(w, 'videos'\)/.test(links) && /\.\.\.\(dir \? \{ dir \} : \{\}\)/.test(links));
ok('…the cache is the default', /linkVideoChoice/.test(links) && /p\?\.linkVideo === 'phone' \|\| p\?\.linkVideo === 'ask' \? p\.linkVideo : 'cache'/.test(read('src/capture/keep.ts')));

const ms = method(java, 'mediaSave');
ok('«Save to phone» = the media store (mediaSave): a video goes to the Video table, a picture to Images', /MediaStore\.Video\.Media\.getContentUri/.test(ms) && /MediaStore\.Images\.Media\.getContentUri/.test(ms) && /video\/"/.test(ms));
ok('…written pending, then published (a half file never shown)', /IS_PENDING, 1/.test(ms) && /IS_PENDING, 0/.test(ms));
const keepui = read('src/capture/keepui.ts'); const saveTo = read('src/capture/saveTo.ts');
ok('saving the video uses «Save to…» (the gallery first on a phone), never twice to one place', /saveSelection\(\[e\.src\]/.test(keepui) && /videoSavedAt\(cur, key\) \? \[\] : xs/.test(keepui) && /O\.saveItemsTo\(paths, \{ dest, only,/.test(saveTo));
ok('«Clear cache» never removes a saved result nor another section\'s cache', /applyCachePlan/.test(keepui) && !/localStorage\.clear|db\.clear|caches\.delete/.test(keepui));

console.log(fails ? `capturekeep: ${fails} FAILED, ${passes} passed` : `capturekeep: all ${passes} passed`);
process.exit(fails ? 1 : 0);
