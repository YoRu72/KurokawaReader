// node tests/selectpick.cjs: selecting words, in PDFs and in text books, with a finger and with a mouse.
//  PDF: a point on the blank of the page picks the word nearest to it, not one far away; a selection is painted a line as one
//  even band; what Ctrl+C takes is what the toolbar's Copy takes, lines and spaces as they are read, two columns one after the
//  other, a drop capital in its word; three clicks take the paragraph; a selection outlives a zoom, on the same words where the page
//  is read in another order at that size, and its paint follows it after; a highlight holds every letter, on a page shown turned
//  too; a word searched for is on the screen; a page of a thousand lines is laid out in the time its length asks; a hold on the
//  empty foot of a page picks nothing; a double tap on the blank still zooms and a tap still shows and hides the bars.
//  Both: the toolbar's button takes the sentence, the paragraph, and the words first picked again; a tap that lets a selection go
//  does only that; the selection's end at the screen's edge scrolls the page while it changes (as Android moves a handle: no touch
//  comes) and no longer, and not when it only moves along a line near the edge; the menu stays away while the mouse's button is
//  down, and lies on none of the lines the button took once the mouse has left it. Text books: readings are copied out, paragraphs
//  kept, and paragraphs parted by single line breaks taken one at a time.
//  A word held, or clicked with the right button, in a text with vowel signs («إِنَّ» before it, «فَإِنَّ» further on) does not hang the
//  page (Chromium from 152 on: src/main.ts), and the menu comes up.
//  The ends of a selection, by which the menu is placed, are found in a page of columns, and in a whole book without comparing
//  each of its boxes with every other (src/ui/selection.ts selectionEnds).
//  And where sentences end: abbreviations, dialogue, Arabic and Japanese punctuation (src/ui/selectgrow.ts sentences).
// The PDFs are tests/pdf2docx/corpus3's own; the text book is made here. The browser picks the letter as on Android and Windows
// (editingBehaviorType): a headless one on Linux follows the Unix rule, the line's start or end past its top and bottom.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist'); const APP = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const PDF = (n) => path.join(__dirname, 'pdf2docx/corpus3/pdf', n + '.pdf');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-selectpick-')); const BOOK = path.join(tmp, 'picking.html');
const FILL = Array.from({ length: 40 }, (_, i) => `<p>Paragraph ${i + 1} of the filling goes on for a line or two of plain words. It has a second sentence, so that there is one to take. And a third.</p>`).join('\n');
fs.writeFileSync(BOOK, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Picking</title></head><body><h1>Picking</h1>
<p id="talk">Mr. Hale met Dr. Watson at noon.
“What?” he said. “I never did!” Then he left.</p>
<p id="ar" dir="rtl" lang="ar">قال الشيخ كلامًا طويلًا. «هل جئت؟» قال الرجل. ثم سكت.</p>
${FILL}
<p id="breaks">${Array.from({ length: 30 }, (_, i) => `The ${i + 1}th day began with rain on the roofs and nobody in the street. ${i === 12 ? 'A heron' : 'A gull'} stood on the wall by the harbour. It went when the boats came in, and the day went after it.`).join('<br>\n')}</p>
<p id="verse">The sea is a slow bell,<br>\nthe night a cormorant.<br>\nNobody counts the waves.</p></body></html>`);
const LONG = path.join(tmp, 'long.html'); fs.writeFileSync(LONG, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Long</title></head><body><p>${Array.from({ length: 9 }, (_, i) => `Sentence ${i + 1} tells of the road over the hill and of ${i === 4 ? 'the ferryman' : 'those'} who went by it in the old days, before there was a bridge.`).join(' ')}</p>${FILL}</body></html>`);
const RUBY = path.join(tmp, 'readings.html'); fs.writeFileSync(RUBY, `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>Readings</title></head><body><p><ruby>東京<rt>とうきょう</rt></ruby>へ行った。</p><p><ruby>帰<rt>かえ</rt></ruby>った。</p></body></html>`);
/** A PDF of nearly empty pages, one shown turned, and one whose few words are read in another order at another size (a form's are). */
async function sparse(file) {
  const { PDFDocument, StandardFonts, degrees } = require('pdf-lib'), d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica);
  for (const lines of [[['Lanterns', 60, 24], ['Alone at the top, and nothing under it.', 100, 12], ['41', 810, 10]], [['Harbour', 420, 24]], Array.from({ length: 12 }, (_, i) => [`Row ${i + 1} of a page that is shown turned to its side by the file.`, 100 + i * 20, 12])]) {
    const p = d.addPage([595, 842]); for (const [t, y, size] of lines) p.drawText(t, { x: 72, y: 842 - y, size, font }); if (lines.length > 5) p.setRotation(degrees(90));
  }
  const form = d.addPage([595, 842]); for (const [t, x, y, size] of [['Name', 300, 120, 12], ['Street', 140, 117, 9], ['Town', 360, 106, 12], ['Born', 100, 134, 9], ['Trade', 440, 100, 12], ['Pier', 480, 176, 12]]) form.drawText(t, { x, y: 842 - y, size, font });
  fs.writeFileSync(file, await d.save());
}

/** An Arabic page with a line of English under it, and a paragraph with an English title in it. */
async function mixed(b, file) {
  const font = fs.readFileSync(path.join(APP, 'src/assets/fonts/NotoNaskhArabic-Variable.woff2')).toString('base64'), p = await b.newPage();
  await p.setContent(`<html dir="rtl" lang="ar"><style>@font-face{font-family:N;src:url(data:font/woff2;base64,${font})}@page{size:420px 595px;margin:0}body{margin:50px;font:20px/1.8 N;text-align:justify}</style><p>يرى الباحث أن الكتاب كان له أثر واسع في عصره، وقد اعتمد المؤلف على من سبقه في عرض رأيه. وبين أن الأصل في ذلك كله هو العمل، وأن الناس في حاجة إلى نظام يحفظ لهم حقوقهم ويمنع عنهم الظلم.</p>
<p>ومن أشهر ما كتب في هذا الباب كتاب An Inquiry into the Nature and Causes of the Wealth of Nations وقد نقل إلى العربية أكثر من مرة، ثم اختصره بعضهم للطلاب.</p><p dir="ltr" lang="en" style="text-align:left">The Principles of Political Economy, London, 1817.</p></html>`);
  await p.evaluate(() => document.fonts.ready); fs.writeFileSync(file, await p.pdf({ preferCSSPageSize: true })); await p.close();
}

const wait = (p, ms) => p.waitForTimeout(ms);
async function open(b, port, file, { phone, page, pen }) {
  const ctx = await b.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1280, height: 800 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route((u) => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname), (r) => r.abort());
  // (The Android app on a phone whose screen takes a pen too, as its web view told of it before 2023: a fine pointer, and no coarse one.)
  if (pen) await ctx.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => mm(q.replace('(pointer: coarse)', '(pointer: none)')); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message)); p.done = () => ctx.close();
  await p.goto(`http://127.0.0.1:${port}/`); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ tapToTurn: true })); }); await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('input[type=file]', [file]); await p.waitForSelector('.book-card', { timeout: 60000 }); await wait(p, 300);
  const id = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result[0].id); }; }));
  await p.evaluate((i) => { location.hash = `#/read/${i}`; }, id);
  if (page) { await p.waitForSelector('.pdf-page', { timeout: 30000 }); await wait(p, 500); await p.evaluate((n) => window.__krPdfViewer.goTo(n), page); await p.waitForFunction((n) => window.__krPdfViewer.shown.get(n)?.text === 'done', page, { timeout: 30000 }); await wait(p, 400); } else { await p.waitForSelector('.kr-content p', { timeout: 30000 }); await wait(p, 1500); }
  // A finger, as the browser itself recognises it: held long enough it picks the word.
  const cdp = await ctx.newCDPSession(p); const ev = (type, x, y) => { cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }).catch(() => 0); };
  p.finger = async (x, y, ms = 40) => { if (!p.touch) { p.touch = true; await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' }); } ev('mousePressed', x, y); await wait(p, ms); ev('mouseReleased', x, y); await wait(p, 60); };
  // A finger that moves the page.
  p.pan = async (x, y0, y1) => { const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] }); await t('touchStart', y0); for (let i = 1; i <= 8; i++) { await t('touchMove', y0 + (y1 - y0) * i / 8); await wait(p, 16); } await t('touchEnd'); await wait(p, 900); };
  return p;
}
const said = (p) => p.evaluate(() => getSelection().toString().replace(/\s+/g, ' ').trim());
/** The words from the first `a` (`alone`: a piece of its own, as a drop capital is) to the next `z` in the text layer of a page (or a book's paragraphs), selected. */
const pick = (p, a, z, alone = false) => p.evaluate(([a, z, alone]) => {
  const root = document.querySelector('.pdf-scroll') ? window.__krPdfViewer.pageElement(window.__krPdfViewer.current).querySelector('.textLayer') : document.querySelector('.kr-content'); const w = document.createTreeWalker(root, 4); let n, from = null, to = null;
  while (!to && (n = w.nextNode())) { let i = from ? 0 : n.data.indexOf(a); if (!from && i >= 0 && (!alone || n.data.trim() === a)) { from = [n, i]; if (z === undefined) { to = [n, i + a.length]; break; } } if (from) { i = n.data.indexOf(z, i); if (i >= 0) to = [n, i + z.length]; } }
  if (from && to) getSelection().setBaseAndExtent(...from, ...to); return !!to;
}, [a, z, alone]);
/** All the words of the page shown. */
const all = (p) => p.evaluate(() => getSelection().selectAllChildren(window.__krPdfViewer.pageElement(window.__krPdfViewer.current).querySelector('.textLayer')));
const grow = async (p) => { await p.waitForSelector('.sel-toolbar .grow', { timeout: 3000 }).catch(() => 0); const g = p.locator('.sel-toolbar .grow'); if (!(await g.count())) return null; const name = await g.getAttribute('aria-label'), look = await g.evaluate((e) => [...e.querySelectorAll('path')].map((x) => getComputedStyle(x).transform).join()); await g.click(); await wait(p, 350); return { name, look, text: await said(p) }; };
const copied = async (p, how) => { await p.evaluate(() => navigator.clipboard.writeText('')); await how(); await wait(p, 200); return p.evaluate(() => navigator.clipboard.readText()); };

/** Points on the blank of the page shown: how many pick a word that is neither the nearest to them nor on the line at their height
 *  (or the nearest above or below it: past the end of a short line, that line's end is right though a longer one is nearer). */
const leaps = (p) => p.evaluate(() => {
  const layer = window.__krPdfViewer.pageElement(window.__krPdfViewer.current).querySelector('.textLayer'), spans = [...layer.querySelectorAll(':scope > span')].filter((e) => e.textContent.trim());
  const boxes = spans.map((e) => { const r = document.createRange(), t = e.firstChild; r.setStart(t, 0); r.setEnd(t, t.data.trimEnd().length); return r.getBoundingClientRect(); }), hs = boxes.map((r) => r.height).sort((a, b) => a - b), h = hs[hs.length >> 1];
  const up = (r, y) => Math.max(r.top - y, 0, y - r.bottom), far = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), up(r, y)); let n = 0, bad = 0;
  for (let y = 80; y < innerHeight - 90; y += 7) for (let x = 20; x < innerWidth - 15; x += 9) {
    const at = document.elementFromPoint(x, y); if (!layer.parentElement.contains(at)) continue; const ds = boxes.map((r) => far(r, x, y)), near = Math.min(...ds); if (near < 2) continue; n++;
    const c = document.caretPositionFromPoint(x, y)?.offsetNode, i = spans.indexOf(c?.nodeType === 3 ? c.parentElement : c); if (i < 0 || (ds[i] > near + h * 2.5 && up(boxes[i], y) > Math.min(...boxes.map((r) => up(r, y))) + 3)) bad++;
  } return { n, bad, share: Math.round(1000 * bad / n) / 10 };
});
/** The selection's end moved as Android moves a handle: from `y0` to `y1` — there for `still` ms not moved at all — and held there,
 *  with a finger's tremble. */
const drag = (p, y0, y1, still = 0) => p.evaluate(async ([y0, y1, still]) => {
  const sc = document.querySelector('.pdf-scroll') ?? document.querySelector('.reader-scroll'), rest = (ms) => new Promise((r) => setTimeout(r, ms)), box = sc.getBoundingClientRect(); y1 = Math.max(box.top + 24, Math.min(box.bottom - 50, y1));
  const put = (y, first, x = 200) => { const c = document.caretPositionFromPoint(x, y); if (!c || !sc.contains(c.offsetNode)) return; if (first) getSelection().setBaseAndExtent(c.offsetNode, c.offset, c.offsetNode, Math.max(0, c.offset - 2)); else getSelection().extend(c.offsetNode, c.offset); };
  put(y0, true); await rest(900); let a = sc.scrollTop; for (let i = 1; i <= 12; i++) { put(y0 + (y1 - y0) * i / 12); await rest(30); }
  if (still) { await rest(still); a = sc.scrollTop; }
  for (let i = 0; i < 24; i++) { put(y1 + i % 2, false, still ? 200 + i % 2 * 9 : 200); await rest(50); } const b = sc.scrollTop; await rest(1200); const c = sc.scrollTop; await rest(500); return { moved: Math.round(b - a), after: Math.round(c - b), still: Math.round(sc.scrollTop - c) };
}, [y0, y1, still]);
/** A word picked `d` px from the foot of what scrolls (`d` < 0: from its top), and the end taken along that same line, then held. */
const slide = (p, d) => p.evaluate(async (d) => {
  const sc = document.querySelector('.pdf-scroll') ?? document.querySelector('.reader-scroll'), rest = (ms) => new Promise((r) => setTimeout(r, ms)), box = sc.getBoundingClientRect(), s = getSelection();
  s.removeAllRanges(); await rest(900); const top = (x, y) => { const c = document.caretPositionFromPoint(x, y), r = document.createRange(); if (c?.offsetNode.nodeType !== 3 || !sc.contains(c.offsetNode)) return null; r.setStart(c.offsetNode, c.offset); return [c, Math.round(r.getBoundingClientRect().top)]; };
  let y = d > 0 ? box.bottom - d : box.top - d; const same = () => { const a = top(90, y), b = top(300, y); return a && b && a[1] === b[1] && b[0].offset - a[0].offset > 8; }; for (let i = 0; i < 40 && !same(); i++) y -= Math.sign(d) * 2;
  const put = (x) => { const c = top(x, y)?.[0]; if (c) s.extend(c.offsetNode, c.offset); }, c0 = top(90, y)?.[0], a = sc.scrollTop; if (!c0) return null;
  s.collapse(c0.offsetNode, c0.offset); s.modify('extend', 'forward', 'word'); await rest(900); for (let i = 1; i <= 16; i++) { put(130 + 170 * i / 16); await rest(35); } for (let i = 0; i < 12; i++) { put(300 + i % 2 * 4); await rest(50); } await rest(400);
  return { moved: Math.round(sc.scrollTop - a), letters: s.toString().length };
}, d);
/** What Android does when the handle at the end is taken and the selection's beginning is off the screen: the text's first word picked in
 *  its place, the end `n` letters on. `put`: how far the beginning is moved off the screen first, to its right and up. Then what is said. */
const misled = (p, put, n = 1) => p.evaluate(async ([right, up, n]) => {
  const sc = document.querySelector('.pdf-scroll') ?? document.querySelector('.reader-scroll'), rest = (ms) => new Promise((r) => setTimeout(r, ms)), s = getSelection(), at = () => { const r = s.getRangeAt(0).cloneRange(); r.collapse(true); return r.getBoundingClientRect(); };
  sc.scrollLeft += right ? at().left - innerWidth - right : 0; sc.scrollTop += up ? at().bottom - sc.getBoundingClientRect().top + up : 0; await rest(900); const was = s.toString(), first = document.createTreeWalker(sc.querySelector('.textLayer') ?? sc.querySelector('.kr-content'), 4).nextNode();
  for (let i = 1; i <= n; i++) { s.setBaseAndExtent(first, 0, s.focusNode, s.focusOffset + 1); await rest(40); } const during = s.toString().length; await rest(1500); return { was, during, now: s.toString() };
}, [...put, n]);
/** The letters selected, and those of them whose middle is on no box of `sel` (the highlight made of them). */
const uncovered = (p, sel) => p.evaluate((sel) => {
  if (!sel) { window.__picked = getSelection().rangeCount ? getSelection().getRangeAt(0).cloneRange() : null; return null; }
  const boxes = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()), R = window.__picked; let n = 0, out = ''; if (!R) return { n, out };
  for (const e of document.querySelectorAll('.pdf-page .textLayer > span')) { const t = e.firstChild; for (let k = 0; k < t.length; k++) { if (!/[\p{L}\p{N}]/u.test(t.data[k]) || R.comparePoint(t, k) || R.comparePoint(t, k + 1)) continue; const c = document.createRange(); c.setStart(t, k); c.setEnd(t, k + 1); const q = c.getBoundingClientRect(), x = q.x + q.width / 2, y = q.y + q.height / 2; n++; if (!boxes.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) out += t.data[k]; } }
  return { n, out };
}, sel);
/** The selection's end taken `n` words on; and whether the paint of a selection in a PDF lies on all of it. */
const extend = (p, n) => p.evaluate((n) => { const s = getSelection(), w = s.focusNode?.parentElement; if (!w?.parentElement.classList.contains('textLayer')) return; const c = [...w.parentElement.children], e = c[Math.min(c.length - 1, c.indexOf(w) + n)].firstChild; s.extend(e, e.data.trimEnd().length); }, n).then(() => wait(p, 700));
const painted = async (p) => { await uncovered(p); return uncovered(p, '.pdf-sel path'); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const port = server.address().port; const b = await chromium.launch({ args: ['--blink-settings=editingBehaviorType=3'] });

  /* ---------- a PDF, with a finger ---------- */
  let p = await open(b, port, PDF('book-xelatex'), { phone: true, page: 5 });
  let r = await leaps(p); ok(`PDF: the blank of a page picks the word nearest to it (${r.bad} of ${r.n} points leap)`, r.n > 800 && r.share <= 3, r);
  const spot = await p.evaluate(() => { const l = window.__krPdfViewer.pageElement(5).querySelector('.textLayer'), b = [...l.children].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }).sort((a, b) => a.top - b.top), w = b[3]; const pg = l.getBoundingClientRect(); return { word: [w.left + 40, w.top + w.height / 2], foot: [pg.left + pg.width * 0.25, (b.at(-1).top + b.at(-2).bottom) / 2] }; });
  const bars = () => p.evaluate(() => !document.querySelector('.reader-view').classList.contains('immersive')), width = () => p.evaluate(() => document.querySelector('.pdf-page').getBoundingClientRect().width);
  const b0 = await bars(); await p.finger(...spot.foot); await wait(p, 500); ok('PDF: a tap on the blank shows or hides the bars', (await bars()) !== b0); await p.finger(...spot.foot); await wait(p, 500);
  await p.finger(...spot.foot, 750); await wait(p, 300); ok('PDF: a hold on the empty foot of the page picks nothing', (await said(p)) === '', await said(p));
  await p.finger(...spot.word, 750); await wait(p, 700); const word = await said(p); ok('PDF: a hold on a word picks it', /^\S+$/.test(word), word);
  const b1 = await bars(); await p.finger(...spot.foot); await wait(p, 500); ok('PDF: a tap that lets the selection go does only that', (await said(p)) === '' && (await bars()) === b1, [await said(p), b1, await bars()]);
  const w0 = await width(); await p.finger(...spot.foot); await p.finger(...spot.foot); await wait(p, 800); ok('PDF: a double tap on the blank zooms', (await width()) > w0 * 1.3, [w0, await width()]); await p.finger(...spot.foot); await p.finger(...spot.foot); await wait(p, 800);
  r = await drag(p, 400, 900); ok(`PDF: the selection's end at the foot of the screen scrolls it (${r.moved} px), and stops with it`, r.moved > 150 && r.after < 260 && !r.still, r);
  await p.evaluate(() => { getSelection().removeAllRanges(); window.__krPdfViewer.goTo(5); }); await wait(p, 1200); r = await drag(p, 400, 900, 1000); ok(`PDF: a finger at rest there a second, then moved again, scrolls on (${r.moved} px)`, r.moved > 80, r);
  await p.evaluate(() => { document.querySelector('.pdf-scroll').scrollTop -= 300; }); await wait(p, 900); r = await slide(p, -50); ok('PDF: moved along a line near the edge it scrolls nothing', !!r && !r.moved && r.letters > 5 && r.letters < 90, r);
  await p.evaluate(() => { const v = window.__krPdfViewer; getSelection().removeAllRanges(); v.goTo(5, 0.7); }); await p.waitForFunction(() => [5, 6].every((n) => window.__krPdfViewer.shown.get(n)?.text === 'done'), null, { timeout: 30000 }); await wait(p, 600);
  await p.evaluate(() => { const at = (n) => window.__krPdfViewer.pageElement(n).querySelector('.textLayer').children, a = at(5), b = at(6), z = b[Math.min(4, b.length - 6)].firstChild; getSelection().setBaseAndExtent(a[a.length - 6].firstChild, 0, z, z.data.trimEnd().length); }); await wait(p, 900);
  const over = await said(p); await p.evaluate(() => { document.querySelector('.pdf-scroll').scrollTop += window.__krPdfViewer.pageElement(6).getBoundingClientRect().top - 80; }); await wait(p, 1200); await p.setViewportSize({ width: 915, height: 412 }); await wait(p, 3500);
  r = { same: (await said(p)) === over, bands: await p.locator('.pdf-sel').count(), bar: await p.locator('.sel-toolbar').count() }; ok('PDF: words of two pages stay selected when the phone is turned, one of the pages off the screen', over.length > 60 && r.same && r.bands === 2 && r.bar === 1, r);
  await extend(p, 3); const more = await said(p); r = [await painted(p)]; await p.pan(400, 300, 240); r.push(await painted(p)); ok('PDF: after that the paint follows the end moved on, and stays when a finger moves the page', more.length > over.length + 20 && (await said(p)) === more && r.every((x) => x.n > 60 && !x.out), r);
  await p.evaluate(() => window.__krPdfViewer.zoom(0.3)); await wait(p, 2500); ok('PDF: and a zoom brings back the longer selection', more.length > 60 && (await said(p)) === more, [more, await said(p)]);
  ok('PDF, a finger: no page errors', !p.errors.length, p.errors); await p.done();

  /* ---------- a PDF, with a mouse ---------- */
  p = await open(b, port, PDF('book-xelatex'), { phone: false, page: 5 });
  await pick(p, 'Her father', 'thrown away'); await wait(p, 500); r = await p.evaluate(() => { const svg = document.querySelector('.pdf-page .pdf-sel'), l = document.querySelector('.pdf-page .textLayer > span'); const hs = [...(svg?.querySelector('path').getAttribute('d') ?? '').matchAll(/v([\d.]+)h/g)].map((m) => +m[1]); return { hs, own: getComputedStyle(l, '::selection').backgroundColor }; });
  ok('PDF: the selection is a band for each line, as high as one another', r.hs.length === 3 && Math.max(...r.hs) < Math.min(...r.hs) * 1.15 && /, 0\)|transparent/.test(r.own), r);
  const lines = 'Her father had kept the lamp before her, and his mother before\nhim. The keeping passed down the family like a coat that was let out\nand taken in, never quite fitting anyone, never quite thrown away';
  let text = await copied(p, () => p.keyboard.press('Control+C')); ok('PDF: Ctrl+C takes the lines as they are read', text === lines, text);
  text = await copied(p, () => p.locator('.sel-toolbar .sel-row button').first().click()); ok('PDF: and the toolbar the same', text === lines, text);
  await all(p); await wait(p, 400); text = await copied(p, () => p.keyboard.press('Control+C')); ok('PDF: a drop capital is copied in its word', text.includes('The Lamp Keeper\nThe lamp on the north pier'), text.slice(0, 200));
  await pick(p, 'brass'); await wait(p, 400); const steps = [await grow(p), await grow(p), await grow(p)];
  ok('PDF: the button takes the sentence, over its lines', steps[0]?.text.startsWith('She came') && steps[0].text.endsWith('which came first.'), steps[0]); ok('PDF: then the paragraph, from its drop capital', steps[1]?.text.startsWith('T') && steps[1].text.endsWith('which came first.') && steps[1].text.length > steps[0].text.length + 80, steps[1]);
  ok('PDF: then the words first picked; each step is named', steps[2]?.text === 'brass' && new Set(steps.map((x) => x.name)).size === 3, steps);
  const line = await p.evaluate(() => { const e = [...document.querySelectorAll('.pdf-page .textLayer > span')].find((x) => x.textContent.startsWith('him. The keeping')); const r = document.createRange(); r.selectNodeContents(e); document.querySelector('.pdf-scroll').scrollTop += r.getBoundingClientRect().top - 400; const q = r.getBoundingClientRect(); return [q.left + 8, q.top + q.height / 2, q.height]; });
  await p.mouse.click(line[0], line[1], { clickCount: 3 }); await wait(p, 600); text = await said(p); ok('PDF: three clicks take the paragraph', text.startsWith('Her father') && text.endsWith('thrown away.'), text);
  await p.evaluate(() => getSelection().removeAllRanges()); await wait(p, 300); await p.mouse.move(line[0], line[1]); await p.mouse.down(); await p.mouse.move(line[0] + 80, line[1] + line[2] * 1.5, { steps: 4 }); await wait(p, 600); const during = await p.locator('.sel-toolbar').count(); const got = await said(p); await p.mouse.up(); await wait(p, 500);
  ok('PDF: the menu waits for the mouse to let go', !during && (await p.locator('.sel-toolbar').count()) === 1, [during, await p.locator('.sel-toolbar').count(), got, await said(p)]);
  await pick(p, 'brass', 'forgot'); await wait(p, 300);
  r = await p.evaluate(async () => { const o = Range.prototype.intersectsNode; let n = 0; Range.prototype.intersectsNode = function (x) { n++; return o.call(this, x); }; const s = getSelection(); s.extend(s.focusNode, 1); await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))); Range.prototype.intersectsNode = o; return { asked: n, words: s.focusNode.parentElement.parentElement.children.length }; }); ok('PDF: the end moved asks the browser of a few words, not of every one of the page', r.words > 15 && r.asked < 5, r);
  await pick(p, 'brass', 'forgot'); await wait(p, 300); const before = await said(p); await p.mouse.move(640, 400); await p.keyboard.down('Control'); for (let i = 0; i < 3; i++) { await p.mouse.wheel(0, -240); await wait(p, 60); } await p.keyboard.up('Control'); await wait(p, 2200);
  r = { same: (await said(p)) === before, bands: await p.locator('.pdf-page .pdf-sel').count(), bar: await p.locator('.sel-toolbar').count() }; ok('PDF: a selection outlives a zoom, painted, its menu with it', before.length > 40 && r.same && r.bands === 1 && r.bar === 1, r);
  await extend(p, 1); r = await painted(p); ok('PDF: the paint follows the end moved on after the zoom', r.n > before.replace(/\W/g, '').length && !r.out, r);
  r = await p.locator('.pdf-sel').count(); await p.evaluate(() => { location.hash = '#/'; }); await wait(p, 700); ok('PDF: nothing of it stays when the book is closed', r === 1 && !(await p.locator('.pdf-sel, .sel-toolbar').count()) && !p.errors.length, p.errors); await p.done();

  const SPARSE = path.join(tmp, 'sparse.pdf'); await sparse(SPARSE); p = await open(b, port, SPARSE, { phone: false, page: 1 }); r = [];
  for (const [n, q] of [[1, 'Lanterns'], [1, 'Alone'], [1, '41'], [2, 'Harbour']]) { await p.evaluate(([n, q]) => { window.__krPdfViewer.goTo(n === 1 ? 2 : 1); return window.__krPdfViewer.highlightOnPage(n, q); }, [n, q]); await wait(p, 900); r.push(await p.evaluate((n) => { const t = window.__krPdfViewer.pageElement(n).querySelector('.textLayer .highlight'), c = document.createRange(); if (!t) return null; c.selectNodeContents(t); const a = c.getBoundingClientRect(), s = document.querySelector('.pdf-scroll').getBoundingClientRect(); return a.top >= s.top && a.bottom <= s.bottom; }, n)); }
  ok('PDF: a word searched for is on the screen, on a page nearly empty too', r.every(Boolean), r);
  await p.evaluate(() => window.__krPdfViewer.goTo(3)); await p.waitForFunction(() => window.__krPdfViewer.shown.get(3)?.text === 'done' && window.__krPdfViewer.current === 3, null, { timeout: 30000 }); await pick(p, 'Row', 'file.'); await wait(p, 500); await uncovered(p); await p.locator('.sel-toolbar .dot').nth(3).click(); await wait(p, 600);
  r = await uncovered(p, '.pdf-hl'); ok('PDF: a highlight on a page shown turned holds every letter picked', r.n > 40 && !r.out, r); await p.done();
  p = await open(b, port, SPARSE, { phone: true, page: 4 }); const order4 = () => p.evaluate(() => [...window.__krPdfViewer.pageElement(4).querySelectorAll('.textLayer > span')].map((e) => e.textContent.trim())), size = async (k) => { await p.evaluate((k) => window.__krPdfViewer.rescale(window.__krPdfViewer.scale * k), k); await wait(p, 500); await p.waitForFunction(() => window.__krPdfViewer.shown.get(4)?.text === 'done', null, { timeout: 30000 }); await wait(p, 500); };
  r = { was: await order4(), back: [] }; let k = 0; for (k of [1.4, 1.5, 1.7, 2, 1.2, 1.3]) { await size(k); r.then = await order4(); await size(1 / k); if (r.then.join() !== r.was.join()) break; }
  for (const w of r.was) { await pick(p, w); await wait(p, 500); await size(k); r.back.push(await said(p)); await p.evaluate(() => getSelection().removeAllRanges()); await size(1 / k); }
  ok('PDF: at a size where the page is read in another order the selection comes back on the same words', r.was.length === 6 && r.then.join() !== r.was.join() && r.back.join() === r.was.join(), r); await p.done();
  p = await open(b, port, PDF('paper-pdflatex'), { phone: false, page: 1 });
  await all(p); await wait(p, 400); text = await copied(p, () => p.keyboard.press('Control+C')); const order = ['shows\nhow.', '2 Method', 'river term and the mixing', '3 Results', 'We think\n', 'the weir holds'].map((x) => text.indexOf(x));
  ok('PDF: two columns are read one after the other, though the page\'s number stands under their gutter', order.every((i, k) => i >= 0 && (!k || i > order[k - 1])), order); await p.done();
  p = await open(b, port, PDF('arabic-lo'), { phone: true, page: 1 }); r = await leaps(p); ok(`PDF, Arabic: the blank of a page picks the word nearest to it (${r.bad} of ${r.n})`, r.n > 800 && r.share <= 5, r);
  await pick(p, 'هِمَّةٍ'); await wait(p, 700); const arabic = await grow(p); ok('PDF, Arabic: its sentence', !!arabic && /^إِنَّ طَالِبَ/.test(arabic.text) && /بَعِيدًا\.$/.test(arabic.text), arabic);
  // (A phone's handle let go between two words leaves the end at the next word's element, before its first letter; and a beginning may stand after a word's last.)
  await p.evaluate(() => { const w = (s) => [...document.querySelectorAll('.pdf-page .textLayer > span')].find((e) => e.textContent.trim() === s); getSelection().setBaseAndExtent(w('طَالِبَ'), 1, w('صَبْرٍ'), 0); }); await wait(p, 700);
  const three = 'العِلْمِ يَحْتَاجُ إِلَى', on = () => p.evaluate(() => { const b = document.querySelector('.pdf-sel path')?.getBoundingClientRect(); return ['طَالِبَ', 'العِلْمِ', 'إِلَى', 'صَبْرٍ'].map((s) => { const c = document.createRange(); c.selectNodeContents([...document.querySelectorAll('.pdf-page .textLayer > span')].find((e) => e.textContent.trim() === s)); const q = c.getBoundingClientRect(), x = q.left + q.width / 2; return !!b && x > b.left && x < b.right; }).join(); });
  r = [await on(), await copied(p, () => p.keyboard.press('Control+C'))]; await p.evaluate(() => window.__krPdfViewer.zoom(1.2)); await wait(p, 2500); r.push(await on(), await copied(p, () => p.keyboard.press('Control+C')));
  ok('PDF, Arabic: an end between two words takes neither the one after it nor, at the beginning, the one before it; and a zoom keeps it', r.join('|') === Array(2).fill(`false,true,true,false|${three}`).join('|'), r);
  await all(p); await wait(p, 700); text = await copied(p, () => p.keyboard.press('Control+C')); const lesson = ['فِي آدَابِ', 'إِنَّ طَالِبَ', 'وَشَيْخٍ نَاصِحٍ', 'السَّبْتُ', 'النَّحْوُ', 'الأَحَدُ', 'الصَّرْفُ', 'الثُّلَاثَاءُ', 'البَلَاغَةُ'].map((x) => text.indexOf(x));
  ok('PDF, Arabic: read from the top, a sentence whole, a table row by row', lesson.every((i, k) => i >= 0 && (!k || i > lesson[k - 1])), lesson);
  // (What a web view of 2023 looks for a word in: with nothing between two lines, or two cells, a word held was both.)
  text = await p.evaluate(() => getSelection().toString()); ok('PDF, Arabic: a line\'s last word and the next line\'s first are two words, and so are two cells\'', /وَمِمْحَاةٌ\s*\n\s*جَدْوَلُ/.test(text) && /السَّبْتُ\s*\n\s*8\s*\n\s*النَّحْوُ/.test(text), text.slice(-260)); await p.done();
  const MIXED = path.join(tmp, 'mixed.pdf'); await mixed(b, MIXED); p = await open(b, port, MIXED, { phone: true, page: 1 }); const plainly = (t) => t?.normalize('NFKC').replace(/\s+/g, ' '); r = [];
  for (const w of ['الأصل', 'أشهر']) { await p.evaluate((w) => { const e = [...document.querySelectorAll('.pdf-page .textLayer > span')].map((x) => x.firstChild).find((x) => x.data.normalize('NFKC').includes(w)); const c = [...e.data]; let i = 0; while (c.slice(i).join('').normalize('NFKC').includes(w)) i++; getSelection().setBaseAndExtent(e, i - 1, e, i); }, w); await wait(p, 700); r.push(plainly((await grow(p))?.text), plainly((await grow(p))?.text)); }
  ok('PDF, Arabic: with English words in it, and an English line under it, its sentence and its paragraph are whole', /^وبين أن.*عنهم الظلم\.$/.test(r[0]) && /^يرى الباحث.*عنهم الظلم\.$/.test(r[1]) && /^ومن أشهر.*Wealth of Nations.*بعضهم للطلاب\.$/.test(r[2]), r); await p.done();

  p = await open(b, port, PDF('arabic-lo'), { phone: true, page: 1 }); await p.evaluate(() => window.__krPdfViewer.zoom(2.4)); await wait(p, 2500); await pick(p, 'طَوِيلٍ'); await wait(p, 900); r = await misled(p, [12, 0]);
  ok('PDF: a word half beyond the screen\'s edge stays the beginning when the handle at its end is taken', r.during > r.was.length + 20 && r.was.length > 5 && r.now.startsWith(r.was) && r.now.length < r.was.length + 4, r); await p.done();

  /* ---------- a text book ---------- */
  p = await open(b, port, BOOK, { phone: true });
  await pick(p, 'never'); await wait(p, 700); const talk = [await grow(p), await grow(p), await grow(p)]; ok('book: the sentence, the paragraph, the words again', talk[0]?.text === '“I never did!”' && /^Mr\. Hale.*he left\.$/.test(talk[1]?.text) && talk[2]?.text === 'never', talk);
  ok('book: the button looks another when it goes back', talk[0].look === talk[1].look && talk[2].look !== talk[1].look, talk.map((x) => x.look));
  await pick(p, 'Picking'); await wait(p, 700); r = [(await grow(p))?.text, await p.locator('.sel-toolbar .grow').isDisabled()]; await pick(p, 'Watson'); await wait(p, 1200); r.push(await p.locator('.sel-toolbar .grow').isDisabled()); ok('book: with nothing larger to take the button is dimmed, until other words are picked', r[0] === 'Picking' && r[1] && !r[2], r);
  const seen = await p.evaluate(() => document.querySelector('.reader-scroll').scrollTop); r = []; for (const w of ['heron', 'cormorant']) { await p.evaluate((w) => { const e = [...document.querySelectorAll('.kr-content p')].find((x) => x.textContent.includes(w)); const t = document.createTreeWalker(e, 4); let n; while ((n = t.nextNode()) && !n.data.includes(w)); const i = n.data.indexOf(w); n.parentElement.scrollIntoView(); const d = document.createRange(); d.setStart(n, i); const s = document.querySelector('.reader-scroll'); s.scrollTop += d.getBoundingClientRect().top - 400; getSelection().setBaseAndExtent(n, i, n, i + w.length); }, w); await wait(p, 1200); r.push((await grow(p))?.text, (await grow(p))?.text); }
  ok('book: paragraphs parted by single line breaks are taken one at a time, a verse whole', r[0] === 'A heron stood on the wall by the harbour.' && /^The 13th day.*went after it\.$/.test(r[1]) && r[1].length < 200 && [r[2], r[3]].includes('The sea is a slow bell, the night a cormorant. Nobody counts the waves.'), r); await p.evaluate((y) => { getSelection().removeAllRanges(); document.querySelector('.reader-scroll').scrollTop = y; }, seen); await wait(p, 900);
  await pick(p, 'الرجل'); await wait(p, 700); const who = await grow(p); ok('book, Arabic: what is quoted goes with who said it', who?.text === '«هل جئت؟» قال الرجل.', who);
  await pick(p, 'Watson'); const at = await p.evaluate(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); getSelection().removeAllRanges(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await wait(p, 800);
  await p.finger(...at, 750); await wait(p, 700); const held = await said(p); const top = () => p.evaluate(() => Math.round(document.querySelector('.reader-scroll').scrollTop)), s0 = await top(); await p.finger(200, 700); await wait(p, 700);
  ok('book: a tap that lets the selection go turns no page', held === 'Watson' && (await said(p)) === '' && (await top()) === s0, [held, await said(p), s0, await top()]); await p.finger(200, 700); await wait(p, 900); ok('book: the next tap turns it', (await top()) > s0, [s0, await top()]);
  await p.evaluate(() => { document.querySelector('.reader-scroll').scrollTop = 900; }); await wait(p, 500); r = await drag(p, 420, 900); ok(`book: the selection's end at the foot of the screen scrolls it (${r.moved} px), and stops with it`, r.moved > 150 && r.after < 200 && !r.still, r);
  await p.evaluate(() => { document.querySelector('.reader-scroll').scrollTop = 1500; }); await wait(p, 500); r = await drag(p, 420, 0); ok(`book: and at its top, back (${r.moved} px)`, r.moved < -150 && r.after > -200 && !r.still, r);
  r = [await slide(p, 60), await slide(p, 40), await slide(p, -50)]; ok('book: moved along a line near the edge it scrolls nothing', r.every((x) => x && !x.moved && x.letters > 5 && x.letters < 60), r);
  ok('book: no page errors', !p.errors.length, p.errors); await p.done();
  p = await open(b, port, LONG, { phone: true, pen: true }); await pick(p, 'Sentence'); await wait(p, 1200); r = await p.evaluate(() => { const w = getSelection().getRangeAt(0).getBoundingClientRect(), m = document.querySelector('.sel-toolbar')?.getBoundingClientRect(); return [matchMedia('(pointer: coarse)').matches, m && Math.round(m.top - w.bottom)]; });
  ok(`book: on a phone that takes a pen too the menu leaves the handles free (${r[1]} px)`, !r[0] && r[1] >= 36, r); r = await drag(p, 420, 900); ok(`book: and the selection's end at its foot scrolls it (${r.moved} px)`, r.moved > 150 && !r.still, r);
  await p.evaluate(() => { getSelection().removeAllRanges(); document.querySelector('.reader-scroll').scrollTop = 0; }); await wait(p, 900); await pick(p, 'Sentence 3', 'the ferryman'); await wait(p, 900); r = await misled(p, [0, 8], 3);
  ok('book: a beginning scrolled off the screen stays when the handle at the end is taken', r.was.startsWith('Sentence 3') && r.during > r.was.length + 100 && r.now.startsWith(r.was) && r.now.length < r.was.length + 6, r);
  r = await p.evaluate(async () => { const s = getSelection(), t = document.createTreeWalker(document.querySelector('.kr-content p'), 4).nextNode(), i = t.data.indexOf('Sentence 7'); document.querySelector('.reader-scroll').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })); s.setBaseAndExtent(t, i, t, i + 8); await new Promise((f) => setTimeout(f, 1500)); return s.toString(); });
  ok('book: but another word held is that word', r === 'Sentence', r); await p.done();
  p = await open(b, port, RUBY, { phone: false }); await pick(p, '東', '帰'); await wait(p, 300); text = await copied(p, () => p.keyboard.press('Control+C')); ok('book: copied without the readings, a paragraph a line', text === '東京へ行った。\n帰', text); await p.done();

  // (The word so far down its paragraph that the menu above it covers lines between, and not the first: another machine's fonts break the lines elsewhere.)
  p = await open(b, port, LONG, { phone: false }); await pick(p, 'ferryman'); await wait(p, 600); const tall = await p.evaluate(() => { const h = document.querySelector('.sel-toolbar').offsetHeight; getSelection().removeAllRanges(); return h; }); await wait(p, 400);
  await p.evaluate((tall) => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.kr-content p')); const l = r.getClientRects()[0], c = document.caretPositionFromPoint(l.left + 260, l.top + tall + 24 + l.height * 3.2), n = c.offsetNode, m = [...n.data.matchAll(/\w+/g)].find((m) => m.index + m[0].length > c.offset); getSelection().setBaseAndExtent(n, m.index, n, m.index + m[0].length); }, tall); await wait(p, 700);
  await grow(p); await grow(p); const over2 = () => p.evaluate(() => { const b = document.querySelector('.sel-toolbar').getBoundingClientRect(); return { letters: getSelection().toString().length, lines: [...getSelection().getRangeAt(0).getClientRects()].filter((q) => q.bottom > b.top + 2 && q.top < b.bottom - 2 && q.right > b.left && q.left < b.right).length }; });
  r = [await over2()]; await p.mouse.move(20, 700, { steps: 3 }); await wait(p, 300); r.push(await over2()); ok('book: once the mouse has left the menu it lies on none of the lines the button took', r[0].lines > 0 && r[1].lines === 0 && r[1].letters > 600, r); await p.done();

  /* ---------- a text with vowel signs (each in a browser of its own: one that hangs answers nothing more) ---------- */
  const SIGNS = path.join(tmp, 'signs.html'); fs.writeFileSync(SIGNS, `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Signs</title></head><body><p>إِنَّ الحَمْدَ لِلَّهِ نَحْمَدُهُ وَنَسْتَعِينُهُ.</p><p>أَمَّا بَعْدُ فَإِنَّ أَصْدَقَ الحَدِيثِ كِتَابُ اللَّهِ.</p></body></html>`);
  const within = (q, ms) => Promise.race([q, new Promise((res) => setTimeout(() => res('no answer'), ms))]);
  await Promise.all([true, false].map(async (phone) => {
    const own = await chromium.launch(), q = await open(own, port, SIGNS, { phone }); await pick(q, 'الحَمْدَ'); const [x, y] = await q.evaluate(() => { const b = getSelection().getRangeAt(0).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    if (phone) { await q.evaluate(() => getSelection().removeAllRanges()); await wait(q, 300); await within(q.finger(x, y, 750), 3000); } else { await wait(q, 500); await within(q.mouse.click(x, y, { button: 'right' }), 3000); }
    await wait(q, 700); const got = await within(said(q), 4000); ok(`book, vowel signs: ${phone ? 'a word held' : 'a right click on the word'} hangs nothing`, got === 'الحَمْدَ', got);
    if (got !== 'no answer') ok('  and the menu is there', (await q.locator('.sel-toolbar').count()) === 1); await within(own.close(), 3000);
  }));

  /* ---------- where sentences end ---------- */
  const js = require('esbuild').buildSync({ stdin: { contents: "export { sentences } from './src/ui/selectgrow'", resolveDir: APP, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', loader: { '.css': 'text' } }).outputFiles[0].text;
  const m = { exports: {} }; new Function('module', 'exports', 'require', js)(m, m.exports, require); const cut = (t, l) => { const c = m.exports.sentences(t, l); return c.map((a, i) => t.slice(a, c[i + 1]).trim()); };
  for (const [l, parts] of [['en', ['Mr. Smith met Dr. J. R. Watson at St. Pancras.', '“What?” he said.', '“I never did!”', 'See Fig. 3 and pp. 12 for more.', 'It cost, e.g. five pounds.', '1. The first.']], ['ar', ['ذهب د. أحمد إلى السوق.', '«هل جئت؟» قال الرجل.', '«نعم.»', 'قال علي: «لا.»', 'ثم عاد؟', 'وسكت.']], ['ja', ['彼は言った。', '「行こう。」と彼女は答えた。', 'それから？']], ['fr', ['M. Dupont est venu.', '« Quoi ? » dit-il.', 'Rien.']], ['en', ['— Did you come?', '— Yes, I came – late.', '—And why?']], ['ar', ['— هل أتيت؟', '— نعم، أتيت.', '— ولماذا؟']]]) { const got = cut(parts.join(l === 'ja' ? '' : ' '), l); ok(`sentences (${l})`, JSON.stringify(got) === JSON.stringify(parts), got); }

  /* ---------- the two ends of a selection, for the menu's place ---------- */
  {
    const code = require('esbuild').buildSync({ stdin: { contents: "export { selectionEnds } from './src/ui/selection'", resolveDir: APP, loader: 'ts' }, bundle: true, platform: 'browser', format: 'iife', globalName: 'E', write: false, logLevel: 'silent', define: { 'import.meta.url': '"http://127.0.0.1/"' }, loader: { '.css': 'text', '.wasm': 'empty', '.woff2': 'empty', '.ttf': 'empty', '.svg': 'text' } }).outputFiles[0].text;
    const q = await b.newPage(); await q.goto(`http://127.0.0.1:${port}/blank.json`); await q.addScriptTag({ content: code + ';window.E = E;' }); r = await q.evaluate(() => {
      const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height }), ends = (b) => { const x = window.E.selectionEnds(b); return [x.first, x.last].map((q) => [q.left, q.top, q.right, q.bottom].join(' ')).join(' | '); };
      // (A page in two columns of 300 lines of three pieces, the second column begun higher and ended lower, each column's block about it.)
      const column = (x, y, n) => [box(x, y, 240, n * 12), ...Array.from({ length: n }, (_, i) => [0, 80, 160].map((d) => box(x + d, y + i * 12, 78, 10))).flat()]; const page = ends([...column(20, 100, 300), ...column(300, 40, 320)]);
      // (A book's: 1,250 paragraphs of three lines, each with its block.)
      let reads = 0; const book = Array.from({ length: 1250 }, (_, i) => [box(10, i * 70, 380, 54), ...[0, 1, 2].map((l) => box(10, i * 70 + 3 + l * 18, l < 2 ? 380 : 120, 12))]).flat().map((b) => ({ ...b, get top() { reads++; return b.top; } })); const whole = ends(book); return { page, whole, reads: Math.round(reads / book.length) };
    }); await q.close();
    ok('a page in columns selected whole: the ends are its highest line and its lowest, though they stand amid the boxes', r.page === '300 40 538 50 | 300 3868 538 3878', r);
    ok('a book of 5,000 boxes selected whole: its first line and its last, each box looked at a few times, not once for every other', r.whole === '10 3 390 15 | 10 87469 130 87481' && r.reads < 100, r);
  }

  /* ---------- whose the blank of a page is ---------- */
  const share = require('esbuild').buildSync({ stdin: { contents: "export { reach } from './src/pdfreach'", resolveDir: APP, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' }).outputFiles[0].text; const h = { exports: {} }; new Function('module', 'exports', 'require', share)(h, h.exports, require);
  /** Of lines given as [name, left, top, right], ten high, on a page of 600 × 800: the one that has the point. */
  const whose = (lines, x, y) => { const cells = h.exports.reach(lines.map(([, l, t, r], i) => ({ l, t, r, b: t + 10, block: i, line: i })), { l: 0, t: 0, r: 600, b: 800 }); return lines.filter((_, i) => { const c = cells[i].cell; return x > c.l && x < c.r && y > c.t && y < c.b; }).map((q) => q[0]).join(); };
  const full = (name, l, r, t, n) => Array.from({ length: n }, (_, i) => [name + (i + 1), l, t + i * 12, r]);
  let lines3 = [...full('text', 50, 550, 100, 5), ['short', 50, 160, 150], ['stars', 280, 172, 320], ...full('next', 50, 550, 196, 5)]; r = [whose(lines3, 300, 164), whose(lines3, 540, 164), whose(lines3, 60, 178)];
  ok('PDF: the blank beside a paragraph\'s short last line is that line\'s, though stars stand in the middle under it', r.join() === 'short,short,stars', r);
  lines3 = [['title', 100, 40, 500], ...full('left', 50, 290, 100, 50), ...full('right', 310, 550, 100, 20), ['number', 296, 760, 302]]; r = [whose(lines3, 200, 344), whose(lines3, 430, 380), whose(lines3, 430, 600), whose(lines3, 400, 790)];
  ok('PDF: the blank under a column that ends early is that column\'s, though the page\'s number stands between the two', r.join() === 'left21,right20,right20,number', r);
  lines3 = [...full('list', 440, 540, 100, 3), ...full('a', 480, 520, 160, 4), ...full('b', 250, 290, 160, 4), ...full('c', 60, 100, 160, 4)]; r = [whose(lines3, 270, 116), whose(lines3, 80, 116), whose(lines3, 170, 176), whose(lines3, 180, 176)];
  ok('PDF: the blank beside a list\'s short lines is theirs, not the table\'s under them', r.join() === 'list2,list2,c2,b2', r);
  lines3 = [...full('head', 50, 550, 60, 1), ['name', 50, 106, 100], ['cell1', 200, 100, 300], ['cell2', 200, 112, 280], ['name2', 50, 136, 100], ['cell3', 200, 136, 300], ...full('foot', 50, 550, 180, 3)]; r = [whose(lines3, 140, 104), whose(lines3, 60, 118), whose(lines3, 170, 104), whose(lines3, 170, 118), whose(lines3, 400, 118)];
  ok('PDF: a cell of one line stands beside both lines of the next', r.join() === 'name,name,cell1,cell2,cell2', r);

  /* ---------- a page as long as a thousand lines ---------- */
  const lay = require('esbuild').buildSync({ stdin: { contents: "export { planTextLayer } from './src/pdflayer'", resolveDir: APP, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', external: ['pdfjs-dist'], loader: { '.css': 'text', '.wasm': 'empty' } }).outputFiles[0].text; const g = { exports: {} }; new Function('module', 'exports', 'require', lay)(g, g.exports, require);
  { const at = ['a line with a long exam-', 'ple goes on to the next', '今日はよい天気で', 'した。', 'the last one of the page'], v = { width: 600, height: 800, scale: 1, transform: [1, 0, 0, -1, 0, 800], rotation: 0 }; r = g.exports.planTextLayer(at.map((str, k) => ({ str, transform: [10, 0, 0, 10, 30, 700 - k * 15], width: str.length * 5, height: 10, dir: 'ltr', fontName: 'f', hasEOL: true })), v, v).spans; r = at.map((t) => { const own = r.filter((s) => t.includes(s.text.trim())); return !!own[own.length - 1]?.end; }); ok('PDF: a word goes on over a line\'s end only after a hyphen, or in a script written without spaces', r.join() === 'false,true,false,true,true', r); }
  const plan = (n) => { const H = n * 15 + 50, v = { width: 600, height: H, scale: 1, transform: [1, 0, 0, -1, 0, H], rotation: 0 }; let best = Infinity, spans = 0; for (let i = 0; i < 3; i++) { const items = Array.from({ length: n }, (_, k) => ({ str: `the words of line ${k} go on as far as the others do`, transform: [10, 0, 0, 10, 30, H - 40 - k * 15], width: 260, height: 10, dir: 'ltr', fontName: 'f', hasEOL: true })); const t = process.cpuUsage().user; spans = g.exports.planTextLayer(items, v, v).spans.length; best = Math.min(best, (process.cpuUsage().user - t) / 1000); } return { spans, ms: Math.round(best) }; };
  plan(100); r = [plan(250), plan(1000)]; ok('PDF: a page of a thousand lines is laid out in the time its length asks', r[1].spans === 1000 && r[1].ms < r[0].ms * 10, r);

  await b.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
