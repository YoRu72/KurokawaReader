// node tests/pdf2docxprinted.cjs: PDF → Word, «Easy to edit», its lines and pages «As printed»: every line of the document ends
// where the PDF's line ends and every page where its page ends, and it is a document to edit all the same. No word processor is
// needed to tell: the .docx itself is read, its lines (a line break or a paragraph's end), its pages (a break before a
// paragraph, or a section), and the room it leaves each of them. The PDFs are made up (tests/pdf2docx/wordpdf.cjs).
// 1. A book as Word makes one, tagged: a paragraph and a note each cut by a page end, a list, verse, contents, an empty page, an
//    ornament. Lines and pages are the page's; titles are headings, the list a list, the notes Word's footnotes, called where
//    the page calls them; no text frame, and nothing written is a picture.
// 2. No program can break them elsewhere: every line is told its height exactly and a page's lines, with what stands over and
//    between them, are lower than the room between its margins; every line's words are narrower than their column by more than
//    programs differ (LibreOffice, which sets a run's last letter no nearer to what follows it, among them). What stretches a paragraph's lines stretches the last one a page end cuts off too.
// 3. The same pages with no tags; a page in two columns, a paragraph running on from one into the other; a ruled table, the first
//    line of each cell where the page has it. Notes set across the foot of a page in columns, which Word would set in a column,
//    stay the page's last lines; the next page's note is Word's, and has the number the page gives it, not the one Word would.
// 4. The choice is in the sheet under «Easy to edit» and only there, off until it is chosen, with a line that says what it means,
//    in the five languages; it is remembered. Without it no line of the document is ended.
// 5. Pages cut out of a book, their tags lost: the notes under a drawn ornament are Word's, though the first page's begin with the end of one whose own page
//    is not there, and the ornament is Word's line over them, not drawn beside it; a new page that verse begins, of another width, has a line of its own before
//    the table. So flowing too.
// 6. A paragraph its writer set narrow, its letters vowelled, in a font that places its letters: what they were set nearer counts once, and none of it between a letter and its sign.
// (KR_DIST=<dir> runs it against another build. KEEP=<dir> keeps the files.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const JSZip = require('jszip'); const { wordPdf, wordBook, linesOf, wide } = require('./pdf2docx/wordpdf.cjs'); const faults = require('./pdf2docx/order.cjs');
const DIST = path.resolve(process.env.KR_DIST || path.join(__dirname, '../dist'));
const PORT = 5206;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p2d-printed-'));

const WORDS = 'الفاعل اسم مرفوع يتقدمه فعل تام أو شبهه ولا يجوز أن يتقدم على رافعه عند البصريين خلافا للكوفيين ويجب إفراد الفعل معه وإن كان مثنى أو مجموعا وقد يحذف عامله جوازا متى تم كلام مفيد من الكلام السابق وتلحق الفعل تاء ساكنة'.split(' ');
/** So many words, none of these texts like another. */
const prose = (from, n) => Array.from({ length: n }, (_x, i) => WORDS[(from * 11 + i * 3 + ((i * i) >> 4)) % WORDS.length]).join(' ');
const at = (text, n, mark) => text.split(' ').map((w, i) => (i === n ? w + mark : w)).join(' ');
const TEXT = { fill: 'both', first: 24 }, LOW = { fill: 'low', first: 24 }, ONE = 'باب الفاعل', TWO = 'باب النائب عنه';
const VERSE = [['باب الفاعل اسم مرفوع', 'فعل تام أو شبهه'], ['يتقدمه فعل تام أو', 'ولا يجوز أن يتقدم']];
// (A line whose author set its letters nearer each other so that it fits, long dashes of another font between its words.)
const NEAR = ['باب', 'اسم', 'فعل', 'تام', 'عند', 'معه', 'كان', 'دون'].join(' \u2014 ');
const verse = (y, k) => VERSE.flatMap((row, i) => row.map((text, c) => ({ text, y: y - i * 24, left: c ? 60 : 220, right: c ? 200 : 360, path: [['Table', k], ['TR', `${k}${i}`], ['TD', `${k}${i}${c}`], ['P', `${k}${i}${c}`]] })));
const book = () => [
  ...wordBook([
    { tag: 'H1', text: ONE, size: 20 }, { ...TEXT, text: prose(1, 60), before: 6 }, { ...LOW, text: prose(2, 60), k: 1.15, before: 6 }, { ...TEXT, text: prose(3, 120), before: 6 },
    ...[4, 5, 6].map((n, i) => ({ text: prose(n, n), right: 330, mark: '\uf07c', path: [['L', 'a'], ['LI', `a${i}`], ['LBody', `a${i}`]] })), { ...LOW, text: prose(10, 60) },
    { ...TEXT, text: at(prose(7, 40), 12, '{1}'), fresh: true, notes: [{ text: `{1} ${prose(8, 14)}`, fill: 'both' }] },
    { ...TEXT, text: prose(11, 60) }, { ...TEXT, text: at(prose(12, 40), 5, '{2}'), notes: [{ text: `{2} ${prose(9, 70)}`, fill: 'both', keep: 3 }] }, { ...TEXT, text: prose(13, 160) },
    { text: ONE, folio: '١', fresh: true, path: [['TOC', 'c'], ['TOCI', 'c1']] }, { text: TWO, folio: '٥', path: [['TOC', 'c'], ['TOCI', 'c2']] },
  ]), [],
  [{ tag: 'H1', text: TWO, size: 20, y: 500 }, ...verse(460, 'v'), { ...TEXT, text: at(prose(14, 40), 9, '{3}'), y: 380 }, { leaf: 250 }, { tight: 1, text: NEAR, lines: [[NEAR, null]], y: 190 }, { rule: 90 }, { tag: 'Note', text: `{3} ${prose(15, 8)}`, size: 11, y: 72 }],
];
/** A paragraph over the whole width, then two columns, the right one first, a paragraph running on from its foot to the head of the left one.
 *  (Their lines do not stand on one height, as the halves of verse do.) */
const columns = () => { const half = (text, y, left, more) => ({ ...TEXT, first: 0, text, size: 10, pitch: 14, left, right: left + 140, y, ...more });
  const long = linesOf(half(prose(21, 90), 0, 220)).map((t, i, a) => [t, i + 1 < a.length ? 'both' : null]), over = 454 - 14 * linesOf(half(prose(20, 100), 0, 220)).length;
  return [[{ ...TEXT, text: prose(23, 24), y: 530 }, half(prose(20, 100), 460, 220), half('', over, 220, { lines: long.slice(0, 9) }), half('', 455, 60, { lines: long.slice(9) }), half(prose(22, 100), 448 - 14 * (long.length - 9), 60)]]; };
/** The columns again, notes under them over the whole width, and a page after it whose note counts on. */
const noted = () => { const [page] = columns(), k = page.length - 1; page[k] = { ...page[k], text: at(prose(22, 80), 11, '{1}') };
  return [[...page, { rule: 82 }, { text: `{1} ${prose(24, 30)}`, size: 8, pitch: 10, y: 71 }], [{ ...TEXT, text: at(prose(25, 60), 9, '{2}'), y: 520 }, { rule: 82 }, { text: `{2} ${prose(26, 30)}`, size: 8, pitch: 10, y: 71 }]]; };
const CELLS = [['اسم', 'فعل'], ['الفاعل اسم مرفوع يتقدمه فعل تام أو شبهه ولا يجوز أن يتقدم على رافعه', 'وقد يحذف عامله جوازا'], ['وتلحق الفعل', 'تاء ساكنة']];
/** Pages cut out of a book: an ornament over their notes, the first page's of which begin with the end of a note that was called before it. */
const chapter = () => { const note = (text, y, more) => ({ text, size: 11, pitch: 13.2, y, fill: 'both', ...more });
  return [[{ ...TEXT, text: at(at(prose(41, 60), 9, '{١}'), 30, '{٢}'), y: 520 }, { vine: 150 }, note(prose(42, 24), 132), note(`{١} ${prose(43, 24)}`, 92), note(`{٢} ${prose(44, 24)}`, 52)],
    [{ ...TEXT, text: at(prose(45, 60), 12, '{١}'), y: 520 }, { vine: 110 }, note(`{١} ${prose(46, 30)}`, 92)],
    Object.assign([...verse(520, 'w'), { ...TEXT, text: at(prose(47, 40), 7, '{١}'), y: 440 }, { vine: 110 }, note(`{١} ${prose(48, 24)}`, 92)], { size: [460, 595] })]; };
/** A paragraph as it is and one set narrow; every third letter has a sign over it. */
const vowelled = (t) => [...t].map((c, i) => (i % 3 || c === ' ' ? c : c + (i % 2 ? '\u064e' : '\u0652'))).join('');
const narrow = () => [[{ ...TEXT, first: 0, text: vowelled(prose(49, 50)), y: 520 }, { fill: 'both', near: 0.5, text: vowelled(prose(51, 90)), y: 300 }]];
/** A ruled table between two paragraphs, its cells' words broken in the cell. */
const table = () => { const out = [{ ...TEXT, text: prose(30, 40), y: 520 }]; let y = 400; out.push({ line: [60, y, 360, y] });
  for (const row of CELLS) { const n = Math.max(...row.map((t, c) => linesOf({ text: t, left: c ? 65 : 215, right: c ? 205 : 355, size: 12 }).length)), high = n * 18 + 6;
    row.forEach((text, c) => out.push({ text, size: 12, pitch: 18, left: c ? 65 : 215, right: c ? 205 : 355, y: y - 16 })); y -= high; out.push({ line: [60, y, 360, y] }); }
  for (const x of [60, 210, 360]) out.push({ line: [x, y, x, 400] });
  return [[...out, { ...TEXT, text: prose(31, 40), y: y - 40 }]]; };

const newPage = async (browser, lang, conv, viewport = { width: 900, height: 900 }) => {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true }), page = await ctx.newPage(); page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await page.goto(`http://127.0.0.1:${PORT}/`); await page.evaluate(([l, c]) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); if (c) localStorage.setItem('kr.convert', JSON.stringify(c)); }, [lang, conv]); await page.reload();
  return { ctx, page };
};
async function toSheet(page, words) {
  const card = await page.$('.book-card'); await card.dispatchEvent('contextmenu'); await page.waitForSelector('.sel-actions');
  if (!(await page.$(`.sel-actions button:has-text("${words.convert}")`))) { await page.click(`.sel-actions button:has-text("${words.more}")`); await page.waitForSelector('.sheet'); await page.click(`.sheet button:has-text("${words.convert}")`); } else await page.click(`.sel-actions button:has-text("${words.convert}")`);
  await page.waitForSelector('.convert-target');
}
async function convert(browser, file, conv) {
  const { ctx, page } = await newPage(browser, 'en', { docxResult: 'edit', ...conv });
  await page.setInputFiles('input[type=file]', [file]); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300);
  await toSheet(page, { convert: 'Convert', more: 'More' }); await page.click('.convert-target:has-text("Word")');
  await page.waitForSelector('.convert-result:not([hidden]) button', { timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.convert-result button:has-text("Save")')]);
  const out = path.join(tmp, 'out.docx'); await dl.saveAs(out); await ctx.close(); if (process.env.KEEP) fs.copyFileSync(out, path.join(process.env.KEEP, `${path.basename(file, '.pdf')}${conv.docxLines ?? ''}.docx`));
  return JSZip.loadAsync(fs.readFileSync(out));
}

/** A line's letters: without its spaces, and the dots that lead to a page's number. */
const bare = (t) => t.replace(/[\s\u200c]/g, '').replace(/\.{3,}/g, '');
/** What the pages have: of each its lines, the notes' after the text's, a number in brackets «(#)» — a note's, which the document may count itself. */
const COUNT = (t) => t.replace(/\(([\d٠-٩]+|#)\)/g, '(#)');
const wanted = (pages) => pages.map((paras) => paras.flatMap((p) => (p.sign ? [p.sign] : p.text === undefined && !p.lines ? [] : linesOf(p).map((t, i) => COUNT(bare(t.replace(/\{~?([\d٠-٩]+)\}/g, '($1)'))) + (i ? '' : p.folio ?? '')))).filter(Boolean));

/** The document, page by page: its lines, each { text, natural: what its words take, room: what they have }, how high all of a page is and how
 *  high it may be. (What a paragraph or a run does not say itself, its style does, or the one that style is based on.) */
async function read(zip) {
  const part = async (n) => (await zip.file(`word/${n}.xml`)?.async('string')) ?? ''; const xml = await part('document'), styles = await part('styles'), foot = await part('footnotes');
  const style = new Map([...styles.matchAll(/<w:style [^>]*w:styleId="([^"]+)"[\s\S]*?<\/w:style>/g)].map((m) => [m[1], m[0]])), base = /<w:style [^>]*w:default="1"[^>]*w:styleId="([^"]+)"/.exec(styles)?.[1];
  const said = (own, id, re) => { let m = re.exec(own); if (m) return m[1]; for (let s = id ?? base; s; s = /<w:basedOn w:val="([^"]+)"/.exec(style.get(s) ?? '')?.[1]) { m = re.exec(style.get(s) ?? ''); if (m) return m[1]; } return undefined; };
  const notes = new Map([...foot.matchAll(/<w:footnote (?![^>]*w:type=)[^>]*w:id="(-?\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)].map((m) => [m[1], m[2]]));
  // (What a list writes before its items, where that is a number.)
  const numbering = await part('numbering'), marks = new Map([...numbering.matchAll(/<w:num w:numId="(\d+)"[^>]*>\s*<w:abstractNumId w:val="(\d+)"/g)].map((m) => { const a = new RegExp(`<w:abstractNum [^>]*w:abstractNumId="${m[2]}"[\\s\\S]*?</w:abstractNum>`).exec(numbering)?.[0] ?? ''; return [m[1], /<w:numFmt w:val="bullet"/.test(a) ? '' : (/<w:lvlText w:val="([^"]*)"/.exec(a)?.[1] ?? '').replace(/%\d/, '#')]; }));
  const gap = +(/w:line="(\d+)"/.exec(/<w:footnote [^>]*w:type="separator"[\s\S]*?<\/w:footnote>/.exec(foot)?.[0] ?? '')?.[1] ?? 0) / 20;
  const pages = []; let page;
  const turn = (sect) => { page = { lines: [], notes: [], loose: 0, high: 0, may: 0, sect }; pages.push(page); };
  /** One paragraph's lines, onto `out`; returns its height. */
  const para = (p, width, out) => {
    const pr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] ?? '', id = /<w:pStyle w:val="([^"]+)"/.exec(pr)?.[1], of = (re) => said(pr.replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, ''), id, re), num = (k, tag) => +(of(new RegExp(`<w:${tag} [^>]*w:${k}="(-?\\d+)"`)) ?? 0) / 20;
    let line = { text: '', natural: 0, tab: false }; const lines = [line], list = of(/<w:numId w:val="(\d+)"/), sign = list && marks.get(list); if (sign) line.text = sign;
    const start = num('start', 'ind'), end = num('end', 'ind'), first = num('firstLine', 'ind') - num('hanging', 'ind'), fill = /both|Kashida/.test(of(/<w:jc w:val="(\w+)"/) ?? ''); 
    for (const r of p.replace(pr, '').matchAll(/<w:r>[\s\S]*?<\/w:r>|<w:r [\s\S]*?<\/w:r>/g)) {
      const rp = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(r[0])?.[0] ?? '', v = (tag, d) => +(said(rp, id, new RegExp(`<w:${tag} w:val="(-?\\d+)"`)) ?? d), size = v('szCs', 20) / 2, cs = v('w', 100) / 100, more = +(/<w:spacing w:val="(-?\d+)"/.exec(rp)?.[1] ?? 0) / 20;
      for (const m of r[0].replace(rp, '').matchAll(/<w:br\/>|<w:tab\/>|<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:footnoteReference [^>]*w:id="(-?\d+)"[^>]*\/>(\u200c|<w:t>\u200c)?|<w:footnoteRef\/>/g)) {
        if (m[0] === '<w:br/>') lines.push(line = { text: '', natural: 0, tab: false }); else if (m[0] === '<w:tab/>') line.tab = true;
        else if (m[1] !== undefined) { line.text += m[1]; const t = [...m[1]]; line.natural += t.reduce((a, c) => a + wide(c) * size * cs + (/\p{Mn}/u.test(c) ? 0 : more), 0) - (t.length ? Math.min(0, more) : 0); if (/ $/.test(m[1])) line.tail = wide(' ') * size * cs + more; else if (t.length) line.tail = 0; }
        else { if (m[2]) page.notes.push(m[2]); if (!/customMarkFollows="(1|true)"/.test(m[0])) { line.text += '#'; line.natural += wide('1') * size; line.tail = 0; } }
      }
    }
    lines.forEach((l, i) => { l.room = width - start - end - (i ? 0 : first); l.natural -= l.tail ?? 0; l.fill = fill; l.last = i + 1 === lines.length; }); out.push(...lines.filter((l) => l.text.trim()));
    const told = num('line', 'spacing'), exact = of(/<w:spacing [^>]*w:lineRule="(\w+)"/) === 'exact'; if (!exact && lines.some((l) => l.text.trim())) page.loose++;
    return num('before', 'spacing') + num('after', 'spacing') + lines.length * (exact ? told : /<w:sz w:val="2"\/>/.test(pr) ? 1.2 : 14);
  };
  /** Paragraphs and tables one under another: their lines onto `out`; returns their height. */
  const flow = (x, width, out, breaks) => {
    let high = 0;
    for (const m of x.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)) {
      if (m[0].startsWith('<w:tbl>')) { for (const row of m[0].matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) { let most = 0; for (const c of row[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)) { const w = +/<w:tcW [^>]*w:w="(\d+)"/.exec(c[0])[1] / 20; most = Math.max(most, flow(c[0], w - [...(/<w:tcMar>[\s\S]*?<\/w:tcMar>/.exec(c[0])?.[0] ?? '').matchAll(/<w:(?:left|right|start|end) w:w="(\d+)"/g)].reduce((s, k) => s + +k[1] / 20, 0), out)); } high += Math.max(most, +(/<w:trHeight [^>]*w:val="(\d+)"/.exec(row[0])?.[1] ?? 0) / 20); } continue; }
      if (breaks && /<w:pageBreakBefore\/>/.test(m[0]) && page.lines.length + page.begun) { page.high += high; high = 0; const s = page.sect; turn(s); out = page.lines; } if (breaks) page.begun = 1;
      high += para(m[0], width, out);
    }
    if (breaks) page.high += high; return high;
  };
  const sections = xml.replace(/^[\s\S]*?<w:body>/, '').split(/(?<=<\/w:sectPr>)/).filter((s) => s.includes('<w:sectPr'));
  for (const s of sections) {
    const sect = /<w:sectPr[\s\S]*<\/w:sectPr>/.exec(s)[0], mar = (k) => +new RegExp(`<w:pgMar [^>]*w:${k}="(\\d+)"`).exec(sect)[1] / 20, size = (k) => +new RegExp(`<w:pgSz [^>]*w:${k}="(\\d+)"`).exec(sect)[1] / 20;
    if (!pages.length || !/<w:type w:val="continuous"\/>/.test(sect)) turn(); const from = pages.indexOf(page), wides = [...sect.matchAll(/<w:col [^>]*w:w="(\d+)"/g)].map((m) => +m[1] / 20), all = size('w') - mar('left') - mar('right');
    // (A column's lines have the column's width; what stands beside each other counts once.)
    const cols = s.replace(sect, '').split(/(?=<w:p>(?:(?!<\/w:p>)[\s\S])*?<w:br w:type="column"\/>)/); page.columns = Math.max(page.columns ?? 1, cols.length);
    if (cols.length > 1) { let most = 0; cols.forEach((c, i) => { most = Math.max(most, flow(c, wides[i] ?? all, page.lines)); }); page.high += most; page.begun = 1; } else flow(cols[0], all, page.lines, true);
    for (const p of pages.slice(from)) { p.may = size('h') - mar('top') - mar('bottom'); p.wide = all; }
  }
  for (const p of pages) { page = p; const own = p.notes; p.notes = []; if (own.length) p.high += gap; for (const id of own) p.high += flow(notes.get(id) ?? '', p.wide, p.lines); }
  return { xml, pages, styles, notes, faults: await faults(zip), numbering };
}
const same = (d, want, what) => {
  const got = d.pages.map((p) => p.lines.map((l) => COUNT(bare(l.text)))), miss = []; let n = 0;
  want.forEach((w, i) => { const g = got[i] ?? []; n += w.length; if (w.join('|') !== g.join('|')) { const k = w.findIndex((t, j) => t !== g[j]); miss.push(`page ${i + 1}, line ${k + 1}: «${(w[k < 0 ? w.length : k] ?? '').slice(0, 30)}», the document «${(g[k < 0 ? w.length : k] ?? '').slice(0, 30)}»`); } });
  ok(`${what}: ${want.length} pages are ${got.length}, and their ${n} lines the page's own${miss.length ? ` — ${miss.slice(0, 4).join('; ')}` : ''}`, got.length === want.length && !miss.length);
  const lines = d.pages.flatMap((p) => p.lines), loose = d.pages.reduce((s, p) => s + p.loose, 0), over = d.pages.map((p, i) => [i + 1, p.may - p.high]).filter(([, r]) => r < 0.5), near = lines.filter((l) => !l.tab && l.natural > l.room - Math.max(1.5, l.natural * 0.008));
  ok(`${what}: every line has a height of its own (${loose} without), no page is fuller than its margins let it be (${over.map((x) => x.map((v) => v.toFixed(1)).join(': ')).join(', ') || 'all have room'}), no line's words come within a hair of its room (${near.slice(0, 3).map((l) => `${l.natural.toFixed(1)} of ${l.room.toFixed(1)}`).join(', ') || 'none does'})`, !loose && !over.length && !near.length);
  ok(`${what}: no text frame, no drawing over the words, the format's order kept (${d.faults.join('; ') || 'no fault'})`, !/<w:framePr|txbxContent/.test(d.xml) && !d.faults.length);
};

/** The sheet in the five languages: what the choice is called, its two buttons, and the button of the other look. */
const SHEET = {
  en: { convert: 'Convert', more: 'More', says: ['Lines and pages', 'Flow as you edit', 'As printed'], exact: 'Exact look', edit: 'Easy to edit' },
  ar: { convert: 'تحويل', more: 'المزيد', says: ['الأسطر والصفحات', 'تجري مع التحرير', 'كما طُبعت'], exact: 'مطابق للأصل', edit: 'سهل التعديل' },
  ja: { convert: '変換', more: 'その他', says: ['行とページ', '編集に合わせる', '印刷どおり'], exact: '見た目どおり', edit: '編集しやすく' },
  ko: { convert: '변환', more: '더 보기', says: ['줄과 쪽', '편집에 맞춰 흐름', '인쇄된 대로'], exact: '모양 그대로', edit: '편집하기 쉽게' },
  zh: { convert: '转换', more: '更多', says: ['行与页', '随编辑流动', '与印刷一致'], exact: '外观一致', edit: '便于编辑' },
};
/** What the sheet shows of the choice: its name and buttons, which is on, the line under it, and whether a button's words are cut. */
const choice = (page) => page.evaluate(() => { const box = document.querySelector('.conv-docx-opts'), seg = box.querySelector('.conv-lines'), hint = box.querySelector('.conv-lines-hint'), bs = [...seg.querySelectorAll('button')], shown = !box.hidden && !!seg.offsetHeight;
  return { shown, name: seg.getAttribute('aria-label'), label: seg.previousElementSibling.offsetHeight ? seg.previousElementSibling.textContent : null, words: bs.map((b) => b.textContent), on: bs.findIndex((b) => b.getAttribute('aria-checked') === 'true'), hint: hint.offsetHeight ? hint.textContent : null, cut: bs.some((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1), kept: JSON.parse(localStorage.getItem('kr.convert') ?? '{}').docxLines ?? null }; });

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch();
  try {
    const files = {}; for (const [k, pages, untagged] of [['book', book()], ['plain', book(), true], ['columns', columns(), true], ['noted', noted(), true], ['table', table(), true]]) { files[k] = path.join(tmp, `${k}.pdf`); fs.writeFileSync(files[k], await wordPdf(pages, undefined, { untagged })); if (process.env.KEEP) fs.copyFileSync(files[k], path.join(process.env.KEEP, `${k}.pdf`)); }
    const pages = book(), want = wanted(pages), printed = { docxLines: 'printed' };
    const d = await read(await convert(browser, files.book, printed)); same(d, want, 'a book of Word’s');
    const texts = [...d.xml.matchAll(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g)].map((m) => [m[0], bare([...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join(''))]);
    const heads = [ONE, TWO].map((t) => texts.find(([, x]) => x === bare(t))?.[0] ?? '');
    ok('a document to edit: headings, a list, a table of verse, a field for the contents, Word’s own footnotes', heads.every((p) => /Heading1/.test(p) || /<w:outlineLvl w:val="0"\/>/.test(p)) && (d.xml.match(/<w:numPr>/g) ?? []).length + (d.styles.match(/<w:numPr>/g) ?? []).length > 0 && d.numbering.includes('\uf07c') && (d.xml.match(/<w:tbl>/g) ?? []).length === 1 && /<w:instrText[^>]*>\s*TOC /.test(d.xml) && (d.xml.match(/<w:footnoteReference /g) ?? []).length >= 3 && /<w:footnoteRef\/>/.test([...d.notes.values()].join('')));
    ok(`a page's break is said once, before it (${(d.xml.match(/<w:pageBreakBefore\/>/g) ?? []).length} and ${(d.xml.match(/<w:sectPr/g) ?? []).length} sections for ${pages.length} pages)`, (d.xml.match(/<w:pageBreakBefore\/>/g) ?? []).length + (d.xml.match(/<w:sectPr/g) ?? []).length === pages.length && !/<w:br w:type="page"\/>/.test(d.xml));
    ok('a line ends in a line break, a space before it, and no paragraph in one', !/[^\s>«(\u200c]<\/w:t><\/w:r><w:r>(?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:br\/>/.test(d.xml) && !/<w:br\/><\/w:r><\/w:p>/.test(d.xml) && (d.xml.match(/<w:br\/>/g) ?? []).length > 20);
    // (Of the paragraph the first page's end cuts: the document has nothing to stretch its last line there with but the line's own spaces.)
    const cut = d.pages[0].lines.at(-1); ok(`the last line before a page end that cuts its paragraph is as wide as the page has it (${cut.natural.toFixed(1)} of ${cut.room.toFixed(1)})`, cut.last && cut.room - cut.natural < 6 && cut.room - cut.natural >= 1.5);

    same(await read(await convert(browser, files.plain, printed)), want, 'the same, untagged');
    const [, n, t] = await (async () => { const out = []; for (const [k, of, what] of [['columns', columns(), 'two columns'], ['noted', noted(), 'notes under two columns, and a page after them'], ['table', table(), 'a ruled table']]) { const x = await read(await convert(browser, files[k], printed)); same(x, wanted(of), what); out.push(x); } return out; })();
    const own = /<w:footnoteReference (?=[^>]*w:customMarkFollows="(?:1|true)")[^>]*\/>(?:<\/w:r>[\s\S]{0,400}?)?<w:t(?: [^>]*)?>([^<]*)</.exec(n.xml)?.[1];
    ok(`a page's notes across its columns stay text (${n.notes.size} of 2 notes is Word's own), and the next page's note has the page's number: «${own}»`, n.notes.size === 1 && own === '(2)');
    const firsts = [...t.xml.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((m) => /<w:spacing ([^>]*)\/>/.exec(m[0])[1]).map((a) => (+/w:before="(\d+)"/.exec(a)[1] + 0.8 * +/w:line="(\d+)"/.exec(a)[1]) / 20);
    ok(`the first line of every cell stands where the page has it, 16 points under its row's edge (${firsts.map((v) => v.toFixed(1)).join(', ')})`, firsts.length === 6 && firsts.every((v) => Math.abs(v - 16) < 0.7));

    const part = path.join(tmp, 'chapter.pdf'), thin = path.join(tmp, 'narrow.pdf'); fs.writeFileSync(part, await wordPdf(chapter(), undefined, { untagged: true })); fs.writeFileSync(thin, await wordPdf(narrow(), 'KrTest Thuluth', { untagged: true }));
    for (const [name, conv, rest] of [['as printed', printed, 1], ['flowing', {}, 0]]) {
      const x = await read(await convert(browser, part, conv)), calls = (x.xml.match(/<w:footnoteReference /g) ?? []).length, notes = [...x.notes.values()].map((n) => bare([...n.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')));
      if (rest) same(x, wanted(chapter()), 'pages cut out of a book');
      ok(`${name}: the notes under an ornament are Word’s (${x.notes.size}, ${calls} called; ${4 + rest} wanted), and it is not drawn beside their line`, x.notes.size === 4 + rest && calls === 4 + rest && [43, 44, 46, 48].every((n, i) => notes[i + rest]?.replace(/^\(\)/, '').startsWith(bare(prose(n, 24)).slice(0, 40))) && !/<w:drawing>/.test(x.xml));
      ok(`${name}: a new page that verse begins has a line of its own before the table`, (x.xml.match(/<w:tbl>/g) ?? []).length > (rest ? -1 : 0) && !/<\/w:sectPr>(?:<\/w:pPr>)?<\/w:p><w:tbl>/.test(x.xml));
    }
    const slim = await read(await convert(browser, thin, printed)), set = narrow()[0][1], drawn = [...linesOf(set).at(-1)].reduce((w, c) => w + (wide(c) ? wide(c) * 16 - set.near : 0), set.near), got = slim.pages[0].lines.at(-1).natural;
    same(slim, wanted(narrow()), 'a paragraph set narrow, its letters vowelled');
    ok(`its last line, which nothing stretches, is as wide as the page has it (${got.toFixed(1)} of ${drawn.toFixed(1)} points)`, Math.abs(got - drawn) < 1.5);

    // (Without the choice the document is the one it was: its lines and pages are the program's.)
    const f = await read(await convert(browser, files.book, {})); ok(`not chosen: no line is ended (${(f.xml.match(/<w:br\/>/g) ?? []).length}), no line told a height by the page (${f.pages.reduce((n, p) => n + p.loose, 0)} paragraphs grow with their type)`, !/<w:br\/>/.test(f.xml) && f.pages.reduce((n, p) => n + p.loose, 0) > 10);

    for (const [lang, L] of Object.entries(SHEET)) {
      const { ctx, page } = await newPage(browser, lang, null, { width: 360, height: 800 }), press = (w) => page.click(`.conv-docx-opts button:text-is("${w}")`);
      await page.setInputFiles('input[type=file]', [files.table]); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300); await toSheet(page, L);
      const a = await choice(page); await press(L.says[2]); const b = await choice(page); await press(L.exact); const c = await choice(page); await press(L.edit); const e = await choice(page);
      await page.reload(); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300); await toSheet(page, L); const g = await choice(page); await press(L.says[1]); const z = await choice(page); await ctx.close();
      ok(`${lang}: «${a.label}»: ${a.words.join(' | ')}`, a.shown && a.label === L.says[0] && a.name === L.says[0] && a.words.join() === L.says.slice(1).join() && !a.cut);
      ok(`${lang}: off until it is chosen, then a line says what it means; not there with the exact look; remembered`, a.on === 0 && a.hint === null && a.kept === null && b.on === 1 && (b.hint ?? '').length > 15 && b.kept === 'printed' && !c.shown && c.label === null && c.hint === null && e.on === 1 && e.hint === b.hint && g.on === 1 && g.hint === b.hint && z.on === 0 && z.hint === null);
    }
  } catch (e) { console.log('FAIL', e); fails++; }
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
