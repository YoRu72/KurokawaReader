// node tests/seasonpacksheet.cjs [en|ar] [--shots <dir>] [--phone 390x844]: the «Download season» sheet (src/views/seasonPackSheet.ts) on a
// stubbed computer (1280×720) and phone (360×800), dark, searching the user's own torrent sources as the show's torrent
// list does: the Nyaa add-on (repo/tools/anime/nyaa.mjs, every query answered with the saved feed in
// tests/data/seasonpack/ — The Apothecary Diaries season 3, 10 out), a stand-in source with a group of its own (Lumen)
// and a broken one; AniList answered with a stand-in of the show; nothing reaches the network. Checked: the entry on the
// show's episodes; the searching state (Stop); each source's count and the broken one's failure; the groups with
// their coverage («10 of 10»); the smart pick preselected and every episode from its line; a group picked by hand
// (AnoZu, 4–10) re-picks, its holes filled from another group and marked; the HEVC switch (a switch) re-picks an HEVC
// line; one episode changed to another release in its own list; the total; «Download all» hands every episode's
// release to the download entry; nothing found → «Download episode by episode» opens the per-episode sheet; Arabic
// mirrored with the release names left to right; no label out of its box; the favourite releases starred on the chips
// of the groups found (kept in the one list, re-picked, «1st/2nd choice», a name not found asked for and passed over); each episode's list grouped by group with the source named; no source
// installed → the add-ons page. Also: «Season» beside «Batch» opens it; no group named in advance, the ones found as
// chips (a tap adds to the favourites' order); a reason line on every card and one «Recommended»; the smart card's size equal to the
// total; every card row whole on a computer; a season from two groups said plainly; groups learned and forgotten;
// «Season» counting what is still to fetch, and off as «Season downloaded» once every aired episode is here.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const A = require('./uiaudit.cjs');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const pi = process.argv.indexOf('--phone'); const PHONE = pi > 0 ? process.argv[pi + 1].split('x').map(Number) : [360, 800];
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist'); const FEED = fs.readFileSync(path.join(__dirname, 'data', 'seasonpack', 'apothecary.xml'), 'utf8');
const EMPTY = '<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel></channel></rss>';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': A.mime(f) }); fs.createReadStream(f).pipe(res); }).listen(0);
const BASE = `http://127.0.0.1:${web.address().port}`;
// (The add-on catalogue: the Anime add-on with the real Nyaa source, a stand-in and a broken one.)
const REPO = path.join(__dirname, '..', '..', '..', 'repo'); const crypto = require('node:crypto');
const STANDIN = `export default { async test() { return true; }, async movie() { return []; }, async batch() { return []; }, async single(q) { if (globalThis.__spEmpty || !(q.episode >= 1 && q.episode <= 10)) return []; const n = 48 + q.episode; const h = ('e' + String(q.episode).padStart(2, '0')).repeat(14).slice(0, 40); return [{ title: '[Lumen] Kusuriya no Hitorigoto - ' + n + ' [1080p HEVC]', link: 'magnet:?xt=urn:btih:' + h, hash: h, size: 3.1e8, seeders: 4, leechers: 0, downloads: 1, accuracy: 'high' }]; } };`;
const BROKEN = `export default { async test() { return true; }, async movie() { return []; }, async batch() { throw new Error('down for repairs'); }, async single() { throw new Error('down for repairs'); } };`;
const IX = (() => { const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'index.json'), 'utf8')); const nyaa = ix.addons.find((a) => a.id === 'anime-nyaa');
  ix.addons = ix.addons.filter((a) => a.kind !== 'anime-provider'); ix.addons.find((a) => a.id === 'anime').children = ['anime-nyaa', 'anime-standin', 'anime-broken'];
  const mk = (id, name, mod) => ({ id, kind: 'anime-provider', parent: 'anime', name, description: 'A test source.', version: '1.0.0', module: `anime/${id}.mjs`, sha256: crypto.createHash('sha256').update(mod).digest('hex'), size: Buffer.byteLength(mod), icon: 'magnet' });
  ix.addons.push(nyaa, mk('anime-standin', 'Stand-in', STANDIN), mk('anime-broken', 'Broken source', BROKEN)); return ix; })();
const SOURCES = ['anime-nyaa', 'anime-standin', 'anime-broken'];
const ID = 7301;
const MEDIA = { id: ID, idMal: null, title: { romaji: 'Kusuriya no Hitorigoto 3rd Season', english: 'The Apothecary Diaries Season 3', native: '薬屋のひとりごと 第3期', userPreferred: 'Kusuriya no Hitorigoto 3rd Season' }, synonyms: ['Kusuriya no Hitorigoto', 'The Apothecary Diaries'],
  coverImage: { large: '', extraLarge: '', color: '#3f6b5c' }, format: 'TV', status: 'RELEASING', episodes: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 2 }, genres: ['Drama'], averageScore: 85, popularity: 10, isAdult: false,
  siteUrl: `https://anilist.co/anime/${ID}`, nextAiringEpisode: { episode: 11, airingAt: Math.floor(Date.now() / 1000) + 5 * 86400 }, duration: 24, description: '', studios: { nodes: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] } };
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no dist (npm run build first)'); process.exit(1); }
  const br = await chromium.launch();
  for (const [kind, vp] of [['pc1280', { width: 1280, height: 720 }], [`phone${PHONE[0]}`, { width: PHONE[0], height: PHONE[1] }]]) {
    const pc = kind === 'pc1280'; const tag = `${kind} ${LANG}`;
    const ctx = await br.newContext({ viewport: vp, colorScheme: 'dark', ...(pc ? {} : { hasTouch: true, isMobile: true, deviceScaleFactor: 1 }) });
    const net = { feed: FEED, hold: null, asks: 0 };
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const u = r.request().url(); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (/graphql\.anilist\.co/.test(u)) { const q = JSON.parse(r.request().postData() || '{}').query || ''; return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(/Media\(id/.test(q) ? { data: { Media: MEDIA } } : { data: { Page: { pageInfo: { hasNextPage: false }, media: [] } } }) }); }
      const m = /\/main\/repo\/(.*)$/.exec(u);
      if (m && m[1] === 'tools/index.json') return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(IX) });
      if (m && m[1] === 'tools/anime/anime-standin.mjs') return r.fulfill({ status: 200, headers: cors, contentType: 'text/plain', body: STANDIN });
      if (m && m[1] === 'tools/anime/anime-broken.mjs') return r.fulfill({ status: 200, headers: cors, contentType: 'text/plain', body: BROKEN });
      if (m) { const f = path.join(REPO, m[1]); return fs.existsSync(f) ? r.fulfill({ status: 200, headers: cors, body: fs.readFileSync(f) }) : r.fulfill({ status: 404, headers: cors, body: '' }); }
      if (/^https:\/\/nyaa\.si\//.test(u)) { net.asks++; if (net.hold) await net.hold; return r.fulfill({ status: 200, headers: cors, contentType: 'application/rss+xml', body: net.feed }); }
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    await A.stubShell(ctx, { pc, lang: LANG, base: BASE });
    // (The show's season and offset known — the third season, its numbers counted from 49 —, and the download entry's
    // hand-off recorded: the desktop bridge's or the phone plugin's «add».)
    await ctx.addInitScript(([ID, SOURCES]) => {
      if (!sessionStorage.getItem('sp-seeded')) { sessionStorage.setItem('sp-seeded', '1'); const st = JSON.parse(localStorage.getItem('kt.settings') || '{}'); st.addons = (st.addons || []).filter((x) => x !== 'anime' && !SOURCES.includes(x)); localStorage.setItem('kt.settings', JSON.stringify(st)); }
      localStorage.setItem('kt.anime.epseason', JSON.stringify({ [ID]: { at: Date.now(), off: 48, season: 3, part: 0 } }));
      // (Online, also on a machine without a network: offline, a start with downloads here opens at the downloads.)
      Object.defineProperty(Navigator.prototype, 'onLine', { get: () => true });
      window.__added = [];
      const task = (o) => ({ id: `t${window.__added.length}`, kind: 'torrent', name: 'x', source: o.source, dir: '/d', state: 'metadata', done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: Date.now(), meta: o.meta });
      // (The downloads here: none, unless a check puts some in sessionStorage — «Season downloaded» below.)
      const had = () => JSON.parse(sessionStorage.getItem('sp-had') || '[]');
      if (window.kurokawaTools) { const k = window.kurokawaTools; window.kurokawaTools = new Proxy(k, { get: (t, x) => (x === 'add' ? async (o) => { window.__added.push(o); return task(o); } : x === 'list' ? async () => had() : t[x]) }); }
      const C = window.Capacitor; if (C) { const k = C.Plugins.KurokawaTools; C.Plugins.KurokawaTools = new Proxy(k, { get: (t, x) => (x === 'add' ? async (o) => { window.__added.push(o); return { task: task(o) }; } : x === 'list' ? async () => ({ tasks: had() }) : t[x]) }); }
    }, [ID, SOURCES]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const shot = async (n) => { if (!SHOTS) return; await p.evaluate(() => { document.querySelectorAll('.toast').forEach((e) => e.remove()); /* (The stand-ins are the test's own.) */ if (!document.getElementById('sp-shot')) document.head.append(Object.assign(document.createElement('style'), { id: 'sp-shot', textContent: '.sp-src:not([data-source*=nyaa]) { display: none !important; } .anime-cover.big::after { content: "No cover here"; position: absolute; inset: auto 0 14px; text-align: center; font: 500 12px sans-serif; color: #c8ccd4; }' })); }); await sleep(700); await p.screenshot({ path: path.join(SHOTS, `sp-${n}-${kind}-${LANG}.png`) }); };
    const settle = (fn, ms = 30000, arg) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
    const rows = () => p.$$eval('.sp-ep', (els) => els.map((e) => ({ ep: Number(e.dataset.ep), group: e.querySelector('.sp-ep-rel b')?.textContent ?? '', meta: e.querySelector('.sp-ep-meta')?.textContent ?? '', tags: [...e.querySelectorAll('.sp-tag')].map((x) => x.className.replace('sp-tag f-', '')), missing: e.classList.contains('missing'), filled: e.classList.contains('filled') })));
    const open = async () => { await p.evaluate(() => document.querySelector('.ep-dl-menu')?.click()); await settle(() => !!document.querySelector('.ep-menu-season:not(:disabled)'), 4000); await p.evaluate(() => document.querySelector('.ep-menu-season')?.click()); return settle(() => !!document.querySelector('.sheet.sp-sheet'), 8000); };

    // (The Anime add-on installed as a user would — its three sources come with it.)
    await p.goto(`${BASE}/#/settings/addons`); await p.waitForSelector('.addon-row[data-id="anime"] .btn', { timeout: 15000 }); await p.click('.addon-row[data-id="anime"] .btn');
    ok(`${tag}: the Anime add-on and its sources installed`, await settle((S) => S.every((x) => JSON.parse(localStorage.getItem('kt.settings')).addons.includes(x)), 20000, SOURCES));
    await p.goto(`${BASE}/#/anime/${ID}`);
    ok(`${tag}: «Download season» in the show's episode downloads menu`, await settle(() => !!document.querySelector('.tv-actions .ep-dl-menu'), 20000));
    if (SHOTS && LANG === 'en') { await p.evaluate(() => { const b = document.querySelector('.ep-dl-menu'); b.scrollIntoView({ block: 'center' }); document.head.append(Object.assign(document.createElement('style'), { id: 'sp-where', textContent: '.ep-dl-menu { box-shadow: 0 0 0 3px #1c1b1f, 0 0 0 6px #ff3b5c !important; }' })); document.querySelectorAll('.toast').forEach((e) => e.remove()); }); await sleep(400); await p.screenshot({ path: path.join(SHOTS, `sp-where-${kind}-en.png`) }); await p.evaluate(() => { const b = document.querySelector('.ep-dl-menu'); document.getElementById('sp-where')?.remove(); }); }
    // ---------- the season in the title's «Download» menu ----------
    const season = async () => { await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()); document.querySelector('.tv-actions .ep-dl-menu').click(); }); await settle(() => !!document.querySelector('.ep-menu-dl .ep-menu-season'), 5000); return p.$eval('.ep-menu-dl .ep-menu-season', (e) => ({ off: e.disabled, text: e.textContent })); };
    let sb = await season(); for (let i = 0; i < 20 && !/10/.test(digits(sb.text)); i++) { await sleep(400); sb = await season(); }
    ok(`${tag}: «Download» → the season, with what is still to fetch counted (10), and a whole release to pick by hand`, /10/.test(digits(sb.text)) && !sb.off && !!(await p.$('.ep-menu-dl .ep-menu-release')), sb);
    await shot('menu');
    // ---------- searching ----------
    let free; net.hold = new Promise((r) => { free = r; });
    await p.click('.ep-menu-dl .ep-menu-season');
    ok(`${tag}: the sheet opens (from the menu)`, await settle(() => !!document.querySelector('.sheet.sp-sheet'), 8000));
    ok(`${tag}: searching shows its progress and Stop, no Download yet`, await settle(() => !!document.querySelector('.sp-sheet .sp-status .spinner') && !!document.querySelector('.sp-sheet .sp-status .btn') && document.querySelector('.sp-sheet .sp-go')?.disabled === true, 8000));
    await shot('loading');
    net.hold = null; free();
    ok(`${tag}: the groups found`, await settle(() => document.querySelectorAll('.sp-sheet .sp-group').length > 5 && !document.querySelector('.sp-sheet .sp-status .spinner'), 60000));
    await shot('smart');
    // ---------- the sources ----------
    const src = await p.$$eval('.sp-sheet .sp-src', (els) => Object.fromEntries(els.map((e) => [e.dataset.source, { text: e.textContent, bad: e.classList.contains('bad') }])));
    ok(`${tag}: the sources asked, each with its count (Nyaa many, the stand-in 10)`, Number(digits(src['kurokawa:anime-nyaa']?.text ?? '').replace(/\D+/g, ' ').trim().split(' ').pop()) > 100 && /\b10\b/.test(digits(src['kurokawa:anime-standin']?.text ?? '')), src);
    ok(`${tag}: the broken source marked, its reason told`, src['kurokawa:anime-broken']?.bad && /down for repairs/.test(src['kurokawa:anime-broken'].text), src['kurokawa:anime-broken']);
    // ---------- coverage and the smart pick (on a computer the first groups, then «More groups») ----------
    ok(`${tag}: ${pc ? 'five groups and «More groups»' : 'every group in one row'}`, await p.evaluate((pc) => { const n = document.querySelectorAll('.sp-group:not(.smart)').length; const more = document.querySelector('.sp-more'); return pc ? n === 5 && !!more : n > 10 && !more; }, pc));
    await p.evaluate(() => document.querySelector('.sp-more')?.click()); await sleep(150);
    const g = await p.$$eval('.sp-sheet .sp-group', (els) => els.map((e) => ({ key: e.dataset.group, on: e.getAttribute('aria-checked') === 'true', name: e.querySelector('.sp-g-name')?.textContent ?? '', cov: e.querySelector('.sp-g-cov')?.textContent ?? '', meta: [...e.querySelectorAll('.sp-g-meta')].map((m) => m.textContent).join(' · '), ltr: e.querySelector('.sp-g-name bdi')?.getAttribute('dir') ?? '' })));
    const sub = g.find((x) => x.key === 'SUBSPLEASE'); const anozu = g.find((x) => x.key === 'ANOZU');
    ok(`${tag}: coverage shown («10 of 10», AnoZu «7 of 10»)`, sub && /10\D+10/.test(digits(sub.cov)) && anozu && /7\D+10/.test(digits(anozu.cov)), [sub, anozu]);
    ok(`${tag}: a group's line: resolution, codec, size, seeders`, sub && /1080p/.test(sub.meta) && /H\.264/.test(sub.meta) && /(MB|GB|ميغابايت|غيغابايت)/.test(sub.meta), sub);
    const rec = await p.$$eval('.sp-sheet .sp-group', (els) => els.filter((e) => e.querySelector('.sp-rec')).map((e) => ({ key: e.dataset.group, name: e.querySelector('.sp-g-name bdi')?.textContent ?? '', idx: [...e.parentElement.children].indexOf(e) })));
    const smartName = rec[0]?.name ?? '';
    ok(`${tag}: one group marked Recommended, the first after the smart card`, rec.length === 1 && rec[0].idx === 1, rec);
    ok(`${tag}: the smart pick first, preselected and naming the recommended group's line`, g[0].key === 'auto' && g[0].on && smartName && g[0].meta.includes(smartName) && g.filter((x) => x.on).length === 1, [g[0], smartName]);
    const why = await p.$$eval('.sp-sheet .sp-group:not(.smart)', (els) => els.map((e) => e.querySelector('.sp-g-reason')?.textContent ?? ''));
    ok(`${tag}: every group card says why («All 10 episodes · …»)`, why.length > 5 && why.every((x) => x.length > 3) && why.filter((x) => /·/.test(x)).length >= 3, why.slice(0, 3));
    ok(`${tag}: no group is a favourite in advance`, await p.evaluate(() => !document.querySelector('.sp-found-g[aria-pressed="true"]') && !localStorage.getItem('kt.favGroups')));
    const chipsSeen = await p.$$eval('.sp-sheet .sp-found-g', (els) => els.map((e) => e.dataset.group));
    ok(`${tag}: the groups found shown as chips, recommended first`, chipsSeen.length > 5 && chipsSeen[0] === rec[0]?.key, chipsSeen);
    // (The smart card's size is what it will download: the footer's total.)
    const sizes = await p.evaluate(() => { const m = [...document.querySelectorAll('.sp-group.smart .sp-g-meta')].map((x) => x.textContent).join(' '); const f = document.querySelector('.sp-total')?.textContent ?? ''; const num = (s) => (/([\d٠-٩.,٫]+)\s*⁩?\s*(GB|MB|غيغابايت|ميغابايت)/.exec(s.replace(/[⁦⁩⁨]/g, '')) ?? [])[0]; return [num(m), num(f)]; });
    ok(`${tag}: the smart card's size equals what «Download all» takes`, !!sizes[0] && sizes[0] === sizes[1], sizes);
    if (pc) { const clip = await p.evaluate(() => { const gs = document.querySelector('.sp-groups'); const cards = [...gs.querySelectorAll('.sp-group')]; const b = gs.getBoundingClientRect(); return { n: cards.length, cut: gs.scrollHeight > gs.clientHeight + 1 || cards.some((c) => c.getBoundingClientRect().bottom > b.bottom + 1) }; });
      ok(`${tag}: every group card shown whole after «More groups» (no row cut)`, clip.n > 6 && !clip.cut, clip); }
    ok(`${tag}: group names stay left to right`, sub.ltr === 'ltr', sub);
    let r = await rows();
    ok(`${tag}: ten episodes, each from the smart pick's group`, r.length === 10 && r.every((x) => x.group === smartName && !x.missing), r.map((x) => x.group));
    ok(`${tag}: the HEVC control is a switch`, await p.evaluate(() => { const s = document.querySelector('.sp-hevc input'); return s?.getAttribute('role') === 'switch' && !s.checked; }));
    const tot = digits(await p.textContent('.sp-sheet .sp-total'));
    ok(`${tag}: the total (10 episodes and their size)`, /10/.test(tot) && /\d+(\.\d)?\s*⁩?\s*(GB|غيغابايت)/.test(tot.replace(/[⁦⁩]/g, '')), tot);
    // ---------- RTL ----------
    if (LANG === 'ar') {
      const m = await p.evaluate(() => { const row = document.querySelector('.sp-ep'); const n = row.querySelector('.sp-ep-n').getBoundingClientRect(); const main = row.querySelector('.sp-ep-main').getBoundingClientRect(); const ch = row.querySelector('.sp-change')?.getBoundingClientRect(); return { dir: getComputedStyle(document.querySelector('.sp-sheet')).direction, numRight: n.left > main.left, changeLeft: !ch || ch.right <= main.left + 1, bdi: row.querySelector('.sp-ep-rel bdi')?.getAttribute('dir') }; });
      ok(`${tag}: mirrored — the number at the right, Change at the left, names LTR`, m.dir === 'rtl' && m.numRight && m.changeLeft && m.bdi === 'ltr', m);
    }
    // ---------- a group by hand, its holes filled from another ----------
    await p.click('.sp-sheet .sp-group[data-group="ANOZU"]');
    await sleep(200); r = await rows();
    ok(`${tag}: AnoZu picked: 4–10 from it`, r.filter((x) => x.ep >= 4).every((x) => x.group === 'AnoZu'), r.map((x) => x.group));
    ok(`${tag}: 1–3 from another group, marked`, r.filter((x) => x.ep <= 3).every((x) => x.group !== 'AnoZu' && x.filled && x.tags.includes('otherGroup')), r.slice(0, 3));
    ok(`${tag}: the hand-picked group is the one chosen`, await p.evaluate(() => document.querySelector('.sp-group[data-group="ANOZU"]')?.getAttribute('aria-checked') === 'true' && document.querySelector('.sp-group.smart')?.getAttribute('aria-checked') === 'false'));
    ok(`${tag}: the season from two groups said plainly (1–3 from one, 4–10 from AnoZu)`, await p.evaluate(() => { const c = document.querySelector('.sp-compose')?.textContent ?? ''; return /AnoZu/.test(c) && /[4٤]\D+(10|١٠)/.test(c); }), await p.evaluate(() => document.querySelector('.sp-compose')?.textContent));
    ok(`${tag}: a group picked by hand is learned`, await p.evaluate(() => 'ANOZU' in (JSON.parse(localStorage.getItem('kt.settings')).seasonLearned ?? {})));
    await p.evaluate(() => document.querySelector('.sp-compose')?.scrollIntoView({ block: 'center' })); await shot('manual');
    // ---------- HEVC ----------
    await p.click('.sp-sheet .sp-group.smart'); await p.click('.sp-sheet .sp-hevc input'); await sleep(300);
    ok(`${tag}: HEVC on re-picks an HEVC line for every episode`, await settle(() => [...document.querySelectorAll('.sp-ep')].every((e) => /HEVC/.test(e.querySelector('.sp-ep-meta')?.textContent ?? '')) && /HEVC/.test(document.querySelector('.sp-group.smart')?.textContent ?? ''), 30000));
    ok(`${tag}: … and asked the sources once more for HEVC releases`, await settle(() => !document.querySelector('.sp-sheet .sp-status .spinner'), 20000));
    r = await rows(); const hevcGroup = r[0].group;
    ok(`${tag}: the HEVC line, one group for the season`, r.every((x) => x.group === hevcGroup), r.map((x) => x.group));
    await p.evaluate(() => document.querySelector('.sp-sheet .sheet-body').scrollTop = 0); await shot('hevc');
    // ---------- one episode changed ----------
    await p.click('.sp-ep[data-ep="5"] .sp-change');
    ok(`${tag}: episode 5's releases open above the sheet`, await settle(() => document.querySelectorAll('.sheet').length === 2 && document.querySelectorAll('.sp-pick .sp-cand').length > 3, 5000));
    const cands = await p.$$eval('.sp-pick .sp-cand', (els) => els.map((e) => ({ id: e.dataset.id, on: e.getAttribute('aria-checked') === 'true', group: e.querySelector('b')?.textContent ?? '', title: e.querySelector('.sp-c-title')?.textContent ?? '' })));
    ok(`${tag}: the current pick first and marked`, cands[0].on && cands[0].group === hevcGroup, cands[0]);
    const other = cands.find((c) => c.group === 'VARYG') ?? cands.find((c) => c.group !== hevcGroup);
    const heads = await p.$$eval('.sp-pick .sp-c-group', (els) => els.map((e) => e.textContent));
    const srcs = await p.$$eval('.sp-pick .sp-c-src', (els) => els.map((e) => e.textContent));
    ok(`${tag}: every release of the episode, group by group (the stand-in's Lumen too), each with its source`, heads.length > 5 && new Set(heads).size === heads.length && heads.includes('Lumen') && heads[0] === hevcGroup && srcs.length === cands.length && srcs.some((x) => /Stand-in/.test(x)) && srcs.some((x) => /Nyaa/.test(x)), [heads, srcs.slice(0, 3)]);
    await shot('candidates');
    await p.click(`.sp-pick .sp-cand[data-id="${other.id}"]`); await sleep(250);
    r = await rows(); const e5 = r.find((x) => x.ep === 5);
    ok(`${tag}: episode 5 now from ${other.group}, marked chosen, the rest unchanged`, e5.group === other.group && e5.tags.includes('manual') && r.filter((x) => x.ep !== 5).every((x) => x.group === hevcGroup) && await p.evaluate(() => document.querySelectorAll('.sheet').length === 1), e5);
    // ---------- the preferred groups ----------
    await p.click('.sp-sheet .sp-hevc input'); await sleep(200);
    const still = async () => { await sleep(700); await settle(() => !document.querySelector('.sp-sheet .sp-status .spinner'), 20000); await sleep(200); };
    const chip = async (key) => { await p.click(`.sp-found-g[data-group="${key}"]`); await still(); };
    // (The list changed elsewhere — in Settings, by a star on another page.)
    const put = async (...names) => { await p.evaluate((l) => { localStorage.setItem('kt.favGroups', JSON.stringify(l.map((name) => ({ name, only: 'anime' })))); window.dispatchEvent(new Event('kt-favourites')); }, names); await still(); };
    const favs = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.favGroups') ?? '[]').map((x) => `${x.name}:${x.only ?? ''}`).join(', '));
    // (A chip found tapped: added to the end of the order; tapped again: out.)
    await chip('JUDAS');
    ok(`${tag}: a found group's chip makes it a favourite, for anime only, and the season is taken from it`, await favs() === 'Judas:anime' && await p.evaluate(() => { const c = document.querySelector('.sp-found-g[data-group="JUDAS"]'); return c.getAttribute('aria-pressed') === 'true' && !!c.querySelector('.sp-found-n') && /Judas/.test(document.querySelector('.sp-group.smart').textContent); }), await favs());
    await chip('JUDAS');
    ok(`${tag}: … and a second tap takes it out`, await favs() === '' && await p.evaluate(() => document.querySelector('.sp-found-g[data-group="JUDAS"]').getAttribute('aria-pressed') === 'false'));
    await put('AnoZu');
    ok(`${tag}: a smart pick composed from two groups (AnoZu the favourite; 1–3 from another)`, await p.evaluate(() => { const c = document.querySelector('.sp-compose')?.textContent ?? ''; return /AnoZu/.test(c) && document.querySelector('.sp-group.smart').getAttribute('aria-checked') === 'true'; }));
    await p.evaluate(() => document.querySelector('.sp-groups').scrollIntoView({ block: 'start' })); await shot('compose');
    await put(); await chip('ERAIRAWS'); await chip('VARYG'); await chip('TOONSHUB');
    let card = await p.textContent('.sp-group.smart');
    ok(`${tag}: Erai-raws starred first → the smart pick takes it, «your 1st favourite here»`, /Erai-raws/.test(card) && /1st favourite|الأولى/.test(card), card);
    r = await rows(); ok(`${tag}: … for every episode but the one set by hand`, r.filter((x) => x.ep !== 5).every((x) => x.group === 'Erai-raws'), r.map((x) => x.group));
    const three = await favs(); ok(`${tag}: the list kept in the order of the taps, the chips numbered by it`, three === 'Erai-raws:anime, VARYG:anime, ToonsHub:anime' && digits(await p.textContent('.sp-found-g[data-group="TOONSHUB"] .sp-found-n')) === '3', three);
    await p.evaluate(() => { const g = document.querySelector('.sp-groups'); g.scrollTop = 0; g.scrollIntoView({ block: 'start' }); }); await shot('prefer');
    await put('Nobody Subs', 'ToonsHub');
    card = await p.textContent('.sp-group.smart');
    ok(`${tag}: a favourite not found is passed over → ToonsHub, the first of those that are here`, /ToonsHub/.test(card) && /1st favourite|الأولى/.test(card), card);
    await p.click('.sp-favs'); ok(`${tag}: «Edit the list» opens it over the sheet, both in it`, await settle(() => document.querySelectorAll('.fav-sheet .fav-row').length === 2, 5000)); await shot('list');
    await p.evaluate(() => document.querySelector('.fav-sheet .sheet-head .icon-btn')?.click()); await settle(() => !document.querySelector('.fav-sheet'), 5000);
    await put('Erai-raws', 'VARYG', 'ToonsHub');
    // ---------- no label out of its box ----------
    const au = await A.run(p, { pc, rtl: LANG === 'ar', kinds: ['overflow-label', 'stray-text', 'missing-label', 'empty-icon'], scope: '.sp-sheet' });
    ok(`${tag}: no label leaves its box, nothing unlabelled`, !au.length, au);
    // ---------- Download all ----------
    const want = await p.$$eval('.sp-ep', (els) => els.map((e) => Number(e.dataset.ep)));
    await p.click('.sp-sheet .sp-go');
    ok(`${tag}: «Download all» hands all ten to the download entry`, await settle(() => window.__added.length === 10, 20000), await p.evaluate(() => window.__added.length));
    const added = await p.evaluate(() => window.__added.map((o) => ({ ep: o.meta?.episode, magnet: o.source?.magnet ?? '', title: o.meta?.title })));
    ok(`${tag}: one per episode 1–10, the show named`, JSON.stringify(added.map((x) => x.ep).sort((a, b) => a - b)) === JSON.stringify(want) && added.every((x) => /Hitorigoto|Apothecary/.test(x.title)), added);
    ok(`${tag}: episode 5 with the release chosen for it`, added.find((x) => x.ep === 5)?.magnet.includes(other.id), added.find((x) => x.ep === 5));
    ok(`${tag}: the sheet closes when all were added`, await settle(() => !document.querySelector('.sp-sheet'), 5000));
    ok(`${tag}: the groups downloaded from are learned (a small map)`, await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('kt.settings')).seasonLearned ?? {}; return 'ERAIRAWS' in m && Object.keys(m).length <= 20; }));
    // ---------- nothing found ----------
    ok(`${tag}: opens again, the favourites on their chips`, await open() && await settle(() => document.querySelectorAll('.sp-found-g[aria-pressed="true"]').length === 3 && !document.querySelector('.sp-sheet .sp-status .spinner'), 30000));
    ok(`${tag}: the starred chips first in the list's order; a learned group says so on its card, with «Forget learned groups»`, await p.evaluate(() => !!document.querySelector('.sp-forget') && document.querySelectorAll('.sp-found-g[data-group="ERAIRAWS"] svg').length === 1 && [...document.querySelectorAll('.sp-found-g')].slice(0, 3).map((e) => e.dataset.group).join() === 'ERAIRAWS,VARYG,TOONSHUB' && /used before|سبق استخدامها|以前|전에/.test(document.querySelector('.sp-group[data-group="ERAIRAWS"] .sp-g-reason')?.textContent ?? '')));
    await p.evaluate(() => document.querySelector('.sp-prefer').scrollIntoView({ block: 'center' })); await shot('learned');
    await p.click('.sp-forget'); await sleep(300);
    ok(`${tag}: … which forgets them`, await p.evaluate(() => !document.querySelector('.sp-forget') && !Object.keys(JSON.parse(localStorage.getItem('kt.settings')).seasonLearned ?? {}).length));
    await p.evaluate(() => document.querySelector('.sp-sheet .sheet-head .icon-btn')?.click()); await sleep(300);
    net.feed = EMPTY; await p.evaluate(() => { globalThis.__spEmpty = true; });
    ok(`${tag}: opens again`, await open());
    ok(`${tag}: nothing found → the empty state with «Download episode by episode»`, await settle(() => !!document.querySelector('.sp-empty .btn.primary'), 30000));
    await shot('none');
    await p.click('.sp-empty .btn.primary');
    ok(`${tag}: … which opens the per-episode download`, await settle(() => !document.querySelector('.sp-sheet') && !!document.querySelector('.sheet .num-row'), 5000));
    // ---------- no source installed ----------
    await p.evaluate((S) => { const st = JSON.parse(localStorage.getItem('kt.settings')); st.addons = st.addons.filter((x) => !S.includes(x)); localStorage.setItem('kt.settings', JSON.stringify(st)); }, SOURCES);
    await p.reload(); await settle(() => !!document.querySelector('.ep-dl-menu'), 20000);
    ok(`${tag}: no source installed → said so, with the way to the add-ons`, await open() && await settle(() => !!document.querySelector('.sp-empty .sp-addons'), 30000));
    await shot('nosource');
    await p.click('.sp-empty .sp-addons');
    ok(`${tag}: … which opens the add-ons page`, await settle(() => location.hash.startsWith('#/settings/addons'), 8000));
    // ---------- every aired episode here: «Season downloaded», off ----------
    await p.evaluate((ID) => { const name = (n) => `[Grp] Kusuriya no Hitorigoto 3rd Season - ${String(n).padStart(2, '0')} [1080p].mkv`; sessionStorage.setItem('sp-had', JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ id: `h${i}`, kind: 'torrent', name: name(i + 1), source: { magnet: 'magnet:?xt=urn:btih:' + String(i).repeat(40) }, dir: '/d', state: 'done', done: 1e9, total: 1e9, downSpeed: 0, upSpeed: 0, addedAt: Date.now(), files: [{ index: 0, path: name(i + 1), size: 1e9, done: 1e9, priority: 1 }], meta: { anilistId: ID, title: 'Kusuriya no Hitorigoto 3rd Season', episode: i + 1 } })))); }, ID);
    await p.evaluate((ID) => { location.hash = `#/anime/${ID}`; }, ID); await p.reload(); await settle(() => !!document.querySelector('.tv-actions .ep-dl-menu'), 20000);
    { let b = await season(); for (let i = 0; i < 20 && !b.off; i++) { await sleep(400); b = await season(); } ok(`${tag}: all here → «Season downloaded», off`, b.off && b.text === (LANG === 'ar' ? 'تم تنزيل الموسم' : 'Season downloaded'), b); await shot('all-here'); }
    ok(`${tag}: no page errors`, !errs.length, errs.slice(0, 3));
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
