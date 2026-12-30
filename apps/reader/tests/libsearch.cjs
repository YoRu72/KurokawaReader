// node tests/libsearch.cjs: the search across books (src/booksearch.ts, src/ui/librarysearch.ts, src/textmatch.ts) — what it
// finds, and where a tap on a result lands: the very words, in their chapter, marked — or that chapter's start, and a word
// about it. Arabic hamza, punctuation and footnotes between words, whole words with joined particles, all the words near
// each other, ruby, a Shamela book by volume and page, a scan that has no text. (The books are made here: no fixtures.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-libsearch-'));

async function makeEpub(name, title, lang, chapters) {
  const JSZip = require('jszip'); const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  chapters.forEach(([t, body], i) => z.file(`O/c${i + 1}.xhtml`, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}"${lang === 'ar' ? ' dir="rtl"' : ''}><head><title>${t}</title></head><body><h1>${t}</h1>${body}</body></html>`));
  z.file('O/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Nav</title></head><body><nav epub:type="toc"><ol>${chapters.map(([t], i) => `<li><a href="c${i + 1}.xhtml">${t}</a></li>`).join('')}</ol></nav></body></html>`);
  z.file('O/c.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">kr-libsearch-${name}</dc:identifier><dc:title>${title}</dc:title><dc:language>${lang}</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
  const file = path.join(TMP, `${name}.epub`); fs.writeFileSync(file, await z.generateAsync({ type: 'nodebuffer' })); return file;
}
const P = (s) => `<p>${s}</p>`; const fill = (n) => Array.from({ length: n }, (_, i) => P(`سطر للحشو رقم ${i + 1} ليس فيه شيءٌ يذكر.`)).join('');
async function makePdfs() {
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  let d = await PDFDocument.create(); const font = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) { const pg = d.addPage([420, 595]); for (let k = 0; k < 12; k++) pg.drawText(`Page ${i}, line ${k + 1}: words that say little and fill the page.`, { x: 40, y: 540 - k * 20, size: 11, font }); if (i === 2) { pg.drawText('Of all of them this one was extraordi-', { x: 40, y: 200, size: 11, font }); pg.drawText('narily rare in those days.', { x: 40, y: 184, size: 11, font }); } }
  const a = path.join(TMP, 'hyphen.pdf'); d.setTitle('Broken Lines'); fs.writeFileSync(a, await d.save());
  d = await PDFDocument.create(); for (let i = 0; i < 4; i++) d.addPage([420, 595]).drawRectangle({ x: 60, y: 60, width: 300, height: 460 }); d.setTitle('Scanned Pages');
  const b = path.join(TMP, 'scan.pdf'); fs.writeFileSync(b, await d.save()); return [a, b];
}
/** A Shamela book of six pages in two volumes, its file holding `have` of them. */
const shamela = (have) => ({ v: 1, id: 77, title: 'المغني في الاختبار', author: 'مؤلف', authorId: 1, meta: [{ label: 'الكتاب', value: 'المغني في الاختبار' }], pages: 6, volumes: [], toc: [{ title: 'باب الطهارة', page: 1, level: 0 }, { title: 'باب الصلاة', page: 4, level: 0 }], content: Object.fromEntries(have.map((n) => [n, { p: String(n < 4 ? 10 + n : 40 + n), part: n < 4 ? '1' : '2', html: `<div class="kr-para">متن الصفحة ${['', 'الأولى قبل سمرقند', 'الثانية وفيها بخارى', 'الثالثة آخرها غزنة', 'الرابعة أولها ترمذ', 'الخامسة ونيسابور', 'السادسة وخوارزم'][n]}</div>` }])) });

const putShamela = (p, have) => p.evaluate(async ([info]) => {
  const file = new File([JSON.stringify(info)], 'mughni.shamela.json', { type: 'application/x-kurokawa-shamela+json' });
  const d = await new Promise((r) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => r(q.result); });
  await new Promise((r) => { const tx = d.transaction(['books', 'files'], 'readwrite'); tx.objectStore('books').put({ id: 'sh1', title: info.title, author: info.author, language: 'ar', format: 'shamela', fileName: file.name, mime: file.type, size: file.size, addedAt: Date.now(), pageCount: info.pages, bookmarks: [], highlights: [], remote: { source: 'shamela', id: '77', online: true } }); tx.objectStore('files').put(file, 'sh1'); tx.oncomplete = r; });
  d.close();
}, [shamela(have)]);

const home = async (p) => { await p.evaluate(() => { sessionStorage.removeItem('kr.searchReturn'); location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.library-view'); await p.waitForTimeout(500); };
/** Search the library afresh; what the sheet says, and its books with their results. */
async function search(p, q, o = {}) {
  await p.evaluate((o) => localStorage.setItem('kr.libsearch', JSON.stringify({ mode: o.mode ?? 'phrase', wholeWord: !!o.whole, exact: !!o.exact, formats: [], noFormats: [], tags: [], noTags: [], recent: [] })), o);
  if (await p.$('.libsearch-sheet') || !(await p.$('.library-view'))) await home(p);
  await p.evaluate(() => document.querySelector('.library-tools .tool-btn[data-icon="search"]').click()); await p.waitForSelector('.libsearch-sheet .ls-input');
  return again(p, q);
}
async function again(p, q) {
  await p.fill('.ls-input', q); await p.evaluate(() => document.querySelector('.ls-go.primary').click());
  await p.waitForFunction(() => !document.querySelector('.ls-go.primary').hidden, null, { timeout: 60000 });
  return p.evaluate(() => ({ status: document.querySelector('.ls-status').textContent, tip: document.querySelector('.ls-status').title, groups: [...document.querySelectorAll('.ls-group')].map((g) => ({ title: g.querySelector('.ls-title b').textContent, n: Number(g.querySelector('.ls-count').textContent.replace('+', '')), hits: [...g.querySelectorAll('.ls-hit')].map((x) => ({ where: x.querySelector('.ls-where').textContent, match: x.querySelector('mark').textContent, ctx: x.querySelector('.ls-ctx').textContent })) })) }));
}
/** Tap the k-th result of the first book: what is marked, in which chapter or page, whether it is in view, what was said. */
async function tap(p, k = 0) {
  await p.evaluate(async (k) => { const g = document.querySelector('.ls-group'); if (!g) return; while (g.querySelectorAll('.ls-hit').length <= k && !g.querySelector('.ls-more').hidden) g.querySelector('.ls-more').click(); g.querySelectorAll('.ls-hit')[k].click(); }, k);
  await p.waitForFunction(() => CSS.highlights.get('kr-search-current')?.size || document.querySelector('.textLayer .highlight') || [...document.querySelectorAll('.toast')].some((t) => /أول الفصل/.test(t.textContent)), null, { timeout: 8000 }).catch(() => undefined);
  await p.waitForTimeout(700);
  return p.evaluate(() => {
    const said = [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|');
    const r = [...(CSS.highlights.get('kr-search-current') ?? [])][0];
    if (r) { const b = r.getBoundingClientRect(); const ch = r.startContainer.parentElement.closest('.kr-chapter'); const pre = document.createRange(); pre.setStart(r.startContainer, Math.max(0, r.startOffset - 3)); pre.setEnd(r.startContainer, r.startOffset); const f = r.cloneContents(); f.querySelectorAll('rt').forEach((e) => e.remove()); return { text: f.textContent.replace(/\s+/g, ' '), pre: pre.toString(), chapter: [...ch.parentElement.querySelectorAll(':scope > .kr-chapter')].indexOf(ch) + 1, inView: b.height > 0 && b.top >= 0 && b.bottom <= innerHeight, said }; }
    const m = [...document.querySelectorAll('.textLayer .highlight')]; if (m.length) return { text: m.map((e) => e.textContent.trim()).join(' '), page: Number(m[0].closest('.pdf-page').dataset.page), said };
    const top = [...document.querySelectorAll('.kr-content > .kr-chapter')].findIndex((c) => { const b = c.getBoundingClientRect(); return b.top < innerHeight / 2 && b.bottom > innerHeight / 2; }) + 1; return { text: null, top, said };
  });
}

(async () => {
  const files = [
    await makeEpub('ar', 'كتاب التجارب', 'ar', [
      ['الباب الأول', fill(30) + P('ثم استحال الأمر الى غيره.') + P('المُزْنَ حالَ مَصابِهِ دون السُّرى، وكل ذلك في الليل.') + fill(4) + P('كما قال من قبل، وفيما مضى من المال.') + P('شَرِبَ ماءً باردا.')],
      ['الباب الثاني', fill(25) + P('اشترى الزعفران من السوق.') + P('وفي الدار خنفشار يابس.') + fill(3) + P('هذا آخر سطر فيه زمهرير') + P('قلقلة أول السطر الذي يليه.') + '<div class="verse"><span>البيداء تعرفني</span><span>والسيف والرمح</span></div>' + fill(20)],
      ['الباب الثالث', P('المعلم يعلمهم. ').repeat(600) + P('وهذا عِلْمٌ نافع لمن طلبه.')],
      ['الباب الرابع', P('قال كذا. ').repeat(250) + fill(12) + P('ثم قال سيبويه في المسألة الزنبورية ما هو مشهور.') + fill(3)],
      ['الباب الخامس', P('هو المسئول عن الناس.') + P('وهو المسؤول عنهم.') + P('في العروس والدروس.') + P('وقال الشافعي(١): إن المسألة مشهورة.') + P('الجاحظ [٤٦/ب] ومن معه.') + P('عن ابي الهيجا في كتابه.') + P('بلغ ٣٫٥٪ عام كذا.') + P('ذَٰلِكَ ٱلۡكِتَٰبُ لَا رَيۡبَۛ فِيهِۛ') + P('والكتاب وبكتابهم، لا الكتابة.')],
    ]),
    await makeEpub('ja', 'ルビの本', 'ja', [['一', P('窓の外では雨が降り続いていた。').repeat(20) + P('<ruby>彼女<rt>かのじょ</rt></ruby>は<ruby>静<rt>しず</rt></ruby>かに<ruby>扉<rt>とびら</rt></ruby>を開けた。') + P('猫が鳴いた。')]]),
    ...await makePdfs(),
  ];
  await new Promise((r) => server.listen(0, r)); const port = server.address().port;
  const br = await chromium.launch(); const errors = [];
  const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, locale: 'ar', serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => void d.dismiss());
  await p.goto(`http://127.0.0.1:${port}/`);
  await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); });
  await p.reload(); await p.waitForSelector('.library-view');
  await p.setInputFiles('.library-view input[type=file]', files);
  await p.waitForFunction((n) => document.querySelectorAll('.book-card').length >= n, files.length, { timeout: 60000 }); await p.waitForTimeout(500);
  const flatHits = (r) => r.groups.flatMap((g) => g.hits);
  let r;

  // ---- what is found
  r = await search(p, 'ماء'); ok('«ماء» is found where there is a hamza, not in every «ما»', r.groups.length === 1 && r.groups[0].n === 1 && r.groups[0].hits[0].match === 'ماءً', r);
  r = await again(p, 'مسؤول'); ok('«مسؤول» finds «مسئول» too', r.groups[0]?.n === 2, r);
  r = await again(p, 'رءوس'); ok('«رءوس», in no book: looked for loosely then, as before', r.groups[0]?.n === 2 && flatHits(r)[0].match === 'روس', r);
  r = await again(p, 'أبي الهيجاء'); ok('a book printed without the hamza: found all the same', r.groups[0]?.n === 1, r);
  r = await again(p, 'وقال الشافعي إن المسألة'); ok('a phrase over a colon and a footnote\'s number', r.groups[0]?.n === 1 && flatHits(r)[0].match === 'وقال الشافعي(١): إن المسألة', r);
  r = await again(p, 'الجاحظ ومن معه'); ok('… and over «[٤٦/ب]»', r.groups[0]?.n === 1, r);
  r = await again(p, 'ذلك الكتاب لا ريب'); ok('a verse in the Quran\'s script', r.groups[0]?.n === 1, r);
  r = await again(p, '3.5%'); ok('«3.5%» finds «٣٫٥٪»', r.groups[0]?.n === 1, r);
  r = await again(p, '彼女は静かに'); ok('Japanese under its readings: found, the readings out of the excerpt', r.groups[0]?.n === 1 && !/かのじょ|しず|とびら/.test(flatHits(r)[0].ctx), r);
  r = await again(p, 'かのじょ'); ok('… and the reading alone is not the text', !r.groups.length, r);
  r = await again(p, '猫'); ok('one kanji is a word', r.groups[0]?.n === 1 && flatHits(r)[0].match === '猫', r);
  r = await again(p, 'م'); ok('one letter: refused, and the results of before are not left under it', /حرفين/.test(r.status) && !r.groups.length, r);
  r = await again(p, 'غضنفر'); ok('none: said so, and the scan counted as not searched', /لا/.test(r.status) && /لم يُبحث في كتاب واحد/.test(r.status) && /Scanned Pages.*مصوّرة/.test(r.tip), r);
  r = await search(p, 'كتاب', { whole: true }); ok('whole words: with what is joined to them, not «الكتابة»', JSON.stringify(flatHits(r).map((x) => x.match)) === JSON.stringify(['كتابه', 'والكتاب', 'وبكتابهم']), r);
  r = await search(p, 'قال الزنبورية', { mode: 'all' }); ok('all the words: the one passage that has them near each other', r.groups[0]?.n === 1 && /سيبويه/.test(flatHits(r)[0].ctx) && /الزنبورية/.test(flatHits(r)[0].match), r);
  r = await again(p, 'خنفشار زمهرير'); ok('… in one chapter but far apart: that chapter, once', r.groups[0]?.n === 1, r);

  // ---- where a tap lands
  r = await search(p, 'الزعفران خنفشار', { mode: 'all' }); let m = await tap(p); ok('all words, in two paragraphs: lands on the word, in its chapter', m.text === 'الزعفران' && m.chapter === 2 && m.inView, m);
  r = await search(p, 'زمهرير قلقلة'); m = await tap(p); ok('a phrase over two paragraphs: marked over both', m.text === 'زمهريرقلقلة' && m.chapter === 2 && m.inView, m);
  r = await search(p, 'تعرفني والسيف'); m = await tap(p); ok('… over the halves of a verse', m.text === 'تعرفنيوالسيف' && m.chapter === 2, m);
  r = await search(p, 'حال', { whole: true }); m = await tap(p); ok('a whole word: that word, not «استحال»', r.groups[0]?.n === 1 && m.text === 'حالَ' && !/ست/.test(m.pre) && m.chapter === 1 && m.inView, { r, m });
  r = await search(p, 'علم', { whole: true }); m = await tap(p); ok('a whole word after 600 looser matches', r.groups[0]?.n === 1 && /^عِلْمٌ?$/.test(m.text ?? '') && m.chapter === 3 && m.inView, { r, m });
  r = await search(p, 'ماء'); m = await tap(p); ok('«ماء»: the word itself', m.text === 'ماءً' && m.chapter === 1 && m.inView, m);
  r = await search(p, 'extraordinarily'); m = await tap(p); ok('a word broken at a PDF\'s line end: marked', /extraordi-.*narily/.test(m.text ?? '') && m.page === 2, m);
  r = await search(p, 'خنفشار');
  await p.evaluate(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'kr.searchJump') v = JSON.stringify({ ...JSON.parse(v), match: 'كلمة ليست هناك' }); return s.call(this, k, v); }; });
  m = await tap(p); ok('the words no longer there: the chapter\'s start, and said so', m.text === null && m.top === 2 && /أول الفصل/.test(m.said), m);

  // ---- a Shamela book
  await putShamela(p, [1, 2, 4]); await home(p);
  r = await search(p, 'بخارى'); ok('a Shamela book is searched: the result with its chapter, volume and page', r.groups[0]?.n === 1 && /باب الطهارة/.test(flatHits(r)[0].where) && /[1١]\/[12١٢]{2}/.test(flatHits(r)[0].where) && !/\[/.test(flatHits(r)[0].ctx), r);
  ok('… and the pages not on the device are counted', /(3|٣) صفحات/.test(r.status), r.status);
  m = await tap(p); ok('… opened at the words', m.text === 'بخارى' && m.chapter === 1 && m.inView, m);
  await p.evaluate(() => { document.dispatchEvent(new CustomEvent('kr:command', { detail: 'search' })); }); await p.waitForSelector('.panel.open input[type=search]'); await p.fill('.panel.open input[type=search]', 'نيسابور'); await p.waitForTimeout(1200);
  const note = await p.evaluate(() => { const e = document.querySelector('.search-missing'); return e && !e.hidden ? e.textContent : ''; });
  ok('the open book says so too, with a button to fetch them', /صفحات/.test(note) && !!(await p.$('.search-missing button')), note);
  await home(p); r = await search(p, 'الرابعة'); ok('… the second volume\'s page', /[2٢]\/(44|٤٤)/.test(flatHits(r)[0]?.where ?? ''), r);
  await putShamela(p, [1, 2, 3, 4, 5]); await home(p); r = await search(p, 'نيسابور'); ok('more of it fetched: the new pages are searched', r.groups[0]?.n === 1 && /صفحة واحدة/.test(r.status), r);

  ok('no page errors', !errors.length, errors);
  await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
