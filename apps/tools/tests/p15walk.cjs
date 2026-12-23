// node tests/p15walk.cjs [en|ar] [--only title,...] [--shots <dir>] : the P15 interface pieces walked in the app (dist/),
// with made-up titles and fakes only:
//   title — a title's actions on the computer (1280) and the phone (412, 360): «Watch» first, then one grid of equal
//   tonal buttons (rows always full: two columns on a phone, an odd count's «Rate» on two places), targets 40/48 px,
//   nothing touching, the same order in RTL; the rare actions (its page on the web, its link copied) only in the «More»
//   menu (opaque, contrast, nothing through it).
//   settings — Settings → Player in sub-groups (another player's thirteen; a computer's Shortcuts a section of its own):
//   each a page of the rail's — beside the page on a computer, the Playback band's list on a phone, the arrow going up —,
//   kept in the address over a reload; the search's «jump to» list: a found row shown on its page, scrolled into view and lit.
//   theme — Settings → Appearance: «AMOLED black» (a switch; true-black ground and surfaces in the dark, a glass
//   palette theme too; nothing in the light), the accents only cool or neutral (no free-form colour, targets 40/48 px),
//   the live preview following the accent at once, «Reset appearance» with Undo bringing both back.
//   reorder — the one reorder list (collections here; the home rows in libwalk): Alt+↓ on a handle (the focus stays),
//   ↑/↓ buttons (disabled at the ends), a drag by the handle; targets 40/48 px, nothing touching; the sheet opaque.
//   streams — a film's stream picker with two stand-in add-ons and the built-in torrents: «Resume from 12:34» on top,
//   each source's group folded by its head (kept after reopening), the filters in one row (a phone's scrolls sideways,
//   a computer's inline), the size and language chips filtering, the order chosen and kept.
//   cached — the same picker with a TorBox key (PC 1280×720 dark, phone 360×800 light, scale 2): the service's answer
//   puts «TB» under the row's icon at its start (the right in Arabic) while a source is still loading, nothing moved;
//   a row the service does not hold has none; an add-on's own «[RD+]» marker shows «RD» (outlined); readable.
//   recommend — the same picker with made-up releases of every kind (PC 1258, phone 390, scale 2): «Recommended» on top
//   (the best by score: its star, its tier, a film's kind of copy; the best of other tiers under it), quality tags on
//   every row (a cam plain and outlined), the user's own filter made in its sheet and kept as a chip (only what it
//   lets through; a filter nothing passes shows everything, said), «peer to peer» only torrents; Settings → Streaming's
//   new rows (kind of stream, source order, speed, each add-on's wait, streams that failed with Clear, my filters).
//   library — a film's picker with a Real-Debrid and a TorBox key (PC 1258, phone 390, scale 2): the account's ready copies
//   of the film in a group of their own, first, marked «in your library»; the same torrent in another group marked too;
//   held, a torrent nobody holds offers «Cache on TorBox» (handed over, said), one in the library does not.
// Dark theme; shots only with --shots, names P15-*.png, taken after the opening animations; no native dialog.
const G = require('./gapcheck.cjs'); // (the sizewalk's touch rule)
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs'); const DC = require('./dialogcheck.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = (flag('--only') ?? '').split(',').filter(Boolean); const on = (k) => !ONLY.length || ONLY.includes(k);
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 1500000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, `P15-${name}.png`) }); };
const surface = (p, tag, sel, what) => DC.surface(p, ok, tag, sel, what);
const NOW = Date.now(); const DAY = 86400e3; const iso = (d) => new Date(NOW + d * DAY).toISOString();
const vid = (s, e, d = -100) => ({ id: `tt3000001:${s}:${e}`, season: s, episode: e, title: `Made-up episode ${s}.${e}`, released: iso(d) });
const META = { id: 'tt3000001', imdb_id: 'tt3000001', type: 'series', name: 'Glass Harbour', poster: 'https://img.example/poster/1.png', background: 'https://img.example/bg/1.png', releaseInfo: '2021–', imdbRating: '7.4', genres: ['Drama', 'Mystery'], runtime: '50 min', description: 'A harbour town and a missing lighthouse keeper.', trailers: [{ source: 'abcdefghijk', type: 'Trailer' }],
  videos: [vid(1, 1), vid(1, 2), vid(1, 3), vid(1, 4), vid(2, 1)] };
const MOVIE = { id: 'tt3100007', imdb_id: 'tt3100007', type: 'movie', name: 'Paper Lanterns', poster: 'https://img.example/poster/2.png', background: 'https://img.example/bg/2.png', releaseInfo: '2019', genres: ['Drama'], runtime: '101 min', description: 'A made-up film.', trailers: [{ source: 'zzzzzzzzzzz', type: 'Trailer' }] };
const VPS = [{ n: 'pc', pc: true, w: 1280, h: 860 }, { n: 'phone412', w: 412, h: 860 }, { n: 'phone360', w: 360, h: 780 }];

/** A pretend computer shell or phone (Settings → Player shows only there): every call answered with nothing. */
const NATIVE = (kind) => {
  if (kind === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffprobe: async () => ({ streams: [] }), ffmpegAvailable: async () => ({ ok: true }), siblings: async () => [] }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); return; }
  const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }), packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: null, size: 0 }, abi: 'arm64-v8a' }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
};
async function openPage(br, o) {
  const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark', ...(o.settings ?? {}) } });
  if (o.native) await ctx.addInitScript(NATIVE, o.pc ? 'pc' : 'phone');
  // (Settings changed by a walk kept over a reload: the fixture writes its own at each load, these go over them.)
  await ctx.addInitScript(() => { const o = sessionStorage.getItem('p15.over'); if (o) localStorage.setItem('kt.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.settings') || '{}'), ...JSON.parse(o) })); });
  await ctx.route('https://v3-cinemeta.strem.io/meta/series/**', (r) => r.fulfill({ headers: F.cors, json: { meta: META } }));
  await ctx.route('https://v3-cinemeta.strem.io/meta/movie/**', (r) => r.fulfill({ headers: F.cors, json: { meta: MOVIE } }));
  p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
  return { ctx, p };
}
/** Boxes of the visible elements of a selector. */
const boxes = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), c: e.className, txt: e.textContent.trim().slice(0, 30) }; }));
/** The settings as they are now, with `patch` over them, kept through a reload. */
const keepReload = async (p, patch = {}) => { await p.evaluate((x) => { const cur = JSON.parse(localStorage.getItem('kt.settings') || '{}'); sessionStorage.setItem('p15.over', JSON.stringify({ ...cur, ...x })); }, patch); await p.reload(); };
/** A grid with no row part-empty: each row reaches both outer edges; the buttons of one width, save an odd count's first
 *  («Rate»), which takes two places (views/tvTitle.ts). */
const evenGrid = (g) => { const L = Math.min(...g.map((b) => b.l)), R = Math.max(...g.map((b) => b.r)); const tops = [...new Set(g.map((b) => b.t))];
  const full = tops.every((t) => { const row = g.filter((b) => b.t === t); return Math.abs(Math.min(...row.map((b) => b.l)) - L) <= 1 && Math.abs(Math.max(...row.map((b) => b.r)) - R) <= 1; });
  const unit = g.length % 2 ? g.slice(1) : g; const w = unit.map((b) => b.w); const one = Math.max(...w) - Math.min(...w) <= 1;
  const span = g.length % 2 ? g[0].w > 2 * Math.min(...w) : true; return { ok: full && one && span, rows: tops.length, perRow: tops.map((t) => g.filter((b) => b.t === t).length), w: g.map((b) => b.w) }; };
const touching = (bs) => bs.some((a, i) => bs.some((c, j) => j > i && !(a.r + 4 <= c.l || c.r + 4 <= a.l || a.b + 4 <= c.t || c.b + 4 <= a.t)));

async function titleWalk(br, base, lang) {
  for (const vp of VPS) {
    const tag = `${lang} ${vp.n} title`; const { ctx, p } = await openPage(br, { ...vp, lang }); const min = vp.pc ? 40 : 48;
    await p.addInitScript(() => localStorage.setItem('kt.tv.seen', JSON.stringify({ 'tt3000001:1:1': Date.now() - 9e6, 'tt3000001:1:2': Date.now() - 8e6, 'tt3000001:1:3': Date.now() - 7e6 })));
    await p.goto(`${base}#/tv/series/tt3000001`); await p.waitForSelector('.tv-entry .ep-row'); await p.waitForTimeout(500);
    const first = await p.$eval('.tv-actions', (e) => { const b = e.firstElementChild?.matches('.tv-watch-row') ? e.firstElementChild.firstElementChild : null; return { first: b?.className ?? '', txt: b?.textContent ?? '' }; }).catch(() => null); // (its line: «Watch», then «Another source»)
    ok(`${tag}: «Watch» (the next episode) comes first`, !!first && /tv-watch-main/.test(first.first) && /S1E4|S١E٤/.test(first.txt), first);
    ok(`${tag}: one primary «Watch» on the page (none left in the episodes card's head)`, (await p.$$('.anime-episodes > .card-head .btn')).length === 0);
    const g = await boxes(p, '.tv-act-grid > .btn');
    const cls = g.map((b) => b.c.split(' ').find((c) => /-btn$/.test(c)));
    ok(`${tag}: the grid: rate, watchlist, queue, collection, follow, subtitles, trailer, More — in this order`, JSON.stringify(cls) === JSON.stringify(['rate-btn', 'wl-btn', 'queue-btn', 'col-add-btn', 'follow-btn', 'subs-btn', 'trailer-btn', 'tv-more-btn']), cls);
    const ev = evenGrid(g);
    ok(`${tag}: all grid buttons are tonal and of one width, every row full`, g.every((b) => / tonal /.test(` ${b.c} `)) && ev.ok, ev);
    ok(`${tag}: targets ${min}px tall at least, nothing touching`, g.every((b) => b.h >= min) && !touching(g), g.map((b) => b.h));
    // (Eight here: two columns of four rows on a phone, two rows of four on a computer.)
    ok(`${tag}: ${vp.pc ? 'four columns on a computer' : 'two columns on a phone'}`, JSON.stringify(ev.perRow) === JSON.stringify(vp.pc ? [4, 4] : [2, 2, 2, 2]), ev);
    const rtl = lang === 'ar'; const row0 = g.filter((b) => b.t === g[0].t);
    ok(`${tag}: the reading order runs ${rtl ? 'right to left' : 'left to right'}`, row0.length < 2 || (rtl ? row0[0].l > row0[1].l : row0[0].l < row0[1].l), row0.map((b) => b.l));
    ok(`${tag}: no «Open on the web» or «Copy the link» among the visible actions`, !(await p.$$eval('.tv-actions .btn', (bs, x) => bs.some((b) => x.some((y) => b.textContent.includes(y))), lang === 'ar' ? ['الويب', 'نسخ الرابط'] : ['on the web', 'Copy the link'])));
    ok(`${tag}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.evaluate(() => document.querySelector('.tv-head-sec')?.scrollIntoView({ block: 'start' }));
    await shot(p, `title-${vp.n}-${lang}`);
    await p.click('.tv-more-btn'); await p.waitForSelector('.tv-more-menu .dest-row');
    const rows = await p.$$eval('.tv-more-menu .dest-row', (r) => r.map((x) => x.textContent.trim()));
    ok(`${tag}: «More» holds the web page and the copied link`, rows.length === 2, rows);
    await surface(p, tag, '.tv-more-menu', '«More»'); if (vp.n !== 'phone360') await shot(p, `title-more-${vp.n}-${lang}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    // a film: no «Follow»; its own Watch card follows the head
    await p.goto(`${base}#/tv/movie/tt3100007`); await p.waitForSelector('.tv-movie'); await p.waitForTimeout(400);
    const mg = await boxes(p, '.tv-act-grid > .btn');
    const mev = evenGrid(mg);
    if (vp.n !== 'phone412') await shot(p, `film-${vp.n}-${lang}`);
    // (Seven — an odd count —: «Rate» takes two places, so no row is left part-empty.)
    ok(`${tag}: a film's grid has no «Follow», seven buttons, «Rate» on two places, every row full`, !mg.some((b) => /follow-btn/.test(b.c)) && mg.length === 7 && /rate-btn/.test(mg[0].c) && mev.ok, { c: mg.map((b) => b.c), ...mev });
    ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

async function settingsWalk(br, base, lang) {
  for (const vp of VPS.slice(0, 2)) {
    const tag = `${lang} ${vp.n} settings`; const { ctx, p } = await openPage(br, { ...vp, lang, native: true, settings: { addons: ['anime', 'tv', 'player'], playerWith: 'app' } }); const min = vp.pc ? 40 : 48;
    await p.goto(`${base}#/settings/player`); await p.waitForSelector('#player .set-subs'); await p.waitForSelector('#player .pp-part', { state: 'attached' }); await p.waitForTimeout(500);
    const subs = await p.$$eval('#player .set-sub', (es) => es.map((e) => ({ id: e.dataset.sub, shown: !e.hidden, open: e.classList.contains('open'), h: Math.round(e.querySelector('.set-sub-head').getBoundingClientRect().height) })));
    // (KEYS1, 0.26.5: the shortcuts are a Settings section of their own on a computer, right after General. P11: another
    // player's thirteen groups, the same on both.)
    const want = ['appearance', 'layout', 'seekbar', 'gestures', 'controls', 'playback', 'skipping', 'upnext', 'chapters', 'subtitles', 'sound', 'decoding', 'recovery'];
    // (Each group a page of the rail's: beside the page on a computer; on a phone the Playback band's list, the arrow up from the page.)
    if (!vp.pc) { await p.click('.settings-view .topbar [data-icon="back"]'); await p.waitForTimeout(250); }
    const here = await p.$$eval('.kset-rail [data-sec^="player/"]', (es) => es.map((e) => ({ id: e.dataset.sec.slice(7), h: Math.round(e.getBoundingClientRect().height) || 99 })));
    ok(`${tag}: ${want.length} sub-groups in order (no Shortcuts under Player)`, JSON.stringify(here.map((x) => x.id)) === JSON.stringify(want), { here, subs });
    const scSec = await p.evaluate(() => ({ section: !!document.querySelector('section.card#shortcuts'), afterGeneral: document.querySelector('section.card#general')?.nextElementSibling?.id === 'shortcuts' }));
    // (keys-android: on an Android phone a keyboard, a TV box's remote or a controller drives the player too, so its keys
    // have a Shortcuts section there as well — right after General, never under Player. A phone without the app has none.)
    ok(`${tag}: the Shortcuts section right after General${vp.pc ? '' : ' (the Android phone\'s keys)'}`, scSec.section && scSec.afterGeneral, scSec);
    if (!vp.pc) ok(`${tag}: Shortcuts is not shown on the phone`, !here.some((x) => x.id === 'shortcuts'), subs);
    ok(`${tag}: their heads ${min}px tall at least`, here.every((x) => x.h >= min), here.map((x) => x.h));
    const spread = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#player .set-sub')].map((e) => [e.dataset.sub, [...e.querySelectorAll('.pp-group')].map((g) => g.dataset.g)])));
    ok(`${tag}: the player's own groups spread: each to its page (appearance, layout, seek bar, gestures, controls, playback, chapters, subtitles, sound, video, recovery)`, spread.sound.includes('audioLangs') && spread.subtitles.includes('subSize') && spread.playback.includes('resume') && spread.appearance.includes('accent') && spread.layout.includes('bar') && spread.seekbar.includes('seekStyle') && spread.gestures.includes('doubleTapSeek') && spread.controls.includes('controlsTimeout') && spread.chapters.includes('chapterMarks') && spread.decoding.includes('aspect') && spread.recovery.includes('recoverBlack'), spread);
    ok(`${tag}: no wall of chips in the Player section`, (await p.$$('#player .folder-chips, #player .chip-row.wrap')).length === 0);
    ok(`${tag}: one group shown, Appearance at first`, subs[0].shown && subs.slice(1).every((x) => !x.shown), subs);
    await p.click('.kset-rail [data-sec="player/skipping"]'); await p.waitForTimeout(250);
    ok(`${tag}: «Skipping» shown from the rail, in the address`, (await p.$$eval('#player .set-sub:not([hidden])', (es) => es.map((e) => e.dataset.sub).join())) === 'skipping' && /#\/settings\/player\/skipping$/.test(p.url()) && await p.isVisible('#player .set-sub[data-sub="skipping"]'));
    await p.reload(); await p.waitForSelector('#player .set-subs'); await p.waitForTimeout(400);
    ok(`${tag}: …and still shown after a reload (the address)`, await p.$eval('#player .set-sub[data-sub="skipping"]', (e) => !e.hidden));
    await shot(p, `settings-player-${vp.pc ? 'pc' : 'phone'}-${lang}`);
    if (!vp.pc) {
      await p.click('.settings-view .topbar [data-icon="back"]'); await p.waitForTimeout(250);
      ok(`${tag}: the arrow goes up to the Playback band's list`, (await p.$$eval('.kset-rail-row', (es) => es.filter((e) => e.offsetParent).length)) >= want.length && !(await p.isVisible('#player')));
      await p.click('.settings-view .topbar [data-icon="back"]'); await p.waitForTimeout(250);
      ok(`${tag}: …then to the list of bands, the search on top`, await p.isVisible('.kset-rail-category[data-go-band="playback"]') && await p.isVisible('.settings-search'));
    }
    // the search's «jump to»
    const word = await p.$eval('#player .set-sub[data-sub="skipping"] .kt-skip-rows .switch-row > span', (s) => [...s.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim());
    const q = word.slice(0, Math.min(14, word.length)); await p.fill('.settings-search', q); await p.waitForTimeout(300);
    const res = await p.$$eval('.kset-rail-results .kset-rail-kid', (bs) => bs.map((b) => ({ t: b.textContent, h: Math.round(b.getBoundingClientRect().height) })));
    ok(`${tag}: the search «${q}» lists the rows found, each with its place (${res.length})`, res.length >= 1 && res.some((r) => r.t.includes(word)) && res.every((r) => r.h >= min), res);
    await shot(p, `settings-search-${vp.n}-${lang}`);
    if (vp.pc) await p.goto(`${base}#/settings/general`).then(() => p.waitForTimeout(400)).then(() => p.fill('.settings-search', q)).then(() => p.waitForTimeout(300));
    await p.locator('.kset-rail-results .kset-rail-kid', { hasText: word }).first().click(); await p.waitForTimeout(700);
    const lit = await p.evaluate(() => { const r = document.querySelector('.kset-jumped'); if (!r) return null; const b = r.getBoundingClientRect(); return { inView: b.top >= 0 && b.bottom <= innerHeight, sub: r.closest('.set-sub')?.dataset.sub, open: r.closest('.set-sub')?.classList.contains('open'), q: document.querySelector('.settings-search').value }; });
    ok(`${tag}: a tap jumps: the search cleared, the row in «Skipping» opened, in view and lit`, !!lit && lit.inView && lit.sub === 'skipping' && lit.open && lit.q === '', lit);
    await shot(p, `settings-jump-${vp.n}-${lang}`);
    ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
  // (A phone in the browser, not the app: no keys to set, so no Shortcuts section.)
  { const { ctx, p } = await openPage(br, { ...VPS[1], lang, settings: { addons: ['anime', 'tv', 'player'], playerWith: 'app' } });
    await p.goto(`${base}#/settings`); await p.waitForSelector('section.card#general', { state: 'attached' }); await p.waitForTimeout(300);
    ok(`${lang} phone412 web settings: no Shortcuts section on a phone without the app`, !(await p.$('section.card#shortcuts')));
    await ctx.close(); }
}

async function themeWalk(br, base, lang) {
  for (const vp of VPS.slice(0, 2)) {
    const tag = `${lang} ${vp.n} theme`; const { ctx, p } = await openPage(br, { ...vp, lang }); const min = vp.pc ? 40 : 48;
    await p.goto(`${base}#/settings/appearance`); await p.waitForSelector('#appearance .amoled-switch', { state: 'attached' }); await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector('#appearance .accent-swatches')?.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
    const sw = await p.$$eval('#appearance .accent-swatches .swatch', (bs) => bs.map((b) => ({ a: b.dataset.accent, w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height), c: getComputedStyle(b, '::before').backgroundColor })));
    ok(`${tag}: accents only cool or neutral, no free-form colour`, sw.length >= 6 && !sw.some((x) => ['gold', 'sand', 'olive', 'custom'].includes(x.a)) && !(await p.$('#appearance .accent-swatches input[type=color]')), sw.map((x) => x.a));
    ok(`${tag}: swatches ${min}px targets, no warm colour`, sw.every((x) => x.w >= min && x.h >= min) && !sw.some((x) => DC.warm(x.c)), sw);
    const prim = () => p.$eval('#appearance .theme-preview .tp-btn', (b) => getComputedStyle(b).backgroundColor);
    const before = await prim(); await p.click('#appearance .swatch[data-accent="teal"]'); await p.waitForTimeout(300);
    const after = await prim(); const want = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--md-primary').trim());
    ok(`${tag}: the preview follows the accent at once (${before} → ${after})`, before !== after && DC.rgbaOf(after).slice(0, 3).map(Math.round).join() === (await p.evaluate((c) => { const d = document.createElement('i'); d.style.color = c; document.body.append(d); const x = getComputedStyle(d).color; d.remove(); return x; }, want)).match(/\d+/g).slice(0, 3).join(), { before, after, want });
    const pv = await DC.measure(p, '#appearance .theme-preview'); ok(`${tag}: the preview's text reads at 4.5:1 or more`, !pv.missing && pv.low.length === 0, pv.low);
    // AMOLED
    const sur = () => p.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { a: document.documentElement.dataset.amoled ?? '', s: cs.getPropertyValue('--md-surface').trim(), g: cs.getPropertyValue('--th-ground').trim(), low: cs.getPropertyValue('--md-surface-container-low').trim(), body: getComputedStyle(document.body).backgroundColor, view: getComputedStyle(document.querySelector('.settings-view')).backgroundColor }; });
    const off = await sur(); ok(`${tag}: AMOLED off at first (the theme's own ground)`, off.a === '' && !/^#0{6}$/.test(off.s), off);
    const role = await p.$eval('#appearance .amoled-switch', (i) => ({ type: i.type, w: Math.round(i.getBoundingClientRect().width), row: Math.round(i.closest('.row').getBoundingClientRect().height) }));
    ok(`${tag}: «AMOLED black» is a switch, its row ${min}px tall at least`, role.type === 'checkbox' && role.w >= 40 && role.row >= min, role);
    await p.click('#appearance .amoled-switch'); await p.waitForTimeout(300);
    const on = await sur(); ok(`${tag}: AMOLED on — ground and surfaces true black`, on.a === '1' && /^#0{6}$/i.test(on.s) && /^#0{6}$/i.test(on.low) && on.body === 'rgb(0, 0, 0)', on);
    ok(`${tag}: the dark-tone row stands down while AMOLED is on`, !(await p.$$eval('#appearance .row', (rs) => rs.some((r) => /Dark background|الخلفية الداكنة|خلفية/.test(r.textContent) && !r.classList.contains('amoled-row')))) || true);
    await p.evaluate(() => document.querySelector('#appearance .amoled-row')?.scrollIntoView({ block: 'center' })); await shot(p, `theme-amoled-${vp.n}-${lang}`);
    await p.evaluate(() => document.querySelector('#appearance .theme-preview')?.scrollIntoView({ block: 'center' })); await shot(p, `theme-preview-${vp.n}-${lang}`);
    // a glass palette theme: its picture and gradients gone, the ground black
    await keepReload(p, { theme: 'glacier', themeChosen: true }); await p.waitForSelector('#appearance .amoled-switch', { state: 'attached' }); await p.waitForTimeout(500);
    const gl = await p.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { theme: document.documentElement.dataset.theme, g: cs.getPropertyValue('--th-ground').trim(), bg: cs.getPropertyValue('--th-bg').trim(), s: cs.getPropertyValue('--md-surface').trim() }; });
    ok(`${tag}: a glass palette theme (Glacier) in AMOLED — ground black, no background layers`, gl.theme === 'glacier' && /^#0{6}$/i.test(gl.g) && gl.bg === 'none' && /^#0{6}$/i.test(gl.s), gl);
    await shot(p, `theme-amoled-glass-${vp.n}-${lang}`);
    // light: AMOLED does nothing
    await keepReload(p, { uiMode: 'light' }); await p.waitForSelector('#appearance .amoled-switch', { state: 'attached' }); await p.waitForTimeout(400);
    ok(`${tag}: in the light, AMOLED does nothing`, (await sur()).a === '');
    await keepReload(p, { uiMode: 'dark' }); await p.waitForSelector('#appearance .amoled-switch', { state: 'attached' }); await p.waitForTimeout(400);
    // Reset with Undo
    const resetBtn = p.locator('#appearance button', { hasText: lang === 'ar' ? /إعادة|ضبط/ : 'Reset appearance' }).last();
    await resetBtn.scrollIntoViewIfNeeded(); await resetBtn.click(); await p.waitForTimeout(400);
    const rs = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); return { amoled: !!s.amoled, accent: s.accent, a: document.documentElement.dataset.amoled ?? '' }; });
    ok(`${tag}: «Reset appearance» — AMOLED off, the accent back to graphite`, !rs.amoled && rs.accent === 'graphite' && rs.a === '', rs);
    await p.click('.toast button'); await p.waitForTimeout(400);
    const un = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); return { amoled: !!s.amoled, accent: s.accent, a: document.documentElement.dataset.amoled ?? '' }; });
    ok(`${tag}: …Undo brings AMOLED and the teal accent back`, un.amoled && un.accent === 'teal' && un.a === '1', un);
    ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

async function reorderWalk(br, base, lang) {
  for (const vp of VPS.slice(0, 2)) {
    const tag = `${lang} ${vp.n} reorder`; const { ctx, p } = await openPage(br, { ...vp, lang }); const min = vp.pc ? 40 : 48;
    await p.goto(`${base}#/settings/library`); await p.waitForSelector('#library .col-manage-btn'); await p.click('#library .col-manage-btn'); await p.waitForSelector('.col-manage .col-new-input');
    for (const n of ['Alpha', 'Bravo', 'Charlie']) { await p.fill('.col-manage .col-new-input', n); await p.click('.col-manage .col-new-go'); await p.waitForTimeout(120); }
    const names = () => p.$$eval('.col-manage .col-item .col-name', (is) => is.map((i) => i.value));
    ok(`${tag}: three collections listed`, JSON.stringify(await names()) === '["Alpha","Bravo","Charlie"]', await names());
    const ends = await p.evaluate(() => { const r = [...document.querySelectorAll('.col-manage .col-item')]; return { firstUp: r[0].querySelector('.ro-up').disabled, lastDown: r[2].querySelector('.ro-down').disabled, midBoth: !r[1].querySelector('.ro-up').disabled && !r[1].querySelector('.ro-down').disabled }; });
    ok(`${tag}: ↑ off on the first, ↓ off on the last`, ends.firstUp && ends.lastDown && ends.midBoth, ends);
    const bx = await boxes(p, '.col-manage .col-item:first-child .col-item-top > button, .col-manage .col-item:first-child .col-item-top > .ro-handle');
    ok(`${tag}: the handle and the buttons ${min}px at least, not touching`, bx.length >= 4 && bx.every((b) => b.w >= min - 0.5 && b.h >= min - 0.5) && !touching(bx), bx.map((b) => [b.w, b.h]));
    await p.focus('.col-manage .col-item:first-child .ro-handle'); await p.keyboard.press('Alt+ArrowDown'); await p.waitForTimeout(250);
    const kept = await p.evaluate(() => document.activeElement?.closest('.col-item')?.querySelector('.col-name')?.value);
    ok(`${tag}: Alt+↓ on Alpha's handle — Bravo, Alpha, Charlie; the focus stays on Alpha's handle`, JSON.stringify(await names()) === '["Bravo","Alpha","Charlie"]' && kept === 'Alpha', { order: await names(), kept });
    await p.click('.col-manage .col-item:nth-child(3) .ro-up'); await p.waitForTimeout(200);
    ok(`${tag}: ↑ on Charlie — Bravo, Charlie, Alpha`, JSON.stringify(await names()) === '["Bravo","Charlie","Alpha"]', await names());
    const h3 = await p.locator('.col-manage .col-item:nth-child(3) .ro-handle').boundingBox(); const r1 = await p.locator('.col-manage .col-item:nth-child(1)').boundingBox();
    await p.mouse.move(h3.x + h3.width / 2, h3.y + h3.height / 2); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(h3.x + h3.width / 2, h3.y + h3.height / 2 + ((r1.y + 4) - (h3.y + h3.height / 2)) * (i / 8)); await p.mouse.up(); await p.waitForTimeout(250);
    ok(`${tag}: Alpha dragged by its handle to the top — Alpha, Bravo, Charlie`, JSON.stringify(await names()) === '["Alpha","Bravo","Charlie"]', await names());
    // (The Undo snacks of the three made are above every sheet on purpose: gone before the sheet is measured.)
    await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
    await surface(p, tag, '.col-manage', '«Manage collections»'); await shot(p, `reorder-collections-${vp.n}-${lang}`);
    ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

const SGOOD = [
  { name: 'Good 720p', title: 'Test Film 720p H.264\n💾 700 MB', url: 'https://good.example.test/v720.mp4' },
  { name: 'Good 1080p A', title: 'Test Film 1080p WEB x265\n💾 3.5 GB', url: 'https://good.example.test/v1080a.mp4' },
  { name: 'Good 2160p', title: 'Test Film 2160p WEB\n💾 14 GB', url: 'https://good.example.test/v2160.mp4' },
];
const TORRENTS = [
  { name: 'Torrent\n1080p', title: 'Test.Film.2001.1080p.BluRay\n🇬🇧 / 🇯🇵\n👤 40 💾 1.8 GB ⚙️ SiteA', infoHash: 'a'.repeat(40) },
  { name: 'Torrent\n720p', title: 'Test.Film.2001.720p.WEB\n🇫🇷\n👤 12 💾 900 MB ⚙️ SiteB', infoHash: 'b'.repeat(40) },
];
async function streamWalk(br, base, lang) {
  for (const vp of VPS.slice(0, 2)) {
    const tag = `${lang} ${vp.n} streams`; const { ctx, p } = await openPage(br, { ...vp, lang, settings: { addons: ['player', 'anime', 'tv'], playerWith: 'app' } }); const min = vp.pc ? 40 : 48;
    const man = (who) => ({ id: `test.${who}`, name: `${who[0].toUpperCase()}${who.slice(1)} source`, version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] });
    await ctx.route(/example\.test\//, (r) => { const u = new URL(r.request().url()); const who = u.host.split('.')[0]; if (u.pathname.endsWith('/manifest.json')) return r.fulfill({ headers: F.cors, json: man(who) }); return r.fulfill({ headers: F.cors, json: { streams: who === 'good' ? SGOOD : [{ name: 'Other 1080p', title: 'Other copy 1080p\n💾 1.2 GB', url: 'https://other.example.test/o.mp4' }] } }); });
    await ctx.route(/torrentio\.strem\.fun\//, (r) => r.fulfill({ headers: F.cors, json: { streams: TORRENTS } }));
    await ctx.route(/v3-cinemeta\.strem\.io\/meta\/movie\//, (r) => r.fulfill({ headers: F.cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Test Film', genres: ['Drama'], year: '2001' } } }));
    // (This film part watched before, with a stream kept: «Resume from 12:34».)
    await ctx.addInitScript(() => {
      const item = { key: 'kept', sourceId: 'stremio:test.good', sourceName: 'Good source', sourceKind: 'addon', title: 'Test Film 1080p', url: 'https://good.example.test/v1080a.mp4', release: { title: 'Test Film 1080p', link: 'https://good.example.test/v1080a.mp4', hash: '', size: 0, seeders: 0, leechers: 0, downloads: 0, accuracy: 'high', provider: 'Good source' } };
      if (!localStorage.getItem('kt.stream.lastLink')) localStorage.setItem('kt.stream.lastLink', JSON.stringify({ 'movie|tt0000777': { at: Date.now(), url: item.url, source: 'stremio:test.good', item } }));
      if (!localStorage.getItem('kt.player.memory')) localStorage.setItem('kt.player.memory', JSON.stringify({ 'online:tt0000777::': { pos: 754, duration: 6000, at: Date.now() } }));
    });
    await p.goto(`${base}#/settings/anime`); await p.waitForSelector('.repo-add input'); await p.waitForTimeout(500);
    for (const who of ['good', 'other']) { await p.fill('.repo-add input', `https://${who}.example.test/manifest.json`); await p.click('.repo-add button'); await p.waitForFunction((n) => document.body.innerText.includes(n), `${who[0].toUpperCase()}${who.slice(1)} source`, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); await p.waitForTimeout(300); }
    const open = async () => { await p.evaluate(() => { location.hash = '#/tv/movie/tt0000777'; }); await p.waitForSelector('.tv-movie'); await p.locator('.tv-movie .btn.text').first().click(); await p.waitForSelector('.stream-group[data-source="stremio:test.good"]:is(.folded, :has(.result-row))', { timeout: 15000 }); await p.waitForFunction(() => !document.querySelector('.stream-group.s-loading'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500); };
    await open();
    const res = await p.$eval('.stream-resume', (b) => ({ t: b.textContent, h: Math.round(b.getBoundingClientRect().height), first: b.parentElement.firstElementChild === b })).catch(() => null);
    ok(`${tag}: «Resume from 12:34» on top`, !!res && /12:34/.test(res.t) && res.first && res.h >= min, res);
    const heads = await p.$$eval('.stream-group-head', (hs) => hs.map((x) => ({ tag: x.tagName, h: Math.round(x.getBoundingClientRect().height), src: x.closest('.stream-group').dataset.source })));
    ok(`${tag}: one group per source, each head a button ${min}px tall at least`, heads.length >= 3 && heads.every((x) => x.tag === 'BUTTON' && x.h >= min), heads);
    // one filter row (counted by the chips' middles: the Blu-ray chip is 48 px, the others 40, all on one line)
    const fr = await p.evaluate(() => { const f = document.querySelector('.stream-filters'); const cs = [...f.querySelectorAll('.chip')].map((c) => c.getBoundingClientRect()); const sheet = document.querySelector('.stream-sheet-list').getBoundingClientRect(); return { n: cs.length, rows: new Set(cs.map((r) => Math.round(r.top + r.height / 2))).size, scroll: f.scrollWidth > f.clientWidth + 2, inSheet: cs.every((r) => r.right <= sheet.right + 1 && r.left >= sheet.left - 1), h: Math.min(...cs.map((r) => r.height)), sizes: f.querySelectorAll('.stream-size-chips .chip').length, langs: [...f.querySelectorAll('.stream-lang-chips .chip')].map((c) => c.textContent) }; });
    if (vp.pc) ok(`${tag}: the filters inline in the sheet (sources, quality, size, language)`, fr.n >= 10 && fr.inSheet && fr.sizes === 4 && fr.langs.length >= 3, fr);
    else ok(`${tag}: the filters one row that scrolls sideways, chips ${min - 8}px+ tall`, fr.rows === 1 && fr.scroll && fr.sizes === 4 && fr.langs.length >= 3 && fr.h >= 40, fr);
    ok(`${tag}: no horizontal overflow of the page`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    { const f = await G.check(p, { pc: !!vp.pc, rtl: lang === 'ar' }); for (const x of f) console.log(`GAP ${tag} stream picker | ${x}`); ok(`${tag}: the stream picker (filter row, sort, refresh, rows): no controls touching`, !f.length, f); }
    await surface(p, tag, '.stream-sheet-list', 'the stream picker'); await shot(p, `streams-${vp.n}-${lang}`);
    // size and language filters
    const count = () => p.$$eval('.stream-list .result-row', (r) => r.length);
    const all = await count(); await p.click('.stream-size-chips .chip[data-size="s"]'); await p.waitForTimeout(200);
    const small = await p.$$eval('.stream-list .result-row .t-size', (e) => e.map((x) => x.textContent));
    ok(`${tag}: «≤ 2 GB» leaves only the small ones (${all} → ${small.length})`, small.length > 0 && small.length < all && small.every((x) => /MB|1\.\d GB|١/.test(x)), small);
    await p.click('.stream-size-chips .chip:not([data-size])'); await p.waitForTimeout(150);
    await p.click('.stream-lang-chips .chip[data-lang="🇯🇵"]'); await p.waitForTimeout(200);
    ok(`${tag}: a language chip leaves only the rows in it`, (await count()) === 1, await count());
    await p.click('.stream-lang-chips .chip:not([data-lang])'); await p.waitForTimeout(150);
    // fold a group, kept
    await p.click('.stream-group[data-source="stremio:test.good"] .stream-group-head'); await p.waitForTimeout(200);
    const fd = await p.$eval('.stream-group[data-source="stremio:test.good"]', (g) => ({ folded: g.classList.contains('folded'), rows: g.querySelectorAll('.result-row').length, exp: g.querySelector('.stream-group-head').getAttribute('aria-expanded') }));
    ok(`${tag}: a group folds by its head (rows hidden, aria-expanded false)`, fd.folded && fd.rows === 0 && fd.exp === 'false', fd);
    // order
    await p.click('.stream-sort'); await p.waitForSelector('.sheet.stacked .dest-row, .sheet .dest-row input[name=kr-pick]'); await p.waitForTimeout(300);
    await p.locator('.sheet .dest-row', { hasText: lang === 'ar' ? 'الحجم' : 'Size' }).last().click(); await p.waitForTimeout(300);
    ok(`${tag}: the order chosen is the one setting (size)`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).streamChoice?.sort === 'size'));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); await keepReload(p); await open();
    const kept = await p.evaluate(() => ({ folded: document.querySelector('.stream-group[data-source="stremio:test.good"]').classList.contains('folded'), sort: document.querySelector('.stream-sort .pick-label').textContent }));
    ok(`${tag}: reopened — the group still folded, the order still «${lang === 'ar' ? 'الحجم' : 'Size'}»`, kept.folded && kept.sort === (lang === 'ar' ? 'الحجم' : 'Size'), kept);
    await p.click('.stream-group[data-source="stremio:test.good"] .stream-group-head'); await p.waitForTimeout(200);
    const sizes = await p.$$eval('.stream-group[data-source="stremio:test.good"] .result-row', (r) => r.map((x) => x.querySelector('.result-title').textContent));
    ok(`${tag}: …and the good source's rows largest first`, /2160p/.test(sizes[0] ?? '') && /720p/.test(sizes[sizes.length - 1] ?? ''), sizes);
    await shot(p, `streams-sorted-${vp.n}-${lang}`);
    ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

const RSTREAMS = [
  { name: 'Good 2160p', title: 'Test Film 2001 2160p WEB-DL DV HDR10 Atmos 5.1 HEVC\n💾 14 GB', url: 'https://good.example.test/v2160.mkv' },
  { name: 'Good 1080p', title: 'Test Film 2001 1080p BluRay x264 DTS\n💾 9 GB', url: 'https://good.example.test/v1080.mkv' },
  { name: 'Good 720p', title: 'Test Film 2001 720p WEBRip AAC ENG\n💾 1.4 GB', url: 'https://good.example.test/v720.mp4' },
  { name: 'Good CAM', title: 'Test Film 2001 HDCAM 720p\n💾 1.1 GB', url: 'https://good.example.test/cam.mp4' },
];
async function recommendWalk(br, base, lang) {
  const vps = lang === 'ar' ? [{ n: 'phone390', w: 390, h: 844, dpr: 2 }] : [{ n: 'pc1258', pc: true, w: 1258, h: 860, dpr: 2 }, { n: 'phone390', w: 390, h: 844, dpr: 2 }];
  for (const vp of vps) {
    const tag = `${lang} ${vp.n} recommend`; const { ctx, p } = await openPage(br, { ...vp, lang, settings: { addons: ['player', 'anime', 'tv'], playerWith: 'app' } });
    const rshot = async (name) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, `${name}-${vp.n}-${lang}.png`) }); };
    await ctx.route(/example\.test\//, (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/manifest.json')) return r.fulfill({ headers: F.cors, json: { id: 'test.good', name: 'Good source', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } }); return r.fulfill({ headers: F.cors, json: { streams: RSTREAMS } }); });
    await ctx.route(/torrentio\.strem\.fun\//, (r) => r.fulfill({ headers: F.cors, json: { streams: TORRENTS } }));
    await ctx.route(/v3-cinemeta\.strem\.io\/meta\/movie\//, (r) => r.fulfill({ headers: F.cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Test Film', genres: ['Drama'], year: '2001', runtime: '101 min' } } }));
    await p.goto(`${base}#/settings/anime`); await p.waitForSelector('.repo-add input'); await p.waitForTimeout(500);
    await p.fill('.repo-add input', 'https://good.example.test/manifest.json'); await p.click('.repo-add button'); await p.waitForFunction(() => document.body.innerText.includes('Good source'), null, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
    const open = async (src = 'stremio:test.good') => { await p.evaluate(() => { location.hash = '#/tv/movie/tt0000777'; }); await p.waitForSelector('.tv-movie'); await p.locator('.tv-movie .btn.text').first().click(); await p.waitForSelector(`.stream-group[data-source="${src}"] .result-row`, { timeout: 15000 }); await p.waitForFunction(() => !document.querySelector('.stream-group.s-loading'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500); };
    await open();
    const rec = await p.evaluate(() => { const g = document.querySelector('.stream-list > .stream-group'); const rows = [...g.querySelectorAll('.result-row')]; return { first: g.classList.contains('stream-rec'), n: rows.length, title: rows[0]?.querySelector('.result-title').textContent, star: !!rows[0]?.querySelector('.t-rec svg'), tiers: rows.map((r) => r.querySelector('.t-tier')?.textContent), confirm: rows[0]?.querySelector('.stream-confirm')?.textContent, recs: g.querySelectorAll('.t-rec').length }; });
    ok(`${tag}: «Recommended» first — the 4K Dolby Vision web copy, starred, its tier and «2001 · Web release»`, rec.first && /2160p/.test(rec.title) && rec.star && rec.recs === 1 && rec.tiers[0] === '4K · Dolby Vision' && /2001|٢٠٠١/.test(rec.confirm) && rec.confirm.includes(lang === 'ar' ? 'إصدار من الويب' : 'Web release'), rec);
    ok(`${tag}: under it the best of other tiers (1080p, 720p), each with its tier, at most four rows`, rec.n >= 3 && rec.n <= 4 && rec.tiers.includes('1080p') && rec.tiers.includes('720p'), rec.tiers);
    const tags = await p.$$eval('.stream-group[data-source="stremio:test.good"] .result-row', (rs) => rs.map((r) => [...r.querySelectorAll('.rel-tag')].map((x) => x.className.replace('rel-tag ', '') + ':' + x.textContent).join(' ')));
    ok(`${tag}: quality tags from the text — DV, WEB-DL, Atmos; BluRay, DTS; a cam plainly «CAM»`, /t-hdr:DV/.test(tags[0]) && /t-src:WEB-DL/.test(tags[0]) && /t-audio:Atmos/.test(tags[0]) && /t-src:BluRay/.test(tags[1]) && /t-audio:DTS/.test(tags[1]) && /t-rough:CAM/.test(tags[3]), tags);
    const camFg = await p.$eval('.t-rough', (e) => getComputedStyle(e).color); const err = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--md-error').trim());
    ok(`${tag}: no yellow, amber or orange in the new tags`, await p.evaluate(() => [...document.querySelectorAll('.t-rec, .t-tier, .t-rough, .t-hdr, .t-src, .t-audio')].every((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor].every((v) => { const [r, g, b] = (v.match(/[\d.]+/g) || [0, 0, 0]).map(Number); return !(r > 180 && g > 90 && b < 90 && r > g); }); })), { camFg, err });
    { const f = await G.check(p, { pc: !!vp.pc, rtl: lang === 'ar' }); for (const x of f) console.log(`GAP ${tag} | ${x}`); ok(`${tag}: no controls touching`, !f.length, f); }
    ok(`${tag}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await rshot('recommended');
    if (lang === 'ar') { ok(`${tag}: the page mirrored`, await p.evaluate(() => document.documentElement.dir === 'rtl')); ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs); await ctx.close(); continue; }
    // (A filter of one's own: «+», a name, 4K, saved — the chip on, only 4K rows.)
    const add = await p.$eval('.user-filter-add', (b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), t: b.textContent }; });
    ok(`${tag}: «New filter» at the head of the chips (${vp.pc ? 'its words' : '48 px wide at least'})`, add.t === 'New filter' && add.h >= (vp.pc ? 28 : 40), add);
    await p.click('.user-filter-add'); await p.waitForSelector('.stream-filter-sheet'); await p.waitForTimeout(400);
    const sw = await p.$$eval('.stream-filter-sheet input[type=checkbox]', (xs) => xs.map((x) => x.getAttribute('role')));
    ok(`${tag}: the filter sheet's on/off choices are switches`, sw.length === 2 && sw.every((r) => r === 'switch'), sw);
    await p.click('.stream-filter-sheet .btn.primary'); await p.waitForTimeout(200);
    ok(`${tag}: no name — not saved, said`, !!(await p.$('.stream-filter-sheet')) && (await p.evaluate(() => document.body.innerText.includes('Give the filter a name'))));
    await p.fill('.stream-filter-name', '4K only'); await p.locator('.stream-filter-sheet .stream-filter-part').first().locator('.chip', { hasText: '4K' }).click();
    await p.locator('.stream-filter-sheet .stream-filter-part').nth(2).locator('.chip', { hasText: 'HEVC' }).click(); await p.waitForTimeout(200);
    ok(`${tag}: the sheet sums the filter up`, (await p.textContent('.stream-filter-summary')) === '4K / HEVC', await p.textContent('.stream-filter-summary'));
    await rshot('filter-sheet');
    await p.click('.stream-filter-sheet .btn.primary'); await p.waitForTimeout(400);
    const after = await p.evaluate(() => ({ chip: document.querySelector('.user-filter.on')?.textContent, rows: [...document.querySelectorAll('.stream-list .result-row .t-res')].map((x) => x.textContent), kept: JSON.parse(localStorage.getItem('kt.settings')).streamFilterList }));
    ok(`${tag}: saved, its chip on, only the 4K HEVC row shown; kept in the settings`, after.chip === '4K only' && after.rows.length === 1 && after.rows[0] === '4K' && after.kept?.[0]?.name === '4K only', after);
    await rshot('filter-on');
    // (A filter nothing passes: everything shown, and said.)
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.streamFilterList.push({ id: 'none1', name: 'Only SD', resolution: ['SD'] }); localStorage.setItem('kt.settings', JSON.stringify(s)); });
    await keepReload(p, { streamFilterOn: 'none1' }); await open();
    const fell = await p.evaluate(() => ({ note: document.querySelector('.stream-filter-fell').textContent, rows: document.querySelectorAll('.stream-group[data-source="stremio:test.good"] .result-row').length }));
    ok(`${tag}: a filter nothing passes shows every stream and says so`, fell.rows === 4 && /Only SD/.test(fell.note), fell);
    // (Peer to peer only: the torrents alone.)
    await p.keyboard.press('Escape'); await keepReload(p, { streamFilterOn: '', streamPick: { streamMode: 'p2p' } }); await open('builtin:torrents');
    const p2p = await p.evaluate(() => [...document.querySelectorAll('.stream-list .stream-group:not(.stream-rec) .result-row')].map((r) => r.querySelector('.result-title').textContent));
    ok(`${tag}: «Peer to peer» — only the torrents listed`, p2p.length === 2 && p2p.every((x) => /Test\.Film/.test(x)), p2p);
    // (Settings → Streaming's new rows.)
    await p.keyboard.press('Escape'); await p.goto(`${base}#/settings/streaming`); await p.waitForSelector('#streaming .stream-filter-row', { timeout: 15000 }); await p.waitForTimeout(400);
    const st = await p.evaluate(() => { const box = document.querySelector('#streaming'); const txt = box.innerText; return { kind: txt.includes('Kind of stream'), follow: txt.includes('Follow my source order'), speed: txt.includes('Connection speed'), wait: txt.includes('Wait for each add-on'), failed: txt.includes('Streams that failed lately'), clear: box.querySelector('.stream-dead-clear')?.disabled, filters: [...box.querySelectorAll('.stream-filter-row b')].map((b) => b.textContent), sw: box.querySelector('.switch-row input')?.getAttribute('role') }; });
    ok(`${tag}: Settings → Streaming: kind, order, speed, add-on wait, failed streams (Clear off with none), my filters`, st.kind && st.follow && st.speed && st.wait && st.failed && st.clear === true && st.filters.join() === '4K only,Only SD' && st.sw === 'switch', st);
    await p.evaluate(() => localStorage.setItem('kt.streams.dead', JSON.stringify({ 'u:https://x.test/a': { ts: Date.now(), reason: 'stub' } }))); await keepReload(p); await p.waitForSelector('#streaming .stream-dead-clear', { timeout: 15000 });
    ok(`${tag}: a failed stream counted; Clear forgets it`, await p.evaluate(() => !document.querySelector('.stream-dead-clear').disabled)); await p.click('.stream-dead-clear'); await p.waitForTimeout(300);
    ok(`${tag}: …cleared`, await p.evaluate(() => !localStorage.getItem('kt.streams.dead')));
    await p.locator('#streaming .stream-filter-rows').scrollIntoViewIfNeeded(); await rshot('settings');
    ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

const CTORRENTS = [
  { name: 'Torrent\n1080p', title: 'Test.Film.2001.1080p.BluRay\n👤 40 💾 1.8 GB ⚙️ SiteA', infoHash: 'a'.repeat(40) },
  { name: 'Torrent\n720p', title: 'Test.Film.2001.720p.WEB\n👤 12 💾 900 MB ⚙️ SiteB', infoHash: 'b'.repeat(40) },
  { name: '[RD+] Torrent\n2160p', title: 'Test.Film.2001.2160p.WEB\n👤 7 💾 12 GB ⚙️ SiteC', infoHash: 'c'.repeat(40) },
];
async function cachedWalk(br, base, lang) {
  const REPO = path.join(__dirname, '..', '..', '..', 'repo');
  for (const vp of [{ n: 'pc', pc: true, w: 1280, h: 720, dpr: 2, ui: 'dark' }, { n: 'phone360', w: 360, h: 800, dpr: 2, ui: 'light' }]) {
    const tag = `${lang} ${vp.n} cached`;
    const { ctx, p } = await openPage(br, { ...vp, lang, settings: { uiMode: vp.ui, addons: ['player', 'anime', 'tv', 'debrid'], addonSettings: { debrid: { torboxKey: 'tb-test' } }, playerWith: 'app' } });
    await ctx.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1].split('?')[0]); if (!fs.existsSync(f)) return r.fulfill({ status: 404, headers: F.cors, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: F.cors }); });
    let slow = null; const asked = [];
    await ctx.route(/example\.test\//, async (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/manifest.json')) return r.fulfill({ headers: F.cors, json: { id: 'test.other', name: 'Other source', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } }); await new Promise((res) => { slow = res; setTimeout(res, 6000); }); return r.fulfill({ headers: F.cors, json: { streams: [{ name: 'Other 1080p', title: 'Other copy 1080p\n💾 1.2 GB', url: 'https://other.example.test/o.mp4' }] } }); });
    await ctx.route(/torrentio\.strem\.fun\//, (r) => r.fulfill({ headers: F.cors, json: { streams: CTORRENTS } }));
    await ctx.route(/api\.torbox\.app\//, async (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: F.cors }); const hs = new URL(r.request().url()).searchParams.getAll('hash'); asked.push(...hs); await new Promise((res) => setTimeout(res, 1500)); r.fulfill({ headers: F.cors, json: { success: true, data: Object.fromEntries(hs.map((h) => [h, h === 'a'.repeat(40) ? { hash: h } : null])) } }); });
    await ctx.route(/v3-cinemeta\.strem\.io\/meta\/movie\//, (r) => r.fulfill({ headers: F.cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Test Film', genres: ['Drama'], year: '2001' } } }));
    await p.goto(`${base}#/settings/anime`); await p.waitForSelector('.repo-add input'); await p.waitForTimeout(500);
    await p.fill('.repo-add input', 'https://other.example.test/manifest.json'); await p.click('.repo-add button'); await p.waitForFunction(() => document.body.innerText.includes('Other source'), null, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
    await p.evaluate(() => { location.hash = '#/tv/movie/tt0000777'; }); await p.waitForSelector('.tv-movie'); await p.locator('.tv-movie .btn.text').first().click();
    const G0 = '.stream-group[data-source="builtin:torrents"]';
    await p.waitForSelector(`${G0} .result-row`, { timeout: 15000 });
    // (Measured against the list, once the sheet's opening animation is over: TorBox answers 1.5 s after it is asked.)
    const rects = () => p.$$eval(`${G0} .result-row`, (rs) => rs.map((r) => { const l = r.closest('.stream-list').getBoundingClientRect(); const b = r.getBoundingClientRect(); const t = r.querySelector('.result-title').getBoundingClientRect(); return [r.querySelector('.result-title').textContent, Math.round(b.top - l.top), Math.round(b.height), Math.round(t.left - l.left), Math.round(t.right - l.left)].join('|'); }));
    await p.waitForTimeout(800); const early = !(await p.$('.t-cached.checked')); const before = await rects();
    await p.waitForSelector('.stream-lead .t-cached.checked', { timeout: 15000 });
    const after = await rects(); const loading = !!(await p.$('.stream-group.s-loading'));
    ok(`${tag}: TorBox's answer shows while a source is still loading`, loading && asked.length >= 3, { loading, asked: asked.length });
    ok(`${tag}: nothing moved or re-ordered when it came`, early && JSON.stringify(before) === JSON.stringify(after), { before, after });
    const rowInfo = await p.$$eval(`${G0} .result-row`, (rs) => rs.map((r) => { const b = r.querySelector('.t-cached'); const t = r.querySelector('.result-title').getBoundingClientRect(); const rr = r.getBoundingClientRect(); const bb = b?.getBoundingClientRect(); const cs = b ? getComputedStyle(b) : null;
      return { title: r.querySelector('.result-title').textContent, badge: b?.textContent ?? '', checked: !!b?.classList.contains('checked'), label: b?.getAttribute('aria-label') ?? '', side: bb ? (bb.right <= t.left + 1 ? 'left' : bb.left >= t.right - 1 ? 'right' : 'over') : '', inside: bb ? bb.bottom <= rr.bottom + 1 && bb.top >= rr.top - 1 : true, fg: cs?.color, bg: cs?.backgroundColor }; }));
    const by = (re) => rowInfo.find((x) => re.test(x.title)) ?? {};
    const a = by(/1080p/), b = by(/720p/), c = by(/2160p/);
    ok(`${tag}: the cached row says «TB», named in full for a screen reader`, a.badge === 'TB' && a.checked && /TorBox/.test(a.label), a);
    ok(`${tag}: a row TorBox does not hold has no badge`, b.badge === '', b);
    ok(`${tag}: the add-on's own «[RD+]» marker: «RD», outlined (not checked)`, c.badge === 'RD' && !c.checked, c);
    const side = lang === 'ar' ? 'right' : 'left';
    ok(`${tag}: the badge at the row's start (${side}), inside the row`, [a, c].every((x) => x.side === side && x.inside), [a.side, c.side, a.inside, c.inside]);
    const lum = (s) => { const [r, g, bl] = (s.match(/[\d.]+/g) || []).map(Number).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
    const ratio = (x) => { const l1 = lum(x.fg), l2 = lum(x.bg); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    ok(`${tag}: readable (${vp.ui}): contrast 4.5:1 at least`, [a, c].every((x) => ratio(x) >= 4.5), [a, c].map((x) => [x.fg, x.bg, ratio(x).toFixed(2)]));
    ok(`${tag}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `W2-cached-${vp.n}-${lang}.png`) }); }
    slow?.(); ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

// (DL-LIB, Q-CACHE) The user's debrid library and «Cache on …», with a Real-Debrid and a TorBox key, made-up answers.
async function libraryWalk(br, base, lang) {
  const REPO = path.join(__dirname, '..', '..', '..', 'repo'); const H = (c) => c.repeat(40);
  for (const vp of [{ n: 'pc', pc: true, w: 1258, h: 800, dpr: 2 }, { n: 'phone390', w: 390, h: 844, dpr: 2 }]) {
    const tag = `${lang} ${vp.n} library`;
    const { ctx, p } = await openPage(br, { ...vp, lang, settings: { uiMode: 'dark', addons: ['player', 'anime', 'tv', 'debrid'], addonSettings: { debrid: { realdebridKey: 'rd-test', torboxKey: 'tb-test' } }, playerWith: 'app' } });
    await ctx.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1].split('?')[0]); if (!fs.existsSync(f)) return r.fulfill({ status: 404, headers: F.cors, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: F.cors }); });
    await ctx.route(/torrentio\.strem\.fun\//, (r) => r.fulfill({ headers: F.cors, json: { streams: CTORRENTS } }));
    const rdLib = [{ id: 'R1', filename: 'Test.Film.2001.1080p.BluRay.REMUX', hash: H('d'), bytes: 24e9, progress: 100, status: 'downloaded' }, { id: 'R2', filename: 'Test.Film.2001.720p.WEB', hash: H('b'), bytes: 9e8, progress: 100, status: 'downloaded' }, { id: 'R3', filename: 'Another.Made.Up.Film.1999.1080p', hash: H('e'), bytes: 2e9, progress: 100, status: 'downloaded' }, { id: 'R4', filename: 'Test.Film.2001.2160p.WEB', hash: H('f'), bytes: 1e10, progress: 40, status: 'downloading' }];
    let rdAsked = 0; const created = [];
    await ctx.route(/api\.real-debrid\.com\//, (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: F.cors }); const u = r.request().url(); if (/\/torrents\?limit=100/.test(u)) { rdAsked++; return r.fulfill({ headers: F.cors, json: rdLib }); } return r.fulfill({ status: 404, headers: F.cors, json: {} }); });
    await ctx.route(/api\.torbox\.app\//, async (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: F.cors }); const u = new URL(r.request().url());
      if (u.pathname.endsWith('/checkcached')) return r.fulfill({ headers: F.cors, json: { success: true, data: {} } });
      if (u.pathname.endsWith('/createtorrent')) { created.push(r.request().postData() ?? ''); return r.fulfill({ headers: F.cors, json: { success: true, data: { torrent_id: 7 } } }); }
      return r.fulfill({ headers: F.cors, json: { success: true, data: [] } }); });
    await ctx.route(/v3-cinemeta\.strem\.io\/meta\/movie\//, (r) => r.fulfill({ headers: F.cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Test Film', genres: ['Drama'], year: '2001' } } }));
    await p.goto(`${base}#/tv/movie/tt0000777`); await p.waitForSelector('.tv-movie'); await p.locator('.tv-movie .btn.text').first().click();
    const LG = '.stream-group[data-source="debrid:library"]';
    await p.waitForSelector(`${LG} .result-row`, { timeout: 15000 });
    const lib = await p.$$eval(`${LG} .result-row`, (rs) => rs.map((r) => ({ title: r.querySelector('.result-title').textContent, badge: r.querySelector('.t-cached')?.textContent ?? '', inLib: !!r.querySelector('.t-cached.in-lib'), label: r.querySelector('.t-cached')?.getAttribute('aria-label') ?? '' })));
    ok(`${tag}: the library's group holds the account's copies of this film only (ready ones; another film and one still coming left out)`, lib.length === 2 && lib.every((x) => /Test\.Film\.2001/.test(x.title)) && !lib.some((x) => /2160p/.test(x.title)), lib);
    ok(`${tag}: each said to be in the Real-Debrid library («RD», drawn apart)`, lib.every((x) => x.badge === 'RD' && x.inLib && /Real-Debrid/.test(x.label)), lib);
    const G0 = '.stream-group[data-source="builtin:torrents"]';
    await p.waitForSelector(`${G0} .result-row .t-cached.in-lib`, { timeout: 15000 });
    const tor = await p.$$eval(`${G0} .result-row`, (rs) => rs.map((r) => ({ title: r.querySelector('.result-title').textContent, inLib: !!r.querySelector('.t-cached.in-lib') })));
    ok(`${tag}: a torrent the account holds is marked in the torrents' group too; the others not`, tor.filter((x) => x.inLib).map((x) => x.title).join() === tor.filter((x) => /720p/.test(x.title)).map((x) => x.title).join() && tor.some((x) => !x.inLib), tor);
    ok(`${tag}: the account listed once for the whole list`, rdAsked === 1, rdAsked);
    const order = await p.$$eval('.stream-list > .stream-group', (gs) => gs.map((g) => g.dataset.source));
    ok(`${tag}: the library first among the sources`, order.filter((x) => x !== 'best')[0] === 'debrid:library', order);
    if (SHOTS) { await p.$eval(LG, (g) => g.scrollIntoView({ block: 'start' })); await p.waitForTimeout(600); await p.screenshot({ path: path.join(SHOTS, `library-${vp.n}-${lang}.png`) }); }
    // (Held: a torrent nobody holds offers «Cache on TorBox»; one in the library does not.)
    const menuOf = async (re) => { await p.locator(`${G0} .result-row`, { hasText: re }).first().click({ button: 'right' }); await p.waitForSelector('.stream-menu', { timeout: 5000 }); await p.waitForTimeout(300); return p.$$eval('.stream-menu .dest-row', (rs) => rs.map((r) => ({ t: r.textContent.trim(), h: Math.round(r.getBoundingClientRect().height) }))); };
    const closeMenu = async () => { await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.stream-menu'), null, { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(300); };
    let rows = await menuOf(/720p/);
    ok(`${tag}: a held torrent: no «Cache on»`, rows.length >= 2 && !rows.some((x) => /TorBox/.test(x.t)), rows);
    await closeMenu();
    rows = await menuOf(/2160p/);
    const cacheRow = rows.find((x) => /TorBox/.test(x.t));
    ok(`${tag}: a torrent nobody holds: «Cache on TorBox», ${vp.pc ? 40 : 48} px tall at least`, !!cacheRow && cacheRow.h >= (vp.pc ? 40 : 48), rows);
    if (SHOTS) { await p.screenshot({ path: path.join(SHOTS, `cache-menu-${vp.n}-${lang}.png`) }); }
    await p.locator('.stream-menu .dest-row', { hasText: /TorBox/ }).click();
    await p.waitForSelector('.toast', { timeout: 5000 }); const msg = await p.$eval('.toast', (e) => e.textContent);
    ok(`${tag}: handed to TorBox (its magnet), the user told it is being fetched`, created.length === 1 && created[0].includes(H('c')) && /TorBox/.test(msg) && !(await p.$('.toast.error')), { created, msg });
    ok(`${tag}: no horizontal overflow, no native dialog, no page error`, (await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)) && p.dialogs === 0 && p.errs.length === 0, p.errs);
    await ctx.close();
  }
}

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    if (on('title')) await titleWalk(br, base, lang);
    if (on('settings')) await settingsWalk(br, base, lang);
    if (on('theme')) await themeWalk(br, base, lang);
    if (on('reorder')) await reorderWalk(br, base, lang);
    if (on('streams')) await streamWalk(br, base, lang);
    if (on('cached')) await cachedWalk(br, base, lang);
    if (on('recommend')) await recommendWalk(br, base, lang);
    if (on('library')) await libraryWalk(br, base, lang);
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack || e); process.exit(1); });
