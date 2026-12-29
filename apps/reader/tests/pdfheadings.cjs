// node tests/pdfheadings.cjs: a PDF with no outline whose headings are tagged (as Word saves one): its contents are made
// from them, at their levels and pages; kept on the device, so the next opening reads no page for them; let go of with
// the book. A PDF with neither says it has no contents. And the keys set in Settings (Ctrl+F…) work in a PDF.
// The PDFs are made here.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
/** pages: each a list of [role, text]; tagged or not. */
function makePdf(pages, tagged) {
  const objs = []; const put = (n, s) => { objs[n] = s; }; let next = 4; const kids = [], tree = [], nums = [];
  pages.forEach((lines, i) => {
    const pg = next++, st = next++; kids.push(`${pg} 0 R`); const own = [];
    const body = lines.map(([role, text], k) => {
      if (tagged) { const el = next++; own.push(`${el} 0 R`); tree.push(`${el} 0 R`); put(el, `<< /Type /StructElem /S /${role} /P 3 0 R /Pg ${pg} 0 R /K ${k} >>`); }
      const draw = `BT /F1 16 Tf 40 ${500 - k * 40} Td (${text}) Tj ET`;
      return tagged ? `/${role} << /MCID ${k} >> BDC ${draw} EMC` : draw;
    }).join('\n');
    put(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 560] /StructParents ${i} /Contents ${st} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`);
    put(st, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`); nums.push(`${i} [${own.join(' ')}]`);
  });
  put(1, `<< /Type /Catalog /Pages 2 0 R ${tagged ? '/MarkInfo << /Marked true >> /StructTreeRoot 3 0 R' : ''} >>`);
  put(2, `<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`);
  put(3, tagged ? `<< /Type /StructTreeRoot /K [${tree.join(' ')}] /ParentTree << /Nums [${nums.join(' ')}] >> >>` : '<< >>');
  let out = '%PDF-1.7\n'; const at = [];
  for (let n = 1; n < objs.length; n++) { at[n] = out.length; out += `${n} 0 obj\n${objs[n]}\nendobj\n`; }
  const x = out.length; out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
(async () => {
  await new Promise((r) => server.listen(0, r)); const port = server.address().port; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-pdfheadings-'));
  const P = ['P', 'Some words of the page.'];
  const pages = [[['H2', 'Opening words'], P], [P], [['H3', 'A smaller part'], P], [P], [['H2', 'Second chapter'], P, ['H3', 'Its part']], [P]];
  const tagged = path.join(tmp, 'tagged.pdf'), plain = path.join(tmp, 'plain.pdf'); fs.writeFileSync(tagged, makePdf(pages, true)); fs.writeFileSync(plain, makePdf(pages, false));
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1000, height: 800 }, locale: 'en' })).newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { window.__trees = 0; const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m, ...r) { if (m?.action === 'GetStructTree') window.__trees++; return post.call(this, m, ...r); }; });
  const home = `http://127.0.0.1:${port}/`; await p.goto(home); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [tagged, plain]); await p.waitForFunction(() => document.querySelectorAll('.book-card').length === 2, null, { timeout: 60000 });
  const ids = await p.evaluate(() => new Promise((ok2, no) => { indexedDB.databases().then((l) => { const go = (i) => { const r = indexedDB.open(l[i].name); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains('texts')) { d.close(); return go(i + 1); } const q = d.transaction('books').objectStore('books').getAll(); q.onsuccess = () => { d.close(); ok2(Object.fromEntries(q.result.map((x) => [x.title, x.id]))); }; }; r.onerror = no; }; go(0); }); }));
  const open = async (title) => { await p.goto(`${home}#/read/${ids[title]}`); await p.reload(); await p.waitForSelector('.pdf-page canvas', { timeout: 30000 }); await p.waitForTimeout(400); };
  const list = () => p.$$eval('.panel.open .toc-list li', (l) => l.map((x) => `${x.className.slice(6)} ${x.querySelector('span').textContent} ${x.querySelector('.meta').textContent}`));
  const want = ['0 Opening words 1', '1 A smaller part 3', '0 Second chapter 5', '1 Its part 5'];
  const close = async () => { await p.click('.panel.open .panel-head > button[data-icon="close"]'); await p.waitForFunction(() => !document.querySelector('.panel.open')); };

  await open('tagged'); await p.keyboard.press('Control+Shift+C'); await p.waitForSelector('.panel.open .toc-list li', { timeout: 15000 });
  const l1 = await list(); ok('the contents made from the headings: levels and pages', JSON.stringify(l1) === JSON.stringify(want), l1);
  await p.click('.panel.open .toc-list li:nth-child(3) button'); await p.waitForFunction(() => window.__krPdfViewer.current === 5, null, { timeout: 5000 }).catch(() => undefined);
  ok('an entry goes to its page', await p.evaluate(() => window.__krPdfViewer.current) === 5);
  if (await p.$('.panel.open')) await close();

  await open('tagged'); const n0 = await p.evaluate(() => window.__trees); await p.keyboard.press('Control+Shift+C'); await p.waitForSelector('.panel.open .toc-list li');
  const l2 = await list(); ok('opened again: the same contents, kept — no page read for them', JSON.stringify(l2) === JSON.stringify(want) && await p.evaluate(() => window.__trees) - n0 < pages.length, l2); await close();
  await p.keyboard.press('Control+f'); ok('Ctrl+F opens the search in a PDF', !!(await p.waitForSelector('.panel.open input[type=search]', { timeout: 3000 }).catch(() => null))); await close();
  const count = () => p.evaluate(async (id) => { for (const x of await indexedDB.databases()) { const d = await new Promise((r) => { const q = indexedDB.open(x.name); q.onsuccess = () => r(q.result); }); if (d.objectStoreNames.contains('texts')) { const k = await new Promise((r) => { const q = d.transaction('texts').objectStore('texts').getAllKeys(); q.onsuccess = () => r(q.result); }); d.close(); return k.filter((y) => String(y).startsWith(id)); } d.close(); } }, ids.tagged);
  ok('kept beside the text', (await count()).includes(`${ids.tagged}:toc`), await count());

  await open('plain'); await p.keyboard.press('Control+Shift+C'); await p.waitForSelector('.panel.open'); await p.waitForTimeout(500);
  ok('neither outline nor tags: it says so', (await p.$eval('.panel.open .panel-body', (e) => e.innerText)).includes('no table of contents')); await close();
  ok('no page errors', !errors.length, errors);
  await b.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
