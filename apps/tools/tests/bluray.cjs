// node tests/bluray.cjs [--shots <dir>]: finding Blu-ray releases faster, with made-up releases and fakes only.
// Off the page (src/streams/bluray.ts and its users, compiled with stubs): the detector over a table of names — «BD» as
// a token, BDRip, BDMV, BDRemux, BluRay, Blu-ray, UHD and Remux unless web, ブルーレイ — and the names it must not take
// (WEB-DL, BDSM, a screener, a group with «bd» inside a word); the stable «Blu-ray first» split; the chip kept per
// place; «Blu-ray first» in the anime ranking (the episode pick and the season download's line and batch) and in the
// stream pick (the first stream, a pattern, the best by score — cached and the source order kept among the Blu-ray
// ones, a cam never taken for one). In the app (dist/): a film's stream list with a stand-in add-on — the «Blu-ray»
// chip with its count, on: only Blu-ray rows, kept after reopening; none left (720p): said in words with «Show all
// releases», which brings every row back; the «BD» tag; Settings → Streaming's «Blu-ray first» switch (off by
// default) and, on, the Blu-ray rows first and the recommended row a Blu-ray one; English and Arabic (mirrored), a
// phone 390 wide (48 px targets) and a computer 1280 wide. Shots at scale 2 only with --shots.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
const args = process.argv.slice(2); const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const STUBS = {
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
  siteFault: `export const siteFault = async (_r, _u, other) => new Error(other);`,
  native: `export const nativePlatform = () => 'web';`, db: `export const db = {};`, http: `export const request = () => { throw new Error('no network'); }; export const addonFetch = request;`,
  anilist: `export const idsOf = () => ({}); export const titlesOf = (a) => a.synonyms ?? []; export const episodeArt = () => undefined;`,
  'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = (x) => x;`, 'anime/addonHealth': `export const noteHealth = () => {};`,
  'streams/gather': `export const sourcesFor = () => { throw new Error('no sources'); }; export const SOURCE_TIMEOUT = 1;`,
  engine: `export const getEngine = () => ({});`, 'ui/dom': `export const toast = () => {};`, i18n: `export const t = (k) => k;`,
  'engine/localPath': `export const localPathOf = () => '';`, 'releases/favourites': `export const placeOf = () => () => Infinity;`,
};
const REAL = new Set(['streams/bluray', 'streams/pick', 'streams/score', 'streams/regexMatch', 'streams/parse', 'streams/trust', 'streams/langs', 'streams/cached', 'streams/mode', 'streams/dead', 'anime/providers', 'anime/anitomy', 'anime/seasonPack', 'anime/epIndex', 'releases/ahead', 'releases/groups', 'releases/ofTitle']);
const stubPlugin = { name: 'stubs', setup(b) {
  // (Only the modules under test are real; any other one is a stub — listed, or empty when only a dynamic import this
  // test does not take reaches it.)
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return REAL.has(rel) ? undefined : { path: rel, namespace: 'stub' }; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] ?? 'export {};', loader: 'js' }));
} };
globalThis.__settings = { addons: [], subLangs: [] };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis;

async function offPage() {
  const entry = `export * as B from './streams/bluray'; export * as K from './streams/pick'; export * as SC from './streams/score'; export * as P from './anime/providers'; export * as SP from './anime/seasonPack';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error', loader: { '.woff2': 'empty', '.ttf': 'empty', '.png': 'empty', '.svg': 'empty' } });
  const { B, K, SC, P, SP } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  // ---------- the detector ----------
  const YES = ['[Group] Made-up Show - 05 (BD 1080p) [ABCD1234].mkv', '[Group] Made-up Show (BD1080p HEVC FLAC)', 'Made.Up.Film.2001.1080p.BluRay.x264-GRP', 'Made Up Film 2001 1080p Blu-ray Remux AVC DTS-HD',
    'Made.Up.Show.S01.1080p.BDRip.x265-GRP', 'Made Up Show [BD-Rip][1080p]', 'Made Up Film 2001 BDMV 2160p UHD', 'Made.Up.Film.2001.BDRemux.1080p', '[Group] Made-up Show [BD-BOX] [1080p]', 'Made.Up.Film.BD25',
    'Made.Up.Film.2001.2160p.UHD.HDR.x265-GRP', 'Made.Up.Film.2001.1080p.Remux.AVC.TrueHD', 'Made Up Film 2001 1080p BRRip', 'メイドアップ ブルーレイ 1080p', 'made_up_show_bd_1080p.mkv', 'Made Up Show (Blu Ray 1080p)',
    'Made.Up.Film.2001.1080p.BluRayRip.x264', 'Made.Up.Film.2001.1080p.BluRayRemux', '[字幕组] 虚构的番 [蓝光][1080P]', '[字幕組] 虛構番 [藍光]', '메이드업 블루레이 1080p'];
  const NO = ['[Group] Made-up Show - 05 (1080p) [WEB-DL].mkv', 'Made.Up.Film.2001.1080p.WEB-DL.DDP5.1-GRP', 'Made.Up.Film.2001.2160p.UHD.WEB-DL.DV-GRP', 'Made.Up.Film.2001.1080p.WEBRip.Remux', 'Made Up Show HDTV 720p',
    '[Abdul] Made-up Show - 05 (1080p)', '[BDFans] Made-up Show - 05 (1080p)', 'Made.Up.Film.2001.BDSCR.x264', 'Made Up Film BD-SCR', 'Made.Up.BDSM.Doc.2001.1080p.WEB', 'Made Up Show cbd oil 720p', 'Made-up Show - 05 (1080p) [CR]',
    'Made.Up.Show.S01.DVD.Remux', 'Made.Up.Show.S01.1080p.HDTVRip.Remux', 'Made.Up.Film.2160p.UHDTV.x265', '', null];
  ok('detector: Blu-ray names found (BD token, BDRip, BDMV, BDRemux, BluRay, Blu-ray, UHD, Remux, BRRip, ブルーレイ)', YES.every((x) => B.isBluRay(x)), YES.filter((x) => !B.isBluRay(x)));
  ok('detector: not WEB-DL, a web UHD or remux, HDTV, «bd» inside a word or a group, a screener, BDSM', NO.every((x) => !B.isBluRay(x)), NO.filter((x) => B.isBluRay(x)));
  ok('the score reads the same: «BD 1080p» is a BluRay source, «WEB-DL» not, a disc screener a screener', SC.sourceOf('[Group] Show - 05 (BD 1080p)') === 'BluRay' && SC.sourceOf('Film 1080p WEB-DL') === 'WEB-DL' && SC.sourceOf('Film BDSCR') === 'SCR');
  ok('the anime tags read the same: «BD» on a «BDMV» release, none on WEB-DL', P.releaseTags({ title: '[G] Show BDMV 1080p', seeders: 1, accuracy: 'medium' }).some((x) => x.id === 'bd') && !P.releaseTags({ title: '[G] Show WEB-DL 1080p', seeders: 1, accuracy: 'medium' }).some((x) => x.id === 'bd'));

  // ---------- the split and the chip's memory ----------
  const xs = ['a WEB', 'b BD', 'c WEB', 'd BluRay', 'e HDTV'];
  ok('Blu-ray first: a stable split (each side in its order)', eq(B.bluRayFirst(xs, (x) => x), ['b BD', 'd BluRay', 'a WEB', 'c WEB', 'e HDTV']));
  ok('Blu-ray first: nothing to move — the same list back', B.bluRayFirst(['a WEB', 'c WEB'], (x) => x).join() === 'a WEB,c WEB');
  ok('the chip: off by default in each place', !B.bdOnly('anime') && !B.bdOnly('streams') && !B.bdOnly('search'));
  B.setBdOnly('anime', true); ok('the chip: kept per place (anime on, the stream list still off)', B.bdOnly('anime') && !B.bdOnly('streams'));
  B.setBdOnly('anime', false); ok('the chip: off again forgets it', !B.bdOnly('anime') && !('anime' in JSON.parse(ls['kt.bd.only'])));

  // ---------- anime: the ranking and the automatic picks ----------
  const tr = (title, o = {}) => ({ title, hash: title.length.toString(16).padStart(40, '0') + title, link: 'magnet:', size: 1e9, seeders: 50, leechers: 0, downloads: 0, accuracy: 'medium', provider: 'Nyaa', resolution: '1080p', ...o });
  const rs = [tr('[Web] Show - 05 (1080p) [WEB-DL]', { seeders: 900 }), tr('[Disc] Show - 05 (BD 1080p)', { seeders: 30 }), tr('[Other] Show - 05 (1080p)', { seeders: 400 })];
  ok('anime ranking, «Blu-ray first» off: the existing order (seeders lead here)', P.rank(rs, '1080', false)[0].title.includes('[Web]'));
  const on = P.rank(rs, '1080', true).map((r) => r.title.slice(1, 5));
  ok('anime ranking, on: the Blu-ray release first, the rest in the existing order', eq(on, ['Disc', 'Web]', 'Othe']), on);
  { const dead = [tr('[Web] Show - 05 (1080p) [WEB-DL]', { seeders: 900 }), tr('[Disc] Show - 05 (BD 1080p)', { seeders: 0 })];
    ok('anime ranking, on: a Blu-ray release nobody seeds stays after one that plays', P.rank(dead, '1080', true)[0].title.includes('[Web]'));
    const unsure = [tr('[Web] Show - 05 (1080p) [WEB-DL]', { accuracy: 'high' }), tr('[Disc] Show (BD 1080p)', { accuracy: 'low' })];
    ok('anime ranking, on: a doubtful Blu-ray match stays after a sure one', P.rank(unsure, '1080', true)[0].title.includes('[Web]')); }
  globalThis.__settings.bluRayFirst = true;
  ok('anime ranking follows the setting by default (the release sheet, the best row, the auto download and the range use it)', P.rank(rs, '1080')[0].title.includes('[Disc]'));
  globalThis.__settings.bluRayFirst = false;

  // ---------- the season download's default ----------
  const SH = { titles: ['Test Show'], season: 1, episodes: 6, aired: 6 }; let hn = 0;
  const ep = (grp, n, kind, seeders) => { const h = (++hn).toString(16).padStart(40, '0'); return { title: `[${grp}] Test Show - ${String(n).padStart(2, '0')} (${kind} 1080p)`, hash: h, link: 'magnet:?xt=urn:btih:' + h, size: 1400 * 2 ** 20, seeders, leechers: 0, downloads: 0, accuracy: 'medium', provider: 'Nyaa' }; };
  const pool = [...[1, 2, 3, 4, 5, 6].map((n) => ep('Webby', n, 'WEB-DL', 900)), ...[1, 2, 3, 4, 5, 6].map((n) => ep('Discy', n, 'BD', 4))];
  const off = SP.planSeason(SH, pool, {}); const bdOn = SP.planSeason(SH, pool, { bluRay: true });
  ok('season download, off: the line the score picks (the well-seeded web one)', off.primary?.groupKey === 'WEBBY', off.primary?.groupKey);
  ok('season download, «Blu-ray first»: the Blu-ray line, every episode from it', bdOn.primary?.groupKey === 'DISCY' && bdOn.entries.every((e) => e.group === 'Discy'), bdOn.primary?.groupKey);
  ok('season download: the scores themselves unchanged (it only orders)', eq([...off.scores.values()].map((x) => Math.round(x.total)), [...bdOn.scores.values()].map((x) => Math.round(x.total))));
  const pref = SP.planSeason(SH, pool, { bluRay: true, prefer: ['Webby'] });
  ok('season download: a group typed in the preferred list still comes first (it composes)', pref.primary?.groupKey === 'WEBBY', pref.primary?.groupKey);

  // ---------- the stream pick ----------
  const st = (id, title, o = {}) => ({ sourceId: o.src ?? 'a', sourceName: o.src ?? 'a', sourceKind: 'addon', name: o.name ?? 'Add-on', title, url: `https://example.test/${id}.mkv`, resolution: o.res ?? 1080, size: o.size ?? 4e9, release: { title }, ...o });
  const streams = [st('w', 'Film 2001 1080p WEB-DL', { src: 'a' }), st('b', 'Film 2001 1080p BluRay', { src: 'b' }), st('c', 'Film 2001 1080p HDCAM BluRay', { src: 'a' })];
  const prefs = (mode, x = {}) => K.normalizePick({ streamAutoPlayMode: mode, ...x });
  const pick = (mode, bluRay, x) => K.pickStream(streams, { prefs: prefs(mode, x), torrents: false, bluRay }).then((r) => r.pick?.url.split('/').pop());
  ok('first stream, off: the first', (await pick('FIRST_STREAM', false)) === 'w.mkv');
  ok('first stream, «Blu-ray first»: the first Blu-ray one', (await pick('FIRST_STREAM', true)) === 'b.mkv');
  ok('a pattern, «Blu-ray first»: the first Blu-ray one among those that match', (await pick('REGEX_MATCH', true, { streamAutoPlayRegex: '1080p' })) === 'b.mkv');
  ok('best by score, «Blu-ray first»: a Blu-ray one — never the cam that says BluRay', (await pick('BEST', true)) === 'b.mkv');
  { const r = await K.pickStream(streams, { prefs: prefs('BEST'), torrents: false, bluRay: true });
    ok('best by score: the list to fail over to keeps the Blu-ray ones first', r.ready[0].url.endsWith('b.mkv') && r.ready.length === 3, r.ready.map((x) => x.url)); }
  { const two = [st('b1', 'Film 2001 720p BDRip', { src: 'y', res: 720, size: 2e9 }), st('b2', 'Film 2001 1080p BluRay', { src: 'z' }), st('w1', 'Film 2001 2160p WEB-DL', { src: 'x', res: 2160, size: 2e10 })];
    const ord = await K.pickStream(two, { prefs: prefs('BEST', { streamFollowOrder: true }), torrents: false, bluRay: true });
    const free = await K.pickStream(two, { prefs: prefs('BEST'), torrents: false, bluRay: true });
    ok('best by score with «Follow my order»: the Blu-ray release of the source placed higher (it composes)', ord.pick?.url.endsWith('b1.mkv'), ord.pick?.url);
    ok('best by score without it: the better-scored Blu-ray release', free.pick?.url.endsWith('b2.mkv'), free.pick?.url); }
  { const web = [st('w', 'Film 2001 1080p WEB-DL'), st('v', 'Film 2001 720p WEBRip', { res: 720 })];
    const r = await K.pickStream(web, { prefs: prefs('BEST'), torrents: false, bluRay: true });
    ok('no Blu-ray at all: the usual best pick', r.pick?.url.endsWith('w.mkv'), r.pick?.url); }
  globalThis.__settings.bluRayFirst = true;
  ok('the pick follows the setting when not told', (await K.pickStream(streams, { prefs: prefs('FIRST_STREAM'), torrents: false })).pick?.url.endsWith('b.mkv'));
  globalThis.__settings.bluRayFirst = false;
  ok('the setting is off by default', K.bluRayFirstSetting() === false);
}

// ---------- in the app ----------
const BD_STREAMS = [
  { name: 'Good 2160p', title: 'Made Up Film 2001 2160p WEB-DL DV HDR10 HEVC\n💾 14 GB', url: 'https://good.example.test/v2160.mkv' },
  { name: 'Good 1080p', title: 'Made Up Film 2001 1080p WEB-DL x264\n💾 4 GB', url: 'https://good.example.test/w1080.mkv' },
  { name: 'Good 1080p', title: 'Made Up Film 2001 1080p BluRay x264 DTS\n💾 9 GB', url: 'https://good.example.test/b1080.mkv' },
  { name: 'Good 2160p', title: 'Made Up Film 2001 2160p BDRemux HEVC\n💾 40 GB', url: 'https://good.example.test/r2160.mkv' },
  { name: 'Good 720p', title: 'Made Up Film 2001 720p WEBRip AAC\n💾 1.4 GB', url: 'https://good.example.test/v720.mp4' },
];
async function inApp() {
  const { chromium } = require('playwright'); const F = require('./homefix.cjs'); const G = require('./gapcheck.cjs');
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const VPS = [{ n: 'phone390', w: 390, h: 844, dpr: 2, langs: ['en', 'ar'] }, { n: 'pc1280', pc: true, w: 1280, h: 860, dpr: 2, langs: ['en'] }];
  try {
    for (const vp of VPS) for (const lang of vp.langs) {
      const tag = `${lang} ${vp.n}`; const ar = lang === 'ar'; const min = vp.pc ? 28 : 48;
      const { ctx, p } = await F.open(br, { ...vp, lang, settings: { uiMode: 'dark', addons: ['player', 'anime', 'tv'], playerWith: 'app' } });
      // (Settings changed by the walk kept over a reload: the fixture writes its own at each load, these go over them.)
      await ctx.addInitScript(() => { const o = sessionStorage.getItem('bd.over'); if (o) localStorage.setItem('kt.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.settings') || '{}'), ...JSON.parse(o) })); });
      const shot = async (name) => { if (!SHOTS) return; await p.waitForTimeout(600); await p.screenshot({ path: path.join(SHOTS, `bluray-${name}-${vp.n}-${lang}.png`) }); };
      await ctx.route(/example\.test\//, (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/manifest.json')) return r.fulfill({ headers: F.cors, json: { id: 'test.good', name: 'Good source', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } }); return r.fulfill({ headers: F.cors, json: { streams: BD_STREAMS } }); });
      await ctx.route(/torrentio\.strem\.fun\//, (r) => r.fulfill({ headers: F.cors, json: { streams: [] } }));
      await ctx.route(/v3-cinemeta\.strem\.io\/meta\/movie\//, (r) => r.fulfill({ headers: F.cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Made Up Film', genres: ['Drama'], year: '2001', runtime: '101 min' } } }));
      await p.goto(`${base}#/settings/anime`); await p.waitForSelector('.repo-add input'); await p.waitForTimeout(400);
      await p.fill('.repo-add input', 'https://good.example.test/manifest.json'); await p.click('.repo-add button'); await p.waitForFunction(() => document.body.innerText.includes('Good source'), null, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
      const open = async () => { await p.evaluate(() => { location.hash = '#/tv/movie/tt0000777'; }); await p.waitForSelector('.tv-movie'); await p.click('.tv-more-btn'); await p.click('.th-choose'); await p.waitForSelector('.stream-group[data-source="stremio:test.good"] .result-row', { timeout: 15000 }); await p.waitForFunction(() => !document.querySelector('.stream-group.s-loading'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(400); if (await p.$('.src-filter-btn[aria-expanded=false]')) await p.click('.src-filter-btn'); };
      const titles = () => p.$$eval('.stream-group[data-source="stremio:test.good"] .result-title', (xs) => xs.map((x) => x.textContent));
      await open();
      const chip = await p.$eval('.bd-chip', (b) => { const r = b.getBoundingClientRect(); return { on: b.classList.contains('on'), pressed: b.getAttribute('aria-pressed'), text: b.textContent, n: b.querySelector('.bd-n').textContent, h: Math.round(r.height), first: b.closest('.stream-filters').querySelector('.chip') === b }; });
      ok(`${tag}: the «Blu-ray» chip first in the filters, off, with its count (2)`, !chip.on && chip.pressed === 'false' && chip.first && (chip.n === '2' || chip.n === '٢') && chip.text.includes(ar ? 'بلو-راي' : 'Blu-ray'), chip);
      ok(`${tag}: the chip is ${min} px tall at least`, chip.h >= min, chip.h);
      if (vp.pc) { const row = await p.evaluate(() => { const c = [...document.querySelectorAll('.stream-filters .chip')].filter((x) => x.offsetParent); return c.slice(0, 3).map((x) => Math.round(x.getBoundingClientRect().top)); });
        ok(`${tag}: the filter chips one wrapping row — the Blu-ray chip not alone on its line`, row.length >= 3 && row[0] === row[1] && row[1] === row[2], row); }
      else { await p.setViewportSize({ width: 360, height: vp.h }); await p.click('.src-name-btn'); await p.waitForTimeout(300);
        const nf = await p.evaluate(() => { const f = document.querySelector('.sheet .torrent-name'); const i = f.querySelector('.search-input').getBoundingClientRect(); const b = f.querySelector('.btn'); const fr = f.getBoundingClientRect(); return { field: Math.round(i.width), form: Math.round(fr.width), btnRight: Math.round(b.getBoundingClientRect().right), btnLeft: Math.round(b.getBoundingClientRect().left), fl: Math.round(fr.left), frr: Math.round(fr.right), cut: b.querySelector('.btn-label').scrollWidth > b.querySelector('.btn-label').clientWidth };});
        ok(`${tag}: on a 360 px phone the name field keeps ${nf.field} of ${nf.form} px (40 % at least), the button inside the row`, nf.field >= nf.form * 0.4 && nf.btnLeft >= nf.fl - 1 && nf.btnRight <= nf.frr + 1, nf);
        await shot('name-360'); await p.setViewportSize({ width: vp.w, height: vp.h }); await p.click('.src-filter-btn'); await p.waitForTimeout(200); }
      const tags = await p.$$eval('.stream-group[data-source="stremio:test.good"] .result-row', (rs) => rs.map((r) => [...r.querySelectorAll('.t-src')].map((x) => x.textContent).join()));
      ok(`${tag}: the Blu-ray rows carry their source tag (BluRay, REMUX); the web rows WEB-DL`, tags.filter((x) => /BluRay|REMUX|BD/.test(x)).length === 2 && tags.filter((x) => /WEB/.test(x)).length === 3, tags);
      await shot('chip-off');
      await p.click('.bd-chip'); await p.waitForTimeout(250);
      const onRows = await titles();
      ok(`${tag}: on — only the Blu-ray rows`, onRows.length === 2 && onRows.every((x) => /BluRay|BDRemux/.test(x)), onRows);
      ok(`${tag}: on — the chip pressed`, await p.$eval('.bd-chip', (b) => b.classList.contains('on') && b.getAttribute('aria-pressed') === 'true'));
      { const f = await G.check(p, { pc: !!vp.pc, rtl: ar }); for (const x of f) console.log(`GAP ${tag} | ${x}`); ok(`${tag}: no controls touching`, !f.length, f); }
      ok(`${tag}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (ar) { const d = await p.evaluate(() => { const c = document.querySelector('.bd-chip').getBoundingClientRect(); const sh = document.querySelector('.stream-filters').getBoundingClientRect(); return { dir: document.documentElement.dir, right: Math.round(sh.right - c.right), left: Math.round(c.left - sh.left) }; }); ok(`${tag}: mirrored — the chip at the start (the right)`, d.dir === 'rtl' && d.right < d.left, d); }
      await shot('chip-on');
      // (Kept: the sheet shut and opened again, the chip still on.)
      await p.keyboard.press('Escape'); await p.waitForTimeout(300); await open();
      ok(`${tag}: the chip kept after reopening`, await p.$eval('.bd-chip', (b) => b.classList.contains('on')) && (await titles()).length === 2);
      // (Nothing left: 720p has no Blu-ray release.)
      await p.locator('.stream-qual-chips .chip', { hasText: '720' }).click(); await p.waitForTimeout(250);
      const empty = await p.$eval('.bd-empty', (e) => ({ text: e.innerText, btn: e.querySelector('.bd-show-all')?.getBoundingClientRect().height })).catch(() => null);
      ok(`${tag}: none left — said in words, with «Show all releases»`, !!empty && empty.text.includes(ar ? 'لا توجد إصدارات بلو-راي هنا' : 'No Blu-ray releases here') && empty.btn >= (vp.pc ? 28 : 48), empty);
      ok(`${tag}: the chip says 0`, ['0', '٠'].includes(await p.$eval('.bd-chip .bd-n', (e) => e.textContent)));
      await shot('chip-empty');
      await p.click('.bd-show-all'); await p.waitForTimeout(250);
      ok(`${tag}: «Show all releases» — the chip off, the 720p row back, the empty note gone`, !(await p.$eval('.bd-chip', (b) => b.classList.contains('on'))) && (await titles()).length === 1 && !(await p.$('.bd-empty')));
      await p.locator('.stream-qual-chips .chip').first().click(); await p.waitForTimeout(200);
      // (Settings → Streaming: «Blu-ray first», a switch, off; on, the Blu-ray rows first and a Blu-ray recommended row.)
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      await p.goto(`${base}#/settings/streaming`); await p.waitForFunction((l) => [...document.querySelectorAll('#streaming label')].some((x) => x.textContent.includes(l)), ar ? 'بلو-راي أولًا' : 'Blu-ray first', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(400);
      const row = await p.evaluate((label) => { const l = [...document.querySelectorAll('#streaming label')].find((x) => x.textContent.includes(label) && x.querySelector('input')); if (!l) return null; const i = l.querySelector('input'); const prev = l.previousElementSibling?.textContent ?? ''; l.scrollIntoView({ block: 'center' }); const r = l.getBoundingClientRect(); return { role: i.getAttribute('role'), type: i.type, checked: i.checked, h: Math.round(r.height), prev }; }, ar ? 'بلو-راي أولًا' : 'Blu-ray first');
      ok(`${tag}: Settings → Streaming has «Blu-ray first», a switch, off by default, next to the source order`, !!row && row.role === 'switch' && !row.checked && /source order|ترتيب مصادري/.test(row.prev), row);
      { const g = await p.evaluate((label) => { const l = [...document.querySelectorAll('#streaming label')].find((x) => x.textContent.includes(label) && x.querySelector('input')); const a = l.previousElementSibling.getBoundingClientRect(), b = l.getBoundingClientRect(), c = l.nextElementSibling.getBoundingClientRect(); return { above: Math.round(b.top - a.bottom), below: Math.round(c.top - b.bottom) }; }, ar ? 'بلو-راي أولًا' : 'Blu-ray first');
        ok(`${tag}: no wider gap above «Blu-ray first» than below it`, Math.abs(g.above - g.below) <= 1, g); }
      await shot('setting-row');
      await p.evaluate(() => sessionStorage.setItem('bd.over', JSON.stringify({ bluRayFirst: true }))); await p.reload(); await p.waitForTimeout(500);
      await open();
      const first = await titles(); const rec = await p.$eval('.stream-rec .result-row .result-title', (e) => e.textContent).catch(() => '');
      ok(`${tag}: «Blu-ray first» on — the Blu-ray rows first, the others after in their order`, /BluRay/.test(first[0]) && /BDRemux/.test(first[1]) && /2160p WEB-DL/.test(first[2]) && /1080p WEB-DL/.test(first[3]), first);
      ok(`${tag}: … and the recommended row is a Blu-ray release`, /BluRay|BDRemux/.test(rec), rec);
      await shot('first-on');
      ok(`${tag}: no native dialog, no page error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
  } finally { await br.close(); web.close(); }
}

(async () => {
  await offPage();
  if (!args.includes('--no-app')) await inApp();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
