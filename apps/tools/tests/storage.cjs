// Settings → Storage, the caches (web, phone size, made-up entries only): each cache's row with its size, «Clear»
// armed by the first tap and done by the second, «Clear all caches» keeping what is not a cache (a background's files
// waiting to go, the covers chosen for shows, add-on manifests, the icons the user chose for apps); localStorage full: a setting still saved by freeing
// caches (storage/recovery.ts, the settings' own write too), a critical key that cannot fit kept for later; the idle
// pass dropping a cache grown too large; the IndexedDB metadata stamped and trimmed oldest first (storage/metaTrim.ts).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const A = path.join(DIST, 'assets');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const chunk = (name) => { const f = fs.readdirSync(A).find((x) => new RegExp(`^chunk-${name}-[A-Z0-9]+\\.js$`).test(x)); if (!f) throw new Error(`no chunk ${name}: build first`); return `/assets/${f}`; };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`;
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); });
  await p.goto(base + '#/'); await p.waitForSelector('.downloads-view');
  const M = { rec: chunk('recovery'), trim: chunk('metaTrim'), db: chunk('db') };
  // Made-up caches: in localStorage and in the metadata store (stamped and from before stamps).
  await p.evaluate(async () => {
    const put = (k, n) => localStorage.setItem(k, JSON.stringify({ at: Date.now(), v: 'x'.repeat(n) }));
    put('kt.anime.art', 4000); put('kt.tv.art', 3000); put('kt.cache.malToAl', 2000); put('kt.fontNet.cache', 1500); put('kt.cache.animeIdx', 500);
    localStorage.setItem('kt.cache.bgTrash', '["bg1"]'); localStorage.setItem('kt.cache.animeCovers', '{"7":{"w":1}}');
    const d = await new Promise((res, rej) => { const r = indexedDB.open('kurokawa-tools', 1); r.onupgradeneeded = () => { const x = r.result; for (const s of ['meta', 'files']) if (!x.objectStoreNames.contains(s)) x.createObjectStore(s); if (!x.objectStoreNames.contains('history')) x.createObjectStore('history', { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res) => { const t = d.transaction('meta', 'readwrite'); const s = t.objectStore('meta');
      s.put({ __ktAt: Date.now(), v: { at: 1, v: { title: 'Made-up Show' } } }, 'alm:1');
      s.put({ __ktAt: Date.now(), v: new Uint8Array(5000) }, 'capture:thumb2:a'); s.put(new Uint8Array(3000), 'capture:thumb2:b');
      s.put({ at: 1, texts: ['Hello there', 'General words'] }, 'subtr:k1:ar'); s.put({ k1: ['ar'] }, 'subtr:index');
      s.put({ id: 'made-up', name: 'Made-up add-on' }, 'addon-manifest:made-up'); s.put('data:image/png;base64,AAAA', 'appicon:org.madeup.app');
      t.oncomplete = res; });
    d.close();
  });
  await p.goto(base + '#/settings/storage'); await p.waitForSelector('.st-cache-row[data-cache="art"]', { timeout: 15000 });
  ok('every row stands there at once; its size follows', (await p.$$eval('.st-cache-row[data-cache]', (es) => es.length)) >= 6); await p.waitForFunction(() => [...document.querySelectorAll('.st-cache-row[data-cache] small, .st-appdata b')].every((e) => e.textContent !== '…'), null, { timeout: 15000 });
  const rows = await p.$$eval('.st-cache-row[data-cache]', (es) => es.map((e) => [e.dataset.cache, e.querySelector('small').textContent, e.querySelector('button').disabled]));
  console.log(JSON.stringify(rows));
  const row = (id) => rows.find((r) => r[0] === id);
  ok('rows on the web: lists, art, thumbs, subtitles, fonts', ['lists', 'art', 'thumbs', 'subtr', 'fonts'].every((id) => row(id)));
  ok('art counts localStorage and alm: entries', /KB/.test(row('art')[1]) && /4 items/.test(row('art')[1]), row('art'));
  ok('thumbnails: both, stamped or not', /2 items/.test(row('thumbs')[1]), row('thumbs'));
  ok('translated subtitles: the index not counted as one', /KB|B/.test(row('subtr')[1]) && !/items/.test(row('subtr')[1]), row('subtr'));
  ok('no seek previews row on the web', !row('previews'));
  ok('app data line from the estimate', await p.$eval('.st-appdata', (e) => /of/.test(e.textContent)).catch(() => false));
  ok('tap targets at least 48 px', await p.$$eval('.st-clear', (bs) => bs.every((b) => b.getBoundingClientRect().height >= 48)));
  // «Clear»: the first tap arms, the second clears.
  const art = '.st-cache-row[data-cache="art"] .st-clear';
  await p.tap(art);
  ok('first tap arms', await p.$eval(art, (b) => b.classList.contains('armed') && /again/.test(b.textContent)));
  ok('nothing cleared yet', await p.evaluate(() => !!localStorage.getItem('kt.anime.art')));
  await p.tap(art); await p.waitForFunction(() => !localStorage.getItem('kt.anime.art'));
  await p.waitForSelector('.toast'); ok('a toast says what was freed', /freed/.test(await p.$eval('.toast', (e) => e.textContent)));
  const after = await p.evaluate(async (m) => { const { db } = await import(m); return { alm: await db.getMeta('alm:1'), sub: await db.getMeta('subtr:k1:ar'), tv: localStorage.getItem('kt.tv.art'), fonts: localStorage.getItem('kt.fontNet.cache') }; }, M.db);
  ok('art cleared: its localStorage keys and alm: entries', !after.tv && after.alm === undefined, after);
  ok('other caches kept', !!after.fonts && after.sub && after.sub.texts.length === 2);
  // «Clear all caches».
  await p.waitForSelector('.st-clear-all:not([disabled])'); await p.tap('.st-clear-all'); await p.tap('.st-clear-all');
  await p.waitForFunction(() => !localStorage.getItem('kt.fontNet.cache'));
  await p.waitForFunction(() => document.querySelector('.st-cache-row[data-cache="thumbs"] small')?.textContent === 'Empty', null, { timeout: 5000 }).catch(() => undefined);
  const all = await p.evaluate(async (m) => { const { db } = await import(m); return { idx: localStorage.getItem('kt.cache.animeIdx'), trash: localStorage.getItem('kt.cache.bgTrash'), covers: localStorage.getItem('kt.cache.animeCovers'), thumb: await db.getMeta('capture:thumb2:b'), sub: await db.getMeta('subtr:k1:ar'), subIx: await db.getMeta('subtr:index'), addon: await db.getMeta('addon-manifest:made-up'), icon: await db.getMeta('appicon:org.madeup.app') }; }, M.db);
  ok('all caches cleared', !all.idx && all.thumb === undefined && all.sub === undefined && all.subIx === undefined, all);
  ok('not caches: kept', all.trash === '["bg1"]' && !!all.covers && all.addon?.name === 'Made-up add-on' && all.icon === 'data:image/png;base64,AAAA', all);
  ok('rows redrawn empty', (await p.$eval('.st-cache-row[data-cache="thumbs"] small', (e) => e.textContent)) === 'Empty');

  // The metadata store: stamped on write, read back as given, trimmed oldest first, manifests never.
  const meta = await p.evaluate(async ([mdb, mt]) => {
    const { db, openMeta } = await import(mdb); const { trimMeta } = await import(mt);
    await db.setMeta('capture:thumb2:z', new Uint8Array([1, 2, 3])); await db.setMeta('addon-version:x', '1.0'); await db.setMeta('appicon:org.madeup.two', 'data:image/png;base64,BBBB');
    const d = await openMeta(); const raw = (k) => new Promise((res) => { const q = d.transaction('meta', 'readonly').objectStore('meta').get(k); q.onsuccess = () => res(q.result); });
    const z = await raw('capture:thumb2:z'); const v = await raw('addon-version:x'); const ic = await raw('appicon:org.madeup.two'); const back = await db.getMeta('capture:thumb2:z');
    await new Promise((res) => { const t = d.transaction('meta', 'readwrite'); const s = t.objectStore('meta'); for (let i = 0; i < 25; i++) s.put({ __ktAt: 1000 + i, v: { at: i, v: i } }, `alm:${100 + i}`); s.put({ k: 1 }, 'subtr:index'); t.oncomplete = res; });
    const removed = await trimMeta(10, 20); const left = []; for (let i = 0; i < 25; i++) if (await db.getMeta(`alm:${100 + i}`)) left.push(100 + i);
    const none = await trimMeta(10, 20);
    return { stamped: typeof z.__ktAt === 'number' && z.v instanceof Uint8Array, plain: v === '1.0' && ic === 'data:image/png;base64,BBBB', back: back instanceof Uint8Array && back.length === 3, removed, left, none, ix: !!(await db.getMeta('subtr:index')), ver: await db.getMeta('addon-version:x') };
  }, [M.db, M.trim]);
  console.log(JSON.stringify(meta));
  ok('stamped on write, others as they are', meta.stamped && meta.plain);
  ok('read back as written', meta.back);
  ok('trim: past the cap, oldest go to the keep count', meta.removed === 16 && meta.left.length === 9 && meta.left[0] === 116, meta);
  ok('trim: under the cap, nothing', meta.none === 0);
  ok('indexes and versions never trimmed', meta.ix && meta.ver === '1.0');

  // localStorage full: caches freed so the write fits; a key that never fits kept for later.
  const quota = await p.evaluate(async (m) => {
    const r = await import(m); const big = 'y'.repeat(500000); let i = 0;
    try { for (; i < 200; i++) localStorage.setItem(`kt.cache.fill${i}`, big); } catch (e) { if (!r.isQuotaError(e)) return { err: String(e) }; }
    const filled = i; let direct = true; try { localStorage.setItem('kt.made.up', 'z'.repeat(800000)); } catch { direct = false; }
    const okWrite = r.setItemWithRecovery('kt.made.up', 'z'.repeat(800000));
    const freedSome = Array.from({ length: filled }, (_, j) => localStorage.getItem(`kt.cache.fill${j}`)).filter((x) => x === null).length;
    const huge = r.persistCritical('kt.made.huge', 'w'.repeat(12000000));
    const prunable = ['kt.cache.x', 'kt.anime.art', 'kt.tv.art', 'kt.fontNet.cache'].every(r.isPrunable) && !['kt.cache.bgTrash', 'kt.cache.animeCovers', 'kt.settings', 'kt.anilist.token', 'kt.tv.discover'].some(r.isPrunable);
    return { filled, direct, okWrite, stored: localStorage.getItem('kt.made.up')?.length, freedSome, kept: localStorage.getItem('kt.cache.bgTrash'), huge, pending: r.pendingCritical(), prunable };
  }, M.rec);
  console.log(JSON.stringify(quota));
  ok('the store was really full', quota.filled > 0 && quota.direct === false, quota);
  ok('the write fits after freeing caches', quota.okWrite && quota.stored === 800000 && quota.freedSome >= 1 && quota.freedSome < quota.filled, quota);
  ok('not a cache: never freed', quota.kept === '["bg1"]');
  ok('a key that cannot fit: false, kept to retry', quota.huge === false && quota.pending === 1);
  ok('which keys are caches', quota.prunable);
  // The settings' own write when full: a switch still saved.
  await p.evaluate(() => { const big = 'y'.repeat(400000); try { for (let i = 0; i < 200; i++) localStorage.setItem(`kt.cache.more${i}`, big); } catch { /* full */ } });
  await p.goto(base + '#/settings'); const sw = p.locator('label.switch-row', { hasText: 'Swipe between tabs' }).locator('input');
  await sw.waitFor({ state: 'attached', timeout: 15000 }).catch(() => undefined);
  if (await sw.count()) {
    const was = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings') ?? '{}').swipeTabs);
    await sw.evaluate((e) => e.click());
    await p.waitForFunction((w) => JSON.parse(localStorage.getItem('kt.settings') ?? '{}').swipeTabs !== w, was, { timeout: 5000 }).then(() => ok('a setting saved while the store is full', true)).catch(() => ok('a setting saved while the store is full', false, was));
  } else ok('swipe switch found', false);

  // The idle pass: a cache grown too large dropped, small ones kept.
  const idle = await p.evaluate(async (m) => {
    for (let i = 0; i < localStorage.length;) { const k = localStorage.key(i); if (k && /^kt\.(cache\.(fill|more)|made\.)/.test(k)) localStorage.removeItem(k); else i++; }
    localStorage.setItem('kt.tv.art', 'q'.repeat(300000)); localStorage.setItem('kt.anime.art', '{"at":1,"v":{}}');
    const r = await (await import(m)).proactiveStorageCleanup(); return { r, tv: localStorage.getItem('kt.tv.art'), anime: localStorage.getItem('kt.anime.art') };
  }, M.rec);
  ok('idle pass: the oversized cache dropped, the small kept', idle.tv === null && !!idle.anime && idle.r.pruned >= 1, idle);

  ok('no page errors', errs.length === 0, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
