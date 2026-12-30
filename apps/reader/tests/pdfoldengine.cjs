// node tests/pdfoldengine.cjs: a PDF where the engine has no ArrayBuffer.transferToFixedLength (web views before 114, Safari
// before 17.4), with which pdf.js 6 cuts each font it hands to the page (scripts/pdfjs-stream-iter.js fills it in): the page
// is drawn with its fonts, and so is the book's cover.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist'); const GONE = 'delete ArrayBuffer.prototype.transferToFixedLength;\n';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
// (The worker's own file is served with that function taken away first; the page takes it away before any script.)
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); if (/pdf\.worker[^/]*\.mjs$/.test(f)) res.write(GONE); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
/** The dark points of a picture or a canvas. */
const dark = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return -1; const w = 300, h = 400, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(e, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 420) n++; return n; }, sel);
(async () => {
  await new Promise((r) => server.listen(0, r)); const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); await ctx.addInitScript(GONE);
  const p = await ctx.newPage(), said = []; p.on('console', (m) => said.push(m.text())); p.on('pageerror', (e) => said.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('.library-view'); await p.setInputFiles('input[type=file]', [path.join(__dirname, 'pdf2docx/corpus3/pdf/book-xelatex.pdf')]); await p.waitForSelector('.book-card img', { timeout: 60000 });
  await p.waitForFunction(() => { const i = document.querySelector('.book-card img'); return i?.complete && i.naturalWidth > 0; }, null, { timeout: 30000 }); let n = await dark(p, '.book-card img'); ok(`the cover is drawn (${n} dark points)`, n > 150, n);
  const id = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result[0].id); }; }));
  await p.evaluate((i) => { location.hash = `#/read/${i}`; }, id); await p.waitForSelector('.pdf-page', { timeout: 30000 }); await p.evaluate(() => window.__krPdfViewer.goTo(5)); for (let i = 0; i < 40 && (n = await dark(p, '.pdf-page canvas')) < 300; i++) await p.waitForTimeout(250);
  const fonts = await p.evaluate(() => [...document.fonts].filter((f) => /^g_/.test(f.family) && f.status === 'loaded').length); ok(`the page is drawn (${n} dark points), with its own fonts (${fonts})`, n >= 300 && fonts > 0, [n, fonts]);
  ok('pdf.js misses nothing', !said.some((s) => /is not a function|not defined/.test(s)), said.filter((s) => /is not/.test(s)).slice(0, 3));
  await b.close(); server.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
