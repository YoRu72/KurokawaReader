// node tests/offlinecard.cjs [en|ar] : offline and failure as states of a row (src/ui/offline.ts, src/ui/discover.ts rail),
// and the «Watched» mark and progress bar of a card (src/ui/cards.ts), with fakes only (the catalogue and the pictures are
// answered here; nothing else is reached).
//   · a row whose catalogue answers with a fault says so plainly, with «Retry» (a button big enough: 48 px on the phone,
//     40 px on the computer) — and «Retry» asks again and fills the row;
//   · with the connection gone the rows show the offline card (its title, its line, «Retry»), not a failure; «Retry»
//     while still offline keeps the card; the card reads right-to-left in Arabic; the button and the text do not touch;
//   · when the connection comes back every row that was offline asks again BY ITSELF (a forced refresh) and fills;
//   · (D15) a finished video among the downloads: started offline elsewhere, the Downloads opened once; the card says they still play, with a way there;
//   · a title the app has marked seen shows the «Watched» mark at the top corner of its card (the end side: left in
//     Arabic), named for a reader, readable on a white and a black picture, not touching the rank badge; a title not seen
//     has none; a part-watched wide card has its bar at the foot (4 px, a tenth full here);
//   · shots (phone 360 / 412, computer 1280, English and Arabic) into KT_SHOTS_DIR (prefix KT_SHOT_PREFIX).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.KT_SHOTS_DIR || path.join(os.tmpdir(), 'kt-offlinecard-shots'); const PRE = process.env.KT_SHOT_PREFIX || '';
fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const TV = (i, type) => ({ id: `tt20000${i}`, imdb_id: `tt20000${i}`, type, name: `${type === 'movie' ? 'Film' : 'Series'} ${i}`, poster: `https://img.example/p${i}.svg`, background: `https://img.example/b${i}.svg`, releaseInfo: '2024', imdbRating: '8.1', genres: ['Drama'] });
const T = (lang) => { const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n', `${lang}.ts`), 'utf8'); const get = (k) => { const m = new RegExp(`(?:^|[\\s,{])${k}:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(src); return m && m[1]; }; return { title: get('offlineTitle'), hint: get('offlineHint'), retry: get('offlineRetry'), watched: get('cardWatched'), pct: get('cardWatchedPct') }; };
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

(async () => {
  const web = serve(DIST).listen(0); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    const S = T(lang); ok(`${lang}: the five strings are in the language file`, !!(S.title && S.hint && S.retry && S.watched && S.pct), S);
    for (const [pc, vw, vh, name] of [[false, 412, 860, 'phone412'], [false, 360, 800, 'phone360'], [true, 1280, 900, 'pc1280']]) {
      const tag = `${lang} ${name}`; const target = pc ? 40 : 48;
      const ctx = await br.newContext(pc ? { viewport: { width: vw, height: vh } } : { viewport: { width: vw, height: vh }, hasTouch: true, isMobile: true });
      const p = await ctx.newPage(); p.setDefaultTimeout(15000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      const S2 = { mode: 'fault', asked: 0 };
      await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('http://127.0.0.1:')) return r.continue(); return r.fulfill({ status: 404, headers: cors, body: '' }); });
      await ctx.route('https://img.example/**', (r) => { const white = /w\d/.test(r.request().url()); r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60" fill="${white ? '#fff' : '#223'}"/></svg>` }); });
      await ctx.route('https://cinemeta-catalogs.strem.io/**', (r) => { S2.asked++; if (S2.mode === 'fault') return r.fulfill({ status: 500, headers: cors, body: 'oops' }); const type = r.request().url().includes('/movie/') ? 'movie' : 'series'; r.fulfill({ headers: cors, json: { metas: Array.from({ length: 14 }, (_, i) => TV(i, type)) } }); });
      await ctx.route('https://v3-cinemeta.strem.io/**', (r) => r.fulfill({ headers: cors, json: { meta: TV(1, 'series') } }));
      await p.addInitScript(({ l }) => {
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang: l })); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
        localStorage.setItem('kt.player.memory', JSON.stringify({ 'half.mp4': { pos: 600, duration: 6000, at: Date.now(), imdbId: 'tt200003', show: 'Film 3', cover: 'https://img.example/b3.svg' } }));
        localStorage.setItem('kt.tv.seen', JSON.stringify({ tt200001: Date.now() }));
      }, { l: lang });
      // ---- 1. the catalogue answers with a fault: a plain line and «Retry»; «Retry» fills the row
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-rail[data-state="failed"]', { timeout: 20000 }); await sleep(500);
      const f = await p.evaluate(() => { const r = document.querySelector('.dc-rail[data-state="failed"]'); const b = r.querySelector('.kc-fail .btn'); const br = b.getBoundingClientRect(); return { n: document.querySelectorAll('.dc-rail[data-state="failed"]').length, text: r.querySelector('.kc-fail').innerText.replace(/\s+/g, ' ').trim(), w: br.width, h: br.height, spinner: !!r.querySelector('.spinner'), busy: r.querySelector('.kc-row').getAttribute('aria-busy') }; });
      ok(`${tag}: a fault shows the reason and «${S.retry}» in the row (${f.n} rows), no spinner`, f.n >= 6 && f.text.includes(S.retry) && !f.spinner && f.busy === 'false', f);
      ok(`${tag}: «Retry» is at least ${target} px each way`, f.w >= target - 0.5 && f.h >= target - 0.5, f);
      S2.mode = 'ok'; const asked0 = S2.asked; await p.click('.dc-rail[data-state="failed"] .kc-fail .btn >> nth=0');
      await p.waitForFunction(() => document.querySelector('.dc-rail[data-state="ready"] .dc-poster'), null, { timeout: 15000 });
      ok(`${tag}: «Retry» asked again and the first row filled, the others still say so`, S2.asked > asked0 && (await p.$$('.dc-rail[data-state="ready"] .dc-poster')).length > 0 && (await p.$$('.dc-rail[data-state="failed"]')).length >= 5);
      for (let k = 0; k < 8 && (await p.$$('.dc-rail[data-state="failed"] .kc-fail .btn')).length; k++) { await p.click('.dc-rail[data-state="failed"] .kc-fail .btn >> nth=0'); await sleep(150); }
      await p.waitForFunction(() => document.querySelectorAll('.dc-rail[data-state="ready"]').length >= 6, null, { timeout: 15000 });
      // ---- 2. the «Watched» mark and the bar, on what filled
      await p.waitForSelector('.dc-cont .kc-bar'); await sleep(300);
      const w = await p.evaluate(() => { const out = []; for (const c of document.querySelectorAll('.dc-poster')) { const pic = c.querySelector('.kc-pic'); const wm = c.querySelector('.kc-watched'); const title = c.querySelector('.kc-title').textContent; const o = { title, has: !!wm }; if (wm) { const a = wm.getBoundingClientRect(), b = pic.getBoundingClientRect(); const rank = c.querySelector('.dc-badge')?.getBoundingClientRect(); const cs = getComputedStyle(wm); Object.assign(o, { aria: wm.getAttribute('aria-label'), top: a.top - b.top, fromLeft: a.left - b.left, fromRight: b.right - a.right, w: a.width, h: a.height, bg: cs.backgroundColor, fg: cs.color, hits: rank ? !(a.right <= rank.left || a.left >= rank.right || a.bottom <= rank.top || a.top >= rank.bottom) : false, touching: rank ? Math.max(rank.left - a.right, a.left - rank.right, rank.top - a.bottom, a.top - rank.bottom) : 99 }); } out.push(o); } return out; });
      const seenCards = w.filter((x) => x.has); const unseen = w.filter((x) => !x.has);
      ok(`${tag}: only the seen title has the «${S.watched}» mark (${seenCards.length} of ${w.length} cards)`, seenCards.length >= 2 && seenCards.every((x) => /\b1$/.test(x.title)) && unseen.length > 0, seenCards.map((x) => x.title));
      const m = seenCards[0];
      ok(`${tag}: the mark is named «${S.watched}» and sits at the top corner (${lang === 'ar' ? 'left' : 'right'})`, m.aria === S.watched && m.top >= 4 && m.top <= 10 && (lang === 'ar' ? m.fromLeft < m.fromRight && m.fromLeft <= 10 : m.fromRight < m.fromLeft && m.fromRight <= 10), m);
      ok(`${tag}: the mark is at least 24 px and does not touch the rank badge`, m.w >= 24 && m.h >= 24 && !m.hits && m.touching >= 4, m);
      const rgba = (s) => (s.match(/[\d.]+/g) || []).map(Number); const bg = rgba(m.bg), fg = rgba(m.fg);
      const over = (bgc, under) => { const a = bgc[3] === undefined ? 1 : bgc[3]; return [0, 1, 2].map((i) => bgc[i] * a + under * (1 - a)); };
      ok(`${tag}: the mark reads on a white and a black picture (contrast ${contrast(fg, over(bg, 255)).toFixed(1)} / ${contrast(fg, over(bg, 0)).toFixed(1)})`, contrast(fg, over(bg, 255)) >= 7 && contrast(fg, over(bg, 0)) >= 7, { bg, fg });
      const bar = await p.evaluate(() => { const b = document.querySelector('.dc-cont .kc-bar'); const pic = document.querySelector('.dc-cont'); const r = b.getBoundingClientRect(), q = pic.getBoundingClientRect(), i = b.firstElementChild.getBoundingClientRect(); return { h: r.height, inset: q.bottom - r.bottom, side: r.left - q.left, frac: i.width / r.width, now: b.getAttribute('aria-valuenow'), label: b.getAttribute('aria-label'), role: b.getAttribute('role'), rtlFill: getComputedStyle(b.firstElementChild).marginInlineStart, fillLeft: i.left - r.left, fillRight: r.right - i.right }; });
      ok(`${tag}: a part-watched wide card has a 4 px bar inset from its foot, a tenth full`, near(bar.h, 4, 0.6) && bar.inset >= 6 && bar.side >= 6 && Math.abs(bar.frac - 0.1) < 0.02 && bar.role === 'progressbar' && bar.now === '10', bar);
      ok(`${tag}: the bar fills from the start side (${lang === 'ar' ? 'right' : 'left'})`, lang === 'ar' ? bar.fillRight < 2 && bar.fillLeft > 5 : bar.fillLeft < 2 && bar.fillRight > 5, bar);
      ok(`${tag}: the bar is named for a reader («${S.pct.replace('{n}', '10')}»)`, bar.label === S.pct.replace('{n}', '10'), bar.label);
      await p.evaluate(() => document.querySelector('.dc-poster .kc-watched').closest('.dc-rail').scrollIntoView({ block: 'center' })); await sleep(250);
      await p.screenshot({ path: path.join(SHOTS, `${PRE}watched-${name}-${lang}.png`) });
      // ---- 3. offline: the card, «Retry» still offline keeps it, the connection back asks again by itself
      // (A fresh page, and the lists the first one kept on the device taken out — with them the rows would show those, which part 5 checks —: it loads the TV page with the catalogue failing, goes elsewhere, loses the connection, and comes back to the TV page.)
      await p.waitForTimeout(400); await p.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('kurokawa-tools'); r.onerror = () => rej(r.error); r.onsuccess = () => { const d = r.result, tx = d.transaction('meta', 'readwrite'), st = tx.objectStore('meta'); st.getAllKeys().onsuccess = (e) => { for (const k of e.target.result) if (String(k).startsWith('tvm:')) st.delete(k); }; tx.oncomplete = () => { d.close(); res(); }; }; }));
      await p.close(); S2.mode = 'fault'; const q = await ctx.newPage(); q.setDefaultTimeout(15000); q.on('pageerror', (e) => errs.push(e.message));
      await q.goto(`${base}#/tv?tab=discover`); await q.waitForSelector('.dc-rail[data-state="failed"]', { timeout: 20000 });
      await q.evaluate(() => { location.hash = '#/downloads'; }); await sleep(400); await ctx.setOffline(true); await sleep(200);
      ok(`${tag}: the page knows it is offline`, await q.evaluate(() => navigator.onLine === false));
      await q.evaluate(() => { location.hash = '#/tv?tab=discover'; }); // (a hash change: nothing is fetched)
      await q.waitForSelector('.dc-rail[data-state="offline"]', { timeout: 6000 }).catch(async () => { console.log('offline rows not seen:', await q.evaluate(() => [location.hash, [...document.querySelectorAll('.dc-rail')].map((r) => r.dataset.state).join()])); throw new Error('no offline rows'); }); await sleep(500);
      const o = await q.evaluate(() => { const rails = [...document.querySelectorAll('.dc-rail[data-state="offline"]')]; const c = rails[0].querySelector('.kc-offline'); const t = c.querySelector('.kc-offline-text').getBoundingClientRect(), b = c.querySelector('.btn').getBoundingClientRect(), ic = c.querySelector('svg').getBoundingClientRect(), cr = c.getBoundingClientRect(); return { n: rails.length, title: c.querySelector('b').textContent, hint: c.querySelector('span').textContent, btn: c.querySelector('.btn').textContent.trim(), bw: b.width, bh: b.height, gapText: t.bottom <= b.top ? b.top - t.bottom : (b.left >= t.right ? b.left - t.right : (t.left >= b.right ? t.left - b.right : -1)), icX: ic.left + ic.width / 2, textX: t.left + t.width / 2, inside: cr.left >= 0 && cr.right <= innerWidth + 0.5, dir: getComputedStyle(c).direction, ph: rails[0].querySelectorAll('.kc-skel').length, failed: document.querySelectorAll('.dc-rail[data-state="failed"]').length }; });
      ok(`${tag}: offline rows show the offline card (${o.n} rows), not a failure`, o.n >= 6 && o.failed === 0 && o.ph === 0, o);
      ok(`${tag}: the card says «${S.title}» / «${S.hint}» with «${S.retry}»`, o.title === S.title && o.hint === S.hint && o.btn === S.retry, o);
      ok(`${tag}: «Retry» is at least ${target} px each way, apart from the text (gap ${o.gapText.toFixed(0)} px), card inside the screen`, o.bw >= target - 0.5 && o.bh >= target - 0.5 && o.gapText >= 8 && o.inside, o);
      ok(`${tag}: the card reads ${lang === 'ar' ? 'right-to-left' : 'left-to-right'} (the icon is on the ${lang === 'ar' ? 'right' : 'left'} of the text)`, o.dir === (lang === 'ar' ? 'rtl' : 'ltr') && (lang === 'ar' ? o.icX > o.textX : o.icX < o.textX), o);
      await q.evaluate(() => document.querySelector('.dc-rail[data-state="offline"]').scrollIntoView({ block: 'center' })); await sleep(250);
      await q.screenshot({ path: path.join(SHOTS, `${PRE}offline-${name}-${lang}.png`) });
      await q.click('.dc-rail[data-state="offline"] .kc-offline .btn >> nth=0'); await sleep(600);
      ok(`${tag}: «Retry» while still offline keeps the offline card`, (await q.$$('.dc-rail[data-state="offline"]')).length >= 6);
      S2.mode = 'ok'; const asked1 = S2.asked; await ctx.setOffline(false);
      await q.waitForFunction(() => document.querySelectorAll('.dc-rail[data-state="ready"] .dc-poster').length >= 12, null, { timeout: 20000 }).catch(() => undefined);
      const back = await q.evaluate(() => ({ ready: document.querySelectorAll('.dc-rail[data-state="ready"]').length, offline: document.querySelectorAll('.dc-rail[data-state="offline"]').length, posters: document.querySelectorAll('.dc-poster').length }));
      ok(`${tag}: the connection back refreshes every offline row by itself (${back.posters} cards, ${S2.asked - asked1} requests)`, back.offline === 0 && back.posters >= 12 && S2.asked > asked1, back);
      // ---- 5. the lists kept on the device: a fresh start with the catalogue failing shows them, not a failure
      await sleep(600); await q.close(); S2.mode = 'fault'; const z = await ctx.newPage(); z.setDefaultTimeout(15000); z.on('pageerror', (e) => errs.push(e.message)); await z.goto(`${base}#/tv?tab=discover`);
      await z.waitForFunction(() => document.querySelectorAll('.dc-rail[data-state="ready"] .dc-poster').length >= 12, null, { timeout: 20000 }).catch(() => undefined); await sleep(1500);
      const kept = await z.evaluate(() => ({ ready: document.querySelectorAll('.dc-rail[data-state="ready"]').length, bad: document.querySelectorAll('.dc-rail[data-state="failed"], .dc-rail[data-state="offline"]').length }));
      ok(`${tag}: started again with the catalogue failing: the lists it had (${kept.ready} rows), no failure`, kept.ready >= 6 && !kept.bad, kept); await z.close();
      ok(`${tag}: the page raised no error`, errs.length === 0, errs);
      await ctx.close();
    }
    // ---- 4. (D15) offline with a finished video among the downloads: started on another page, the Downloads opened once;
    // the card says the downloads still play and leads to them.
    { const tag = `${lang} phone412 downloads`; const has = new RegExp(`offlineHasDownloads:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n', `${lang}.ts`), 'utf8'))?.[1];
      const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true }); const p = await ctx.newPage(); p.setDefaultTimeout(15000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await ctx.route('**/*', (r) => (r.request().url().startsWith('http://127.0.0.1:') ? r.continue() : r.fulfill({ status: 404, headers: cors, body: '' })));
      await p.addInitScript(({ l }) => {
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang: l })); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
        const tasks = [{ id: 'v', kind: 'torrent', name: 'Film 3 (2024).mkv', source: {}, dir: '/d', state: 'done', done: 1e9, total: 1e9, downSpeed: 0, upSpeed: 0, addedAt: Date.now(), files: [{ index: 0, path: 'Film 3 (2024).mkv', size: 1e9, done: 1e9, priority: 1 }], meta: {} }];
        const plugin = new Proxy({ addListener: () => ({ remove() {} }), list: async () => ({ tasks }) }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
        // (Started with no connection: the page told so — the app's own files still served, as the phone's are.)
        Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
      }, { l: lang });
      await p.goto(`${base}#/tv?tab=discover`).catch(() => undefined); await p.waitForFunction(() => /^#\/?$/.test(location.hash || '#/') && !!document.querySelector('.downloads-view'), null, { timeout: 15000 }).catch(() => undefined);
      ok(`${tag}: started offline on TV & Movies with a video here → the Downloads opened`, await p.evaluate(() => /^#\/?$/.test(location.hash || '#/') && !!document.querySelector('.downloads-view')), await p.evaluate(() => location.hash));
      await p.evaluate(() => { location.hash = '#/tv?tab=discover'; }); await p.waitForSelector('.kc-offline .kc-to-dl', { timeout: 10000 }).catch(() => undefined); await sleep(300);
      const c = await p.evaluate(() => { const k = document.querySelector('.kc-offline'); const b = k?.querySelector('.kc-to-dl'); const r = b?.getBoundingClientRect(); return { hint: k?.querySelector('.kc-offline-text span')?.textContent, btn: !!b, h: r?.height ?? 0, w: r?.width ?? 0 }; });
      ok(`${tag}: the card: «${has}» and a «Downloads» button (≥ 48 px)`, c.hint === has && c.btn && c.h >= 47.5 && c.w >= 47.5, c);
      await p.evaluate(() => document.querySelector('.kc-offline')?.scrollIntoView({ block: 'center' })); await sleep(200); await p.screenshot({ path: path.join(SHOTS, `${PRE}offline-downloads-${lang}.png`) });
      await p.click('.kc-offline .kc-to-dl'); await sleep(300);
      ok(`${tag}: it leads to the Downloads`, await p.evaluate(() => /^#\/?$/.test(location.hash || '#/')), await p.evaluate(() => location.hash));
      ok(`${tag}: the page raised no error`, errs.length === 0, errs); await ctx.close(); }
  }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
function near(a, b, e) { return Math.abs(a - b) <= e; }
