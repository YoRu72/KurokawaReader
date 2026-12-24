// node tests/phonefit.cjs : three phone faults of 0.27, held fixed.
//  1. Downloads: the top bar is one row on a phone (360 and 412, en and ar) — the title on the start side, Search, Options
//     and More (48 px) on the end side; Select, the browser and Translate on screen are the first rows of More; the status
//     card is the figures, then the folder and the limiter on one line (no button-tall gap); «Add a download» clear of
//     the empty page's words. A computer (1280) keeps every button in its bar.
//  2. The profile in use shows the signed-in AniList account's picture (kept at sign-in, no request of its own) in
//     Profiles and library, Manage profiles and «Who is watching?»; another profile keeps its own glyph.
//  3. An AniList profile with 200-character titles (the made-up AniList of tests/helpers/almock.cjs; nothing leaves the
//     machine): no section is wider than the phone (360) — the page never scrolls sideways, only its tab strip does.
// Env: PHONEFIT_SHOTS=<dir> for the pictures (deviceScaleFactor 2).
const { chromium } = require('playwright'); const path = require('node:path'); const fs = require('node:fs');
const M = require('./helpers/almock.cjs');
const SHOTS = process.env.PHONEFIT_SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
// (Long titles, as AniList has them: the one the owner's recording showed, made 200 characters long.)
const LONG = 'Tsuihou Sareta Cheat Fuyo Majutsushi wa Kimama na Second Life wo Ouka Suru.: Ore wa Buki dake ja Naku, Arayuru Mono ni "Fuyo" Dekiru shi, Ore no Ishi de Itsudemo Kaijo Dekiru kedo, Nokotta Hitotachi Daijo';
for (let i = 0; i < M.TITLES.length; i += 2) M.TITLES[i] = LONG.slice(0, 200 - String(i).length) + i;

(async () => {
  const mock = await M.start(); const web = await M.serveDist(path.join(__dirname, '..', 'dist')); const br = await chromium.launch({ args: ['--font-render-hinting=none'] });
  try {
    // ================= 1. Downloads
    for (const lang of ['en', 'ar']) for (const [w, pc] of [[360, false], [412, false], [1280, true]]) for (const items of [false, true]) {
      const tag = `downloads ${lang} ${pc ? 'pc' : 'phone'}${w} ${items ? 'list' : 'empty'}`;
      const ctx = await br.newContext(pc ? { viewport: { width: w, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 } : { viewport: { width: w, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 2 : 1 });
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.addInitScript(([lang, items, pc]) => {
        localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); window.__calls = [];
        const now = Date.now(); const mk = (id, name, state, done, total, ago) => ({ id, kind: 'http', name, source: { url: 'https://x/' + id }, dir: '/d', state, done, total, downSpeed: state === 'downloading' ? 2e6 : 0, upSpeed: 0, eta: state === 'downloading' ? 90 : undefined, peers: 0, seeds: 0, files: [], addedAt: now - ago * 3600e3, engine: 'native' });
        const tasks = items ? [mk('a', 'Frieren - 05 (1080p).mkv', 'downloading', 4e8, 1.4e9, 1), mk('b', 'ubuntu-26.04.iso', 'done', 6e9, 6e9, 30), mk('c', 'Song.mp3', 'paused', 2e6, 8e6, 2)] : [];
        if (pc) { const b = { platform: 'desktop', available: true, os: 'linux', list: async () => tasks, defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb(tasks); return () => {}; }, on: () => () => {} }; window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) }); return; }
        const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks }), browse: async (o) => { window.__calls.push(['browse', o.url]); } };
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
      }, [lang, items, pc]);
      await p.goto(web.base); await p.waitForSelector(items ? '.task-card' : '.downloads-view .empty:not([hidden])'); await sleep(700);
      const m = await p.evaluate(() => {
        const R = (e) => e && e.getBoundingClientRect(); const bar = document.querySelector('.downloads-view > .topbar'); const title = bar.querySelector('.title > span'); const tr = R(title);
        const btns = [...bar.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => { const r = R(b); return { l: b.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), x: Math.round(r.left) }; });
        const st = document.querySelector('.dl-status'); const sr = R(st); const line = st.querySelector('.dl-line');
        const ep = document.querySelector('.downloads-view .empty:not([hidden]) p'); const fab = document.querySelector('.fab'); const fr = fab && getComputedStyle(fab).display !== 'none' ? R(fab) : null;
        return { stacked: bar.classList.contains('stacked'), barH: Math.round(R(bar).height), title: { top: Math.round(tr.top), x: Math.round(tr.left), right: Math.round(tr.right) }, btns, rtl: document.documentElement.dir === 'rtl', vw: innerWidth,
          status: { h: Math.round(sr.height), line: line ? Math.round(R(line).height) : 0, cut: line ? line.scrollWidth > line.clientWidth + 1 : null }, tabs: (() => { const t = [...document.querySelectorAll('.downloads-view .filter-chips .chip')].filter((c) => c.offsetParent); return { rows: new Set(t.map((c) => Math.round(R(c).top))).size, n: t.length }; })(),
          emptyBottom: ep ? Math.round(R(ep).bottom) : null, fabTop: fr ? Math.round(fr.top) : null, over: document.documentElement.scrollWidth - innerWidth };
      });
      const labels = m.btns.map((b) => b.l);
      if (!pc) {
        ok(`${tag}: the bar is one row, not stacked`, !m.stacked && m.barH <= 64 + 1, m);
        ok(`${tag}: title and buttons on that one row`, m.btns.every((b) => Math.abs(b.top + b.h / 2 - (m.title.top + 10)) < 24), m);
        ok(`${tag}: three buttons, 48 px each — Search, Options, More`, m.btns.length === 3 && m.btns.every((b) => b.w >= 48 && b.h >= 48), m.btns);
        ok(`${tag}: the title on the start side, the buttons on the end side`, m.rtl ? m.btns.every((b) => b.x + b.w <= m.title.x + 1) : m.btns.every((b) => b.x >= m.title.right - 1), m);
        ok(`${tag}: the status: one slim line, a button 48 px high, nothing cut`, m.status.line >= 48 && m.status.h <= 64 && !m.status.cut, m.status);
        ok(`${tag}: one line of tabs`, m.tabs.rows <= 1, m.tabs);
        if (!items) ok(`${tag}: «Add a download» clear of the empty page's words`, m.fabTop !== null && m.emptyBottom !== null && m.emptyBottom <= m.fabTop - 8, m);
      } else ok(`${tag}: a computer keeps Search, Options, Select, More in its bar`, m.btns.length >= 4 && !m.stacked, labels);
      ok(`${tag}: nothing wider than the window`, m.over <= 1, m.over);
      await shot(p, `downloads-${items ? 'items' : 'empty'}-${w}-${lang}`);
      if (!pc && items && w === 360) {
        // (More: Select first, and there it works as the bar's did. The browser stands in the + menu: «Browse the web».)
        await p.click('.downloads-view > .fab'); await p.click('.fab-item[data-act=globe]'); await p.waitForSelector('.sheet .browse-will', { state: 'attached' }); await p.click('.sheet .sheet-actions .btn:not(.primary)'); await sleep(300);
        ok(`${tag}: + → «Browse the web» → the browser opens with no address`, (await p.evaluate(() => window.__calls)).some((c) => c[0] === 'browse' && c[1] === ''));
        await p.click('.downloads-view > .topbar .topbar-actions > button:last-child'); await p.waitForSelector('.sheet .dest-row[data-act]');
        const rows = await p.$$eval('.sheet .dest-row[data-act]', (r) => r.map((x) => x.dataset.act));
        ok(`${tag}: More starts with Select`, rows[0] === 'check', rows);
        if (lang === 'en') await shot(p, 'downloads-more-360-en');
        await p.click('.sheet .dest-row[data-act=check]');
        ok(`${tag}: More → Select: the selection bar`, !!(await p.waitForSelector('.select-bar:not([hidden])', { timeout: 3000 }).catch(() => null)));
      }
      ok(`${tag}: no page errors`, !errs.length, errs); await ctx.close();
    }

    // ================= 2. The profile's picture from AniList
    for (const lang of ['en', 'ar']) {
      const tag = `profiles ${lang}`;
      const { ctx, p } = await M.page(br, mock, web.base, { lang, w: 360, h: 780, dsf: SHOTS ? 2 : 1 });
      await p.goto(web.base + '#/anime'); await p.waitForSelector('.al-ava-btn');
      // (Two profiles, the first in use; the account signed in with its picture kept, as a sign-in keeps it.)
      // (A made-up picture, inline — a dusk sky over hills —, so it reads as a picture in the shots, not a flat colour.)
      const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3f8f"/><stop offset="1" stop-color="#d77fa1"/></linearGradient></defs><rect width="64" height="64" fill="url(#s)"/><circle cx="44" cy="22" r="8" fill="#f4e3f0"/><path d="M0 46 Q16 34 30 44 T64 40 V64 H0Z" fill="#26305c"/><path d="M0 54 Q22 44 40 54 T64 52 V64 H0Z" fill="#141a38"/></svg>');
      await p.evaluate((PIC) => {
        localStorage.setItem('kt.profiles', JSON.stringify({ v: 1, active: 'p1', ask: false, next: 3, list: [{ id: 'p1', name: '', color: 0, glyph: 0, created: 1 }, { id: 'p2', name: 'Mina', color: 2, glyph: 1, created: 2 }] }));
        const u = JSON.parse(localStorage.getItem('kt.anilist.user')); u.avatar = PIC; localStorage.setItem('kt.anilist.user', JSON.stringify(u));
      }, PIC);
      await p.goto(web.base + '#/settings/library'); await p.reload(); await p.waitForSelector('#library .prof-now'); await sleep(400);
      const pic = (sel) => p.$$eval(sel, (es) => es.map((e) => ({ has: e.classList.contains('has-al'), img: !!e.querySelector('img.prof-al'), shown: (() => { const i = e.querySelector('img.prof-al'); return !!i && i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1'; })() })));
      const now = await pic('#library .prof-now .prof-av');
      ok(`${tag}: Profiles and library: the profile in use shows the AniList picture`, now.length === 1 && now[0].has && now[0].shown, now);
      await p.evaluate(() => document.querySelector('#library')?.scrollIntoView()); await shot(p, `profiles-library-360-${lang}`);
      await p.click('#library .prof-manage-btn'); await p.waitForSelector('.prof-manage-sheet .prof-row'); await sleep(300);
      const rows = await p.$$eval('.prof-manage-sheet .prof-row', (rs) => rs.map((r) => ({ id: r.dataset.prof, has: !!r.querySelector('.prof-av.has-al'), img: !!r.querySelector('img.prof-al') })));
      ok(`${tag}: Manage profiles: the one in use with the picture, the other with its own glyph`, rows.length === 2 && rows[0].has && !rows[1].img, rows);
      await shot(p, `profiles-manage-360-${lang}`);
      await p.keyboard.press('Escape'); await sleep(300); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((e) => e.remove()));
      await p.click('#library .prof-switch'); await p.waitForSelector('.prof-chooser .prof-card'); await sleep(300);
      const cards = await p.$$eval('.prof-chooser .prof-card', (cs) => cs.map((c) => ({ on: c.classList.contains('on'), has: !!c.querySelector('.prof-av.has-al'), img: !!c.querySelector('img.prof-al') })));
      ok(`${tag}: «Who is watching?»: the one in use with the picture, the other with its own glyph`, cards.length === 2 && cards[0].on && cards[0].has && !cards[1].img, cards);
      await shot(p, `profiles-who-360-${lang}`);
      // (Signed out: every profile its own glyph again.)
      await p.evaluate(() => { localStorage.removeItem('kt.anilist.user'); localStorage.removeItem('kt.anilist.token'); });
      await p.goto(web.base + '#/settings/library'); await p.reload(); await p.waitForSelector('#library .prof-now'); await sleep(300);
      ok(`${tag}: signed out: the profile's own glyph`, !(await p.$('#library .prof-now img.prof-al')) && !!(await p.$('#library .prof-now .prof-av svg')));
      ok(`${tag}: no page errors`, !p.errors.length, p.errors); await ctx.close();
    }

    // ================= 3. An AniList profile with 200-character titles, on a 360 px phone
    for (const lang of ['en', 'ar']) {
      const tag = `aniprofile ${lang} 360`;
      const { ctx, p } = await M.page(br, mock, web.base, { lang, w: 360, h: 780, dsf: SHOTS ? 2 : 1 });
      await p.goto(web.base + '#/anime?tab=user'); await p.waitForSelector('.ap-watch'); await sleep(800);
      const wide = () => p.evaluate(() => {
        const body = document.querySelector('.ap-view > .body'); const W = body.clientWidth; const bad = [];
        // (anything sticking out past the page's sides that is not inside a strip that scrolls on its own)
        // (or cut off by a box of its own that does fit — a title's words inside its ellipsis)
        const clipped = (e) => { for (let a = e.parentElement; a && a !== body; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if (ox !== 'visible') { const r = a.getBoundingClientRect(); return r.right <= W + 1 && r.left >= -1; } } return false; };
        for (const e of body.querySelectorAll('*')) { if (e.closest('.ap-tabs, .ap-strip, .apf-grid, .apl-tabs')) continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 1 || r.left < -1) && !clipped(e)) bad.push(`${e.tagName}.${String(e.getAttribute('class') || '').slice(0, 30)}:${Math.round(r.left)}-${Math.round(r.right)}`); }
        const before = body.scrollLeft; body.scrollLeft = 400; const moved = body.scrollLeft; body.scrollLeft = before;
        return { sw: body.scrollWidth, cw: W, ox: getComputedStyle(body).overflowX, bad: bad.slice(0, 5), moved, page: document.documentElement.scrollWidth - innerWidth };
      });
      const long = await p.$eval('.ap-watch b', () => [...document.querySelectorAll('.ap-watch b')].some((b) => b.textContent.length >= 190 && b.scrollWidth > b.clientWidth && getComputedStyle(b).textOverflow === 'ellipsis'));
      ok(`${tag}: Overview: a 200-character title in Watching now is cut with an ellipsis`, long);
      const o = await wide(); ok(`${tag}: Overview: nothing wider than the page, no sideways scroll`, o.sw <= o.cw + 1 && !o.bad.length && o.ox === 'hidden' && o.page <= 1, o);
      await p.evaluate(() => { const b = [...document.querySelectorAll('.ap-watch')].find((x) => x.textContent.length > 190); b?.scrollIntoView({ block: 'center' }); }); await sleep(300);
      await shot(p, `aniprofile-overview-long-360-${lang}`);
      // (a sideways swipe across the page moves nothing; the tab strip still scrolls on its own)
      await p.evaluate(() => document.querySelector('.ap-view > .body').scrollTo(0, 0)); await sleep(200);
      const tabsScroll = await p.$eval('.ap-tabs', (t) => t.scrollWidth > t.clientWidth && getComputedStyle(t).overflowX === 'auto');
      ok(`${tag}: the tab strip scrolls on its own`, tabsScroll);
      const tabs = await p.$$eval('.ap-tabs [role=tab]', (x) => x.length);
      for (let i = 1; i < tabs; i++) {
        await p.$$eval('.ap-tabs [role=tab]', (x, i) => x[i].click(), i); await sleep(900);
        const name = await p.$$eval('.ap-tabs [role=tab]', (x, i) => x[i].textContent, i);
        const r = await wide(); ok(`${tag}: ${name}: nothing wider than the page`, r.sw <= r.cw + 1 && !r.bad.length && r.page <= 1, r);
        if (process.env.PHONEFIT_TABS) await shot(p, `aniprofile-tab${i}-360-${lang}`);
      }
      ok(`${tag}: no page errors`, !p.errors.length, p.errors); await ctx.close();
    }
  } finally { await br.close(); web.close(); mock.close(); }
  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
