// node tests/fontnetkeep.cjs [en|ar] [phone|pc] [--shots <dir>] — fetched fonts kept outside the app's cache
// (fontNet/keep.ts, keepNative.ts, ui.ts). First the rule alone: the table tests/data/fontkeep-cases.txt run on the
// page's copy (keep.ts), the phone's (KtFontWalk.planKeep, with javac) and the PC shell's (fontkeep.rs, with rustc —
// its own tests also install, skip and uninstall in a TEMP folder with its key kept as a file). Then the screens, made-up
// fonts only, every request answered here:
//   phone (412, a stubbed plugin whose folder uses the page's own rule): no folder → the chooser offered first (declined:
//   nothing saved; accepted: saved); «Save all» with one already there and another file under the same name → counts
//   right, the other file untouched (« (2)»); again → all already there; the row menu offers «Save to my fonts folder»;
//   no PC action anywhere; a «needs you» row keeps «Open the check». The row menu (both): a small menu at its ⋮ button,
//   never a second sheet over the list.
//   PC (1280, a stubbed Windows bridge): «Install» → «Installed» with «Uninstall»; «Install all» → counts; again → all
//   already there; «Uninstall» → back, the cache unchanged; no phone action anywhere; a «needs you» row offers «Open the
//   check» (the shell's check window, tests/fontnetpcwin.cjs). Both: no stand-in switch in the settings.
//   Both: the Fonts list opened and closed 6× → listeners as before; no small or touching controls; no page errors.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist'); const CASES = path.join(__dirname, 'data', 'fontkeep-cases.txt');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const KINDS = argv.includes('phone') ? ['phone'] : argv.includes('pc') ? ['pc'] : ['phone', 'pc'];
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();

/** A made-up tiny font: an sfnt with only a name table. */
function makeFont(family, pad = 64) {
  const names = [[1, family], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameLen = 6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0); const buf = Buffer.alloc(12 + 16 + nameLen + pad);
  buf.writeUInt32BE(0x00010000, 0); buf.writeUInt16BE(1, 4); buf.write('name', 12, 'latin1'); buf.writeUInt32BE(28, 20); buf.writeUInt32BE(nameLen, 24);
  const t = 28; buf.writeUInt16BE(0, t); buf.writeUInt16BE(names.length, t + 2); buf.writeUInt16BE(6 + names.length * 12, t + 4); let off = 0;
  names.forEach(([id], i) => { const r = t + 6 + i * 12; buf.writeUInt16BE(3, r); buf.writeUInt16BE(1, r + 2); buf.writeUInt16BE(0x409, r + 4); buf.writeUInt16BE(id, r + 6); buf.writeUInt16BE(strs[i].length, r + 8); buf.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = t + 6 + names.length * 12; for (const s of strs) { s.copy(buf, p); p += s.length; } return buf;
}
const FETCHABLE = ['Hazel Made Up', 'Ivy Made Up'];
const fonts64 = Object.fromEntries(FETCHABLE.map((f) => [f, makeFont(f, 3000).toString('base64')]));
const keepSrc = esb.buildSync({ entryPoints: [path.join(ROOT, 'src/player/fontNet/keep.ts')], bundle: true, write: false, format: 'iife', globalName: '__keep', platform: 'browser' }).outputFiles[0].text;

/* ---------- the rule alone, its three copies on one table ---------- */
function pureRule() {
  const m = {}; new Function('module', 'exports', esb.buildSync({ entryPoints: [path.join(ROOT, 'src/player/fontNet/keep.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text)(m, m.exports = {}); const K = m.exports;
  let n = 0;
  for (const line of fs.readFileSync(CASES, 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue; const p = line.split('|');
    if (p[0] === 'safe') { const inp = p.slice(1, -1).join('|'); ok(`rule (page): safe «${inp}»`, K.safeName(inp) === p[p.length - 1], K.safeName(inp)); n++; continue; }
    const [name, size, sha] = p[1].split(':'); const have = p[2] ? p[2].split(';').map((h) => { const [a, b, c] = h.split(':'); return { name: a, size: +b, sha256: c === '-' ? undefined : c }; }) : [];
    const r = K.planKeep({ name, size: +size, sha256: sha }, have); const got = `${r.act === 'alreadyThere' ? 'already' : 'write'}:${r.as}`;
    ok(`rule (page): ${p[1]} | ${p[2] || '(empty)'} → ${p[3]}`, got === p[3], got); n++;
  }
  ok(`rule (page): the table read (${n} cases)`, n >= 14, n);
  const t = K.tally([{ name: 'a', result: 'saved' }, { name: 'b', result: 'alreadyThere' }, { name: 'c', result: 'failed', reason: 'x' }, { name: 'd', result: 'installed' }]);
  ok('rule (page): tally', t.done === 2 && t.already === 1 && t.failed.length === 1 && t.failed[0].name === 'c', t);
  try { execFileSync('javac', ['-version'], { stdio: 'ignore' }); const out = execFileSync('sh', [path.join(__dirname, 'native', 'fontwalk.sh')], { encoding: 'utf8', env: { ...process.env, KT_FONTKEEP_CASES: CASES } }); ok('rule (phone, KtFontWalk.planKeep): the table and the walk', /all passed/.test(out) && /keep: cases run/.test(out), out.slice(-600)); }
  catch (e) { if (e.code === 'ENOENT') console.log('skip KtFontWalk (no javac)'); else ok('rule (phone): passes', false, String(e.stdout || e.message).slice(-800)); }
  try {
    execFileSync('rustc', ['--version'], { stdio: 'ignore' }); const exe = path.join(os.tmpdir(), `kt-fontkeep-${process.pid}`);
    execFileSync('rustc', ['--edition', '2021', '--test', path.join(ROOT, 'desktop-tauri/src-tauri/src/fontkeep.rs'), '-o', exe], { stdio: 'pipe' });
    const r = execFileSync(exe, { encoding: 'utf8', env: { ...process.env, KT_FONTKEEP_CASES: CASES } }); fs.rmSync(exe, { force: true });
    ok('rule (PC, fontkeep.rs): the table; install, skip, uninstall in a TEMP folder; reg.exe lines', /test result: ok\. 3 passed/.test(r), r.slice(-600));
  } catch (e) { if (e.code === 'ENOENT') console.log('skip fontkeep.rs (no rustc)'); else ok('rule (PC): compiles and passes', false, String(e.stderr || e.stdout || e.message).slice(-800)); }
}

const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

/** The page's side: the engine's test hook, listeners counted, the first source answered, and the device stubbed —
 *  a phone's folder or a Windows account's fonts, both deciding with the page's own rule (window.__keep). */
function init([lang, kind, fonts64]) {
  window.__ktFontNetTest = true; window.__http = [];
  const cnt = {}; window.__listeners = cnt; const add = window.addEventListener.bind(window); const rem = window.removeEventListener.bind(window); const seen = new WeakMap();
  window.addEventListener = (ty, fn, o) => { const k = `${ty}|${!!(o === true || (o && o.capture))}`; let s = seen.get(fn); if (!s) seen.set(fn, (s = new Set())); if (!s.has(k)) { s.add(k); cnt[ty] = (cnt[ty] || 0) + 1; } return add(ty, fn, o); };
  window.removeEventListener = (ty, fn, o) => { const k = `${ty}|${!!(o === true || (o && o.capture))}`; const s = seen.get(fn); if (s && s.has(k)) { s.delete(k); cnt[ty]--; } return rem(ty, fn, o); };
  const slugOf = (f) => f.toLowerCase().replace(/\s+/g, '-'); const bySlug = Object.fromEntries(Object.keys(fonts64).map((f) => [slugOf(f), f]));
  const httpStub = async (o) => {
    const pth = decodeURIComponent(new URL(o.url).pathname); window.__http.push(pth);
    if (pth.startsWith('/search/')) { const fam = pth.slice(8); const hit = fonts64[fam]; return { status: 200, url: o.url, headers: {}, body: `<html><body>${hit ? `<a href="/${slugOf(fam)}-font-download.html">${fam}</a>` : '<p>Nothing</p>'}</body></html>` }; }
    let m = /^\/(.+)-font-download\.html$/.exec(pth); if (m && bySlug[m[1]]) return { status: 200, url: o.url, headers: {}, body: `<html><body><p>Free for personal use</p><a href="/wp-content/fonts/x/${m[1]}.ttf">Download</a></body></html>` };
    m = /^\/wp-content\/fonts\/x\/(.+)\.ttf$/.exec(pth); if (m && bySlug[m[1]]) return { status: 200, url: o.url, headers: {}, body: fonts64[bySlug[m[1]]] };
    return { status: 404, url: o.url, headers: {}, body: '' };
  };
  const sha = async (b64) => { const b = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); };
  const size = (b64) => atob(b64).length;
  const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  // (Phone: the folder the user chose — names, sizes, bytes; the plugin decides with the shared rule.)
  window.__folder = []; window.__picks = 0; window.__saveCalls = 0;
  // (Windows: the account's fonts folder, its key's values, the app's list.)
  window.__win = { dir: [], reg: {}, mine: [] };
  if (kind === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {}, http: httpStub, fontDirs: async () => [], fontIndex: async () => [],
    fontInstall: async (o) => { const W = window.__win; const out = []; for (const f of o.files) { const s = await sha(f.b64); const plan = window.__keep.planKeep({ name: f.name, size: size(f.b64), sha256: s }, W.dir.map((x) => ({ name: x.name, size: x.size, sha256: x.sha }))); const p = 'C:\\Users\\u\\AppData\\Local\\Microsoft\\Windows\\Fonts\\' + plan.as; if (plan.act === 'alreadyThere') { out.push({ name: f.name, result: 'alreadyThere', path: p, reason: '' }); continue; } W.dir.push({ name: plan.as, size: size(f.b64), sha: s }); W.reg[`${f.title} (TrueType)`] = p; W.mine.push({ path: p, sha256: s }); out.push({ name: f.name, result: 'installed', path: p, reason: '' }); } return { state: 'ok', files: out }; },
    fontInstalled: async () => ({ state: 'ok', fonts: window.__win.mine.slice() }),
    // (FONTNET-G: the shell's check window — open until the test closes it; a navigation recorded.)
    fontWindow: (o) => new Promise((done) => { window.__fw = { o, gos: [], open: true, close: () => { window.__fw.open = false; done({ files: [] }); } }; }),
    fontWindowFiles: async () => ({ open: !!(window.__fw && window.__fw.open), files: [] }), fontWindowGo: async (o) => { window.__fw.gos.push(o.url); return true; }, fontWindowClear: async () => true, readFile: async () => new ArrayBuffer(0),
    fontUninstall: async (o) => { const W = window.__win; const out = []; for (const p of o.paths) { const i = W.mine.findIndex((m) => m.path === p); if (i < 0) { out.push({ name: p, result: 'failed', reason: 'notOurs' }); continue; } W.mine.splice(i, 1); const n = p.split('\\').pop(); W.dir = W.dir.filter((x) => x.name !== n); for (const k of Object.keys(W.reg)) if (W.reg[k] === p) delete W.reg[k]; out.push({ name: n, result: 'removed', path: p, reason: '' }); } return { state: 'ok', files: out }; } });
  else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({
    addListener: async () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }), httpRequest: httpStub,
    pickDir: async () => { window.__picks++; return { dir: '/storage/emulated/0/Fonts', uri: 'content://tree/primary%3AFonts', name: 'Fonts' }; },
    fontsSync: async () => ({ dir: '/data/app/files/subfonts', files: [], dropped: 0, droppedBytes: 0, archives: 0, name: 'Fonts', skipped: {}, seen: 0, unreadable: 0 }),
    listDir: async () => ({ exists: true, entries: [] }),
    fontsSave: async (o) => {
      window.__saveCalls++; if (!o.uri) return { state: 'noFolder' };
      const out = [];
      for (const f of o.files) { const name = window.__keep.safeName(f.name); const s = await sha(f.b64); const have = window.__folder.map((x) => ({ name: x.name, size: x.size, sha256: x.size === size(f.b64) ? x.sha : undefined })); const plan = window.__keep.planKeep({ name, size: size(f.b64), sha256: s }, have); if (plan.act === 'alreadyThere') { out.push({ name, result: 'alreadyThere', as: plan.as }); continue; } window.__folder.push({ name: plan.as, size: size(f.b64), sha: s, b64: f.b64 }); out.push({ name, result: 'saved', as: plan.as }); }
      return { state: 'ok', files: out };
    },
  }) } };
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['en'], lang, uiMode: 'dark' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
}
const ctxOf = (br, kind) => br.newContext(kind === 'phone' ? { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' } : { viewport: { width: 1280, height: 860 }, colorScheme: 'dark' });
/** Controls closer than 8 px, overlapping, or smaller than the target, inside `sel`; buttons in one row of unequal width. */
const layoutCheck = (p, sel, min) => p.evaluate(([sel, min]) => {
  const root = document.querySelector(sel); if (!root) return ['no ' + sel];
  // (A control scrolled out of its own box — the sources list scrolls in one — is not on screen: left out.)
  const shown = (e, r) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { if (!/(auto|scroll|hidden)/.test(getComputedStyle(a).overflowY)) continue; const q = a.getBoundingClientRect(); if (r.bottom <= q.top + 1 || r.top >= q.bottom - 1) return false; } return true; };
  const els = [...root.querySelectorAll('button, input, [role="button"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && shown(e, r); });
  const bad = []; const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
  for (const e of els) { const b = box(e); const big = e.matches('input[type=checkbox]') ? b.h >= 28 : b.h >= min - 0.5 && b.w >= min - 0.5; if (!big) bad.push(`small ${e.className || e.tagName} ${Math.round(b.w)}x${Math.round(b.h)}`); }
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = box(els[i]), c = box(els[j]); const gx = Math.max(c.l - a.r, a.l - c.r), gy = Math.max(c.t - a.b, a.t - c.b); if (Math.max(gx, gy) < 7.5) bad.push(`close ${els[i].className || els[i].tagName} / ${els[j].className || els[j].tagName} ${Math.round(Math.max(gx, gy))}`); }
  for (const row of root.querySelectorAll('.kt-fn-btns.two')) { const w = [...row.children].map((b) => Math.round(b.getBoundingClientRect().width)); if (new Set(w).size > 1) bad.push(`unequal ${w}`); }
  return bad;
}, [sel, min]);

async function device(br, port, lang, kind) {
  const L = `${kind} ${lang}:`; const T = (en, ar) => (lang === 'ar' ? ar : en); const phone = kind === 'phone';
  const ctx = await ctxOf(br, kind); await ctx.addInitScript({ content: keepSrc + '\nwindow.__keep = __keep;' }); await ctx.addInitScript(init, [lang, kind, fonts64]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('#player .set-subs', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(400);
  if (!(await p.evaluate(() => document.querySelector('.set-sub[data-sub="subtitles"]')?.classList.contains('open')))) await p.evaluate(() => document.querySelector('.set-sub-head[data-sub="subtitles"]').click());
  await p.waitForSelector('.kt-fn-group .kt-fn-src', { state: 'attached', timeout: 8000 });
  await p.waitForFunction(() => !!window.__ktFontNet, null, { timeout: 8000 }).catch(() => undefined);
  const got = await p.evaluate(() => window.__ktFontNet.ensureFonts(['Hazel Made Up', 'Ivy Made Up']));
  ok(`${L} two made-up fonts fetched`, got['Hazel Made Up'] === 'saved' && got['Ivy Made Up'] === 'saved', got);
  // (Turned off and on: the group drawn again with the fonts.)
  for (let i = 0; i < 2; i++) { await p.evaluate(() => document.querySelector('.kt-fn-group [data-fn="enabled"] input').click()); await p.waitForTimeout(250); }
  await p.waitForFunction(() => document.querySelectorAll('.kt-fn-group .kt-fn-font').length === 2, null, { timeout: 8000 }).catch(() => undefined);
  const click = (sel) => p.evaluate((q) => document.querySelector(q).click(), sel);
  const acts = () => p.evaluate(() => [...document.querySelectorAll('.kt-fn-group [data-act]')].map((x) => x.dataset.act));
  const line = () => p.evaluate(() => { const e = document.querySelector('.kt-fn-keepline'); return e && !e.hidden ? e.textContent : ''; });
  const waitLine = (prev) => p.waitForFunction((v) => { const e = document.querySelector('.kt-fn-keepline'); return e && !e.hidden && e.textContent !== v && !document.querySelector('.kt-fn-busy'); }, prev, { timeout: 8000 }).catch(() => undefined);
  const fam = (f) => `.kt-fn-group .kt-fn-font[data-family="${f}"]`;
  const files = await p.evaluate(async () => Object.fromEntries((await window.__ktFontNet.fetchedFonts()).map((x) => [x.family, x.file])));
  let a = await acts();
  const groupText = await p.evaluate(() => document.querySelector('.kt-fn-group').innerText);
  if (phone) {
    ok(`${L} «Save all» and «Save to my fonts folder» per font; no install`, a.includes('fn-save-all') && a.filter((x) => x === 'fn-save').length === 2 && !a.some((x) => /install/.test(x)), a);
    ok(`${L} nothing PC-worded`, !/Windows|PC\b|الحاسوب/.test(groupText), groupText);
    // No folder: the chooser offered first. Declined → nothing saved.
    await click(`${fam('Hazel Made Up')} [data-act="fn-save"]`); await p.waitForSelector('.confirm-sheet', { timeout: 5000 });
    ok(`${L} no folder: asked to choose one (${await p.evaluate(() => document.querySelector('.confirm-sheet .sheet-head')?.textContent)})`, await p.evaluate(() => /fonts folder|مجلد خطوطك/.test(document.querySelector('.confirm-sheet').textContent)));
    await p.evaluate(() => document.querySelector('.confirm-sheet .sheet-head .icon-btn').click()); await p.waitForTimeout(500);
    ok(`${L} declined: no chooser, nothing saved`, (await p.evaluate(() => [window.__picks, window.__folder.length].join())) === '0,0', await p.evaluate(() => [window.__picks, window.__folder.length]));
    await click(`${fam('Hazel Made Up')} [data-act="fn-save"]`); await p.waitForSelector('.confirm-sheet .btn.primary', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.confirm-sheet .btn.primary').click());
    await waitLine('');
    ok(`${L} accepted: the chooser, then saved (${await line()})`, (await p.evaluate(() => window.__picks)) === 1 && (await p.evaluate(() => window.__folder.map((x) => x.name).join())) === files['Hazel Made Up'] && (lang !== 'en' || (await line()) === 'Saved 1 · already there 0'), await p.evaluate(() => window.__folder.map((x) => x.name)));
    // Another file already under Ivy's name: never written over.
    await p.evaluate((n) => window.__folder.push({ name: n, size: 5, sha: 'other', b64: 'b3RoZXI=' }), files['Ivy Made Up']);
    let prev = await line(); await click('.kt-fn-group [data-act="fn-save-all"]'); await waitLine(prev);
    const fold = await p.evaluate(() => window.__folder.map((x) => [x.name, x.b64.length]));
    ok(`${L} «Save all»: 1 saved, 1 already there (${await line()})`, lang !== 'en' ? /1.*1/.test(await line()) : (await line()) === 'Saved 1 · already there 1', await line());
    ok(`${L} the other file kept, the font saved as « (2)»`, fold.length === 3 && fold.some(([n, l]) => n === files['Ivy Made Up'] && l === 8) && fold.some(([n]) => n === files['Ivy Made Up'].replace(/\.ttf$/, ' (2).ttf')), fold);
    prev = await line(); await p.evaluate(() => { document.querySelector('.kt-fn-keepline').textContent = '-'; }); await click('.kt-fn-group [data-act="fn-save-all"]'); await waitLine('-');
    ok(`${L} «Save all» again: all already there (${await line()})`, (await p.evaluate(() => window.__folder.length)) === 3 && (lang !== 'en' || (await line()) === 'Saved 0 · already there 2'), await line());
  } else {
    ok(`${L} «Install all» and «Install» per font; no phone action`, a.includes('fn-install-all') && a.filter((x) => x === 'fn-install').length === 2 && !a.some((x) => /save/.test(x)) && !(await p.$('.kt-fn-group [data-fn="wifi"]')), a);
    ok(`${L} nothing phone-worded`, !/fonts folder|mobile data|مجلد خطوطي|بيانات الجوال/.test(groupText), groupText);
    await click(`${fam('Hazel Made Up')} [data-act="fn-install"]`); await waitLine('');
    await p.waitForSelector(`${fam('Hazel Made Up')}[data-installed="1"] [data-act="fn-uninstall"]`, { timeout: 5000 }).catch(() => undefined);
    ok(`${L} «Install»: marked «Installed» with «Uninstall» (${await line()})`, !!(await p.$(`${fam('Hazel Made Up')}[data-installed="1"] [data-act="fn-uninstall"]`)) && /Installed|مثبَّت/.test(await p.textContent(fam('Hazel Made Up'))) && (lang !== 'en' || (await line()) === 'Installed 1 · already there 0'), await line());
    let prev = await line(); await click('.kt-fn-group [data-act="fn-install-all"]'); await waitLine(prev);
    ok(`${L} «Install all»: 1 installed, 1 already there (${await line()})`, lang !== 'en' ? /1.*1/.test(await line()) : (await line()) === 'Installed 1 · already there 1', await line());
    await p.evaluate(() => { document.querySelector('.kt-fn-keepline').textContent = '-'; }); await click('.kt-fn-group [data-act="fn-install-all"]'); await waitLine('-');
    ok(`${L} «Install all» again: all already there, nothing copied (${await line()})`, (await p.evaluate(() => window.__win.dir.length)) === 2 && (lang !== 'en' || (await line()) === 'Installed 0 · already there 2'), await p.evaluate(() => window.__win));
    if (SHOTS) await shot(p, kind, lang);
    prev = await line(); await click(`${fam('Hazel Made Up')} [data-act="fn-uninstall"]`); await waitLine(prev);
    await p.waitForSelector(`${fam('Hazel Made Up')}:not([data-installed]) [data-act="fn-install"]`, { timeout: 5000 }).catch(() => undefined);
    const st = await p.evaluate(async () => ({ row: !!document.querySelector('.kt-fn-font[data-family="Hazel Made Up"]:not([data-installed]) [data-act="fn-install"]'), dir: window.__win.dir.length, reg: Object.keys(window.__win.reg).length, cache: (await window.__ktFontNet.fetchedFonts()).length }));
    ok(`${L} «Uninstall»: back to «Install», its file and value gone, the cache unchanged`, st.row && st.dir === 1 && st.reg === 1 && st.cache === 2, st);
  }
  ok(`${L} settings: no stand-in switch (the player cannot draw one per family yet)`, !(await p.$('.kt-fn-group [data-fn="twins"]')) && !/similar open fonts|خطوطًا مفتوحة مشابهة/.test(groupText), groupText);
  const bad = await layoutCheck(p, '.kt-fn-group', phone ? 48 : 40); ok(`${L} settings: no small or touching controls, equal buttons`, !bad.length, bad);
  if (SHOTS && phone) await shot(p, kind, lang);
  // The Fonts list: a fetched row's menu; a «needs you» row.
  const rep = { found: { 'hazel made up': { kind: 'folder', refs: ['db:x'] } }, missing: ['Cedar Made Up', 'Birch Made Up', 'Elm Made Up'], counts: {}, asked: ['Hazel Made Up', 'Cedar Made Up', 'Birch Made Up', 'Elm Made Up'] };
  await p.evaluate(() => { const N = window.__ktFontNet; N._tell({ family: 'Cedar Made Up', state: 'needsUser', host: 'source.invalid', tried: [] }); N._tell({ family: 'Birch Made Up', state: 'replaced', twin: 'Oak Open', note: 'notFree', tried: [] }); N._tell({ family: 'Elm Made Up', state: 'notFound', note: 'notFree', tried: [] }); });
  const openList = async () => { await p.evaluate((r) => window.__ktFontNet.openList(r), rep); await p.waitForSelector('.kt-fn-sheet .kt-fontdet-row', { timeout: 5000 }); await p.waitForTimeout(300); };
  const closeList = async () => { await p.evaluate(() => document.querySelector('.kt-fn-sheet .sheet-head .icon-btn')?.click()); await p.waitForFunction(() => !document.querySelector('.kt-fn-sheet'), null, { timeout: 3000 }).catch(() => undefined); };
  await openList();
  const R = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.kt-fn-sheet .kt-fontdet-row')].map((r) => [r.dataset.family, { acts: [...r.querySelectorAll('[data-act]')].map((x) => x.dataset.act), line: r.querySelector('.kt-fontdet-net')?.textContent || '', where: r.querySelector('.kt-fontdet-where')?.textContent || '' }])));
  ok(`${L} list: the fetched row has «Remove» and its menu`, R['Hazel Made Up']?.acts.join() === 'fn-remove,fn-more', R['Hazel Made Up']);
  if (phone) ok(`${L} list: «needs you» keeps «Open the check»`, R['Cedar Made Up']?.acts.join() === 'fn-check', R['Cedar Made Up']);
  else ok(`${L} list: «needs you» on PC — «Open the check» (the shell's check window), the plain line`, R['Cedar Made Up']?.acts.join() === 'fn-check' && (lang !== 'en' || R['Cedar Made Up'].line === 'Needs you: the source asks for a check') && !/الحاسوب|not available on PC/.test(R['Cedar Made Up'].line), R['Cedar Made Up']);
  // (A stand-in is never silent: the row names it and says why; a face with a stand-in left not found says why too.)
  const repl = lang === 'en' ? 'Replaced by «\u2068Oak Open\u2069»' : 'حلَّ محلَّه «\u2068Oak Open\u2069»'; const nf = lang === 'en' ? 'The original is not freely available' : 'الخطُّ الأصلي غير متاح مجانًا';
  ok(`${L} list: a stand-in row says «replaced by» and the note`, R['Birch Made Up']?.where === repl && R['Birch Made Up']?.line === nf, R['Birch Made Up']);
  ok(`${L} list: a face left not found says the original is not freely available`, R['Elm Made Up']?.line.includes(nf), R['Elm Made Up']);
  const lb = await layoutCheck(p, '.kt-fn-sheet', phone ? 48 : 40); ok(`${L} list: no small or touching controls`, !lb.length, lb);
  await click('.kt-fn-sheet [data-family="Hazel Made Up"] [data-act="fn-more"]'); await p.waitForSelector('.kt-fn-menu .dest-row', { timeout: 5000 }); await p.waitForTimeout(300);
  const menu = await p.evaluate(() => [...document.querySelectorAll('.kt-fn-menu [data-act]')].map((x) => x.dataset.act));
  ok(`${L} row menu: ${menu.join(', ')}`, phone ? menu.join() === 'fn-save,fn-remove' : menu.join() === 'fn-install,fn-remove', menu);
  // (A small menu beside its ⋮ button, on phone and PC — never a second sheet stacked on the list. Its place is checked on
  // the phone: on PC the settings walk above (scrolled into view) moved the frameless window's body, so the list itself is off
  // the screen here.)
  const mg = await p.evaluate(() => { const m = document.querySelector('.kt-fn-menu').getBoundingClientRect(); const b = document.querySelector('.kt-fn-sheet [data-family="Hazel Made Up"] [data-act="fn-more"]').getBoundingClientRect();
    return { m: [m.left, m.top, m.right, m.bottom].map(Math.round), b: [b.left, b.top, b.bottom].map(Math.round), menu: document.querySelector('.kt-fn-menu').classList.contains('as-menu'), sheets: document.querySelectorAll('.sheet:not(.as-menu)').length, w: Math.round(m.width), vw: innerWidth, near: Math.min(Math.abs(m.top - b.bottom), Math.abs(m.bottom - b.top)), inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight }; });
  ok(`${L} row menu: a small menu at its button, not a second sheet (${JSON.stringify(mg)})`, mg.menu && mg.sheets === 1 && mg.w <= 340 && mg.w < mg.vw * 0.9 && (!phone || (mg.near <= 12 && mg.inside)), mg);
  if (SHOTS && phone) await p.screenshot({ path: path.join(SHOTS, `row-menu-p412-${lang}.png`) });
  if (phone) {
    await click('.kt-fn-menu [data-act="fn-save"]'); await p.waitForTimeout(800);
    ok(`${L} row menu «Save to my fonts folder»: already there, nothing added`, (await p.evaluate(() => window.__folder.length)) === 3);
  } else {
    await click('.kt-fn-menu [data-act="fn-install"]'); await p.waitForFunction(() => window.__win.mine.length === 2, null, { timeout: 5000 }).catch(() => undefined);
    ok(`${L} row menu «Install»: installed`, (await p.evaluate(() => window.__win.mine.length)) === 2);
  }
  if (!phone) {
    // (The PC check: the shell's window opened at the source's page; the file's address known → the sheet offers to send
    // the window there; «Fetch the font» → one navigation, to that address; the window closed → the sheet gone.)
    const host = await p.evaluate(() => { const d = window.__ktFontNet.sourceDefs().find((x) => (x.kind ?? 'page') === 'page'); return new URL(d.origin).host; });
    await p.evaluate((hh) => { const N = window.__ktFontNet; N._pause(hh, `https://${hh}/cedar-made-up-font-download.html`, `https://${hh}/wp-content/fonts/x/cedar-made-up.ttf`); N._tell({ family: 'Cedar Made Up', state: 'needsUser', host: hh, tried: [] }); }, host);
    await p.waitForTimeout(300); await click('.kt-fn-sheet [data-family="Cedar Made Up"] [data-act="fn-check"]');
    await p.waitForSelector('.kt-fn-fetch [data-act="fn-fetch-yes"]', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(500);
    const fw = await p.evaluate(() => ({ url: window.__fw?.o.url, hosts: window.__fw?.o.hosts, title: window.__fw?.o.title, ws: [...document.querySelectorAll('.kt-fn-fetch .sheet-actions .btn, .kt-fn-fetch [data-act^="fn-fetch"]')].map((b) => Math.round(b.getBoundingClientRect().width)) }));
    ok(`${L} PC check: the window opened at the source's page, its hosts given, the sheet offering to fetch (${JSON.stringify(fw)})`, fw.url === `https://${host}/cedar-made-up-font-download.html` && fw.hosts.includes(host) && fw.title === T('Confirm you are a person. Then download the font here — the app picks it up — or close this page.', 'أكِّد أنك إنسان، ثم نزِّل الخطَّ من هذه الصفحة فيلتقطه التطبيق، أو أغلقها.') && !!(await p.$('.kt-fn-fetch')), fw);
    const fb = await layoutCheck(p, '.kt-fn-fetch', 40); const ws = await p.evaluate(() => [...document.querySelectorAll('.kt-fn-fetch [data-act^="fn-fetch"]')].map((b) => Math.round(b.getBoundingClientRect().width)));
    ok(`${L} PC check sheet: no small or touching controls, equal buttons (${ws})`, !fb.length && ws.length === 2 && ws[0] === ws[1], [fb, ws]);
    // (The stacked sheet sits where the settings walk left the frameless window's body: moved into view for the picture only.)
    if (SHOTS) { await p.evaluate(() => { const e = document.querySelector('.kt-fn-fetch'); const r = e.getBoundingClientRect(); e.dataset.shift = e.style.translate; e.style.translate = `0 ${Math.round(300 - r.top)}px`; }); await p.waitForTimeout(100); await p.screenshot({ path: path.join(SHOTS, `pc-fetch-sheet-${lang}.png`) }); await p.evaluate(() => { const e = document.querySelector('.kt-fn-fetch'); e.style.translate = e.dataset.shift || ''; }); }
    await click('.kt-fn-fetch [data-act="fn-fetch-yes"]'); await p.waitForTimeout(300);
    const gos = await p.evaluate(() => window.__fw.gos);
    ok(`${L} PC check: «Fetch the font» → one navigation, to the file's address (${gos})`, gos.length === 1 && gos[0] === `https://${host}/wp-content/fonts/x/cedar-made-up.ttf`, gos);
    await p.evaluate(() => window.__fw.close()); await p.waitForTimeout(1200);
    ok(`${L} PC check: closed with nothing → still «needs you», no sheet left`, (await p.evaluate(() => window.__ktFontNet.stateOf('Cedar Made Up').state)) === 'needsUser' && !(await p.$('.kt-fn-fetch')) && (await p.evaluate(() => window.__ktFontNet._opening())) === 0);
  }
  await p.evaluate(() => document.querySelectorAll('.sheet').forEach((x) => x.__close?.())); await p.waitForTimeout(300);
  // Open and close 6×: listeners as before.
  const counts = () => p.evaluate(() => ({ subs: window.__ktFontNet._subCount(), win: Object.values(window.__listeners).reduce((a, b) => a + b, 0), hold: window.__ktFontNet.retryHolders() }));
  await openList(); await closeList(); await p.waitForTimeout(300); const c0 = await counts();
  for (let i = 0; i < 6; i++) { await openList(); await closeList(); }
  await p.waitForTimeout(400); const c1 = await counts();
  ok(`${L} list open/close 6×: listeners steady (${JSON.stringify(c0)} → ${JSON.stringify(c1)})`, JSON.stringify(c0) === JSON.stringify(c1), [c0, c1]);
  ok(`${L} no page errors`, !errs.length, errs);
  await ctx.close();
}
async function shot(p, kind, lang) {
  if (kind === 'phone') {
    await p.evaluate(() => { const g = document.querySelector('.kt-fn-group .kt-fn-cache'); g.scrollIntoView({ block: 'start' }); let sc = g.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; (sc || document.scrollingElement).scrollTop -= 330; });
    await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `keep-settings-p412-${lang}.png`) });
  } else {
    await p.waitForTimeout(450); const buf = await p.locator('.set-sub[data-sub="subtitles"]').first().screenshot();
    const box = await p.evaluate(() => { const a = document.querySelector('.set-sub[data-sub="subtitles"]').getBoundingClientRect(); const b = document.querySelector('.kt-fn-group').getBoundingClientRect(); return { left: Math.max(0, Math.round(b.left - a.left)), top: Math.max(0, Math.round(b.top - a.top) - 8), width: Math.round(b.width), height: Math.round(b.height) + 16 }; });
    await require('sharp')(buf).extract(box).toFile(path.join(SHOTS, `keep-settings-pc-${lang}.png`));
  }
}

(async () => {
  pureRule();
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of LANGS) for (const kind of KINDS) await device(br, port, lang, kind);
  await br.close(); web.close();
  console.log(`\nfontnetkeep: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
