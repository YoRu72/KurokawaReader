// node tests/textpicread.cjs [en|ar]: «Text as image» set as the reader's own page sets it, and justified text's gaps
// (src/ui/textcard.ts pageSnap / setAsPage / drawSet, src/ui/smartjustify.ts, src/settings.ts justifyGap / snapReading,
// src/styles/reader.lazy.css) on an imitated phone (360×804, touch):
//  1. «Use my reading settings» is a switch row in the sheet, on at first; on, the picture breaks its lines where the page
//     breaks them (same words on each line), in the page's face, at the page's line height, with its first-line indent;
//  2. the reader's settings reach the picture: another size, line height, indent and letter spacing chosen — the picture
//     follows (lines as the page's again);
//  3. no short line in the middle of a justified paragraph: each paragraph's lines (but its last) reach the right edge, or
//     the whole paragraph is ragged — with the switch on, and off (the picture's own setting, the book's formatting on);
//  4. «Largest word gap»: a control under Alignment (Tight, Medium, Loose), stored; justified spaces set closer under
//     Tight; no gap on the page or in the picture wider than a space and the limit (0.5 em under Tight);
//  5. the switch remembered: turned off, stored off, and the sheet opened again starts off;
//  6. on, the book's formatting off: lines broken by <br> stay apart; a picture inside a paragraph is drawn; across
//     paragraphs only the one the page sets ragged is ragged; a picture past a long passage's cut is drawn after its words.
// With «ar»: an Arabic book and interface — the picture right to left, its lines the page's, no letter spacing.
// Screenshots (deviceScaleFactor 2) in KR_SHOTS when given.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const SHOTS = process.env.KR_SHOTS ? path.resolve(process.env.KR_SHOTS) : null;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-textpicread-'));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// (Made-up text.)
const EN = [
  'The lamps were lit before the copper boats came home, and the harbour bells rang twice over the grey water while the whole town slept on under patched blankets and old quilts.',
  'In all candour, I was still a little reluctant to walk straight into such an obvious trap. Part of me wanted to wait a mile away and watch the tower from the hill. But I knew that was not a choice. The keeper had asked me to spare the lantern, and even if he had not, Mira would never forgive me. The lantern was hardly a symbol of anything, but breaking it would certainly send ripples through the harbour.',
  'Nobody could say why the bells had rung at all, though everyone in the lantern room had an opinion of their own about it.',
];
const AR = [
  'أُشعلت المصابيح قبل أن تعود القوارب النحاسية إلى المرفأ، ودقّت الأجراس مرتين فوق الماء الرمادي والمدينة نائمة تحت أغطيتها القديمة.',
  'والحقّ أنني كنت ما أزال متردّدًا في أن أمشي إلى فخٍّ ظاهرٍ كهذا. وكان بعضي يريد أن ينتظر على بُعد ميل ويرقب البرج من التلّ. لكنني كنت أعلم أن ذلك ليس خيارًا. فقد طلب مني الحارس أن أُبقي على الفانوس، ولو لم يطلب ذلك لما غفرت لي ميرا أبدًا. وما كان الفانوس رمزًا لشيء، غير أن كسره كان سيبعث موجاتٍ في المرفأ كلّه.',
  'ولم يستطع أحدٌ أن يقول لماذا دقّت الأجراس، مع أن لكلّ من في غرفة الفانوس رأيًا في ذلك.',
  // (Long words: its spaces are set closer on a page a few pixels narrower or wider too. Whether the others need it hangs
  // on a hundredth of an em, which a machine's own drawing of the letters changes.)
  'فانطلقت المراكب متتابعةً نحو المستنقعات البعيدة، تستكشف الممرّات المتعرّجة وتستطلع الجزر المهجورة.',
];
const PARAS = LANG === 'ar' ? AR : EN;
async function makeEpub(file) {
  const JSZip = require(path.resolve(__dirname, '../node_modules/jszip')); const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const filler = Array.from({ length: 6 }, (_, i) => `<p>[F${i}] ${PARAS[0]}</p>`).join('');
  // (Section 6: lines broken by <br>; a picture inside a paragraph; three paragraphs in a <div>, the middle one with a gap too wide
  // to justify (a long word that cannot be broken, after two short ones); a passage longer than the picture holds, a
  // picture past its cut.)
  const longRun = Array.from({ length: 10 }, (_, i) => `<p id="L${i}">${PARAS[1]}</p>`).join('');
  const extra = `<p id="poem">The woods are lovely<br/>dark and deep</p><p id="pp">Before the picture we waited <img src="dot.png" alt=""/> and after it we went home.</p>`
    + `<div><p id="j1">[J1] ${PARAS[0]}</p><p id="j2">${PARAS[2].split(' ').slice(0, 3).join(' ')} 0123456789012345678901234567 ${PARAS[2]}</p><p id="j3">[J3] ${PARAS[0]}</p></div>`
    + `${longRun}<p id="Lpic"><img src="dot.png" alt=""/></p><p id="Lend">${PARAS[2]}</p>`;
  z.file('OEBPS/dot.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  z.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${LANG}"><head><title>t</title></head><body><h2>One</h2>${filler}${PARAS.map((x, i) => `<p id="p${i}">${x}</p>`).join('')}${filler}${extra}</body></html>`);
  z.file('OEBPS/nav.xhtml', '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li></ol></nav></body></html>');
  z.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">kr-tpr-${LANG}</dc:identifier><dc:title>Copper Boats</dc:title><dc:language>${LANG}</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="dot" href="dot.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/></spine></package>`);
  fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const file = path.join(TMP, 'boats.epub'); await makeEpub(file);
  const br = await chromium.launch(); const errors = [];
  const ctx = await br.newContext({ viewport: { width: 360, height: 804 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: LANG });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  // (Every piece of text drawn on the picture, with its face, place, direction and letter spacing.)
  await p.addInitScript(() => { window.__pics = []; const di = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (img, ...r) { if (this.canvas.width === 1080 && img instanceof HTMLImageElement && img.naturalWidth === 1) window.__pics.push({ y: r[1], h: r[3], H: this.canvas.height }); return di.call(this, img, ...r); }; });
  await p.addInitScript(() => { window.__drawn = []; const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, x, y, ...r) { if (this.canvas.width === 1080) window.__drawn.push({ t, x, y: Math.round(y), font: this.font, dir: this.direction, align: this.textAlign, ls: this.letterSpacing, w: this.measureText(t).width, sp: this.measureText(' ').width }); return f.call(this, t, x, y, ...r); }; });
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await p.evaluate((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never' })); }, LANG);
  await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', [file]);
  let id = null;
  for (let i = 0; i < 200 && !id; i++) { id = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result[0]?.id ?? null); }; })); if (!id) { await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s?.querySelector('.sheet-actions button, button.btn')?.click(); }); await p.waitForTimeout(250); } }
  const setVisual = (v) => p.evaluate((v) => { const cur = JSON.parse(localStorage.getItem('kr.visual') || '{}'); localStorage.setItem('kr.visual', JSON.stringify({ ...cur, ...v })); }, v);
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('kr.visual') || '{}'));
  const openBook = async () => { await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.library-view'); await p.evaluate((i) => { location.hash = `#/read/${i}`; }, id); await p.waitForSelector('.reader-flow .kr-content >> visible=true'); await p.waitForTimeout(1500); };
  const needle = PARAS[1].slice(0, 12);
  // The page's lines of the long paragraph: the words of each, as the page breaks them once the reader is there.
  const pageLines = () => p.evaluate(async (needle) => {
    const el = [...document.querySelectorAll('.reader-flow .kr-content p')].find((x) => x.textContent.startsWith(needle));
    el.scrollIntoView({ block: 'center' }); await new Promise((r) => setTimeout(r, 400));
    const rg = document.createRange(); const lines = []; let top = null;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(/\S+/g)) {
      // (A word the page breaks at a line's end — hyphenated —: its parts on their lines, a hyphen after the first.)
      const parts = []; for (let i = 0; i < m[0].length; i++) { rg.setStart(n, m.index + i); rg.setEnd(n, m.index + i + 1); const cr = [...rg.getClientRects()].filter((x) => x.height > 0); const r = cr[cr.length - 1] ?? rg.getBoundingClientRect(); if (!r.height) continue; const last = parts[parts.length - 1]; if (last && Math.abs(r.top - last.top) < r.height / 2) last.t += m[0][i]; else parts.push({ t: m[0][i], top: r.top, height: r.height }); }
      parts.forEach((pt, k) => {
        if (top === null || Math.abs(pt.top - top) > pt.height / 2) { lines.push([]); top = pt.top; }
        lines[lines.length - 1].push(pt.t + (k < parts.length - 1 ? '-' : ''));
      });
    }
    const cs = getComputedStyle(el);
    return { lines, size: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight), indent: parseFloat(cs.textIndent), family: cs.fontFamily, align: cs.textAlign, ws: parseFloat(cs.wordSpacing) || 0, rag: el.hasAttribute('data-kr-rag') };
  }, needle);
  const open = async () => {
    await p.evaluate((needle) => {
      const el = [...document.querySelectorAll('.reader-flow .kr-content p')].find((x) => x.textContent.startsWith(needle));
      el.scrollIntoView({ block: 'center' }); const ts = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) ts.push(n);
      const r = document.createRange(); r.setStart(ts[0], 0); r.setEnd(ts[ts.length - 1], ts[ts.length - 1].length);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); window.__drawn = [];
    }, needle);
    await p.waitForTimeout(400); await p.evaluate(() => document.dispatchEvent(new Event('selectionchange'))); await p.waitForTimeout(500);
    await p.click(`.sel-toolbar button:has-text("${LANG === 'ar' ? 'النص كصورة' : 'Text as image'}")`, { timeout: 10000 }).catch(async (e) => { console.log(await p.evaluate(() => document.querySelector('.sel-toolbar')?.outerHTML.slice(0, 1500) ?? 'no toolbar')); throw e; });
    await p.waitForSelector('.snap-preview'); await p.waitForTimeout(800);
  };
  const close = async () => { await p.evaluate(() => document.querySelector('.sheet .sheet-head button')?.click()); await p.waitForTimeout(400); await p.evaluate(() => getSelection().removeAllRanges()); await p.waitForTimeout(300); };
  // The picture's lines (pieces grouped by baseline), each with its words, left and right ends, and size.
  const picLines = async () => {
    const d = await p.evaluate(() => window.__drawn.splice(0));
    const by = new Map(); for (const x of d) { const k = [...by.keys()].find((y) => Math.abs(y - x.y) <= 2) ?? x.y; const a = by.get(k) ?? []; a.push(x); by.set(k, a); }
    // (Each piece's left and right: a piece drawn aligned right has its right end at x. Words in reading order.)
    for (const x of d) { x.l = x.align === 'right' ? x.x - x.w : x.align === 'center' ? x.x - x.w / 2 : x.x; x.r = x.l + x.w; }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([y, a]) => { a.sort((u, v) => u.l - v.l); const rtl = a[0].dir === 'rtl'; const size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(a[0].font)[1]); return { y, words: (rtl ? [...a].reverse() : a).map((x) => x.t), left: Math.min(...a.map((x) => x.l)), right: Math.max(...a.map((x) => x.r)), size, font: a[0].font, dir: a[0].dir, rtl, ls: a.map((x) => x.ls), pieces: a }; });
  };
  const sameLines = (pl, il) => pl.lines.length === il.length && pl.lines.every((l, i) => l.join(' ') === il[i].words.join(' '));
  // A paragraph with no short line in its middle: its lines but the last end together (justified), or none of its lines
  // is stretched (ragged whole) — not a line left short among stretched ones.
  const stretch = (l) => Math.max(0, ...l.pieces.slice(1).map((x, i) => (x.l - l.pieces[i].r - l.pieces[i].sp) / l.size));
  const noShortLine = (il) => { if (il.length < 3) return true; const body = il.slice(0, -1); const far = (l) => (l.rtl ? -l.left : l.right); const max = Math.max(...body.map(far)); return body.every((l) => max - far(l) < 3) || [...il].every((l) => stretch(l) < 0.03); };
  const widestGap = (il) => { let worst = 0; for (const l of il) for (let i = 1; i < l.pieces.length; i++) worst = Math.max(worst, (l.pieces[i].l - l.pieces[i - 1].r) / l.size); return worst; };
  const startEdge = (l) => (l.rtl ? -l.right : l.left);

  await openBook();
  // 1. The switch, on at first; the picture breaks lines as the page.
  const pl1 = await pageLines(); await open();
  const sw = await p.evaluate(() => { const r = document.querySelector('.snap-read-row'); const c = r?.querySelector('input'); return r ? { row: r.classList.contains('row'), switch: !!r.querySelector('.switch i'), on: c.checked, hint: r.closest('.options-grid')?.querySelector('p.hint')?.textContent, label: r.textContent } : null; });
  ok('«Use my reading settings»: a switch row (name, one-line hint), on at first', !!sw && sw.row && sw.switch && sw.on && !!sw.hint, sw);
  const il1 = await picLines();
  ok('on: the picture breaks its lines where the page does (same words on each line)', sameLines(pl1, il1), { page: pl1.lines.map((l) => l.join(' ')), pic: il1.map((l) => l.words.join(' ')) });
  const sc1 = il1[0]?.size / pl1.size; const pitch = il1.length > 2 ? (il1[il1.length - 1].y - il1[0].y) / (il1.length - 1) : 0;
  ok('on: the page\'s face, its line height (scaled), its first-line indent', !!il1.length && il1[0].font.includes(pl1.family.split(',')[0].trim()) && Math.abs(pitch - pl1.lh * sc1) < 2 && Math.abs(startEdge(il1[0]) - startEdge(il1[1]) - pl1.indent * sc1) < 3, { pitch, lh: pl1.lh * sc1, indent: pl1.indent, font: il1[0]?.font, fam: pl1.family });
  ok('on: no short line in the middle of the paragraph', noShortLine(il1), il1.map((l) => [Math.round(l.left), Math.round(l.right)]));
  if (LANG === 'ar') ok('Arabic: drawn right to left, no letter spacing', il1.every((l) => l.dir === 'rtl' && l.ls.every((x) => !x || x === '0px')), il1.map((l) => [l.dir, l.ls[0]]));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `sheet-after-${LANG}.png`) });
  await close();
  if (SHOTS) { await p.evaluate((needle) => [...document.querySelectorAll('.reader-flow .kr-content p')].find((x) => x.textContent.startsWith(needle)).scrollIntoView({ block: 'start' }), needle); await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `reading-after-${LANG}.png`) }); }

  // 2. Other settings: the picture follows.
  await setVisual({ fontSize: 22, lineHeight: 2, indent: 1.5, letterSpacing: LANG === 'ar' ? 0 : 0.01 }); await openBook();
  const pl2 = await pageLines(); await open(); const il2 = await picLines();
  const pitch2 = il2.length > 2 ? (il2[il2.length - 1].y - il2[0].y) / (il2.length - 1) : 0;
  ok('another size, line height, indent and letter spacing: the picture follows (lines as the page\'s, line height ×2)', sameLines(pl2, il2) && Math.abs(pitch2 / il2[0].size - pl2.lh / pl2.size) < 0.05 && (LANG === 'ar' || il2[0].ls.some((x) => parseFloat(x) > 0)), { pitch2, size: il2[0]?.size, ls: il2[0]?.ls[0], differ: pl2.lines.map((l, i) => [l.join(' '), il2[i]?.words.join(' ')]).filter(([a, b]) => a !== b) });
  ok('no short line in the middle, there too', noShortLine(il2), il2.map((l) => [Math.round(l.right), l.pieces.slice(-2).map((x) => [x.t, Math.round(x.l), Math.round(x.w)])]));
  await close();

  // 4. «Largest word gap»: the control, stored; Tight sets spaces closer and bounds the gaps.
  await p.keyboard.press('Control+Shift+v'); await p.waitForSelector('.panel.open .options-grid', { timeout: 10000 });
  const ctl = await p.evaluate(() => { const f = [...document.querySelectorAll('.panel.open .options-grid .field')].find((x) => x.querySelector('[data-key="justifyGap"]')); if (!f) return null; f.scrollIntoView({ block: 'center' }); return [...f.querySelectorAll('.segmented button')].map((b) => ({ t: b.textContent, on: b.getAttribute('aria-pressed'), h: Math.round(b.getBoundingClientRect().height) })); });
  ok('«Largest word gap»: three choices under Alignment, Medium at first, tall enough to tap', !!ctl && ctl.length === 3 && ctl[1].on === 'true' && ctl.every((b) => b.h >= 40), ctl);
  if (SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `settings-gap-${LANG}.png`) }); }
  await p.evaluate(() => { const f = [...document.querySelectorAll('.panel.open .options-grid .field')].find((x) => x.querySelector('[data-key="justifyGap"]')); f.querySelectorAll('.segmented button')[0].click(); });
  await p.waitForTimeout(400);
  ok('Tight stored', (await stored()).justifyGap === 'tight', (await stored()).justifyGap);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await setVisual({ fontSize: 19, lineHeight: 1.7, indent: 0, letterSpacing: 0 }); await openBook();
  const pl3 = await pageLines();
  const pageGaps = await p.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d'); const rg = document.createRange(); const out = [];
    for (const el of document.querySelectorAll('.reader-flow .kr-content p')) {
      const b = el.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight) continue;
      const cs = getComputedStyle(el); const size = parseFloat(cs.fontSize); c.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
      let max = 0; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) for (let i = 1; i < n.data.length - 1; i++) { if (n.data[i] !== ' ' || /\s/.test(n.data[i - 1]) || /\s/.test(n.data[i + 1])) continue; rg.setStart(n, i); rg.setEnd(n, i + 1); max = Math.max(max, rg.getBoundingClientRect().width); }
      out.push({ extra: Math.round((max - c.measureText(' ').width) / size * 100) / 100, ws: Math.round(parseFloat(cs.wordSpacing) / size * 100) / 100, align: cs.textAlign, rag: el.hasAttribute('data-kr-rag') });
    }
    return out;
  });
  ok('Tight on the page: justified spaces set closer where that evens the gaps (word spacing −0.06 em), no gap wider than a space and 0.5 em', pageGaps.length >= 2 && pageGaps.some((x) => x.align === 'justify' && Math.abs(x.ws + 0.06) < 0.01) && pageGaps.every((x) => x.extra <= 0.5 + 0.03), pageGaps);
  await open(); const il3 = await picLines();
  const spaceEm = await p.evaluate((font) => { const c = document.createElement('canvas').getContext('2d'); c.font = font; return c.measureText(' ').width / parseFloat(/(\d+)px/.exec(font)[1]); }, il3[0].font);
  ok('Tight in the picture: lines as the page\'s, no gap wider than a space and 0.5 em, no short line', sameLines(pl3, il3) && widestGap(il3) - spaceEm <= 0.5 + 0.03 && noShortLine(il3), { gap: widestGap(il3) - spaceEm, page: pl3.lines.map((l) => l.join(' ')), pic: il3.map((l) => l.words.join(' ')) });

  // 3 (switch off) and 5: the picture's own setting, book formatting on: no short line; the choice remembered.
  await p.evaluate(() => document.querySelector('.snap-read-row .switch')?.click()); await p.waitForTimeout(800);
  if (!(await p.evaluate(() => document.querySelector('.snap-fmt-row input')?.checked))) { await p.evaluate(() => document.querySelector('.snap-fmt-row .switch')?.click()); await p.waitForTimeout(800); }
  const il4 = await picLines();
  ok('off: the picture\'s own setting (book formatting on) — no short line in the middle of the paragraph', il4.length > 3 && noShortLine(il4.filter((l) => l.words.length > 1)), il4.map((l) => [l.words.length, Math.round(l.right)]));
  ok('off: stored off', (await stored()).snapReading === false);
  await close(); await open();
  ok('the sheet opened again starts off', !(await p.evaluate(() => document.querySelector('.snap-read-row input')?.checked)));
  await p.evaluate(() => document.querySelector('.snap-read-row .switch')?.click()); await p.waitForTimeout(500);
  ok('turned on again: stored on', (await stored()).snapReading === true);
  await close();
  // 6. «Use my reading settings» on, the book's formatting off (as at first): lines broken by <br> stay apart; a
  // picture inside a paragraph is drawn; across paragraphs, smart justify sets ragged only the paragraph the page sets
  // ragged; a picture past the cut of a long passage is drawn after its words, not over the card's foot.
  await setVisual({ justifyGap: 'medium' }); await openBook();
  /** Select from the start of the first element matching `a` to the end of the one matching `b` (each found by a test on its text). */
  const openSel = async (a, b) => {
    await p.evaluate(([a, b]) => {
      const ps = [...document.querySelectorAll('.reader-flow .kr-content p')]; const find = (k) => { const [kind, arg] = k; return kind === 'starts' ? ps.find((x) => x.textContent.startsWith(arg)) : kind === 'has' ? ps.find((x) => x.textContent.includes(arg)) : kind === 'after' ? ps[ps.findIndex((x) => x.textContent.includes(arg)) + 1] : kind === 'pic' ? ps.findLast((x) => x.querySelector('img') && !x.textContent.trim()) : ps[ps.length - 1]; };
      const s0 = find(a), s1 = find(b); s0.scrollIntoView({ block: 'center' });
      const r = document.createRange(); r.setStart(s0, 0); r.setEnd(s1, s1.childNodes.length);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); window.__drawn = []; window.__pics = [];
    }, [a, b]);
    await p.waitForTimeout(400); await p.evaluate(() => document.dispatchEvent(new Event('selectionchange'))); await p.waitForTimeout(500);
    await p.click(`.sel-toolbar button:has-text("${LANG === 'ar' ? 'النص كصورة' : 'Text as image'}")`, { timeout: 10000 });
    await p.waitForSelector('.snap-preview'); await p.waitForTimeout(800);
    if (await p.evaluate(() => document.querySelector('.snap-fmt-row input')?.checked)) { await p.evaluate(() => { window.__drawn = []; window.__pics = []; document.querySelector('.snap-fmt-row .switch')?.click(); }); await p.waitForTimeout(900); }
  };
  await openSel(['starts', 'The woods'], ['starts', 'The woods']);
  const poem = (await picLines()).map((l) => l.words.join(' '));
  ok('a line broken by <br>: two lines in the picture, the words not run together', !poem.some((l) => /lovelydark|lovely dark/.test(l)) && poem.some((l) => l.endsWith('lovely')) && poem.some((l) => l.startsWith('dark')), poem);
  await close();
  await openSel(['starts', 'Before the picture'], ['starts', 'Before the picture']);
  const inPic = await p.evaluate(() => window.__pics.splice(0));
  ok('a picture inside a paragraph (switch on at first): drawn in the picture', inPic.length === 1, inPic);
  await close();
  const rag = await p.evaluate(() => { const ps = [...document.querySelectorAll('.reader-flow .kr-content p')]; const i = ps.findIndex((x) => x.textContent.includes('0123456789')); return [ps[i - 1], ps[i], ps[i + 1]].map((x) => x.hasAttribute('data-kr-rag')); });
  ok('(set-up: on the page, only the middle paragraph is ragged)', rag.join() === 'false,true,false', rag);
  const firstLines = await p.evaluate(() => { const ps = [...document.querySelectorAll('.reader-flow .kr-content p')]; const el = ps.find((x) => x.textContent.startsWith('[J1]')); const rg = document.createRange(); rg.selectNodeContents(el); return new Set([...rg.getClientRects()].map((r) => Math.round(r.top))).size; });
  await openSel(['starts', '[J1]'], ['starts', '[J3]']);
  const jl = await picLines(); const before = jl.slice(0, firstLines);
  ok('across paragraphs: the paragraph the page justifies is justified in the picture too (one wide gap elsewhere does not rag it)', firstLines > 2 && noShortLine(before) && before.slice(0, -1).some((l) => stretch(l) > 0.01), { firstLines, lines: before.map((l) => [Math.round(l.left), Math.round(l.right)]) });
  await close();
  // (The picture far down loaded first: pictures are fetched as they come near the screen.)
  await p.evaluate(() => { const ps = [...document.querySelectorAll('.reader-flow .kr-content p')]; ps.findLast((x) => x.querySelector('img') && !x.textContent.trim())?.scrollIntoView({ block: 'center' }); });
  await p.waitForFunction(() => { const ps = [...document.querySelectorAll('.reader-flow .kr-content p')]; return ps.findLast((x) => x.querySelector('img') && !x.textContent.trim())?.querySelector('img').naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => undefined);
  await openSel(['after', '0123456789'], ['last']);
  const cutPic = await p.evaluate(() => window.__pics.splice(0)); const cutText = await picLines();
  const cp = cutPic[0];
  ok('a picture past the cut of a long passage: drawn inside the picture, below the words, over no text', !!cp && cp.y + cp.h <= cp.H && cutText.every((l) => l.y < cp.y || l.y > cp.y + cp.h + 2) && cutText.some((l) => l.y < cp.y), { cp, ys: cutText.map((l) => l.y).slice(-6) });
  await close();

  ok('no page errors', errors.length === 0, errors);
  await br.close(); server.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
