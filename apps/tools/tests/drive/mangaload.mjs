// The manga drive's «load» part (mangaandroid.mjs --only load; not in a whole drive: it takes some twenty-five minutes): what
// the whole phone bears while the Manga section is used, phase by phase, measured by phoneload.mjs. The app is asked nothing
// but what the released one knows as well, so that an old build and a new one can be laid side by side (loadcompare.mjs).
// It is given what a reader's phone has: a library of a few hundred works, some thirty extensions, long lists of more; all
// of them ours (mangaext.py, mangasite.mjs), and the app has no network but the way to them. For a while it is given another
// library, as large as the largest and just out of a backup: of its works nothing is known but name and address.
//   KT_LOAD_RELEASED=1, or --only load,released: the released build, of which nothing is demanded. A build without the
//   phone's strain (KtStrain) counts as that by itself; KT_LOAD_RELEASED=0: demanded all the same.
import fs from 'node:fs';
import path from 'node:path';
import { BACK, HOME, PKG, key, must, pidOf, sh, sleep, tap, until } from './droid.mjs';
import { KEY, ME, account, lead, numbered } from './madelist.mjs';
import { PORTS, askedOf, kindOf, plain } from './mangasite.mjs';
import { PhoneLoad, alone, rest, restWords, still, table } from './phoneload.mjs';
import { listen, press, silence, silenceWords } from './silence.mjs';

/** Works in the library; those a backup brings; extensions listed that nobody here reads; what the engine may use where nothing is asked (percent of one processor). */
const WORKS = 300, BROUGHT = 2700, LISTED = 1200, QUIET = 3;
/** The library of who reads much, how much of it is on the AniList list, and how long the app may leave a press without an answer (ms): after this long Android itself asks whether to close an app. */
const LARGE = 1800, ON_LIST = 0.8, DEAF = 5000;
const AWAY = '#/settings', MANGA = `${PKG}:manga`;

/** The library as the app itself keeps it: works whose cover and facts were found long ago, a third of them half read.
 *  `source`: the one they were found in, or a list of them, by turns. `named`: which of them have an AniList number. */
export function library(source, n = WORKS, now = Date.now(), named = () => true) {
  const all = [source].flat();
  const DAY = 864e5, e = {}, read = {}, cats = ['Reading', 'Later', 'Finished'].map((name, i) => ({ id: `c${i + 1}`, name }));
  for (let i = 1; i <= n; i++) {
    const w = plain(i), url = `/w/${w.slug}`, source = all[i % all.length], k = `src:${source}|${url}`; if (i % 3 === 0) read[k] = { at: now - i * DAY, m: { n: '1-2' }, c: { lang: 'en' } };
    e[k] = { cat: [cats[i % 3].id], at: now - i * DAY, w: { key: k, ids: named(i) ? { al: 990000000 + i } : {}, titles: [{ text: w.title, lang: 'en', kind: 'main', from: source }], authors: ['A. Writer'], year: 2000 + (i % 25), format: 'manga', origin: 'ja', status: 'ongoing', rating: 'safe', genres: ['Action', 'Drama'], tags: [], synopses: [], adult: false, cover: `https://covers.example/${w.slug}.png`, editions: [{ id: 'main' }], sourceRefs: [{ sourceId: source, url, title: w.title, edition: 'main', linkedBy: 'id' }] } };
  }
  return { 'kt.manga.lib': { v: 1, cats, e }, 'kt.manga.read': read };
}

/** One that a backup has just brought, spread over the extensions it was read in: what such an entry says, and nothing found out yet. */
export function brought(sources, n = BROUGHT, now = Date.now()) {
  const e = {}; for (let i = 0; i < n; i++) { const w = plain(WORKS + 1 + i), url = `/w/${w.slug}`, at = sources[i % sources.length], k = `src:${at}|${url}`; e[k] = { cat: ['c1'], at: now - i * 36e5, w: { key: k, ids: {}, titles: [{ text: w.title, kind: 'main', from: at }], authors: [], format: 'manga', synopses: [], adult: false, editions: [{ id: 'main' }], sourceRefs: [{ sourceId: at, url, title: w.title, edition: 'main', linkedBy: 'user' }] } }; }
  return { 'kt.manga.lib': { v: 1, cats: [{ id: 'c1', name: 'Reading' }], e }, 'kt.manga.read': {} };
}

/* ---------- reading on ---------- */
/** Where a tap and a swipe read on, in parts of the screen, by how the pages lie: 1 to the right, 2 to the left (as a work
 *  from Japan opens by itself), 3 one under the other, 4 and 5 a strip. The wrong side of a first page leads to the card before it. */
export const onward = (mode) => (mode === 1 ? { tap: [0.88, 0.8], swipe: [0.8, 0.45, 0.2, 0.45] } : mode === 2 ? { tap: [0.12, 0.8], swipe: [0.2, 0.45, 0.8, 0.45] } : { tap: [0.5, 0.85], swipe: [0.5, 0.75, 0.5, 0.3] });
/** Reads on in one way, `most` times: how often it was done, how often that led further, and where that ended. A phone with too
 *  much to do loses a touch now and then (a tap whose end the page hears of late is none to it): that is counted, not the end.
 *  `look`: where the reader is (`top`: how far into the page, in thousandths); `bare`: nothing lies over the page. */
export async function readOn(act, { look, bare, most, enough = () => false, wait = 5000, pace = 1500 }) {
  let r = await look(), done = 0, went = 0;
  while (r && done < most && !enough(r)) {
    await bare(); const was = (r = (await look()) ?? r), t0 = Date.now(); await act(onward(was.mode)); done++; const other = (z) => z.chapter !== was.chapter || z.page !== was.page || z.kind !== was.kind || Math.abs(z.top - was.top) > 20;
    let y = await until(async () => { const z = await look(); return z && other(z) ? z : null; }, wait, 200); if (!y) continue;
    // (A strip glides on for a moment, and a tap then only stops it.)
    for (let i = 0; i < 12; i++) { await sleep(250); const z = await look(); if (!z || (z.top === y.top && z.page === y.page)) break; y = z; } r = y; if (r.chapter > was.chapter || (r.chapter === was.chapter && (r.page > was.page || (r.page === was.page && r.top > was.top)))) went++; await sleep(Math.max(0, pace - (Date.now() - t0)));
  }
  return { done, went, at: r };
}
/** Nothing over the page: a sheet left open there (a press held too long opens the page's menu) is put away with the phone's
 *  back, the bars and the first-time picture with a tap in the middle. Each is waited for: of a page with much to do they go
 *  late, and a second tap would bring the bars back. Answers how many sheets lay there. */
export async function laidBare({ over, sheet, back, middle }, { wait = 3000, tries = 5 } = {}) {
  let sheets = 0; for (let i = 0; i < tries; i++) { if (await sheet()) { sheets++; await back(); await until(async () => !(await sheet()), wait, 200); } else if (await over()) { await middle(); await until(async () => !(await over()), wait, 200); } else break; } return sheets;
}
/** A library put into the app's storage so that it is still there when the app is killed. Written by a process that has just
 *  begun: the web view takes the storage to the disk the more rarely the more it has written since it started, and what a busy
 *  one was told last may lie in its memory alone for a long time. What did not last is written once more. */
export async function plant({ stop, open, write, count, rest }, want, tries = 3) { let n = -1; for (let i = 0; i < tries && n !== want; i++) { await stop(); await open(); await write(); await rest(); await stop(); await open(); n = await count(); } return n; }
/** Different covers the site was asked for since then. (The app itself keeps no address of a machine's own as a cover: its library cannot tell.) */
export const coversOf = (log, since = 0) => new Set(log.filter((x) => x.at >= since).flatMap((x) => /^site:(?:\/guarded)?\/cover\/(\w+)/.exec(x.path)?.[1] ?? [])).size;
/** «11 of 12 swipes»; what did nothing at all is said as that. */
export const ways = (l) => l.map(([name, x]) => (x.went ? `${x.went} of ${x.done} ${name} read on` : x.done ? `${name} do not read on (${x.done} tried)` : `${name} were not needed`)).join(', ');

/** The engine up, and of all repositories ours alone in it: { mine, all } of its sources. */
export async function ours({ ask, REPO, secret, ID, shows, go }) {
  await go('#/manga'); const engine = await engineUp({ ask, shows }); for (const x of engine) if (x.builtIn && x.on) { const y = await ask('setRepo', x.id, { on: false }); must(y.ok, `${x.name} could not be switched off: ${y.message}`); }
  const a = await ask('addRepo', REPO, secret, true); must(a.ok, `our repository was not added: ${a.message}`); await ask('repos', true); const all = (await ask('sources')).ok ?? [], own = new Set(Object.values(ID)), mine = all.filter((x) => own.has(String(x.id))); must(mine.length, 'none of our sources is there');
  must(!all.some((x) => !own.has(String(x.id)) && !/^Listed /.test(x.name)), 'a source that is not ours is still there'); return { mine, all };
}
const engineUp = async ({ ask, shows }) => { let r = null; must(await until(async () => { r = await ask('repos'); return !!r.ok; }, 240000, 2000), `the engine did not start: ${r?.kind}: ${r?.message}; ${await shows()}`); return r.ok; };

export async function load(o) {
  const { R, site, ID, plugin, go, open, ev, reader, reading, cards, shows, only } = o; let net = null, L = null, W = 0, H = 0; const run = { v: 1, app: '?', at: new Date().toISOString().slice(0, 16), released: false, cores: 0, net: 'none', sources: 0, works: 0, listed: LISTED, phases: [] };
  const keep = () => { run.phases = L?.phases ?? []; run.tries = net?.tries() ?? null; fs.writeFileSync(path.join(R.out, 'load.json'), JSON.stringify(run)); if (run.phases.length) R.after = table(run); };
  const point = (fx, fy) => tap(W * fx, H * fy), sweep = ([x0, y0, x1, y1], ms) => sh(`input swipe ${[W * x0, H * y0, W * x1, H * y1].map(Math.round).join(' ')} ${ms}`), swipe = (a, b, ms) => sweep([0.5, a, 0.5, b], ms);
  /** (Hand's own tap takes a picture of the screen first: a load of its own. Where the page lies was found before the first phase.) */
  const touch = async (sel, says = '') => { const h = o.hand, b = await h.box(sel, { says }); tap(h.cal.x + b.x * h.cal.dpr, h.cal.y + b.y * h.cal.dpr); };
  const asked = (since) => askedOf(site.log.filter((x) => x.at >= since), site.tongues);
  /** The app anew, with this in its storage and nothing left in it of what was done before. Answers how many works are there. */
  const seed = async (store, drop = []) => {
    await go(AWAY); const n = await plant({
      stop: async () => { sh(`am force-stop ${PKG}`); await sleep(2500); }, open: () => open('for the load part'), rest: () => sleep(9000), // (Nine seconds: before what the app does by itself some time after its start.)
      write: () => ev(([s, d, h]) => { location.hash = h; for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); for (const k of d) localStorage.removeItem(k); }, [store, drop, AWAY]),
      count: () => ev((d) => { for (const k of d) localStorage.removeItem(k); return Object.keys(JSON.parse(localStorage.getItem('kt.manga.lib') || '{}').e || {}).length; }, drop),
    }, Object.keys(store['kt.manga.lib'].e).length); await go(AWAY); await o.hand.ready(); return n;
  };
  const FILL = ['kt.tmp.mangaFill', 'kt.tmp.mangaFillAny'];
  /** A page of the app where nothing is touched any more: its last twenty seconds say how much it draws all the same. */
  const stand = async (ms) => { await sleep(Math.max(0, ms - 20000)); await L.idle(20); };
  let left = 0; const look = async () => { const r = await reader(); return r && { ...r, top: (await ev(() => { const v = window.__ktReader?.viewer; return Math.round(1000 * (v?.offset?.() ?? 0)); })) ?? 0 }; };
  let sheets = 0; const bare = async () => { sheets += await laidBare({ over: async () => !!(await reader())?.over, sheet: () => ev(() => !!document.querySelector('.sheet')), back: () => key(BACK), middle: () => point(0.5, 0.5) }); }, shut = async () => { for (let i = 0; i < 5 && (await reader()); i++) { key(BACK); await sleep(1200); } };
  const openWork = async (title, sel, q = title) => { const there = () => ev(([c, t]) => [...document.querySelectorAll(c)].some((x) => x.textContent.includes(t)), [cards, title]); if (!(await there())) await go(`#/manga/search?q=${encodeURIComponent(q)}&on=${ID.paper}`); must(await until(there, 40000, 500), `no card «${title}»; ${await shows()}`); await touch(cards, title); await o.page.seen(sel, 45000); };
  /** One line of the table. What cannot be done in it is a «not ok»; how long it takes is a figure. `quiet`: nothing is asked, so the engine has nothing to do. */
  const phase = (id, name, fn, { quiet = false } = {}) => R.step('load', name, async () => {
    try { const p = await L.phase(id, name, fn, { asked }); const e = still(p), late = site.hits(/^site:/, Date.now() - p.secs * 1000 + 12000).length, calm = e <= QUIET;
      if (p.silence) return { ok: run.released ? null : p.silence.longest <= DEAF, note: `${silenceWords(p.silence)}${p.silence.longest > DEAF ? `: more than ${DEAF / 1000} s${run.released ? ' (the released build: only told)' : ''}` : ''}; ${p.words}; whole phone ${p.machine.part}%, the page ${p.cpu.page.part}% of one`, shot: R.shot(`load-${id}`) };
      return { ok: quiet && !run.released ? calm : null, note: `whole phone ${p.machine.part}% of ${run.cores} processors; the engine ${quiet ? `${e}% of one after the first 10 s${calm ? '' : `, more than ${QUIET}%${run.released ? ' (the released build: only told)' : ''}`}, the site asked ${late} time(s) then` : `${p.cpu.engine.part}% of one, the page ${p.cpu.page.part}%, the app ${p.cpu.app.part}%`}${p.idle ? `; ${p.idle.fps} frames a second while nothing is touched` : ''}${p.words ? `; ${p.words}` : ''}`, shot: id === 'home' ? '' : R.shot(`load-${id}`) };
    } finally { keep(); await sleep(2500); }
  });

  const now = Date.now(), store = library(ID.paper, WORKS, now), among = [ID.paper, ...Object.keys(ID).filter((k) => /^crowd\d+$/.test(k)).map((k) => ID[k])];
  try {
    const ready = await R.step('load', 'a reader’s phone is made: a library, extensions, no network but ours', async () => {
      net = alone(); run.net = net.how; site.crowd = true; site.listed = LISTED; const { mine, all: l } = await ours(o);
      run.sources = mine.length; const done = { ended: now, how: 'ok', good: now }; store['kt.manga.updates'] = { every: 0 }; store['kt.manga.reader'] = { hinted: true }; store['kt.tmp.checks'] = Object.fromEntries(['manga', 'episodes', 'lists', 'hooks', 'live', 'app', 'video', 'repos'].flatMap((k) => [[k, done], [`p1/${k}`, done]]));
      const st = await plugin('strain'); run.released = process.env.KT_LOAD_RELEASED ? process.env.KT_LOAD_RELEASED !== '0' : !!only?.has('released') || !st.ok;
      run.works = await seed(store, FILL); [W, H] = /(\d+)x(\d+)\s*$/.exec(sh('wm size')).slice(1).map(Number);
      must(run.works === WORKS, `${run.works} works in the library`); run.app = /versionName=(\S+)/.exec(sh(`dumpsys package ${PKG}`, 30000))?.[1] ?? '?';
      L = new PhoneLoad(R.out); run.cores = L.cores; L.start(); await sleep(25000); must(L.ticks().length > 10, 'the phone writes no figures down');
      return { ok: true, note: `${run.works} works, ${mine.length} test sources${ID.crowd01 ? '' : ' (this repository was made without the thirty more: fewer than a reader has)'}, ${l.length} listed; the network ${net.how === 'refused' ? 'refused to the app' : 'off'}; app ${run.app}${run.released ? ', taken for the released build' : ''}` };
    });
    if (!ready) return;

    await phase('base', 'Outside Manga, 20 s', async () => { await go(AWAY); await L.idle(20); }, { quiet: true });
    await phase('open', 'Manga opened, not touched, 60 s', async () => { await go('#/manga'); await stand(60000); return `the engine ${pidOf(MANGA) ? 'runs' : 'does not run'}`; });
    await phase('library', `Library of ${WORKS} works, scrolled`, async () => {
      await go('#/manga/library'); await o.page.seen('.ml-scroll', 60000); await sleep(3000); const at = () => ev(() => Math.round(document.querySelector('.ml-scroll')?.scrollTop ?? 0)); let far = 0;
      for (let i = 0; i < 24; i++) { swipe(0.75, 0.3, 120); await sleep(900); if (i % 6 === 5) far = Math.max(far, await at()); } for (let i = 0; i < 6; i++) { swipe(0.3, 0.75, 120); await sleep(900); } await sleep(10000);
      must(far > 500, `a swipe does not move the library (${far} points)`); return `${far} points down`;
    });
    // (A library just out of a backup: who has a large one waits longest here, for all of it is still to be found out.)
    if (await R.step('load', `another library: ${BROUGHT} works out of a backup, known by name and address`, async () => { const n = await seed({ ...brought(among, BROUGHT, now), 'kt.tmp.mangaFill': 1, 'kt.tmp.mangaFillAny': 1 }); must(n === BROUGHT, `${n} works in the library`); return { ok: true, note: `in ${among.length} sources` }; })) {
      const found = () => ev(() => { const l = Object.values(JSON.parse(localStorage.getItem('kt.manga.lib') || '{}').e || {}).map((e) => e.w); return { n: l.length, authors: l.filter((w) => w.authors?.length).length, rated: l.filter((w) => w.rating).length }; }), says = (f, since) => `of ${f.n} works ${f.authors} have an author by now, ${f.rated} a rating; ${coversOf(site.log, since)} different covers were fetched in this time`;
      await phase('fresh', `Library of ${BROUGHT} works from a backup, 60 s`, async () => { const t0 = Date.now(); await go('#/manga/library'); await o.page.seen('.ml-scroll', 60000); await stand(60000); return says(await found(), t0); });
      await phase('elsewhere', 'Then another section, 60 s', async () => { const t0 = Date.now(); await go(AWAY); await stand(60000); return `${says(await found(), t0)}; the engine ${pidOf(MANGA) ? 'is still there' : 'has ended'}`; });
    }
    // (The library of who reads much, with an AniList account that is nobody's: does the app hear a finger while all of that is worked through?)
    let bar = null;
    if (await R.step('load', `a large library: ${LARGE} works, most with an AniList number, and a made-up AniList account whose list has ${ON_LIST * 100}% of them`, async () => {
      // (Manga on the bar itself, not in its menu.)
      const set = await ev(() => JSON.parse(localStorage.getItem('kt.settings') || '{}')); const n = await seed({ ...library(among, LARGE, now, numbered), 'kt.settings': { ...set, navMain: ['downloads', 'search', 'anime', 'manga'] } }, FILL); must(n === LARGE, `${n} works in the library`); site.al = account(LARGE, Math.round(LARGE * ON_LIST));
      // (Manga and another place in the bar, whatever this app puts there by itself; the account told only now, so that nothing of it goes to where it cannot.)
      must(await ev(lead, `http://127.0.0.1:${PORTS.site}/anilist`), 'the app’s questions to AniList could not be led to the made-up one'); bar = await ev(() => [...document.querySelectorAll('.bottom-nav .nav-item[data-dest]')].map((x) => x.dataset.dest)); const other = ['search', 'anime', 'files', 'subs', 'settings', 'downloads'].find((x) => bar.includes(x)); must(bar.includes('manga') && other, `in the bar: ${bar.join(', ')}`);
      const at = {}; for (const d of ['manga', other]) { const b = await o.hand.box(`.bottom-nav .nav-item[data-dest="${d}"]`); at[d] = [o.hand.cal.x + b.x * o.hand.cal.dpr, o.hand.cal.y + b.y * o.hand.cal.dpr]; } bar = { other, at };
      await ev(([k, m]) => { localStorage.setItem('kt.anilist.token', k); localStorage.setItem('kt.anilist.user', JSON.stringify(m)); window.dispatchEvent(new Event('kt-al-account')); }, [KEY, ME]); await sleep(3000); return { ok: true, note: `${n} works in ${among.length} sources, ${site.al.on.size} of them on the list; tapped: Manga and «${other}»` };
    })) await phase('silence', `Does the app answer? Manga opened with ${LARGE} works, then a press every second, 90 s`, async () => {
      // (The page's clock and this machine's are not the same one.)
      const a = Date.now(), there = await ev(listen), off = there - (a + Date.now()) / 2, opened = Date.now() + off, page = { ...site.al }; await ev(() => { location.hash = '#/manga'; });
      const moved = (since, to, most) => until(() => ev(([t, x]) => window.__ear.moves.find((m) => m.at >= t - 50 && m.drawn && (x ? m.to === x : m.to !== 'manga')) ?? null, [Math.round(since + off), to], most), most, 100);
      const acts = await press({ tap: async (d) => { tap(...bar.at[d]); }, back: async () => { key(BACK); }, moved, place: () => ev(() => window.__ear.place(), undefined, 120000), sleep }, { other: bar.other });
      const heard = await ev(() => ({ ...window.__ear.off(), now: Date.now() }), undefined, 120000); L.silence = silence({ ...heard, acts: acts.map((x) => ({ ...x, from: x.from + off, given: x.given + off })) }, opened, heard.now);
      return `the made-up AniList was asked ${site.al.reads - page.reads} time(s), ${site.al.lists - page.lists} of them for the whole list, and told ${site.al.writes - page.writes} change(s)`;
    });
    site.al = null;
    // (The phases after this go by the name of a work and not by the library: without it they are measured all the same, and this row says so.)
    await R.step('load', 'the first library again', async () => { const n = await seed(store, FILL); await go('#/manga'); await engineUp(o); await sleep(30000); must(n === WORKS, `${n} works in the library instead of ${WORKS}; the engine runs`); return { ok: true, note: `${n} works, the engine runs` }; });
    await phase('search', `Search in ${among.length} sources, until the answers are there`, async () => {
      const t0 = Date.now(); await go(`#/manga/search?q=Qoppa&on=${among.join(',')}`); let n = 0, last = Date.now(), rest = false;
      // (Not every one is asked before the reader wants more: then the button that asks the rest is pressed. No answer for 8 s: that was all.)
      const end = await until(async () => {
        const m = site.hits(/^site:\/api\/search/, t0).length; if (m !== n) { n = m; last = Date.now(); return false; } const s = await ev((c) => ({ cards: document.querySelectorAll(c).length, busy: !!document.querySelector('.mgs-count .spinner') }), cards); if (n < among.length && !rest && s.cards && !s.busy && Date.now() - last > 2500) { rest = await ev(() => { const b = [...document.querySelectorAll('.mgs-over button')].find((x) => x.textContent.trim() === 'Ask the rest'); b?.click(); return !!b; }); if (rest) { last = Date.now(); return false; } }
        return s.cards > 0 && (n >= among.length ? Date.now() - last > 1000 : Date.now() - last > 8000);
      }, 150000, 500); must(n && (end || (await o.page.has(cards))), `no card came; ${await shows()}`); return `${n} searches at the site in ${((last - t0) / 1000).toFixed(0)} s${rest ? ', the rest asked for' : ''}${end ? '' : ', not at its end'}`;
    });
    await phase('after', 'After its answers, 60 s', async () => { await stand(60000); });
    await phase('work', 'A work’s page opened, 60 s', async () => {
      const t0 = Date.now(); await openWork('Qoppa Harbour', '.mw-row', 'Qoppa'); const t = Date.now() - t0; await stand(60000 - t); return `its chapters after ${(t / 1000).toFixed(1)} s`;
    });
    // (Both ways one after the other, half of it each: which of them a build knows, and how many touches it loses, is said.)
    const read = async (half, enough = () => false) => {
      sheets = 0; await touch('.mw-go'); const first = must(await reading(undefined, 60000), 'no page was shown'); await sleep(1500); await bare(); let shown = first.mode;
      if (half.strip && ![4, 5].includes(shown)) { await ev(() => window.__ktReader?.reader?.setMode?.(4)); await sleep(1500); shown = (await look())?.mode; must([4, 5].includes(shown), `its pages are not shown as a strip (way ${shown})`); }
      const from = (await look()) ?? first, a = await readOn((w) => sweep(w.swipe, 180), { look, bare, most: half.swipes, enough: (r) => r.page - from.page >= half.swipes || enough(r) }), b = await readOn((w) => point(...w.tap), { look, bare, most: half.taps, enough }), end = b.at ?? a.at;
      return { words: `${ways([['swipes', a], ['taps', b]])}; from page ${from.page + 1} to ${end ? `${end.page + 1} of ${end.of}` : '?'}${half.strip && ![4, 5].includes(first.mode) ? ' (made a strip by the drive)' : ''}${sheets ? `; a sheet lay over the page ${sheets} time(s) and was put away` : ''}`, went: a.went + b.went };
    };
    await phase('read', 'A chapter of 24 pages read', async () => {
      if (!(await o.page.has('.mw-go'))) await openWork('Qoppa Harbour', '.mw-go', 'Qoppa');
      const x = await read({ swipes: 11, taps: 14 }, (r) => r.page >= r.of - 2); must(x.went > 5, x.words); return x.words;
    });
    await phase('strip', 'A chapter read as one long strip', async () => {
      await shut(); await openWork('Qoppa Ribbon', '.mw-go'); const x = await read({ swipes: 8, taps: 10, strip: true }); must(x.went > 5, x.words); return x.words;
    });
    await phase('left', 'Out of Manga again, 60 s', async () => { await shut(); await go(AWAY); L.leave(); left = Date.now(); await stand(60000); return `the engine ${pidOf(MANGA) ? 'is still there' : 'has ended'}`; });
    await phase('home', 'The phone’s home screen, 60 s', async () => { key(HOME); await stand(60000); }, { quiet: true });
    await R.step('load', '10 s after Manga was left all is at rest: engine, page, no APK fetched', async () => {
      const p = must(L.phases.find((x) => x.key === 'left' && x.gone !== undefined), 'Manga was not left'); run.rest = rest(p, site.log.filter((x) => x.at > left + 10000 && kindOf(x.path) === 'apk').length, QUIET); keep(); return { ok: run.released ? null : run.rest.ok, note: `${restWords(run.rest)}${run.released && !run.rest.ok ? ' (the released build: only told)' : ''}` };
    });
  } finally {
    L?.stop(); keep(); site.al = null; site.crowd = false; site.listed = 0; net?.back(); if (L) { await open('after the load part'); await ev(() => { for (const k of ['kt.manga.lib', 'kt.manga.read', 'kt.manga.updates', 'kt.manga.reader', 'kt.tmp.checks', 'kt.tmp.mangaFill', 'kt.tmp.mangaFillAny', 'kt.anilist.token', 'kt.anilist.user']) localStorage.removeItem(k); const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); delete s.navMain; localStorage.setItem('kt.settings', JSON.stringify(s)); }); }
  }
}
