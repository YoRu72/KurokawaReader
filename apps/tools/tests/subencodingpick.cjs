// node tests/subencodingpick.cjs — the Encoding picked in the player's Subtitles menu reaches the subtitle already on
// (src/player/subtitles.ts redecode): a Windows-1256 Arabic SRT opened under a wrong page (Windows-1252) reads as
// mojibake; Windows-1256 picked in More → Text encoding, the line on screen is Arabic at once, no reload.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const VID = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();
const LINE = 'مرحبا بالعالم';
const enc = (text, cp) => { const d = new TextDecoder(cp); const map = new Map(); for (let b = 0x80; b < 0x100; b++) { const ch = d.decode(Uint8Array.of(b)); if (ch !== '�' && !map.has(ch)) map.set(ch, b); } return Buffer.from([...text].map((ch) => (ch.charCodeAt(0) < 0x80 ? ch.charCodeAt(0) : map.get(ch)))); };
const SRT = enc(`1\n00:00:00,000 --> 00:00:30,000\n${LINE}\n\n`, 'windows-1256');
(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p === '/sub.ar.srt') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(SRT); return; }
    const f = p === '/v.webm' ? VID : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, colorScheme: 'dark' });
  await ctx.addInitScript(() => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player', JSON.stringify({ subCodepage: 'windows-1252' })); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
  await p.evaluate((port) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/v.webm`, name: 'Clip.webm', subs: [`http://127.0.0.1:${port}/sub.ar.srt`] } })), port);
  await p.waitForFunction(() => !!document.querySelector('.kt-subs .kt-cue'), null, { timeout: 15000 }).catch(() => undefined);
  const cue = () => p.evaluate(() => document.querySelector('.kt-subs .kt-cue')?.textContent ?? null);
  const before = await cue(); ok('under Windows-1252 the Arabic file reads as mojibake', !!before && before !== LINE, before);
  await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle/i.test(x.getAttribute('aria-label') || ''))?.click());
  await p.waitForSelector('.sheet .kt-subtab[data-tab="misc"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="misc"]').click());
  await p.waitForFunction(() => [...document.querySelectorAll('.sheet .row')].some((r) => /Text encoding/.test(r.textContent) && r.querySelector('.pick-btn')), null, { timeout: 5000 });
  await p.evaluate(() => [...document.querySelectorAll('.sheet .row')].find((r) => /Text encoding/.test(r.textContent) && r.querySelector('.pick-btn')).querySelector('.pick-btn').click());
  await p.waitForFunction(() => [...document.querySelectorAll('.dest-row')].some((r) => /Windows-1256/.test(r.textContent)), null, { timeout: 5000 });
  await p.evaluate(() => [...document.querySelectorAll('.dest-row')].find((r) => /Windows-1256/.test(r.textContent)).click());
  await p.waitForFunction((l) => document.querySelector('.kt-subs .kt-cue')?.textContent === l, LINE, { timeout: 3000 }).catch(() => undefined);
  const after = await cue(); ok('Windows-1256 picked: the line on screen is Arabic at once', after === LINE, after);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
