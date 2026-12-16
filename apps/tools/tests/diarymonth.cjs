// node tests/diarymonth.cjs: the Diary's month calendar on a phone. Its arithmetic alone (src/anime/monthGrid.ts, no
// browser): months moved across year ends both ways, the week's first day per language (Saturday in Arabic, Sunday
// otherwise), months laid out as whole weeks with the 1st under its weekday (leap Februaries too); then the page at
// 390x844 in English and Arabic against a made-up AniList: seven columns of cells at least 44 px, the week's first
// column, the digits, today marked, the arrows (no month after this one), a swipe, and a tap on a day listing that
// day's shows below. Every request to a real address is answered here or refused.
const esbuild = require('esbuild'); const path = require('node:path'); const http = require('node:http'); const fs = require('node:fs');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/anime/monthGrid.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const G = m.exports;

/* ---------- the arithmetic ---------- */
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
ok('December + 1 is January of the next year', eq(G.shiftMonth(2026, 11, 1), { y: 2027, m: 0 }), G.shiftMonth(2026, 11, 1));
ok('January − 1 is December of the year before', eq(G.shiftMonth(2027, 0, -1), { y: 2026, m: 11 }), G.shiftMonth(2027, 0, -1));
ok('− 25 months crosses three year ends', eq(G.shiftMonth(2026, 1, -25), { y: 2024, m: 0 }), G.shiftMonth(2026, 1, -25));
ok('+ 0 keeps the month', eq(G.shiftMonth(2026, 5, 0), { y: 2026, m: 5 }));
ok('+ 13 from November', eq(G.shiftMonth(2026, 10, 13), { y: 2027, m: 11 }), G.shiftMonth(2026, 10, 13));
ok('week starts: Arabic Saturday, the rest Sunday', G.weekStartFor('ar') === 6 && ['en', 'ja', 'ko', 'zh'].every((l) => G.weekStartFor(l) === 0));
ok('weekday order from Saturday', eq(G.weekdayOrder(6), [6, 0, 1, 2, 3, 4, 5]));
const check = (y, mo, ws) => {
  const c = G.monthCells(y, mo, ws); const first = c.findIndex(Boolean); const days = c.filter(Boolean); const n = new Date(y, mo + 1, 0).getDate();
  return c.length % 7 === 0 && days.length === n && days[0] === G.dayKey(y, mo, 1) && days[n - 1] === G.dayKey(y, mo, n) && G.weekdayOrder(ws)[first % 7] === new Date(y, mo, 1).getDay() && first < 7 && c.length - c.lastIndexOf(days[n - 1]) <= 7;
};
let all = true; for (let y = 2023; y <= 2028; y++) for (let mo = 0; mo < 12; mo++) for (const ws of [0, 6]) if (!check(y, mo, ws)) { all = false; ok(`month ${y}-${mo + 1} from weekday ${ws}`, false); }
ok('every month 2023–2028: whole weeks, the 1st under its weekday, every day once (both week starts)', all);
// (1 Jan 2027 is a Friday: five blanks from Sunday, six from Saturday.)
ok('January 2027 from Sunday: five blanks', G.monthCells(2027, 0, 0).findIndex(Boolean) === 5);
ok('January 2027 from Saturday: six blanks', G.monthCells(2027, 0, 6).findIndex(Boolean) === 6);
ok('February 2028 (leap) has 29 days', G.monthCells(2028, 1, 0).filter(Boolean).length === 29 && G.monthCells(2027, 1, 0).filter(Boolean).length === 28);
ok('a month starting on the week start has no blank', G.monthCells(2026, 1, 0)[0] === '2026-02-01'); // (1 Feb 2026: a Sunday)
ok('levels: 0, 1, 2–3, 4–7, 8+', [0, 1, 2, 3, 4, 7, 8, 30].map(G.level).join('') === '01223344');

/* ---------- the page ---------- */
const DIST = path.join(__dirname, '..', 'dist');
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no build (npm run build first)'); process.exit(1); }
const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const now = new Date(); const at = (dAgo, hr = 20) => { const d = new Date(now); d.setDate(d.getDate() - dAgo); d.setHours(hr, 0, 0, 0); return Math.floor(d / 1000); };
const keyOf = (dAgo) => { const d = new Date(now); d.setDate(d.getDate() - dAgo); return G.dayKey(d.getFullYear(), d.getMonth(), d.getDate()); };
const media = (id, title) => ({ id, title: { userPreferred: title }, coverImage: { medium: '' }, duration: 24, genres: ['Drama'], studios: { nodes: [{ name: 'Made-up Studio' }] } });
// Today: two episodes of Show A. Two days ago: Show B. 40 days ago (last month or the one before): Show C.
const acts = [{ createdAt: at(0), progress: '3 - 4', status: 'watched episode', media: media(201, 'Show A') }, { createdAt: at(2), progress: '7', status: 'watched episode', media: media(202, 'Show B') }, { createdAt: at(40), progress: '1', status: 'watched episode', media: media(203, 'Show C') }];
const web = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/graphql') { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => { let q = {}; try { q = JSON.parse(Buffer.concat(b).toString()); } catch { /* none */ } const data = /activities\(/.test(q.query || '') ? { Page: { pageInfo: { hasNextPage: false }, activities: acts } } : /MediaListCollection/.test(q.query || '') ? { MediaListCollection: { lists: [] } } : {}; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data })); }); return; }
  let p = decodeURIComponent(u); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(0);
(async () => {
  const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  // (AniList answered by the stand-in above; any other address refused.)
  const stand = async (r) => { if (new URL(r.request().url()).host !== 'graphql.anilist.co') return r.abort('blockedbyclient').catch(() => undefined); const a = await fetch(base + 'graphql', { method: 'POST', body: r.request().postData() || '{}' }); await r.fulfill({ status: 200, contentType: 'application/json', body: await a.text() }); };
  for (const lang of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, stand);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript((lang) => { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list' })); localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.anime.diary', 'calendar'); }, lang);
    await p.goto(base + '#/anime?tab=diary');
    const shown = await p.waitForSelector('.dm-grid .dm-day[data-day]', { timeout: 20000 }).then(() => true).catch(() => false);
    ok(`${lang}: the month calendar, not the year's heatmap`, shown && !(await p.$('.heatmap')));
    if (!shown) { await ctx.close(); continue; }
    const g = await p.evaluate(() => {
      const days = [...document.querySelectorAll('.dm-day[data-day]')]; const r = days.map((d) => d.getBoundingClientRect()); const grid = document.querySelector('.dm-grid').getBoundingClientRect();
      const cols = new Set(r.map((x) => Math.round(x.left))).size; const first = days.find((d) => d.dataset.day.endsWith('-01'));
      const wd = [...document.querySelectorAll('.dm-wd')].map((x) => x.textContent); const fr = first.getBoundingClientRect(); const heads = [...document.querySelectorAll('.dm-wd')].map((x) => x.getBoundingClientRect());
      const col = heads.findIndex((hh) => Math.abs(hh.left + hh.width / 2 - (fr.left + fr.width / 2)) < 4);
      const today = document.querySelector('.dm-day.today'); const next = document.querySelector('.dm-head [data-icon="chevronRight"]');
      return { cols, minW: Math.min(...r.map((x) => x.width)), minH: Math.min(...r.map((x) => x.height)), gridW: grid.width, vw: innerWidth, wd, firstDay: first.dataset.day, col, firstText: first.querySelector('.dm-n').textContent, today: today?.dataset.day, todayCurrent: today?.getAttribute('aria-current'), nextOff: next?.disabled, dir: getComputedStyle(document.querySelector('.dm-grid')).direction, firstRight: heads[0].left > heads[6].left, title: document.querySelector('.dm-head h2').textContent };
    });
    ok(`${lang}: seven columns`, g.cols === 7, g);
    ok(`${lang}: each day at least 44 px wide and 48 px tall`, g.minW >= 44 && g.minH >= 48, g);
    ok(`${lang}: the grid fills the width`, g.gridW >= g.vw - 48, g);
    ok(`${lang}: today marked`, g.today === keyOf(0) && g.todayCurrent === 'date', g);
    ok(`${lang}: no month after this one`, g.nextOff === true, g);
    if (lang === 'ar') {
      ok('ar: the week starts on Saturday', /السبت/.test(g.wd[0]), g.wd);
      ok('ar: right to left — the first column on the right', g.dir === 'rtl' && g.firstRight, g);
      ok('ar: the day digits as the month title writes them (the digits setting)', g.firstText === (/[٠-٩]/.test(g.title) ? '١' : '1'), { first: g.firstText, title: g.title });
    } else {
      ok('en: the week starts on Sunday', /^Sun/.test(g.wd[0]), g.wd);
      ok('en: the first column on the left', g.dir === 'ltr' && !g.firstRight, g);
      ok('en: Western digits', g.firstText === '1', g.firstText);
    }
    ok(`${lang}: the 1st under its weekday`, G.weekdayOrder(G.weekStartFor(lang))[g.col] === new Date(`${g.firstDay}T12:00:00`).getDay(), g);
    // A tap on a day lists that day's shows.
    const k2 = keyOf(2);
    if (k2.slice(0, 7) !== keyOf(0).slice(0, 7)) await p.click('.dm-head [data-icon="chevronLeft"]');
    await p.tap(`.dm-day[data-day="${k2}"]`);
    const d2 = await p.evaluate((k) => ({ rows: [...document.querySelectorAll('.diary-day .sched-row .anime-title')].map((x) => x.textContent), pressed: document.querySelector(`.dm-day[data-day="${k}"]`).getAttribute('aria-pressed') }), k2);
    ok(`${lang}: a tap on a day lists its shows`, d2.rows.join() === 'Show B' && d2.pressed === 'true', d2);
    const k1 = keyOf(1);
    if (k1.slice(0, 7) === k2.slice(0, 7)) { await p.tap(`.dm-day[data-day="${k1}"]`); const t1 = await p.evaluate(() => ({ rows: document.querySelectorAll('.diary-day .sched-row').length, empty: !!document.querySelector('.diary-day .empty') })); ok(`${lang}: a day with nothing says so`, t1.rows === 0 && t1.empty, t1); }
    // Arrows and swipe: back a month, forward again.
    await p.goto(base + '#/'); await p.goto(base + '#/anime?tab=diary'); await p.waitForSelector('.dm-grid .dm-day[data-day]');
    const title0 = await p.textContent('.dm-head h2');
    await p.click('.dm-head [data-icon="chevronLeft"]'); const title1 = await p.textContent('.dm-head h2');
    const prev = G.shiftMonth(now.getFullYear(), now.getMonth(), -1); const firstKey = await p.$eval('.dm-day[data-day]', (e) => e.dataset.day);
    ok(`${lang}: ‹ shows the month before`, title1 !== title0 && firstKey === G.dayKey(prev.y, prev.m, 1), { title0, title1, firstKey });
    const swipe = async (dx) => { const b = await p.$eval('.dm-grid', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); const cdp = await ctx.newCDPSession(p); const pt = (x) => [{ x, y: b.y, id: 1 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(b.x) }); for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(b.x + (dx * i) / 5) }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(150); };
    // (Toward the reading's end is the next month: leftward in English, rightward in Arabic.)
    await swipe(lang === 'ar' ? 140 : -140); ok(`${lang}: a swipe toward the reading's end goes to the next month`, (await p.textContent('.dm-head h2')) === title0);
    await swipe(lang === 'ar' ? -140 : 140); ok(`${lang}: a swipe back goes to the month before`, (await p.textContent('.dm-head h2')) === title1);
    // The month of «40 days ago» lists Show C on its day.
    await p.goto(base + '#/'); await p.goto(base + '#/anime?tab=diary'); await p.waitForSelector('.dm-grid .dm-day[data-day]');
    const k40 = keyOf(40); for (let i = 0; i < 3 && !(await p.$(`.dm-day[data-day="${k40}"]`)); i++) await p.click('.dm-head [data-icon="chevronLeft"]');
    const lvl = await p.$eval(`.dm-day[data-day="${k40}"]`, (e) => e.className); await p.tap(`.dm-day[data-day="${k40}"]`);
    ok(`${lang}: an earlier month's day marked and listed`, /\bl1\b/.test(lvl) && (await p.$$eval('.diary-day .sched-row .anime-title', (x) => x.map((y) => y.textContent).join())) === 'Show C', lvl);
    ok(`${lang}: no page errors`, errs.length === 0, errs);
    await ctx.close();
  }
  // The PC keeps its year.
  { const ctx = await br.newContext({ viewport: { width: 1258, height: 976 } }); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, stand); const p = await ctx.newPage();
    await p.addInitScript(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list' })); localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.anime.diary', 'calendar'); localStorage.setItem('kt.pc.starter', '1'); });
    await p.goto(base + '#/anime?tab=diary'); const hm = await p.waitForSelector('.diary .heatmap', { timeout: 20000 }).then(() => true).catch(() => false);
    ok('a wide window keeps the year heatmap', hm && !(await p.$('.dm-grid'))); await ctx.close(); }
  await br.close(); web.close();
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
