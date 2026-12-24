// The Manga section driven end to end in the REAL Android app (a debug build, the real engine pack of the same commit) in
// an emulator — preflight.yml's «Android drive (manga in the real app)» (by hand: input mangadrive), mangadrive-run.sh.
// What must be certain is asked of our own made-up repository, extensions and site, which this program serves itself
// (mangasite.mjs, mangaext.py); a few real sources are asked a question or two each at the end (--real), for figures only.
// The touches are the phone's own, the pictures are of the whole screen, and what the section made of it is read in its
// page over DevTools. What the whole phone bears meanwhile is measured by a part of its own, only when it is named: --only load
// (mangaload.mjs; its figures in load.json, two runs side by side by loadcompare.mjs). An hour of page after page is
// another such part: --only hour, or hour:20 for twenty minutes, or hour:20:three of quick swipes alone (mangahour.mjs; a line a minute in hour.jsonl).
//
//   node tests/drive/mangaandroid.mjs --out <dir> --repo <mangaext.py's folder> --packs <the pack's folder>
//        --cert <pem> --key <pem> [--real] [--old] [--only start,repos,…]
//   --old: a phone whose web view is too old for the app's page (the emulator's images before Android 12): the engine is
//          asked by the app's own calls, without the page — started, a repository added, a search, a page's picture.
//   Node 22. Writes <out>/results.json, summary.md, drive.log and the pictures as it goes. Exit 1: a required row is not ok.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { BACK, HOME, Hand, PKG, Report, SLEEP, WAKE, adb, adbRaw, attach, find, key, kill, locks, memory, must, notes, onTop, patch, pidOf, said, sh, sleep, tap, until } from './droid.mjs';
import { PORTS, draw, serve, works } from './mangasite.mjs';
import { hour, kindOf, minutesOf } from './mangahour.mjs';
import { laidBare, load } from './mangaload.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : '1']] : a), []));
const R = new Report(args.out || 'mangadrive-out'); const MANGA = `${PKG}:manga`; const REPO = `https://127.0.0.1:${PORTS.repo}/index.pb`; const NOTE = 8331;
const only = args.only ? new Set(args.only.split(',').map((x) => x.split(':')[0])) : null; const minutes = only?.has('hour') ? minutesOf(args.only) : 0; const want = (part) => !only || only.has(part);
const keys = JSON.parse(fs.readFileSync(path.join(args.repo, 'keys.json'), 'utf8'));
/** Our own extensions' sources, by the extension's short name: numbers that no repository of the world has (mangaext.py). */
const ID = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(args.repo, 'index.pb'), 'utf8')).extensionList.extensions.map((x) => [x.packageName.split('.').pop(), String(x.sources[0].id)]));
const site = await serve({ repo: args.repo, packs: args.packs, tls: { cert: fs.readFileSync(args.cert), key: fs.readFileSync(args.key) } });
for (const p of Object.values(PORTS)) adb('reverse', `tcp:${p}`, `tcp:${p}`);

let page = null, hand = null;
/** After a row that is not ok, in drive.log: what stands on the screen, what runs, and what the app's two processes said last. */
R.clue = async (since) => {
  const at = page && !page.closed ? await Promise.race([shows(), sleep(8000).then(() => 'the page does not answer')]) : 'no page at hand'; return [`on top ${onTop() || '?'}; app ${pidOf(PKG) || '–'}, engine ${pidOf(MANGA) || '–'}; ${at}`, ...(page?.errors ?? []).slice(-3), ...said(since)];
};
const ev = (fn, arg, ms) => page.evaluate(fn, arg, ms);
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
/** The engine asked as the section asks it: { ok } or { kind, message, detail }. */
/** Any answer of the engine's own, a repository out of reach included, is a sign of life. */
const lives = (r) => !!r && (!!r.ok || !['none', 'no-engine', 'crashed'].includes(r.kind));
const ask = (name, ...a) => ev(async ([n, x]) => { const E = window.__ktMangaEngine; if (!E) return { kind: 'none' }; try { const r = await E[n](...x); return { ok: r === undefined ? true : r }; } catch (e) { return { kind: e.kind || e.name, message: String(e.message || e), detail: e.detail || null }; } }, [name, a], 150000);
const plugin = (name, o = {}) => ev(async ([n, x]) => { try { return { ok: (await window.Capacitor.Plugins.KurokawaTools[n](x)) ?? true }; } catch (e) { return { wrong: String(e.message || e) }; } }, [name, o], 150000);
const jobs = async () => (await plugin('mangaJobList')).ok?.jobs ?? [];
const hash = () => ev(() => location.hash);
const go = async (to) => { await ev((h) => { location.hash = h; }, to); await sleep(700); };
// (Not the grey boxes that stand there until something is known.)
const cards = '.mgs-results .mgs-card, .mgs-results .kc:not(.kc-skel)';
/** What the search shows now, in its own words: which extension it asks, how far it is, what it says instead of cards. */
const shows = () => ev((c) => { const t = (s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean); return `${location.hash.replace(/^#/, '')}: ${[...t('.mgs-over .mf-chip'), ...t('.mgs-count'), ...t('.mgs-asked'), ...t('.mgs-none h2'), ...t('.mgs-line')].map((x) => `«${x}»`).join(' ')}, ${document.querySelectorAll(c).length} card(s)${document.querySelector('.kc-grid-skel') ? ', still empty boxes' : ''}`; }, cards).catch((e) => String(e.message || e));
/** Cards of a search waited for; when they do not come: what the page shows, and what the engine itself says to the same question. */
async function cardsCome(source, ms, { name = '', least = 1 } = {}) {
  if (await until(() => ev(([s, n, l]) => [...document.querySelectorAll(s)].filter((c) => c.textContent.includes(n)).length >= l, [cards, name, least]), ms, 300)) return;
  const at = await shows(), a = await ask('search', source, 'Qoppa', 1, []); throw new Error(`waited ${Math.round(ms / 1000)} s for ${least > 1 ? `${least} cards` : `a card «${name}»`}; the page: ${at}; the engine: ${a.ok ? `${a.ok.items?.length} found` : `${a.kind}: ${a.message}`}`);
}
const coversSeen = (sel) => ev((s) => [...document.querySelectorAll(s)].filter((i) => i.complete && i.naturalWidth > 10).length, `:is(${sel}) img`);

async function settings(lang) {
  await ev((l) => {
    const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); s.addons = [...new Set([...(s.addons || []), 'manga'])]; localStorage.setItem('kt.settings', JSON.stringify(s));
    localStorage.setItem('kt.onboard', 'done'); // (the first start's welcome: begun before this was said, it would open again over the page)
    localStorage.setItem('kr.lang', l); for (const k of ['kt.update.lastCheck', 'kt.firstrun.done', 'kt.welcome.done']) localStorage.setItem(k, String(Date.now()));
  }, lang);
}
const inPage = async () => { await page.waitFor(() => !!window.Capacitor && !!document.querySelector('.bottom-nav, .nav-rail, .fr-start, .firstrun'), undefined, 90000, 'the app’s page'); };
/** The app opened (again): its page at hand, its pack looked for on this machine and not at a release. */
async function open(why, { reload = false } = {}) {
  page?.close(); sh(`am start -W -n ${PKG}/.MainActivity`, 60000); page = await attach(); hand = new Hand(page, R); await inPage();
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__KT_TEST_PACKS_BASE__="http://127.0.0.1:${PORTS.packs}/"` }); await ev((b) => { window.__KT_TEST_PACKS_BASE__ = b; }, `http://127.0.0.1:${PORTS.packs}/`);
  if (reload) await again(); R.log(`   opened (${why}): process ${page.pid}, ${await hash()}`);
}
async function again() { await page.send('Page.reload', {}).catch(() => undefined); await sleep(1500); await inPage(); await sleep(1200); hand.cal = null; }
const reader = () => ev(() => { const r = window.__ktReader; if (!r?.run?.cur) return null; const p = r.run.cur.pages; return { chapter: r.run.cur.row?.number ?? null, page: r.run.page, of: p?.pages?.length ?? 0, kind: r.viewer?.itemKind ?? '', lay: !!document.querySelector('.mr-lay:not([hidden])'), mode: r.mode?.(), over: !!r.zonesOff || !!r.bars }; });
/** The page alone: the picture of where to tap goes at the first tap or by itself, and a tap in the middle brings the bars or takes them away. */
const bare = () => laidBare({ over: async () => !!(await reader())?.over, sheet: () => page.has('.sheet'), back: () => key(BACK), middle: () => hand.at(0.5, 0.5) });
const reading = (ch, ms = 60000) => until(async () => { const r = await reader(); return r && r.kind === 'page' && !r.lay && (ch === undefined || r.chapter === ch) ? r : null; }, ms, 400);
/** A search in one source by the page's own clock: when the engine had answered, when the first real card stood there, when the first cover was drawn. */
async function clock(source, q) {
  const w = await ev(async ([to, c]) => {
    performance.clearResourceTimings(); const t0 = performance.now(), at = {}, now = () => Math.round(performance.now() - t0); location.hash = to;
    while (now() < 60000 && !at.cover) {
      await new Promise((f) => setTimeout(f, 40)); const e = performance.getEntriesByType('resource').find((x) => /^http:\/\/127\.0\.0\.1:\d+\/search/.test(x.name) && x.responseEnd > t0); if (e) at.engine ??= Math.round(e.responseEnd - t0);
      const l = [...document.querySelectorAll(c)]; if (l.length) at.card ??= now(); if (l.some((x) => [...x.querySelectorAll('img')].some((i) => i.complete && i.naturalWidth > 10))) at.cover ??= now(); if (at.card && now() - at.card > 20000) break;
    }
    return at;
  }, [`#/manga/search?q=${encodeURIComponent(q)}&on=${source}`, cards], 90000);
  const say = (x) => (x === undefined ? 'never' : secs(x)); return { ...w, words: `the engine’s answer after ${say(w.engine)}, the first card ${say(w.card)}, its cover ${say(w.cover)}` };
}
/** One of our works opened from a search in one of our sources, as a reader does it. */
async function openWork(name, source, ms = 40000) {
  await go(`#/manga/search?q=Qoppa&on=${source}`); await cardsCome(source, ms, { name });
  await hand.tap(cards, { says: name }); await page.seen('.mw-row', ms); await sleep(600);
}

/* ---------- 1: the section, its engine ---------- */
async function start() {
  await R.step('7', 'a pack changed on its way is refused, in plain words', async () => {
    site.bend = true; const t0 = Date.now(); await go('#/'); await hand.tap('.bottom-nav a[href="#/manga"], .bottom-nav [data-id="manga"], .bottom-nav [data-to="/manga"], .bottom-nav button', { says: 'Manga' }).catch(() => go('#/manga'));
    await page.seen('.mgs-line.bad', 240000); const s = R.shot('pack-refused'); const text = await page.text('.mgs-line.bad span'), here = sh(`run-as ${PKG} sh -c 'ls files/packs 2>/dev/null; ls no_backup 2>/dev/null'`);
    const asked = site.hits(/^packs:.*\.zip/, t0).length; must(asked, `«${text}», but the pack itself was never asked for`);
    return { ok: !!text && !pidOf(MANGA), note: `fetched ${asked} time(s); «${text}»; no process of the engine; kept: ${here.replace(/\s+/g, ' ')}`, shot: s };
  });
  site.bend = false;
  await R.step('1', 'the section opens, the pack is fetched and the engine answers', async () => {
    if (!(await page.has('.mgs-line.bad button'))) await go('#/manga'); else await hand.tap('.mgs-line.bad button'); const t0 = Date.now(); let bar = '', bad = 0;
    await until(async () => { bad = (await page.has('.mgs-line.bad')) ? bad || Date.now() : 0; if (bad && Date.now() - bad > 8000) return true; const l = await page.evaluate(() => { const e = document.querySelector('.mgs-line:not([hidden]) span'); return e ? e.textContent : ''; }); if (l) bar = l; return !(await page.has('.mgs-line')) && pidOf(MANGA); }, 240000, 300);
    must(!bad || pidOf(MANGA), `«${bar}»; the pack was asked for ${site.hits(/^packs:.*\.zip/, t0).length} time(s)`); const first = await ask('sources'); const t = Date.now() - t0; must(lives(first), `${first.kind}: ${first.message}`); await sleep(1500);
    return { ok: !!pidOf(MANGA), note: `first answer ${secs(t)} after the tap, with the pack (${fs.statSync(path.join(args.packs, packFile())).size >> 20} MB) fetched and unpacked; process ${pidOf(MANGA)}; «${bar}»`, shot: R.shot('section') };
  });
  await R.step('1', 'the engine’s memory once it has answered', async () => { must(pidOf(MANGA), 'the engine’s process is not there'); const m = memory(MANGA); return { ok: m > 0 && m < 400, note: `${m} MB in ${MANGA}, ${memory(PKG)} MB in the app` }; });
  await R.step('1', 'started again: how long without the pack to fetch', async () => { await ask('stop'); const gone = await until(() => !pidOf(MANGA), 20000); const t0 = Date.now(); const r = await ask('sources'); must(lives(r), r.message); return { ok: !!gone, note: `the process ${gone ? 'ended when it was let go' : 'stayed'}; answered again after ${secs(Date.now() - t0)}` }; });
}
const packFile = () => fs.readdirSync(args.packs).find((f) => f.endsWith('.zip'));

/* ---------- 2: the built-in repositories ---------- */
async function repos() {
  await R.step('2', 'the six built-in repositories are read', async () => {
    let last = null; await until(async () => { const r = await ask('repos', true); last = r.ok ?? last; return r.ok && r.ok.length >= 6 && r.ok.every((x) => x.extensions > 0 || x.error); }, 180000, 4000); must(last, 'no list of them');
    const src = (await ask('sources')).ok ?? []; await go('#/manga/extensions/repos'); await page.seen('.mx-reporow', 60000); await sleep(1500);
    // (One with nothing but what is for adults is read too, and not on the page while that is switched off.)
    const rows = await ev(() => document.querySelectorAll('.mx-reporow').length), hidden = (r) => r.extensions > 0 && r.extensions === r.adult, due = last.filter((r) => !hidden(r)).length;
    return { ok: last.length >= 6 && last.every((r) => !r.error) && rows === due && src.length > 1000, note: `${src.length} sources; ${last.map((r) => `${hidden(r) ? 'one for adults only, not on the page' : r.name}: ${r.error ? `NOT READ (${r.error.kind ?? JSON.stringify(r.error)})` : r.extensions}`).join(', ')}; ${rows} on the page`, shot: R.shot('repositories') };
  });
}

/* ---------- 3: our own repository, and an extension of it ---------- */
async function extension() {
  await R.step('3', 'a repository is added by its link, its key shown first', async () => {
    const taken = ((await ask('sources')).ok ?? []).filter((x) => Object.values(ID).includes(String(x.id))); must(!taken.length, `a built-in repository has a source with the number of one of ours (change it in mangaext.py and Drive.kt): ${taken.map((x) => `${x.id} ${x.name}`).join(', ')}`);
    await go('#/manga/extensions/repos'); await page.seen('.mx-addrepo', 40000); await hand.tap('.mx-addrepo'); await page.seen('.mx-add .mx-link', 10000); await sleep(500); await hand.tap('.mx-add .mx-link'); await sleep(900); hand.type(REPO);
    await page.seen('.mx-add .mx-found', 60000); const said = await page.text('.mx-add .mx-look'); const s = R.shot('repository-found'); await sleep(300);
    await hand.tap('.mx-add .mx-go'); const mine = await until(async () => (await ask('repos')).ok?.find((r) => r.key === keys.ours), 30000); must(mine, 'it was not added');
    return { ok: said.replace(/\W/g, '').toLowerCase().includes(keys.ours.slice(0, 8)), note: said, shot: s };
  });
  await R.step('3', 'our extension is fetched, its signature and fingerprint checked, and loaded', async () => {
    const t0 = Date.now(); await go(`#/manga/search?q=Qoppa&on=${ID.paper}`); await cardsCome(ID.paper, 60000, { least: 3 }); const t = Date.now() - t0;
    const drawn = await until(async () => (await coversSeen(cards)) >= 3, 20000); await sleep(500); const got = site.hits(/^repo:\/apk\/paper/).length; const s = R.shot('search-ours');
    const a = await ask('search', ID.paper, 'Qoppa', 1, []), at = await shows(); await go('#/manga'); const w = await clock(ID.paper, 'Lantern'); return { ok: got === 1 && !!drawn && a.ok?.items?.length === 3 && at.includes('Paper Shelf'), note: `${at}; 3 found ${secs(t)} after the question, the file fetched ${got} time(s), covers drawn: ${drawn ? 'all' : 'no'}; loaded already: ${w.words}`, shot: s };
  });
}

/* ---------- 4: a chapter read ---------- */
async function read() {
  await R.step('4', 'a chapter opens in the reader', async () => {
    await openWork('Qoppa Lantern', ID.paper); const work = R.shot('work'); await hand.tap('.mw-go'); let r = await reading(undefined, 60000);
    must(r, 'no page of it was shown'); await sleep(1200); r = await reader();
    return { ok: r.of === 6 && r.chapter === 1, note: `chapter ${r.chapter}, page ${r.page + 1} of ${r.of}, ${r.mode ?? ''}; the work’s page: ${work}`, shot: R.shot('reader') };
  });
  await R.step('4', 'the bars come and go over pages that stand still', async () => {
    must(await reader(), 'the reader is not open'); await bare(); await hand.ready(); const wrong = []; let shot, heights = '';
    for (const on of [true, false, true, false]) {
      // (Every frame from before the tap to a second and more after it: the window's height, the page's place, the bars' room.)
      must(await ev(() => {
        const mid = innerHeight / 2, el = [...document.querySelectorAll('.comic-stage :is(img, canvas)')].find((x) => { const r = x.getBoundingClientRect(); return r.height > 8 && r.top <= mid && r.bottom >= mid; }); if (!el) return false;
        const o = window.__still = { go: true, h: [], y: [], pad: [], frames: 0 }, add = (l, v) => { if (l.at(-1) !== v) l.push(v); }, pad = (s, k) => getComputedStyle(document.querySelector(s))[k];
        const at = () => { o.frames++; add(o.h, `${innerWidth}x${innerHeight}`); const r = el.getBoundingClientRect(); add(o.y, `${r.left.toFixed(1)},${r.top.toFixed(1)}`); if (!document.querySelector('.mr-root.immersive')) add(o.pad, `${pad('.mr-top', 'paddingTop')} ${pad('.mr-foot', 'paddingBottom')}`); if (o.go) requestAnimationFrame(at); }; at(); return true;
      }), 'no page in the middle of the screen');
      await hand.at(0.5, 0.5); await sleep(1700); const r = await ev(() => { const o = window.__still, f = [...document.querySelectorAll('.mr-foot button')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().bottom), t = [...document.querySelectorAll('.mr-top button')].map((x) => x.getBoundingClientRect().top); o.go = false; return { ...o, up: !document.querySelector('.mr-root.immersive'), foot: Math.max(...f), top: Math.min(...t) }; });
      const word = on ? 'coming' : 'going'; if (r.up !== on) wrong.push(`a tap did not have them ${word}`); if (r.h.length > 1) wrong.push(`${word}: the window ${r.h.join(' → ')}`); if (r.y.length > 1) wrong.push(`${word}: the page ${r.y.slice(0, 6).join(' → ')}`); if (r.pad.length > 1) wrong.push(`${word}: the bars' room ${r.pad.join(' → ')}`);
      if (!on) continue; shot = R.shot('reader-bars');
      // (The system's own word for where its bars are, against where our buttons are on the screen.)
      const said = sh('dumpsys window'), frame = (t) => said.match(new RegExp(`(?:${t})[^\\n]*?frame=\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]`))?.slice(1).map(Number), nav = frame('type=navigationBars|ITYPE_NAVIGATION_BAR'), clock = frame('type=statusBars|ITYPE_STATUS_BAR'); const px = (y) => Math.round(hand.cal.y + y * hand.cal.dpr);
      heights = `${r.frames} frames, room ${r.pad[0]}, buttons ${px(r.top)}–${px(r.foot)}, the clock to ${clock?.[3] ?? '?'}, the phone's buttons from ${nav?.[1] ?? '?'}`; if (nav && nav[1] > 0 && px(r.foot) > nav[1] + 1) wrong.push(`the foot ends at ${px(r.foot)}, under the phone's buttons at ${nav[1]}`); if (clock && px(r.top) < clock[3] - 1) wrong.push(`the top bar begins at ${px(r.top)}, under the clock to ${clock[3]}`);
    }
    return { ok: !wrong.length, note: wrong.length ? wrong.join('; ') : heights, shot };
  });
  await R.step('4', 'pages turn, and the next chapter follows', async () => {
    must(await reader(), 'the reader is not open'); await bare();
    const at = await reader(); const first = at.chapter; let side = null, r = at, turns = 0; const t0 = Date.now();
    // (Low on the screen: at half its height the page between two chapters has buttons.)
    for (const x of [0.12, 0.88, 0.12, 0.12]) { await bare(); await hand.at(x, 0.86); const n = await until(async () => { const y = await reader(); return y && y.page !== at.page ? y : null; }, 5000, 200); if (n && n.page > at.page) { side = x; r = n; break; } if (n) { await hand.at(1 - x, 0.86); await sleep(900); } }
    must(side, 'no side of the screen turns the page'); const turned = R.shot('page-turned'); let between = '';
    for (let i = 0; i < 16 && r.chapter === first; i++) { await hand.at(side, 0.86); turns++; await sleep(900); r = (await reader()) ?? r; if (r.kind && r.kind !== 'page' && !between) between = R.shot('between-chapters'); }
    const next = await reading(first + 1, 30000); must(next, `after ${turns} turns it is at chapter ${r.chapter}, page ${r.page + 1} of ${r.of}`);
    return { ok: true, note: `${turns + 1} turns in ${secs(Date.now() - t0)}, ${turned}${between ? `, ${between}` : ''}; then chapter ${next.chapter}, page ${next.page + 1} of ${next.of}`, shot: R.shot('next-chapter') };
  });
}

/* ---------- 10: Back, turning, Arabic ---------- */
async function backs() {
  await R.step('10', 'Back, from the reader to outside the app, one level at a time', async () => {
    // (A way a reader would have come: the app's first screen, the section, a search, a work, its reader, which lies over the work.)
    await go('#/'); await again(); await go('#/manga'); await sleep(800); await openWork('Qoppa Lantern', ID.paper); await hand.tap('.mw-go'); must(await reading(), 'no reader');
    const where = async () => ((await reader()) ? 'the reader' : (await hash()).replace(/\?.*/, '')); const was = [await where()]; const shots = [];
    for (let i = 0; i < 14; i++) { key(BACK); await sleep(1300); if (!onTop().startsWith(PKG)) { was.push('outside'); break; } const h = await where().catch(() => '?'); if (h !== was.at(-1)) was.push(h); if (i < 2) shots.push(R.shot(`back-${i + 1}`)); }
    await open('after Back'); const at = ['the reader', '#/manga/work/', '#/manga/search', '#/manga', 'outside'].map((x) => was.findIndex((h) => (x.endsWith('/') ? h.startsWith(x) : h === x)));
    return { ok: at.every((x, i) => x >= 0 && (!i || x > at[i - 1])) && was.at(-1) === 'outside', note: `${was.join(' → ')}; pictures ${shots.join(', ')}` };
  });
  await R.step('10', 'turned on its side while reading, and back', async () => {
    await openWork('Qoppa Lantern', ID.paper); await hand.tap('.mw-go'); const a = must(await reading(), 'no reader'); let b, s;
    try { sh('settings put system user_rotation 1'); await until(() => ev(() => innerWidth > innerHeight), 10000); await sleep(1500); b = await reading(undefined, 15000); s = R.shot('reader-sideways'); } finally { sh('settings put system user_rotation 0'); }
    await until(() => ev(() => innerWidth < innerHeight), 10000); await sleep(1200); const c = await reading(undefined, 15000);
    return { ok: !!b && !!c && b.chapter === a.chapter && Math.abs(b.page - a.page) <= 1 && c.page === a.page, note: `page ${a.page + 1}, on its side ${b ? b.page + 1 : '–'}, upright again ${c ? c.page + 1 : '–'}`, shot: s };
  });
}
async function arabic() {
  await R.step('10', 'the whole section in Arabic', async () => {
    await settings('ar'); await go('#/manga'); await again(); await page.seen('.mgs-tabs', 30000); await sleep(2500); const at = [R.shot('ar-section')];
    await go('#/manga/extensions/repos'); await page.seen('.mx-reporow', 30000); await sleep(800); at.push(R.shot('ar-repositories'));
    await openWork('Qoppa Lantern', ID.paper); at.push(R.shot('ar-work')); const dir = await ev(() => getComputedStyle(document.body).direction); const wide = await ev(() => document.documentElement.scrollWidth - innerWidth);
    await hand.tap('.mw-go'); must(await reading(), 'no reader'); await sleep(600); at.push(R.shot('ar-reader')); await go('#/manga/downloads'); await sleep(1500); at.push(R.shot('ar-downloads'));
    return { ok: dir === 'rtl' && wide <= 1, note: `written from the right; pictures ${at.join(', ')}`, shot: at[0] };
  });
  await settings('en'); await go('#/manga'); await again();
}

/* ---------- 5: chapters downloaded by the service in front ---------- */
const pictures = (since) => site.hits(/^site:\/page\/harbour-/, since).length;
async function downloads() {
  const job = async (n) => (await jobs()).find((j) => j.info?.number === n && /harbour/i.test(JSON.stringify(j)));
  await R.step('5', 'chapters are downloaded, with a note that says so', async () => {
    site.slow = 1800; await openWork('Qoppa Harbour', ID.paper); await sleep(800); await hand.tap('.mw-row .mw-dl', { n: 0 }); await sleep(900); await hand.tap('.mw-row .mw-dl:not(.busy):not(.ready)', { n: 0 });
    const run = must(await until(async () => { const l = await jobs(); return l.some((j) => j.stage === 'downloading' && j.done > 1) ? l : null; }, 60000), `nothing comes: ${JSON.stringify((await jobs()).map((j) => [j.stage, j.pause, j.error])).slice(0, 300)}`);
    const n = await until(() => notes().find((x) => x.id === NOTE), 15000, 1500), hold = locks('kurokawa:manga'); sh('cmd statusbar expand-notifications'); await sleep(1500); const s = R.shot('download-note'); sh('cmd statusbar collapse'); await sleep(900);
    return { ok: !!n && hold.length === 1, note: `${run.length} in the queue; the note: «${n?.title}» «${n?.text}»; kept awake by ${hold.length} lock(s)`, shot: s };
  });
  await R.step('5', 'paused by its reader, and gone on with', async () => {
    await go('#/manga/downloads'); await page.seen('.stg-tabs [data-stage]', 20000); await hand.tap('.stg-tabs [data-stage="downloading"]'); await page.seen('.task-card [data-act="p"]', 20000); await sleep(500); const s = R.shot('downloading');
    await hand.tap('.task-card [data-act="p"]'); await sleep(3500); if (await page.has('[data-act="all"]')) await hand.tap('[data-act="all"]').catch(() => undefined); for (const j of await jobs()) if (!j.pause && j.stage !== 'ready') await plugin('mangaJobPause', { ids: [j.id] });
    await sleep(3000); const t = Date.now(); await sleep(6000); const still = pictures(t); const held = await jobs(); const note = notes().find((x) => x.id === NOTE);
    for (const j of held) await plugin('mangaJobResume', { ids: [j.id] }); const on = await until(() => pictures(t) > still + 1, 30000);
    return { ok: still === 0 && !!on && !note, note: `${still} pictures asked for in 6 s while paused, the note ${note ? 'STAYED' : 'was gone'}; gone on: ${on ? 'yes' : 'no'}; ${held.map((j) => `${j.stage}${j.pause ? ` (${j.pause})` : ''} ${j.done}/${j.total}`).join(', ')}`, shot: s };
  });
  await R.step('5', 'goes on with the app left and the screen off', async () => {
    key(HOME); await sleep(1500); key(SLEEP); await sleep(2500); const t = Date.now(); await sleep(15000); const n = pictures(t), dark = /mWakefulness=(\w+)/.exec(sh('dumpsys power', 30000))?.[1]; key(WAKE); sh('wm dismiss-keyguard'); await sleep(1500);
    return { ok: n >= 4 && dark !== 'Awake', note: `${n} pictures in 15 s, the screen ${dark}` };
  });
  await R.step('5', 'goes on when the app’s own process is ended, and is there when it is opened again', async () => {
    const app = pidOf(PKG), engine = pidOf(MANGA); kill(app); await sleep(2500); const gone = pidOf(PKG) !== app; const t = Date.now(); await sleep(8000); const n = pictures(t), stays = pidOf(MANGA) === engine; site.slow = 4000; /* (Some are to be left for the next step, however long the app takes to open.) */
    await open('after its process was ended'); await go('#/manga/downloads'); await page.seen('.stg-tabs [data-stage]', 40000); const l = await jobs(); const s = R.shot('after-app-ended');
    return { ok: gone && l.length >= 2 && n >= 2 && stays, note: `app process ended: ${gone}; the engine’s ${stays ? 'stayed' : `did not (${engine} → ${pidOf(MANGA) || 'none'})`}, ${n} pictures in the 8 s after; in the list again: ${l.map((j) => `${j.stage} ${j.done}/${j.total}`).join(', ')}`, shot: s };
  });
  await R.step('5', 'both processes ended: taken up again by itself, and finished', async () => {
    kill(pidOf(MANGA)); kill(pidOf(PKG)); await sleep(2500); await open('after both were ended'); const t = Date.now(); site.slow = 250; const more = await until(() => pictures(t) > 0, 60000);
    const all = await until(async () => { const l = await jobs(); return l.length && l.every((j) => j.stage === 'ready') ? l : null; }, 180000, 1500); must(all, `not finished: ${JSON.stringify((await jobs()).map((j) => [j.stage, j.pause, j.done, j.total, j.error])).slice(0, 300)}`);
    await go('#/manga/downloads'); await sleep(600); await hand.tap('.stg-tabs [data-stage="ready"]').catch(() => undefined); await sleep(900); const end = await until(() => notes().find((x) => x.id === NOTE + 1), 8000, 1500);
    return { ok: !!more, note: `${all.length} ready; the last note: «${end?.title ?? ''}»`, shot: R.shot('downloaded') };
  });
  site.slow = 0;
  await R.step('5', 'each file is whole, and packed as one', async () => {
    const said = []; let good = true;
    for (const j of await jobs()) {
      const f = path.join(R.out, `chapter-${j.info?.number}.cbz`); adbRaw(['pull', j.file, f], { timeout: 60000 }); if (!fs.existsSync(f)) { const b = adbRaw(['exec-out', `run-as ${PKG} cat '${j.file}'`], { timeout: 60000, bin: true }).stdout; if (b?.length > 1000) fs.writeFileSync(f, b); } if (!fs.existsSync(f)) { good = false; said.push(`${j.file} is not there`); continue; }
      const names = execFileSync('unzip', ['-Z1', f], { encoding: 'utf8' }).trim().split('\n'), pics = names.filter((n) => /\.(png|jpe?g|webp|avif)$/i.test(n)).sort(); let same = 0;
      pics.forEach((n, i) => { const b = execFileSync('unzip', ['-p', f, n], { maxBuffer: 64 << 20 }); if (sha(b) === sha(draw(1080, 1536, `${j.info.number}-${i + 1}`, [0xffffff, 0x101418, 0x8a949e], 3))) same++; });
      good &&= pics.length === 24 && same === 24; said.push(`${path.posix.basename(path.posix.dirname(j.file))}/${path.posix.basename(j.file)}: ${pics.length} pages, ${same} exactly as the site has them, ${(fs.statSync(f).size / 1e6).toFixed(1)} MB${names.includes('ComicInfo.xml') ? ', ComicInfo.xml' : ''}`); fs.rmSync(f);
    }
    return { ok: good && said.length > 0, note: said.join('; ') };
  });
  await R.step('5', 'a downloaded chapter is read without the site', async () => {
    site.down = true; try { await go('#/manga/downloads'); await page.seen('.task-card [data-act="go"]', 15000); await hand.tap('.task-card [data-act="go"]'); const r = must(await reading(undefined, 30000), 'no page of it was shown'); await sleep(900); return { ok: r.of === 24, note: `chapter ${r.chapter}, page ${r.page + 1} of ${r.of}`, shot: R.shot('read-downloaded') }; } finally { site.down = false; }
  });
}
const sha = (b) => createHash('sha256').update(b).digest('hex');

/* ---------- 6: a site that wants to see its reader ---------- */
// (Its button, by its words or, where the web view tells nobody of them, by its colour. Not looked for at once: adb is waited
// for, and meanwhile the made-up site, which is this program's too, cannot give the page.)
const button = async (t0) => {
  await sleep(3000); const there = () => /MangaPage/.test(onTop()), asked = () => site.log.filter((x) => x.at >= t0 && x.path.includes('/guarded')).map((x) => `${secs(x.at - t0)} ${x.method} ${x.path.replace(/^site:/, '')}${x.refused ? ' (refused)' : ''}`).join(', ') || 'nothing';
  const b = there() ? (await find('I am a reader', 15000)) ?? (await until(() => patch(0x1d4e6b), 8000, 1500)) : null; if (b) return b;
  throw new Error(there() ? `the site’s page is open and no button of it is seen; asked of the site: ${asked()}` : `the site’s page closed although nobody touched it; on top: ${onTop() || 'nothing'}; asked of the site: ${asked()}`);
};
async function guarded() {
  await R.step('6', 'a site that asks for its reader is not passed by the app itself', async () => {
    const t0 = Date.now(); await go(`#/manga/search?q=Qoppa&on=${ID.guarded}`); await page.seen('.mgs-none .mgs-wait-b', 90000); await sleep(8000); const s = R.shot('site-waits');
    const refused = site.log.filter((x) => x.refused && x.at >= t0).length, door = site.hits(/\/guarded\/door/).length;
    return { ok: refused > 0 && refused <= 3 && door === 0 && onTop().startsWith(`${PKG}/`) && !/Page/.test(onTop()), note: `asked ${refused} time(s), refused, and left alone; «${await page.text('.mgs-none .mgs-wait-b')}»`, shot: s };
  });
  await R.step('6', 'its page is shown, and Back from it changes nothing', async () => {
    await hand.tap('.mgs-none .mgs-wait-b'); await page.seen('.mx-waits', 10000); await sleep(900); const list = R.shot('sites-that-wait'), t0 = Date.now(); await hand.tap('.mx-waits .mx-open, .mx-waits [data-key="all"]');
    must(await until(() => /MangaPage/.test(onTop()), 20000, 700), `no page of the site: ${onTop()}`); await button(t0); const s = R.shot('site-page');
    await sleep(6000); const alone = site.hits(/\/guarded\/door/).length; must(/MangaPage/.test(onTop()), 'the site’s page closed although nobody touched it'); key(BACK); const back = await until(() => !/MangaPage/.test(onTop()), 10000, 500); await sleep(800);
    return { ok: alone === 0 && !!back && onTop().startsWith(PKG), note: `${list}; nobody touched it for 6 s and nothing was sent; closed by Back`, shot: s };
  });
  await R.step('6', 'passed by a tap on it, the engine asks once more and goes on', async () => {
    if (!(await page.has('.mx-waits'))) { await go(`#/manga/search?q=Qoppa&on=${ID.guarded}`); await page.seen('.mgs-none .mgs-wait-b', 60000); await hand.tap('.mgs-none .mgs-wait-b'); await page.seen('.mx-waits', 10000); await sleep(600); }
    const t0 = Date.now(); await hand.tap('.mx-waits .mx-open, .mx-waits [data-key="all"]'); must(await until(() => /MangaPage/.test(onTop()), 20000, 700), 'no page of the site'); const b = await button(t0);
    const t = Date.now(); tap(b.x, b.y); const shut = await until(() => !/MangaPage/.test(onTop()), 30000, 400); const t1 = Date.now(); must(shut, site.hits(/\/guarded\/door/, t).length ? 'the page stayed after the site had let its reader in' : 'the tap did not reach the site’s button'); await sleep(1500); if (await page.has('.mx-waits')) { R.shot('site-passed'); key(BACK); await sleep(900); }
    const ok = await until(async () => (await ev((s) => document.querySelectorAll(s).length, cards)) >= 3, 40000); const asked = site.hits(/\/guarded\/api\//, t).filter((x) => !x.refused), agents = new Set(site.log.filter((x) => x.path.includes('/guarded/')).map((x) => x.agent));
    return { ok: !!ok && asked.length >= 1 && agents.size === 1, note: `${ok ? '' : `${await shows()}; `}closed by itself ${secs(t1 - t)} after the tap; then asked ${asked.length} time(s) (${[...new Set(asked.map((x) => x.path.replace(/^site:\/guarded|\?.*/g, '')))].join(', ')}), all answered; one user agent: ${agents.size === 1}`, shot: R.shot('site-goes-on') };
  });
  await R.step('6', 'the pass holds when the engine is started anew', async () => { await ask('stop'); await until(() => !pidOf(MANGA), 20000); const n = site.log.filter((x) => x.refused).length; const r = await ask('search', ID.guarded, 'Lantern', 1, []); return { ok: r.ok?.items?.length > 0 && site.log.filter((x) => x.refused).length === n, note: r.ok ? `${r.ok.items.length} found, no page shown` : `${r.kind}: ${r.message}` }; });
}

/* ---------- 7: what is refused ---------- */
async function refused() {
  const no = (name, pkg, source, kinds, words) => R.step('7', name, async () => {
    const t0 = Date.now(); let r = await ask('popular', source, 1); if (!r.ok) r = await ask('popular', source, 1); const asked = site.hits(new RegExp(`^repo:/apk/${pkg}`), t0).length; await go('#/manga/extensions'); await page.seen('.mx-q', 30000); await ev((q) => { const i = document.querySelector('.mx-q'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, `${pkg[0].toUpperCase()}${pkg.slice(1)} Shelf`);
    let said = ''; const row = `.mx-extension[data-pkg="one.example.shelf.${pkg}"] .mx-open`; if (await until(() => page.has(row), 10000)) { await hand.tap(row); await page.seen('.mx-ext', 8000).catch(() => undefined); said = (await until(() => page.text('.mx-ext .mx-note, .mx-ext .mx-fault p'), 10000, 400)) || ''; await sleep(500); }
    const s = R.shot(`refused-${pkg}`); key(BACK); await sleep(600); return { ok: !r.ok && kinds.includes(r.kind) && asked <= 1 && words.test(said), note: `${r.kind ?? 'IT ANSWERED'}: ${r.message ?? ''}; asked twice, the file fetched ${asked} time(s); its sheet says «${said}»`, shot: s };
  });
  await no('an extension signed with another key is not loaded', 'stranger', ID.stranger, ['untrusted'], /signature/);
  await no('an extension changed after signing is not loaded', 'bent', ID.bent, ['untrusted'], /signature/);
  await no('one that passes sites’ checks by itself is not loaded', 'solving', ID.solving, ['own-solver', 'unsupported'], /checks by itself/);
  await no('one whose own web page would run a site’s check unseen is not loaded', 'paging', ID.paging, ['own-solver', 'unsupported'], /checks by itself|browser of its own/);
}

/* ---------- 3, for real: a few sources of the built-in repositories ---------- */
// (Free of site checks when the engine was tried on a computer. One search, one work's facts and list and one cover each;
// pages only of a title its author has given free. Not required: a site may be down, or refuse GitHub's machines.)
const REAL = [['mangadex', 'MangaDex', 'Frieren'], ['mangapill', 'MangaPill', 'Frieren'], ['weebcentral', 'Weeb Central', 'Chainsaw Man'], ['mangakatana', 'MangaKatana', 'Blue Lock'], ['mangahere', 'Mangahere', 'Blue Lock'], ['mangaplus', 'MANGA Plus', 'One Piece']];
const FREE = 'Give My Regards to Black Jack';
async function real() {
  const all = (await ask('sources')).ok ?? [];
  for (const [pkg, name, q] of REAL) await R.step('3', `for real: ${name}`, async () => {
    const s = must(all.find((x) => (x.pkg ?? '').endsWith(`.${pkg}`) && x.lang === 'en') ?? all.find((x) => (x.pkg ?? '').endsWith(`.${pkg}`)), 'not in any repository'); const t0 = Date.now(); const f = await ask('search', s.id, q, 1, []); const t1 = Date.now();
    must(f.ok, `search: ${f.kind}: ${f.message}`); const it = must(f.ok.items.find((x) => x.title.toLowerCase().includes(q.toLowerCase())) ?? f.ok.items[0], 'found nothing'); await sleep(1500); const d = await ask('details', s.id, it.url); await sleep(1500); const c = await ask('chapters', s.id, it.url); await sleep(1500);
    const cover = it.cover ? await ev(async (u) => { const r = await fetch(u).catch(() => null); if (!r || !r.ok) return `cover: ${r ? r.status : 'no answer'}`; const b = await r.blob(); return createImageBitmap(b).then((x) => `cover ${x.width}×${x.height}`, () => `cover: ${b.type} cannot be drawn`); }, it.cover) : 'no cover';
    let pages = ''; if (['mangadex', 'weebcentral'].includes(pkg)) pages = `; ${await freePage(s)}`;
    return { ok: !!d.ok && Array.isArray(c.ok), note: `loaded and searched in ${secs(t1 - t0)}, ${f.ok.items.length} found; «${it.title}»: ${d.ok ? 'facts' : `facts: ${d.kind}`}, ${c.ok ? `${c.ok.length} chapters` : `chapters: ${c.kind}`}; ${cover}${pages}` };
  }, false);
  await R.step('3', 'for real: the section’s own search in MangaDex', async () => { const s = must(all.find((x) => (x.pkg ?? '').endsWith('.mangadex') && x.lang === 'en'), 'no MangaDex'); 
    const w = await clock(s.id, 'Frieren');
    await sleep(3000); return { ok: w.card !== undefined && w.cover !== undefined, note: `${w.words}; ${await shows()}, ${await coversSeen(cards)} covers`, shot: R.shot('real-search') }; }, false);
  R.row('1', 'the engine’s memory with the real sources loaded', null, `${memory(MANGA)} MB`);
}
async function freePage(s) {
  await sleep(1500); const f = await ask('search', s.id, FREE, 1, []); const it = f.ok?.items?.find((x) => /black jack/i.test(x.title) && /regards/i.test(x.title)); if (!it) return `«${FREE}» is not there`; await sleep(1500); const c = await ask('chapters', s.id, it.url); if (!c.ok?.length) return `«${FREE}»: no chapters`;
  await sleep(1500); const p = await ask('pages', s.id, c.ok.at(-1).url); if (!p.ok?.length) return `«${FREE}»: pages: ${p.kind ?? 'none'}`; const u = p.ok[0].src; const w = await ev(async (x) => { const r = await fetch(x).catch(() => null); if (!r || !r.ok) return null; const b = await createImageBitmap(await r.blob()).catch(() => null); return b ? `${b.width}×${b.height}` : null; }, u); return `«${FREE}»: ${p.ok.length} pages, the first ${w ?? 'NOT drawn'}`;
}

/* ---------- 8: an extension that ends the engine ---------- */
async function falls() {
  await R.step('8', 'an extension that ends the engine twice is left alone, and the rest goes on', async () => {
    site.falls = true; must(await until(async () => { await ask('repos', true); return (await ask('sources')).ok?.some((x) => String(x.id) === ID.falling); }, 60000, 3000), 'the repository read again does not have it');
    const seen = []; let left = null; for (let i = 0; i < 4 && !left; i++) { const was = pidOf(MANGA); const r = await ask('popular', ID.falling, 1); seen.push(`${r.kind ?? 'ANSWERED'} (process ${was} → ${pidOf(MANGA) || 'none'})`); if (r.kind === 'unsupported' || r.kind === 'own-solver') left = r; await sleep(2500); }
    const ours = await ask('search', ID.paper, 'Qoppa', 1, []); await again(); /* (The list was read again behind the page's back.) */ await go('#/manga/extensions'); await page.seen('.mx-q', 30000); await ev(() => { const i = document.querySelector('.mx-q'); i.value = 'Falling'; i.dispatchEvent(new Event('input', { bubbles: true })); }); let said = ''; const row = '.mx-extension[data-pkg="one.example.shelf.falling"] .mx-open';
    if (await until(() => page.has(row), 10000)) { await hand.tap(row); said = (await until(() => page.text('.mx-ext .mx-note, .mx-ext .mx-fault p'), 10000, 400)) || ''; await sleep(500); } const s = R.shot('left-alone'); key(BACK); await sleep(500);
    return { ok: !!left && ours.ok?.items?.length === 3 && /stopped everything/.test(said), note: `${seen.join('; ')}; its sheet says «${said}»; our other extension: ${ours.ok ? `${ours.ok.items?.length} found` : `${ours.kind}: ${ours.message}`}`, shot: s };
  });
}

/* ---------- 9: a phone that is too old, and one that is full ---------- */
async function limits() {
  await R.step('9', 'below Android 8 the section says so in plain words', async () => {
    const ua = await ev(() => navigator.userAgent); await page.send('Emulation.setUserAgentOverride', { userAgent: ua.replace(/Android \d+(\.\d+)*/, 'Android 7.1.2') }); await go('#/manga'); await again(); await page.seen('.mgs-line.bad', 20000); const text = await page.text('.mgs-line.bad'); const s = R.shot('too-old');
    await page.send('Emulation.setUserAgentOverride', { userAgent: ua }); await again(); return { ok: /Android 8/.test(text) && /7/.test(text), note: `(told by the page’s user agent) «${text}»`, shot: s };
  });
  await R.step('9', 'short of storage, a download waits and says why', async () => {
    const free = () => { const m = sh('df -k /data | tail -1').split(/\s+/); return +m[3] / 1024; }; const had = free(); must(had > 300, `${had} MB free before`); const leave = 120;
    try {
      sh(`fallocate -l ${Math.round(had - leave)}M /data/local/tmp/kt-fill`, 60000); const left = free(); /* (The one of which nothing is here yet.) */ await openWork('Qoppa Orchard', ID.paper); await hand.tap('.mw-row .mw-dl:not(.busy):not(.ready)', { n: 0 }); await sleep(6000); await go('#/manga/downloads'); await sleep(1500); await hand.tap('.stg-tabs [data-stage="waiting"]').catch(() => undefined); await sleep(900);
      const l = (await jobs()).filter((j) => j.stage !== 'ready'), text = (await page.text('.task-card')) ?? ''; const n = notes().find((x) => x.id === NOTE); const s = R.shot('storage-full'); for (const j of l) await plugin('mangaJobRemove', { ids: [j.id] });
      return { ok: l.length === 1 && l[0].stage === 'waiting' && /space/.test(JSON.stringify([l[0].pause, l[0].error, l[0].waits])), note: `${Math.round(left)} MB free; ${JSON.stringify(l.map((j) => [j.stage, j.pause, j.error?.kind]))}; «${text}»${n ? `; the note: «${n.title}»` : ''}`, shot: s };
    } finally { sh('rm -f /data/local/tmp/kt-fill'); }
  });
}

/* ---------- 11: nothing left behind ---------- */
async function end() {
  await R.step('11', 'the section closed and its time over: nothing is left running', async () => {
    await go('#/manga'); await sleep(2000); const pid = pidOf(MANGA); await go('#/'); const t0 = Date.now(); const gone = await until(() => !pidOf(MANGA), 8 * 60000, 5000); const t = Date.now() - t0;
    const l = locks('kurokawa:manga'), n = notes().filter((x) => x.id === NOTE), s = sh(`dumpsys activity services ${PKG}`, 30000); const up = /KtMangaService/.test(s);
    return { ok: !!gone && !l.length && !n.length && !up, note: `${pid ? `process ${pid}` : 'no process'} ${gone ? `gone ${secs(t)} after the section was left` : 'STILL THERE after 8 minutes'}; locks ${l.length}, notes ${n.length}, service ${up ? 'still up' : 'down'}`, shot: R.shot('left') };
  });
  await R.step('11', 'opened again it starts again by itself', async () => { const t0 = Date.now(); await go(`#/manga/search?q=Qoppa&on=${ID.paper}`); await cardsCome(ID.paper, 60000, { least: 3 }); return { ok: true, note: `three found after ${secs(Date.now() - t0)}`, shot: R.shot('again') }; });
}

/* ---------- a phone whose web view cannot show the app's page: the engine alone ---------- */
async function old() {
  sh(`am start -W -n ${PKG}/.MainActivity`, 60000); page = await attach(); await sleep(6000); const sdk = sh('getprop ro.build.version.sdk'), about = await ev(function () { return { ua: navigator.userAgent, app: !!document.querySelector('.bottom-nav, .nav-rail, .fr-start, .firstrun'), bridge: !!(window.Capacitor && window.Capacitor.nativePromise), door: !!window.androidBridge }; });
  R.row('9', `Android API ${sdk}: the app starts`, true, `${/Chrome\/[\d.]+/.exec(about.ua)?.[0]} in its web view; the app’s own page ${about.app ? 'comes up' : 'does not come up (it needs Chrome 100, which this image’s web view is not; a phone’s is kept up to date by its shop)'}`, R.shot('old-app'));
  // (Written for the oldest of them: the app's own bridge, or what stands under it.)
  await ev(function () {
    window.__kt = function (name, o) {
      if (window.Capacitor && window.Capacitor.nativePromise) return window.Capacitor.nativePromise('KurokawaTools', name, o || {});
      return new Promise(function (ok, no) { var id = 'kt' + Date.now() + Math.random(); window.Capacitor = window.Capacitor || {}; var was = window.Capacitor.fromNative; window.Capacitor.fromNative = function (r) { if (r.callbackId === id) { if (r.success) ok(r.data); else no(new Error(r.error && r.error.message)); } else if (was) was(r); }; window.androidBridge.postMessage(JSON.stringify({ type: 'message', callbackId: id, pluginId: 'KurokawaTools', methodName: name, options: o || {} })); });
    };
    window.__ask = function (path, b) { return fetch('http://127.0.0.1:' + window.__door.port + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': window.__door.key }, body: JSON.stringify(b || {}) }).then(function (r) { return r.text().then(function (t) { return { status: r.status, body: t }; }); }); };
  });
  const call = (n, o) => ev(function (x) { return window.__kt(x[0], x[1]).then(function (r) { return { ok: r || true }; }, function (e) { return { wrong: String(e.message || e) }; }); }, [n, o ?? {}], 180000);
  const put = async (p, b) => { const r = await ev(function (x) { return window.__ask(x[0], x[1]); }, [p, b ?? {}], 150000); let v = null; try { v = JSON.parse(r.body); } catch { /* no JSON */ } if (r.status !== 200) throw new Error(`${p}: ${r.status} ${r.body.slice(0, 200)}`); return v; };
  await R.step('9', `Android API ${sdk}: the pack is installed and the engine starts`, async () => {
    const m = JSON.parse(fs.readFileSync(path.join(args.packs, 'KurokawaTools-packs.json'), 'utf8')).packs.manga, abi = sh('getprop ro.product.cpu.abi'), e = must(m[abi], `no pack for ${abi}`); const i = await call('packInstall', { name: 'manga', url: `http://127.0.0.1:${PORTS.packs}/${e.file}`, sha256: e.sha256, version: e.version }); must(i.ok, i.wrong);
    const t0 = Date.now(); const d = await call('mangaStart', { ua: about.ua, version: '0.28.0', code: 2800 }); must(d.ok?.port, `mangaStart: ${d.wrong ?? JSON.stringify(d.ok)}`); await ev(function (x) { window.__door = x; }, d.ok); // (No list of a built-in repository to be had is an answer too: this row is about the engine.)
    const s = await put('sources').catch((e) => { if (/"kind":"network"/.test(e.message)) return null; throw e; }); return { ok: s === null || Array.isArray(s), note: `answered after ${secs(Date.now() - t0)}; ${memory(MANGA)} MB; ${s ? `${s.length} sources so far` : 'the built-in repositories could not be reached'}` };
  });
  await R.step('9', `Android API ${sdk}: our extension is checked, loaded and searched, and a page's picture comes`, async () => {
    const l = await put('lookRepo', { url: REPO }); must(l.key === keys.ours, `another key: ${l.key}`); await put('addRepo', { url: l.url, key: l.key }); const t0 = Date.now(); const f = await put('search', { sourceId: ID.paper, q: 'Qoppa', page: 1, filters: [] }); must(f.items.length === 3, `${f.items.length} found`); const t = Date.now() - t0;
    const c = await put('chapters', { sourceId: ID.paper, url: f.items[0].url }), p = await put('pages', { sourceId: ID.paper, chapterUrl: c[0].url }); const u = p[0].src; const n = await ev(function (x) { return fetch(x).then(function (r) { return r.blob(); }).then(function (b) { return b.size + ' ' + b.type; }); }, u); const again = await put('popular', { sourceId: ID.stranger, page: 1 }).then(() => 'IT ANSWERED', (e) => /"kind":"([\w-]+)"/.exec(e.message)?.[1] ?? e.message);
    return { ok: again === 'untrusted' && /^\d{4,}/.test(n), note: `3 found after ${secs(t)}, ${c.length} chapters, ${p.length} pages, the first ${n}; the one with another key: ${again}; ${memory(MANGA)} MB` };
  });
}

/* ---------- the run ---------- */
let done = false; const timer = setTimeout(() => { R.row('–', 'the drive’s time is up', false, 'what is missing above was not tried'); void finish(); }, Number(process.env.KT_DRIVE_TIMEOUT_MS || (45 + minutes) * 60000));
async function finish() { if (done) return; done = true; clearTimeout(timer); fs.writeFileSync(path.join(R.out, 'page-errors.txt'), (page?.errors ?? []).join('\n') + '\n'); fs.writeFileSync(path.join(R.out, 'requests.txt'), site.log.map((x) => `${new Date(x.at).toISOString().slice(11, 23)} ${x.method} ${x.path}${x.refused ? ' (refused)' : ''}`).join('\n') + '\n'); console.log(fs.existsSync(path.join(R.out, 'summary.md')) ? fs.readFileSync(path.join(R.out, 'summary.md'), 'utf8') : 'nothing was proven'); site.close(); process.exit(R.failed || !R.rows.length ? 1 : 0); }
/** One part after another, each from a page that answers: what went wrong in one is not the next one's. */
async function part(name, fn) { if (!want(name) || done) return; try { if (/MangaPage/.test(onTop())) { key(BACK); await sleep(1500); } if (page?.closed || !pidOf(PKG) || !onTop().startsWith(PKG)) await open(`before «${name}»`); await fn(); } catch (e) { R.row('–', `«${name}» broke off`, false, String(e?.message ?? e).split('\n')[0]); try { await open(`after «${name}»`); } catch (x) { R.log(`   ${x.message}`); } } }
try {
  if (args.old) await old();
  else {
    let engine = true; await open('first'); await settings('en'); await again(); await sleep(800); R.log(`   ${await ev(() => navigator.userAgent)}`);
    for (const [name, fn] of Object.entries({ start, repos, extension, read, backs, downloads, guarded, refused, ...(args.real ? { real } : {}), falls, arabic, limits, end })) {
      if (!engine && !['start', 'limits', 'end'].includes(name)) { if (want(name)) R.row('–', `«${name}» was not tried`, false, 'the engine never answered'); continue; }
      await part(name, fn); if (name === 'start') engine = !want(name) || (await until(async () => lives(await ask('sources')), 30000, 3000).catch(() => false));
    }
    const hold = { R, site, ID, REPO, secret: keys.ours, ask, plugin, go, open, ev, reader, reading, cards, shows, only, get page() { return page; }, get hand() { return hand; } };
    if (only?.has('load')) await part('load', () => load(hold));
    if (minutes) await part('hour', () => hour(Object.assign(hold, { openLong: async (name) => { await go(`#/manga/search?q=${encodeURIComponent(name)}&on=${ID.paper}`); await cardsCome(ID.paper, 60000, { name }); await hand.tap(cards, { says: name }); await page.seen('.mw-go', 60000); } }), minutes, kindOf(args.only)));
  }
} catch (e) { let s = ''; try { s = R.shot('broke-off'); } catch { /* no picture */ } R.row('–', 'the drive broke off', false, String(e?.stack ?? e).split('\n').slice(0, 3).join(' '), s); }
await finish();
