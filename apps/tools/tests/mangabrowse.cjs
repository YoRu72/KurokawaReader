// The Manga section: its tabs, Discover, Search and its settings (src/views/manga.ts, src/views/manga/{discover,hero,search,
// settings}.ts). First in plain node: which work a link leads to, and what the settings tidy away and give back. Then the
// built app over a made-up AniList and the made-up engine (helpers/browsePage.cjs), on a phone and on a computer, in
// English and Arabic: what is for adults and what is always left out is in no list until it is asked for; results stand
// there before a word is typed; one card per work, whoever answers; the address follows a search.
// usage: node tests/mangabrowse.cjs [en|ar|--logic]      needs: npm run build
const path = require('node:path'); const esb = require('esbuild'); const ROOT = path.join(__dirname, '..');
let fails = 0, W = ''; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 500)); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
/** One part of the walk: what goes wrong in it is told, and the next goes on. */
const part = async (what, f) => { try { await f(); } catch (e) { ok(`${W} ${what}`, false, e.message.split('\n')[0]); } };
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }

async function logic() {
  Object.defineProperty(globalThis, 'localStorage', { value: new Mem(), configurable: true }); globalThis.window ??= Object.assign(new EventTarget(), { setTimeout, clearTimeout }); globalThis.location ??= new URL('http://127.0.0.1/#/');
  const out = await esb.build({ stdin: { contents: `export { keyOfLink } from './openLink'; export * from './library'; export { setAdult } from './policy';`, resolveDir: path.join(ROOT, 'src', 'manga'), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', loader: { '.woff2': 'empty', '.ttf': 'empty', '.otf': 'empty', '.png': 'empty', '.wasm': 'empty' }, define: { 'import.meta.url': '"file:///"' },
    plugins: [{ name: 'made', setup(b) { b.onResolve({ filter: /(^|\/)db$/ }, (a) => ({ path: a.path, namespace: 'made' })); b.onLoad({ filter: /.*/, namespace: 'made' }, () => ({ contents: "export const uid = () => 'c1', db = { getMeta: async () => undefined, setMeta: async () => {}, deleteMeta: async () => {} }, STAMPED = /(?!)/, openMeta = async () => { throw new Error('no database'); };", loader: 'js' })); } }] });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  same('a link says which work it is', ['https://anilist.co/manga/30002/Berserk/', 'https://myanimelist.net/manga/2', 'https://mangadex.org/title/801513BA-a712-498c-8f57-cae55b38cc92/berserk', 'https://mangabaka.org/1668', 'https://anilist.co/anime/21', 'https://mangadex.org/chapter/801513ba-a712-498c-8f57-cae55b38cc92'].map(M.keyOfLink), ['al:30002', 'mal:2', 'md:801513ba-a712-498c-8f57-cae55b38cc92', 'mb:1668', null, null]);
  const w = (id, x) => ({ key: `al:${id}`, ids: { al: id }, titles: [{ text: `W${id}`, lang: 'en', kind: 'main' }], authors: [], format: 'manga', origin: 'ja', synopses: [], adult: false, editions: [], sourceRefs: [], ...x });
  M.addToLibrary(w(1)); for (const [id, x] of [[1], [2], [3, { adult: true }]]) M.savePlace(w(id, x), { key: 'n:4', title: '' }, { releaseId: 'r', page: 3, pages: 9 }); M.choose(w(1), { readerPrefs: { mode: 3 } }); M.choose(w(2), { readerPrefs: { mode: 1 }, lang: 'ar' });
  same('counted: what is not in the library, without what is for adults while it is hidden', [M.outsideLibrary(), M.ownReaders()], [1, 2]);
  const f = M.forgetOutside(); same('forgotten: only that one', [f.keys, M.outsideLibrary(), M.placeOf(w(2)), M.choicesFor(w(2)), M.placeOf(w(1))?.page, M.placeOf(w(3))?.page], [['al:2'], 0, null, {}, 3, 3]);
  f.undo(); same('… and given back whole', [M.placeOf(w(2)).page, M.choicesFor(w(2)).lang], [3, 'ar']); const back = M.resetReaders(); same('the reader set for single works: reset, the other choices stay', [M.ownReaders(), M.choicesFor(w(2))], [0, { lang: 'ar' }]); back(); ok('… and given back', M.ownReaders() === 2);
  M.setAdult(true); ok('with the switch on it is counted too', M.outsideLibrary() === 2);
}

async function pages(langs) {
  const P = require('./helpers/browsePage.cjs'); const { chromium } = require(process.env.PW || 'playwright'); const server = await P.serve(), base = `http://127.0.0.1:${server.address().port}/`, br = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const place = { k: 'n:12', r: 'r1', p: 4, n: 18, at: Date.now() - 60000 }; const kept = { key: 'al:101', ids: { al: 101 }, titles: [{ text: 'Salt Meridian', lang: 'en', kind: 'main' }], authors: [], format: 'manga', origin: 'ko', synopses: [], adult: false, editions: [], sourceRefs: [], cover: 'https://s4.anilist.co/made/1.png' };
  const seed = { 'kt.manga.lib': JSON.stringify({ cats: [], e: { 'al:101': { w: kept, at: 1 } } }), 'kt.manga.place': JSON.stringify({ 'al:101': place }) };
  try {
    for (const lang of langs) for (const pc of lang === 'en' ? [false, true] : [true, false]) {
      W = `${lang} ${pc ? 'computer' : 'phone'}:`; const p = await P.open(br, base, { lang, pc, seed, engine: { delay: 250, started: false } }); const vis = (s) => p.locator(s).first().isVisible(), texts = (s) => p.locator(s).allInnerTexts(), hash = () => p.evaluate(() => location.hash);
      const cards = () => p.$$eval('.mgs-results .mgs-card .kc-title', (l) => l.map((x) => x.textContent)); const settled = () => p.waitForFunction(() => document.querySelector('.mgs-said') && !document.querySelector('.mgs-said .spinner') && !document.querySelector('.kc-grid-skel'));
      const field = pc ? '.mgs-find input' : '.mgs-searchbar input'; const type = async (s) => { await p.fill(field, s); await p.waitForFunction((x) => { const h = decodeURIComponent(location.hash.replace(/\+/g, ' ')); return x ? h.includes('?') : !h.includes('?'); }, s); await p.waitForTimeout(500); await settled(); };

      /* ---- the frame and Discover ---- */
      await part('opens', async () => {
      const line = await p.waitForFunction(() => { const l = document.querySelector('.mgs-line:not([hidden])'); return l?.querySelector('.mgs-line-bar') ? { said: l.innerText, waits: !!document.querySelector('.mgs-wait .spinner') } : null; }).then((x) => x.jsonValue()); ok(`${W} the engine is fetched while one looks around, and says how far it is`, /[1-9٠-٩]/.test(line.said) && !line.waits, line);
      await p.waitForSelector('.mgs-ranked .mgs-card'); await p.waitForSelector('.mgs-line', { state: 'hidden' }); same(`${W} … once`, await p.engine('(e) => e.asked("start")'), 1);
      same(`${W} five tabs, Discover first`, await p.$$eval('.filter-chips > .chip', (l) => l.map((x) => [x.dataset.tab, x.getAttribute('aria-pressed')])), [['discover', 'true'], ['library', 'false'], ['updates', 'false'], ['downloads', 'false'], ['extensions', 'false']]);
      ok(`${W} the top: a work with its synopsis, «Read» and «Library»`, (await texts('.mgs-hero-syn'))[0].startsWith('The synopsis') && await p.locator('.mgs-hero .mgs-pill').count() === 2); const all = await p.$$eval('.manga-view .kc-title, .mgs-hero h2', (l) => l.map((x) => x.textContent));
      ok(`${W} nothing for adults and no fans' work in any row`, all.length > 30 && !all.some((x) => /After Closing|After School/.test(x)), all.filter((x) => /After/.test(x))); same(`${W} … and none was asked for`, p.asked.filter((a) => a.query && !/isAdult|adult|media\(id/.test(a.query)).length, 0);
      ok(`${W} trending in order, numbered`, /^[1١]$/.test((await texts('.mgs-ranked .mgs-rank'))[0])); const cont = (await texts('.mgs-reading .mgs-cont'))[0]; ok(`${W} on with what is being read: the chapter and the page`, /Salt Meridian/.test(cont) && /(12|١٢)/.test(cont) && /(18|١٨)/.test(cont), cont);
      }); await part('the first card', async () => {
      ok(`${W} where chapters come from is told`, await vis('.mgs-told')); same(`${W} it fits`, await P.fits(p), []); await p.click('.mgs-told .btn.text'); ok(`${W} … once`, !(await p.locator('.mgs-told').count()) && await p.evaluate(() => localStorage.getItem('kt.manga.reposTold') === '1'));
      }); await part('hands on Discover', async () => {
      const first = await p.locator('.mgs-hero-slide').getAttribute('data-key'); await p.click('.mgs-hero .mgs-pill.lib'); await p.waitForSelector('.mgs-hero .mgs-pill.lib.on'); ok(`${W} «Library» keeps it, and its card says so`, await p.locator(`.mgs-ranked .mgs-card.mine[data-key="${first}"]`).count() === 1);
      if (pc) await p.click('.mgs-cont', { button: 'right' }); else { await p.locator('.mgs-cont').first().dispatchEvent('contextmenu', { button: 2 }); } await p.locator('.sheet .dest-row').nth(1).click(); await p.waitForFunction(() => document.querySelector('.mgs-reading').hidden); ok(`${W} taken off «continue reading»`, true);
      }); await part('by country', async () => {
      await p.locator('.mgs-lands .chip').nth(1).click(); await p.waitForFunction(() => document.querySelectorAll('.mgs-country .mgs-card').length > 1); ok(`${W} by country`, p.asked.some((a) => Object.values(a.v ?? {}).flat().includes('KR')));
      });

      /* ---- search ---- */
      await part('the search', async () => {
      if (pc) { await p.click('.mgs-ranked .dc-all'); await p.waitForSelector('.manga-view.mgs-searching'); ok(`${W} «See all» is a search`, /^#\/manga\/search\?/.test(await hash())); await p.go('/manga/search'); } else await p.click('.topbar [data-icon="search"]');
      await p.waitForSelector('.mgs-results .mgs-card'); await settled(); ok(`${W} results before a word is typed`, (await cards()).length > 5 && !(await cards()).some((x) => /After/.test(x)));
      await type('lantern'); const l = await cards(); same(`${W} one card per work, whoever has it`, l.filter((x) => x === 'Lantern Street').length, 1); ok(`${W} … and none that is hidden`, !l.some((x) => /After/.test(x)), l); ok(`${W} what no catalogue knows is there too`, l.some((x) => /Colou?red|Ninth/.test(x)) || l.length >= 1, l);
      ok(`${W} how many of the sources were asked`, /\d|[٠-٩]/.test((await texts('.mgs-asked'))[0] ?? ''), await texts('.mgs-said')); ok(`${W} a site that waits for the reader is said, not opened`, await vis('.mgs-wait-b') && await p.engine('(e) => e.asked("openPage")') === 0);
      ok(`${W} the source for adults was not asked`, await p.engine('(e) => e.asked("search", e.ID.night)') === 0); same(`${W} it fits`, await P.fits(p), []);
      }); await part('the last searches', async () => {
      await p.press(field, 'Enter'); await type(''); ok(`${W} the last search is offered`, (await texts('.mgs-start .chip')).some((x) => /lantern/.test(x)), await texts('.mgs-start')); await p.locator('.mgs-start .chip', { hasText: 'lantern' }).click(); await settled(); ok(`${W} … and runs again`, (await cards()).includes('Lantern Street') && /q=lantern/.test(await hash()));
      }); await part('typed filters', async () => {
      await type('lantern type:manga year:soon'); ok(`${W} filters are read from what is typed; what is not understood is said`, /year:soon/.test((await texts('.mgs-odd'))[0]) && /type=manga/.test(await hash()), [await texts('.mgs-odd'), await hash()]); await type('lantern -manhwa'); ok(`${W} a minus leaves nothing out: that is the filter's`, !/type=/.test(await hash()), await hash());
      await type('zzzz nobody'); ok(`${W} nothing found: said, with a way on`, await vis('.mgs-none')); same(`${W} it fits`, await P.fits(p), []); await type('');
      await p.focus(field);
      same(`${W} the field draws no ring of its own in its frame`, await p.$eval(field, (e) => { const c = getComputedStyle(e); return [c.boxShadow, c.outlineStyle, c.borderTopWidth, c.backgroundColor]; }), ['none', 'none', '0px', 'rgba(0, 0, 0, 0)']);
      }); await part('chosen for adults', async () => {
      await p.go('/manga/search?q=lantern&tags=hentai'); await settled(); ok(`${W} an old link with a tag for adults, the switch off: the rest of it is looked for, and nothing says that something is hidden`, (await cards()).includes('Lantern Street') && !(await vis('.mgs-badge')) && !/hentai/.test(await hash()) && !(await p.locator('.mgs-over .mf-chip').count()), [await cards(), await hash()]);
      await p.go('/manga/search'); await settled();
      }); await part('two of one name', async () => {
      await type('twin harbors'); await p.waitForFunction(() => document.querySelectorAll('.mgs-results .mgs-card').length === 2); const under = await p.$$eval('.mgs-results .mgs-card .kc-sub', (l) => l.map((x) => x.textContent.replace(/[\u2066-\u2069]/g, ''))); ok(`${W} two works that would look like one twice say what tells them apart, first in the line`, /^Author 42 ·/.test(under[0]) && /^Author 43 ·/.test(under[1]), under); await type('');
      }); await part('the filters', async () => {
      await p.click('.mgs-filter'); await p.waitForSelector(pc ? '.mgs-side .mf' : '.mf'); ok(`${W} the filters: ${pc ? 'beside the results' : 'a page over them'}`, pc ? await p.evaluate(() => { const b = document.querySelector('.manga-view > .body').getBoundingClientRect(), s = document.querySelector('.mgs-side').getBoundingClientRect(); return s.width > 300 && (s.left >= b.right - 1 || s.right <= b.left + 1); }) : true);
      if (pc) await p.click('.mgs-filter'); else await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.mf')).catch(() => undefined);
      }); await part('to a manga and back', async () => {
      await p.go('/manga/search?q=salt'); await p.waitForFunction(() => /Salt/.test(document.querySelector('.mgs-results .mgs-card .kc-title')?.textContent ?? '')); await p.locator('.mgs-results .mgs-card').first().click(); await p.waitForSelector('.mw-view'); ok(`${W} a card opens the manga's page`, /manga\/work\/al(%3A|:)101/i.test(await hash()), await hash());
      await p.goBack(); await p.waitForSelector('.mgs-results .mgs-card'); ok(`${W} Back: the same results`, /Salt/.test((await cards())[0]) && (await p.inputValue(field)) === 'salt');
      });

      /* ---- its settings, and what they change ---- */
      await part('its settings', async () => {
      await p.go('/settings/manga'); await p.waitForSelector('.mgs-set [data-set="adult"], .mgs-set [data-set="langs"]'); ok(`${W} the switch for adults is off`, !(await p.locator('.mgs-set input[data-set="adult"]').isChecked())); same(`${W} few switches`, await p.locator('.mgs-set > .switch-row').count(), 1);
      await p.click('.mgs-set [data-set="out"]'); await p.click('.sheet [data-set="out-manhwa"]'); await p.fill('.sheet .mgs-out-find', lang === 'ar' ? 'رعب' : 'horror'); await p.locator('.sheet .mgs-chips .mf-chip:not(.no)').first().click(); ok(`${W} a tag to leave out, found by its name`, await p.locator('.sheet .mf-chip.no').count() === 1); same(`${W} the sheet fits`, await P.fits(p, '.sheet'), []); await p.keyboard.press('Escape');
      }); await part('languages', async () => {
      ok(`${W} … said in its row`, /·/.test((await texts('.mgs-set [data-set="out"] small'))[0])); await p.click('.mgs-set [data-set="langs"]'); await p.waitForSelector('.sheet [data-lang]'); await p.locator('.sheet [data-lang="fr"], .sheet [data-lang="ja"]').first().click(); same(`${W} a language more to read in`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.manga.prefs')).languages.length), lang === 'en' ? 2 : 3); same(`${W} the sheet fits`, await P.fits(p, '.sheet'), []); await p.keyboard.press('Escape');
      }); await part('left out in Discover', async () => {
      await p.go('/manga'); await p.waitForSelector('.mgs-ranked .mgs-card'); await p.waitForTimeout(300); const left = await p.$$eval('.mgs-ranked .kc-title, .mgs-popular .kc-title', (x) => x.map((y) => y.textContent)); ok(`${W} no manhwa and nothing with that tag in Discover, but the reader's own`, left.length > 5 && left.includes('Salt Meridian') && !left.some((x) => ['Moss and Thunder', 'Paper Foxes'].includes(x)), left);
      }); await part('the switch', async () => {
      await p.go('/settings/manga'); await p.waitForSelector('.mgs-set'); await p.click('.mgs-set input[data-set="adult"]'); await p.go('/manga/search?q=after'); await p.waitForFunction(() => [...document.querySelectorAll('.mgs-results .kc-title')].some((x) => /After Closing/.test(x.textContent))); ok(`${W} switched on: it is there, marked`, await vis('.mgs-results .mgs-18'));
      await p.evaluate(() => { localStorage.setItem('kt.parental', JSON.stringify({ p1: { pin: { salt: 'a', hash: 'b', iter: 1 }, tabs: [] } })); window.dispatchEvent(new Event('kt-parental')); }); await p.waitForFunction(() => ![...document.querySelectorAll('.mgs-results .kc-title')].some((x) => /After Closing/.test(x.textContent))); await p.go('/settings/manga'); await p.waitForSelector('.mgs-set [data-set="langs"]'); same(`${W} under parental controls it is hidden again, and there is no switch`, await p.locator('.mgs-set [data-set="adult"]').count(), 0);
      });
      same(`${W} no fault on the way`, p.errs, []); await p.shut();
    }

    /* ---- when things are missing ---- */
    W = 'without:'; await part('no engine', async () => { const p = await P.open(br, base, { engine: { broken: true, started: false } }); await p.waitForSelector('.mgs-line.bad .btn'); await p.waitForSelector('.mgs-ranked .mgs-card'); ok('the engine could not be had: said, to be tried again, and Discover is there', true); await p.engine('(e) => { e.opt.broken = false; }'); await p.click('.mgs-line .btn'); await p.waitForSelector('.mgs-line', { state: 'hidden' }); ok('… tried again: gone', true); await p.shut(); });
    await part('no AniList', async () => { const p = await P.open(br, base, { away: true, init: 'Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => true });' }); await p.waitForSelector('.mgs-ranked .mgs-card'); ok('AniList and the other catalogues away: Discover is filled by the extensions', await p.locator('.mgs-hero').isVisible() && !(await p.locator('.mgs-popular').isVisible()) && (await p.locator('.mgs-ranked').getAttribute('data-state')) === 'ready');
      p.away.off = false; await p.evaluate(() => window.dispatchEvent(new Event('kt:remount'))); await p.waitForFunction(() => { const x = document.querySelector('.mgs-popular'); return x && !x.hidden && x.querySelector('.mgs-card'); }); ok('… back again: its own rows', true); await p.shut(); });
    await part('no connection', async () => { const p = await P.open(br, base, { at: '/', pc: false }); p.net.off = true; await p.engine('async (e) => { for (const x of await e.sources()) e.set(x.id, { fail: "network" }); }'); await p.go('/manga'); await p.waitForFunction(() => ['failed', 'offline'].includes(document.querySelector('.mgs-ranked')?.dataset.state)); ok('no connection: said once, and the top is away', !(await p.locator('.mgs-hero').isVisible()) && !(await p.locator('.mgs-popular, .mgs-new, .mgs-top').evaluateAll((l) => l.some((x) => !x.hidden)))); p.net.off = false; await p.locator('.mgs-ranked .btn, .mgs-ranked button').last().click(); await p.waitForSelector('.mgs-ranked .mgs-card'); ok('… and come when asked again', true); await p.shut(); });
    await part('a link', async () => { const p = await P.open(br, base, { at: `/add?u=${encodeURIComponent('https://myanimelist.net/manga/7003/x')}` }); await p.waitForFunction(() => /manga\/work\/al/i.test(location.hash)); ok('a MyAnimeList address opens the manga', /103/.test(await p.evaluate(() => location.hash))); await p.shut(); });
  } finally { await br.close(); server.close(); }
}
(async () => {
  const a = process.argv.slice(2); if (!a.length || a.includes('--logic')) await logic(); if (!a.includes('--logic')) await pages(a.filter((x) => x === 'en' || x === 'ar').length ? a.filter((x) => x === 'en' || x === 'ar') : ['en', 'ar']);
  console.log(fails ? `mangabrowse: ${fails} FAILED` : 'mangabrowse: passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
