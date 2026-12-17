// node tests/fontextras.cjs en|ar: the optional reading fonts (src/fontextras.ts, src/ui/options.ts, repo/reader/fonts.json),
// against a server on this machine standing in for the add-on repository and the fonts' upstreams — made-up names, the
// bytes of the app's own bundled fonts (no real font site is asked, no real font downloaded):
//  1. the catalogue's fonts are listed in the Visual Options' font lists, those not on the device with a download mark,
//     none of their files fetched before one is picked; a catalogue entry of the Amiri family is shown nowhere;
//  2. a font whose download fails (a checksum that differs, a file not found) leaves the font that was in force and
//     keeps nothing; the error said;
//  3. a font picked is fetched, kept, registered and applied to the reading text (Latin and Arabic);
//  4. with the upstream gone (every request to it refused), after a reload the kept font is still applied, no request
//     made for it;
//  5. removed: taken off the device and out of the document, the text back to the default font, listed to download again;
//  6. the bundled catalogue (repo/reader/fonts.json) is well formed, names no Amiri and has no font file beside it.
// Screenshots (deviceScaleFactor 2) in KR_SHOTS when given: the font lists on a phone (412 wide) and a computer, one with a
// font downloaded and applied.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os'); const crypto = require('crypto');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const ROOT = path.resolve(__dirname, '..');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.join(ROOT, 'dist');
const SHOTS = process.env.KR_SHOTS ? path.resolve(process.env.KR_SHOTS) : null;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-fontextras-'));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const strings = (lang) => { const src = fs.readFileSync(path.join(ROOT, `src/i18n/${lang}.ts`), 'utf8'); return (k) => { const m = new RegExp(`\\n  ${k}: (["'])((?:\\\\.|(?!\\1).)*)\\1,`).exec(src); if (!m) throw new Error(`no string ${k} in ${lang}`); return m[2].replace(/\\(.)/g, '$1'); }; };
const S = strings(LANG);

// The stand-in upstream: made-up fonts whose bytes are the app's own bundled faces.
const latinBytes = fs.readFileSync(path.join(ROOT, 'src/assets/fonts/Gelasio.woff2'));
const arabicBytes = fs.readFileSync(path.join(ROOT, 'src/assets/fonts/NotoNaskhArabic-Variable.woff2'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const FILES = { 'stub-serif.woff2': latinBytes, 'stub-naskh.woff2': arabicBytes, 'broken.woff2': latinBytes, 'amiri.woff2': arabicBytes };
let upstreamDown = false; const asked = []; let amiriAsked = false;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u.startsWith('/fx/')) {
    asked.push(u); if (/amiri/i.test(u)) amiriAsked = true;
    if (upstreamDown) { res.statusCode = 503; return res.end(); }
    if (u === '/fx/fonts.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(catalogue())); }
    const b = FILES[u.slice(4)]; if (!b) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', 'font/woff2'); res.setHeader('Content-Length', b.length); return res.end(b);
  }
  let f = path.join(DIST, u); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res);
});
let base = '';
const catalogue = () => ({ kurokawa: 'fonts', app: 'reader', format: 1, fonts: [
  { id: 'stubserif', name: 'Stub Serif', family: 'Stub Serif', script: 'latin', faces: [{ url: `${base}fx/stub-serif.woff2`, weight: '400', style: 'normal', size: latinBytes.length, sha256: sha(latinBytes) }] },
  { id: 'stubbroken', name: 'Stub Broken', family: 'Stub Broken', script: 'latin', faces: [{ url: `${base}fx/broken.woff2`, size: latinBytes.length, sha256: '0'.repeat(64) }] },
  { id: 'stubgone', name: 'Stub Gone', family: 'Stub Gone', script: 'latin', faces: [{ url: `${base}fx/not-there.woff2`, size: 1000 }] },
  { id: 'stubamiri', name: 'Amiri', family: 'Amiri', script: 'arabic', faces: [{ url: `${base}fx/amiri.woff2`, size: arabicBytes.length }] },
  { id: 'stubnaskh', name: 'Stub Naskh', family: 'Stub Naskh', script: 'arabic', faces: [{ url: `${base}fx/stub-naskh.woff2`, size: arabicBytes.length, sha256: sha(arabicBytes) }] },
] });

async function makeEpub(file) {
  const JSZip = require(path.join(ROOT, 'node_modules/jszip')); const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const body = Array.from({ length: 30 }, (_, i) => i % 5 === 2 ? `<p dir="rtl" lang="ar">[A${i}] كان النهر يجري قرب المدينة القديمة، والناس في بيوتهم يقرؤون كتبهم.</p>` : `<p>[P${i}] The river ran past the old city, and the people in their houses read their books.</p>`).join('');
  z.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en"><head><title>One</title></head><body><h2>One</h2>${body}</body></html>`);
  z.file('OEBPS/nav.xhtml', '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li></ol></nav></body></html>');
  z.file('OEBPS/content.opf', '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">kr-fx-1</dc:identifier><dc:title>Font Extras</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>');
  fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
const allBooks = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result); }; }));
const fileKeys = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAllKeys(); q.onsuccess = () => res(q.result.filter((k) => String(k).startsWith('font:extra:'))); }; }));
async function importFile(p, file) {
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', [file]);
  for (let i = 0; i < 200; i++) {
    const b = (await allBooks(p)).find((x) => /Font Extras/.test(x.title)); if (b) return b;
    await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s?.querySelector('.sheet-actions button, button.btn')?.click(); });
    await p.waitForTimeout(250);
  }
  throw new Error('not imported');
}
async function openReader(p, id) {
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view');
  await p.evaluate((id) => { location.hash = `#/read/${id}`; }, id);
  await p.waitForSelector('.reader-flow .kr-content >> visible=true', { timeout: 60000 });
}
async function openOptions(p) {
  await p.keyboard.press('Control+Shift+v'); await p.waitForSelector('.panel.open .options-grid', { timeout: 5000 }).catch(() => {});
  if (!(await p.$('.panel.open .options-grid'))) {
    await p.evaluate(() => document.querySelector('.reader-flow')?.click()); await p.waitForSelector('[data-act="options"], button[aria-label="Visual options"]', { timeout: 5000 }).catch(() => {});
    const b = await p.$('[data-act="options"], button[aria-label="Visual options"]'); if (b) await b.click();
    await p.waitForSelector('.panel.open .options-grid', { timeout: 10000 });
  }
}
const visual = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('kr.visual') || '{}'));
const until = async (p, fn, arg, ms = 15000) => { try { await p.waitForFunction(fn, arg, { timeout: ms }); return true; } catch { return false; } };
/** The font lists as shown: each optional font's button (to download or chosen) and the kept rows. */
const lists = (p) => p.evaluate(() => {
  const g = document.querySelector('.panel.open .options-grid'); if (!g) return null;
  const btn = (b) => ({ id: b.dataset.extra || null, text: b.textContent, get: b.classList.contains('fx-get'), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'), h: Math.round(b.getBoundingClientRect().height), font: b.style.fontFamily });
  return { buttons: [...g.querySelectorAll('.segmented button')].map(btn), kept: [...g.querySelectorAll('.fx-row')].map((r) => ({ id: r.dataset.extra, h: Math.round(r.querySelector('.fx-remove').getBoundingClientRect().height), w: Math.round(r.querySelector('.fx-remove').getBoundingClientRect().width) })), text: g.textContent };
});
const textFont = (p, sel) => p.evaluate((sel) => { const el = [...document.querySelectorAll('.reader-flow .kr-content p')].find((x) => x.matches(sel)); return el ? getComputedStyle(el).fontFamily : null; }, sel);
const loaded = (p, fam) => p.evaluate((fam) => [...document.fonts].some((f) => f.family.replace(/^['"]|['"]$/g, '') === fam && f.status === 'loaded'), fam);
const clickExtra = (p, id) => p.evaluate((id) => { const b = document.querySelector(`.panel.open .options-grid .segmented button[data-extra="${id}"]`); b?.scrollIntoView({ block: 'center' }); b?.click(); return !!b; }, id);
const clickFont = (p, fam) => p.evaluate((fam) => { const b = [...document.querySelectorAll('.panel.open .options-grid .segmented button')].find((x) => x.style.fontFamily.includes(fam)); b?.click(); return !!b; }, fam);
const shoot = async (p, name, kept = false) => {
  if (!SHOTS) return;
  await until(p, () => ![...document.querySelectorAll('.toast')].some((x) => x.getBoundingClientRect().height > 0), undefined, 8000);
  await p.evaluate((kept) => { const el = kept ? document.querySelector('.panel.open .fx-kept') : document.querySelector('.panel.open .options-grid .segmented button[data-extra]')?.closest('.field'); el?.scrollIntoView({ block: kept ? 'end' : 'start' }); }, kept);
  await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `${name}-${LANG}.png`) });
};

(async () => {
  /* 6. The bundled catalogue (no browser). */
  {
    const repo = path.resolve(ROOT, '../../repo/reader');
    const cat = JSON.parse(fs.readFileSync(path.join(repo, 'fonts.json'), 'utf8'));
    const faces = cat.fonts.flatMap((f) => f.faces);
    ok('repo/reader/fonts.json: a font catalogue, every font with an id, a family, a script and faces of an https address and a size', cat.kurokawa === 'fonts' && cat.fonts.length > 0 && cat.fonts.every((f) => /^[\w-]+$/.test(f.id) && f.family && ['latin', 'arabic'].includes(f.script) && f.faces.length) && faces.every((x) => /^https:\/\//.test(x.url) && x.size > 0 && (!x.sha256 || /^[0-9a-f]{64}$/.test(x.sha256))), cat.fonts.map((f) => f.id));
    ok('… no Amiri in it', !/amiri/i.test(JSON.stringify(cat)));
    ok('… and no font file in the repository beside it', !fs.readdirSync(repo).some((f) => /\.(ttf|otf|woff2?)$/i.test(f)));
  }

  await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}/`;
  const epub = path.join(TMP, 'fx.epub'); await makeEpub(epub);
  const br = await chromium.launch(); const errors = [];
  for (const [label, view] of [['phone', { viewport: { width: 412, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['pc', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 }]]) {
    asked.length = 0; upstreamDown = false;
    const ctx = await br.newContext({ ...view, locale: LANG });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
    await p.goto(base);
    await p.evaluate(([lang, idx]) => { localStorage.setItem('kr.lang', lang); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.fontIndex', idx); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never' })); }, [LANG, `${base}fx/fonts.json`]);
    await p.reload(); await p.waitForSelector('.library-view');
    const book = await importFile(p, epub);
    await openReader(p, book.id); await openOptions(p);
    await until(p, () => !!document.querySelector('.panel.open .options-grid .segmented button[data-extra="stubserif"]'));
    let L = await lists(p);
    const get = (id) => L.buttons.find((b) => b.id === id);
    /* 1. */
    ok(`${label}: the optional fonts listed from the catalogue, those not on the device to be downloaded (the Latin ones in the Latin list, the Arabic one in the Arabic list)`, !!L && get('stubserif')?.get && get('stubbroken')?.get && get('stubnaskh')?.get && get('stubserif').label.startsWith(S('fontExtraGet').split('{size}')[0].replace('{name}', 'Stub Serif')), L && L.buttons.filter((b) => b.id));
    ok(`${label}: … said under the lists in the interface's language`, L.text.includes(S('fontExtrasHint')));
    ok(`${label}: no Amiri anywhere in the options`, !/amiri/i.test(L.text) && !L.buttons.some((b) => b.id === 'stubamiri'));
    ok(`${label}: no font file fetched before one is picked (only the catalogue)`, asked.every((u) => u === '/fx/fonts.json'), asked);
    if (label === 'phone') await shoot(p, 'fonts-phone-listed'); else await shoot(p, 'fonts-pc-listed');
    /* 1b. Harbor's «Classic»: the system's Book Antiqua / Palatino, the downloaded Pagella next, then serif — nothing fetched. */
    {
      const n0 = asked.length;
      const has = await clickFont(p, 'Book Antiqua');
      await until(p, () => JSON.parse(localStorage.getItem('kr.visual') || '{}').latinFont === 'classic', undefined, 5000);
      const fc = await textFont(p, ':not([dir=rtl])');
      ok(`${label}: «Classic» chosen: the reading text in Book Antiqua, Palatino, then the downloaded TeX Gyre Pagella, then serif`, has && /^"?Book Antiqua"?, "?Palatino Linotype"?, Palatino, "?TeX Gyre Pagella"?/.test(fc) && (await visual(p)).latinFont === 'classic', { has, fc });
      ok(`${label}: … nothing fetched for it`, asked.length === n0, asked.slice(n0));
      if (SHOTS) { await p.evaluate(() => [...document.querySelectorAll('.panel.open .options-grid .segmented button')].find((b) => b.style.fontFamily.includes('Book Antiqua'))?.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `fonts-${label}-classic-${LANG}.png`) }); }
      await clickFont(p, 'Literata'); await until(p, () => JSON.parse(localStorage.getItem('kr.visual') || '{}').latinFont === 'literata', undefined, 5000);
    }
    const before = await textFont(p, ':not([dir=rtl])');
    /* 2. */
    for (const bad of ['stubbroken', 'stubgone']) {
      await clickExtra(p, bad);
      const toasted = await until(p, (msg) => [...document.querySelectorAll('.toast, [role=status], [role=alert]')].some((x) => x.textContent.includes(msg)), S('fontExtraFailed'), 10000);
      const v = await visual(p);
      ok(`${label}: a failed download (${bad === 'stubbroken' ? 'a checksum that differs' : 'a file not found'}) leaves the font that was in force, keeps nothing and says so`, toasted && (v.latinFont ?? 'literata') === 'literata' && (await textFont(p, ':not([dir=rtl])')) === before && (await fileKeys(p)).length === 0, { toasted, latin: v.latinFont, keys: await fileKeys(p) });
    }
    /* 3. */
    await clickExtra(p, 'stubserif');
    await until(p, () => JSON.parse(localStorage.getItem('kr.visual') || '{}').latinFont === 'extra:stubserif');
    await until(p, () => !!document.querySelector('.panel.open .fx-row[data-extra="stubserif"]'), undefined, 5000);
    L = await lists(p);
    const ff = await textFont(p, ':not([dir=rtl])');
    ok(`${label}: picked, the font fetched from its upstream, kept on the device and applied to the reading text`, (await visual(p)).latinFont === 'extra:stubserif' && /Stub Serif/.test(ff) && (await loaded(p, 'Stub Serif')) && (await fileKeys(p)).includes('font:extra:stubserif:0') && asked.includes('/fx/stub-serif.woff2'), { ff, keys: await fileKeys(p) });
    ok(`${label}: … chosen in the list (in its own face) and listed among the downloaded fonts with a remove button of a finger's size`, L.buttons.some((b) => b.pressed === 'true' && /Stub Serif/.test(b.font)) && L.kept.some((k) => k.id === 'stubserif' && k.h >= 48 && k.w >= 48) && L.text.includes(S('fontExtrasKept')), L.kept);
    await clickExtra(p, 'stubnaskh');
    await until(p, () => JSON.parse(localStorage.getItem('kr.visual') || '{}').arabicFont === 'extra:stubnaskh');
    // (The text is laid out again after the pick: wait for the Arabic paragraph to be back in its new face, and for the
    // face itself — asked at once, the paragraph was sometimes not there yet and the check failed on a good run.)
    await until(p, () => { const el = [...document.querySelectorAll('.reader-flow .kr-content p')].find((x) => x.matches('[dir=rtl]')); return !!el && /Stub Naskh/.test(getComputedStyle(el).fontFamily) && [...document.fonts].some((f) => f.family.replace(/^['"]|['"]$/g, '') === 'Stub Naskh' && f.status === 'loaded'); }, undefined, 10000);
    // (Read a few times: on a slow machine the text can be between two layouts at the instant it is asked; what is there is told on a failure.)
    let fa = null; for (let i = 0; i < 25 && !/Stub Naskh/.test(fa ?? ''); i++) { fa = await textFont(p, '[dir=rtl]'); if (!/Stub Naskh/.test(fa ?? '')) await p.waitForTimeout(200); }
    const faSeen = await p.evaluate(() => ({ ps: document.querySelectorAll('.reader-flow .kr-content p').length, rtl: document.querySelectorAll('.reader-flow .kr-content [dir=rtl]').length, faces: [...document.fonts].filter((f) => /Stub/.test(f.family)).map((f) => f.family + ':' + f.status), arabicFont: JSON.parse(localStorage.getItem('kr.visual') || '{}').arabicFont }));
    ok(`${label}: an Arabic one picked: applied to the Arabic text`, /Stub Naskh/.test(fa) && (await loaded(p, 'Stub Naskh')), { fa, ...faSeen });
    await shoot(p, `fonts-${label}-downloaded`, true);
    if (SHOTS) { await p.evaluate(() => document.querySelector('.panel.open .panel-head > button[data-icon="close"]')?.click()); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `text-${label}-${LANG}.png`) }); }
    /* 4. */
    upstreamDown = true; asked.length = 0;
    await p.reload(); await p.waitForSelector('.reader-flow .kr-content >> visible=true', { timeout: 60000 }).catch(async () => openReader(p, book.id));
    await until(p, () => [...document.fonts].some((f) => f.family.replace(/^['"]|['"]$/g, '') === 'Stub Serif' && f.status === 'loaded'));
    const off = await textFont(p, ':not([dir=rtl])');
    ok(`${label}: the upstream gone: after a reload the kept fonts are still applied, nothing asked of it for them`, /Stub Serif/.test(off) && /Stub Naskh/.test(await textFont(p, '[dir=rtl]')) && (await loaded(p, 'Stub Serif')) && !asked.some((u) => /woff2/.test(u)), { off, asked });
    /* 5. */
    await openOptions(p); await until(p, () => !!document.querySelector('.panel.open .fx-row[data-extra="stubserif"]'));
    await p.evaluate(() => document.querySelector('.panel.open .fx-row[data-extra="stubserif"] .fx-remove')?.click());
    await until(p, () => !document.querySelector('.panel.open .fx-row[data-extra="stubserif"]'));
    L = await lists(p);
    const after = await textFont(p, ':not([dir=rtl])');
    ok(`${label}: removed: off the device and out of the document, the text back to the default font, listed to download again`, (await visual(p)).latinFont === 'literata' && !(await fileKeys(p)).includes('font:extra:stubserif:0') && !(await loaded(p, 'Stub Serif')) && !/Stub Serif/.test(after) && L.buttons.find((b) => b.id === 'stubserif')?.get === true, { after, keys: await fileKeys(p) });
    ok(`${label}: … the other kept font stays`, (await fileKeys(p)).includes('font:extra:stubnaskh:0') && /Stub Naskh/.test(await textFont(p, '[dir=rtl]')));
    ok(`${label}: still no Amiri after all of it`, !/amiri/i.test((await lists(p)).text) && !(await p.evaluate(() => [...document.fonts].some((f) => /amiri/i.test(f.family)))) && !amiriAsked);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
  await br.close(); server.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
