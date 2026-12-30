// node tests/smartjustify.cjs: text spacing (src/ui/smartjustify.ts, src/settings.ts align / hyphenate,
// src/styles/reader.css, src/formats/titles.ts) on an imitated phone (360×780, touch) at a large size:
//  0. the owner's pictures: a sentence that the browser's own line breaking opens by most of an em, twice («I couldn't keep
//     … like a crutch.»), has even gaps under «Justified» and «Smart justify», in a <p> as in a <div>; its lines are there
//     from the first frame in the book's face, and so are the next chapter's; a paragraph whose words change is set again;
//     Arabic's letters are never spaced;
//  1. a river that no way of setting avoids: two short words before a cry that fills a line of a narrow, indented column at
//     30 px — under plain «Justified» they are stretched far apart;
//  2. by default («Smart justify», book formatting on) no gap between words on the screen is wider than the word space
//     and 0.7 em: that paragraph set ragged, the ordinary ones still justified; after a size change, the same;
//  3. only the paragraphs near the screen are looked at (spaces measured ≪ the chapter's), the rest not at all;
//  4. «Book's own»: what the book justifies is justified (and bounded), what it sets at the start is at the start;
//     «Start» ragged; «Centred» centred (its last line too); hyphenation on and off; word spacing, letter spacing and
//     the first-line indent reach the text; a book without a language that reads as English is hyphenated as English
//     with an Arabic interface;
//  5. the controls in the Visual Options: alignment (five choices, not locked by book formatting) and hyphenation, each
//     undone and redone by the options' Undo / Redo;
//  6. an old profile (book formatting on, «Natural» stored) comes to «Smart justify» once.
// Screenshots (deviceScaleFactor 2) in KR_SHOTS when given: before (plain justify) and after (smart) of the case, the options.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const SHOTS = process.env.KR_SHOTS ? path.resolve(process.env.KR_SHOTS) : null;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-smartjustify-'));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const CASE = '“If—that is, hypothetically speaking…” Mira began, and the extraordinarily uncomfortable silence of the lantern room returned at once.';
const RIVER = 'He cried: “Aaaaaaaaaaaaaaaaaaaah!” Nobody came, and the lamp went out.';
const WIDE = 'I couldn’t keep calling on Gerald like a crutch. I swore to myself that I wouldn’t anymore.';
const WORDS = 'the keeper climbed stairs of old tower at dusk and lit lamp as his father had done before him boats came home across harbour while gulls cried over grey water a lantern swung in wind she remembered nothing except morning bells ringing twice beyond quiet streets where children slept under patched blankets merchants counted silver coins by candlelight'.split(' ');
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sentence = () => { const n = 8 + Math.floor(rnd() * 14); const w = Array.from({ length: n }, () => WORDS[Math.floor(rnd() * WORDS.length)]); w[0] = w[0][0].toUpperCase() + w[0].slice(1); return w.join(' ') + (rnd() < 0.2 ? ', and then ' + WORDS[Math.floor(rnd() * WORDS.length)] + '.' : '.'); };
const prose = (k) => Array.from({ length: k }, sentence).join(' ');
async function makeEpub(file, { id, title, lang, css, xhtml }) {
  const JSZip = require(path.resolve(__dirname, '../node_modules/jszip')); const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"${lang ? ` xml:lang="${lang}"` : ''}><head><title>t</title>${css ? '<link rel="stylesheet" type="text/css" href="s.css"/>' : ''}</head><body>${xhtml}</body></html>`);
  if (css) z.file('OEBPS/s.css', css);
  z.file('OEBPS/nav.xhtml', '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li></ol></nav></body></html>');
  z.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${title}</dc:title>${lang ? `<dc:language>${lang}</dc:language>` : ''}</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>${css ? '<item id="s" href="s.css" media-type="text/css"/>' : ''}</manifest><spine><itemref idref="c1"/></spine></package>`);
  fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

const allBooks = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result); }; }));
async function importFile(p, file, re) {
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(500);
  await p.setInputFiles('.library-view input[type=file]', [file]);
  for (let i = 0; i < 200; i++) {
    const b = (await allBooks(p)).find((x) => new RegExp(re, 'i').test(x.title)); if (b) return b;
    await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s?.querySelector('.sheet-actions button, button.btn')?.click(); });
    await p.waitForTimeout(250);
  }
  throw new Error('not imported ' + file);
}
async function openReader(p, id) {
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view');
  await p.evaluate((id) => { location.hash = `#/read/${id}`; }, id);
  await p.waitForSelector('.reader-flow .kr-content >> visible=true', { timeout: 60000 }); await p.waitForTimeout(1200);
}
const setVisual = (p, v) => p.evaluate((v) => { const cur = JSON.parse(localStorage.getItem('kr.visual') || '{}'); localStorage.setItem('kr.visual', JSON.stringify({ ...cur, ...v })); }, v);
/** Every paragraph near the screen: its widest gap between words on the screen, the widest allowed, its alignment. Measured
 *  here on its own (not with the app's code): each ordinary space's box, against the space of the paragraph's face. */
const gaps = (p, needle, near = 0) => p.evaluate(([needle, near]) => {
  const c = document.createElement('canvas').getContext('2d'); const rg = document.createRange();
  const out = [];
  for (const el of document.querySelectorAll('.reader-flow .kr-content p')) {
    const b = el.getBoundingClientRect(); if (b.bottom < -near * innerHeight || b.top > innerHeight * (1 + near) || !el.textContent.trim()) continue;
    if (needle && !el.textContent.includes(needle)) continue;
    const cs = getComputedStyle(el); const size = parseFloat(cs.fontSize);
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    const space = c.measureText(' ').width + (parseFloat(cs.wordSpacing) || 0) + (parseFloat(cs.letterSpacing) || 0);
    let max = 0; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) for (let i = 1; i < n.data.length - 1; i++) {
      if (n.data[i] !== ' ' || /\s/.test(n.data[i - 1]) || /\s/.test(n.data[i + 1])) continue;
      rg.setStart(n, i); rg.setEnd(n, i + 1); max = Math.max(max, rg.getBoundingClientRect().width);
    }
    out.push({ text: el.textContent.slice(0, 24), max: Math.round(max * 10) / 10, limit: Math.round((space + 0.7 * size) * 10) / 10, space: Math.round(space * 10) / 10, size, align: cs.textAlign, rag: el.hasAttribute('data-kr-rag'), indent: cs.textIndent, hyphens: cs.hyphens, wordSpacing: cs.wordSpacing, letterSpacing: cs.letterSpacing, lang: el.closest('[lang]')?.getAttribute('lang') ?? '' });
  }
  return out;
}, [needle, near]);
const pills = (p) => p.evaluate(() => { const g = [...document.querySelectorAll('.panel.open .options-grid .segmented.pills')][0]; if (!g) return null; return [...g.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top), clipped: b.scrollWidth > b.clientWidth + 1, rad: getComputedStyle(b).borderTopLeftRadius === getComputedStyle(b).borderBottomRightRadius }; }); });
const pillsOk = (ps) => !!ps && ps.length === 5 && ps.every((b) => !b.clipped && b.rad && b.h === ps[0].h && Math.abs(b.w - ps[0].w) <= 1) && ps.every((b, i) => ps.every((c, j) => i === j || c.y !== b.y || Math.abs(c.x - b.x) >= b.w + 5));
const reloadLib = async (p) => { await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.library-view'); };
const toCase = (p, words = 'hypothetically') => p.evaluate((n) => { const el = [...document.querySelectorAll('.reader-flow .kr-content p')].find((x) => x.textContent.includes(n)); el?.scrollIntoView({ block: 'center' }); }, words);

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const en = path.join(TMP, 'case.epub'), bk = path.join(TMP, 'own.epub'), nolang = path.join(TMP, 'nolang.epub');
  const paras = Array.from({ length: 240 }, (_, i) => i === 6 ? `<p>${CASE}</p><p>${RIVER}</p>` : `<p>[${i}] ${prose(3)}</p>`).join('');
  await makeEpub(en, { id: 'kr-sj-case', title: 'Lantern Room', lang: 'en', xhtml: '<h2>One</h2>' + paras });
  await makeEpub(bk, { id: 'kr-sj-own', title: 'Own Alignment', lang: 'en', css: 'p { text-align: justify; } p.left { text-align: left; }', xhtml: '<h2>Own</h2>' + Array.from({ length: 30 }, (_, i) => i === 3 ? `<p>${CASE}</p>` : i % 4 === 1 ? `<p class="left">[L${i}] ${prose(2)}</p>` : `<p>[J${i}] ${prose(3)}</p>`).join('') });
  await makeEpub(nolang, { id: 'kr-sj-nolang', title: 'No Language', lang: '', xhtml: '<h2>Plain</h2>' + Array.from({ length: 20 }, (_, i) => `<p>[N${i}] ${prose(3)}</p>`).join('') });

  const br = await chromium.launch(); const errors = [];
  const ctx = await br.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en' });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { window.__rangeRects = 0; const g = Range.prototype.getBoundingClientRect; Range.prototype.getBoundingClientRect = function () { window.__rangeRects++; return g.call(this); }; });
  await p.goto(base);
  await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never', fontSize: 30, margin: 22 })); });
  await reloadLib(p);
  const book = await importFile(p, en, 'Lantern Room');

  // 6 (first, on a fresh profile): defaults.
  const fresh = await p.evaluate(() => JSON.parse(localStorage.getItem('kr.visual') || '{}'));
  ok('a fresh profile: «Smart justify» and hyphenation by default (book formatting on)', (fresh.align ?? 'smart') === 'smart', fresh.align);

  // 1. The river, under plain «Justified».
  await setVisual(p, { align: 'justify' }); await reloadLib(p);
  await openReader(p, book.id); await toCase(p, 'He cried'); await p.waitForTimeout(500);
  const before = (await gaps(p, 'He cried'))[0], eased = (await gaps(p, 'hypothetically'))[0];
  ok('a river no way of setting avoids: under plain «Justified» a gap is far wider than a word space and 0.7 em', !!before && before.align === 'justify' && !before.rag && before.max > before.limit && before.indent !== '0px', before);
  ok('… and the owner\'s first case, which other line breaks do free of it, justified within the limit there too', !!eased && eased.align === 'justify' && eased.max <= eased.limit, eased);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'spacing-before-justify.png') });

  // 2. «Smart justify».
  await setVisual(p, { align: 'smart' }); await reloadLib(p);
  await p.evaluate(() => { window.__rangeRects = 0; });
  await openReader(p, book.id); await toCase(p, 'He cried'); await p.waitForTimeout(800);
  const after = await gaps(p);
  const theCase = after.find((x) => x.text.includes('He cried')), first = after.find((x) => x.text.includes('If'));
  ok('smart justify: the river\'s paragraph is set ragged, its widest gap bounded; the first case still justified', !!theCase && theCase.rag && theCase.align === 'start' && theCase.max <= theCase.limit && (!first || first.align === 'justify'), { theCase, first });
  ok('smart justify: no paragraph on the screen has a gap wider than a word space and 0.7 em', after.length >= 2 && after.every((x) => x.max <= x.limit + 0.5), after.filter((x) => x.max > x.limit + 0.5));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'spacing-after-smart.png') });
  // 3. Only paragraphs near the screen measured.
  const measured = await p.evaluate(() => window.__rangeRects - 0);
  const total = await p.evaluate(() => [...document.querySelectorAll('.reader-flow .kr-content p')].reduce((a, e) => a + (e.textContent.match(/ /g) || []).length, 0));
  ok('only the paragraphs near the screen are measured (spaces measured ≪ the chapter\'s)', measured > 0 && measured < total / 3, { measured, total });
  // 5. The controls: alignment and hyphenation, with Undo / Redo.
  await p.keyboard.press('Control+Shift+v'); await p.waitForSelector('.panel.open .opt-history', { timeout: 10000 }).catch(() => {});
  let panel = await p.$('.panel.open .options-grid');
  if (!panel) { await p.evaluate(() => document.querySelector('.reader-flow')?.click()); await p.waitForTimeout(400); const b = await p.$('[data-act="options"], button[aria-label="Visual options"]'); if (b) await b.click(); await p.waitForSelector('.panel.open .options-grid', { timeout: 10000 }); panel = await p.$('.panel.open .options-grid'); }
  const seg = await p.evaluate(() => { const f = [...document.querySelectorAll('.panel.open .options-grid .field, .panel.open .options-grid .row')].find((x) => x.querySelector('.label')?.textContent.includes('Alignment')); if (!f) return null; f.scrollIntoView({ block: 'center' }); return [...f.querySelectorAll('.segmented button')].map((b) => ({ t: b.textContent, on: b.getAttribute('aria-pressed'), dis: b.disabled })); });
  ok('the alignment control: Book\'s own, Smart justify, Justified, Natural, Centred — Smart chosen, none locked under book formatting', !!seg && seg.length === 5 && seg[1].on === 'true' && seg.every((b) => !b.dis) && /Book/.test(seg[0].t) && /Smart/.test(seg[1].t), seg);
  { const ps = await pills(p); ok('the alignment pills: five apart (a gap between each), one width, one height, fully rounded, none cut', pillsOk(ps), ps); }
  if (SHOTS) { await p.evaluate(() => [...document.querySelectorAll('.panel.open .options-grid .field, .panel.open .options-grid .row')].find((x) => x.querySelector('.label')?.textContent.includes('Alignment')).scrollIntoView({ block: 'start' })); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, 'text-settings.png') }); }
  const clickSeg = (label) => p.evaluate((label) => { const f = [...document.querySelectorAll('.panel.open .options-grid .field, .panel.open .options-grid .row')].find((x) => x.querySelector('.label')?.textContent.includes('Alignment')); [...f.querySelectorAll('.segmented button')].find((b) => b.textContent === label).click(); }, label);
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('kr.visual')));
  await clickSeg('Natural'); await p.waitForTimeout(300);
  const s1 = await stored(); const ragged = (await gaps(p)).every((x) => x.align === 'start');
  await p.click('.panel.open .panel-head .opt-history [data-icon="undo"]'); await p.waitForTimeout(300);
  const s2 = await stored();
  await p.click('.panel.open .panel-head .opt-history [data-icon="redo"]'); await p.waitForTimeout(300);
  const s3 = await stored();
  ok('alignment «Natural»: the text at the start; Undo brings Smart back; Redo Natural again', s1.align === 'start' && ragged && s2.align === 'smart' && s3.align === 'start', [s1.align, ragged, s2.align, s3.align]);
  await p.click('.panel.open .panel-head .opt-history [data-icon="undo"]'); await p.waitForTimeout(300);
  const hy = await p.evaluate(() => { const f = [...document.querySelectorAll('.panel.open .options-grid label, .panel.open .options-grid .row')].find((x) => x.textContent.trim().startsWith('Hyphenation')); const c = f?.querySelector('input[type=checkbox]'); if (!c) return null; const was = c.checked; c.click(); return was; });
  const h1 = await stored(); const hyOff = (await gaps(p))[0]?.hyphens;
  await p.click('.panel.open .panel-head .opt-history [data-icon="undo"]'); await p.waitForTimeout(300);
  const h2 = await stored(); const hyOn = (await gaps(p))[0]?.hyphens;
  ok('hyphenation: on by default, turned off (hyphens manual), and back on with Undo (hyphens auto)', hy === true && h1.hyphenate === false && hyOff === 'manual' && h2.hyphenate === true && hyOn === 'auto', { hy, off: h1.hyphenate, hyOff, on: h2.hyphenate, hyOn });
  // A size change in the panel (30 → 19 px, the default size): judged again; most paragraphs justified there.
  for (let i = 0; i < 11; i++) await p.evaluate(() => { const f = [...document.querySelectorAll('.panel.open .options-grid .field')].find((x) => x.querySelector('.label')?.textContent.trim().startsWith('Font size')); f.querySelector('.stepper button[aria-label="−"]').click(); });
  await p.keyboard.press('Escape'); await p.waitForTimeout(400); await toCase(p); await p.waitForTimeout(800);
  const after2 = await gaps(p, null, 0.5);
  ok('after a size change (30 → 19 px) the gaps on the screen are still bounded', after2.length >= 4 && after2[0].size === 19 && after2.every((x) => x.max <= x.limit + 0.5), after2.filter((x) => x.max > x.limit + 0.5).concat(after2.slice(0, 1)));
  // (This browser does not hyphenate — Chromium on Linux has no dictionaries —: more paragraphs here have a river than on a
  // phone, which does.)
  ok('at 19 px the paragraphs without a river are still justified, those with one set ragged', after2.some((x) => !x.rag && x.align === 'justify') && after2.every((x) => x.rag === (x.align === 'start')), after2.map((x) => [x.align, x.rag, Math.round((x.max - x.space) / x.size * 100) / 100]));
  await p.click('.reader-flow', { position: { x: 180, y: 390 } }).catch(() => {});
  // A list item with a list inside it is left with its own spaces and letters: the items inside would take them over.
  const nest = await p.evaluate(async () => {
    const c = [...document.querySelectorAll('.reader-flow .kr-content')].find((e) => e.offsetParent); const ul = document.createElement('ul'); const t = document.querySelector('.reader-flow .kr-content p').textContent;
    const li = document.createElement('li'); li.append(t); const inner = document.createElement('ul'); const item = document.createElement('li'); item.append(t); inner.append(item); li.append(inner); ul.append(li);
    const at = [...c.querySelectorAll('p')].find((e) => { const b = e.getBoundingClientRect(); return b.top > 0 && b.top < innerHeight; }); at.before(ul);
    c.dispatchEvent(new CustomEvent('kr-content-changed', { bubbles: true })); await new Promise((r) => setTimeout(r, 1200));
    const cs = getComputedStyle(li), ci = getComputedStyle(item); const r = { outer: [li.dataset.krFit ?? '', cs.wordSpacing, cs.letterSpacing], inner: [item.dataset.krFit ?? '', ci.wordSpacing, ci.letterSpacing], justified: cs.textAlign };
    ul.remove(); return r;
  });
  ok('a list item with a list inside it keeps its own spaces and letters; the item inside is set by itself', nest.outer[0] === '' && nest.outer[1] === '0px' && nest.outer[2] === 'normal' && (nest.inner[0] !== '' || nest.inner[1] === '0px'), nest);

  // 4. Spacing reaches the text; centred; Book's own.
  await setVisual(p, { align: 'center', wordSpacing: 0.1, letterSpacing: 0.02, indent: 1.5 }); await reloadLib(p);
  await openReader(p, book.id);
  const cen = (await gaps(p))[1];
  ok('centred; word spacing, letter spacing and the first-line indent reach the text', !!cen && cen.align === 'center' && Math.abs(parseFloat(cen.wordSpacing) - 0.1 * cen.size) < 0.2 && Math.abs(parseFloat(cen.letterSpacing) - 0.02 * cen.size) < 0.1 && Math.abs(parseFloat(cen.indent) - 1.5 * cen.size) < 1, cen);
  await setVisual(p, { align: 'book', wordSpacing: 0, letterSpacing: 0, indent: 0 }); await reloadLib(p);
  const own = await importFile(p, bk, 'Own Alignment'); await openReader(p, own.id); await toCase(p); await p.waitForTimeout(800);
  const o = await gaps(p);
  const oCase = o.find((x) => x.text.includes('If')), oJ = o.filter((x) => x.text.startsWith('[J')), oL = o.filter((x) => x.text.startsWith('[L'));
  ok('«Book\'s own»: what the book justifies justified (the case within the limit), what it sets left at the start', !!oCase && oCase.max <= oCase.limit && oJ.some((x) => x.align === 'justify') && oL.length > 0 && oL.every((x) => x.align === 'start'), { oCase, oJ: oJ.map((x) => x.align), oL: oL.map((x) => x.align) });

  // A book with no language that reads as English, with an Arabic interface: hyphenated as English.
  await p.evaluate(() => localStorage.setItem('kr.lang', 'ar')); await setVisual(p, { align: 'smart' }); await reloadLib(p);
  const nl = await importFile(p, nolang, 'No Language'); await openReader(p, nl.id);
  const n0 = (await gaps(p))[1];
  ok('a book without a language that reads as English, Arabic interface: lang «en», hyphens auto', !!n0 && n0.lang === 'en' && n0.hyphens === 'auto', n0);
  // The alignment pills in Arabic (longer names), at 360 px.
  await p.keyboard.press('Control+Shift+v'); await p.waitForSelector('.panel.open .options-grid', { timeout: 10000 });
  await p.evaluate(() => document.querySelector('.panel.open .options-grid .segmented.pills')?.closest('.field')?.scrollIntoView({ block: 'start' })); await p.waitForTimeout(400);
  { const ps = await pills(p); ok('Arabic: the alignment pills likewise (none cut)', pillsOk(ps), ps); }
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'text-settings-ar.png') });
  await p.evaluate(() => document.querySelector('.panel.open .panel-head > button[data-icon="close"]')?.click()); await p.waitForTimeout(300);
  await p.evaluate(() => localStorage.setItem('kr.lang', 'en'));

  // 6. An old profile: book formatting on, «Natural» stored → Smart justify, once.
  await p.evaluate(() => { localStorage.removeItem('kr.alignMigrated'); localStorage.setItem('kr.visual', JSON.stringify({ ...JSON.parse(localStorage.getItem('kr.visual')), align: 'start', bookFormat: true })); });
  await reloadLib(p);
  const m1 = await stored();
  await p.evaluate(() => { localStorage.setItem('kr.visual', JSON.stringify({ ...JSON.parse(localStorage.getItem('kr.visual')), align: 'start' })); }); await reloadLib(p);
  const m2 = await stored();
  ok('an old profile (book formatting on, «Natural» stored) comes to Smart justify once; chosen again, Natural stays', m1.align === 'smart' && m2.align === 'start', [m1.align, m2.align]);

  // 0. The owner's pictures: a phone 412 px wide, the default face at 17 px, no hyphenation points in the text.
  const own2 = path.join(TMP, 'pictures.epub'), arab = path.join(TMP, 'arabic.epub'); seed = 11;
  const chapter = (n, tag) => `<h2>${n}</h2><${tag}>${WIDE}</${tag}>` + Array.from({ length: 40 }, (_, i) => `<${tag}>${prose(1 + (i % 4))}</${tag}>`).join('');
  await makeEpub(own2, { id: 'kr-sj-pictures', title: 'Even Gaps', lang: 'en', xhtml: chapter('One', 'p') + chapter('Two', 'div') });
  const AR = 'خرجنا من البلدة عند الفجر وكان الطريق خاليا والريح باردة ثم طلعت الشمس فرأينا القافلة من بعيد تسير على مهل والرجال ينشدون ولم يكن معنا من الزاد إلا القليل فلما بلغنا البئر شربنا وسقينا الدواب واستظللنا بشجرة كبيرة حتى سكن الحر'.split(' ');
  const arabic = (n) => Array.from({ length: n }, () => AR[Math.floor(rnd() * AR.length)]).join(' ') + '.';
  await makeEpub(arab, { id: 'kr-sj-arabic', title: 'Arabic Gaps', lang: 'ar', xhtml: '<h2>باب</h2>' + Array.from({ length: 24 }, (_, i) => `<p>${arabic(24 + (i % 5) * 9)}</p>`).join('') });
  const q = await (await br.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, locale: 'en' })).newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await q.goto(base); await q.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.alignMigrated', '1'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ align: 'justify', fontSize: 17, latinFont: 'literata', indent: 2, hyphenate: false })); });
  await reloadLib(q); const pic = await importFile(q, own2, 'Even Gaps'), arb = await importFile(q, arab, 'Arabic Gaps');
  // (What each frame shows — read once it is painted, after everything that frame did —: the paragraphs on the screen,
  // their marks and places.)
  await q.evaluate(() => { window.__seen = []; let last = ''; const ch = new MessageChannel(); const tick = () => ch.port2.postMessage(0); ch.port1.onmessage = () => { const now = document.fonts.status === 'loaded' && document.fonts.check('17px "Literata"') ? [...document.querySelectorAll('.reader-flow .kr-content :is(p, div):not(:has(p, div))')].filter((e) => { const b = e.getBoundingClientRect(); return b.height && b.bottom > 0 && b.top < innerHeight; }).map((e) => `${e.textContent.slice(0, 9)}|${e.dataset.krFit ?? ''}|${e.hasAttribute('data-kr-rag')}|${Math.round(e.getBoundingClientRect().top)}`).join() : ''; if (now && now !== last) { window.__seen.push(now); last = now; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await openReader(q, pic.id);
  const opened = await q.evaluate(() => window.__seen.splice(0));
  ok('a book opened: its lines are there from the first frame in its face, and do not change', opened.length === 1, opened.map((x) => x.slice(0, 300)));
  /** The widest gap (em over a space) of every paragraph on the screen, and of each as the browser alone breaks it. */
  const widest = (page) => page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d'); const rg = document.createRange(); const out = [];
    const max = (el, size, own) => { let m = 0; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) for (let i = 1; i < n.data.length - 1; i++) if (n.data[i] === ' ') { rg.setStart(n, i); rg.setEnd(n, i + 1); m = Math.max(m, rg.getBoundingClientRect().width); } return Math.round((m - own) / size * 100) / 100; };
    for (const el of document.querySelectorAll('.reader-flow .kr-content :is(p, div):not(:has(p, div))')) {
      const b = el.getBoundingClientRect(); if (!b.height || b.bottom < 0 || b.top > innerHeight) continue;
      const cs = getComputedStyle(el); const size = parseFloat(cs.fontSize); c.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`; const own = c.measureText(' ').width;
      const t = el.cloneNode(true); t.removeAttribute('data-kr-fit'); t.removeAttribute('data-kr-rag'); t.style.cssText = `position: absolute; width: ${b.width}px; visibility: hidden; text-wrap: pretty; text-align: justify`; el.parentElement.append(t);
      out.push({ text: el.textContent.slice(0, 40), tag: el.tagName, gap: max(el, size, own), alone: max(t, size, own), align: cs.textAlign, fit: el.dataset.krFit ?? null, letters: cs.letterSpacing }); t.remove();
    }
    return out;
  });
  const mean = (l, k) => Math.round(l.reduce((a, x) => a + x[k], 0) / l.length * 100) / 100;
  const w1 = await widest(q), wide1 = w1.find((x) => /^I\scouldn/.test(x.text)); if (SHOTS) await q.screenshot({ path: path.join(SHOTS, 'gaps-justified.png') });
  ok('under «Justified» the sentence that the browser alone opens by most of an em has even gaps, still justified', !!wide1 && wide1.alone > 0.7 && wide1.gap <= 0.42 && wide1.align === 'justify', wide1);
  ok('… and no paragraph on the screen is worse than the browser alone sets it, together far better', w1.length > 4 && w1.every((x) => x.gap <= x.alone + 0.02) && mean(w1, 'gap') < mean(w1, 'alone') * 0.75, [mean(w1, 'gap'), mean(w1, 'alone'), w1.map((x) => [x.gap, x.alone, x.fit])]);
  // The second chapter, its paragraphs in <div>s: from its first frame, and as even.
  await q.evaluate(() => { [...document.querySelectorAll('.reader-flow .kr-content h2')].find((x) => x.textContent === 'Two').scrollIntoView(); }); await q.waitForTimeout(900);
  const w2 = await widest(q), wide2 = w2.find((x) => /^I\scouldn/.test(x.text));
  ok('the same in a book whose paragraphs are <div>s', !!wide2 && wide2.tag === 'DIV' && wide2.gap <= 0.42 && wide2.align === 'justify' && w2.length > 4 && mean(w2, 'gap') < mean(w2, 'alone') * 0.75, [wide2, mean(w2, 'gap'), mean(w2, 'alone')]);
  // A paragraph given other words (translated, a name respelt): set again by itself, before it is painted.
  const again = await q.evaluate(async (t) => { const el = [...document.querySelectorAll('.reader-flow .kr-content div:not(:has(p, div))')].filter((e) => { const b = e.getBoundingClientRect(); return b.top > 300 && b.bottom < innerHeight; })[0]; const was = el.dataset.krFit; el.textContent = 'She waited. ' + t; await new Promise((r) => requestAnimationFrame(r)); return { was, now: el.dataset.krFit, at: el.textContent.slice(0, 11) }; }, WIDE);
  const w3 = (await widest(q)).find((x) => x.text.startsWith('She waited'));
  ok('a paragraph whose words change is set again at once', !!w3 && w3.gap <= Math.max(0.3, w3.alone) && w3.gap < 0.62, { again, w3 });
  // Arabic: letters never spaced; the gaps no worse than the browser's, together better.
  await q.evaluate(() => { const v = JSON.parse(localStorage.getItem('kr.visual')); localStorage.setItem('kr.visual', JSON.stringify({ ...v, fontSize: 22 })); }); await reloadLib(q);
  await openReader(q, arb.id); const w4 = await widest(q); if (SHOTS) await q.screenshot({ path: path.join(SHOTS, 'gaps-arabic.png') });
  ok('Arabic: letters never spaced, the gaps together narrower than the browser alone sets them', w4.length > 3 && w4.every((x) => x.letters === 'normal' && !/l/.test(x.fit ?? '')) && w4.some((x) => x.fit) && w4.every((x) => x.gap <= x.alone + 0.03) && mean(w4, 'gap') < mean(w4, 'alone'), [mean(w4, 'gap'), mean(w4, 'alone'), w4.map((x) => [x.gap, x.alone, x.fit, x.letters])]);

  ok('no page errors', errors.length === 0, errors);
  await br.close(); server.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
