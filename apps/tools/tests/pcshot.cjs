// node tests/pcshot.cjs [--shots <dir>] — P13 on a computer: a saved frame goes to <download folder>/Screenshots/<Show>/
// through the bridge's saveBytes({ dir, name, b64 }) (the desktop bridge a stand-in), then a card at the top: the
// picture, «Saved to <Show>», Open and Show in folder, for 3 s (kept while the pointer is on it).
//   · alone: the show's name — the series title, else the title's key (a file's name), made safe for a folder;
//   · the player (en, ar): the computer's control row, not the phone's; S saves a PNG under Screenshots/<Show>; the card's text, picture and buttons; Open and
//     Show in folder get the saved file's path; gone after 3 s; nothing yellow, amber or orange; Arabic right to left.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  globalThis.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const S = await load('player/pc/shot.ts');
  const names = [S.shotShow({ url: 'x', name: 'a', meta: { title: 'Frieren: Beyond Journey\'s End' } }), S.shotShow({ url: 'file:///v/a.mkv', name: 'a', localPath: '/videos/Show/Ep 01.mkv' }), S.shotShow({ url: 'x', name: 'a', meta: { anilistId: 154587 } }),
    S.shotShow({ url: 'x', name: 'a', meta: { title: 'a/b\\c*?.. ' } }), S.shotShow({ url: 'x', name: 'a', task: { meta: { title: 'فريرن' } } })];
  ok('the show: the series title made safe; else a file\'s own name; else the title\'s key; no trailing dot or space', JSON.stringify(names) === JSON.stringify(['Frieren_ Beyond Journey\'s End', 'Ep 01', 'al_154587', 'a_b_c__', 'فريرن']), names);

  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const lang of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript((lang) => {
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.__saved = [];
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d/Kurokawa',
        saveBytes: async (o) => { window.__saved.push({ dir: o.dir, name: o.name, b64: o.b64.slice(0, 12), n: o.b64.length }); return { path: `/d/Kurokawa/${o.dir}/${o.name}` }; },
        openPath: async (p) => { window.__opened = p; }, revealPath: async (p) => { window.__revealed = p; } });
    }, lang);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(800);
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', meta: { title: 'Harbour Lights: Part 1', season: 1, episode: 1 } } })), `${base}/clip`);
    await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 }); await p.waitForFunction(() => document.querySelector('.kt-player video')?.videoWidth > 0, null, { timeout: 10000 }).catch(() => undefined);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; v.currentTime = 1.5; v.pause(); }); await p.waitForTimeout(400);
    ok(`${lang}: the computer's bars, not the phone's button row (no .kt-bottom .kt-row.buttons)`, await p.evaluate(() => !!document.querySelector('.kt-bottom .pcx-row') && !document.querySelector('.kt-bottom .kt-row.buttons')));
    await p.mouse.move(640, 500); await p.keyboard.press('KeyS'); const t0 = Date.now();
    await p.waitForSelector('.kt-player .pcx-shot', { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(250);
    const saved = await p.evaluate(() => window.__saved);
    ok(`${lang}: S saves one PNG under Screenshots/<Show> (the series title made safe), named by the file and the time`, saved.length === 1 && saved[0].dir === 'Screenshots/Harbour Lights_ Part 1' && /^Harbour Lights S01E01 00\.01\.\d{3}\.png$/.test(saved[0].name) && saved[0].b64.startsWith('iVBORw0KGgo') && saved[0].n > 200, saved);
    const card = await p.evaluate(() => { const c = document.querySelector('.kt-player .pcx-shot'); if (!c) return null; const r = c.getBoundingClientRect(); const img = c.querySelector('img');
      const cols = [...c.querySelectorAll('*'), c].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopColor]);
      return { text: c.querySelector('.pcx-shot-t')?.textContent, img: !!img && img.complete && img.naturalWidth > 0, btns: [...c.querySelectorAll('button')].map((b) => b.textContent), top: Math.round(r.top), mid: Math.round(r.left + r.width / 2), role: c.getAttribute('role'), dir: getComputedStyle(c).direction, cols }; });
    ok(`${lang}: the card at the top, centred: the picture, «Saved to <Show>», Open and Show in folder; a status`, !!card && card.img && card.top === 96 && Math.abs(card.mid - 640) <= 1 && card.role === 'status' && card.btns.length === 2
      && (lang === 'en' ? card.text === 'Saved to Harbour Lights_ Part 1' && card.btns[0] === 'Open' && card.btns[1] === 'Show in folder' : /Harbour Lights_ Part 1/.test(card.text) && /[؀-ۿ]/.test(card.text + card.btns.join(''))), card);
    ok(`${lang}: nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !!card && !card.cols.some(warm) && card.dir === (lang === 'ar' ? 'rtl' : 'ltr'), card && { warm: card.cols.filter(warm), dir: card.dir });
    await shot(p, `card-${lang}`);
    await p.waitForTimeout(Math.max(0, 2500 - (Date.now() - t0)));
    ok(`${lang}: still there at 2.5 s`, !!(await p.$('.kt-player .pcx-shot')));
    await p.waitForTimeout(Math.max(0, 3500 - (Date.now() - t0)));
    ok(`${lang}: gone after 3 s`, !(await p.$('.kt-player .pcx-shot')));
    // (Again; the buttons — the pointer on the card keeps it.)
    await p.keyboard.press('KeyS'); await p.waitForSelector('.kt-player .pcx-shot', { timeout: 8000 }).catch(() => undefined);
    await p.click('.kt-player .pcx-shot-open'); await p.click('.kt-player .pcx-shot-dir');
    const want = await p.evaluate(() => `/d/Kurokawa/${window.__saved[1]?.dir}/${window.__saved[1]?.name}`);
    const got = await p.evaluate(() => ({ opened: window.__opened, revealed: window.__revealed }));
    ok(`${lang}: Open opens the saved picture; Show in folder shows it in its folder`, got.opened === want && got.revealed === want, { got, want });
    await p.waitForTimeout(3600); ok(`${lang}: kept while the pointer is on it`, !!(await p.$('.kt-player .pcx-shot')));
    await p.mouse.move(640, 600); await p.waitForTimeout(3500); ok(`${lang}: gone 3 s after the pointer left`, !(await p.$('.kt-player .pcx-shot')));
    ok(`${lang}: no page errors`, !errs.length, errs); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
