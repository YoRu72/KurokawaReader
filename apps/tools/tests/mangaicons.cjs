// The pictures of the extensions (src/manga/iconKept.ts, src/views/manga/extIcon.ts) in the built app over the made-up
// engine: each is asked for once for each version of its extension and drawn from the device from then on — in the list of
// extensions, on a work's page, in the reader, in the history — after a new start and without a connection too. A newer
// version is drawn with the old picture until its own is there. Then the account they have (src/storage/bounds.ts): held
// to its size, and what is looked at stays. `node tests/mangaicons.cjs [en|ar]`. KT_DIST: another build.
const { chromium } = require('playwright'); const path = require('node:path'), esbuild = require('esbuild'); const { serve, open, png } = require('./helpers/browsePage.cjs');
const lang = process.argv[2] === 'ar' ? 'ar' : 'en', ROOT = path.join(__dirname, '..'); let fails = 0; const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const ok = (what, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + what + (c || x === undefined ? '' : `  ${JSON.stringify(x).slice(0, 500)}`)); if (!c) fails++; };
const HOST = 'https://icons.example/', WORK = `/manga/work/${encodeURIComponent('src:101|/m/lantern')}`, READ = WORK.replace('/work/', '/read/') + `/${encodeURIComponent('n:2')}?release=${encodeURIComponent('101|/c/2')}`;
(async () => {
  const web = await serve(), base = `http://127.0.0.1:${web.address().port}/`, br = await chromium.launch(); const asked = []; let size = 48, none = false;
  // (Its addresses are the same in every version, as in a repository; `up`: the version extension 101 has now.)
  const wrap = `(() => { const e = window.__ktMangaEngine, s = e.sources; e.sources = async () => (await s()).map((x) => ({ ...x, icon: '${HOST}' + x.pkg + '.png', version: x.id === '101' ? Number(localStorage.getItem('up') || 3) : x.version })); })();`;
  const p = await open(br, base, { lang, at: '/manga/extensions', init: wrap, cover: (u) => { if (!u.startsWith(HOST)) return undefined; asked.push(u.slice(HOST.length, -4)); return none ? undefined : png(size, size, 5); } });
  const icons = (tile, n = 1) => p.waitForFunction(([t, n]) => [...document.querySelectorAll(`${t} img`)].filter((i) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1').length >= n, [tile, n], { timeout: 8000 }).then(() => true, () => false);
  const most = () => Math.max(0, ...Object.values(asked.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {})));
  const start = async (at) => { await p.go(at); await p.reload(); };
  const list = async (n = 3) => { await p.waitForSelector('.mx-head'); await p.evaluate(() => { for (const b of document.querySelectorAll('.mx-head[aria-expanded="false"]')) b.click(); }); return icons('.mx-extension .mx-face', n); };
  /** The four screens, one after another. */
  const round = async (say) => {
    await p.go('/manga/extensions'); ok(`${say}: the extensions have their pictures`, await list()); await p.go(WORK); ok('… and so has the page of a work', await icons('.mw-face')); await p.waitForSelector('.mw-row');
    await p.go(READ); ok('… the reader', await icons('.mr-face')); await sleep(1500); await p.go('/manga/history'); ok('… and the history', await icons('.mgd-face'));
  };
  await round('the first time'); ok('each was asked for once, whatever was opened', asked.length > 2 && most() === 1, asked); ok('… and none of an extension for adults, which is not listed', !asked.includes('made.up.s107'), asked);
  await sleep(500); asked.length = 0; await start('/manga/extensions'); await round('after a new start'); ok('… and nobody is asked for one again', !asked.length, asked);
  p.net.off = true; await start('/manga/extensions'); await round('without a connection'); p.net.off = false;
  // A newer version: its own picture, once; the old one until then, and when there is none.
  const wide = () => p.evaluate(() => [...document.querySelectorAll('.mx-extension[data-pkg="made.up.s101"] .mx-face img')].map((i) => i.naturalWidth)); await p.evaluate(() => localStorage.setItem('up', '4')); size = 96; asked.length = 0; await start('/manga/extensions'); await list();
  await p.waitForFunction(() => [...document.querySelectorAll('.mx-extension[data-pkg="made.up.s101"] .mx-face img')].some((i) => i.naturalWidth === 96), null, { timeout: 8000 }).catch(() => undefined); await sleep(300); ok('a newer version of the extension brings its new picture', (await wide()).every((w) => w === 96) && (await wide()).length > 0, await wide()); ok('… asked for once, and nobody else\'s', asked.join() === 'made.up.s101', asked);
  asked.length = 0; await start('/manga/extensions'); await list(); ok('… and kept like the first', !asked.length && (await wide()).every((w) => w === 96), [asked, await wide()]);
  await p.evaluate(() => localStorage.setItem('up', '5')); none = true; await start('/manga/extensions'); await list(); await sleep(400); ok('a version whose picture is not there keeps the one before it', (await wide()).join() !== '' && (await wide()).every((w) => w === 96), await wide()); const once = asked.length; await start('/manga/extensions'); await list(); await sleep(400); ok('… and is not asked about again and again', once === 1 && asked.length === 1, asked); ok('no error on the way', !p.errs.length, p.errs); await p.shut();

  // The account: as many as all repositories together have, 12 KB each.
  if (!process.env.KT_DIST) {
    const js = (await esbuild.build({ stdin: { contents: `export { db } from './src/db'; export { bounded } from './src/storage/bounds';`, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'S', logLevel: 'error' })).outputFiles[0].text;
    const c = await br.newContext(), q = await c.newPage(); await q.route(`${base}made.html`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    const page = async (days) => { await q.goto(`${base}made.html`); await q.evaluate((d) => { const n = Date.now.bind(Date); Date.now = () => n() + d * 864e5; }, days); await q.addScriptTag({ content: js }); };
    await page(0); await q.evaluate(async () => { for (let i = 0; i < 300; i++) await S.db.setMeta(`mgi:e${i}`, { v: 1, b: new Blob([new Uint8Array(12_000)]) }); await new Promise((r) => { setTimeout(r, 2600); }); });
    // (The app opened anew each time, and nothing written in it: that they were looked at is known all the same.)
    for (const d of [40, 80]) { await page(d); await q.evaluate(async () => { for (let i = 0; i < 20; i++) await S.db.getMeta(`mgi:e${i}`); await new Promise((r) => { setTimeout(r, 2600); }); }); }
    await page(100); const r = await q.evaluate(async () => { const b = S.bounded('icons')[0]; const has = async (k) => !!(await S.db.getMeta(`mgi:${k}`)); await b.settle(); const old = [await has('e0'), await has('e19'), await has('e200')]; for (let i = 0; i < 1000; i++) await S.db.setMeta(`mgi:n${i}`, { v: 1, b: new Blob([new Uint8Array(12_000)]) }); await b.settle(); return { old, size: await b.size(), first: await has('n0'), last: await has('n999') }; });
    ok('a picture looked at now and then stays, one that nobody saw for 90 days goes', r.old.join() === 'true,true,false', r.old); ok('all together never more than 8 MB, the longest unused gone first', r.size.bytes <= 8 * 1024 * 1024 && r.size.n > 500 && !r.first && r.last, r); await c.close();
  }
  await br.close(); web.close(); console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
