// node tests/fontdirphone.cjs [--shots <dir>] — PLY2 E: the phone's fonts folder is never silent. A fake bridge answers
// the folder copy (fontsSync) and the listing in five ways: (a) fonts in nested sub-folders (copied flat by the phone),
// (b) files the provider calls application/octet-stream, (c) upper-case extensions, (d) the provider throws, (e) no
// font at all, only types mpv cannot read. Each shows «Fonts found: N» with the folder's name, the families (three in
// view, the rest behind «Show all»), and when 0 the precise reason; «Scan again» and «Copy details» are there and the
// details name counts per extension, the provider, the API level and the last error's class — no personal paths.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const argv = process.argv.slice(2); const SHOTS = (() => { const i = argv.indexOf('--shots'); return i >= 0 ? argv[i + 1] : undefined; })();
const DIST = path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf');
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/font/') ? FONT : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(f); res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const DIR = '/data/app/files/subfonts';
// (What the phone answers per case: the copy's result, or the error it rejects with.)
const CASES = {
  nested: { sync: { files: ['Titles_Head.ttf', 'Titles_Deep_Body.otf', 'Signs_A.ttf', 'Signs_B.ttf'], skipped: {}, seen: 4 }, want: { n: 4, why: null } },
  octet: { sync: { files: ['plain-no-mime.ttf'], skipped: {}, seen: 1 }, want: { n: 1, why: null } },
  upper: { sync: { files: ['SHOUT.TTF', 'Other.OTF'], skipped: {}, seen: 2 }, want: { n: 2, fams: 2, why: null } },
  // (A1: the family names read on the phone come back with the copy — the page reads no file for them.)
  native: { sync: { files: ['plain-no-mime.ttf', 'SHOUT.TTF'], families: { 'plain-no-mime.ttf': ['Read On Phone'], 'SHOUT.TTF': ['Also Native', 'Also Native Bold'] }, skipped: {}, seen: 2 }, want: { n: 2, fams: 2, why: null } },
  thrown: { err: 'unreadable: SecurityException: Permission Denial', want: { n: 0, why: /could not be read — choose it again/ } },
  empty: { sync: { files: [], skipped: {}, seen: 0 }, want: { n: 0, why: /No font files in this folder or its subfolders/ } },
  skipped: { sync: { files: [], skipped: { woff2: 3, pfb: 1 }, seen: 4 }, want: { n: 0, why: /4 files skipped: unsupported type/ } },
};

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const [name, cs] of Object.entries(CASES)) {
    const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript(([cs, port, DIR]) => {
      const any = (o) => new Proxy(o, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      if (!sessionStorage.getItem('init')) { sessionStorage.setItem('init', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); }
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.firstrun', '1');
      window.__copied = null; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.__copied = s; } }, configurable: true });
      const files = (cs.sync?.files ?? []).map((n) => ({ name: n, path: `${DIR}/${n}`, dir: false, size: 1000, mtime: 1 }));
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({
        addListener: async () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }),
        pickDir: async () => ({ dir: 'content://com.android.externalstorage.documents/tree/primary%3AFonts', uri: 'content://com.android.externalstorage.documents/tree/primary%3AFonts', name: 'My Fonts', treeWritable: false }),
        fontsSync: async () => { if (cs.err) throw new Error(cs.err); return { dir: DIR, files: files.map((f) => ({ path: f.path, size: f.size, mtime: 1, ...(cs.sync.families ? { families: cs.sync.families[f.name] } : {}) })), dropped: 0, droppedBytes: 0, archives: 0, name: 'My Fonts', skipped: cs.sync.skipped, seen: cs.sync.seen, authority: 'com.android.externalstorage.documents', sdk: 34 }; },
        listDir: async (o) => ({ entries: o.path === DIR ? files : [] }),
        localUrl: async (o) => (window.__reads = (window.__reads ?? 0) + 1, { url: /plain-no-mime|SHOUT/.test(o.path) ? `http://127.0.0.1:${port}/font/x.ttf` : `http://127.0.0.1:${port}/none/x.ttf` }), deviceInfo: async () => ({ sdk: 34 }),
      }) } };
    }, [cs, port, DIR]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('.kt-fontdir', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(500);
    await p.evaluate(() => { const b = document.querySelector('.kt-fontdir button'); b.scrollIntoView({ block: 'center' }); b.click(); });
    await p.waitForFunction(() => /Fonts found|could not be read/.test(document.querySelector('.kt-fontdir')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
    await p.waitForTimeout(400);
    await p.evaluate(() => { for (let s = document.querySelector('.kt-fontdir').closest('.set-sub'); s; s = s.parentElement?.closest('.set-sub')) if (!s.classList.contains('open')) document.querySelector(`.set-sub-head[data-sub="${s.dataset.sub}"]`)?.click(); }); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const box = document.querySelector('.kt-fontdir'); return { text: box.textContent, fams: [...box.querySelectorAll('.kt-fontdir-fams .chip')].filter((x) => x.getClientRects().length).length, more: !!box.querySelector('[data-act="fams-more"]'), rescan: [...box.querySelectorAll('button')].some((b) => /Scan again/.test(b.textContent)), copy: !!box.querySelector('[data-act="copy-details"]') }; });
    const L = `${name}:`;
    ok(`${L} «Fonts found: ${cs.want.n}» with the folder's name`, r.text.includes(`Fonts found: ${cs.want.n}`) && r.text.includes('My Fonts'), r.text);
    if (cs.want.why) ok(`${L} the reason said: ${cs.want.why}`, cs.want.why.test(r.text), r.text);
    else ok(`${L} families shown (3 in view${cs.want.n > 3 ? ', «Show all»' : ''})`, r.fams === Math.min(3, cs.want.fams ?? cs.want.n) && r.more === (cs.want.fams ?? cs.want.n) > 3, r);
    ok(`${L} «Scan again» and «Copy details» there`, r.rescan && r.copy, r);
    await p.evaluate(() => document.querySelector('[data-act="copy-details"]')?.click()); await p.waitForTimeout(200);
    const cp = await p.evaluate(() => window.__copied);
    ok(`${L} details copied: provider, API level, counts per extension`, !!cp && /com\.android\.externalstorage\.documents/.test(cp) && /API 34/.test(cp) && (cs.want.n ? /ttf/i.test(cp) : true), cp);
    if (name === 'native') ok(`${L} the phone's family names shown, no font file read by the page`, /Read On Phone/.test(r.text) && /Also Native/.test(r.text) && !(await p.evaluate(() => window.__reads ?? 0)), [r.text.slice(0, 300), await p.evaluate(() => window.__reads ?? 0)]);
    if (cs.err) ok(`${L} details name the error's class`, /SecurityException/.test(cp ?? ''), cp);
    if (name === 'skipped') ok(`${L} skipped kinds counted`, /woff2 3/.test(cp ?? '') && /pfb 1/.test(cp ?? ''), cp);
    ok(`${L} no personal path in the details`, !!cp && !cp.includes('/data/') && !cp.includes('primary%3A'), cp);
    if (SHOTS && (name === 'nested' || name === 'thrown')) { fs.mkdirSync(SHOTS, { recursive: true }); await p.evaluate(() => document.querySelector('.kt-fontdir').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `fontdir-${name}.png`) }); }
    ok(`${L} no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
