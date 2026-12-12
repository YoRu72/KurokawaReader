// node tests/placeholderfetch.cjs — Tools 0.26.7: the Arabic placeholder font fetched by the app on the device. Alone
// (node, a local stub server with made-up pages and a made-up tiny font): the search page → the first exact-name result
// → the font page's direct file link → the bytes, checked: a real font whose name table says the wanted family is
// taken; a font of another family, a page instead of a font, an oversize file are refused; a check page stops at
// once; no answer = offline. On a stubbed phone: an Arabic track in the default font starts the fetch in the background
// (playback already open), the font is added and the player told (its family written, the renderer rebuilt), the
// settings say it is on the device; a check page stops after one request and is not asked again for a day; offline is
// tried again once the day has passed. Never the real site: every request is answered here.
const http = require('node:http'); const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const { chromium } = require('playwright');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src'); const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
/** A made-up tiny font: an sfnt with only a name table (family, full and PostScript names). */
function makeFont(family) {
  const names = [[1, family], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameLen = 6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0); const buf = Buffer.alloc(12 + 16 + nameLen + 64);
  buf.writeUInt32BE(0x00010000, 0); buf.writeUInt16BE(1, 4); buf.write('name', 12, 'latin1'); buf.writeUInt32BE(28, 20); buf.writeUInt32BE(nameLen, 24);
  const t = 28; buf.writeUInt16BE(0, t); buf.writeUInt16BE(names.length, t + 2); buf.writeUInt16BE(6 + names.length * 12, t + 4); let off = 0;
  names.forEach(([id], i) => { const r = t + 6 + i * 12; buf.writeUInt16BE(3, r); buf.writeUInt16BE(1, r + 2); buf.writeUInt16BE(0x409, r + 4); buf.writeUInt16BE(id, r + 6); buf.writeUInt16BE(strs[i].length, r + 8); buf.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = t + 6 + names.length * 12; for (const s of strs) { s.copy(buf, p); p += s.length; } return buf;
}
const FAM = 'Bahij Nassim'; const GOOD = makeFont(FAM); const OTHER = makeFont('Some Other Face');
const searchPage = (fam) => `<html><body><a href="/stand-in-sans-font-download.html">Stand In Sans</a><a href="/${fam.toLowerCase().replace(/\s+/g, '-')}-font-download.html">${fam}</a></body></html>`;
const fontPage = (file, origin = '') => `<html><body><a href="${origin}/wp-content/fonts/arabic//${file}">Download</a></body></html>`;
const CHALLENGE = '<html><head><title>Just a moment...</title></head><body><div id="challenge-platform"></div></body></html>';
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  // ---- alone: the steps against a local stub site
  let mode = 'good'; const hits = [];
  const site = http.createServer((req, res) => {
    hits.push(req.url); const u = decodeURIComponent(req.url);
    if (mode === 'challenge') { res.writeHead(503, { 'content-type': 'text/html' }); res.end(CHALLENGE); return; }
    if (u.startsWith('/search/')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(searchPage(FAM)); return; }
    if (/-font-download\.html$/.test(u)) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(fontPage(mode === 'page' ? 'x.ttf' : 'BahijNassim.ttf')); return; }
    if (/\/wp-content\/fonts\//.test(u)) { const b = mode === 'other' ? OTHER : mode === 'page' ? Buffer.from(CHALLENGE) : mode === 'big' ? Buffer.concat([GOOD, Buffer.alloc(6 << 20)]) : GOOD; res.writeHead(200, { 'content-type': 'font/ttf' }); res.end(b); return; }
    res.writeHead(404); res.end();
  }).listen(0); const origin = `http://127.0.0.1:${site.address().port}`;
  // (A global window for the module's top level.)
  global.window = global; global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const M = await load('player/placeholderFont.ts'); const F = await load('player/fonts.ts');
  const net = { text: async (u) => { const r = await fetch(u); return { status: r.status, body: await r.text() }; }, bytes: async (u) => { const r = await fetch(u); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) }; } };
  const run = async (m) => { mode = m; hits.length = 0; return M.fetchFont(FAM, net, F.familyNames, origin); };
  let r = await run('good'); ok(`found: search → first exact match → direct file → checked (${hits.join(' ')})`, r.result === 'saved' && r.bytes && r.bytes.length === GOOD.length && hits.length === 3 && /bahij-nassim-font-download/.test(hits[1]), [r.result, hits]);
  r = await run('other'); ok('a font of another family: refused', r.result === 'wrongFont', r.result);
  r = await run('page'); ok('a page instead of a font: refused (not saved)', r.result !== 'saved' && !r.bytes, r.result);
  r = await run('big'); ok('over 5 MB: refused', r.result === 'tooBig', r.result);
  r = await run('challenge'); ok(`a check page: stops at once (${hits.length} request)`, r.result === 'challenge' && hits.length === 1, [r.result, hits]);
  r = await M.fetchFont(FAM, { text: async () => { throw new Error('network unreachable'); }, bytes: async () => { throw new Error('x'); } }, F.familyNames, origin); ok('no network: offline', r.result === 'offline', r.result);
  ok('a result of another name is never taken', M.pickResult(searchPage('Stand In Sans').replace(/bahij/gi, 'x'), FAM, origin) === null);
  site.close();

  // ---- the phone
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const port = web.address().port; const br = await chromium.launch();
  const phone = async (phMode, seedState, o = {}) => {
    const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript(([font64, page1, page2, challenge, phMode, seedState, playerPrefs]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__http = [];
      const push = (x) => window.__calls.push(x);
      const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
        addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => push(['open', o.options['sub-font']]), mpvSet: async (o) => push(['set', o.name, o.value]), mpvCommand: async () => undefined, mpvClose: async () => undefined, mpvGet: async () => ({ value: null }),
        fontsPut: async (o) => { push(['put', o.name]); return { path: `/f/kt-${o.name}`, dir: '/f' }; },
        localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }),
        // (The site, made up: answered by its paths only.)
        httpRequest: async (o) => { const pth0 = new URL(o.url).pathname; if (!/^\/search\/|-font-download\.html$|\/wp-content\/fonts\//.test(pth0)) return { status: 404, url: o.url, headers: {}, body: '' }; window.__http.push(o.url); push(['http', pth0]); await new Promise((r) => setTimeout(r, 400));
          if (phMode === 'offline') throw new Error('network unreachable');
          if (phMode === 'challenge') return { status: 503, url: o.url, headers: {}, body: challenge };
          const pth = new URL(o.url).pathname;
          if (pth.startsWith('/search/')) return { status: 200, url: o.url, headers: {}, body: page1 };
          if (/-font-download\.html$/.test(pth)) return { status: 200, url: o.url, headers: {}, body: page2 };
          if (/\/wp-content\/fonts\//.test(pth)) return { status: 200, url: o.url, headers: {}, body: font64 };
          return { status: 404, url: o.url, headers: {}, body: '' }; },
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar'], lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      if (seedState) localStorage.setItem('kt.placeholderFont', JSON.stringify(seedState));
      if (playerPrefs) localStorage.setItem('kt.player', JSON.stringify(playerPrefs));
    }, [GOOD.toString('base64'), searchPage(FAM), fontPage('BahijNassim.ttf'), CHALLENGE, phMode, seedState, o.prefs || null]);
    const p = await openPhone(ctx, o.lang || 'ara');
    return { ctx, p };
  };
  const openPhone = async (ctx, lang) => {
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
    await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 });
    await p.evaluate((lang) => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', selected: true }, { id: 1, type: 'sub', lang, codec: 'subrip', title: 'Sub', selected: true }]) }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: false }); }, lang);
    return p;
  };
  const status = (p) => p.evaluate(async () => { [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle/i.test(x.getAttribute('aria-label') || ''))?.click(); await new Promise((r) => setTimeout(r, 400)); document.querySelector('.sheet .kt-subtab[data-tab="type"]')?.click(); await new Promise((r) => setTimeout(r, 600)); const s = document.querySelector('.kt-ph-status'); const out = s ? { state: s.dataset.state, text: s.textContent } : null; document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()); return out; });
  // found
  { const { ctx, p } = await phone('good'); await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'set' && x[1] === 'sub-font' && x[2] === 'Bahij Nassim'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
    const c = await p.evaluate(() => window.__calls); const iOpen = c.findIndex((x) => x[0] === 'open'); const iHttp = c.findIndex((x) => x[0] === 'http'); const iFam = c.findIndex((x) => x[0] === 'set' && x[1] === 'sub-font' && x[2] === 'Bahij Nassim'); const iDir = c.findIndex((x, i) => i > iFam && x[0] === 'set' && x[1] === 'sub-fonts-dir');
    ok('an Arabic track in the default font: the fetch starts after the player opened (never blocking it)', iOpen >= 0 && iHttp > iOpen && c[iOpen][1] !== 'Bahij Nassim', c.slice(0, 12));
    ok(`found: three requests (${c.filter((x) => x[0] === 'http').map((x) => x[1]).join(' ')})`, c.filter((x) => x[0] === 'http').length === 3, c.filter((x) => x[0] === 'http'));
    ok('…the player told: the new family written, its file put in mpv\'s folder, the renderer rebuilt', iFam > iHttp && iDir > iFam && c.some((x, i) => x[0] === 'put' && /Bahij/i.test(x[1])), c.filter((x) => x[0] !== 'http'));
    const st = await status(p); ok(`…the settings say it is on this device («${st && st.text}»)`, st && st.state === 'present' && /Bahij Nassim is on this device/.test(st.text), st);
    ok('no page errors (found)', !p.errs.length, p.errs);
    // (BN1) The player opened again: Bahij Nassim is here — the main face from the open on, nothing fetched again.
    const p2 = await openPhone(ctx, 'ara'); await p2.waitForTimeout(2500); const c2 = await p2.evaluate(() => window.__calls);
    ok('Bahij Nassim on the device: mpv opened with it (the default, before any line), no request', c2.find((x) => x[0] === 'open')?.[1] === 'Bahij Nassim' && !c2.some((x) => x[0] === 'http'), c2.slice(0, 6));
    await ctx.close(); }
  // (BN1) fetched ahead: a non-Arabic track — the main Arabic font still fetched in the background after the open
  { const { ctx, p } = await phone('good', null, { lang: 'eng' }); await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'put' && /Bahij/i.test(x[1])), null, { timeout: 15000 }).catch(() => undefined);
    const c = await p.evaluate(() => window.__calls); const iOpen = c.findIndex((x) => x[0] === 'open'); const iHttp = c.findIndex((x) => x[0] === 'http');
    ok('fetched ahead at the first player open (no Arabic line yet), after the open, once', iOpen >= 0 && iHttp > iOpen && c.filter((x) => x[0] === 'http').length === 3, c.slice(0, 8));
    ok('no page errors (ahead)', !p.errs.length, p.errs); await ctx.close(); }
  // (BN1) its switch off: Uthman, never fetched
  { const { ctx, p } = await phone('good', null, { prefs: { subFontAutoGet: false } }); await p.waitForTimeout(3000); const c = await p.evaluate(() => window.__calls); const st = await status(p);
    ok(`switch off: Uthman, no request («${st && st.text}»)`, c.find((x) => x[0] === 'open')?.[1] === 'KFGQPC Uthman Taha Naskh' && !c.some((x) => x[0] === 'http') && st && st.state === 'off' && /Uthman/.test(st.text), [c.slice(0, 4), st]);
    await ctx.close(); }
  // (BN1) removed by hand: not fetched again by itself; the line offers it
  { const { ctx, p } = await phone('good', { status: 'none', removed: true, at: Date.now() }); await p.waitForTimeout(3000); const n = await p.evaluate(() => window.__http.length); const st = await status(p);
    ok(`removed by hand: no request, Uthman said («${st && st.text}»)`, n === 0 && st && st.state === 'removed' && /Uthman/.test(st.text), [n, st]);
    await ctx.close(); }
  // a check page
  { const { ctx, p } = await phone('challenge'); await p.waitForTimeout(2500);
    const h1 = await p.evaluate(() => window.__http.length); const st = await status(p);
    ok(`a check page: stopped after ${h1} request, «could not be fetched»`, h1 === 1 && st && st.state === 'failed' && /could not be fetched \(the source showed a check page\)\. Uthman Taha Naskh is used until then\.Try again/.test(st.text), [h1, st]);
    await p.evaluate(() => { window.__emit('mpv', { prop: 'sid', value: 0 }); window.__emit('mpv', { prop: 'sid', value: 1 }); }); await p.waitForTimeout(1500);
    ok('…not asked again the same day', (await p.evaluate(() => window.__http.length)) === 1);
    ok('no page errors (check page)', !p.errs.length, p.errs); await ctx.close(); }
  // offline, then a day later
  { const { ctx, p } = await phone('offline'); await p.waitForTimeout(2000); const st = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.placeholderFont') || 'null'));
    ok(`offline: failed and kept («${st && st.why}»)`, st && st.status === 'failed' && st.why === 'offline', st); await ctx.close(); }
  { const { ctx, p } = await phone('good', { status: 'failed', why: 'offline', at: Date.now() - 25 * 3600_000 }); await p.waitForFunction(() => window.__http.length >= 3, null, { timeout: 15000 }).catch(() => undefined);
    ok('…tried again once the day has passed', (await p.evaluate(() => window.__http.length)) >= 1); await ctx.close(); }
  { const { ctx, p } = await phone('good', { status: 'failed', why: 'offline', at: Date.now() - 3600_000 }); await p.waitForTimeout(2500);
    ok('…but not within the day', (await p.evaluate(() => window.__http.length)) === 0); await ctx.close(); }
  await br.close(); web.close();
  console.log(`\nplaceholderfetch: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
