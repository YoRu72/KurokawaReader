// node tests/trailerwalk.cjs [en|ar] [--shots <dir>] : a title's trailer played in the app (src/views/trailer.ts), on a
// pretend computer shell, with made-up titles only (no site is reached; the downloads are the fake shell's):
//   - the Video add-on off: «Trailer» opens the YouTube page, as before; nothing is downloaded.
//   - on: the player's own screen at once, «Getting the trailer…» with how far; one download of the trailer, into the
//     app's cache folder, joined at 720p (yt-dlp's arguments as built), named trailer-<id>-720p.
//   - the joined download failing: once more as one progressive MP4; that failing too: «The trailer could not be played»
//     with Try again, «Watch on YouTube» (the page opened, the screen gone) and Back.
//   - a download that finishes: the app's player takes over; kept, so a second «Trailer» downloads nothing.
//   - Back while it downloads: the download removed, the page as it was.
//   - an anime's page: «Trailer» among the links, a button (no link out) that does the same.
// Phone 390×844 and computer 1258×860, dark; shots only with --shots (scale 2).
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const YT = 'abcdefghijk';
const META = { id: 'tt3100007', imdb_id: 'tt3100007', type: 'movie', name: 'Paper Lanterns', poster: 'https://img.example/poster/2.png', background: 'https://img.example/bg/2.png', releaseInfo: '2019', genres: ['Drama'], runtime: '101 min', description: 'A made-up film.', trailers: [{ source: YT, type: 'Trailer' }] };
const NOW = Math.floor(Date.now() / 1000);
const SHOW = { id: 1001, idMal: null, title: { romaji: 'Made-up Show', english: 'Made-up Show', native: null, userPreferred: 'Made-up Show' }, synonyms: [], coverImage: { large: '', extraLarge: '', color: '#2255aa' }, bannerImage: null, format: 'TV', status: 'FINISHED', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2025, startDate: { year: 2025, month: 10, day: 1 }, endDate: { year: 2025, month: 12, day: 20 }, genres: ['Drama'], averageScore: 70, popularity: 1000, isAdult: false, siteUrl: 'https://anilist.example/anime/1001', nextAiringEpisode: null, studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, mediaListEntry: null, description: 'A made-up show.', relations: { edges: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], trailer: { id: YT, site: 'youtube' } };

/** A pretend computer shell: the downloads it was asked for kept in window.__tr, their changes sent by the test. */
const SHELL = () => {
  const tr = { adds: [], removed: [], opened: [], cbs: [], tasks: [], calls: [] }; window.__tr = tr;
  tr.emit = (patch) => { tr.tasks = tr.tasks.map((x) => (x.id === patch.id ? { ...x, ...patch } : x)); for (const cb of tr.cbs) cb(tr.tasks); };
  localStorage.setItem('kt.pc.starter', '1');
  // (No http: the page's own fetch, answered by the routes.)
  const base = { platform: 'desktop', available: true, os: 'linux', http: undefined, packStatus: async () => ({ ffmpeg: { version: '7.1', size: 1 }, python: { version: null, size: 0 }, mpv: { version: null, size: 0 } }), siblings: async () => [], ffprobe: async () => ({ streams: [] }), ffmpegAvailable: async () => ({ ok: true }),
    list: async () => tr.tasks, onTasks: (cb) => { tr.cbs.push(cb); return () => { tr.cbs = tr.cbs.filter((c) => c !== cb); }; },
    add: async (o) => { tr.adds.push(o); const x = { id: `tr${tr.adds.length}`, kind: 'video', source: o.source, video: o.video, name: o.name, state: 'downloading', done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], dir: o.dir, addedAt: Date.now() }; tr.tasks = [...tr.tasks, x]; return x; },
    remove: async (id) => { tr.removed.push(id); tr.tasks = tr.tasks.filter((x) => x.id !== id); },
    openExternal: async (u) => { tr.opened.push(u); }, videoInfo: async () => ({}), videoVersion: async () => ({ version: '2026.12.01', ready: true }),
    fileUrl: async (p) => { tr.played = p; return 'http://127.0.0.1:9/none.mp4'; }, writeTempBytes: async (o) => `/tmp/${o.sub}/${o.name}`, readFile: async () => new ArrayBuffer(0) };
  window.kurokawaTools = new Proxy(base, { get: (t, x) => (x in t ? t[x] : x === 'then' || typeof x !== 'string' ? undefined : async () => { tr.calls.push(x); return undefined; }) });
  Object.defineProperty(navigator, 'connection', { value: { downlink: 20, effectiveType: '4g' }, configurable: true });
};
async function openPage(br, vp, lang, video, more = {}) {
  const { ctx, p } = await F.open(br, { ...vp, lang, dpr: SHOTS ? 2 : 1, settings: { uiMode: 'dark', addons: ['tv', 'anime', ...(video ? ['video'] : [])], playerWith: 'app', ...more } });
  await ctx.addInitScript(SHELL);
  await ctx.route('https://v3-cinemeta.strem.io/meta/movie/**', (r) => r.fulfill({ headers: F.cors, json: { meta: META } }));
  await ctx.route('https://graphql.anilist.co/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: F.cors, body: '' });
    const q = JSON.parse(r.request().postData() || '{}').query || '';
    const data = /media\(id_in:/.test(q) ? { Page: { media: [SHOW] } } : /Media\(id:/.test(q) ? { Media: SHOW } : { Page: { pageInfo: { hasNextPage: false }, media: [] } };
    return r.fulfill({ headers: F.cors, json: { data } });
  });
  p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
  return { ctx, p };
}
const tr = (p) => p.evaluate(() => ({ adds: window.__tr.adds.map((o) => ({ name: o.name, dir: o.dir, args: o.video?.args, url: o.source?.url })), removed: window.__tr.removed, opened: window.__tr.opened }));
const emit = (p, patch) => p.evaluate((x) => window.__tr.emit(x), patch);
const startText = (p) => p.$eval('.kt-start .kt-start-line', (e) => e.textContent).catch(() => null);
const val = (a, f) => (a ? a[a.indexOf(f) + 1] : undefined);

async function walk(br, base, lang) {
  const en = lang === 'en';
  const say = en ? { getting: 'Getting the trailer', failed: 'The trailer could not be played', yt: 'Watch on YouTube' } : { getting: 'جارٍ جلب الإعلان', failed: 'تعذر تشغيل الإعلان', yt: 'مشاهدة على YouTube' };
  for (const vp of [{ n: 'phone', w: 390, h: 844 }, { n: 'pc', pc: true, w: 1258, h: 860 }]) {
    const tag = `${lang} ${vp.n}`;
    // the add-on off: the page on YouTube
    {
      const { ctx, p } = await openPage(br, vp, lang, false);
      await p.goto(`${base}#/tv/movie/tt3100007`); await p.waitForSelector('.tv-more-btn'); await p.click('.tv-more-btn'); await p.click('.trailer-btn'); await p.waitForTimeout(600);
      const s = await tr(p);
      ok(`${tag}: the Video add-on off: «Trailer» opens the YouTube page, nothing downloaded`, s.opened.length === 1 && s.opened[0] === `https://www.youtube.com/watch?v=${YT}` && s.adds.length === 0 && !(await p.$('.kt-start')), s);
      await ctx.close();
    }
    const { ctx, p } = await openPage(br, vp, lang, true);
    await p.goto(`${base}#/tv/movie/tt3100007`); await p.waitForSelector('.tv-more-btn'); await p.waitForTimeout(300);
    await p.click('.tv-more-btn'); await p.click('.trailer-btn'); await p.waitForSelector('.kt-start'); await p.waitForFunction(() => window.__tr.adds.length === 1);
    let s = await tr(p); const a1 = s.adds[0]?.args;
    ok(`${tag}: the player's screen at once, «${say.getting}…»`, (await startText(p))?.includes(say.getting), await startText(p));
    ok(`${tag}: one download of the trailer page into the app's cache folder`, s.adds.length === 1 && s.adds[0].url === `https://www.youtube.com/watch?v=${YT}` && /kurokawa-trailers$/.test(s.adds[0].dir ?? ''), s.adds);
    ok(`${tag}: …joined, up to 720p, named trailer-${YT}-720p`, val(a1, '-f') === 'bv*+ba/b' && /^res:720,/.test(val(a1, '-S')) && val(a1, '-o') === `trailer-${YT}-720p.%(ext)s`, a1);
    await emit(p, { id: 'tr1', done: 40, total: 100 }); await p.waitForTimeout(250);
    const bar = await p.$eval('.kt-start-bar', (b) => ({ shown: !b.hidden, w: b.firstElementChild.style.width })).catch(() => null);
    ok(`${tag}: how far it is (40%)`, bar?.shown && bar.w === '40%', bar);
    await shot(p, `trailer-getting-${vp.n}-${lang}`);
    // joining fails: once more, progressive
    await emit(p, { id: 'tr1', state: 'failed', error: 'merge failed' }); await p.waitForFunction(() => window.__tr.adds.length === 2);
    s = await tr(p); const a2 = s.adds[1]?.args;
    ok(`${tag}: joining failed: the download removed, once more as one progressive MP4`, s.removed.includes('tr1') && /^22\/18\//.test(val(a2, '-f')) && !a2.includes('-S') && !a2.includes('--merge-output-format'), { removed: s.removed, a2 });
    ok(`${tag}: …the screen still waiting, no sheet yet`, !!(await p.$('.kt-start')) && !(await p.$('.kt-problem')));
    await emit(p, { id: 'tr2', state: 'failed', error: 'HTTP Error 403' }); await p.waitForSelector('.kt-problem');
    const sheet = await p.evaluate(() => { const b = document.querySelector('.kt-problem'); const m = b.closest('[role="dialog"], .sheet, .menu') ?? b.parentElement; return { text: m.textContent, btns: [...b.querySelectorAll('button')].map((x) => ({ t: x.textContent.trim(), h: Math.round(x.getBoundingClientRect().height) })) }; });
    ok(`${tag}: both failed: «${say.failed}», the reason, Try again, «${say.yt}», Back`, sheet.text.includes(say.failed) && /newer yt-dlp|تحديث yt-dlp/.test(sheet.text) && sheet.btns.length === 3 && sheet.btns[1].t.includes(say.yt), sheet);
    ok(`${tag}: its buttons ${vp.pc ? 40 : 48} px tall at least`, sheet.btns.every((b) => b.h >= (vp.pc ? 40 : 48)), sheet.btns);
    await shot(p, `trailer-failed-${vp.n}-${lang}`);
    await p.locator('.kt-problem button', { hasText: say.yt }).click(); await p.waitForTimeout(400);
    s = await tr(p);
    ok(`${tag}: «${say.yt}» opens the page and leaves the screen`, s.opened.includes(`https://www.youtube.com/watch?v=${YT}`) && !(await p.$('.kt-start')) && !!(await p.$('.tv-more-btn')), s.opened);
    // Back while it downloads
    await p.click('.tv-more-btn'); await p.click('.trailer-btn'); await p.waitForFunction(() => window.__tr.adds.length === 3); await p.waitForTimeout(200);
    await p.click('.kt-start .kt-top button'); await p.waitForTimeout(400);
    s = await tr(p);
    ok(`${tag}: Back while it downloads: the download removed, the page as it was`, s.removed.includes('tr3') && !(await p.$('.kt-start')) && !!(await p.$('.tv-more-btn')), s.removed);
    // one that finishes: the player takes over, kept
    await p.click('.tv-more-btn'); await p.click('.trailer-btn'); await p.waitForFunction(() => window.__tr.adds.length === 4);
    await emit(p, { id: 'tr4', state: 'done', done: 100, total: 100, files: [{ index: 0, path: `trailer-${YT}-720p.mp4`, size: 100, done: 100, priority: 1 }] });
    await p.waitForFunction(() => !document.querySelector('.kt-start'), null, { timeout: 8000 }).catch(() => undefined);
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.trailers') || '{}'));
    const played = await p.evaluate(() => window.__tr.played);
    ok(`${tag}: finished: the app's player takes over with the cached file (no failure sheet), the trailer kept`, !(await p.$('.kt-start')) && !!(await p.$('.player-view')) && !(await p.$('.kt-problem')) && played === `/tmp/kurokawa-trailers/trailer-${YT}-720p.mp4` && kept[`${YT}:720p`]?.task === 'tr4', { kept, played });
    const pv = await p.evaluate(() => ({ text: document.querySelector('.player-view')?.textContent ?? '', card: !!document.querySelector('.done-card') }));
    ok(`${tag}: the player is titled «Trailer · Paper Lanterns», not the cache file's name; no «Download complete» card`, pv.text.includes('Paper Lanterns') && !pv.text.includes(`trailer-${YT}`) && !pv.card, pv);
    await shot(p, `trailer-playing-${vp.n}-${lang}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400); await p.evaluate(() => document.querySelectorAll('.player-view').forEach((e) => e.remove()));
    await p.goto(`${base}#/tv/movie/tt3100007?again`); await p.waitForSelector('.tv-more-btn'); await p.waitForTimeout(300);
    const before = (await tr(p)).adds.length; await p.evaluate(() => { window.__tr.played = null; });
    await p.click('.tv-more-btn'); await p.click('.trailer-btn'); await p.waitForTimeout(1200);
    ok(`${tag}: a second «Trailer» downloads nothing (the kept file plays)`, (await tr(p)).adds.length === before && !(await p.$('.kt-problem')) && (await p.evaluate(() => window.__tr.played)) === `/tmp/kurokawa-trailers/trailer-${YT}-720p.mp4`, (await tr(p)).adds.length);
    ok(`${tag}: no native dialog`, p.dialogs === 0);
    // the trailers are not the user's downloads: not in the Downloads list
    await p.goto(`${base}#/`); await p.waitForTimeout(900);
    const dl = await p.evaluate(() => ({ list: !!document.querySelector('.task-list'), text: (document.querySelector('.task-list')?.parentElement ?? document.body).textContent, tasks: window.__tr.tasks.length }));
    ok(`${tag}: the kept trailer is not listed under Downloads`, dl.tasks >= 1 && !!dl.list && !dl.text.includes('Paper Lanterns'), dl);
    await ctx.close();
    // a size chosen in Settings: fetched at that size whatever the connection
    {
      const { ctx: c3, p: r } = await openPage(br, vp, lang, true, { trailerQuality: '1080p' });
      // Settings › Video: «Trailer size»
      await r.goto(`${base}#/settings/video`); await r.waitForFunction((l) => [...document.querySelectorAll('.row, .field')].some((e) => e.textContent.includes(l)), en ? 'Trailer size' : 'جودة الإعلان', { timeout: 20000 }).catch(() => undefined);
      const row = await r.evaluate((label) => { const r = [...document.querySelectorAll('.row, .field')].find((e) => e.textContent.includes(label)); const b = r?.querySelector('button'); return r ? { btn: b?.textContent.trim(), h: Math.round(b?.getBoundingClientRect().height ?? 0) } : null; }, en ? 'Trailer size' : 'جودة الإعلان');
      ok(`${tag}: Settings has «Trailer size», 1080p as chosen`, !!row && /1080p/.test(row.btn ?? ''), row);
      if (SHOTS && row) { await r.evaluate((label) => [...document.querySelectorAll('.row, .field')].find((e) => e.textContent.includes(label))?.scrollIntoView({ block: 'center' }), en ? 'Trailer size' : 'جودة الإعلان'); await shot(r, `trailer-setting-${vp.n}-${lang}`); }
      await r.goto(`${base}#/tv/movie/tt3100007`); await r.waitForSelector('.tv-more-btn'); await r.waitForTimeout(300); await r.click('.tv-more-btn'); await r.click('.trailer-btn');
      await r.waitForFunction(() => window.__tr.adds.length === 1, null, { timeout: 5000 }).catch(() => undefined);
      const a = (await tr(r)).adds[0]?.args;
      ok(`${tag}: Trailer size 1080p: joined up to 1080, named trailer-${YT}-1080p`, /^res:1080,/.test(val(a, '-S') ?? '') && val(a, '-o') === `trailer-${YT}-1080p.%(ext)s`, a);
      await c3.close();
    }
    // an anime's page: the trailer among the links, a button
    {
      const { ctx: c2, p: q } = await openPage(br, vp, lang, true);
      await q.goto(`${base}#/anime/1001`); const chip = await q.waitForSelector('.tv-more-btn', { timeout: 10000 }).then(async () => { await q.waitForTimeout(500); await q.click('.tv-more-btn'); return q.waitForSelector('.trailer-btn', { timeout: 5000 }); }).catch(() => null);
      const info = chip ? await chip.evaluate((e) => ({ tag: e.tagName, h: Math.round(e.getBoundingClientRect().height), links: [...document.querySelectorAll('a.chip')].filter((a) => /youtube/.test(a.href)).length })) : null;
      ok(`${tag}: an anime's page: «Trailer» among the links is a button, no YouTube link left`, info?.tag === 'BUTTON' && info.links === 0, info);
      if (chip) { await q.waitForTimeout(500); await shot(q, `trailer-anime-chip-${vp.n}-${lang}`); await q.click('.trailer-btn'); await q.waitForSelector('.kt-start'); await q.waitForFunction(() => window.__tr.adds.length === 1, null, { timeout: 5000 }).catch(() => undefined); const s2 = await tr(q); ok(`${tag}: …it starts the same download`, s2.adds.length === 1 && s2.adds[0].url === `https://www.youtube.com/watch?v=${YT}`, s2.adds); }
      ok(`${tag}: no page error`, q.errs.length === 0 && p.errs.length === 0, [...q.errs, ...p.errs]);
      await c2.close();
    }
  }
}

module.exports = { SHELL, openPage };
if (require.main === module) (async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) await walk(br, base, lang);
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack || e); process.exit(1); });
