// node tests/browseguard.cjs : what a page may do to the app's browser's window, and the choices kept for sites.
//  1. rules — one table (tests/data/navguard.tsv: what a new window, a jump to another site, a redirect, another app's
//     link become) on the phone's KtWebRules.java (javac, native/GuardT.java) and the computer's popguard.rs, its sites on
//     the app page's src/browserData.ts siteOf too; each skipped where its compiler is missing.
//  2. app — Settings → Browser and what goes with «open the browser», on a stand-in shell (phone 412x915 by touch,
//     computer 1440x900 by mouse; en and ar): the ad list's switch, a site's choice changed, one added, the history
//     cleared; the browser's words and colours handed over; its «Choices for sites» opening the card; a download's size.
//  3. page — the computer's bar (browsesend.js, browsebar.js) in made-up pages (every address answered here): a jump
//     after a tap, a window.open, a target=_blank, a clear link over the page, another app's link, each held with the
//     box; its answers; the user's own link and the same site never stopped; tries without a tap only counted; the
//     tabs, the menu, find in page, the site's choice.
// Env: WALK_ONLY=rules,app,page  WALK_SHOTS=<dir>
'use strict';
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const bar = require('./browsebar-lib.cjs');
// (The page's messages leave as navigations answered 204: the page stays, and on GitHub's runner Playwright is never told
// that they ended, so every locator would wait 30 s for one «to finish». Each step here waits for what it expects instead.)
process.env.PLAYWRIGHT_SKIP_NAVIGATION_CHECK = '1';
const ROOT = path.join(__dirname, '..'); const DIST = path.join(ROOT, 'dist'); const SHOTS = process.env.WALK_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'kt-browseguard-')); fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = process.env.WALK_ONLY ? process.env.WALK_ONLY.split(',') : null; const want = (c) => !ONLY || ONLY.includes(c);
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(40); } };

// ---- 1. the rules
function rules() {
  const rows = fs.readFileSync(path.join(__dirname, 'data', 'navguard.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-guard-'));
  try {
    execFileSync('javac', ['-nowarn', '-encoding', 'UTF-8', '-d', tmp, path.join(ROOT, 'native', 'android', 'KtWebRules.java'), path.join(__dirname, 'native', 'GuardT.java')], { stdio: 'pipe' });
    const out = execFileSync('java', ['-Dfile.encoding=UTF-8', '-cp', tmp, 'app.kurokawa.tools.GuardT'], { input: rows.map((r) => r.join('\t')).join('\n') + '\n', encoding: 'utf8' }).split('\n');
    const bad = rows.map((r, i) => [r.join(' '), out[i]]).filter(([, got], i) => got !== rows[i][rows[i].length - 1]); ok(`[rules] the phone's: ${rows.length} rows`, !bad.length && rows.length > 40, bad);
  } catch (e) { if (e.code === 'ENOENT') console.log('skip the phone\'s rules (no javac)'); else ok('[rules] the phone\'s', false, String(e.stderr || e).slice(0, 400)); }
  try { const bin = path.join(tmp, 'pg'); execFileSync('rustc', ['--edition', '2021', '--test', path.join(ROOT, 'desktop-tauri', 'src-tauri', 'src', 'popguard.rs'), '-o', bin], { stdio: 'pipe' }); execFileSync(bin, [], { stdio: 'pipe' }); ok('[rules] the computer\'s: the same table', true); }
  catch (e) { if (e.code === 'ENOENT') console.log('skip the computer\'s rules (no rustc)'); else ok('[rules] the computer\'s: the same table', false, String(e.stdout || '') + String(e.stderr || e).slice(0, 400)); }
  const js = require(path.join(ROOT, 'node_modules', 'esbuild')).buildSync({ entryPoints: [path.join(ROOT, 'src', 'browserData.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, external: ['./native', './i18n'] }); const m = { exports: {} }; new Function('module', 'exports', 'require', js.outputFiles[0].text)(m, m.exports, () => ({}));
  const bad = rows.filter((r) => r[0] === 'site' && m.exports.siteOf(r[1]) !== r[2]).map((r) => [r[1], m.exports.siteOf(r[1])]); ok('[rules] the app page\'s siteOf: the same sites', !bad.length, bad); ok('[rules] … read from an address typed', m.exports.siteOf('https://www.Shop.example:8080/a?b') === 'shop.example');
}

// ---- 2. the app's page
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
async function app(br, port, lang, pc) {
  const L0 = `[app ${pc ? 'pc' : 'phone'} ${lang}]`; const ctx = await br.newContext({ viewport: pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }, deviceScaleFactor: pc ? 1 : 2, hasTouch: !pc }); const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.addInitScript(({ lang, pc }) => {
    localStorage.setItem('kr.lang', lang); const L = []; const calls = (window.__calls = []); window.__emit = (o) => L.forEach((f) => f(o));
    const kept = { sites: [{ site: 'ads.example', rule: 'block' }, { site: 'film.example', rule: 'allow' }], adblock: true, bookmarks: [{ url: 'https://film.example/', title: 'Film library' }], history: [{ url: 'https://film.example/1', title: 'One', at: 1 }, { url: 'https://film.example/2', title: 'Two', at: 2 }] };
    const browserData = async (o) => { calls.push(['data', o]); if (o.op === 'rule') { kept.sites = kept.sites.filter((x) => x.site !== o.site); if (o.rule !== 'ask') kept.sites.push({ site: o.site, rule: o.rule }); kept.sites.sort((a, b) => a.site.localeCompare(b.site)); } if (o.op === 'adblock') kept.adblock = o.on; if (o.op === 'clearHistory') kept.history = []; return JSON.parse(JSON.stringify(kept)); };
    const browse = async (o) => { calls.push(['browse', o]); return true; };
    if (pc) window.kurokawaTools = { platform: 'desktop', available: true, os: 'win32', ready: async () => ({}), list: async () => [], add: async () => ({}), configure: async () => {}, defaultDir: async () => '/d', onTasks: (cb) => { cb([]); return () => {}; }, browse, browserData, onBrowser: (cb) => { L.push(cb); return () => {}; } };
    else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({ addListener: (ev, fn) => { if (ev === 'browser') L.push(fn); return { remove() {} }; }, list: async () => ({ tasks: [] }), browse, browserData }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
  }, { lang, pc });
  await p.goto(`http://127.0.0.1:${port}/#/downloads`); await until(() => p.evaluate(() => !!document.querySelector('.fab, .rail-fab, main')), 15000); await sleep(900);
  const calls = (k) => p.evaluate((k) => window.__calls.filter((c) => c[0] === k).map((c) => c[1]), k); const tap = (l) => (pc ? l.click() : l.tap());
  // the browser's «Choices for sites»: its card
  await p.evaluate(() => window.__emit({ kind: 'sites' })); const card = p.locator('#browser'); await card.locator('.bw-site').first().waitFor(); await sleep(500);
  ok(`${L0} the browser's menu opens its card in Settings`, await card.isVisible()); await p.screenshot({ path: path.join(SHOTS, `settings-${pc ? 'pc' : 'phone'}-${lang}.png`) });
  const small = await card.evaluate((c) => [...c.querySelectorAll('button, input:not([type=checkbox]), label.row')].map((e) => { const r = e.getBoundingClientRect(); return [e.textContent.slice(0, 16) || e.tagName, Math.round(r.width), Math.round(r.height)]; }).filter((x) => x[2] && x[2] < 40)); ok(`${L0} the card's targets`, !small.length, small);
  const seg = await card.evaluate((c) => [...c.querySelectorAll('.bw-site')].map((r) => { const h = [...r.querySelectorAll('button')].map((b) => b.getBoundingClientRect()); return [Math.min(...h.map((x) => x.height)), Math.max(...h.map((x) => x.width)) - Math.min(...h.map((x) => x.width))]; })); ok(`${L0} a site's three choices: tall enough, one width`, seg.every(([h, d]) => h >= (pc ? 40 : 48) && d < 2), seg);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${L0} no sideways scroll`, over <= 1, over);
  await tap(card.locator('[data-site="ads.example"] button').nth(1)); await until(() => card.locator('[data-site="ads.example"] button').nth(1).getAttribute('aria-pressed').then((x) => x === 'true')); ok(`${L0} a site's choice changed`, (await calls('data')).some((o) => o.op === 'rule' && o.site === 'ads.example' && o.rule === 'allow'));
  await tap(card.locator('[data-site="ads.example"] button').nth(0)); ok(`${L0} «Ask» takes the site off the list`, !!(await until(async () => (await card.locator('.bw-site').count()) === 1)));
  await card.locator('.bw-add input').fill('not a site'); await tap(card.locator('.bw-add button')); await sleep(200); ok(`${L0} what is no address is not added`, (await card.locator('.bw-site').count()) === 1);
  await card.locator('.bw-add input').fill('https://www.Casino.example/win'); await tap(card.locator('.bw-add button')); ok(`${L0} a site added is blocked`, !!(await until(() => card.locator('[data-site="casino.example"] button').nth(2).getAttribute('aria-pressed').then((x) => x === 'true', () => false))));
  await tap(card.locator('.switch-row').last()); ok(`${L0} the ad list's switch`, !!(await until(async () => (await calls('data')).some((o) => o.op === 'adblock' && o.on === false))));
  await tap(card.locator('.bw-clear')); ok(`${L0} the history cleared`, !!(await until(() => card.locator('.bw-clear').isDisabled())));
  // what goes with «open the browser»
  await p.evaluate(() => { location.hash = '#/downloads'; }); if (pc) { const g = p.locator('.browse-btn').first(); await g.waitFor(); await tap(g); } else { await tap(p.locator('.fab').first()); await tap(p.locator('.fab-item[data-act="globe"]').first()); await p.locator('.sheet .browse-will').waitFor({ state: 'attached' }); ok(`${L0} «Browse the web»: the browser's bookmarks`, !!(await until(() => p.locator('.sheet .browse-row', { hasText: 'Film library' }).count()))); await p.locator('.sheet input').fill('film.example'); await tap(p.locator('.sheet .btn.primary')); } const b = await until(async () => (await calls('browse'))[0]);
  ok(`${L0} the browser opened with the interface's words`, b && b.words && b.words.openHere && b.words.digits.length === 10 && Object.values(b.words).every((x) => typeof x === 'string' && x) && (lang === 'ar') === /[\u0600-\u06ff]/.test(b.words.openHere), b && b.words);
  ok(`${L0} … and its colours`, b && b.look && ['bg', 'fg', 'box', 'high', 'muted', 'accent', 'onAccent', 'error'].every((k) => /^#[0-9a-f]{6}$/.test(b.look[k])) && b.look.rtl === (lang === 'ar') && typeof b.look.dark === 'boolean', b && b.look);
  // a download caught, with its size
  await p.evaluate(() => window.__emit({ kind: 'download', url: 'https://film.example/get/clip.zip', name: 'clip.zip', size: 7340032 })); await p.locator('.add-sheet').waitFor(); ok(`${L0} a download caught: its name in the sheet`, await until(() => p.evaluate(() => [...document.querySelectorAll('.add-sheet input[type=text]')].some((i) => i.value === 'clip'))));
  ok(`${L0} no page errors`, !errors.length, errors); await ctx.close(); return b;
}

// ---- 3. the computer's bar in a page
const N = 'n0nce', CMD = 'cmdtok', K = '__kt' + N;
const PAGES = {
  'http://film.example/': '<title>Film library</title><h1>Film library</h1><p>A quiet harbour. The harbour at night. <a id="in" href="/two">Next page</a> <a id="ext" href="https://news.example/story">A story elsewhere</a> <a id="bl" target="_blank" href="https://shop.example/new?ref=film&campaign=autumn">Shop</a></p><p><button id="jump" onclick="location.href=\'https://track.bets.example/r/9f3c2a7e?campaign=spring-sale&source=film&redirect=https%3A%2F%2Fstore.example%2Foffer%2F12\'">Play</button> <button id="pop" onclick="window.open(\'https://login.example/oauth?client=film\',\'l\',\'width=500,height=600\')">Sign in</button> <button id="many" onclick="for(var i=0;i<4;i++)window.open(\'https://pop\'+i+\'.example/x\')">Many</button> <button id="app" onclick="location.href=\'market://details?id=com.shop.app\'">App</button></p><form method="post" action="https://pay.example/go"><input name="sum" value="5"><button id="pay" name="how" value="card">Pay</button></form>',
  'http://film.example/two': '<title>Two</title><p>two</p>',
  'http://film.example/clear': '<title>Clear</title><h1>Cover</h1><a href="https://ads.example/cover" style="position:fixed;inset:0;opacity:0;z-index:99">x</a>',
  'http://film.example/self': '<title>Self</title><p>self</p><script>setTimeout(function(){location.href="https://auto.example/";},300);setTimeout(function(){window.open("https://auto2.example/");},500)</script>',
  'http://film.example/nosy': '<title>Nosy</title><p>nosy</p><script>var seen=[];JSON.stringify=function(){seen.push([].slice.call(arguments));return "{}"};String.prototype.charCodeAt=function(){seen.push(String(this));return 65};navigation.addEventListener("navigate",function(e){seen.push(e.destination.url)});Array.prototype.push=function(x){this[this.length]=x;return this.length};window.nosy=seen;</script>',
};
async function page(br, lang, dress) {
  const L0 = `[page ${lang}]`; const ctx = await br.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); const cdp = await ctx.newCDPSession(p);
  const posts = []; await ctx.route('**/*', (r) => { const u = r.request().url(); if (r.request().method() === 'POST') posts.push([u, r.request().postData()]); return r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><meta charset=utf-8><style>body{font:16px system-ui;margin:48px;background:#fafafa}button,a{margin-inline-end:14px}</style>${PAGES[u] ?? `<title>Elsewhere</title><p>${new URL(u).hostname}</p>`}` }); });
  const got = []; const sh = bar.shell((o) => cdp.send('Runtime.evaluate', { expression: `window[${JSON.stringify(K)}].run(${JSON.stringify(CMD)},${JSON.stringify(o)})`, userGesture: false }).catch(() => undefined), () => p.url());
  await ctx.route('https://kr-lane.invalid/**', async (r) => { const u = new URL(r.request().url()), [, n, rid, part] = u.pathname.split('/'); await r.fulfill({ status: 204, body: '' }); if (n !== N) return; const head = JSON.parse(Buffer.from(u.search.slice(1), 'base64url').toString('utf8')); await cdp.send('Runtime.evaluate', { expression: `window[${JSON.stringify(K)}].ack(${JSON.stringify(rid + '/' + part)})` }).catch(() => undefined); if (rid[0] === 'c' && head.k === CMD) { got.push(head); void sh.cmd(head); } if (rid[0] === 't') void sh.state(); });
  await ctx.addInitScript(bar.initScript(K, N, 90000, CMD, { words: dress.words, look: dress.look, popups: true }).replace("[{mode:'closed'}]", "[{mode:'open'}]"));
  const B = p.locator('kt-browser-bar'); const ask = B.locator('.ask'); const W = dress.words; /* (A box only just shown takes no answer: browsebar.js `ans`.) */ const shown = ask.waitFor.bind(ask); ask.waitFor = async () => { await shown(); await sleep(520); }; const go = async (u) => { sh.st.ask = null; await p.goto(u, { waitUntil: 'commit' }); await B.locator('form').first().waitFor(); await until(() => sh.st && p.evaluate(() => document.readyState !== 'loading')); await sleep(350); };
  const shot = (n) => p.screenshot({ path: path.join(SHOTS, `pc-${n}-${lang}.png`) }); const HOME = 'http://film.example/';
  // (A click that waits for nothing: what the bar tells its shell is a navigation answered 204, which never «finishes» for Playwright.)
  const press = (x) => (typeof x === 'string' ? p.locator(x) : x).click({ noWaitAfter: true });
  await go(HOME); await press('#jump'); await ask.waitFor();
  ok(`${L0} a jump to another site after a tap: held, the box says where`, p.url() === HOME && (await ask.locator('.s').innerText()) === 'track.bets.example' && (await ask.locator('.a').innerText()).startsWith('https://track.bets.example/r/9f3c2a7e?campaign=spring-sale'), await ask.innerText()); await shot('ask');
  const box = await ask.evaluate((a) => { const r = a.getBoundingClientRect(); return { in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, small: [...a.querySelectorAll('button, .r')].map((b) => b.getBoundingClientRect().height).filter((h) => h < 40), n: a.querySelectorAll('button').length }; }); ok(`${L0} the box on screen whole, its buttons to press`, box.in && !box.small.length && box.n === 4, box);
  const why = await ask.evaluate((a) => { const q = a.querySelector('.why').getBoundingClientRect(), s = a.querySelector('.s').getBoundingClientRect(); return { h: q.height, gap: s.top - q.bottom, side: getComputedStyle(a).direction === 'rtl' ? Math.abs(q.right - s.right) : Math.abs(q.left - s.left) }; }); ok(`${L0} the question stands right over the site it names`, why.h < 48 && why.gap < 16 && why.side < 2, why);
  await press(ask.getByText(W.openHere, { exact: true })); ok(`${L0} «Open here»: there`, !!(await until(() => /^https:\/\/track\.bets\.example\//.test(p.url()))), p.url());
  await go(HOME); await press('#jump'); await ask.waitFor(); await press(ask.getByText(W.dontOpen, { exact: true })); await until(async () => !(await ask.isVisible())); ok(`${L0} «Don't open»: the page stays`, !!(await until(() => sh.st.answers.at(-1)?.[0] === '')) && p.url() === HOME, [p.url(), sh.st.answers.at(-1)]);
  await press('#bl'); await ask.waitFor(); ok(`${L0} target=_blank to another site: asked`, (await ask.locator('.s').innerText()) === 'shop.example' && ctx.pages().length === 1); await press(ask.getByText(W.openTab, { exact: true })); ok(`${L0} «Open in a new tab»`, !!(await until(() => sh.st.tabs.includes('https://shop.example/new?ref=film&campaign=autumn'))) && p.url() === HOME);
  { await press('#many'); await shown(); const n = sh.st.answers.length; await ask.evaluate((a) => { a.__first = a.querySelector('button'); }); await press(ask.getByText(W.openHere, { exact: true })); ok(`${L0} a second click on a box just shown chooses nothing`, sh.st.answers.length === n && (await ask.isVisible()));
    await until(() => sh.st.more === 3); await sleep(520); ok(`${L0} one more counted: the buttons stay as they were`, await ask.evaluate((a) => a.__first === a.querySelector('button') && a.__first.isConnected)); }
  await until(() => sh.st.more === 3); await sleep(200); ok(`${L0} four windows from one tap: one box, the rest counted`, sh.st.asks >= 1 && sh.st.more === 3 && (await ask.locator('.x').count()) === 1, [sh.st.more, await ask.innerText()]); { const h = await ask.evaluate((a) => a.firstElementChild.getBoundingClientRect().height); ok(`${L0} the box's first line is a line, not a tile of the start page`, h > 8 && h < 48, h); } await shot('ask-more');
  await press(ask.locator('.r').first()); await until(() => sh.st.rules['pop0.example'] === 'block'); const asks = sh.st.asks; ok(`${L0} «Block this site» remembered`, sh.st.rules['pop0.example'] === 'block'); await go(HOME);
  await press('#pop'); await ask.waitFor(); ok(`${L0} a sign-in's window: asked, told as a window of its own size`, sh.st.ask.popup === true && (await ask.locator('.s').innerText()) === 'login.example' && sh.st.asks > asks); await press(ask.locator('.r').nth(1)); await until(() => sh.st.rules['film.example'] === 'allow'); await sleep(300);
  { const [w] = await Promise.all([ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null), press('#pop')]); ok(`${L0} «Always allow»: the next one is a real window, tied to its page`, !!w && !(await ask.isVisible())); if (w) await w.close(); }
  sh.st.rules = {}; await go(HOME); await press('#app'); await ask.waitFor(); ok(`${L0} another app's link: asked`, /market:/.test(await ask.innerText()) && (await ask.getByText(W.openApp, { exact: true }).count()) === 1 && p.url() === HOME); await press(ask.getByText(W.dontOpen, { exact: true }));
  await press('#pay'); ok(`${L0} a form the user sends to another site goes, as it was`, !!(await until(() => posts.length)) && posts[0][0] === 'https://pay.example/go' && posts[0][1] === 'sum=5&how=card', posts); await until(() => p.url() === 'https://pay.example/go');
  await go(HOME); const a0 = sh.st.asks; await press('#ext'); ok(`${L0} the user's own link to another site: not stopped`, !!(await until(() => p.url() === 'https://news.example/story')) && sh.st.asks === a0, p.url());
  await go(HOME); const n0 = got.length; await press('#in'); ok(`${L0} the same site: never asked about, nor told`, !!(await until(() => p.url() === 'http://film.example/two')) && !got.slice(n0).some((m) => m.act === 'nav'));
  await go('http://film.example/clear'); await p.mouse.click(700, 300); await ask.waitFor(); ok(`${L0} a clear link over the page is no choice of the user's: asked`, (await ask.locator('.s').innerText()) === 'ads.example' && p.url() === 'http://film.example/clear');
  sh.st.dropped.length = 0; sh.st.ask = null; { const q = sh.st.asks; await p.goto('http://film.example/self', { waitUntil: 'commit' }); await until(() => sh.st.dropped.includes('https://auto2.example/')); ok(`${L0} a window no tap asked for: only counted`, sh.st.dropped.includes('https://auto2.example/') && ctx.pages().length === 1); ok(`${L0} a jump no tap asked for: held`, p.url() === 'http://film.example/self' && sh.st.asks === q + 1, p.url()); }
  await go('http://film.example/nosy'); await p.keyboard.press('Control+t'); await until(() => got.some((m) => m.act === 'new')); await sleep(300); ok(`${L0} a site that listens in never hears the bar's token`, !(await p.evaluate(({ c, b }) => window.nosy.some((x) => String(x).includes(c) || String(x).includes(b)), { c: CMD, b: Buffer.from(CMD).toString('base64url').slice(0, 6) })));
  // the bar's panels
  await go(HOME); await p.keyboard.press('Control+f'); const f = B.locator('.find'); await f.locator('input').fill('harbour'); ok(`${L0} find in page: two`, /2|٢/.test(await f.innerText()) && !!(await until(() => p.evaluate(() => CSS.highlights.get('kt-find')?.size === 2)))); await shot('find'); await p.keyboard.press('Escape'); ok(`${L0} … closed by Esc, its light gone`, !(await f.isVisible()) && (await p.evaluate(() => !CSS.highlights.get('kt-find'))));
  await press(B.getByRole('button', { name: W.tabsN.replace('{n}', String(sh.st.tabs.length + 1)), exact: true })); const panel = B.locator('.p:not(.ask)'); await panel.waitFor(); ok(`${L0} the tabs`, (await panel.locator('.r').count()) === sh.st.tabs.length + 1); await shot('tabs'); await p.keyboard.press('Escape');
  await press(B.locator('form:not(.find) button.m')); await panel.waitFor(); await shot('menu'); await p.keyboard.press('Escape'); await press(B.getByRole('button', { name: W.siteSheet, exact: true })); await panel.waitFor(); await shot('site'); await press(panel.getByText(W.ruleBlock, { exact: true })); ok(`${L0} behind the address: this site's choice`, !!(await until(() => sh.st.rules['film.example'] === 'block'))); await p.mouse.click(1200, 200); ok(`${L0} a click on the page closes it`, !(await panel.isVisible()));
  ok(`${L0} no page errors`, !errors.length, errors); await ctx.close();
}

(async () => {
  if (want('rules')) rules();
  if (!want('app') && !want('page')) return;
  const s = serve(); await new Promise((r) => s.listen(0, r)); const br = await chromium.launch(); const dress = {};
  for (const lang of ['en', 'ar']) { dress[lang] = await app(br, s.address().port, lang, true); if (want('app')) await app(br, s.address().port, lang, false); }
  if (want('page')) for (const lang of ['en', 'ar']) await page(br, lang, dress[lang]);
  await br.close(); s.close();
})().catch((e) => { ok('no exception', false, String(e.stack || e)); }).finally(() => { console.log(`browseguard: ${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0); });
