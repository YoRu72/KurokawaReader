// node tests/readbars.cjs: the bars over a book, a PDF and a comic on an Android phone (src/native.ts readingBars,
// shared/comic-ts/readBars.ts), on a made-up phone whose window changes as the real one's does (the Tools' tests/helpers/
// phoneBars.cjs): with «hide status and navigation bars while reading» off, the phone's bars come and go with the
// reader's; the window keeps its size and what is read its place, to the pixel, in every frame. With it on (as it is at
// first) they stay away, and the phone is asked once.      (The books are made here: no fixtures.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const { phoneBars, during, PHONE } = require('../../tools/tests/helpers/phoneBars.cjs'); const { makeCbz } = require('./helpers/comicfixture.cjs');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => { let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); r.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 900))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-readbars-')); const FILES = { text: path.join(TMP, 'River Notes.txt'), pdf: path.join(TMP, 'Long History.pdf'), comic: path.join(TMP, 'Lantern Comic.cbz') };
const SEL = { text: { page: '.reader-flow p', top: '.reader-view .topbar', foot: '.float-toolbar' }, pdf: { page: '.pdf-page', top: '.reader-view .topbar', foot: '.pdf-bar' }, comic: { page: '.comic-stage :is(img, canvas)', top: '.reader-view .topbar', foot: '.cm-bar' } };
async function make() {
  fs.writeFileSync(FILES.text, Array.from({ length: 260 }, (_, i) => `[P${i + 1}] ` + `Words of paragraph ${i + 1}, a line to read on and on. `.repeat(2 + (i * 7) % 6)).join('\n\n'));
  const { PDFDocument, StandardFonts } = require('pdf-lib'); const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica); doc.setTitle('Long History'); for (let i = 1; i <= 12; i++) doc.addPage([420, 595]).drawText(`Page ${i}`, { x: 60, y: 540, size: 24, font }); fs.writeFileSync(FILES.pdf, await doc.save());
  fs.writeFileSync(FILES.comic, await makeCbz({ pages: 6, width: 400, height: 600 }));
}
const vars = (p) => p.evaluate(() => Object.fromEntries(['top', 'bottom', 'right', 'hid'].map((k) => [k, document.documentElement.style.getPropertyValue(`--sys-${k}`)])));
const tap = (p) => p.touchscreen.tap(p.viewportSize().width / 2, p.viewportSize().height / 2); const quiet = (r) => ({ resizes: r.resizes, roots: r.roots, moved: r.moved, aside: r.aside, first: r.first, last: r.last });
/** At the very end of what is read (`sel`: its scroller) the bars go and come twice. */
const atEnd = async (p, kind, sel, name) => {
  const far = () => p.evaluate((q) => { const s = document.querySelector(q); return Math.round(s.scrollHeight - s.clientHeight - s.scrollTop); }, sel); const got = [];
  // (Paragraphs far away have a guessed height until they are drawn: the end moves on as it is reached.)
  for (let i = 0; i < 8; i++) { await p.evaluate((q) => { document.querySelector(q).scrollTop = 1e7; }, sel); await p.waitForTimeout(900); if (await far() <= 1) break; }
  for (let i = 0; i < 2; i++) { got.push(await during(p, SEL[kind], () => tap(p))); got[i].far = await far(); }
  ok(`${name}: at the very end the bars go and come, and the last lines stand still`, got.every((r) => still(r) && r.far <= 1), got.map((r) => ({ ...quiet(r), far: r.far })));
};
const still = (r) => r.turned && !r.resizes && !r.moved && !r.aside && !r.high;

(async () => {
  await make(); await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`; const br = await chromium.launch(); const errs = [];
  const phone = async (visual) => {
    const ctx = await br.newContext({ viewport: { width: 412, height: 831 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'en' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await phoneBars(p, 'Kurokawa');
    await p.addInitScript((v) => { if (!/^http/.test(location.protocol) || localStorage.getItem('test.on')) return; localStorage.setItem('test.on', '1'); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.comicZonesSeen', '1'); localStorage.setItem('kr.visual', JSON.stringify({ bookPage: 'never', tapToTurn: false, turnAnimation: 'none', ...v })); }, visual);
    await p.goto(base); await p.waitForSelector('.library-view'); await p.waitForTimeout(600); await p.setInputFiles('.library-view input[type=file]', Object.values(FILES)); p.ids = {};
    for (let i = 0; i < 120 && Object.keys(p.ids).length < 3; i++) { await p.waitForTimeout(250); const all = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.map((b) => [b.id, b.fileName || b.title])); }; })); for (const [k, f] of Object.entries(FILES)) { const b = all.find((x) => path.parse(f).name === path.parse(x[1]).name); if (b) p.ids[k] = b[0]; } }
    p.read = async (kind) => { await p.evaluate((id) => { location.hash = `#/read/${id}`; }, p.ids[kind]); await p.waitForFunction((s) => [...document.querySelectorAll(s)].some((e) => { const r = e.getBoundingClientRect(); return r.height > 8 && r.top < innerHeight && r.bottom > 0; }), SEL[kind].page, { timeout: 30000 }); await p.waitForTimeout(1800); };
    p.leave = async () => { await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(900); }; return p;
  };

  /* ---- the phone's bars come with the reader's ---- */
  const p = await phone({ hideSystemBars: false }); ok('three books to read', Object.keys(p.ids).length === 3, p.ids);
  for (const kind of ['text', 'pdf', 'comic']) {
    await p.asked(); await p.read(kind); const v = await vars(p), a = await p.asked(); ok(`${kind}: the window lies under the phone's bars, their heights kept`, p.viewportSize().height === PHONE.h && v.top === '36px' && v.bottom === '48px' && a.every((x) => x[0] === 'readBars' && x[1].on), { v, a });
    if (kind === 'text') { await p.evaluate(() => { document.querySelector('.reader-scroll').scrollTop = 2400; }); await p.waitForTimeout(900); } if (kind === 'pdf') { await p.evaluate(() => { document.querySelector('.pdf-scroll').scrollTop = 700; }); await p.waitForTimeout(900); }
    for (let i = 0; i < 4; i++) {
      const was = await p.evaluate(() => !document.querySelector('.reader-view.immersive')); const r = await during(p, SEL[kind], () => tap(p)); ok(`${kind}: the bars ${was ? 'go' : 'come'}, the window and what is read stand still in every frame`, still(r) && r.roots === 0, quiet(r));
      if (!was) ok('… and in their first frame the top bar clears the clock, the bar at the foot the phone\'s buttons', r.first.top === 36 && r.first.foot > 0 && r.first.foot <= PHONE.h - 48 && r.last.foot <= PHONE.h - 48, quiet(r));
    }
    if (kind !== 'text') { const u = await p.evaluate(() => { const e = document.querySelector('.reader-view'), at = () => { const c = getComputedStyle(e, '::after'); return [c.borderBottomWidth, c.opacity]; }; const away = e.classList.contains('immersive'), now = at(); e.classList.toggle('immersive'); e.getAnimations({ subtree: true }).forEach((x) => x.finish()); const then = at(); e.classList.toggle('immersive'); return away ? [then, now] : [now, then]; }); await p.waitForTimeout(500); ok('… the phone\'s buttons stand on the bars\' colour, not on the page', String(u) === '48px,1,48px,0', u); }
    if (kind !== 'comic') { const c = await p.asked(); await atEnd(p, kind, kind === 'text' ? '.reader-scroll' : '.pdf-scroll', kind); await p.asked(); await p.evaluate((l) => { window.__phone.asked.push(...l); }, c); }
    const c = await p.asked(); ok('… the phone is told once each time', c.length === 4 && c.every((x, i) => x[1].on && (!i || x[1].show !== c[i - 1][1].show)), c);
    if (kind === 'text') {
      const n = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.reader-view .topbar')).color.match(/[\d.]+/)[0])); ok('… the clock\'s ink goes with the top bar\'s words, as it comes and as it goes', c.every((x) => x[1].ink === (n < 128)), { c, n });
      await p.turn({ w: 915, h: 412, top: 24, bottom: 0, left: 0, right: 48, cut: { top: 0, bottom: 0, left: 30, right: 0 } }); await p.waitForTimeout(1200); const t = await during(p, SEL.text, () => tap(p)); ok('text, the phone on its side: no line flows again, and none lies under the buttons at the side', still(t) && t.first.x + t.first.w <= 915 - 48, quiet(t)); await tap(p); await p.waitForTimeout(600); await p.turn({ ...PHONE }); await p.waitForTimeout(900); await p.asked();
    }
    await p.leave(); const end = await p.asked(); ok(`${kind} closed: the window is fitted between the bars again, nothing is kept`, end.at(-1)?.[1].on === false && p.viewportSize().height === PHONE.h - 84 && (await vars(p)).top === '', { end, v: await vars(p) });
  }
  {
    /* ---- what else stands at an edge of a PDF: the strip of pages, the drawing tools ---- */
    await p.evaluate(() => localStorage.setItem('kr.pdfStrip', '1')); await p.read('pdf'); if (await p.evaluate(() => !!document.querySelector('.reader-view.immersive'))) { await tap(p); await p.waitForTimeout(600); }
    const strip = () => p.evaluate(() => { const b = (e) => e.getBoundingClientRect(), s = document.querySelector('.pdf-strip'), bar = document.querySelector('.pdf-bar'); return { cells: Math.round(b(s.querySelector('.strip-cell')).bottom), foot: Math.round(b(s).bottom), bar: bar.dataset.layout === 'side' ? null : Math.round(b(bar).top), layout: bar.dataset.layout }; });
    const a = await strip(); ok('the strip of pages stands above the phone\'s buttons, its ground behind them', a.bar === null && a.cells <= PHONE.h - 48 && a.foot === PHONE.h, a);
    await tap(p); await p.waitForTimeout(600); const b = await strip(); ok('… and stays where it is as the bars go', b.cells === a.cells, { a, b }); await tap(p); await p.waitForTimeout(600);
    const end = async () => { await p.evaluate(() => { document.querySelector('.pdf-scroll').scrollTop = 1e7; }); await p.waitForTimeout(900); return p.evaluate(() => { const s = document.querySelector('.pdf-scroll'), b = (e) => Math.round(e.getBoundingClientRect()[e.matches('.pdf-strip') ? 'top' : 'bottom']); return { page: b([...document.querySelectorAll('.pdf-page')].at(-1)), strip: b(document.querySelector('.pdf-strip')), left: Math.round(s.scrollHeight - s.clientHeight - s.scrollTop) }; }); }; const e1 = await end(); await tap(p); await p.waitForTimeout(600); const e2 = await end(); await tap(p); await p.waitForTimeout(600);
    ok('… at the very end it covers nothing of the last page, the bars shown or gone', [e1, e2].every((e) => e.left <= 1 && e.page <= e.strip), { e1, e2 });
    await p.turn({ w: 800, h: 1280, top: 30, bottom: 48, left: 0, right: 0, cut: { top: 0, bottom: 0, left: 0, right: 0 } }); await p.waitForTimeout(900); await p.evaluate(() => { document.querySelector('.ink-bar').hidden = false; });
    const i = await p.evaluate(() => [document.querySelector('.reader-view .topbar').getBoundingClientRect().bottom, document.querySelector('.ink-bar').getBoundingClientRect().top]); ok('a tablet: the drawing tools stand under the top bar, not over it', i[0] === 94 && i[1] >= i[0], i);
    await p.turn({ ...PHONE }); await p.evaluate(() => localStorage.removeItem('kr.pdfStrip')); await p.leave();
  }
  await p.context().close();

  /* ---- «hide status and navigation bars while reading» ---- */
  const q = await phone({});
  for (const kind of ['text', 'comic']) {
    await q.asked(); await q.read(kind); const v = await vars(q); ok(`${kind}, the phone's bars hidden for good: only the camera's cutout is kept clear`, v.top === '30px' && v.bottom === '0px' && v.hid === '0px', v); const a = await q.asked(); ok('… asked once', a.length === 1 && a[0][1].show === false, a);
    for (const to of [1, 2]) { const r = await during(q, SEL[kind], () => tap(q)); ok(`… the reader's own bars, ${to}: all stands still`, still(r) && r.roots === 0, quiet(r)); } ok('… and nothing more is asked', !(await q.asked()).length);
    if (kind === 'text') { await q.evaluate(() => { window.__phone.back = true; window.__phone.tell(); }); const b = await vars(q); ok('… brought back by the system itself, they are kept clear', b.top === '36px' && b.bottom === '48px' && b.hid === '48px', b);
      await tap(q); await q.waitForTimeout(400); const n = await q.asked(); ok('… and the next tap sends them away again', n.length === 1 && n[0][1].on && n[0][1].show === false, n); await tap(q); await q.waitForTimeout(400); await q.asked(); await q.evaluate(() => { window.__phone.back = false; window.__phone.tell(); }); await atEnd(q, 'text', '.reader-scroll', 'text, the phone\'s bars hidden for good'); ok('… gone, they are not asked for any more', !(await q.asked()).length); }
    await q.leave();
  }
  ok('no errors', !errs.length, errs); await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true }); console.log(fails ? `${fails} FAILED` : 'readbars: all good'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
