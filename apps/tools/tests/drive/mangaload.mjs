// The manga drive's «load» part (mangaandroid.mjs --only load; not in a whole drive: it takes some twelve minutes): what
// the whole phone bears while the Manga section is used, phase by phase, measured by phoneload.mjs. The app is asked nothing
// but what the released one knows as well, so that an old build and a new one can be laid side by side (loadcompare.mjs).
// It is given what a reader's phone has: a library of a few hundred works, some thirty extensions, long lists of more; all
// of them ours (mangaext.py, mangasite.mjs), and the app has no network but the way to them.
//   KT_LOAD_RELEASED=1, or --only load,released: the released build, of which nothing is demanded. A build without the
//   phone's strain (KtStrain) counts as that by itself; KT_LOAD_RELEASED=0: demanded all the same.
import fs from 'node:fs';
import path from 'node:path';
import { BACK, HOME, PKG, key, must, pidOf, sh, sleep, tap, until } from './droid.mjs';
import { plain } from './mangasite.mjs';
import { PhoneLoad, alone, still, table } from './phoneload.mjs';

/** Works in the library; extensions listed that nobody here reads; what the engine may use where nothing is asked (percent of one processor). */
const WORKS = 300, LISTED = 1200, QUIET = 3;
const AWAY = '#/settings', MANGA = `${PKG}:manga`;

/** The library as the app itself keeps it: works whose cover and facts were found long ago, a third of them half read. */
export function library(source, n = WORKS, now = Date.now()) {
  const DAY = 864e5, e = {}, read = {}, cats = ['Reading', 'Later', 'Finished'].map((name, i) => ({ id: `c${i + 1}`, name }));
  for (let i = 1; i <= n; i++) {
    const w = plain(i), url = `/w/${w.slug}`, k = `src:${source}|${url}`; if (i % 3 === 0) read[k] = { at: now - i * DAY, m: { n: '1-2' }, c: { lang: 'en' } };
    e[k] = { cat: [cats[i % 3].id], at: now - i * DAY, w: { key: k, ids: { al: 990000000 + i }, titles: [{ text: w.title, lang: 'en', kind: 'main', from: source }], authors: ['A. Writer'], year: 2000 + (i % 25), format: 'manga', origin: 'ja', status: 'ongoing', rating: 'safe', genres: ['Action', 'Drama'], tags: [], synopses: [], adult: false, cover: `https://covers.example/${w.slug}.png`, editions: [{ id: 'main' }], sourceRefs: [{ sourceId: source, url, title: w.title, edition: 'main', linkedBy: 'id' }] } };
  }
  return { 'kt.manga.lib': { v: 1, cats, e }, 'kt.manga.read': read };
}

export async function load(o) {
  const { R, site, ID, REPO, secret, ask, plugin, go, open, ev, reader, reading, cards, shows, only } = o; let net = null, L = null, W = 0, H = 0; const run = { v: 1, app: '?', at: new Date().toISOString().slice(0, 16), released: false, cores: 0, net: 'none', sources: 0, works: 0, listed: LISTED, phases: [] };
  const keep = () => { run.phases = L?.phases ?? []; run.tries = net?.tries() ?? null; fs.writeFileSync(path.join(R.out, 'load.json'), JSON.stringify(run)); if (run.phases.length) R.after = table(run); };
  const point = (fx, fy) => tap(W * fx, H * fy), swipe = (a, b, ms) => sh(`input swipe ${W >> 1} ${Math.round(H * a)} ${W >> 1} ${Math.round(H * b)} ${ms}`);
  /** (Hand's own tap takes a picture of the screen first: a load of its own. Where the page lies was found before the first phase.) */
  const touch = async (sel, says = '') => { const h = o.hand, b = await h.box(sel, { says }); tap(h.cal.x + b.x * h.cal.dpr, h.cal.y + b.y * h.cal.dpr); };
  const asked = (since) => ({ site: site.hits(/^site:/, since).length, repo: site.hits(/^repo:/, since).length });
  /** One line of the table. What cannot be done in it is a «not ok»; how long it takes is a figure. `quiet`: nothing is asked, so the engine has nothing to do. */
  const phase = (id, name, fn, { quiet = false } = {}) => R.step('load', name, async () => {
    try { const p = await L.phase(id, name, fn, { asked }); const e = still(p), late = site.hits(/^site:/, Date.now() - p.secs * 1000 + 12000).length, calm = e <= QUIET;
      return { ok: quiet && !run.released ? calm : null, note: `whole phone ${p.machine.part}% of ${run.cores} processors; the engine ${quiet ? `${e}% of one after the first 10 s${calm ? '' : `, more than ${QUIET}%${run.released ? ' (the released build: only told)' : ''}`}, the site asked ${late} time(s) then` : `${p.cpu.engine.part}% of one, the page ${p.cpu.page.part}%, the app ${p.cpu.app.part}%`}${p.words ? `; ${p.words}` : ''}`, shot: id === 'home' ? '' : R.shot(`load-${id}`) };
    } finally { keep(); await sleep(2500); }
  });

  try {
    const ready = await R.step('load', 'a reader’s phone is made: a library, extensions, no network but ours', async () => {
      net = alone(); run.net = net.how; site.crowd = true; site.listed = LISTED; await go('#/manga'); let r = null; must(await until(async () => { r = await ask('repos'); return !!r.ok; }, 240000, 2000), `the engine did not start: ${r?.kind}: ${r?.message}; ${await shows()}`);
      for (const x of r.ok) if (x.builtIn && x.on) { const y = await ask('setRepo', x.id, { on: false }); must(y.ok, `${x.name} could not be switched off: ${y.message}`); }
      const a = await ask('addRepo', REPO, secret, true); must(a.ok, `our repository was not added: ${a.message}`); await ask('repos', true); const l = (await ask('sources')).ok ?? [], own = new Set(Object.values(ID)), mine = l.filter((x) => own.has(String(x.id))); must(mine.length, 'none of our sources is there');
      must(!l.some((x) => !own.has(String(x.id)) && !/^Listed no /.test(x.name)), 'a source that is not ours is still there');
      run.sources = mine.length; const now = Date.now(), done = { ended: now, how: 'ok', good: now }, store = library(ID.paper, WORKS, now); store['kt.manga.updates'] = { every: 0 }; store['kt.tmp.checks'] = Object.fromEntries(['manga', 'episodes', 'lists', 'hooks', 'live', 'app', 'video', 'repos'].flatMap((k) => [[k, done], [`p1/${k}`, done]]));
      await go(AWAY); await ev((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); localStorage.removeItem('kt.tmp.mangaFill'); }, store);
      const st = await plugin('strain'); run.released = process.env.KT_LOAD_RELEASED ? process.env.KT_LOAD_RELEASED !== '0' : !!only?.has('released') || !st.ok;
      // (The page's storage is written to the disk some seconds later. Then the app anew: nothing of what was done here is left in it.)
      await sleep(9000); sh(`am force-stop ${PKG}`); await sleep(2500); await open('for the load part'); await go(AWAY); await ev(() => { localStorage.removeItem('kt.tmp.mangaFill'); }); await o.hand.ready(); [W, H] = /(\d+)x(\d+)\s*$/.exec(sh('wm size')).slice(1).map(Number);
      run.works = await ev(() => Object.keys(JSON.parse(localStorage.getItem('kt.manga.lib') || '{}').e || {}).length); must(run.works === WORKS, `${run.works} works in the library`); run.app = /versionName=(\S+)/.exec(sh(`dumpsys package ${PKG}`, 30000))?.[1] ?? '?';
      L = new PhoneLoad(R.out); run.cores = L.cores; L.start(); await sleep(25000); must(L.ticks().length > 10, 'the phone writes no figures down');
      return { ok: true, note: `${run.works} works, ${mine.length} test sources${ID.crowd01 ? '' : ' (this repository was made without the thirty more: fewer than a reader has)'}, ${l.length} listed; the network ${net.how === 'refused' ? 'refused to the app' : 'off'}; app ${run.app}${run.released ? ', taken for the released build' : ''}` };
    });
    if (!ready) return;

    await phase('base', 'Outside Manga, 20 s', async () => { await go(AWAY); await sleep(20000); }, { quiet: true });
    await phase('open', 'Manga opened, not touched, 60 s', async () => { await go('#/manga'); await sleep(60000); return `the engine ${pidOf(MANGA) ? 'runs' : 'does not run'}`; });
    await phase('library', `Library of ${WORKS} works, scrolled`, async () => {
      await go('#/manga/library'); await o.page.seen('.ml-scroll', 60000); await sleep(3000); const at = () => ev(() => Math.round(document.querySelector('.ml-scroll')?.scrollTop ?? 0)); let far = 0;
      for (let i = 0; i < 24; i++) { swipe(0.75, 0.3, 120); await sleep(900); if (i % 6 === 5) far = Math.max(far, await at()); } for (let i = 0; i < 6; i++) { swipe(0.3, 0.75, 120); await sleep(900); } await sleep(10000);
      must(far > 500, `a swipe does not move the library (${far} points)`); return `${far} points down`;
    });
    const among = [ID.paper, ...Object.keys(ID).filter((k) => /^crowd\d+$/.test(k)).map((k) => ID[k])];
    await phase('search', `Search in ${among.length} sources, until the answers are there`, async () => {
      const t0 = Date.now(); await go(`#/manga/search?q=Qoppa&on=${among.join(',')}`); let n = 0, last = Date.now(), rest = false;
      // (Not every one is asked before the reader wants more: then the button that asks the rest is pressed. No answer for 8 s: that was all.)
      const end = await until(async () => {
        const m = site.hits(/^site:\/api\/search/, t0).length; if (m !== n) { n = m; last = Date.now(); return false; } const s = await ev((c) => ({ cards: document.querySelectorAll(c).length, busy: !!document.querySelector('.mgs-count .spinner') }), cards); if (n < among.length && !rest && s.cards && !s.busy && Date.now() - last > 2500) { rest = await ev(() => { const b = [...document.querySelectorAll('.mgs-over button')].find((x) => x.textContent.trim() === 'Ask the rest'); b?.click(); return !!b; }); if (rest) { last = Date.now(); return false; } }
        return s.cards > 0 && (n >= among.length ? Date.now() - last > 1000 : Date.now() - last > 8000);
      }, 150000, 500); must(n && (end || (await o.page.has(cards))), `no card came; ${await shows()}`); return `${n} searches at the site in ${((last - t0) / 1000).toFixed(0)} s${rest ? ', the rest asked for' : ''}${end ? '' : ', not at its end'}`;
    });
    await phase('after', 'After its answers, 60 s', async () => { await sleep(60000); });
    await phase('work', 'A work’s page opened, 60 s', async () => {
      const t0 = Date.now(); if (!(await o.page.has(cards))) await go(`#/manga/search?q=Qoppa&on=${ID.paper}`); await o.page.seen(cards, 40000); await touch(cards, 'Qoppa Harbour'); await o.page.seen('.mw-row', 45000); const t = Date.now() - t0; await sleep(Math.max(0, 60000 - t)); return `its chapters after ${(t / 1000).toFixed(1)} s`;
    });
    await phase('read', 'A chapter of 24 pages read', async () => {
      if (!(await o.page.has('.mw-go'))) { await go(`#/manga/search?q=Qoppa&on=${ID.paper}`); await o.page.seen(cards, 40000); await touch(cards, 'Qoppa Harbour'); await o.page.seen('.mw-go', 45000); }
      await touch('.mw-go'); must(await reading(undefined, 60000), 'no page was shown'); await sleep(1500); const bare = async () => { for (let i = 0; i < 4 && (await reader())?.over; i++) { point(0.5, 0.5); await sleep(900); } }; await bare();
      const first = await reader(); let side = null, r = first, turns = 0; for (const x of [0.12, 0.88, 0.12]) { point(x, 0.8); const y = await until(async () => { const z = await reader(); return z && z.page !== first.page ? z : null; }, 4000, 200); await bare(); if (y && y.page > first.page) { side = x; r = y; break; } }
      must(side, 'no side of the screen turns the page'); while (turns < 21 && r.chapter === first.chapter && r.page < 23) { point(side, 0.8); turns++; await sleep(1500); r = (await reader()) ?? r; } must(r.page > first.page + 5 || r.chapter !== first.chapter, `after ${turns} taps still at page ${r.page + 1}`); return `${turns + 1} taps, then at page ${r.page + 1} of ${r.of}`;
    });
    await phase('left', 'Out of Manga again, 60 s', async () => { for (let i = 0; i < 3 && (await reader()); i++) { key(BACK); await sleep(1200); } await go(AWAY); await sleep(60000); return `the engine ${pidOf(MANGA) ? 'is still there' : 'has ended'}`; }, { quiet: true });
    await phase('home', 'The phone’s home screen, 60 s', async () => { key(HOME); await sleep(60000); }, { quiet: true });
  } finally {
    L?.stop(); keep(); site.crowd = false; site.listed = 0; net?.back(); if (L) { await open('after the load part'); await ev(() => { for (const k of ['kt.manga.lib', 'kt.manga.read', 'kt.manga.updates', 'kt.tmp.checks']) localStorage.removeItem(k); }); }
  }
}
