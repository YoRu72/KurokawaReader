// node tests/fontnetkeep.cjs [en|ar] [phone|pc] [--shots <dir>] — fetched fonts kept outside the app's cache
// (fontNet/keep.ts, keepNative.ts, ui.ts). First the rule alone: the table tests/data/fontkeep-cases.txt run on the
// page's copy (keep.ts), the phone's (KtFontWalk.planKeep, with javac) and the PC shell's (fontkeep.rs, with rustc —
// its own tests also install, skip and uninstall in a TEMP folder with its key kept as a file). Then the screens, made-up
// fonts only, every request answered here:
//   phone (412, a stubbed plugin whose folder uses the page's own rule): no folder → the chooser offered first (declined:
//   nothing saved; accepted: saved); in the Sources sheet «Save all» with one already there and another file under the same name → counts
//   right, the other file untouched (« (2)»); again → all already there; the row menu offers «Save to my fonts folder»;
//   no PC action anywhere; a «needs you» row keeps «Open the check». The row menu (both): a small menu at its ⋮ button,
//   never a second sheet over the list.
//   PC (1280, a stubbed Windows bridge): «Install» → «Installed» with «Uninstall»; «Install all» → counts; again → all
//   already there; «Uninstall» → back, the cache unchanged; no phone action anywhere; a «needs you» row offers «Open the
//   check» (the shell's check window, tests/fontnetpcwin.cjs). Both: no stand-in switch.
//   Both: the Fonts list opened and closed 6× → listeners as before; no small or touching controls; no page errors.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const ROOT = path.join(__dirname, '..'); const DIST = process.env.KT_DIST || path.join(ROOT, 'dist'); const CASES = path.join(__dirname, 'data', 'fontkeep-cases.txt');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const KINDS = argv.includes('phone') ? ['phone'] : argv.includes('pc') ? ['pc'] : ['phone', 'pc'];
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();

const { makeFont } = require('./fontfake.cjs');
const FETCHABLE = ['Hazel Made Up', 'Ivy Made Up'];
const fonts64 = Object.fromEntries(FETCHABLE.map((f) => [f, makeFont(f).toString('base64')]));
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
  await p.goto(`http://127.0.0.1:${port}/#/fonts`); await p.waitForSelector('.fonts-page [data-act="fp-sources"]', { timeout: 15000 });
  await p.waitForFunction(() => !!window.__ktFontNet, null, { timeout: 8000 }).catch(() => undefined);
  const got = await p.evaluate(() => window.__ktFontNet.ensureFonts(['Hazel Made Up', 'Ivy Made Up']));
  ok(`${L} two made-up fonts fetched`, got['Hazel Made Up'] === 'saved' && got['Ivy Made Up'] === 'saved', got);
  const row = (f) => `.fp-mine .fp-row[data-key="${f.toLowerCase()}"]`; await p.waitForSelector(row('Hazel Made Up'), { timeout: 8000 }); await p.waitForSelector(row('Ivy Made Up'), { timeout: 8000 });
  const click = (sel) => p.evaluate((q) => document.querySelector(q).click(), sel);
  // (What was done is said in a toast: the newest one's words.)
  const line = () => p.evaluate(() => [...document.querySelectorAll('.toast > span')].at(-1)?.textContent ?? '');
  const fresh = () => p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); const waitLine = () => p.waitForFunction(() => !!document.querySelector('.toast') && !document.querySelector('.kt-fn-busy'), null, { timeout: 8000 }).then(() => p.waitForTimeout(250)).catch(() => undefined);
  const openFont = async (f) => { await p.evaluate(() => document.querySelectorAll('.sheet').forEach((x) => x.__close?.())); await click(row(f)); await p.waitForFunction((n) => document.querySelector('.fp-open h2')?.textContent === n, f, { timeout: 5000 }); await p.waitForTimeout(500); };
  const sources = async () => { await p.evaluate(() => document.querySelectorAll('.sheet').forEach((x) => x.__close?.())); await p.waitForTimeout(300); await click('[data-act="fp-sources"]'); await p.waitForSelector('.fp-sources .kt-fn-cache .btn', { timeout: 5000 }); await p.waitForTimeout(300); };
  const files = await p.evaluate(async () => Object.fromEntries((await window.__ktFontNet.fetchedFonts()).map((x) => [x.family, x.file])));
  const FA = '.fp-open .fp-acts'; const paneActs = () => p.evaluate((q) => [...document.querySelectorAll(`${q} [data-act]`)].map((x) => x.dataset.act), FA);
  await openFont('Hazel Made Up'); let a = await paneActs(); const paneText = await p.evaluate(() => document.querySelector('.fp-open').innerText);
  let bad = await layoutCheck(p, '.fp-open .fp-acts', phone ? 48 : 38); ok(`${L} the open font: no small or touching controls`, !bad.length, bad);
  if (phone) {
    ok(`${L} the open font offers «Save to my fonts folder»; no install`, a.includes('fn-save') && !a.some((x) => /install/.test(x)), a);
    ok(`${L} nothing PC-worded`, !/Windows|PC\b|الحاسوب/.test(paneText), paneText);
    // No folder: the chooser offered first. Declined → nothing saved.
    await click(`${FA} [data-act="fn-save"]`); await p.waitForSelector('.confirm-sheet', { timeout: 5000 });
    ok(`${L} no folder: asked to choose one (${await p.evaluate(() => document.querySelector('.confirm-sheet .sheet-head')?.textContent)})`, await p.evaluate(() => /fonts folder|مجلد خطوطك/.test(document.querySelector('.confirm-sheet').textContent)));
    await p.evaluate(() => document.querySelector('.confirm-sheet .sheet-head .icon-btn').click()); await p.waitForTimeout(500);
    ok(`${L} declined: no chooser, nothing saved`, (await p.evaluate(() => [window.__picks, window.__folder.length].join())) === '0,0', await p.evaluate(() => [window.__picks, window.__folder.length]));
    await fresh(); await click(`${FA} [data-act="fn-save"]`); await p.waitForSelector('.confirm-sheet .btn.primary', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.confirm-sheet .btn.primary').click());
    await waitLine();
    ok(`${L} accepted: the chooser, then saved (${await line()})`, (await p.evaluate(() => window.__picks)) === 1 && (await p.evaluate(() => window.__folder.map((x) => x.name).join())) === files['Hazel Made Up'] && (lang !== 'en' || (await line()) === 'Saved 1 · already there 0'), await p.evaluate(() => window.__folder.map((x) => x.name)));
    // Another file already under Ivy's name: never written over.
    await p.evaluate((n) => window.__folder.push({ name: n, size: 5, sha: 'other', b64: 'b3RoZXI=' }), files['Ivy Made Up']);
    await click('.fp-open-back'); await sources(); await fresh(); await click('.fp-sources [data-act="fn-save-all"]'); await waitLine();
    const fold = await p.evaluate(() => window.__folder.map((x) => [x.name, x.b64.length]));
    ok(`${L} «Save all»: 1 saved, 1 already there (${await line()})`, lang !== 'en' ? /1.*1/.test(await line()) : (await line()) === 'Saved 1 · already there 1', await line());
    ok(`${L} the other file kept, the font saved as « (2)»`, fold.length === 3 && fold.some(([n, l]) => n === files['Ivy Made Up'] && l === 8) && fold.some(([n]) => n === files['Ivy Made Up'].replace(/\.ttf$/, ' (2).ttf')), fold);
    await fresh(); await click('.fp-sources [data-act="fn-save-all"]'); await waitLine();
    ok(`${L} «Save all» again: all already there (${await line()})`, (await p.evaluate(() => window.__folder.length)) === 3 && (lang !== 'en' || (await line()) === 'Saved 0 · already there 2'), await line());
  } else {
    ok(`${L} the open font offers «Install»; no phone action`, a.includes('fn-install') && !a.some((x) => /save/.test(x)), a);
    ok(`${L} nothing phone-worded`, !/fonts folder|mobile data|مجلد خطوطي|بيانات الهاتف/.test(paneText), paneText);
    await fresh(); await click(`${FA} [data-act="fn-install"]`); await waitLine(); await p.waitForSelector(`${FA} [data-act="fn-uninstall"]`, { timeout: 5000 }).catch(() => undefined);
    ok(`${L} «Install»: then «Uninstall» (${await line()})`, !!(await p.$(`${FA} [data-act="fn-uninstall"]`)) && !(await p.$(`${FA} [data-act="fn-install"]`)) && (lang !== 'en' || (await line()) === 'Installed 1 · already there 0'), [await line(), await paneActs()]);
    await sources(); await fresh(); await click('.fp-sources [data-act="fn-install-all"]'); await waitLine();
    ok(`${L} «Install all»: 1 installed, 1 already there (${await line()})`, lang !== 'en' ? /1.*1/.test(await line()) : (await line()) === 'Installed 1 · already there 1', await line());
    await fresh(); await click('.fp-sources [data-act="fn-install-all"]'); await waitLine();
    ok(`${L} «Install all» again: all already there, nothing copied (${await line()})`, (await p.evaluate(() => window.__win.dir.length)) === 2 && (lang !== 'en' || (await line()) === 'Installed 0 · already there 2'), await p.evaluate(() => window.__win));
    await openFont('Ivy Made Up'); await openFont('Hazel Made Up'); await p.waitForSelector(`${FA} [data-act="fn-uninstall"]`, { timeout: 5000 }).catch(() => undefined); await fresh(); await click(`${FA} [data-act="fn-uninstall"]`); await waitLine(); await p.waitForSelector(`${FA} [data-act="fn-install"]`, { timeout: 5000 }).catch(() => undefined);
    const st = await p.evaluate(async (q) => ({ row: !!document.querySelector(`${q} [data-act="fn-install"]`), dir: window.__win.dir.length, reg: Object.keys(window.__win.reg).length, cache: (await window.__ktFontNet.fetchedFonts()).length }), FA);
    ok(`${L} «Uninstall»: back to «Install», its file and value gone, the cache unchanged`, st.row && st.dir === 1 && st.reg === 1 && st.cache === 2, st);
  }
  await sources(); bad = await layoutCheck(p, '.fp-sources .kt-fn-cache', phone ? 48 : 40); ok(`${L} the sources' sheet: no small or touching controls, equal buttons`, !bad.length, bad);
  ok(`${L} no stand-in switch (the player cannot draw one per family yet)`, !(await p.$('.fp-sources [data-fn="twins"]'))); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `keep-sources-${kind}-${lang}.png`) });
  await p.evaluate(() => document.querySelectorAll('.sheet').forEach((x) => x.__close?.())); await p.waitForTimeout(300);
  // The Fonts list: a fetched row's menu; a «needs you» row.
  const rep = { found: { 'hazel made up': { kind: 'folder', refs: ['db:x'] } }, missing: ['Cedar Made Up', 'Birch Made Up', 'Elm Made Up'], counts: {}, asked: ['Hazel Made Up', 'Cedar Made Up', 'Birch Made Up', 'Elm Made Up'] };
  await p.evaluate(() => { const N = window.__ktFontNet; N._tell({ family: 'Cedar Made Up', state: 'needsUser', host: 'source.invalid', tried: [] }); N._tell({ family: 'Birch Made Up', state: 'replaced', twin: 'Oak Open', tried: [] }); N._tell({ family: 'Elm Made Up', state: 'notFound', tried: [] }); });
  const openList = async () => { await p.evaluate((r) => window.__ktFontNet.openList(r), rep); await p.waitForSelector('.kt-fn-sheet .kt-fontdet-row', { timeout: 5000 }); await p.waitForTimeout(300); };
  const closeList = async () => { await p.evaluate(() => document.querySelector('.kt-fn-sheet .sheet-head .icon-btn')?.click()); await p.waitForFunction(() => !document.querySelector('.kt-fn-sheet'), null, { timeout: 3000 }).catch(() => undefined); };
  await openList();
  const R = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.kt-fn-sheet .kt-fontdet-row')].map((r) => [r.dataset.family, { acts: [...r.querySelectorAll('[data-act]')].map((x) => x.dataset.act), line: r.querySelector('.kt-fontdet-net')?.textContent || '', where: r.querySelector('.kt-fontdet-where')?.textContent || '' }])));
  ok(`${L} list: the fetched row has «Remove» and its menu`, R['Hazel Made Up']?.acts.join() === 'fn-remove,fn-more', R['Hazel Made Up']);
  if (phone) ok(`${L} list: «needs you» keeps «Open the check»`, R['Cedar Made Up']?.acts.join() === 'fn-check,fn-more', R['Cedar Made Up']);
  else ok(`${L} list: «needs you» on PC — «Open the check» (the shell's check window), the plain line`, R['Cedar Made Up']?.acts.join() === 'fn-check,fn-more' && (lang !== 'en' || R['Cedar Made Up'].line === 'Needs you: the source asks for a check') && !/الحاسوب|not available on PC/.test(R['Cedar Made Up'].line), R['Cedar Made Up']);
  // (A stand-in is never silent: the row names it and says why; a face with a stand-in left not found says why too.)
  const repl = lang === 'en' ? 'Replaced by «\u2068Oak Open\u2069»' : 'تم استبداله بـ«\u2068Oak Open\u2069»'; const nf = lang === 'en' ? 'freely available' : 'متاح مجانًا';
  ok(`${L} list: a stand-in row says «replaced by», with no licence note`, R['Birch Made Up']?.where === repl && !R['Birch Made Up']?.line.includes(nf), R['Birch Made Up']);
  ok(`${L} list: a face left not found says so, with no licence note`, !!R['Elm Made Up']?.line && !R['Elm Made Up'].line.includes(nf), R['Elm Made Up']);
  const lb = await layoutCheck(p, '.kt-fn-sheet', phone ? 48 : 40); ok(`${L} list: no small or touching controls`, !lb.length, lb);
  await click('.kt-fn-sheet [data-family="Hazel Made Up"] [data-act="fn-more"]'); await p.waitForSelector('.kt-fn-menu .dest-row', { timeout: 5000 }); await p.waitForTimeout(300);
  const menu = await p.evaluate(() => [...document.querySelectorAll('.kt-fn-menu [data-act]')].map((x) => x.dataset.act));
  ok(`${L} row menu: ${menu.join(', ')}`, menu.join() === `fp-c-pick,fp-c-like,fp-c-not,${phone ? 'fn-save' : 'fn-install'},fn-remove`, menu);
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
    ok(`${L} PC check: the window opened at the source's page, its hosts given, the sheet offering to fetch (${JSON.stringify(fw)})`, fw.url === `https://${host}/cedar-made-up-font-download.html` && fw.hosts.includes(host) && fw.title === T('Confirm you are a person. Then download the font here — the app picks it up — or close this page.', 'أكد أنك لست روبوتًا، ثم نزّل الخط من هنا وسيلتقطه التطبيق، أو أغلق هذه الصفحة.') && !!(await p.$('.kt-fn-fetch')), fw);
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

(async () => {
  pureRule();
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of LANGS) for (const kind of KINDS) await device(br, port, lang, kind);
  await br.close(); web.close();
  console.log(`\nfontnetkeep: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
