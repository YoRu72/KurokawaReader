// node tests/quotecard.cjs [words|en|ar]: a passage as a quote picture (src/quote), printed on an old page: a choice in «Text as
// image» (src/ui/textcard.ts), beside the card, and first in it once it was the last pick. Its picture (its size, the words whole, in order and inside the page, the page grey: no yellow, gold or
// orange), the words, the author and the translator typed — the translator the book's own details name fills the field by
// itself —, the title and the quotation marks put in and taken out, what is remembered (the two switches, the book's
// translator, also when it was taken out) with the book itself left alone, the file saved, the picture copied, the card there
// again for the asking; from a highlight's sheet; a passage too long; in an Arabic book every line from the right, its author's too, a
// verse in its two halves; the field in hand in sight above a phone's keyboard, upright and sideways. `words`, without the app: the
// quotation marks of many a passage (src/quote/marks.ts), and the words read from many a page's markup (src/quote/read.ts).
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const JSZip = require('jszip');
const only = process.argv[2]; const DIST = path.resolve(process.env.KR_DIST || path.join(__dirname, '../dist'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); r.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const plain = (s) => s.replace(/[\s«»“”"'‘’…]+/g, '');
const OF = { en: { book: 'alice-in-wonderland.epub', chapter: /Rabbit-Hole/, contents: 'Contents', trl: 'Ann Other', says: '<dc:contributor id="who-1">Ann Other</dc:contributor><meta refines="#who-1" property="role" scheme="marc:relators">trl</meta>' }, ar: { book: 'maqamat-al-hariri.epub', chapter: /الصنعانية/, contents: 'الفهرس', trl: 'سليم الناصر', says: '<dc:contributor xmlns:opf="http://www.idpf.org/2007/opf" opf:role="trl">سليم الناصر</dc:contributor>' } };
/** The sample, a translator named in its details: beside the name (EPUB 3), or on it (EPUB 2). */
async function sample(of, dir) { const zip = await JSZip.loadAsync(fs.readFileSync(path.resolve(__dirname, '../public/samples', of.book))); const opf = Object.keys(zip.files).find((n) => n.endsWith('.opf')); zip.file(opf, (await zip.file(opf).async('string')).replace('</metadata>', of.says + '</metadata>')); const f = path.join(dir, of.book); fs.writeFileSync(f, await zip.generateAsync({ type: 'nodebuffer' })); return f; }

/** The words alone, without the app: the marks round them, and how they are read from a page. */
async function words(b) {
  const mod = (f, o) => require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '../src/quote', f)], bundle: true, write: false, logLevel: 'error', ...o }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', mod('marks.ts', { format: 'cjs', platform: 'node' }))(m, m.exports);
  const N = '\u00a0', wrong = []; let n = 0;
  // (A language, a passage as it was picked, and as it is printed with the marks asked for and without them.)
  for (const [lang, text, on, off] of [
    ['en', 'Time is gentle.', '“Time is gentle.”', 'Time is gentle.'], ['en', '“Time is gentle.', '“Time is gentle.”', 'Time is gentle.'], ['en', '“Time is gentle.”', '“Time is gentle.”', 'Time is gentle.'],
    ['en', 'It encourages us to choose,” she said.', '“‘It encourages us to choose,’ she said.”', '“It encourages us to choose,” she said.'], ['en', '“Hello,” she said. “Goodbye.”', '“‘Hello,’ she said. ‘Goodbye.’”', '“Hello,” she said. “Goodbye.”'],
    ['en', '” she said. “Go.”', '“she said. ‘Go.’”', 'she said. “Go.”'], ['en', 'she said. “', '“she said.”', 'she said.'], ['en', '"Hello," she said.', '“‘Hello,’ she said.”', '“Hello,” she said.'], ['en', 'He was 6\'2" tall.', '“He was 6\'2" tall.”', 'He was 6\'2" tall.'],
    ['en', '‘It’s fine.’', '“It’s fine.”', 'It’s fine.'], ['en', '‘Tis the season.', '“‘Tis the season.”', '‘Tis the season.'], ['en', '‘Hello,’ she said. ‘Goodbye.’', '“‘Hello,’ she said. ‘Goodbye.’”', '‘Hello,’ she said. ‘Goodbye.’'], ['en', '“She told me ‘no’ and that’s that,” he said.', '“‘She told me “no” and that’s that,’ he said.”', '“She told me ‘no’ and that’s that,” he said.'],
    ['en', '“One.\n“And the next.”', '“One.\n“And the next.”', 'One.\nAnd the next.'], ['en', 'He said:\n“One.\n“Two.”\nThen he left.', '“He said:\n‘One.\n‘Two.’\nThen he left.”', 'He said:\n“One.\n“Two.”\nThen he left.'],
    ['ar', '«العلم صيد والكتابة قيده.', '«العلم صيد والكتابة قيده.»', 'العلم صيد والكتابة قيده.'], ['ar', 'قال: «نعم».', '«قال: “نعم”.»', 'قال: «نعم».'], ['ar', '”نعم“', '«نعم»', 'نعم'],
    ['ja', '彼は「お前はもう死んでいる」と言った。', '「彼は『お前はもう死んでいる』と言った。」', '彼は「お前はもう死んでいる」と言った。'], ['ja', '「お前はもう死んでいる', '「お前はもう死んでいる」', 'お前はもう死んでいる'], ['zh', '他说：“你好。”', '“他说：‘你好。’”', '他说：“你好。”'],
    ['fr', '« Bonjour », dit-il.', `«${N}“Bonjour”, dit-il.${N}»`, '« Bonjour », dit-il.'], ['de', 'Das ist gut“, sagte er.', '„‚Das ist gut‘, sagte er.“', '„Das ist gut“, sagte er.'], ['sv', '”Hej”, sa han.', '”’Hej’, sa han.”', '”Hej”, sa han.'], ['he', 'צה"ל הודיע', '“צה"ל הודיע”', 'צה"ל הודיע'],
  ]) for (const [asked, want] of [[true, on], [false, off]]) { n++; const got = m.exports.quoted(text, lang, asked).text; if (got !== want) wrong.push([text, got, want]); }
  ok(`words: a passage's quotation marks: half a speech given its other, a quote in a quote its own, in nine languages (${n})`, !wrong.length, wrong);
  const [h1, h2] = ['قفا نبك من ذكرى حبيب', 'بسقط اللوى بين الدخول'], verse = `${h1} *** ${h2}`, p = await b.newPage(); await p.setContent('<!doctype html><body>'); await p.addScriptTag({ content: mod('read.ts', { format: 'iife', globalName: 'Q' }) }); wrong.length = n = 0;
  for (const [html, want] of [
    ['<p>One  two\n three.</p>\n<p>Four<br>five <b>s</b>ix.</p><p hidden>no</p>', 'One two three.\nFour\nfive six.'], ['<p><span style="float:left;font-size:3em">T</span>he <span style="display:inline-block">first</span> words.</p>', 'The first words.'],
    ['<p>The river<sup><a href="#n12">12</a></sup> was.<sup>3</sup> Then<a epub:type="noteref" href="#n">4</a> so<span style="vertical-align:super">[7]</span>, under the moon <sup>*</sup>.</p>', 'The river was. Then so, under the moon.'],
    ['<p>E = mc<sup>2</sup>, 10<sup>6</sup> m<sup>2</sup>, H<sub>2</sub>O, with <sup>14</sup>C, XVIII<sup>e</sup>, the 20<sup>th</sup>; see <a href="#c3">3</a>.</p>', 'E = mc2, 106 m2, H2O, with 14C, XVIIIe, the 20th; see 3.'],
    ['<p dir="rtl">قال السروجي<sup><a href="#n">(1)</a></sup> حين دخل<sup>[٢]</sup> إن الكلام صيد<sup>3</sup>، و س<sup>٢</sup>.</p>', 'قال السروجي حين دخل إن الكلام صيد، و س٢.'], ['<p><ruby>時間<rp>(</rp><rt>じかん</rt><rp>)</rp></ruby>は優しい。<sup>1</sup>次。</p>', '時間は優しい。次。'], [`<p>Bonjour${N}!</p>`, `Bonjour${N}!`],
    [`<p class="verse"><span class="h1">${h1}</span> <span class="h2">${h2}</span></p><p>${h1}${N.repeat(5)}${h2}</p>`, `${verse}\n${verse}`], [`<table dir="rtl"><tr><td>${h1}</td><td>${h2}</td></tr><tr><td>${h1}</td><td>***</td><td>${h2}</td></tr></table>`, `${verse}\n${verse}`],
    ['<table><tr><td>Sun</td><td>the star</td></tr><tr><td>Moon</td><td>goes round</td></tr></table>', 'Sun the star\nMoon goes round'], ['<div style="columns:2;width:600px;height:90px"><p>' + 'a word '.repeat(40) + '</p><p>' + 'and next '.repeat(40) + '</p></div>', 'a word '.repeat(40).trim() + '\n' + 'and next '.repeat(40).trim()],
  ]) { n++; const got = await p.evaluate((h) => { document.body.innerHTML = h; const r = document.createRange(); r.selectNodeContents(document.body); return Q.words(r); }, html); if (got !== want) wrong.push([html, got, want]); }
  ok(`words: read as they stand: paragraphs and lines apart, a verse's halves on one line, no readings and no numbers of notes, powers kept (${n})`, !wrong.length, wrong); await p.close();
}

async function run(b, lang) {
  const say = (n, c, x) => ok(`${lang}: ${n}`, c, x); const of = OF[lang]; const pc = lang === 'en';
  const cx = await b.newContext(pc ? { viewport: { width: 1280, height: 860 }, locale: 'en', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] } : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, locale: 'en', acceptDownloads: true });
  const p = await cx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  // (What is written on a picture and where, kept for the last canvas of a size: the test reads the picture's own words.)
  await p.addInitScript(() => { const was = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (s, x, y, ...r) { const m = this.measureText(s), T = this.getTransform(); const l = this.textAlign === 'right' ? x - m.width : this.textAlign === 'center' ? x - m.width / 2 : x; (this.canvas.__said ??= []).push({ s, f: this.font, l: l + T.e, r: l + m.width + T.e, t: y - m.actualBoundingBoxAscent + T.f, b: y + m.actualBoundingBoxDescent + T.f }); return was.call(this, s, x, y, ...r); }; });
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.evaluate((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }, lang); await p.reload(); await p.waitForSelector('.library-view');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'kr-quote-')); await p.setInputFiles('input[type=file]', [await sample(of, dir)]); await p.waitForSelector('.book-card', { timeout: 60000 }); await p.waitForTimeout(500);
  const stored = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => { const { id, title, author, highlights } = q.result[0]; res({ id, title, author, highlights }); }; }; }));
  const book = await stored(); await p.evaluate((i) => { location.hash = `#/read/${i}`; }, book.id); await p.waitForSelector('.kr-content'); await p.waitForTimeout(900);
  await p.click(`button[aria-label="${of.contents}"]`); await p.locator('.panel.open :is(button, a)', { hasText: of.chapter }).first().click(); await p.waitForTimeout(1500); if (await p.$('.panel.open:not(.docked)')) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
  /** Words picked on the page: the nth paragraph on it, or from it through `more` others. */
  const pick = (n, more = 0) => p.evaluate(([n, more]) => { const ps = [...document.querySelectorAll('.kr-content p')].filter((x) => x.textContent.trim().length > 60 && x.getBoundingClientRect().top > 0); const a = ps[n], z = ps[Math.min(ps.length - 1, n + more)]; a.scrollIntoView({ block: 'center' }); const r = document.createRange(); r.setStart(a, 0); r.setEnd(z, z.childNodes.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return ps.slice(n, n + more + 1).map((x) => x.textContent).join(' '); }, [n, more]);
  const whole = () => p.waitForFunction(() => { const c = document.querySelector('.q-picture'); return c && c.width >= 1000 && !c.dataset.seen; }, null, { timeout: 15000 }).catch(async (e) => { throw new Error('no new picture: ' + await p.evaluate(() => { const c = document.querySelector('.q-picture'); return JSON.stringify([c?.width, c?.height, c?.dataset.seen, [...document.querySelectorAll('.toast')].map((x) => x.textContent)]); }) + ' ' + e.message); });
  const seen = () => p.evaluate(() => { const c = document.querySelector('.q-picture'); if (c) c.dataset.seen = '1'; });
  const button = pc ? /^Text as image$/ : /^النص كصورة$/, sheet = async () => { await p.locator('.sel-toolbar button', { hasText: button }).click({ timeout: 6000 }); await p.waitForSelector('.snap-sheet .snap-kind'); };
  const open = async () => { await sheet(); await p.waitForSelector('.quote-sheet', { timeout: 6000 }); await whole(); };
  /** What the sheet shows: the look picked, and which of the two looks' own parts can be seen. */
  const shown = () => p.evaluate(() => { const on = (s) => [...document.querySelectorAll('.snap-sheet ' + s)].some((e) => e.checkVisibility()); return { kinds: [...document.querySelectorAll('.snap-kind button')].map((b) => b.dataset.kind).join(), kind: document.querySelector('.snap-kind [aria-checked="true"]')?.dataset.kind, card: on('.snap-preview') || on('.snap-style') || on('.options-grid') || on('.textpic-names'), quote: on('.q-stage') || on('.q-words'), kept: JSON.parse(localStorage.getItem('kr.visual') ?? '{}').snapQuote ?? false }; });
  const kind = async (k) => { await p.click(`.snap-kind [data-kind="${k}"]`); await p.waitForFunction((q) => document.querySelector('.snap-sheet').classList.contains('quote-sheet') === q, k === 'quote', { timeout: 6000 }); if (k === 'quote') await whole(); else await p.waitForSelector('.snap-preview'); };
  const gone = () => p.waitForFunction(() => !document.querySelector('.snap-sheet'), null, { timeout: 5000 }); const close = async () => { await p.click('.snap-sheet .sheet-head button'); await gone(); };
  /** The picture on show: its size, its words in order, whether any stands out of it, how light the page is and how dark its words, and how much of it is a yellow, gold or orange. */
  const look = () => p.evaluate(() => {
    const c = document.querySelector('.q-picture'), said = c.__said ?? []; const s = document.createElement('canvas'); s.width = 144; s.height = Math.round(144 * c.height / c.width); const x = s.getContext('2d'); x.drawImage(c, 0, 0, s.width, s.height); const d = x.getImageData(0, 0, s.width, s.height).data; let warm = 0;
    for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, g, b), lo = Math.min(r, g, b), k = hi - lo; if (k < 14 || k / hi < 0.07) continue; let u = hi === r ? ((g - b) / k) % 6 : hi === g ? (b - r) / k + 2 : (r - g) / k + 4; u = (u * 60 + 360) % 360; if (u >= 18 && u <= 75) warm++; }
    // (The page's top, where no words stand: its lightness in the middle, and how far it goes from dark to light.)
    const top = []; for (let y = Math.round(s.height * 0.04); y < s.height * 0.11; y++) for (let q = 12; q < 132; q++) top.push(d[(y * 144 + q) * 4 + 1]); top.sort((a, b) => a - b);
    const light = Array.from({ length: d.length / 4 }, (_, i) => d[i * 4 + 1]).sort((a, b) => a - b)[d.length >> 3], w0 = said[0] && c.getContext('2d').getImageData(Math.max(0, said[0].l), said[0].t, Math.max(1, said[0].r - said[0].l), Math.max(1, said[0].b - said[0].t)).data; let dark = 255; for (let i = 1; w0 && i < w0.length; i += 4) dark = Math.min(dark, w0[i]);
    return { w: c.width, h: c.height, label: c.getAttribute('aria-label'), said: said.map((q) => q.s).filter((q, i, a) => q !== a[i - 1]), out: said.filter((q) => q.l < 0 || q.r > c.width || q.t < 0 || q.b > c.height).map((q) => q.s), first: said[0], last: said[said.length - 1], light, dark, page: [top[top.length >> 1], top[top.length - 1] - top[0]], fonts: [...new Set(said.map((q) => q.f))], warm: warm / (d.length / 4) };
  });

  const field = (k) => p.locator('.q-words :is(input[type=text], textarea)').nth(k);
  /** What the picture says has `what` in it, waited for. */
  const says = async (what) => { for (let i = 0; i < 20; i++) { const s = (await look()).said; if (s.some((x) => plain(x).toLowerCase().includes(plain(what).toLowerCase()))) return true; await p.waitForTimeout(150); } return false; };

  /* The sheet, its picture, and the words of the passage whole in it. */
  const words = await pick(1); await p.waitForTimeout(200); await sheet(); await p.waitForSelector('.snap-preview'); let k = await shown(); say('«Text as image» opens on the card, the quote a choice in it', k.kinds === 'card,quote' && k.kind === 'card' && k.card && !k.quote && !k.kept, k);
  await kind('quote'); k = await shown(); say('the quote picked: its picture and fields in place of the card\'s', k.kind === 'quote' && k.quote && !k.card && k.kept, k);
  say('the translator the book names stands in its field and in the picture by itself', await says(of.trl) && await field(3).inputValue() === of.trl, await field(3).inputValue()); const a = await look();
  say('the sheet opens with the picture, large, and the words said for those who cannot see it', a.w === 1440 && a.h >= a.w * 1.41 && plain(a.label) === plain(words), a);
  say('every word of the passage stands in it, in order, none out of the picture', plain(a.said.join('')).startsWith(plain(words)) && !a.out.length, { said: a.said, out: a.out });
  say('the author under them', a.said.some((x) => plain(x).includes(plain(book.author).slice(0, 12))), a.said);
  const right = (a.first.r / a.w).toFixed(2), left = (a.last.l / a.w).toFixed(2); if (lang === 'ar') { const ends = await p.evaluate(() => document.querySelector('.q-picture').__said.map((x) => x.r)); say('Arabic: every line begins at the right, the author\'s and its second line too', ends.length > 2 && ends.every((r) => r > a.w * 0.8 && r < a.w * 0.86), { ends, w: a.w, said: a.said }); } else say('English from the left, its author at the right', a.first.l < a.w * 0.25 && a.last.r > a.w * 0.75, { first: a.first, last: a.last });

  say('the page is grey paper on white, its words dark', a.warm < 0.002 && a.light > 200 && a.dark < 60 && a.page[0] > 190 && a.page[0] < 250 && a.page[1] > 25, { warm: a.warm, light: a.light, dark: a.dark, page: a.page });
  say('the quote in its own face', lang === 'ar' ? /Uthman/.test(a.first.f) : /^italic .*EB Garamond/.test(a.first.f), a.fonts);

  /* The words changed, and what is remembered. */
  const flip = async (k) => { await seen(); await p.locator('.q-words .switch').nth(k).click(); await whole(); await p.waitForFunction(() => !document.querySelector('.quote-sheet.typing')); return look(); }; const titled = (x) => x.said.some((l) => plain(l).length > 3 && plain(book.title).startsWith(plain(l).slice(0, 12)));
  await seen(); await field(1).fill(pc ? 'Thank you.' : 'شكرًا لك.'); await field(3).fill(pc ? 'Some Translator' : 'مترجم ما'); await p.waitForTimeout(300); await whole(); let r = await look();
  say('a line under it and the translator typed stand in the picture, the title not before it is asked for', r.said.some((x) => plain(x).includes(plain(pc ? 'Thank you.' : 'شكرًا لك.'))) && r.said.some((x) => plain(x).toLowerCase().includes(plain(pc ? 'some translator' : 'مترجم ما'))) && !titled(r), r.said);
  r = await flip(0); say('the title put in, by a tap straight from a field', titled(r) && !r.out.length, r.said);
  r = await flip(1); say('without quotation marks', !/^[«“]/.test(r.said[0]), r.said[0]);
  await kind('card'); k = await shown(); const back = k.card && !k.quote && !k.kept; await seen(); await p.click('.snap-kind [data-kind="quote"]'); await p.waitForSelector('.quote-sheet'); k = await shown(); say('back to the card, and to the quote as it was left', back && k.quote && !k.card && await field(1).inputValue() === (pc ? 'Thank you.' : 'شكرًا لك.') && titled(await look()), k);
  if (pc) {
    await p.click('.quote-sheet .sheet-actions button:first-child'); say('copied as a picture', await p.waitForFunction(() => navigator.clipboard.read().then((c) => c[0]?.types.includes('image/png'), () => false), null, { timeout: 10000, polling: 200 }).then(() => true, () => false));
  }
  if (process.env.KR_SHOTS) await p.screenshot({ path: path.join(process.env.KR_SHOTS, `quotecard-${lang}.png`) });
  if (pc) { const [d] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => { const q = document.querySelector('.q-words textarea'), save = document.querySelector('.quote-sheet .btn.primary'), was = HTMLCanvasElement.prototype.toBlob; window.__out = []; HTMLCanvasElement.prototype.toBlob = function (...a) { __out.push((this.__said ?? []).map((x) => x.s).join('')); return was.apply(this, a); }; q.value = 'Words typed last.'; q.dispatchEvent(new Event('input')); save.click(); save.click(); })]); const f = path.join(dir, 'x.jpg'); await p.waitForTimeout(400); const out = await p.evaluate(() => __out); say('typed, and saved in the same moment by two presses: one file, of the last words', out.length === 1 && plain(out[0]).startsWith('Wordstypedlast.'), out); await d.saveAs(f); const head = fs.readFileSync(f); say('saved as a JPEG named for the book', head[0] === 0xff && head[1] === 0xd8 && /Alice.*\.jpg$/.test(d.suggestedFilename()), d.suggestedFilename()); await gone(); } else await close();
  say('closed: nothing of it left', !(await p.$('.q-picture')) && !(await p.$('.snap-sheet')));
  await pick(2); await p.waitForTimeout(200); await open(); k = await shown(); say('opened again: on the quote, picked last', k.kind === 'quote' && k.quote && !k.card, k); r = await look(); say('the translator, the title and the marks as they were left', titled(r) && !/^[«“]/.test(r.said[0]) && r.said.some((x) => plain(x).toLowerCase().includes(plain(pc ? 'some translator' : 'مترجم ما'))), r.said);
  await seen(); await field(3).fill(''); await whole(); await close(); await pick(2); await p.waitForTimeout(200); await open(); await p.waitForTimeout(500); say('the translator taken out stays out, though the book names one', await field(3).inputValue() === '' && !(await look()).said.some((x) => plain(x).toLowerCase().includes(plain(of.trl).toLowerCase())), await field(3).inputValue());
  await close(); const after = await stored(); say('the book itself is as it was', after.title === book.title && after.author === book.author, after);

  /* A verse, its first half at the right and its second under it at the left; and the field in hand above a phone's keyboard. */
  if (!pc) {
    const vs = await p.evaluate(async () => { const [a, z] = [...document.querySelectorAll('.kr-content .verse:has(> .h2)')].filter((x) => x.getBoundingClientRect().top > 0); a.scrollIntoView({ block: 'center' }); await new Promise((r) => setTimeout(r, 400)); const r = document.createRange(); r.setStart(a, 0); r.setEnd(z, z.childNodes.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return [a, z].flatMap((x) => [...x.children].map((e) => e.textContent.trim())); }); await p.waitForTimeout(300); await open(); r = await look(); const lines = r.said.map(plain), at = await p.evaluate(() => document.querySelector('.q-picture').__said.map((x) => [x.l, x.r])), box = (k) => at[lines.indexOf(plain(vs[k]))];
    say('a verse: its two halves each on a line of its own, the first from the right, the second at the left', (await field(0).inputValue()).split('\n').every((x) => x.split(' *** ').length === 2) && [0, 2].every((k) => box(k)?.[1] > r.w * 0.8) && [1, 3].every((k) => box(k)?.[0] < r.w * 0.2), { vs, said: r.said, at });
    // (The window a keyboard leaves, on a small phone and on one held sideways.)
    for (const [width, height] of [[360, 360], [412, 560], [915, 215]]) { await p.setViewportSize({ width, height }); const hid = []; for (const k of [1, 2, 3]) { await field(k).focus(); await p.waitForTimeout(350); const f = await p.evaluate(() => { const q = (s) => document.querySelector(s), f = document.activeElement.getBoundingClientRect(), b = q('.quote-sheet .sheet-body').getBoundingClientRect(), c = q('.q-stage').getBoundingClientRect(), a = q('.quote-sheet .sheet-actions').getBoundingClientRect(); return [f.top, f.bottom, Math.max(b.top, c.right > f.left && c.left < f.right ? c.bottom : 0), Math.min(b.bottom, innerHeight, a.height ? a.top : 9999)].map(Math.round); }); if (f[0] < f[2] - 1 || f[1] > f[3] + 1) hid.push([k, ...f]); } say(`${width}×${height}, as a keyboard leaves it: each field whole in sight while it is typed in`, !hid.length, hid); }
    await p.setViewportSize({ width: 412, height: 915 }); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(400); await seen(); await field(1).fill('-- شكرًا لك.'); await whole(); r = await look(); say('two dashes typed before the reply: the one of its language, and every line in Uthman', r.said.some((x) => /^— شكر/.test(x)) && r.fonts.every((f) => /^[\d.]+px[^,]*Uthman/.test(f)), { said: r.said, fonts: r.fonts }); await close();
    // (Something broken in what is remembered.)
    await p.evaluate(() => localStorage.setItem('kr.quote', '{"by":[null]}')); await pick(2); await p.waitForTimeout(200); await open(); say('what is remembered broken: the sheet opens all the same', !!(await field(0).inputValue())); await close();
  }

  /* A passage too long: only its beginning, said so; and from a highlight. */
  if (pc) {
    const long = await pick(0, 24); await p.waitForTimeout(200); await open(); r = await look(); const got = plain(r.said.join('')); say('a very long passage: its beginning, whole lines inside the picture, said so', long.length > 4200 && got.length > 2500 && plain(long).startsWith(got.slice(0, 2500)) && !r.out.length && r.w * r.h <= 15.2e6 && !!(await p.$('.q-words .hint')), { long: long.length, got: got.length, w: r.w, h: r.h, out: r.out }); await close();
    const marked = await pick(1); await p.waitForTimeout(500); await p.click('.sel-toolbar .sel-colors button, .sel-toolbar button:first-child'); await p.waitForTimeout(600); await p.click('.kr-content mark'); await p.waitForSelector('.sheet'); await p.locator('.sheet button', { hasText: button }).click(); await p.waitForSelector('.quote-sheet'); await whole(); r = await look(); say('from a highlight: its words', plain(r.said.join('')).startsWith(plain(marked)), r.said); await close();
  }
  say('no page errors', !errors.length, errors); await cx.close(); fs.rmSync(dir, { recursive: true });
}
(async () => {
  // (A UTF-8 locale: without one the browser cannot write a file's name that is not plain ASCII, and calls it «download».)
  await new Promise((r) => server.listen(0, r)); const b = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  if (!only || only === 'words') await words(b);
  for (const lang of ['en', 'ar']) if (!only || only === lang) await run(b, lang);
  await b.close(); server.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
