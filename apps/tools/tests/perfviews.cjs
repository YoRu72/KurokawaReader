// node tests/perfviews.cjs: the app's busiest screens under made-up loads, at phone size (CPU slowed 4×, the phone's
// plugin faked) and at PC size (the desktop bridge faked) — the Downloads list with 2,000 rows (opened, scrolled to the
// end, one row progressing under pushes of the whole list), Files with a folder of 5,000 (opened, scrolled to the end,
// all selected, the thumbnails asked for), Videos with 1,000 (phone; the computer has no video index), Settings
// (opened, a search typed), and every tab opened and left 20 times (the heap and the page's nodes after).
// And two counts of work that nobody sees: the Downloads list drawn while another tab is in front (never; the news is
// there on coming back), and how much of a long list is styled anew when one thing is put into it (a rule such as
// `x > * + *` anywhere in the styles makes that the whole list, on every screen).
// One thing put in, with a sheet open: into the page, into <body>, into the sheet — how many elements are styled anew
// (a rule such as `body:has(.sheet) …` or `.view:has(…) …` makes that the whole app); and the classes that stand in for
// such rules (ui/over.ts and the like) say at every frame what is really there.
// The place: Downloads left somewhere down the list and come back to through every tab, lists of every length, grouped
// or not, with and without news meanwhile: the same download stands at the same height. And the download at the top of the
// screen finished meanwhile, so that it stands far off (another group, another place in the order): the others stand still.
// Budgets are table-driven: counted work (rows in the page, rows touched, thumbnails asked, nodes, heap growth) and
// generous time limits, so a slow machine does not flake. KT_DIST=<another dist>: measure only (the «before»).
// KT_ONLY=<case name part>: those cases only. Stand-ins only, no network.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const BEFORE = !!process.env.KT_DIST;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };

// (The budgets: [phone, pc] for each measure; null = not measured there. Times in ms, generous — the counts carry the test.)
const BUDGET = {
  'downloads 2,000': { openMs: [4000, 2000], rows: [150, 150], scrollMaxFrameMs: [400, 200], scrollEndRows: [150, 150], pushMs: [40, 15], touched: [5, 5], drawnBehind: [0, 0] },
  'downloads 2,000 in groups': { rows: [150, 150], mostRows: [150, 150], unseen: [0, 0] },
  'files 5,000': { openMs: [4000, 2000], rows: [400, 400], scrollEndNodes: [8000, 8000], scrollMaxFrameMs: [600, 300], selectAllMs: [1500, 600], thumbsAtOpen: [120, 120], restyledShare: [0.5, 0.5] },
  'videos 1,000': { openMs: [4000, null], rows: [400, null], scrollMaxFrameMs: [600, null], thumbsAtOpen: [80, null] },
  'settings': { openMs: [3000, 1500], keyMs: [250, 80] },
  'one thing put in': { inPage: [350, 350], inBody: [10, 10], inSheet: [20, 20], wrongFrames: [0, 0] },
  'the place': { moved: [0, 0] },
  'the place, some finished': { moved: [0, 0] },
  'tabs ×20': { heapGrowMB: [6, 6], nodesGrow: [300, 300] },
};

const STAND_IN = ({ kind, nTasks, nFiles, nVideos }) => {
  localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files', 'player', 'anime', 'tv', 'subtitles'], autoUpdateCheck: false }));
  const now = 1760000000000; const W = (window.__perf = { thumbs: 0, calls: 0, push: null });
  const ts = []; for (let i = 0; i < nTasks; i++) ts.push({ id: 't' + i, kind: 'http', name: `made-up-${String(i).padStart(4, '0')}.${i % 10 === 0 ? 'mkv' : 'bin'}`, source: { url: `https://example.test/${i}` }, dir: '/d', state: i < 5 ? 'downloading' : i % 50 === 0 ? 'failed' : 'done', done: i < 5 ? 1e6 * i : 5e6, total: 5e6, downSpeed: i < 5 ? 1e5 : 0, upSpeed: 0, files: [], addedAt: now - i * 1000, error: i % 50 === 0 && i >= 5 ? 'HTTP 404' : undefined });
  window.__tasks = ts; const cbs = new Set(); W.push = (x) => { for (const cb of cbs) cb(x); };
  const ext = ['jpg', 'mp4', 'txt', 'mkv', 'png', 'pdf', 'zip', 'mp3'];
  const big = []; for (let i = 0; i < nFiles; i++) big.push({ name: `file-${String(i).padStart(5, '0')}.${ext[i % ext.length]}`, dir: i < 20, size: 1000 + i * 37, mtime: now - i * 60000 });
  const entries = (dir) => big.map((e) => ({ ...e, name: e.dir ? `folder-${e.name.slice(5, 10)}` : e.name, path: `${dir}/${e.dir ? `folder-${e.name.slice(5, 10)}` : e.name}`, ext: e.dir ? undefined : e.name.split('.').pop(), count: e.dir ? 3 : undefined }));
  const vids = []; for (let i = 0; i < nVideos; i++) vids.push({ id: i + 1, path: `/sdcard/DCIM/Camera/clip-${i}.mp4`, name: `clip-${i}.mp4`, folder: 'Camera', duration: 60000 + i * 1000, size: 1e7 + i, width: 1920, height: 1080, mtime: now / 1000 - i });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (kind === 'pc') {
    window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => ts, onTasks: (cb) => { cbs.add(cb); cb(ts); return () => cbs.delete(cb); }, defaultDir: async () => '/d',
      listDir: async (p) => { W.calls++; await wait(30); return { entries: entries(p).map(({ name, path, dir, size, mtime }) => ({ name, path, dir, size, mtime })) }; },
      fileUrl: async () => { W.thumbs++; await wait(40); return null; } }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
  } else {
    const ls = {};
    const api = {
      addListener: async (ev, fn) => { (ls[ev] = ls[ev] || []).push(fn); if (ev === 'tasksChanged') cbs.add((x) => fn({ tasks: x })); return { remove() { ls[ev] = (ls[ev] || []).filter((f) => f !== fn); } }; },
      list: async () => ({ tasks: ts }),
      filesRoots: async () => ({ allFiles: true, roots: [{ kind: 'phone', path: '/storage/emulated/0', name: 'Phone', readable: true, free: 12e9, total: 64e9 }] }),
      filesList: async ({ path }) => { W.calls++; await wait(30); return { exists: true, entries: entries(path) }; },
      filesThumb: async () => { W.thumbs++; await wait(40); return { url: null }; }, filesAccess: async () => ({ all: true }), filesCollection: async () => ({ entries: [] }),
      mediaAccess: async () => ({ granted: true }), mediaVideos: async () => { await wait(30); return { videos: vids }; }, videoThumb: async () => { W.thumbs++; await wait(40); return { url: null }; },
    };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }
};

(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const open = async (kind, data) => {
    const ctx = await br.newContext(kind === 'phone' ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const cdp = await ctx.newCDPSession(p); await cdp.send('Performance.enable');
    if (kind === 'phone') await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await p.addInitScript(STAND_IN, { kind, nTasks: 0, nFiles: 0, nVideos: 0, ...data });
    // (How many elements the engine styled anew between the marks «from» and «to» that f makes.)
    const styled = async (f) => { const evs = []; const got = (d) => evs.push(...d.value); cdp.on('Tracing.dataCollected', got); await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'blink.user_timing'] } }); await f(); const end = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await end; cdp.off('Tracing.dataCollected', got);
      const at = (n) => evs.find((e) => e.name === n)?.ts ?? NaN, from = at('from'), to = at('to'); return evs.reduce((n, e) => n + (e.name === 'UpdateLayoutTree' && e.ts >= from && e.ts <= to ? e.args?.elementCount ?? 0 : 0), from < to ? 0 : NaN); };
    const metric = async (n) => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === n).value;
    const heapMB = async () => { await cdp.send('HeapProfiler.collectGarbage').catch(() => undefined); return (await metric('JSHeapUsedSize')) / 1048576; };
    // (KT_PROFILE=1: the functions that took the most time in the case, printed when it ends.)
    if (process.env.KT_PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); const close = ctx.close.bind(ctx); ctx.close = async () => { const { profile } = await cdp.send('Profiler.stop'); const self = new Map(); const dt = (profile.endTime - profile.startTime) / 1000 / Math.max(1, profile.samples.length); for (const n of profile.nodes) { const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`; self.set(k, (self.get(k) || 0) + n.hitCount * dt); } console.log('   top self time (ms):', [...self].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${v.toFixed(0)} ${k}`).join('\n     ')); return close(); }; }
    return { ctx, p, errs, metric, heapMB, styled };
  };
  // (Opening a place: from the hash set till its rows are on screen, a frame drawn after.)
  const goTo = (p, hash, sel, n) => p.evaluate(async ({ hash, sel, n }) => { const t0 = performance.now(); location.hash = hash; await new Promise((res) => { const tick = () => (document.querySelectorAll(sel).length >= n ? requestAnimationFrame(() => res()) : setTimeout(tick, 5)); tick(); }); return performance.now() - t0; }, { hash, sel, n });
  // (Scrolled to the end a screen at a time, a frame each, till it no longer moves: the longest frame, the time.)
  const scrollEnd = (p) => p.evaluate(async () => {
    const pick = () => { const c = [...document.querySelectorAll('#app .files-view .files-body, #app .view .body, #app .view, #app .files-list, #app [class*=list]')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)); return c.sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || document.scrollingElement; };
    const frame = () => new Promise((r) => { const t = setTimeout(r, 1000); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
    let max = 0; let last = performance.now(); const t0 = last; let still = 0; let steps = 0;
    let el = pick(); while (still < 6 && steps < 200) { if (still === 3) el = pick(); const before = el.scrollTop; el.scrollTop = before + el.clientHeight * 2; await frame(); const now = performance.now(); max = Math.max(max, now - last); steps++; still = Math.abs(el.scrollTop - before) < 1 ? still + 1 : 0; (window.__trace ??= []).push([el.className || el.tagName, before, el.scrollTop, el.scrollHeight]); if (still) await new Promise((r) => setTimeout(r, 150)); last = performance.now(); }
    if (window.__trace && location.search.includes("trace")) console.log(JSON.stringify(window.__trace)); return { maxFrame: max, ms: performance.now() - t0, steps, trace: JSON.stringify(window.__trace.slice(-8)) };
  });
  const R = {}; const only = process.env.KT_ONLY;
  const want = (n) => !only || n.includes(only);
  const put = (name, kind, r) => { (R[name] ??= {})[kind] = r; console.log(`${name} · ${kind}: ${Object.entries(r).filter(([k]) => k !== 'errs').map(([k, v]) => `${k} ${typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(1)) : v}`).join(' · ')}`); };

  for (const kind of ['phone', 'pc'].filter((k) => !process.env.KT_KIND || k === process.env.KT_KIND)) {
    if (want('downloads')) {
      const { ctx, p, errs } = await open(kind, { nTasks: 2000 });
      // (A phone's start is always Downloads: left for the settings, and forgotten, so that its opening is a first one.)
      await p.goto(base + '#/'); await p.waitForSelector('.task-card'); await p.waitForTimeout(500); await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.settings-search'); await p.evaluate(() => window.dispatchEvent(new Event('kt:forget')));
      const openMs = await goTo(p, '#/', '.task-card', 10); await p.waitForTimeout(500);
      const rows = await p.$$eval('.task-card', (x) => x.length);
      const sc = await scrollEnd(p); const endRows = await p.$$eval('.task-card', (x) => x.length); const last = await p.$$eval('.task-card', (x) => x.some((c) => c.dataset.id === 't1999'));
      await p.evaluate(() => { const el = document.querySelector('#app .view .body') || document.scrollingElement; el.scrollTop = 0; window.scrollTo(0, 0); }); await p.waitForTimeout(300);
      // (A push of the whole list, the 5 under way moved on: the time its handler and the layout it forces take; the rows it touched.)
      const push = await p.evaluate(async () => {
        const list = document.querySelector('.task-list'); let touched = new Set(); const mo = new MutationObserver((ms) => { for (const m of ms) { const c = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest?.('.task-card'); if (c) touched.add(c.dataset.id); } }); mo.observe(list, { subtree: true, childList: true, characterData: true, attributes: true });
        const times = []; let most = 0;
        for (let k = 0; k < 30; k++) { const next = window.__tasks.map((x, i) => (i < 5 ? { ...x, done: Math.min(x.total, x.done + 30000 * (k + 1)), downSpeed: 1e5 + k * 10 + i } : x)); touched = new Set(); const t0 = performance.now(); window.__perf.push(next); void document.body.offsetHeight; times.push(performance.now() - t0); await new Promise((r) => setTimeout(r, 300)); mo.takeRecords(); if (k > 3) most = Math.max(most, touched.size); }
        mo.disconnect(); times.sort((a, b) => a - b); return { median: times[15], touched: most };
      });
      // (Another tab in front: pushes go on and the list put away is left alone; given back, it has the news.)
      const behind = await p.evaluate(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const list = document.querySelector('.task-list'); location.hash = '#/settings'; for (let i = 0; i < 100 && list.isConnected; i++) await wait(50); await wait(400);
        let n = 0; const mo = new MutationObserver((ms) => { n += ms.length; }); mo.observe(list, { subtree: true, childList: true, characterData: true, attributes: true });
        for (let k = 0; k < 5; k++) { window.__perf.push(window.__tasks.map((x, i) => (i === 1 ? { ...x, name: 'renamed-behind.bin' } : x))); await wait(300); } mo.disconnect(); const away = !list.isConnected;
        location.hash = '#/'; for (let i = 0; i < 100 && !document.querySelector('.task-list .task-card'); i++) await wait(50); await wait(500); return { away, n, news: /renamed-behind/.test(document.querySelector('.task-list').textContent) };
      });
      put('downloads 2,000', kind, { drawnBehind: behind.away ? behind.n : -1, newsOnReturn: behind.news ? 1 : 0, openMs, rows, scrollMaxFrameMs: sc.maxFrame, scrollMs: sc.ms, scrollEndRows: endRows, lastRowReached: last ? 1 : 0, pushMs: push.median, touched: push.touched, errs: errs.length });
      await ctx.close();
    }
    if (want('downloads')) {
      // (In groups: come back to from the settings, then read down a screen at a time — every row and heading comes by.)
      const { ctx, p, errs } = await open(kind, { nTasks: 2000 }); p.setDefaultTimeout(120000);
      await p.addInitScript(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.dl = { group: 'state' }; localStorage.setItem('kt.settings', JSON.stringify(s)); });
      await p.goto(base + '#/'); await p.waitForSelector('.task-group'); await p.waitForTimeout(500); await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForFunction(() => !document.querySelector('.task-card'));
      await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.task-card'); await p.waitForTimeout(500); const rows = await p.$$eval('.task-card', (x) => x.length);
      const r = await p.evaluate(async () => {
        const f = () => new Promise((r) => { const t = setTimeout(r, 1000); requestAnimationFrame(() => { clearTimeout(t); r(); }); }); const b = document.querySelector('.downloads-view .body'); const el = b.scrollHeight > b.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(b).overflowY) ? b : document.scrollingElement;
        const seen = new Set(), heads = new Set(); let most = 0, still = 0;
        while (still < 3) { for (const c of document.querySelectorAll('.task-list > *')) { const q = c.getBoundingClientRect(); if (q.bottom > 0 && q.top < innerHeight) { if (c.dataset.id) seen.add(c.dataset.id); else if (c.matches('.task-group')) heads.add(c.textContent); } } most = Math.max(most, document.querySelectorAll('.task-card').length); const y = el.scrollTop; el.scrollTop = y + el.clientHeight * 0.8; await f(); await f(); still = Math.abs(el.scrollTop - y) < 1 ? still + 1 : 0; }
        return { most, unseen: 2000 - seen.size + (3 - heads.size) };
      });
      put('downloads 2,000 in groups', kind, { rows, mostRows: r.most, unseen: r.unseen, errs: errs.length }); await ctx.close();
    }
    if (want('files')) {
      const { ctx, p, errs, styled } = await open(kind, { nFiles: 5000 });
      await p.goto(base + '#/'); await p.waitForSelector('.downloads-view'); await p.waitForTimeout(600);
      const dir = kind === 'pc' ? '/home/me/Big' : '/storage/emulated/0/Big';
      await p.evaluate(() => { window.__perf.thumbs = 0; });
      const openMs = await goTo(p, '#/files?p=' + encodeURIComponent(dir), '.files-view .files-row', 20); await p.waitForTimeout(800);
      const rows = await p.$$eval('.files-view .files-row', (x) => x.length); const thumbsAtOpen = await p.evaluate(() => window.__perf.thumbs);
      const nodes = await p.evaluate(() => document.querySelector('.files-list').getElementsByTagName('*').length);
      const again = await styled(() => p.evaluate(() => { void document.body.offsetHeight; const l = document.querySelector('.files-list'), x = document.createElement('div'); x.className = 'files-chunk'; performance.mark('from'); l.insertBefore(x, l.lastElementChild); void document.body.offsetHeight; performance.mark('to'); x.remove(); }));
      const sc = await scrollEnd(p); await p.waitForTimeout(300);
      const endNodes = await p.evaluate(() => document.getElementsByTagName('*').length); const thumbsAfterScroll = await p.evaluate(() => window.__perf.thumbs);
      const lastRow = await p.$$eval('.files-view .files-row', (x) => x.some((e) => /file-04999/.test(e.textContent)));
      // (All selected: by the keyboard on a computer, from the selection's own menu on a phone — the time till the bar says 4,980.)
      const selectAllMs = await p.evaluate(async (kind) => {
        const y0 = Math.max(window.scrollY, document.querySelector('#app .view .body')?.scrollTop || 0, document.querySelector('.files-view .files-body')?.scrollTop || 0); const t0 = performance.now(); const two = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (kind === 'pc') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
        else { document.querySelector('.files-view .files-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await two(); [...document.querySelectorAll('.files-view button')].find((b) => b.getAttribute('aria-label') === 'Select all')?.click(); }
        await two();
        const y1 = Math.max(window.scrollY, document.querySelector('#app .view .body')?.scrollTop || 0, document.querySelector('.files-view .files-body')?.scrollTop || 0);
        return { kept: Math.abs(y1 - y0) < 50 && y0 > 1000 ? 1 : 0, ms: performance.now() - t0, sel: document.querySelectorAll('.files-view .files-row.picked').length, bar: (document.querySelector('.files-view .files-selcount')?.textContent || '') };
      }, kind);
      put('files 5,000', kind, { openMs, rows, listNodes: nodes, restyledShare: again / nodes, thumbsAtOpen, scrollMaxFrameMs: sc.maxFrame, scrollMs: sc.ms, scrollSteps: sc.steps, scrollEndNodes: endNodes, thumbsAfterScroll, ...(process.env.KT_TRACE ? { trace: sc.trace } : {}), lastRowReached: lastRow ? 1 : 0, selectAllMs: selectAllMs.ms, selectKeptScroll: selectAllMs.kept, selectedShown: selectAllMs.sel, selCount: Number((selectAllMs.bar.match(/[\d,]+/) || ['0'])[0].replace(/,/g, '')), errs: errs.length });
      if (process.env.KT_DETAIL) console.log('   select bar:', selectAllMs.bar);
      await ctx.close();
    }
    if (want('videos') && kind === 'phone') {
      const { ctx, p, errs } = await open(kind, { nVideos: 1000 });
      await p.goto(base + '#/'); await p.waitForSelector('.downloads-view');
      const openMs = await goTo(p, '#/videos?tab=phone&folder=Camera', '.videos-view .video-row', 5); await p.waitForTimeout(800);
      const rows = await p.evaluate(() => document.querySelectorAll('.videos-view .video-row').length); const thumbsAtOpen = await p.evaluate(() => window.__perf.thumbs);
      const sc = await scrollEnd(p); const endNodes = await p.evaluate(() => document.getElementsByTagName('*').length);
      put('videos 1,000', kind, { openMs, rows, thumbsAtOpen, scrollMaxFrameMs: sc.maxFrame, scrollMs: sc.ms, scrollEndNodes: endNodes, thumbsAfterScroll: await p.evaluate(() => window.__perf.thumbs), errs: errs.length });
      await ctx.close();
    }
    if (want('settings')) {
      const { ctx, p, errs } = await open(kind, {});
      await p.goto(base + '#/'); await p.waitForSelector('.downloads-view'); await p.waitForTimeout(500);
      const openMs = await goTo(p, '#/settings', '.settings-view .settings-search', 1); await p.waitForTimeout(400);
      // (A search typed a letter at a time: each letter's handler and the layout it forces.)
      const keys = await p.evaluate(async () => { const s = document.querySelector('.settings-search'); const out = []; for (const ch of 'download folder') { const t0 = performance.now(); s.value += ch; s.dispatchEvent(new Event('input', { bubbles: true })); void document.body.offsetHeight; out.push(performance.now() - t0); await new Promise((r) => setTimeout(r, 30)); } out.sort((a, b) => a - b); return { median: out[Math.floor(out.length / 2)], max: out[out.length - 1] }; });
      put('settings', kind, { openMs, keyMs: keys.median, keyMaxMs: keys.max, errs: errs.length });
      await ctx.close();
    }
    if (want('one thing')) {
      const { ctx, p, errs, styled } = await open(kind, { nTasks: 120, nFiles: 200 });
      await p.addInitScript(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.playerWith = 'app'; if (sessionStorage.getItem('grouped')) s.dl = { group: 'state' }; localStorage.setItem('kt.settings', JSON.stringify(s)); });
      await p.goto(base + '#/'); await p.waitForSelector('.task-card'); await p.waitForTimeout(1200);
      const put1 = (where) => styled(() => p.evaluate((where) => { const at = document.querySelector(where), x = document.createElement('div'); x.className = 'probe'; void document.body.offsetHeight; performance.mark('from'); at.insertBefore(x, at.lastElementChild); void document.body.offsetHeight; performance.mark('to'); x.remove(); void document.body.offsetHeight; }, where));
      // (What the classes say against what `:has()` finds, looked at on every frame from here on.)
      await p.evaluate(() => {
        window.__wrong = []; const has = (s) => !!document.querySelector(s), b = document.body;
        const look = () => {
          const player = has('body > .kt-player'), full = has('body > .kt-player:not(.kt-mini)'), gp = has('body > .kt-player.kt-gp'), sheet = has('body > .sheet'); const bad = [];
          if (b.classList.contains('has-sheet') !== sheet) bad.push('has-sheet'); if (b.classList.contains('has-chooser') !== has('.prof-chooser')) bad.push('has-chooser');
          for (const e of document.querySelectorAll('body > .sheet, body > .sheet-scrim')) if (e.classList.contains('on-player') !== player || e.classList.contains('on-full') !== full || e.classList.contains('on-gp') !== gp) bad.push('on-player');
          for (const e of document.querySelectorAll('body > .kt-player')) if (e.classList.contains('under-sheet') !== sheet) bad.push('under-sheet');
          const dl = document.querySelector('.downloads-view .body'); if (dl && (dl.classList.contains('dl-none') !== !dl.querySelector('.task-card') || dl.classList.contains('dl-grouped') !== !!dl.querySelector('.task-group'))) bad.push('downloads');
          for (const v of document.querySelectorAll('.view')) if (v.classList.contains('dc-home') !== !!v.querySelector(':scope > .body.dc-page')) bad.push('dc-home');
          if (bad.length) window.__wrong.push([location.hash, ...bad]); requestAnimationFrame(look);
        }; requestAnimationFrame(look);
      });
      const sheets = () => p.evaluate(() => document.querySelectorAll('body > .sheet').length), shut = async () => { await p.evaluate(() => { for (const s of document.querySelectorAll('body > .sheet-scrim')) s.click(); }); await p.waitForFunction(() => !document.querySelector('body > .sheet')); await p.waitForTimeout(200); };
      const r = { inPage: 0, inBody: 0, inSheet: 0 }, seen = {};
      for (const [hash, where] of [['#/', '.task-list'], ['#/files?p=' + encodeURIComponent(kind === 'pc' ? '/home/me/Big' : '/storage/emulated/0/Big'), '.files-list'], ['#/settings', '.settings-view .body'], ['#/anime', '.view .body']]) {
        await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForSelector(where, { state: 'attached' }); await p.waitForTimeout(1200);
        // (Downloads: its own options, by its button. Elsewhere a sheet of the same shape: which sheet it is does not matter.)
        if (hash === '#/') { await p.click('.downloads-view .opt-badge'); await p.waitForSelector('body > .sheet'); await p.waitForTimeout(500); }
        else await p.evaluate(() => { const d = (c, ...k) => { const e = document.createElement('div'); e.className = c; e.dataset.probe = '1'; e.append(...k); return e; }; document.body.append(d('scrim sheet-scrim'), d('sheet', d('sheet-head', document.createElement('h3')), d('sheet-body', d('dest-row'), d('dest-row')))); document.body.classList.add('has-sheet'); });
        const n = [await put1(where), await put1('body'), await put1('.sheet-body')]; seen[hash.slice(0, 9)] = [...n, await p.evaluate(() => document.body.getElementsByTagName('*').length)]; ['inPage', 'inBody', 'inSheet'].forEach((k, i) => { r[k] = Math.max(r[k], n[i]); });
        if (hash === '#/') await shut(); else await p.evaluate(() => { document.querySelectorAll('body > [data-probe]').forEach((x) => x.remove()); document.body.classList.remove('has-sheet'); });
      }
      console.log(`   (into the page, <body>, the sheet, of all: ${JSON.stringify(seen)})`);
      // (The player over the app: a sheet over it, the player away; then Downloads grouped.)
      await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.task-card');
      await p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: location.origin + '/none.webm', name: 'Made-up.webm' } }))); await p.waitForFunction(() => [...document.querySelectorAll('body > .kt-player button')].some((b) => (b.dataset.ctl || b.dataset.icon) === 'more' || b.querySelector('[data-icon="more"]'))); await p.waitForTimeout(800);
      await p.evaluate(() => [...document.querySelectorAll('body > .kt-player button')].find((b) => (b.dataset.ctl || b.dataset.icon) === 'more').click()); await p.waitForSelector('body > .sheet'); const over = await sheets(); await p.waitForTimeout(300); await shut();
      const bad = await p.evaluate(() => window.__wrong), wrong = bad.length; if (wrong) console.log('   ' + JSON.stringify(bad.slice(0, 5)));
      await p.evaluate(() => sessionStorage.setItem('grouped', '1')); await p.reload(); await p.waitForSelector('.task-group'); const grouped = await p.evaluate(() => document.querySelector('.downloads-view .body').classList.contains('dl-grouped'));
      put('one thing put in', kind, { ...r, wrongFrames: wrong, overPlayer: over, grouped: grouped ? 1 : 0, errs: errs.length });
      await ctx.close();
    }
    if (want('place')) {
      let moved = 0, looked = 0; const how = [];
      for (const n of [60, 150, 250, 2000]) for (const group of ['none', 'state']) {
        const { ctx, p, errs } = await open(kind, { nTasks: n });  p.setDefaultTimeout(120000);
        if (kind === 'pc' && n === 150) await p.setViewportSize({ width: 2560, height: 1440 }); // (the interface is enlarged there)
        await p.addInitScript((g) => { const s = JSON.parse(localStorage.getItem('kt.settings')); s.dl = { group: g }; localStorage.setItem('kt.settings', JSON.stringify(s)); }, group);
        await p.goto(base + '#/'); await p.waitForSelector('.task-card'); await p.waitForTimeout(500);
        // (Down to about two thirds, a screen or so at a time as a finger does it.)
        await p.evaluate(async () => { const f = () => new Promise((r) => { const t = setTimeout(r, 1000); requestAnimationFrame(() => { clearTimeout(t); r(); }); }); const b = document.querySelector('.downloads-view .body'); const el = b.scrollHeight > b.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(b).overflowY) ? b : document.scrollingElement; const goal = (el.scrollHeight - el.clientHeight) * 0.66; const step = Math.max(700, goal / 40); while (el.scrollTop < goal - 1) { const y = el.scrollTop; el.scrollTop = Math.min(goal, y + step); await f(); if (el.scrollTop === y) break; } });
        await p.waitForTimeout(400);
        const look = () => p.evaluate(() => { const c = [...document.querySelectorAll('.task-list > .task-card')].map((e) => [e.dataset.id, e.getBoundingClientRect()]).find(([, b]) => b.bottom > 200); return c ? [c[0], c[1].top] : null; });
        let was = await look();
        for (const [tab, news] of [['settings', 0], ['files', 1], ['anime', 0], ['search', 2], ['tv', 0], ['subs', 1]]) {
          await p.evaluate((t) => { location.hash = '#/' + t; }, tab); await p.waitForFunction(() => !document.querySelector('.task-card')); await p.waitForTimeout(150);
          // (News: 1 the ones under way moved on, 2 also three new downloads at the top.)
          if (news) { await p.evaluate((news) => { window.__tasks = [...(news === 2 ? [1, 2, 3].map((i) => ({ ...window.__tasks[9], id: 'new' + i, name: `made-up-new-${i}.bin`, addedAt: Date.now() + i })) : []), ...window.__tasks.map((x) => (x.state === 'downloading' ? { ...x, done: x.done + 5e4 } : x))]; window.__perf.push(window.__tasks); }, news); await p.waitForTimeout(150); }
          await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.task-card'); await p.waitForTimeout(500);
          const now = await look(); looked++; if (!was || !now || now[0] !== was[0] || Math.abs(now[1] - was[1]) > 1) { moved++; how.push(`${n} ${group} ${tab}: ${was} → ${now}`); } was = now;
        }
        if (errs.length) how.push(errs[0]); await ctx.close();
      }
      if (how.length) console.log('   ' + how.slice(0, 12).join('\n   '));
      put('the place', kind, { moved, looked, errs: 0 });
      // (Sixty of 300 under way; the top one in sight finishes while the settings are in front, or every one in sight.)
      let off = 0, times = 0; const wrong = [];
      for (const [what, set, all] of [['by state', { dl: { group: 'state' } }], ['sorted by progress', { sort: 'progress', dl: { desc: false } }], ['by state, all in sight', { dl: { group: 'state' } }, true]]) {
        const { ctx, p, errs } = await open(kind, { nTasks: 300 });
        await p.addInitScript((set) => { localStorage.setItem('kt.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.settings')), ...set })); for (let i = 0; i < 60; i++) Object.assign(window.__tasks[i * 5 + 1], { state: 'downloading', done: 1e6, downSpeed: 1e5, error: undefined }); }, set);
        await p.goto(base + '#/'); await p.waitForSelector('.task-card'); await p.waitForTimeout(800);
        const look = (to) => p.evaluate((to) => { const b = document.querySelector('.downloads-view .body'); const el = b.scrollHeight > b.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(b).overflowY) ? b : document.scrollingElement; if (to) el.scrollTop = to; const edge = Math.max(0, b.getBoundingClientRect().top); return { y: el.scrollTop, rows: [...document.querySelectorAll('.task-list > .task-card')].map((e) => [e.dataset.id, e.getBoundingClientRect()]).filter(([, r]) => r.bottom > edge && r.top < innerHeight).map(([id, r]) => [id, r.top]) }; }, to);
        await look(1500); await p.waitForTimeout(500); const was = await look(), gone = was.rows.slice(0, all ? undefined : 1).map(([id]) => id);
        const under = await p.evaluate((ids) => ids.every((id) => window.__tasks.find((x) => x.id === id).state === 'downloading'), gone);
        await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForFunction(() => !document.querySelector('.task-card')); await p.waitForTimeout(300);
        await p.evaluate((ids) => { window.__tasks = window.__tasks.map((x) => (ids.includes(x.id) ? { ...x, state: 'done', done: x.total, downSpeed: 0 } : x)); window.__perf.push(window.__tasks); }, gone); await p.waitForTimeout(300);
        await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.task-card'); await p.waitForTimeout(800); const now = await look();
        const at = new Map(now.rows), same = all ? Math.abs(now.y - was.y) < 60 && now.rows.length > 5 : was.rows.length > 5 && was.rows.slice(1).every(([id, y]) => Math.abs((at.get(id) ?? NaN) - y) <= 1);
        if (under) times++; if (!same) { off++; wrong.push(`${what}: at ${Math.round(was.y)}, ${was.rows[0]} → at ${Math.round(now.y)}, ${now.rows[0]}`); } if (errs.length) wrong.push(errs[0]); await ctx.close();
      }
      if (wrong.length) console.log('   ' + wrong.join('\n   '));
      put('the place, some finished', kind, { moved: off, looked: times, errs: 0 });
    }
    if (want('tabs')) {
      const { ctx, p, errs, heapMB, metric } = await open(kind, { nTasks: 200, nFiles: 300, nVideos: 100 });
      const TABS = ['#/', '#/files', '#/videos', '#/search', '#/anime', '#/tv', '#/subs', '#/settings'];
      await p.goto(base + '#/'); await p.waitForSelector('.downloads-view'); await p.waitForTimeout(600);
      const round = async () => { for (const h of TABS) { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(kind === 'phone' ? 140 : 80); } };
      // (Each snapshot taken on Downloads with nothing still loading — a view half drawn is not a leak.)
      const settle = async () => { await p.evaluate(() => { location.hash = '#/'; }); await p.waitForFunction(() => !document.querySelector('#app .spinner'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1500); };
      await round(); await round(); await settle();
      const h0 = await heapMB(); const n0 = await metric('Nodes'); const l0 = await metric('JSEventListeners');
      for (let i = 0; i < 20; i++) await round();
      await settle();
      const h1 = await heapMB(); const n1 = await metric('Nodes'); const l1 = await metric('JSEventListeners');
      put('tabs ×20', kind, { heapMB: h0, heapGrowMB: h1 - h0, nodesGrow: n1 - n0, listenersGrow: l1 - l0, errs: errs.length });
      await ctx.close();
    }
  }
  if (!BEFORE) {
    const k = { phone: 0, pc: 1 };
    for (const [name, b] of Object.entries(BUDGET)) for (const kind of ['phone', 'pc']) {
      const r = R[name]?.[kind]; if (!r) continue;
      for (const [m, lim] of Object.entries(b)) { const L = lim[k[kind]]; if (L === null || r[m] === undefined) continue; ok(`${name} · ${kind}: ${m} ${typeof r[m] === 'number' ? r[m].toFixed(1) : r[m]} ≤ ${L}`, (r[m] >= 0 || /Grow/.test(m)) && r[m] <= L, r); }
      if (r.lastRowReached !== undefined) ok(`${name} · ${kind}: scrolled to the end, the last row there`, r.lastRowReached === 1);
      if (name === 'downloads 2,000') ok(`${name} · ${kind}: what came while another tab was in front is there on coming back`, r.newsOnReturn === 1, r);
      if (name === 'files 5,000') ok(`${name} · ${kind}: choosing far down the folder leaves it where it was scrolled to`, r.selectKeptScroll === 1, r);
      if (name === 'files 5,000') ok(`${name} · ${kind}: «select all» picked every entry (the bar counts 5,000)`, r.selCount === 5000 && r.selectedShown > 0, r);
      if (name === 'one thing put in') ok(`${name} · ${kind}: a sheet over the player was looked at; Downloads in groups says so`, r.overPlayer === 1 && r.grouped === 1, r);
      if (name === 'the place') ok(`${name} · ${kind}: come back to ${r.looked} times`, r.looked === 48, r);
      if (name === 'the place, some finished') ok(`${name} · ${kind}: looked ${r.looked} times`, r.looked === 3, r);
      ok(`${name} · ${kind}: no page errors`, !r.errs);
    }
  }
  await br.close(); web.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
