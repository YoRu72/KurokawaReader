// node tests/browsernav.cjs : getting around in the app's own browser.
//  1. rules — the pure part, one set of data for the phone and the computer: what is found for the words typed
//     (data/navsuggest.tsv), bookmarks, history, the tabs closed (data/navbook.json), Back over pages nobody touched, the
//     bars that slide, the pull: KtBrowserNav.java and KtBrowserBook.java by native/NavT.java (javac, org.json's jar),
//     browsenav.rs by its own tests (rustc); each skipped where its compiler is missing. The search engines: the same list
//     in the phone, the computer and the app's page.
//  2. page — the computer's bar (browsebar.js with browsehome.js) in made-up pages, a stand-in for browser.rs answering:
//     the start page, its tiles dragged; what is typed; tabs, those closed; the pages behind Back held; bookmarks in
//     folders, the history by day; the site's sheet; the bar sliding away; the keys and the mouse's buttons; how each page
//     tells it came; a site that allows no inline style. 1440x900; en dark, ar light.
//  3. app — the browser among the places of the bar, its card in Settings, a link shared from another app.
// Env: WALK_ONLY=rules,page,app  WALK_SHOTS=<dir>  WALK_LOOKS=en-dark,en-light,ar-dark,ar-light
'use strict';
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const bar = require('./browsebar-lib.cjs');
const ROOT = path.join(__dirname, '..'); const DIST = path.join(ROOT, 'dist'); const RS = path.join(ROOT, 'desktop-tauri', 'src-tauri', 'src'); const JAVA = path.join(ROOT, 'native', 'android');
const SHOTS = process.env.WALK_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'kt-browsernav-')); fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = process.env.WALK_ONLY ? process.env.WALK_ONLY.split(',') : null; const want = (c) => !ONLY || ONLY.includes(c);
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(40); } };
const has = (c) => { try { execFileSync(c, ['-version'], { stdio: 'ignore' }); return true; } catch (e) { return e.code !== 'ENOENT'; } };

// ---- 1. the rules
function rules() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-nav-')); const data = (f) => path.join(__dirname, 'data', f);
  if (!has('javac')) console.log('skip the phone\'s (no javac)');
  else try {
    const jar = execFileSync('sh', [path.join(__dirname, 'native', 'jsonjar.sh')], { encoding: 'utf8' }).trim().split('\n').pop();
    execFileSync('javac', ['-nowarn', '-encoding', 'UTF-8', '-cp', jar, '-d', tmp, ...['KtWebRules', 'KtBrowserNav', 'KtBrowserBook'].map((f) => path.join(JAVA, `${f}.java`)), path.join(__dirname, 'native', 'NavT.java')], { stdio: 'pipe' });
    const out = execFileSync('java', ['-Dfile.encoding=UTF-8', '-cp', tmp + path.delimiter + jar, 'app.kurokawa.tools.NavT', data('navsuggest.tsv'), data('navbook.json')], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const bad = out.filter((l) => !l.startsWith('ok')); ok(`[rules] the phone's: ${out.length} checks`, !bad.length && out.length > 30, bad);
  } catch (e) { ok('[rules] the phone\'s', false, String(e.stderr || e).slice(0, 400)); }
  if (!has('rustc')) console.log('skip the computer\'s (no rustc)');
  else try { const bin = path.join(tmp, 'nav'); execFileSync('rustc', ['--edition', '2021', '--test', path.join(RS, 'browsenav.rs'), '-o', bin], { stdio: 'pipe' }); ok('[rules] the computer\'s: the same data', /test result: ok/.test(execFileSync(bin, [], { encoding: 'utf8' }))); }
  catch (e) { ok('[rules] the computer\'s: the same data', false, String(e.stdout || '') + String(e.stderr || e).slice(0, 400)); }
  const pairs = (s) => [...s.matchAll(/["']([a-z.]+)["'][,:] ["'](https:\/\/[^"']+=)["']/g)].map((m) => m[1] + ' ' + m[2]).join('\n');
  const [j, r, t] = [path.join(JAVA, 'KtBrowserBook.java'), path.join(RS, 'browserstore.rs'), path.join(ROOT, 'src', 'browserData.ts')].map((f) => pairs(fs.readFileSync(f, 'utf8'))); ok('[rules] the same search engines on the phone, the computer and in Settings', j.split('\n').length === 6 && j === r && r === t, [j, r, t]);
}

// ---- 2. the computer's bar in a page
const N = 'n0nce', CMD = 'cmdtok', K = '__kt' + N; const DAY = 86400000;
const LOOK = { dark: { dark: true, bg: '#0e1416', fg: '#dee3e5', box: '#1a2123', high: '#2f3638', muted: '#bfc8ca', accent: '#82d3e0', onAccent: '#00363d', error: '#ffb4ab' }, light: { dark: false, bg: '#f5fafb', fg: '#171d1e', box: '#e9eff0', high: '#dee3e5', muted: '#3f484a', accent: '#006874', onAccent: '#ffffff', error: '#ba1a1a' } };
const NAMES = { en: ['Film library', 'Chapter 12: The Quiet Harbour', 'Harbour map', 'News today', 'A thread about old harbours and the ships that still call there', 'Films', 'Study', 'harbour'], ar: ['مكتبة الأفلام', 'الفصل 12: الميناء الهادئ', 'خريطة الميناء', 'أخبار اليوم', 'موضوع طويل عن الموانئ القديمة والسفن التي ما زالت ترسو فيها كل عام', 'الأفلام', 'الدراسة', 'الميناء'] };
const URLS = ['https://film.example/', 'https://reader.example/book/12', 'https://maps.example/harbour', 'https://news.example/today', 'https://forum.example/t/12'];
/** A stand-in for browser.rs: the tabs, the book, what is found, told to the bar in the shapes it is told in there. */
function house(lang, run, page) {
  const nm = NAMES[lang]; const H = { tabs: [], marks: [], folders: [], hist: [], closed: [], rule: 'ask', prefs: {}, cookies: 3, clip: '', got: [], snack: null, steps: [], ids: 9, active: 't0', left: '', back: true, fwd: false };
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }; const under = (u, t) => { const h = host(u); return t ? h : u.replace(/^https?:\/\/(www\.)?/, '').slice(h.length).replace(/^\/$/, ''); };
  const shown = (x, i) => ({ url: x.url, name: x.title || host(x.url), title: x.title, under: under(x.url, x.title), site: host(x.url).split('.').slice(-2).join('.'), folder: x.folder || undefined, at: x.at ?? i }); const tab = (x) => ({ id: x.id, url: x.url, name: x.title || host(x.url), under: under(x.url, x.title), start: x.url === 'about:blank', private: !!x.priv, active: x.id === H.active });
  const home = () => { const p = H.tabs.find((x) => x.id === H.active)?.priv; if (p) return { private: true, folders: H.folders, marks: H.marks.filter((x) => !x.folder).map(shown), next: null }; const o = H.tabs.filter((x) => !x.priv && x.id !== H.active && x.url !== 'about:blank'); const seen = new Set(); return { private: false, folders: H.folders, marks: H.marks.filter((x) => !x.folder).map(shown), next: null, open: o.slice(0, 4).map(tab), tabs: o.length, last: H.hist.filter((x) => !seen.has(host(x.url)) && seen.add(host(x.url))).slice(0, 5).map(shown) }; };
  H.state = (more) => { const start = page() === 'about:blank'; const o = { op: 'state', tabs: H.tabs.map(tab), site: start ? '' : host(page()).split('.').slice(-2).join('.'), rule: H.rule, marked: H.marks.some((x) => x.url === page()), adblock: true, dropped: start ? 0 : 2, drops: [['open', 'https://ads.example/x'], ['leave', 'https://track.example/r?id=88213&next=https%3A%2F%2Fstore.example%2Foffer']], private: !!H.tabs.find((x) => x.id === H.active)?.priv, back: H.back, fwd: H.fwd, prefs: H.prefs, engine: 'https://duckduckgo.com/?q=', engineName: 'duckduckgo.com', home: start ? home() : null, closed: H.closed.map(shown), ...more }; if (H.snack) o.snack = H.snack; return run(o); };
  const offer = (word, en, act, actEn, go, n) => { H.snack = { id: 's' + H.ids++, word, en, act, actEn, do: go, ...(n ? { n } : {}) }; return H.state(); };
  const lists = (m = {}) => { const q = (m.q || '').toLowerCase(); const l = H.hist.filter((x) => (x.title + x.url).toLowerCase().includes(q)); return run({ op: 'state', bookmarks: H.marks.map(shown), folders: H.folders, history: l.slice(0, m.n || 200).map(shown), more: l.length > (m.n || 200) }); };
  const close = (id) => { const i = H.tabs.findIndex((x) => x.id === id); if (i < 0) return; const [x] = H.tabs.splice(i, 1); if (!x.priv) H.closed.unshift({ ...x, i }); if (H.active === id) H.active = H.tabs[Math.max(0, i - 1)]?.id; };
  const say = (word, en) => run({ op: 'say', word, en }); H.lists = lists;
  H.cmd = (m) => {
    H.got.push(m); const at = (u) => H.marks.find((x) => x.url === u);
    switch (m.act) {
      case 'go': return run({ op: 'go', url: m.url });
      case 'came': case 'touch': return m.act === 'came' ? H.state() : undefined;
      case 'suggest': { const q = m.q.toLowerCase(); const fit = (x) => (x.title + ' ' + x.url).toLowerCase().includes(q); const l = q ? [...H.tabs.filter((x) => x.id !== H.active && fit(x)).map((x) => ({ kind: 'tab', ...tab(x) })), ...H.marks.filter(fit).map((x) => ({ kind: 'mark', id: '', ...shown(x) })), ...H.hist.filter((x) => fit(x) && !at(x.url)).slice(0, 3).map((x) => ({ kind: 'seen', id: '', ...shown(x) }))] : H.hist.slice(1, 4).map((x) => ({ kind: 'seen', id: '', ...shown(x) })); return run({ op: 'found', q: m.q, list: l.slice(0, 7) }); }
      case 'paste': return run({ op: 'paste', text: H.clip });
      case 'steps': return run({ op: 'steps', back: m.back, list: H.steps });
      case 'tab': H.tabs.push({ id: 't' + H.ids++, url: m.url, title: '' }); return m.behind ? offer('openedTab', 'Opened in a new tab', 'goTo', 'Go to it', { act: 'show', id: H.tabs.at(-1).id }) : H.state();
      case 'close': close(m.id || H.active); return offer('tabClosed', 'Tab closed', 'undo', 'Undo', { act: 'reopen' });
      case 'closeMany': { const l = H.tabs.filter((x) => !(m.keep && x.id === H.active)).map((x) => x.id); l.reverse().forEach(close); return offer('tabsClosed', 'Tabs closed: {n}', 'undo', 'Undo', { act: 'reopen', n: l.length }, l.length); }
      case 'reopen': for (let n = m.n || 1; n--;) { const [x] = H.closed.splice(m.i || 0, 1); if (x) H.tabs.splice(x.i ?? H.tabs.length, 0, x); } H.snack = null; return H.state();
      case 'clearClosed': H.closed = []; return H.state();
      case 'moveTab': { const i = H.tabs.findIndex((x) => x.id === m.id); const [x] = H.tabs.splice(i, 1); const to = H.tabs.findIndex((y) => y.id === m.before); H.tabs.splice(to < 0 ? H.tabs.length : to, 0, x); return H.state(); }
      case 'mark': if (m.on) H.marks.unshift({ url: page(), title: nm[0] }); else H.marks = H.marks.filter((x) => x.url !== page()); say(m.on ? 'marked' : 'removed', 'ok'); return H.state();
      case 'unmark': { const x = at(m.url); H.marks = H.marks.filter((y) => y !== x); lists(); return offer('removed', 'Removed', 'undo', 'Undo', { act: 'putMark', ...x }); }
      case 'moveMark': { const x = at(m.url); H.marks = H.marks.filter((y) => y !== x); if (m.folder !== undefined) { x.folder = m.folder; H.marks.push(x); } else { const to = H.marks.findIndex((y) => y.url === m.before); H.marks.splice(to < 0 ? H.marks.length : to, 0, x); } lists(); return H.state(); }
      case 'editMark': Object.assign(at(m.url), { url: m.to, title: m.title, folder: m.folder }); if (m.folder && !H.folders.includes(m.folder)) H.folders.push(m.folder); lists(); return H.state();
      case 'addFolder': H.folders.push(m.name); lists(); return H.state();
      case 'forget': H.gone = H.hist; H.hist = H.hist.filter((x) => x.url !== m.url); lists(); return offer('removed', 'Removed', 'undo', 'Undo', { act: 'historyBack' });
      case 'clearHistory': H.gone = H.hist; H.hist = []; lists(); return offer('cleared', 'Cleared', 'undo', 'Undo', { act: 'historyBack' });
      case 'historyBack': H.hist = H.gone; H.snack = null; lists(); return H.state();
      case 'forgetSite': H.hist = H.hist.filter((x) => !host(x.url).endsWith(m.site)); return lists();
      case 'lists': return lists(m);
      case 'site': return run({ op: 'state', cookies: H.cookies });
      case 'clearCookies': H.cookies = 0; return say('cleared', 'Cleared');
      case 'rule': H.rule = m.rule; return H.state();
      case 'pref': H.prefs[m.key] = m.value; return H.state();
      default: return undefined;
    }
  };
  /** Somebody's browser after a week of use. */
  H.used = () => {
    H.tabs = [{ id: 't0', url: page(), title: '' }, ...[1, 2, 4].map((i) => ({ id: 't' + i, url: URLS[i], title: nm[i] })), { id: 't5', url: 'https://plain.example/a/b', title: '' }]; H.folders = [nm[5], nm[6]];
    H.marks = [...URLS.map((url, i) => ({ url, title: nm[i] })), { url: 'https://plain.example/', title: '' }, { url: 'https://film.example/42', title: `${nm[0]} 42`, folder: nm[5] }];
    H.hist = []; for (let i = 0; i < 300; i++) H.hist.push({ url: i < 5 ? URLS[i] : `${URLS[i % 5].replace(/\/$/, '')}/p${i}`, title: i === 7 ? '' : nm[i % 5], at: Date.now() - (i < 8 ? i * 60000 : DAY * (i >> 4) + 3600000) }); H.closed = [{ id: 'c1', url: URLS[3], title: nm[3], i: 1 }];
  };
  return H;
}
const LONG = Array.from({ length: 60 }, (_, i) => `<p>Line ${i + 1}: the boats come in at dusk and the harbour lights go on one by one.</p>`).join('');
const PAGES = { 'https://film.example/': `<title>Film library</title><h1>Film library</h1><p><a id=in href="/two">Next page</a> <a id=mid href="https://film.example/three">Third page</a> <button id=push onclick="history.pushState(0,'','/pushed')">push</button> <button id=act onclick="window.act=navigator.userActivation.isActive">act</button></p>${LONG}`, 'https://film.example/two': '<title>Two</title><p>two</p>', 'https://film.example/hop': '<title>Hop</title><script>setTimeout(function(){location.href="https://film.example/two"},150)</script>', 'https://strict.example/': '<title>Strict</title><h1>Strict</h1>' + LONG };
async function pageWalk(br, lang, look, words) {
  const L0 = `[page ${lang} ${look}]`; const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: look }); const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); const cdp = await ctx.newCDPSession(p); const W = words, nm = NAMES[lang];
  await ctx.route('**/*', (r) => { const u = r.request().url(); return r.fulfill({ contentType: 'text/html; charset=utf-8', headers: /strict/.test(u) ? { 'content-security-policy': "default-src 'none'; style-src 'self'" } : {}, body: `<!doctype html><meta charset=utf-8>${/strict/.test(u) ? '' : '<style>body{font:17px/1.6 system-ui;margin:56px 80px;background:#fafafa;color:#222}a,button{margin-inline-end:14px}</style>'}${PAGES[u] ?? `<title>Elsewhere</title><p>${new URL(u).hostname}</p>`}` }); });
  const H = house(lang, (o) => cdp.send('Runtime.evaluate', { expression: `window[${JSON.stringify(K)}].run(${JSON.stringify(CMD)},${JSON.stringify(o)})`, userGesture: false }).catch(() => undefined), () => p.url());
  await ctx.route('https://kr-lane.invalid/**', async (r) => { const u = new URL(r.request().url()), [, n, rid, part] = u.pathname.split('/'); await r.abort('aborted'); if (n !== N) return; const head = JSON.parse(Buffer.from(u.search.slice(1), 'base64url').toString('utf8')); await cdp.send('Runtime.evaluate', { expression: `window[${JSON.stringify(K)}].ack(${JSON.stringify(rid + '/' + part)})` }).catch(() => undefined); if (rid[0] === 'c' && head.k === CMD) void H.cmd(head); if (rid[0] === 't') void H.state(); });
  await ctx.addInitScript(bar.initScript(K, N, 90000, CMD, { words: W, look: { ...LOOK[look], rtl: lang === 'ar' }, popups: true }).replace("[{mode:'closed'}]", "[{mode:'open'}]"));
  const B = p.locator('kt-browser-bar'); const f = B.locator('form:not(.find)'), fld = f.locator('.fld input'), panel = B.locator('.p:not(.ask)'), st = B.locator('.st'), say = B.locator('.say'); const btn = (t) => B.getByRole('button', { name: t, exact: true });
  const shot = async (n) => { await sleep(220); await p.screenshot({ path: path.join(SHOTS, `pc-${lang}-${look}-${n}.png`) }); }; const last = (act) => H.got.filter((m) => m.act === act).at(-1); const go = async (u) => { await p.goto(u, { waitUntil: 'commit' }); await f.waitFor(); await until(() => p.evaluate(() => document.readyState !== 'loading')); await sleep(300); };
  const rows = () => panel.locator('.r').allInnerTexts(); const seen = (l) => until(() => l.isVisible());

  const drag = async (a, b, off = 0) => { const x = await a.boundingBox(), y = await b.boundingBox(); await p.mouse.move(x.x + x.width / 2, x.y + x.height / 2); await p.mouse.down(); await p.mouse.move(x.x + x.width / 2 + 9, x.y + x.height / 2, { steps: 2 }); await p.mouse.move(y.x + y.width / 2 + off, y.y + y.height / 2, { steps: 6 }); await p.mouse.up(); await sleep(250); };
  // (Each part by itself: one that breaks off is told, and the next begins on a page, a week of use behind it.)
  const part = async (name, f) => { try { await f(); } catch (e) { ok(`${L0} ${name}`, false, String(e.message || e).slice(0, 400)); await p.screenshot({ path: path.join(SHOTS, `broke-${lang}-${look}-${name.replace(/\W+/g, '-')}.png`) }).catch(() => undefined); H.active = 't0'; H.back = H.fwd = true; H.prefs = {}; H.snack = null; H.used(); await go(URLS[0]).catch(() => undefined); await H.state(); } };

  await part('the start page', async () => {
    H.tabs = [{ id: 't0', url: 'about:blank', title: '' }]; H.back = false; await go('about:blank'); await seen(st); ok(`${L0} a new browser: the address field and one line, nothing fetched`, (await st.innerText()).trim() === W.startEmpty, await st.innerText()); ok(`${L0} … the field is ready to type in`, !!(await until(() => fld.evaluate((e) => e.getRootNode().activeElement === e)))); await shot('01-first');
    H.used(); await H.state(); await seen(st.locator('.t').first()); const tiles = st.locator('.t'); ok(`${L0} the tabs to go on with, bookmarks as tiles with their folders, the last sites`, (await tiles.count()) === 8 && (await st.innerText()).includes(W.goOn) && (await st.innerText()).includes(W.lastSites), await st.innerText()); await shot('02-start');
    ok(`${L0} a bookmark without a title: its site, never the address twice`, (await tiles.last().locator('span').innerText()).trim() === 'plain.example'); const wide = await B.locator('.k').evaluate((k) => k.scrollWidth - k.clientWidth); ok(`${L0} no sideways scroll`, wide <= 0, wide);
    await drag(tiles.nth(2), tiles.nth(4)); ok(`${L0} a tile dragged past another: moved there, not opened`, last('moveMark')?.url === URLS[0] && last('moveMark').before === URLS[3] && p.url() === 'about:blank', last('moveMark')); await drag(tiles.nth(5), tiles.nth(0)); ok(`${L0} … onto a folder: in it`, last('moveMark').url === URLS[3] && last('moveMark').folder === nm[5], last('moveMark')); H.used(); await H.state();
    await tiles.nth(2).click({ button: 'right' }); await seen(panel); ok(`${L0} the other button on a tile: its name, address, folder`, (await panel.locator('input').nth(0).inputValue()) === nm[0] && (await panel.locator('input').nth(1).inputValue()) === URLS[0] && (await panel.locator('input').nth(1).evaluate((e) => getComputedStyle(e).direction)) === 'ltr'); await panel.locator('.ch button').nth(1).click(); await shot('03-edit'); await btn(W.save).click(); ok(`${L0} … saved in the folder chosen`, !!(await until(() => last('editMark')?.folder === nm[5])), last('editMark')); H.used(); await H.state(); await p.keyboard.press('Escape');
  });
  await part('typed', async () => {
    await p.keyboard.press('Control+l'); await fld.fill(nm[7]); await until(async () => (await panel.locator('.r').count()) > 3); ok(`${L0} what is typed: the open tab first, bookmarks, history, the search last`, (await rows())[0].includes(W.goToTab) && (await rows()).at(-1).includes(nm[7]) && (await rows()).at(-1).includes('duckduckgo.com'), await rows()); await shot('04-typed');
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); ok(`${L0} «Go to that tab» by the keys; the start page it came from is not left behind`, !!(await until(() => last('show')?.id === 't1' && last('show').leave === true)), last('show'));
    await fld.fill(nm[7]); await until(async () => (await panel.locator('.r').count()) > 3); await panel.getByRole('button', { name: W.intoField, exact: true }).first().click(); ok(`${L0} the arrow puts it in the field`, /^https:/.test(await fld.inputValue()), await fld.inputValue()); await fld.fill('film.example'); await until(async () => (await rows()).some((x) => x.includes('film.example') && !x.includes('duckduckgo'))); await p.keyboard.press('Enter'); ok(`${L0} an address typed: there`, !!(await until(() => p.url() === URLS[0])), p.url()); await f.waitFor(); await until(() => last('came')?.url === URLS[0]);
    H.back = true; H.fwd = true; H.used(); await H.state(); await sleep(200); ok(`${L0} on a page: the start page gone, the address in the field`, !(await st.isVisible()) && (await fld.inputValue()) === URLS[0], await fld.inputValue()); await shot('05-page');
    H.clip = 'maps.example/harbour'; await fld.click(); await seen(panel); ok(`${L0} a tap on the address marks all of it, «Paste and go» offered; nothing read yet`, (await until(async () => (await fld.evaluate((e) => e.selectionEnd - e.selectionStart)) === URLS[0].length)) && (await rows())[0] === W.pasteGo && !last('paste'), await rows()); await shot('06-field'); await panel.locator('.r').first().click(); ok(`${L0} … and there`, !!(await until(() => p.url() === URLS[2])), p.url()); await go(URLS[0]);
  });
  await part('the tabs', async () => {
    await btn(W.tabsN.replace('{n}', '5')).click(); await seen(panel); ok(`${L0} the tabs: the one in use marked`, (await panel.locator('.r').count()) === 5 && (await panel.locator('.r.cur').count()) === 1); await shot('07-tabs');
    await panel.getByRole('button', { name: W.closeTab, exact: true }).nth(1).click(); await seen(say); ok(`${L0} closed by ×, with a way back`, (await say.innerText()).includes(W.tabClosed) && H.tabs.length === 4, await say.innerText()); await shot('08-closed'); await say.getByText(W.undo).click(); ok(`${L0} … back in its place`, !!(await until(() => H.tabs.length === 5 && H.tabs[1].id === 't1'))); if (!(await panel.isVisible())) await btn(W.tabsN.replace('{n}', '5')).click();
    await until(async () => (await panel.locator('.r').count()) === 5); await drag(panel.locator('.r').nth(3), panel.locator('.r').nth(1), -60); ok(`${L0} a tab dragged to another place`, last('moveTab')?.id === 't4' && last('moveTab').before === 't1', last('moveTab')); await panel.locator('.r').nth(2).click({ button: 'middle' }); ok(`${L0} the middle button closes one`, !!(await until(() => H.tabs.length === 4)));
    await panel.getByText(W.closeOthers, { exact: true }).click(); await seen(say); ok(`${L0} the others closed: how many, and back`, (await say.innerText()).includes(W.tabsClosed.replace('{n}', '3')) && H.tabs.length === 1, await say.innerText()); await say.getByText(W.undo).click(); await until(() => H.tabs.length === 4); await btn(W.tabsN.replace('{n}', '4')).click(); await btn(W.closedTabs).click(); await shot('09-lately'); await panel.locator('.r').first().click(); ok(`${L0} one closed lately opened again`, !!(await until(() => last('reopen')?.i === 0)));
  });
  await part('back held', async () => {
    H.steps = [{ by: -2, url: URLS[1], name: nm[1], under: 'reader.example', start: false }, { by: -3, url: 'about:blank', name: '', under: '', start: true }]; await btn(W.back).click({ button: 'right' }); await seen(panel); ok(`${L0} Back held: the pages behind`, (await rows()).length === 2 && (await rows())[1] === W.startPage, await rows()); await shot('10-back'); await panel.locator('.r').first().click(); ok(`${L0} … to the one chosen`, !!(await until(() => last('step')?.by === -2)));
  });
  await part('bookmarks, history', async () => {
    await p.keyboard.press('Control+h'); await seen(panel); await until(async () => (await panel.locator('.r').count()) >= 200); const days = await panel.locator('.h').allInnerTexts(); ok(`${L0} the history by day`, days[0] === W.today && days.length > 3 && new Set(days).size === days.length, days.slice(0, 4)); await shot('11-history'); await panel.evaluate((e) => e.scrollTo(0, e.scrollHeight)); ok(`${L0} … more of it as it is scrolled`, !!(await until(async () => (await panel.locator('.r').count()) === 300)));
    await panel.locator('input').fill(nm[2]); await until(async () => (await panel.locator('.r').count()) === 60); ok(`${L0} … searched, the words still in the field`, (await panel.locator('input').inputValue()) === nm[2]); await panel.getByRole('button', { name: W.remove, exact: true }).first().click(); await until(async () => (await rows()).length === 2); await shot('12-entry'); await panel.locator('.r').nth(1).click(); ok(`${L0} … a whole site taken out of it`, !!(await until(() => last('forgetSite')?.site === 'maps.example' && !H.hist.some((x) => /maps/.test(x.url)))));
    await p.keyboard.press('Escape'); await btn(W.menu).click(); await seen(panel); await shot('13-menu'); await panel.getByText(W.bookmarks, { exact: true }).click(); await until(async () => (await panel.locator('.r').count()) === 8); await shot('14-bookmarks'); await panel.locator('.r').first().click(); await until(async () => (await panel.locator('.r').count()) === 1); ok(`${L0} a folder opened, its bookmark in it`, (await rows())[0].includes(`${nm[0]} 42`), await rows()); await panel.getByRole('button', { name: W.back, exact: true }).click(); await until(async () => (await panel.locator('.r').count()) === 8);
    await btn(W.newFolder).click(); await panel.locator('input').fill('X & Y'); await p.keyboard.press('Enter'); ok(`${L0} a folder made`, !!(await until(() => last('addFolder')?.name === 'X & Y')) && !!(await until(async () => (await panel.locator('.r').count()) === 9))); await p.keyboard.press('Escape');
  });
  await part('cleared, and back', async () => {
    await p.keyboard.press('Control+h'); await until(async () => (await panel.locator('.r').count()) >= 200); await panel.getByText(W.clearHistory, { exact: true }).click(); await seen(say); ok(`${L0} the history cleared: said, with a way back`, !!(await until(async () => (await panel.locator('.r').count()) === 0)) && (await say.innerText()).includes(W.undo), await say.innerText()); await shot('12b-cleared');
    await say.getByText(W.undo).click(); ok(`${L0} … back in it`, !!(await until(() => last('historyBack') && H.hist.length > 200))); await p.keyboard.press('Escape');
  });
  // (What is looked for on the way: any name or address of the user's lists handed to something of the site's.)
  await part('a site that listens in', async () => {
    H.used(); H.hist.unshift({ url: 'https://secret.example/hidden', title: 'secret page', at: Date.now() }); H.marks.unshift({ url: 'https://secret.example/kept', title: 'secret mark' }); H.tabs.push({ id: 't8', url: 'https://secret.example/tab', title: 'secret tab' }); await go(URLS[0]);
    await p.evaluate(() => {
      const A = Reflect.apply, str = String, idx = String.prototype.indexOf, heard = (window.heard = []); let n = 0, busy = false;
      const look = (x, d) => { if (x === null || x === undefined || d > 3) return false; if (typeof x === 'string') return A(idx, x, ['secret']) >= 0; if (typeof x !== 'object') return false; for (const k in x) { let v; try { v = x[k]; } catch { continue; } if (typeof v !== 'function' && !(v instanceof Node) && v !== window && look(v, d + 1)) return true; } return false; };
      const told = (name, l) => { if (busy) return; busy = true; try { for (let i = 0; i < l.length; i++) if (look(l[i], 0) || (l[i] instanceof Node && A(root, l[i], []) instanceof ShadowRoot)) { heard[n++] = name; break; } } finally { busy = false; } }; const root = Node.prototype.getRootNode;
      const own = Object.getOwnPropertyDescriptor, names = Object.getOwnPropertyNames, def = Object.defineProperty; const lib = { Array: Array.prototype, String: String.prototype, RegExp: RegExp.prototype, Date: Date.prototype, Node: Node.prototype, Element: Element.prototype, HTMLElement: HTMLElement.prototype, HTMLInputElement: HTMLInputElement.prototype, Event: Event.prototype, KeyboardEvent: KeyboardEvent.prototype, MouseEvent: MouseEvent.prototype, PointerEvent: PointerEvent.prototype, EventTarget: EventTarget.prototype, Object, JSON, Reflect };
      const patch = Object.keys(lib).flatMap((t) => names(lib[t]).filter((k) => k !== 'constructor').map((k) => [t, k, own(lib[t], k)]));
      for (const [t, k, d] of patch) { if (!d.configurable) continue; const f = d.value, g = d.get, s = d.set; try { if (typeof f === 'function') def(lib[t], k, { ...d, value: function (...a) { told(t + '.' + k, [this, ...a]); return A(f, this, a); } }); else if (g) def(lib[t], k, { ...d, get: function () { told(t + '.' + k, [this]); return A(g, this, []); }, set: s && function (v) { told(t + '.' + k, [this, v]); return A(s, this, [v]); } }); } catch { /* not this one */ } }
      for (const k of ['folder', 'start', 'private', 'under', 'at', 'more', 'ask', 'drops', 'snack', 'closed', 'n', 'length', '0', 'history', 'bookmarks', 'tabs', 'toJSON']) def(Object.prototype, k, { configurable: true, get() { told('Object.prototype.' + k, [this]); return undefined; }, set(v) { told('Object.prototype.' + k + '=', [this, v]); def(this, k, { value: v, writable: true, enumerable: true, configurable: true }); } });
      window.told = told;
    });
    const by = async (k) => { await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) }); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: k, code: `Key${k.toUpperCase()}` }); };
    const val = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    await val('heard.length=0'); await by('h'); await sleep(500); await H.lists(); await H.state(); await sleep(300); const drawn = await val(`(${((h) => { const b = document.querySelector('kt-browser-bar'); return !!b && h; }).toString()})(1)`);
    const seenIn = () => cdp.send('Runtime.evaluate', { expression: `(()=>{const h=document.querySelector('kt-browser-bar');return h&&h.shadowRoot?h.shadowRoot.innerHTML.includes('secret'):null})()`, returnByValue: true }).then((r) => r.result.value);
    const one = [...new Set(await heardNow())]; ok(`${L0} the history drawn: nothing of it, nor of the bar, reached what the site replaced`, drawn && (await seenIn()) === true && !one.length, one);
    await val('heard.length=0'); await run2({ op: 'state', find: undefined }); await H.state(); const two = [...new Set(await heardNow())]; ok(`${L0} … nor of the tabs and bookmarks`, !two.length, two);
    async function heardNow() { const r = await cdp.send('Runtime.evaluate', { expression: 'heard' }); const l = await cdp.send('Runtime.getProperties', { objectId: r.result.objectId, ownProperties: true }); return l.result.filter((x) => /^\d+$/.test(x.name)).map((x) => x.value.value); }
    function run2(o) { return cdp.send('Runtime.evaluate', { expression: `window[${JSON.stringify(K)}].run(${JSON.stringify(CMD)},${JSON.stringify(o)})` }); }
    H.used(); await go(URLS[0]);
  });
  await part('the site', async () => {
    await btn(W.siteSheet).click(); await until(async () => (await panel.innerText()).includes(W.cookiesN.replace('{n}', '3'))); ok(`${L0} the site's sheet: the connection, what was stopped, its choice, its cookies`, (await panel.innerText()).includes(W.safe) && (await panel.innerText()).includes(W.blockedN.replace('{n}', '2')) && (await panel.locator('.pri').innerText()) === W.ruleAsk, await panel.innerText()); await shot('15-site'); await panel.getByText(W.cookies, { exact: true }).click(); ok(`${L0} … cleared`, !!(await until(() => H.cookies === 0)));
  });
  await part('the bar slides, stands where it is wanted', async () => {
    const gone = () => B.locator('.k').evaluate((k) => /\bgone\b/.test(k.className)); await say.waitFor({ state: 'hidden', timeout: 20000 }); await p.mouse.move(700, 400); await p.mouse.wheel(0, 500); await sleep(120); await p.mouse.wheel(0, 300); ok(`${L0} down the page: the bar goes`, !!(await until(gone, 4000))); await p.mouse.wheel(0, -60); ok(`${L0} … back at once going up`, !!(await until(async () => !(await gone()), 2000))); await p.mouse.wheel(0, 500); await until(gone, 4000); await p.keyboard.press('Control+l'); ok(`${L0} … and for the keys`, !!(await until(async () => !(await gone()), 2000))); await p.keyboard.press('Escape'); await p.evaluate(() => scrollTo(0, 0));
    await btn(W.menu).click(); await panel.getByText(W.barLow, { exact: true }).click(); await until(() => H.prefs.bottom === false); await p.keyboard.press('Escape'); const y = (await f.boundingBox()).y; ok(`${L0} the bar on top when wanted`, y < 40, y); await fld.fill(nm[7]); await until(async () => (await panel.locator('.r').count()) > 3); await shot('16-top'); await p.keyboard.press('Escape'); H.prefs = {}; await H.state();
  });
  await part("links, keys, the mouse's buttons", async () => {
    await p.click('#mid', { button: 'middle' }); await seen(say); ok(`${L0} the middle button on a link: a tab behind, «Go to it»`, last('tab').behind === true && !last('tab').own && p.url() === URLS[0] && (await say.innerText()).includes(W.goTo), await say.innerText()); await shot('17-behind'); await say.getByText(W.goTo).click(); ok(`${L0} … goes there`, !!(await until(() => last('show')?.id === H.tabs.at(-1).id)));
    await p.keyboard.press('Control+h'); await seen(panel); await panel.locator('.r').first().click({ button: 'middle' }); ok(`${L0} … on a page of the history: behind too, and told as the user's own`, !!(await until(() => last('tab').own === true && last('tab').behind === true)), last('tab')); await p.keyboard.press('Escape');
    const keys = [['Control+t', 'new'], ['Control+w', 'close'], ['Control+Shift+t', 'reopen'], ['Control+Tab', 'next'], ['Control+3', 'nth'], ['Alt+ArrowLeft', 'back'], ['Alt+ArrowRight', 'forward'], ['Control+d', 'mark']]; const missed = []; for (const [k, act] of keys) { const n = H.got.length; await p.keyboard.press(k); if (!(await until(() => H.got.slice(n).some((m) => m.act === act), 3000))) missed.push(k); } ok(`${L0} the keys: ${keys.map((x) => x[0]).join(', ')}`, !missed.length, missed);
    { const n = H.got.length; for (const b of ['back', 'forward']) await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 300, button: b, buttons: b === 'back' ? 8 : 16, clickCount: 1 }).then(() => cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 300, button: b, clickCount: 1 })); ok(`${L0} the mouse's back and forward buttons`, !!(await until(() => H.got.slice(n).some((m) => m.act === 'back') && H.got.slice(n).some((m) => m.act === 'forward'), 3000)), H.got.slice(n)); }
    await p.keyboard.press('Control+='); ok(`${L0} the text larger`, !!(await until(() => H.prefs.zoom === 110))); H.prefs = {}; await H.state();
  });
  await part('how each page came', async () => {
    await go(URLS[0]); const n0 = H.got.length; const came = () => H.got.slice(n0).filter((m) => m.act === 'came' || m.act === 'touch').map((m) => m.act === 'touch' ? 'touch' : `${m.how}${m.by || ''} ${m.url.replace('https://film.example', '')}${m.tap ? ' tapped' : ''}`); await p.click('#push'); await until(() => came().length >= 1); await p.evaluate(() => history.back()); await until(() => came().length >= 2); ok(`${L0} a state pushed after a press, back from it: told as they were`, came()[0] === 'new /pushed tapped' && came()[1] === 'moved-1 /', came());
    await go(URLS[0]); const n2 = H.got.length; await p.click('#act'); await sleep(200); ok(`${L0} a press on a page's own button is left to it: told to nobody, still counted by the page`, (await p.evaluate(() => window.act)) === true && !H.got.slice(n2).some((m) => m.act === 'touch'), H.got.slice(n2)); await p.click('#in', { delay: 90 }); ok(`${L0} … on a link that leads away: told before it goes`, !!(await until(() => H.got.slice(n2).some((m) => m.act === 'touch') && p.url().endsWith('/two'))), H.got.slice(n2));
    const n1 = H.got.length; await go('https://film.example/hop'); /* (counted from before it: it goes on within go's own wait) */ await until(() => p.url().endsWith('/two')); const c = await until(() => H.got.slice(n1).find((m) => m.act === 'came' && m.url.endsWith('/two'))); ok(`${L0} a page that went on by itself: told untouched`, c && c.tap === false && !H.got.slice(n1).some((m) => m.act === 'touch'), c);
  });
  await part("a site that allows no style of anybody's", async () => {
    await go('https://strict.example/'); await fld.click(); await seen(panel); const col = await f.evaluate((e) => getComputedStyle(e).backgroundColor), hx = LOOK[look].box.match(/\w\w/g).map((x) => parseInt(x, 16)).join(', '); ok(`${L0} a site with strict rules: the bar in its colours all the same`, col === `rgb(${hx})`, [col, hx]); await p.keyboard.press('Escape');
  });
  await part('private', async () => {
    H.active = 't0'; H.tabs = [{ id: 't0', url: 'about:blank', title: '', priv: true }]; await go('about:blank'); await seen(st); ok(`${L0} a private start page: no history, no other tabs`, (await st.innerText()).includes(W.privateHint) && !(await st.innerText()).includes(W.lastSites), await st.innerText()); await shot('18-private');
  });
  ok(`${L0} no page errors`, !errors.length, errors); await ctx.close();
}

// ---- 3. the app's page
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
const WORDS = {}; // the bar's words, as the app hands them over
async function app(br, port, lang, pc) {
  const L0 = `[app ${pc ? 'pc' : 'phone'} ${lang}]`; const ctx = await br.newContext({ viewport: pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }, deviceScaleFactor: pc ? 1 : 2, hasTouch: !pc }); const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.addInitScript(({ lang, pc }) => {
    localStorage.setItem('kr.lang', lang); const L = []; const calls = (window.__calls = []); window.__emit = (o) => L.forEach((f) => f(o)); const kept = { sites: [], adblock: true, bookmarks: [{ url: 'https://plain.example/a', title: '' }], folders: [], history: [], prefs: {} };
    const browserData = async (o) => { calls.push(['data', o]); if (o.op === 'pref') kept.prefs[o.key] = o.value; return JSON.parse(JSON.stringify(kept)); }; const browse = async (o) => { calls.push(['browse', o]); return true; };
    if (pc) window.kurokawaTools = { platform: 'desktop', available: true, os: 'win32', ready: async () => ({}), list: async () => [], add: async () => ({}), configure: async () => {}, defaultDir: async () => '/d', onTasks: (cb) => { cb([]); return () => {}; }, browse, browserData, onBrowser: (cb) => { L.push(cb); return () => {}; } };
    else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({ addListener: (ev, fn) => { if (ev === 'browser') L.push(fn); return { remove() {} }; }, list: async () => ({ tasks: [] }), browse, browserData }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
  }, { lang, pc });
  await p.goto(`http://127.0.0.1:${port}/#/downloads`); await until(() => p.evaluate(() => !!document.querySelector('[data-dest="downloads"]')), 15000); await sleep(900);
  const calls = (k) => p.evaluate((k) => window.__calls.filter((c) => c[0] === k).map((c) => c[1]), k); const tap = (l) => (pc ? l.click() : l.tap()); const shot = (n) => p.screenshot({ path: path.join(SHOTS, `app-${pc ? 'pc' : 'phone'}-${lang}-${n}.png`) }); const place = p.locator('[data-dest="browser"]');
  if (!pc) {
    ok(`${L0} the phone's bar as it was until the browser is wanted there`, (await place.count()) === 0);
    const word = (k) => new RegExp(`\\b${k}: (['"])(.*?)\\1`).exec(fs.readFileSync(path.join(ROOT, 'src', 'i18n', `${lang}.ts`), 'utf8'))[2]; await p.evaluate(() => { location.hash = '#/settings/general'; }); const open = p.locator('.row', { hasText: word('navCustomize') }).locator('button').first(); await open.scrollIntoViewIfNeeded(); await tap(open);
    const line = p.locator('.nav-custom .nav-row', { hasText: word('navBrowser') }); await line.waitFor(); const box = line.locator('input'); ok(`${L0} … offered among the places, off`, !(await box.isChecked())); await sleep(350); await shot('choose'); await box.evaluate((e) => e.click()); await sleep(300); await p.keyboard.press('Escape'); await p.locator('.nav-custom').waitFor({ state: 'detached' }); await p.evaluate(() => { location.hash = '#/downloads'; }); await sleep(700);
    // (The bar holds five at most: with more, the place waits in «≡».)
    if (!(await place.count())) { await p.click('.nav-more'); await place.waitFor(); await sleep(400); }
  }
  // (On a phone a place switched on stands in the «≡» menu, unless the bar has room for all.)
  if (!pc && !(await place.count())) { const more = p.locator('.nav-more'); if (await more.count()) { await tap(more); await p.waitForSelector('.nav-menu-sheet'); await sleep(350); } }
  ok(`${L0} the browser among the places`, !!(await until(async () => (await place.count()) === 1))); await shot('places'); const h0 = p.url(); await tap(place); const b = await until(async () => (await calls('browse'))[0]); if (pc && b) WORDS[lang] = b.words; ok(`${L0} a tap opens it over the app, which stays where it was`, b && b.url === '' && b.words.startPage && p.url() === h0, b && b.url);
  await p.evaluate(() => window.__emit({ kind: 'sites' })); const card = p.locator('#browser'); await card.locator('select').waitFor(); await sleep(400); await card.locator('select').selectOption('ecosia.org'); const low = card.locator('.switch-row input').first(); ok(`${L0} its card: the search engine, the bar's place (${pc ? 'at the bottom' : 'on top'} until chosen)`, (await low.isChecked()) === pc); await low.evaluate((e) => e.click()); await sleep(200); const d = (await calls('data')).filter((o) => o.op === 'pref'); ok(`${L0} … both kept by the browser`, d.some((o) => o.key === 'engine' && o.value === 'ecosia.org') && d.some((o) => o.key === 'bottom' && o.value === !pc), d); await card.scrollIntoViewIfNeeded(); await shot('card');
  if (!pc) {
    const share = async (t) => { const n = (await calls('browse')).length; await sleep(1300); await p.evaluate((t) => { location.hash = '#/open?u=' + encodeURIComponent(t); }, 'browse:' + t); const c = await until(async () => (await calls('browse'))[n]); return c && c.url; };
    ok(`${L0} a link shared to the browser: opened there`, (await share('Look at this: https://film.example/42?x=1')) === 'https://film.example/42?x=1'); const s = await share('quiet harbour'); ok(`${L0} words shared: searched for with the engine chosen`, s === 'https://www.ecosia.org/search?q=quiet%20harbour', s); ok(`${L0} … no sheet in the way`, (await p.locator('.add-sheet').count()) === 0);
  }
  ok(`${L0} no page errors`, !errors.length, errors); await ctx.close();
}

(async () => {
  if (want('rules')) rules();
  if (!want('app') && !want('page')) return;
  const s = serve(); await new Promise((r) => s.listen(0, r)); const br = await chromium.launch(); const one = (n, f) => f().catch((e) => ok(n, false, String(e.message || e).slice(0, 400)));
  for (const lang of ['en', 'ar']) for (const pc of want('app') ? [true, false] : [true]) await one(`[app ${pc ? 'pc' : 'phone'} ${lang}] all of it`, () => app(br, s.address().port, lang, pc));
  if (want('page')) for (const x of (process.env.WALK_LOOKS || 'en-dark,ar-light').split(',')) { const [lang, look] = x.split('-'); await one(`[page ${lang} ${look}] all of it`, () => pageWalk(br, lang, look, WORDS[lang])); }
  await br.close(); s.close();
})().catch((e) => { ok('no exception', false, String(e.stack || e)); }).finally(() => { console.log(`browsernav: ${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0); });
