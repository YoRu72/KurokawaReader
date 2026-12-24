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

// The save card (src/capture/saveCard.ts) in a browser, over the built app (its theme and snackbar styles): a computer
// 1280×720 and a phone 360×800, English and Arabic. One picture: «Saving…», then «Saved 1 image» and the folder, gone
// by itself; several: «Saving 3 of 12…» with a line, then the count; a second save updates the same card; a failure
// says how many and why; the pointer over it keeps it (a computer); said to a screen reader (polite); reduced motion
// honoured; the action 48 px tall on a phone; no yellow, amber or orange. Shots: CAP_SHOTS=<dir>. KT_DIST=<a build>.
(async () => {
  const { chromium } = require('playwright'); const http = require('node:http'); const esb = require('esbuild');
  const DIST = process.env.KT_DIST || path.join(A, 'dist'); const SHOTS = process.env.CAP_SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { ok('the build is there (npm run build)', false, DIST); return; }
  const bundle = esb.buildSync({ stdin: { contents: "export * as C from './capture/saveCard'; export { loadLang } from './i18n';", resolveDir: path.join(A, 'src'), loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: '__sc', platform: 'browser', logLevel: 'silent' }).outputFiles[0].text;
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
  const srv = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  try {
    for (const [dev, vp] of [['pc', { width: 1280, height: 720 }], ['phone', { width: 360, height: 800 }]]) for (const lang of ['en', 'ar']) {
      const L = `save card ${dev} ${lang}:`; const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: dev === 'phone', hasTouch: dev === 'phone', reducedMotion: lang === 'ar' ? 'reduce' : 'no-preference' });
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
      await p.addInitScript((l) => { localStorage.setItem('kr.lang', l); }, lang);
      await p.goto(base); await p.waitForTimeout(1200); await p.addScriptTag({ content: bundle }); await p.evaluate((l) => window.__sc.loadLang(l), lang);
      const card = () => p.evaluate(() => { const c = document.querySelector('.cap-save-card'); if (!c || !c.isConnected) return null; const q = (s) => c.querySelector(s); const bar = q('.cap-sc-bar'), fill = q('.cap-sc-bar > i'); const act = q('.toast-act'); const r = c.getBoundingClientRect(), br = bar.getBoundingClientRect(), fr = fill.getBoundingClientRect(); const cs = getComputedStyle(c);
        return { n: document.querySelectorAll('.cap-save-card').length, state: c.dataset.state, msg: q('.cap-sc-msg').textContent, sub: q('.cap-sc-sub').hidden ? '' : q('.cap-sc-sub').textContent, live: q('.cap-sc-live').textContent, liveAttr: q('.cap-sc-live').getAttribute('aria-live'), bar: !bar.hidden && br.width > 0, fill: br.width ? fr.width / br.width : 0, fillAtEnd: getComputedStyle(c).direction === 'rtl' ? Math.abs(fr.right - br.right) < 1 : Math.abs(fr.left - br.left) < 1, act: act ? { text: act.textContent, h: act.getBoundingClientRect().height } : null, error: c.classList.contains('error'), dir: cs.direction, anim: cs.animationName, inView: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0, bg: cs.backgroundColor, color: cs.color, mark: c.__mark || '' }; });
      const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `savecard-${name}-${dev}-${lang}.png`) }); };
      const ar = lang === 'ar';
      // One picture.
      await p.evaluate(() => window.__sc.C.saving(0, 1)); let c = await card();
      ok(`${L} one picture — «Saving…», no line`, c && c.msg === (ar ? 'جارٍ الحفظ…' : 'Saving…') && !c.bar && c.live === c.msg && c.liveAttr === 'polite', c);
      await p.evaluate(() => { document.querySelector('.cap-save-card').__mark = 'first'; window.__sc.C.finished({ kind: 'saved', saved: 1, failed: [], where: 'Pictures/Kurokawa', dir: '/made/up/Pictures/Kurokawa' }, true, (w) => w); });
      await p.waitForTimeout(450); c = await card(); await shot('single');
      ok(`${L} …then «${ar ? 'تم حفظ صورة واحدة' : 'Saved 1 image'}» and the folder, said politely`, c && c.state === 'done' && c.msg === (ar ? 'تم حفظ صورة واحدة' : 'Saved 1 image') && c.sub.includes('Pictures/Kurokawa') && c.sub.startsWith(ar ? 'في' : 'in') && c.live.includes(c.msg) && c.inView, c);
      ok(`${L} ${dev === 'pc' ? '«Open folder» on a computer' : 'no folder action on a phone'}`, dev === 'pc' ? c.act && c.act.text === (ar ? 'فتح المجلد' : 'Open folder') : !c.act, c.act);
      ok(`${L} ${ar ? 'right to left; reduced motion: no animation' : 'left to right, its rise animated'}`, ar ? c.dir === 'rtl' && c.anim === 'none' : c.dir === 'ltr' && c.anim !== 'none', [c.dir, c.anim]);
      ok(`${L} gone by itself after about 3 s`, await p.waitForFunction(() => !document.querySelector('.cap-save-card'), null, { timeout: 4500 }).then(() => true, () => false));
      // Several: progress, then the count; one card throughout, the same one.
      await p.evaluate(() => { window.__sc.C.saving(0, 12); window.__sc.C.saving(2, 12); document.querySelector('.cap-save-card').__mark = 'multi'; }); await p.waitForTimeout(400); c = await card(); await shot('multi-progress');
      ok(`${L} several — «${ar ? 'جارٍ الحفظ: 3 من 12…' : 'Saving 3 of 12…'}» with a line a sixth full, from the ${ar ? 'right' : 'left'}`, c && c.msg === (ar ? 'جارٍ الحفظ: 3 من 12…' : 'Saving 3 of 12…') && c.bar && Math.abs(c.fill - 2 / 12) < 0.03 && c.fillAtEnd, c);
      ok(`${L} …the steps not read out one by one`, c.live === (ar ? 'جارٍ الحفظ…' : 'Saving…'), c.live);
      await p.evaluate(() => { for (let i = 3; i <= 12; i++) window.__sc.C.saving(i, 12); window.__sc.C.finished({ kind: 'saved', saved: 12, failed: [], where: 'Holiday' }, true, (w) => w); }); c = await card(); await shot('multi');
      ok(`${L} …then «${ar ? 'تم حفظ 12 صورة' : 'Saved 12 images'}», the line gone, one card, the same one`, c && c.msg === (ar ? 'تم حفظ 12 صورة' : 'Saved 12 images') && !c.bar && c.n === 1 && c.mark === 'multi' && c.sub.includes('Holiday'), c);
      // A second save while it shows: the same card, updated.
      await p.evaluate(() => window.__sc.C.saving(0, 3)); c = await card();
      ok(`${L} a second save updates the same card (never two)`, c && c.n === 1 && c.mark === 'multi' && c.state === 'saving' && c.msg === (ar ? 'جارٍ الحفظ: 1 من 3…' : 'Saving 1 of 3…'), c);
      await p.evaluate(() => window.__sc.C.finished({ kind: 'saved', saved: 1, failed: [{ name: 'a.png', why: 'x' }, { name: 'b.png', why: 'x' }], where: 'Holiday' }, true, () => (document.documentElement.lang === 'ar' ? 'نفدت المساحة' : 'the phone is out of space'))); c = await card(); await shot('error');
      const wantErr = ar ? 'تم حفظ صورة واحدة · تعذر حفظ صورتين' : "Saved 1 image · Couldn't save 2 images";
      ok(`${L} a failure — «${wantErr}», why, «Details»; the error colours`, c && c.error && c.state === 'error' && c.msg === wantErr && /space|المساحة/.test(c.sub) && c.act && c.act.text === (ar ? 'التفاصيل' : 'Details') && c.n === 1, c);
      ok(`${L} the action ${dev === 'phone' ? '≥ 48 px tall on a phone' : '≥ 40 px tall'}`, c.act && c.act.h >= (dev === 'phone' ? 48 : 40), c.act);
      const hue = (rgb) => { const [r, g, b] = (rgb.match(/[\d.]+/g) || []).slice(0, 3).map((x) => Number(x) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 0.08) return -1; const d = mx - mn; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
      ok(`${L} no yellow, amber or orange`, [c.bg, c.color].every((x) => { const h = hue(x); return h < 0 || h < 25 || h > 70; }), [c.bg, c.color]);
      await p.evaluate(() => window.__sc.C.finished({ kind: 'saved', saved: 0, failed: [{ name: 'a.png', why: 'x' }], where: 'Holiday' }, true, () => 'gone'));
      ok(`${L} nothing saved — «${ar ? 'تعذر حفظ صورة واحدة' : "Couldn't save 1 image"}»`, (await card()).msg === (ar ? 'تعذر حفظ صورة واحدة' : "Couldn't save 1 image"));
      if (dev === 'pc') {
        // (The pointer over it keeps it; away, it goes by itself.)
        await p.evaluate(() => window.__sc.C.finished({ kind: 'saved', saved: 2, failed: [], where: 'Holiday' }, true, (w) => w));
        const box = await p.$eval('.cap-save-card', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; }); await p.mouse.move(box.x, box.y); await p.waitForTimeout(3600);
        ok(`${L} the pointer over it keeps it`, !!(await card()));
        await p.mouse.move(5, 5); ok(`${L} …away, it goes by itself`, await p.waitForFunction(() => !document.querySelector('.cap-save-card'), null, { timeout: 4500 }).then(() => true, () => false));
      } else await p.evaluate(() => window.__sc.C.finished({ kind: 'none', saved: 0, failed: [], where: '' }, true, (w) => w));
      ok(`${L} a cancelled save leaves no card`, !(await card()));
      ok(`${L} no page errors`, !errs.length, errs);
      await ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
})().catch((e) => ok('save card in a browser', false, String(e && e.stack || e))).finally(() => {
  console.log(fails ? `capturekeep: ${fails} FAILED, ${passes} passed` : `capturekeep: all ${passes} passed`);
  process.exit(fails ? 1 : 0);
});
