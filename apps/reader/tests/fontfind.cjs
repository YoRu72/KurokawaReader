// node tests/fontfind.cjs en|ar: finding fonts from the Reader (src/fontfind), on a phone and on a computer, against a
// server on this machine standing in for the places fonts come from — made-up names, the bytes of the app's own bundled
// fonts renamed (no real site is asked, no real font downloaded):
//  1. a book that names fonts it does not hold: nothing asked at opening; its Arabic drawn in the app's own page font;
//     how many are missing said in the reading options; one button looks for all of them, each then stands as it is —
//     found and drawn at once, in no place, in a file only another reader opens; nothing kept before it is said so;
//  2. one kept: after a reload with every place gone it is put in as the book opens, no request made;
//  3. found by name, tried on the open page (nothing stored), given back, then kept for this book alone; another book
//     keeps its font; a damaged file and a place that shows a check said plainly, with a way out;
//  4. only the font's name ever leaves; the family the owner bans is neither asked for nor shown;
//  5. My fonts: samples in the words of the open book, a script's chip puts it in force and takes it out, removed, given back;
//  6. a folder of fonts: what is there told, one taken; (a computer's browser)
//  7. a PDF whose font is not in it is drawn with the reader's own of that name; left as it is when he says so;
//  8. a file added by hand for a name the book lacks is put in at once; six hundred fonts are shown a page at a time.
// KR_DIST: another build; KR_SHOTS: screenshots (deviceScaleFactor 2) there.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os'); const esbuild = require('esbuild');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en'; const ROOT = path.resolve(__dirname, '..'); const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.join(ROOT, 'dist'); const SHOTS = process.env.KR_SHOTS ? path.resolve(process.env.KR_SHOTS) : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x)?.slice(0, 700))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-fontfind-'));
const src = fs.readFileSync(path.join(ROOT, `src/i18n/${LANG}.ts`), 'utf8'); const S = (k) => { const m = new RegExp(`(?:\\n  |, )${k}: (["'])((?:\\\\.|(?!\\1).)*)\\1,`).exec(src); if (!m) throw new Error(`no string ${k}`); return m[2].replace(/\\(.)/g, '$1'); };

/* ---------- made-up fonts: the app's own bundled faces under another name, one weight ---------- */
const web = (() => { const code = esbuild.buildSync({ entryPoints: [path.join(ROOT, '../../shared/font-ts/webfont.ts')], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'error' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports; })();
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16BE(v & 0xffff); return b; };
const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] ?? 0) << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0; return s; };
async function renamed(file, family) {
  const f = Buffer.from(await web.toSfnt(new Uint8Array(fs.readFileSync(path.join(ROOT, 'src/assets/fonts', file))))); const n = f.readUInt16BE(4); const drop = ['fvar', 'gvar', 'avar', 'HVAR', 'MVAR', 'VVAR', 'STAT', 'DSIG', 'cvar'];
  const words = [[1, family], [2, 'Regular'], [4, family], [6, family.replace(/ /g, '')], [13, 'SIL Open Font License 1.1']].map(([id, s]) => [id, Buffer.from(s, 'utf16le').swap16()]); let off = 0; const recs = words.map(([id, s]) => { const r = Buffer.concat([u16(3), u16(1), u16(0x409), u16(id), u16(s.length), u16(off)]); off += s.length; return r; });
  const name = Buffer.concat([u16(0), u16(words.length), u16(6 + words.length * 12), ...recs, ...words.map(([, s]) => s)]);
  const tables = Array.from({ length: n }, (_, i) => { const r = 12 + i * 16; const tag = f.toString('latin1', r, r + 4); return [tag, tag === 'name' ? name : f.subarray(f.readUInt32BE(r + 8), f.readUInt32BE(r + 8) + f.readUInt32BE(r + 12))]; }).filter(([tag]) => !drop.includes(tag)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const dir = Buffer.alloc(12 + tables.length * 16); f.copy(dir, 0, 0, 4); dir.writeUInt16BE(tables.length, 4); let at = dir.length; const out = [dir];
  tables.forEach(([tag, d], i) => { const r = 12 + i * 16; dir.write(tag, r, 'latin1'); dir.writeUInt32BE(sum(d), r + 4); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(d.length, r + 12); const p = Buffer.alloc((d.length + 3) & ~3); d.copy(p); out.push(p); at += p.length; }); return Buffer.concat(out);
}

/* ---------- the places fonts come from ---------- */
let down = false; const asked = []; let FONTS = {}; let base = '', other = '';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname);
  if (p.startsWith('/place/')) {
    asked.push({ url: req.url, q: u.searchParams.get('q'), headers: req.headers, method: req.method }); res.setHeader('Access-Control-Allow-Origin', '*'); if (down) { req.socket.destroy(); return; }
    if (p === '/place/two') { res.statusCode = 403; return res.end('<title>Just a moment...</title>'); }
    if (p === '/place/one') { const q = (u.searchParams.get('q') ?? '').toLowerCase().replace(/[^a-z\u0600-\u06ff]/g, ''); res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(Object.entries(FONTS).filter(([n]) => q && n.toLowerCase().replace(/ /g, '').includes(q.slice(0, 5))).map(([n, f]) => ({ id: n.replace(/ /g, '-'), family: n, license: 'SIL Open Font License', subsets: [f.script], weights: [400], size: f.bytes.length })))); }
    if (p.startsWith('/place/font/')) { const n = p.slice(12).replace(/-/g, ' '), f = FONTS[n]; if (!f) { res.statusCode = 404; return res.end(); } res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ id: n.replace(/ /g, '-'), family: n, subsets: [f.script], weights: [400], styles: ['normal'], variants: { 400: { normal: { [f.script]: { url: { ttf: `${base}place/file/${encodeURIComponent(n)}.ttf` } } } } } })); }
    const f = FONTS[p.slice('/place/file/'.length, -4)]; if (!f) { res.statusCode = 404; return res.end(); } res.setHeader('Content-Type', 'font/ttf'); res.setHeader('Content-Length', f.bytes.length); return res.end(f.bytes);
  }
  let f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res);
});
/** (In the page, before the app.) */
const places = ([one, two, lang]) => {
  // (One an open catalogue with an index, the other a site of pages, which shows a check.)
  const src = (id, label, origin, more) => ({ id, label, origin, hosts: [new URL(origin).host], scripts: ['all'], ...more }); const q = encodeURIComponent;
  // (The run's own network has no way out, and says so.)
  Object.defineProperty(navigator, 'onLine', { get: () => true });
  window.__krFontSources = [src('one', 'Place One', one, { kind: 'catalogue', list: (n) => `/place/one?q=${q(n)}`, one: (id) => `/place/font/${id}` }), src('two', 'Place Two', two, { search: (n) => `/place/two?q=${q(n)}`, pickResult: () => null, pickFile: () => null })];
  if (!localStorage.getItem('kr.lang')) { localStorage.setItem('kr.lang', lang); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never', publisherStyles: true })); }
};

/* ---------- the books ---------- */
const AR = 'كان النهر يجري قرب المدينة القديمة، والناس في بيوتهم يقرؤون كتبهم على ضوء القناديل.'; const EN = 'The river ran past the old city, and the people in their houses read their books by lamplight.';
async function epub(file, title, css) {
  const JSZip = require(path.join(ROOT, 'node_modules/jszip')); const z = new JSZip(); z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const ar = (i) => `<p class="ar" dir="rtl" lang="ar">${AR} ${i}</p>`, en = (i) => `<p class="en">${EN} ${i}</p>`; const body = Array.from({ length: 24 }, (_, i) => (LANG === 'ar' ? i % 4 !== 3 : i % 4 === 3) ? ar(i) : en(i)).join('');
  z.file('OEBPS/style.css', css); z.file('OEBPS/fonts/scrambled.otf', Buffer.from(Array.from({ length: 900 }, (_, i) => (i * 73 + 41) & 255)));
  z.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body><h2>${LANG === 'ar' ? 'النهر' : 'The River'}</h2>${body}<p class="note">A note at the end of it.</p></body></html>`);
  z.file('OEBPS/nav.xhtml', '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li></ol></nav></body></html>');
  z.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">kr-${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>${LANG}</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/><item id="f" href="fonts/scrambled.otf" media-type="font/otf"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`);
  fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })); return file;
}
function pdf(file) {
  const text = Array.from({ length: 16 }, (_, i) => `1 0 0 1 60 ${740 - i * 34} Tm (${i % 3 ? 'The river ran past the old city by lamplight' : 'and the people in their houses read'} ${i + 1}) Tj`).join('\n'); const stream = `BT /F1 20 Tf\n${text}\nET`; const widths = Array.from({ length: 95 }, () => 520).join(' ');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, `<< /Type /Font /Subtype /TrueType /BaseFont /ZetaText /FirstChar 32 /LastChar 126 /Widths [${widths}] /Encoding /WinAnsiEncoding /FontDescriptor 6 0 R >>`, '<< /Type /FontDescriptor /FontName /ZetaText /Flags 34 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>', '<< /Title (River Pages) >>'];
  let out = '%PDF-1.4\n'; const at = []; objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; }); const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${x}\n%%EOF`; fs.writeFileSync(file, out, 'latin1'); return file;
}

/* ---------- the page ---------- */
const inDb = (p, store, keys) => p.evaluate(([store, keys]) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const s = r.result.transaction(store).objectStore(store); const q = keys ? s.getAllKeys() : s.getAll(); q.onsuccess = () => { res(q.result); r.result.close(); }; }; }), [store, keys]);
const keptFiles = async (p) => (await inDb(p, 'files', true)).filter((k) => String(k).startsWith('font:'));
async function bring(p, file, title) {
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.setInputFiles('.library-view input[type=file]', [file]);
  for (let i = 0; i < 240; i++) { const b = (await inDb(p, 'books')).find((x) => x.title.includes(title)); if (b) return b.id; await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s?.querySelector('.sheet-actions button, button.btn')?.click(); }); await p.waitForTimeout(250); } throw new Error(`not imported: ${title}`);
}
const open = async (p, id, sel = '.reader-flow .kr-content >> visible=true') => { await p.evaluate(() => { document.querySelectorAll('.sheet-close').forEach((x) => x.click()); location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.evaluate((id) => { location.hash = `#/read/${id}`; }, id); await p.waitForSelector(sel, { timeout: 60000 }); };
const until = async (p, fn, arg, ms = 20000) => { try { await p.waitForFunction(fn, arg, { timeout: ms }); return true; } catch { return false; } };
async function options(p) {
  if (await p.$('.panel.open .options-grid')) return; await p.keyboard.press('Control+Shift+v'); await p.waitForSelector('.panel.open .options-grid', { timeout: 4000 }).catch(() => {});
  if (!(await p.$('.panel.open .options-grid'))) { await p.evaluate(() => document.querySelector('.reader-flow, .pdf-page')?.click()); const b = await p.waitForSelector('[data-act="options"]', { timeout: 5000 }).catch(() => null); if (b) await b.click(); await p.waitForSelector('.panel.open .options-grid', { timeout: 10000 }); }
}
const act = (p, sel) => p.evaluate((sel) => { const b = document.querySelector(sel); b?.scrollIntoView({ block: 'center' }); b?.click(); return !!b; }, sel);
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('.ff-sheet .ff-row')].map((r) => ({ name: r.querySelector('b')?.textContent, state: r.dataset.state ?? r.dataset.try ?? '', text: r.textContent, acts: [...r.querySelectorAll('[data-act]')].map((b) => b.dataset.act), sample: r.querySelector('.ff-sample')?.textContent ?? '', css: r.querySelector('.ff-sample')?.style.fontFamily ?? '' })));
const state = (p, name, want, ms) => until(p, ([n, w]) => { const r = [...document.querySelectorAll('.ff-sheet .ff-row')].find((x) => x.querySelector('b')?.textContent === n); return !!r && w.includes(r.dataset.state ?? r.dataset.try ?? ''); }, [name, want], ms);
const worn = (p, fam) => p.evaluate((fam) => [...document.fonts].filter((f) => f.family.replace(/^['"]|['"]$/g, '') === fam && f.status === 'loaded').length, fam);
/** Whether text set in that name is really drawn in a font of that name: as wide as no stand-in is. */
const drawn = (p, fam, line) => p.evaluate(([fam, line]) => { const c = document.createElement('canvas').getContext('2d'); return ['monospace', 'serif'].every((g) => { c.font = `40px ${g}`; const w = c.measureText(line).width; c.font = `40px "${fam}", ${g}`; return Math.abs(c.measureText(line).width - w) > 1; }); }, [fam, line]);
const fontOf = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(`.reader-flow .kr-content ${sel}`); return e ? getComputedStyle(e).fontFamily : ''; }, sel);
const shoot = async (p, name) => { if (!SHOTS) return; await until(p, () => ![...document.querySelectorAll('.toast')].some((x) => x.getBoundingClientRect().height > 0), undefined, 7000); await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${name}-${LANG}.png`) }); };
const small = (p) => p.evaluate(() => [...document.querySelectorAll('.ff-sheet button, .ff-bar button, .ff-sheet a')].map((b) => [b.textContent.trim().slice(0, 24) || b.getAttribute('aria-label'), b.getBoundingClientRect()]).filter(([, r]) => r.height && (r.height < 47.5 || r.width < 47.5)).map(([t, r]) => [t, Math.round(r.width), Math.round(r.height)]));
const wide = (p) => p.evaluate(() => { const b = document.querySelector('.ff-sheet .sheet-body'); return b ? b.scrollWidth - b.clientWidth : 0; });

(async () => {
  FONTS = { 'Zeta Text': { bytes: await renamed('Gelasio.woff2', 'Zeta Text'), script: 'latin' }, 'Zeta Hand': { bytes: await renamed('Vollkorn.woff2', 'Zeta Hand'), script: 'latin' }, 'Omega Naskh': { bytes: await renamed('NotoNaskhArabic-Variable.woff2', 'Omega Naskh'), script: 'arabic' }, 'Broken Made': { bytes: Buffer.from('not a font at all, only words that say so '.repeat(80)), script: 'latin' }, Amiri: { bytes: Buffer.alloc(900), script: 'arabic' } };
  FONTS['Zeta Hand'].kappa = await renamed('Vollkorn.woff2', 'Kappa Titles');
  await new Promise((r) => server.listen(0, r)); const port = server.address().port; base = `http://127.0.0.1:${port}/`; other = `http://localhost:${port}/`;
  const CSS = `@font-face { font-family: "Zeta Text"; src: url(fonts/zeta.otf); } @font-face { font-family: "Locked Face"; src: url(fonts/scrambled.otf); } p.en { font-family: "Zeta Text", serif; } p.ar { font-family: "Omega Naskh", serif; } h2 { font-family: "Kappa Titles", serif; } .note { font-family: "Locked Face", serif; } body { font-family: serif; margin: 1em; }`;
  const one = await epub(path.join(TMP, 'one.epub'), 'River One', CSS), two = await epub(path.join(TMP, 'two.epub'), 'River Two', 'p { margin: .6em 0; }'), three = pdf(path.join(TMP, 'three.pdf'));
  const dir = path.join(TMP, 'Shared fonts'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'ZetaHand.ttf'), FONTS['Zeta Hand'].bytes); fs.writeFileSync(path.join(dir, 'OmegaNaskh.ttf'), FONTS['Omega Naskh'].bytes); fs.writeFileSync(path.join(dir, 'spoilt.ttf'), FONTS['Broken Made'].bytes);
  const br = await chromium.launch(); const errors = [];
  for (const kind of ['phone', 'pc']) {
    asked.length = 0; down = false; const L = `${kind}:`;
    const ctx = await br.newContext(kind === 'phone' ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: LANG } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: LANG });
    await ctx.addInitScript(places, [base.slice(0, -1), other.slice(0, -1), LANG]); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind}: ${e.message}`)); await p.goto(base); await p.waitForSelector('.library-view');
    const b1 = await bring(p, one, 'River One'), b2 = await bring(p, two, 'River Two'), b3 = await bring(p, three, kind === 'x' ? '' : 'three').catch(() => bring(p, three, 'River Pages'));

    /* 1. a book's missing fonts */
    await open(p, b1); await until(p, () => [...document.fonts].some((f) => f.family.replace(/^['"]|['"]$/g, '') === 'Omega Naskh' && f.status === 'loaded'), undefined, 12000);
    ok(`${L} opened: nothing asked, its Arabic under the missing name drawn in the app's own page font, joined as it should be`, !asked.length && (await worn(p, 'Omega Naskh')) === 1 && (await worn(p, 'Zeta Text')) === 0 && /Omega Naskh/.test(await fontOf(p, 'p.ar')), [asked.length, await fontOf(p, 'p.ar')]);
    await options(p); ok(`${L} the reading options say how many are missing`, await until(p, () => !!document.querySelector('.panel.open [data-act="book-fonts"]')) && /[4٤]/.test(await p.textContent('.panel.open [data-act="book-fonts"]')), await p.evaluate(() => document.querySelector('.panel.open [data-act="book-fonts"]')?.textContent));
    await p.evaluate(() => document.querySelector('.panel.open [data-act="book-fonts"]')?.scrollIntoView({ block: 'center' })); await shoot(p, `options-${kind}`);
    await act(p, '.panel.open [data-act="book-fonts"]'); await p.waitForSelector('.ff-sheet .ff-row[data-lack]'); let l = await rows(p);
    ok(`${L} this book: every missing font by its name, with the words it draws`, l.map((x) => x.name).sort().join() === 'Kappa Titles,Locked Face,Omega Naskh,Zeta Text' && l.every((x) => x.text.length > x.name.length + 12) && l.find((x) => x.name === 'Locked Face').text.includes(S('ffLocked')), l.map((x) => [x.name, x.state, x.text]));
    ok(`${L} nothing smaller than a thumb, nothing cut at the side`, (kind === 'pc' || !(await small(p)).length) && (await wide(p)) <= 0, [await small(p), await wide(p)]); await shoot(p, `book-missing-${kind}`);
    await act(p, '.ff-sheet [data-act="ff-all"]'); const all = (await state(p, 'Zeta Text', ['found'])) && (await state(p, 'Omega Naskh', ['found'])) && (await state(p, 'Kappa Titles', ['no', 'check'])) && (await state(p, 'Locked Face', ['no', 'check'])); l = await rows(p);
    ok(`${L} one button: the two that a place has found, the others said not to be had, each with a way on`, all && l.filter((x) => x.state !== 'found').every((x) => x.acts.length >= 1 && x.text.length > x.name.length + 8), l.map((x) => [x.name, x.state, x.acts, x.text]));
    ok(`${L} … drawn on the page at once under the names the book uses, none kept yet`, (await worn(p, 'Zeta Text')) === 1 && (await worn(p, 'Omega Naskh')) === 1 && (await drawn(p, 'Zeta Text', 'The river ran')) && (await drawn(p, 'Omega Naskh', 'كان النهر يجري')) && !(await keptFiles(p)).length, [await drawn(p, 'Zeta Text', 'The river ran'), await drawn(p, 'Omega Naskh', 'كان النهر يجري'), await worn(p, 'Zeta Text'), await keptFiles(p)]); await shoot(p, `book-found-${kind}`);
    await act(p, '.ff-row[data-lack="zetatext"] [data-act="ff-keep"]'); ok(`${L} kept when said so: stored, in force for that name`, await state(p, 'Zeta Text', ['here']) && (await keptFiles(p)).length === 1, await keptFiles(p));

    /* 2. the next opening, nobody there */
    down = true; const n0 = asked.length; await p.reload(); await p.waitForSelector('.reader-flow .kr-content >> visible=true', { timeout: 60000 }); ok(`${L} opened again with every place gone: the kept one put in, nothing asked`, await until(p, () => [...document.fonts].some((f) => f.family.replace(/^['"]|['"]$/g, '') === 'Zeta Text' && f.status === 'loaded')) && asked.length === n0, asked.slice(n0)); down = false;

    /* 3. found by name, tried on the page */
    await open(p, b2); await options(p); await act(p, '.panel.open [data-act="find-font"]'); await p.waitForSelector('.ff-sheet .ff-kinds'); await shoot(p, `find-kinds-${kind}`); ok(`${L} Find opens on the kinds, by script; nothing cut`, (await p.$$('.ff-sheet [data-idea]')).length >= 15 && (kind === 'pc' || !(await small(p)).length) && (await wide(p)) <= 0, await small(p));
    const seek = async (q) => { await p.fill('.ff-field input', q); await p.press('.ff-field input', 'Enter'); return until(p, () => !document.querySelector('.ff-sheet .ff-status .ff-ring') && !document.querySelector('.ff-sheet .ff-wait')); };
    await seek('Zeta'); l = await rows(p); ok(`${L} by a part of its name: the one here marked so with a sample, the other to be tried`, l.map((x) => x.name).join() === 'Zeta Text,Zeta Hand' && l[0].state === 'here' && l[0].text.includes(S('ffHere')) && l[0].sample.length > 10 && l[1].acts.join() === 'ff-try', l); await shoot(p, `find-results-${kind}`);
    const before = await p.evaluate(() => [localStorage.getItem('kr.visual'), localStorage.getItem('kr.bookVisual')].join()); const f0 = await fontOf(p, 'p.en'); const files0 = (await keptFiles(p)).length;
    await act(p, '.ff-row[data-family="Zeta Hand"] [data-act="ff-try"]'); await p.waitForSelector('html.ff-trying .ff-bar', { timeout: 20000 }); await p.waitForTimeout(300); const f1 = await fontOf(p, 'p.en');
    ok(`${L} tried: the open page itself drawn in it, the list out of the way, nothing stored`, /kf-try/.test(f1) && f1 !== f0 && !(await p.isVisible('.ff-sheet')) && before === await p.evaluate(() => [localStorage.getItem('kr.visual'), localStorage.getItem('kr.bookVisual')].join()) && (await keptFiles(p)).length === files0, [f0, f1]); ok(`${L} … its bar within reach, whole`, (kind === 'pc' || !(await small(p)).length) && await p.evaluate(() => { const r = document.querySelector('.ff-bar').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1; }), await small(p)); await shoot(p, `try-on-page-${kind}`);
    await p.keyboard.press('Escape'); ok(`${L} given back: the page as it was, the list where it was`, await until(p, () => !document.documentElement.classList.contains('ff-trying')) && (await fontOf(p, 'p.en')) === f0 && await p.isVisible('.ff-sheet .ff-row[data-family="Zeta Hand"]'), await fontOf(p, 'p.en'));
    await act(p, '.ff-row[data-family="Zeta Hand"] [data-act="ff-try"]'); await p.waitForSelector('.ff-bar'); await act(p, '.ff-bar [data-scope="book"]'); await act(p, '.ff-bar [data-act="ff-keep"]'); await until(p, () => !document.querySelector('.ff-bar') && !document.querySelector('.ff-sheet')); await p.waitForTimeout(300);
    const kept = await p.evaluate(() => ({ all: JSON.parse(localStorage.getItem('kr.visual') ?? '{}').latinFont ?? '', book: Object.values(JSON.parse(localStorage.getItem('kr.bookVisual') ?? '{}')).map((x) => x.latinFont) })); ok(`${L} kept for this book: in force here, the other books' font untouched`, /^custom:/.test(kept.book.join('')) && !/^custom:/.test(kept.all) && (await fontOf(p, 'p.en')) !== f0 && (await keptFiles(p)).length === files0 + 1, [kept, await fontOf(p, 'p.en')]);
    await options(p); await act(p, '.panel.open [data-act="find-font"]'); await p.waitForSelector('.ff-sheet .ff-field'); await seek('Broken Made'); await act(p, '.ff-row[data-family="Broken Made"] [data-act="ff-try"]'); await state(p, 'Broken Made', ['no']); l = await rows(p);
    ok(`${L} a file that is no font: said, with «Try again», the page untouched`, l[0]?.state === 'no' && l[0].text.includes(S('tryAgain')) && !(await p.$('.ff-bar')), l[0]); const checked = await p.textContent('.ff-sheet .ff-status'); ok(`${L} the place that shows a check: told, not asked again by itself, after a restart neither`, checked.trim().length > 0 && !asked.slice(n0).some((a) => a.url.startsWith('/place/two')), [checked, asked.slice(n0).map((a) => a.url)]);
    await seek('Qqqq Nothing'); ok(`${L} nothing of that name: said, with a way on`, (await p.textContent('.ff-sheet .ff-list')).includes(S('ffNone')), await p.textContent('.ff-sheet .ff-list')); await shoot(p, `find-none-${kind}`);

    /* 4. what left the device */
    const n1 = asked.length; await seek('Amiri'); l = await rows(p); ok(`${L} the banned family: not asked for, not shown`, asked.length === n1 && !l.some((x) => /amiri/i.test(x.name)), [asked.slice(n1).map((a) => a.url), l.map((x) => x.name)]);
    const names = [...new Set(asked.map((a) => a.q).filter(Boolean))]; ok(`${L} only names left: no word of the book, plain reads without a page's cookies`, names.every((q) => /^(Zeta( Text| Hand)?|Omega Naskh|Kappa Titles|Locked Face|Broken Made|Qqqq Nothing|Kappa|Locked|Omega)$/i.test(q)) && asked.every((a) => a.method === 'GET' && !a.headers.cookie && !a.headers.authorization), names);

    /* 5. my fonts */
    await act(p, '.ff-tabs [data-tab="mine"]'); await p.waitForSelector('.ff-sheet .ff-row[data-font]'); l = await rows(p); const inBook = await p.evaluate(() => document.querySelector('.reader-flow').textContent.replace(/\s+/g, ' '));
    ok(`${L} my fonts: each in the words of the open book where it has their letters`, l.length === 2 && l.every((x) => x.css && x.sample.length > 10 && inBook.includes(x.sample.trim().slice(0, 30))), l.map((x) => [x.name, x.sample])); await shoot(p, `mine-${kind}`);
    const chip = (name) => p.evaluate((name) => { const r = [...document.querySelectorAll('.ff-sheet .ff-row')].find((x) => x.querySelector('b').textContent === name); const b = r?.querySelector('[data-hand="latin"]'); const on = b?.getAttribute('aria-pressed'); b?.click(); return on; }, name);
    const was = await chip('Zeta Text'); await p.waitForTimeout(200); const f2 = await fontOf(p, 'p.en'); const id = await p.evaluate(() => [...document.querySelectorAll('.ff-sheet .ff-row')].find((x) => x.querySelector('b').textContent === 'Zeta Text').dataset.font); ok(`${L} a script's chip: that font in force for it at once, the one before out`, was === 'false' && await p.evaluate(([id]) => Object.values(JSON.parse(localStorage.getItem('kr.bookVisual') ?? '{}')).some((x) => x.latinFont === `custom:${id}`), [id]) && !!f2, [was, f2]);
    await p.evaluate(() => { const r = [...document.querySelectorAll('.ff-sheet .ff-row')].find((x) => x.querySelector('b').textContent === 'Zeta Hand'); r.querySelector('.ff-acts > .icon-btn').click(); }); ok(`${L} removed: gone from the list and the device`, await until(p, () => document.querySelectorAll('.ff-sheet .ff-row[data-font]').length === 1) && (await keptFiles(p)).length === 1, await keptFiles(p));
    const take = () => p.evaluate(() => { const r = [...document.querySelectorAll('.ff-sheet .ff-row')].find((x) => x.querySelector('b').textContent === 'Zeta Hand'); r.querySelector('.ff-acts > .icon-btn').click(); });
    await until(p, () => !!document.querySelector('.toast.has-action')); await p.evaluate((w) => [...document.querySelectorAll('.toast button')].find((b) => b.textContent.trim() === w)?.click(), S('undo')); ok(`${L} … and given back whole by Undo`, await until(p, () => document.querySelectorAll('.ff-sheet .ff-row[data-font]').length === 2) && (await keptFiles(p)).length === 2, await keptFiles(p));
    await take(); await until(p, () => document.querySelectorAll('.ff-sheet .ff-row[data-font]').length === 1); await p.waitForTimeout(300);

    /* 6. a folder of fonts */
    if (kind === 'pc') {
      await p.evaluate((files) => { const mk = (name, b64) => ({ kind: 'file', name, getFile: async () => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name) }); window.showDirectoryPicker = async () => ({ kind: 'directory', name: 'Shared fonts', values: async function* () { for (const [n, b] of files) yield mk(n, b); }, entries: async function* () { for (const [n, b] of files) yield [n, mk(n, b)]; }, [Symbol.asyncIterator]: async function* () { for (const [n, b] of files) yield [n, mk(n, b)]; } }); }, fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n)).toString('base64')]));
      await act(p, '.ff-sheet [data-act="ff-folder"]'); await p.waitForSelector('.ff-folder [data-act="ff-pick"]'); await shoot(p, `folder-empty-${kind}`); await act(p, '.ff-folder [data-act="ff-pick"]'); await until(p, () => document.querySelectorAll('.ff-folder .ff-row').length === 2 && !document.querySelector('.ff-folder .ff-ring')); await until(p, () => document.querySelectorAll('.ff-folder .ff-sample').length === 2, undefined, 8000); await shoot(p, `folder-${kind}`);
      const t = await p.textContent('.ff-folder .sheet-body'); ok(`${L} a folder: its fonts each with a line, the damaged one counted`, /Zeta Hand/.test(t) && /Omega Naskh/.test(t) && t.includes(S('ffBadN').split('{n}').pop().trim().slice(0, 6)), t); ok(`${L} … the Arabic one in Arabic words, the Latin one in Latin ones`, await p.evaluate(() => { const x = (n) => document.querySelector(`.ff-folder .ff-row[data-family="${n}"] .ff-sample`)?.textContent ?? ''; return /[\u0600-\u06ff]{3}/.test(x('Omega Naskh')) && /[a-z]{3}/i.test(x('Zeta Hand')); }));
      await act(p, '.ff-folder .ff-row[data-family="Omega Naskh"] [data-act="ff-take"]'); ok(`${L} one taken: among the reader's own`, await until(p, () => document.querySelector('.ff-folder .ff-row[data-family="Omega Naskh"]')?.textContent.length > 0 && !!document.querySelector('.ff-folder .ff-have')) && (await keptFiles(p)).length === 2, await keptFiles(p)); await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('.ff-folder'));
    }

    /* 7. a PDF without its font */
    await open(p, b3, '.pdf-page canvas >> visible=true'); await p.waitForTimeout(3500); const ink = () => p.evaluate(() => { const c = [...document.querySelectorAll('.pdf-page canvas')].find((x) => x.width > 100); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) { n++; h = (h * 31 + i) | 0; } return { h, n }; });
    const mine = await ink(); await shoot(p, `pdf-${kind}`); await p.keyboard.press('v'); await p.waitForSelector('.panel.open [data-act="book-fonts"]', { timeout: 10000 }).catch(() => undefined); await act(p, '.panel.open [data-act="book-fonts"]'); await p.waitForSelector('.ff-sheet .ff-row[data-lack]', { timeout: 15000 }).catch(() => undefined); l = await rows(p);
    ok(`${L} a PDF: the font it names and does not hold, drawn with the reader's own of that name`, l.length === 1 && l[0].name === 'Zeta Text' && l[0].state === 'here' && mine.n > 500, [l, mine]); await shoot(p, `pdf-fonts-${kind}`); await act(p, '.ff-row[data-lack] [data-act="ff-leave"]'); await state(p, 'Zeta Text', ['left']); await p.waitForTimeout(1500); const plain = await ink(); ok(`${L} … left as it is when he says so: the page drawn again without it`, plain.n > 500 && plain.h !== mine.h, [mine, plain]);
    /* 8. a font its site gives only by hand, added as a file while the book is open; hundreds of fonts */
    await open(p, b1); await options(p); ok(`${L} the options opened with the book: its missing fonts said once they are counted`, await until(p, (n) => n.some((x) => (document.querySelector('.panel.open [data-act="book-fonts"]')?.textContent ?? '').includes(x)), kind === 'pc' ? ['2', '٢'] : ['3', '٣'])); // (On the computer one more was taken from the folder.)
    await act(p, '.panel.open [data-act="book-fonts"]'); await p.waitForSelector('.ff-sheet .ff-row[data-lack]'); await act(p, '.ff-tabs [data-tab="mine"]'); await p.waitForSelector('.ff-sheet input[type=file]', { state: 'attached' });
    await p.setInputFiles('.ff-sheet input[type=file]', [{ name: 'KappaTitles.ttf', mimeType: 'font/ttf', buffer: FONTS['Zeta Hand'].kappa }]); await until(p, () => [...document.querySelectorAll('.ff-sheet .ff-row[data-font] b')].some((x) => x.textContent === 'Kappa Titles')); await act(p, '.ff-tabs [data-tab="book"]');
    ok(`${L} a file added in My fonts for a name the book lacks: put in at once`, await state(p, 'Kappa Titles', ['here'], 5000) && await until(p, () => [...document.fonts].some((f) => f.family.replace(/^['"]|['"]$/g, '') === 'Kappa Titles' && f.status === 'loaded'), undefined, 5000), await rows(p));
    await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const d = r.result, tx = d.transaction(['meta', 'files'], 'readwrite'), m = tx.objectStore('meta'), f = tx.objectStore('files'); const g = m.get('fonts'); g.onsuccess = () => { const l = g.result, one = l[0]; const b = f.get(`font:${one.id}`); b.onsuccess = () => { for (let i = 0; i < 600; i++) { l.push({ ...one, id: `many${i}`, family: `KR-many${i}`, name: `Made ${i}`, names: [`Made ${i}`], sha: `s${i}`, at: 1000 + i }); f.put(b.result, `font:many${i}`); } m.put(l, 'fonts'); }; }; tx.oncomplete = () => { d.close(); res(); }; }; }));
    await p.reload(); await p.waitForSelector('.reader-flow .kr-content >> visible=true', { timeout: 60000 }); await options(p); const many = await p.evaluate(() => [...document.querySelectorAll('.panel.open .segmented button')].filter((b) => /^Made \d/.test(b.textContent)).length);
    await act(p, '.panel.open [data-act="my-fonts"]'); await p.waitForSelector('.ff-sheet .ff-row[data-font]'); await p.waitForTimeout(400); const shownN = await p.$$eval('.ff-sheet .ff-row[data-font]', (l) => l.length); await act(p, '.ff-sheet [data-act="ff-more"]'); const nextN = await p.$$eval('.ff-sheet .ff-row[data-font]', (l) => l.length);
    ok(`${L} six hundred fonts: a page of rows at a time, the options' own list short, with the way to them all`, many > 0 && many <= 12 && shownN === 24 && nextN === 48, [many, shownN, nextN]);
    await ctx.close();
  }
  ok('no error on the page', !errors.length, errors); await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true }); console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
