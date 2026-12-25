// Entering Manga never holds the app: a tap on any main place, and the phone's Back, are answered at once — with a large
// library and somebody signed in to AniList (his list used to be read on opening it, and written to the library once for every
// work on it: minutes in which nothing answered; now nobody asks for it), and while the section's own code is still on its way.
// Nor is it held by a change of the library while he stays there, or by what changed meanwhile when he comes Back to it. The
// built app on a slowed phone page, everything made up (helpers/browsePage.cjs). How long an answer may take is measured
// against the same taps with nobody signed in, so a busy machine changes nothing.
// usage: node tests/mangataps.cjs      needs: npm run build      (WORKS=400 a smaller library, LISTED=39 of them on his list, KT_DIST=… another build)
const P = require('./helpers/browsePage.cjs'); const { chromium } = require(process.env.PW || 'playwright');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORKS = Number(process.env.WORKS || 1600), LISTED = Number(process.env.LISTED || Math.round(WORKS * 0.6)), SLOWER = 4, MOST = 240_000;

/* ---------- a library of the size a reader of years has; every name is invented ---------- */
const A = 'Amber Birch Cinder Delta Ember Fern Glade Hollow Iris Juniper Kestrel Lantern Marrow Nettle Orchard Paper'.split(' '), B = 'Street Harbor Kings Garden Choir Atlas Ferry Tower Knight Hunter Academy Ghost Library Kitchen Village Diary'.split(' '), G = ['Action', 'Romance', 'Comedy', 'Fantasy', 'Drama', 'Mystery', 'Supernatural', 'Historical'];
const pick = (l, i) => l[(i * 7919 + (i >> 4)) % l.length], id = (i) => 300_000 + i;
function work(i) {
  const name = `${pick(A, i)} ${pick(B, i + 3)} under the ${pick(A, i + 7)} ${pick(B, i + 11)} ${i}`; const s = String(1000 + (i % 60));
  return { key: `al:${id(i)}`, ids: { al: id(i), mal: id(i), mu: `m${i}` }, titles: [{ text: name, kind: 'main', from: 'al' }, ...Array.from({ length: 5 }, (_, k) => ({ text: `${pick(B, i + k)} no ${pick(A, i + 2 * k)} ${i}-${k}`, kind: 'alt', from: 'al' }))], authors: [`${pick(A, i + 5)} ${pick(B, i + 9)}`], year: 2000 + (i % 25), format: 'manga', origin: ['ja', 'ko', 'zh'][i % 3], status: i % 3 ? 'ongoing' : 'finished', genres: G.slice(i % 4, (i % 4) + 4), synopses: [], adult: false, rating: 'safe', editions: [{ id: 'main' }], cover: `https://covers.example/${i}.jpg`, sourceRefs: [{ sourceId: s, url: `/series/${i}-${name.toLowerCase().replace(/ /g, '-')}`, title: name, edition: 'main', linkedBy: 'title' }] };
}
function library() {
  const e = {}, read = {}, place = {}, now = Date.now(); for (let i = 0; i < WORKS; i++) { const w = work(i), n = i % 5 ? 3 + (i % 90) : 0; e[w.key] = { w, cat: [`c${i % 4}`], at: now - i * 864e5 }; if (n) { read[w.key] = { at: now - i * 1e6, m: { n: `1-${n}` } }; place[w.key] = { k: `n:${n}`, r: `x|/c/${n}`, p: 5, n: 20, at: now - i * 36e5 }; } }
  return { 'kt.manga.lib': JSON.stringify({ v: 1, cats: [0, 1, 2, 3].map((x) => ({ id: `c${x}`, name: `Shelf ${x}` })), e }), 'kt.manga.read': JSON.stringify(read), 'kt.manga.place': JSON.stringify(place), 'kt.manga.reposTold': '1' };
}
const entries = Array.from({ length: LISTED }, (_, i) => ({ id: i + 1, status: 'CURRENT', progress: 40 + (i % 60), progressVolumes: 0, score: 0, repeat: 0, updatedAt: 1, media: { id: id(i), title: { romaji: `Made ${i}`, userPreferred: `Made ${i}` } } }));

/* ---------- in the page: what is written, how often cards are marked, when a place is shown as taken and when it stands ---------- */
const WATCH = `{ window.__ktAlScale = 1; window.__w = { 'kt.manga.lib': 0 }; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k in __w) __w[k]++; return set.call(this, k, v); };
  window.__marks = 0; const all = Element.prototype.querySelectorAll; Element.prototype.querySelectorAll = function (s) { if (s === '.mgs-card') __marks++; return all.call(this, s); };
  // (What is drawn while a page is given back: within that call, and by the first frame that shows it.)
  window.__given = []; const tell = window.dispatchEvent; window.dispatchEvent = function (e) { const a = __marks, r = tell.call(window, e); if (e.type === 'kt:returned') { const g = { inside: __marks - a, byFrame: null }; __given.push(g); requestAnimationFrame(() => { g.byFrame = __marks - a; }); } return r; };
  window.__taken = []; new MutationObserver((l) => { for (const m of l) if (m.target.dataset && m.target.dataset.dest && m.target.getAttribute('aria-current')) __taken.push([m.target.dataset.dest, Date.now()]); }).observe(document, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  window.__stood = []; addEventListener('DOMContentLoaded', () => new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.classList && n.classList.contains('view')) __stood.push([document.querySelector('.bottom-nav [aria-current]')?.dataset.dest, Date.now()]); }).observe(document.getElementById('app'), { childList: true })); }`;

(async () => {
  const server = await P.serve(), base = `http://127.0.0.1:${server.address().port}/`, br = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}); const shelf = library();
  async function start(o = {}) {
    const net = { asked: 0 }; const p = await P.open(br, base, { at: '/', online: true, init: WATCH, cover: () => null, engine: { started: true }, seed: { ...shelf, ...(o.signedIn ? { 'kt.anilist.token': 'made-up', 'kt.anilist.user': JSON.stringify({ id: 1, name: 'made' }) } : {}), ...o.seed },
      answer: async (q, v) => { if (/MediaListCollection/.test(q)) { net.asked++; return { MediaListCollection: { lists: [{ entries }] } }; } const a = await P.answer(q, v); if (!net.turned) return a; const say = (x) => (Array.isArray(x) ? x.map(say) : x && typeof x === 'object' ? { ...Object.fromEntries(Object.entries(x).map(([k, y]) => [k, say(y)])), ...(x.id === net.turned && x.title ? { isAdult: true } : {}) } : x); return say(a); } });
    p.list = net; p.cdp = await p.context().newCDPSession(p); await p.waitForSelector('.bottom-nav [data-dest="manga"]'); await p.waitForTimeout(2500); p.bar = await p.$$eval('.bottom-nav [data-dest]', (l) => Object.fromEntries(l.map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.dest, { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }]; }))); await p.cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER }); return p;
  }
  /** A finger on a place of the bar: how long until it is shown as taken, and until its page stands. */
  async function tap(p, dest) {
    const box = p.bar[dest], t = Date.now(); void p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [box] }).catch(() => 0); void p.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => 0);
    return answered(p, dest, t);
  }
  async function answered(p, dest, t) {
    const got = await p.waitForFunction(([d, at]) => { const a = __taken.find((x) => x[0] === d && x[1] >= at), b = __stood.find((x) => x[0] === d && x[1] >= at); return a && b ? [a[1], b[1]] : null; }, [dest, t], { timeout: MOST, polling: 30 }).then((x) => x.jsonValue(), () => null);
    return got ? { shown: got[0] - t, stands: got[1] - t } : { shown: MOST, stands: MOST };
  }
  const back = async (p) => { const t = Date.now(); void p.cdp.send('Runtime.evaluate', { expression: "window.dispatchEvent(new Event('kt:back'))" }).catch(() => 0); return answered(p, 'downloads', t); };
  /** Into Manga, and from there to every other place again and again until what the section does on entering is over; the slowest answers. */
  async function walk(p) {
    const others = Object.keys(p.bar).filter((d) => d !== 'manga'), worst = { shown: 0, stands: 0, at: '' }, t0 = Date.now(); let rounds = 0;
    const note = (what, r) => { if (r.shown > worst.shown) worst.shown = r.shown; if (r.stands > worst.stands) { worst.stands = r.stands; worst.at = what; } };
    for (;;) {
      for (const d of [...others, 'back']) { note('manga', await tap(p, 'manga')); await sleep(d === 'back' ? 400 : 150); note(d, d === 'back' ? await back(p) : await tap(p, d)); if (worst.stands >= MOST) return worst; }
      rounds++; if (rounds >= 2 && Date.now() - t0 > 6000) return worst; if (Date.now() - t0 > MOST) return worst;
    }
  }
  const written = (p) => p.evaluate(() => __w['kt.manga.lib']);
  try {
    /* ---- nobody signed in: what a tap takes here and now ---- */
    let p = await start(); const plain = await walk(p); await p.shut(); const may = 1500 + 3 * plain.stands; console.log(`     nobody signed in: taken after ${plain.shown} ms, there after ${plain.stands} ms (${plain.at}); allowed ${may} ms`); ok('the places of the bar answer', plain.stands < 20_000, plain);

    /* ---- signed in, with six works in ten on his list there: at first, and with tracking switched on ---- */
    for (const [what, seed] of [['signed in', {}], ['signed in, tracking on', { 'kt.manga.prefs': JSON.stringify({ tracking: true, trackReading: true }) }]]) {
      if (what !== 'signed in') await p.shut(); p = await start({ signedIn: true, seed }); const w0 = await written(p), r = await walk(p), w1 = await written(p); console.log(`     ${what}: taken after ${r.shown} ms, there after ${r.stands} ms (${r.at})`);
      ok(`${what}: every main place and Back answer all the while`, r.shown <= may && r.stands <= may, { r, may }); ok('… his list is not asked for, and the library is not written', p.list.asked === 0 && w1 === w0, [p.list.asked, w1 - w0]); ok('no error in the page', !p.errs.length, p.errs);
    }

    /* ---- the cards' marks: once for everything written in one go, never for a page that is away ---- */
    await tap(p, 'manga'); await p.waitForSelector('.mgs-card', { timeout: 60_000 }); await p.waitForTimeout(500); const burst = () => p.evaluate(async () => { const a = __marks; for (let i = 0; i < 30; i++) window.dispatchEvent(new CustomEvent('kt-manga-lib', { detail: { store: 'kt.manga.lib', ok: true } })); await new Promise((r) => setTimeout(r, 400)); return __marks - a; });
    const here = await burst(); await tap(p, 'downloads'); const gone = await burst(); const marksFrom = async (a) => { await p.waitForFunction((x) => __marks > x, a, { timeout: 30_000, polling: 50 }).catch(() => 0); await p.waitForTimeout(400); return p.evaluate((x) => __marks - x, a); };
    const m0 = await p.evaluate(() => __marks); await tap(p, 'manga'); const came = await marksFrom(m0);
    ok('thirty changes in one go mark the cards once, none while the page is away, once when it is back', here === 1 && gone === 0 && came === 1, { here, gone, came });

    /* ---- he stays on Discover and the library is written (by the filling in, by himself): what was written is not read through again at every question ---- */
    // (How long one change told holds the page: the best of three, a busy machine counts for nothing.)
    const holds = async () => { const l = []; for (let i = 0; i < 3; i++) { l.push(await p.evaluate(async () => { const a = performance.now(); window.dispatchEvent(new CustomEvent('kt-manga-lib', { detail: { store: 'kt.manga.lib', ok: true } })); await new Promise((r) => setTimeout(r, 40)); return Math.round(performance.now() - a - 40); })); await p.waitForTimeout(300); } return Math.min(...l); };
    const cards = await p.locator('.mgs-card').count(), quiet = await holds(), w4 = await written(p); await p.evaluate(() => document.querySelector('.mgs-hero .mgs-pill.lib').click()); const pressed = await tap(p, 'downloads'), w5 = await written(p); await tap(p, 'manga'); await p.waitForTimeout(1500); const since = await holds();
    console.log(`     ${cards} cards: a change told holds the page for ${quiet} ms, after the library was written for ${since} ms; a place tapped at the write is there after ${pressed.stands} ms`);
    ok('the library written while Discover stands: a tap is answered, and later changes hold the page no longer than before', cards > 40 && w5 - w4 >= 1 && pressed.stands <= may && since <= 200 + 2 * quiet, { cards, writes: w5 - w4, quiet, since, pressed, may });

    /* ---- the library is written while a work's page is open: Back shows Discover first, then marks its cards ---- */
    const card = p.locator('.mgs-card:not(.mine)').first(), name = await card.evaluate((c) => { window.__card = c; return !!c.__w; }); await card.evaluate((c) => (c.matches('button, a') ? c : c.querySelector('button, a') ?? c).click()); await p.waitForSelector('.mw-act[data-act="lib"]', { timeout: 60_000 }); await p.waitForTimeout(1500);
    const m1 = await p.evaluate(() => { __given.length = 0; return __marks; }), w6 = await written(p); await p.evaluate(() => document.querySelector('.mw-act[data-act="lib"]').click()); await p.waitForTimeout(1500); const w7 = await written(p), under = await p.evaluate((a) => __marks - a, m1); await p.evaluate(() => { window.dispatchEvent(new Event('kt:back')); });
    await p.waitForFunction(() => __given.length && __given[0].byFrame !== null && document.querySelector('#app > .view .mgs-discover, #app > .view.dc-on'), null, { timeout: 60_000, polling: 30 }); const drawn = await marksFrom(m1), given = await p.evaluate(() => ({ ...__given[0], times: __given.length, mine: __card.isConnected && __card.classList.contains('mine') }));
    ok('Back to Discover after the library was written: the page is shown first, its cards are marked once after that', name && w7 > w6 && under === 0 && given.times === 1 && given.inside === 0 && given.byFrame === 0 && drawn === 1 && given.mine, { name, writes: w7 - w6, under, drawn, given });
    // (A card stands as it was drawn while word comes in of who the works are for, unless the word is about it: then it is gone before he is back.)
    const turned = await p.evaluate(() => { const l = [...document.querySelectorAll('.mgs-popular .mgs-card:not(.mine)')], c = l[1]; window.__gone = c; return Number(c.__w.key.slice(3)); }); p.list.turned = turned; await p.evaluate(() => __gone.click()); await p.waitForSelector('.mw-act[data-act="lib"]', { timeout: 60_000 }); const out = await p.waitForFunction(() => !document.querySelector('.mgs-discover') && !__gone.closest('.mgs-discover'), null, { timeout: 20_000 }).then(() => true, () => false); await p.evaluate(() => { __given.length = 0; window.dispatchEvent(new Event('kt:back')); }); await p.waitForFunction(() => __given.length && document.querySelector('#app > .view .mgs-discover, #app > .view.dc-on'), null, { timeout: 60_000, polling: 30 });
    ok('… a work whose own page says that it is for adults is off Discover before he is back', out && await p.evaluate((k) => !document.querySelector(`.mgs-discover .mgs-card[data-key="al:${k}"]`) && document.querySelectorAll('.mgs-discover .mgs-card').length > 40, turned), [turned, out]); ok('no error in the page', !p.errs.length, p.errs); await p.shut();

    /* ---- the section's code still on its way ---- */
    p = await start(); let hold = true; const waiting = []; await p.context().route(/\/assets\/[^/]*\.js$/, async (r) => { if (!hold) return r.fallback(); waiting.push(r); });
    const t = Date.now(); void tap(p, 'manga'); await p.waitForFunction(() => location.hash === '#/manga', null, { timeout: 30_000 }); await sleep(600); ok('Manga is tapped and its code is not there yet', waiting.length > 0 && Date.now() - t < 30_000, waiting.length); const away = await tap(p, 'downloads'); ok('a page that is still being fetched is left at once', away.stands <= may, { away, may });
    hold = false; for (const r of waiting.splice(0)) await r.fallback().catch(() => 0); await p.waitForTimeout(1500); ok('… what comes for it afterwards draws nothing over the place he is at', await p.evaluate(() => location.hash === '#/' && !document.querySelector('.manga-view, .mgs-hero') && document.querySelector('.bottom-nav [aria-current]')?.dataset.dest === 'downloads'));
    await tap(p, 'manga'); ok('… and tapped again it is there', await p.waitForSelector('.manga-view .mgs-hero', { timeout: 60_000 }).then(() => true, () => false)); await p.shut();
  } catch (e) { ok('the walk', false, e.stack); }
  await br.close(); server.close(); console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
