// What the tests of PDF → Word with made-up PDFs share: the app served from a build, sheets to set lines on with the standard fonts, a conversion through the
// app's own window as a reader makes it, and the pages LibreOffice makes of the result. KR_DIST=<dir>: another build; KR_SETUP_SAVE=<dir>: keeps the files.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os'); const { execSync } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib'); const JSZip = require('jszip');
const faults = require('./order.cjs'); const { textOf, letters, blocks, asked } = require('./said.cjs'); const { carried } = require('./carried.cjs');
const DIST = path.resolve(process.env.KR_DIST || path.join(__dirname, '../../dist')), KEEP = process.env.KR_SETUP_SAVE && path.resolve(process.env.KR_SETUP_SAVE); if (KEEP) fs.mkdirSync(KEEP, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p2d-setup-'));
const haveSoffice = (() => { try { execSync('soffice --version', { stdio: 'ignore' }); return true; } catch { return false; } })();

// ---- the PDFs ----
const SOME = 'lantern harbour of morning the orchard quiet and copper meadow a thunder market in velvet stranger letter to winter bridge promise island paper by river'.split(' ');
/** So many words, no text like another. */
const prose = (from, n) => { const w = Array.from({ length: n }, (_x, i) => SOME[(from * 7 + i * 5 + ((i * i) >> 3)) % SOME.length]).join(' '); return `${w[0].toUpperCase()}${w.slice(1)}.`; };
const wrap = (text, f, size, room) => { const out = []; let cur = ''; for (const w of text.split(' ')) { const t = cur ? `${cur} ${w}` : w; if (cur && f.widthOfTextAtSize(t, size) > room) { out.push(cur); cur = w; } else cur = t; } return [...out, cur]; };
async function book() {
  const doc = await PDFDocument.create(), f = await doc.embedFont(StandardFonts.TimesRoman), fb = await doc.embedFont(StandardFonts.TimesRomanBold);
  /** Lines from `y` down, justified but the last; the place under them. */
  const para = (p, lines, { x = 72, y, w = 451, size = 11, step = 14, last = true }) => lines.reduce((at, l, i) => {
    const ws = l.split(' '), ink = ws.reduce((n, t) => n + f.widthOfTextAtSize(t, size), 0), gap = last && i === lines.length - 1 ? f.widthOfTextAtSize(' ', size) : (w - ink) / (ws.length - 1);
    let to = x; for (const t of ws) { p.drawText(t, { x: to, y: at, size, font: f }); to += f.widthOfTextAtSize(t, size) + gap; } return at - step;
  }, y);
  const mid = (p, t, y, size, font = f) => p.drawText(t, { x: (595 - font.widthOfTextAtSize(t, size)) / 2, y, size, font });
  return { doc, f, fb, para, mid, sheet: () => doc.addPage([595, 842]) };
}
const save = async (doc, name) => { const file = path.join(tmp, `${name}.pdf`); fs.writeFileSync(file, await doc.save()); if (KEEP) fs.copyFileSync(file, path.join(KEEP, `${name}.pdf`)); return file; };

// ---- converting ----
async function convert(browser, file, lines) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, acceptDownloads: true }), page = await ctx.newPage(); page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.evaluate((lines) => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.convert', JSON.stringify({ docxResult: 'edit', ...(lines ? { docxLines: lines } : {}) })); }, lines); await page.reload(); await page.waitForSelector('.library-view');
    await page.setInputFiles('input[type=file]', [file]); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300); await (await page.$('.book-card')).dispatchEvent('contextmenu'); await page.waitForSelector('.sel-actions');
    if (!(await page.$('.sel-actions button:has-text("Convert")'))) { await page.click('.sel-actions button:has-text("More")'); await page.waitForSelector('.sheet'); await page.click('.sheet button:has-text("Convert")'); } else await page.click('.sel-actions button:has-text("Convert")');
    await page.waitForSelector('.convert-target'); await page.click('.convert-target:has-text("Word")'); await page.waitForSelector('.convert-result:not([hidden]) button', { timeout: 120000 });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.convert-result button:has-text("Save")')]);
    const docx = path.join(tmp, `${path.basename(file, '.pdf')}.docx`); await dl.saveAs(docx); if (KEEP) fs.copyFileSync(docx, path.join(KEEP, path.basename(docx)));
    const zip = await JSZip.loadAsync(fs.readFileSync(docx)), read = async (n) => (zip.file(n) ? zip.file(n).async('string') : ''), xml = await read('word/document.xml'), styles = await read('word/styles.xml'), notes = await read('word/footnotes.xml');
    const parts = Object.fromEntries(await Promise.all(Object.keys(zip.files).filter((n) => /^word\/(?:header|footer)\d+\.xml$/.test(n)).map(async (n) => [n, await read(n)])));
    return { docx, zip, xml, styles, notes, parts, of: asked(styles), blocks: blocks(xml).filter((b) => letters(textOf(b.xml))), bad: await faults(zip) };
  } finally { await ctx.close(); }
}
async function pagesIn(docx) {
  try { execSync(`cd "${tmp}" && soffice -env:UserInstallation=file://${tmp}/lo --headless --convert-to pdf --outdir "${tmp}/lo-out" "${docx}" >/dev/null 2>&1`, { timeout: 120000, env: await carried(docx, tmp) }); return +/Pages:\s+(\d+)/.exec(execSync(`pdfinfo "${path.join(tmp, 'lo-out', path.basename(docx, '.docx'))}.pdf"`).toString())[1]; } catch { return 0; }
}
/** Converts each of `made` — { name: { file, pages, lines?: 'printed' } } —, asks what holds for them all, then lets `look` ask what each is there for. */
async function run(make, look) {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const browser = await chromium.launch();
  try {
    const made = {}, out = {}; for (const f of make) Object.assign(made, { [f.name]: await f() });
    for (const [k, m] of Object.entries(made)) {
      const d = out[k] = await convert(browser, m.file, m.lines); ok(`${k}: its properties stand in the format's order (${d.bad.join('; ') || 'no fault'})`, !d.bad.length);
      if (haveSoffice) { const n = await pagesIn(d.docx); ok(`${k}: as many pages as the PDF (${n} of ${m.pages})`, n === m.pages); }
    }
    await look(made, out);
  } finally { await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
}

module.exports = { PDFDocument, StandardFonts, ok, prose, wrap, book, save, run: (make, look) => run(make, look).catch((e) => { console.error(e); process.exit(1); }) };
