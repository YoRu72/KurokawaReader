// node tests/maqamat.cjs: the starter book, Maqāmāt al-Ḥarīrī (scripts/build-maqamat-epub.py, src/samples.ts renewed):
//  1. its chapters do not run into one another: each of the fifty maqamat opens, right after its heading, with the
//     narrator's name, nothing is said twice in a row, no paragraph breaks off for a page's sake, and every entry of
//     the contents leads to a heading;
//  2. a copy shipped before that, already in a library, is given the repaired text when it is opened, and after a start:
//     the place, a bookmark and a highlight stay at their words (those that stood at the head of the next chapter go to
//     the end of their own), a place at a heading at that heading, the reader's own cover is left; so are the two
//     copies shipped before that one; a sync at that start brings the later place of another device;
//  3. another book of the same file name is left as it is, so is one linked from the reader's folder, and so is the old
//     copy while the new one cannot be had, or while it is being read;
//  4. two windows started at once move the places once, and a stop while the file and the record are written leaves both
//     as they were; the first copies' own cover is replaced, a reader's own is not;
//  5. what was kept before that — a full backup made with the old copy, the entry of a device that still has it — goes to
//     the copy that has the new text: ratings, highlights with the later note, and the places at the headings they stood
//     under, a bookmark at its words; the count of the old text's words does not come back;
//  6. in another book, a line of the class «verse» with words in italics stays a line, and halves in spans of other
//     classes are not run together, in the reader or in the library's search.
// (The old copy is made here from the new one — each maqama's end put at the head of the next chapter, verses no
// paragraphs, a passage twice — and filled up to the size of the file that was shipped, which is how it is known.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os'); const JSZip = require('jszip');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const esbuild = require('esbuild'); const SRC = path.resolve(__dirname, '../src');
const NAME = 'maqamat-al-hariri.epub', NEW = path.resolve(__dirname, '../public/samples', NAME), WAS = 462203;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf', '.epub': 'application/epub+zip' };
let away = false, asked = 0;   // (whether the app's own copy can be had, and how often it was asked for)
let dav = null, davPuts = 0;   // (the sync file of a WebDAV server, and how often it was written)
// (The app's own modules in a blank page of the same storage: backups and sync are asked for there.)
const entry = path.join(os.tmpdir(), 'kr-maqamat-entry.ts'); fs.writeFileSync(entry, `import * as B from ${JSON.stringify(path.join(SRC, 'backup'))}; import * as sync from ${JSON.stringify(path.join(SRC, 'sync'))}; import * as samples from ${JSON.stringify(path.join(SRC, 'samples'))}; import * as search from ${JSON.stringify(path.join(SRC, 'booksearch'))}; import { db } from ${JSON.stringify(path.join(SRC, 'db'))}; (window as any).T = { B, sync, samples, search, db };`);
const code = esbuild.buildSync({ entryPoints: [entry], bundle: true, format: 'iife', write: false, platform: 'browser', logLevel: 'error', define: { 'import.meta.url': '"http://127.0.0.1/"' } }).outputFiles[0].text;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]); if (url === '/modules') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta charset="utf-8"><body>'); return; }
  if (url.startsWith('/dav/')) { if (req.method === 'PUT') { let t = ''; req.on('data', (d) => { t += d; }).on('end', () => { dav = t; davPuts++; res.end(); }); } else { res.statusCode = dav ? 200 : 404; res.end(dav ?? ''); } return; }
  if (url.endsWith(NAME)) { asked++; if (away) { res.statusCode = 404; res.end(); return; } }
  let f = path.join(DIST, url); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.setHeader('Content-Type', MIME[path.extname(f)] ?? 'application/octet-stream'); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-maqamat-'));
const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');
const letters = (s) => plain(s).replace(/[^\p{L}\p{N}]+/gu, '');
const file = (i) => `OEBPS/ch${String(i).padStart(2, '0')}.xhtml`;
const BLOCK = /<(p|h2|h3)\b[^>]*>[\s\S]*?<\/\1>/g;

async function theBook() {
  const z = await JSZip.loadAsync(fs.readFileSync(NEW)); const ch = [];
  for (let i = 0; z.file(file(i)); i++) ch.push(await z.file(file(i)).async('string'));
  ok('fifty maqamat, with the preface before them and the afterword after', ch.length === 52, ch.length);
  const opens = ch.map((h) => { const b = h.match(BLOCK); return [letters(b[0]), letters(b[1])]; });
  const late = opens.slice(1, 51).filter(([t, a]) => !t.startsWith('المقامة') || !a.slice(0, 40).includes('الحارثبنهمام'));
  ok('each maqama opens, right after its heading, with the narrator\'s name', !late.length, late);
  // (A passage and then the same passage again, as a page's last lines stood at the head of the next one too.)
  const twice = [];
  ch.forEach((h, i) => { const s = letters(h.slice(h.indexOf('<body'))); const seen = new Map(); for (let k = 0; k + 30 <= s.length; k++) { const w = s.slice(k, k + 30); const at = seen.get(w); if (at !== undefined && s.slice(at, k) === s.slice(k, 2 * k - at)) twice.push([i, s.slice(at, k)]); seen.set(w, k); } });
  ok('nothing is said twice in a row', !twice.length, twice);
  // (A paragraph of prose with no mark at its end, and prose after it: a page's end inside a sentence. Not in the author's
  // notes after some maqamat — under a heading, or from «قال الشيخ الرئيس» —, which lack such marks in the source.)
  const cut = ch.flatMap((h, i) => { const all = h.split('<h3')[0].match(BLOCK); const b = all.slice(0, (all.findIndex((x) => letters(x).startsWith('قالالشيخالرئيس')) + 1 || all.length + 1) - 1); return b.filter((x, k) => /^<p>/.test(x) && /^<p>/.test(b[k + 1] ?? '') && !/[.!؟:،؛…»)\]]$/.test(plain(x).trim())).map((x) => [i, plain(x).trim().slice(-40)]); });
  ok('no paragraph breaks off for a page\'s sake', !cut.length, cut);
  const nav = await z.file('OEBPS/nav.xhtml').async('string'); const to = [...nav.matchAll(/<a href="([^"#]+)#([^"]+)">([^<]+)<\/a>/g)];
  const lost = to.filter(([, f, id, t]) => { const h = ch[Number(f.slice(2, 4))]; const m = h?.match(new RegExp(`<h[23] id="${id}">([^<]+)</h[23]>`)); return m?.[1] !== t; }).map((x) => x[0]);
  ok('every entry of the contents leads to its heading', to.length === 55 && !lost.length, { n: to.length, lost });
  return ch;
}
/** The book as it was: the last blocks of each chapter at the head of the next, verses as <div>, a passage twice. */
async function asItWas(ch) {
  const z = await JSZip.loadAsync(fs.readFileSync(NEW)); z.remove('OEBPS/cover.jpg');
  const cut = (h) => { const a = h.indexOf('</h2>') + 5, b = h.lastIndexOf('</section>'); return [h.slice(0, a), h.slice(a, b), h.slice(b)]; };
  const parts = ch.map(cut); const tail = ch.map(() => '');
  for (let i = 1; i < 50; i++) { const at = parts[i][1].lastIndexOf('\n<p>', parts[i][1].lastIndexOf('\n<p>') - 1); if (parts[i][1].slice(at).includes('</div>') !== parts[i][1].slice(at).includes('<div')) continue; tail[i + 1] = parts[i][1].slice(at); parts[i][1] = parts[i][1].slice(0, at) + '\n'; }
  const was = ch.map((h, i) => {
    let body = parts[i][1]; if (i === 4) { const p = body.match(/<p>[\s\S]*?<\/p>/)[0]; body = body.replace(p, p + '\n' + p); }
    const out = parts[i][0] + (tail[i] + body).replace(/<p class="verse[^"]*">([\s\S]*?)<\/p>/g, '<div class="verse">$1</div>') + parts[i][2]; z.file(file(i), out); return out;
  });
  const make = (n) => { z.file('fill', 'x'.repeat(n), { compression: 'STORE' }); return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); };
  const out = await make(WAS - (await make(0)).length); if (out.length !== WAS) throw new Error('size ' + out.length);
  return { bytes: out, tail: tail.map((t) => letters(t)), was };
}

// ---- page helpers
const allBooks = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.map((b) => ({ ...b, cover: b.cover?.size, coverOrig: b.coverOrig?.size }))); }; }));
const fileSize = (p, id) => p.evaluate((id) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').get(id); q.onsuccess = () => res(q.result?.size); }; }), id);
/** Fields of a book's record set by hand (`cover`: a picture of so many bytes). */
const edit = (p, id, set, cover) => p.evaluate(([id, set, cover]) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const tx = r.result.transaction('books', 'readwrite'), st = tx.objectStore('books'), q = st.get(id); q.onsuccess = () => { const x = Object.assign(q.result, set); if (cover) x.cover = new Blob(['x'.repeat(cover)]); st.put(x); }; tx.oncomplete = () => res(); }; }), [id, set, cover]);
/** A second record of a book, file and all, under another id, with `set`. */
const again = (p, id, id2, set) => p.evaluate(([id, id2, set]) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const tx = r.result.transaction(['books', 'files'], 'readwrite'), bs = tx.objectStore('books'), fs = tx.objectStore('files'), b = bs.get(id), f = fs.get(id); b.onsuccess = () => bs.put({ ...b.result, id: id2, addedAt: b.result.addedAt + 1, ...set }); f.onsuccess = () => fs.put(f.result, id2); tx.oncomplete = () => res(); }; }), [id, id2, set]);
async function importFile(p, f) {
  const had = (await allBooks(p)).length; await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(500);
  await p.setInputFiles('.library-view input[type=file]', [f]);
  for (let i = 0; i < 80; i++) { const b = await allBooks(p); if (b.length > had) return b.sort((x, y) => y.addedAt - x.addedAt)[0]; await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s?.querySelector('.sheet-actions button, button.btn')?.click(); }); await p.waitForTimeout(250); }
  throw new Error('not imported: ' + f);
}
async function openReader(p, id) { await p.evaluate((id) => { location.hash = `#/read/${id}`; }, id); await p.waitForSelector('.reader-flow .kr-content', { timeout: 30000 }); await p.waitForTimeout(1500); }
/** Bring the block that holds `words` to the top of the page, a third of it read past. */
const goTo = async (p, words, share = 0.3) => { for (let n = 0; n < 3; n++) { await p.evaluate(([w, share]) => { const s = document.querySelector('.reader-scroll'); const e = [...document.querySelectorAll('.reader-flow :is(p, h2, h3)')].find((x) => x.textContent.replace(/[^\p{L}\p{N}]+/gu, '').includes(w)); const r = e.getBoundingClientRect(); s.scrollTop += r.top - s.getBoundingClientRect().top - 8 + share * r.height; }, [words, share]); await p.waitForTimeout(500); } await p.evaluate(() => document.querySelector('.reader-scroll').dispatchEvent(new Event('scroll'))); await p.waitForTimeout(1800); };
/** What is read at the top of the page: its words, and the chapter they are in. */
const top = (p) => p.evaluate(() => { const s = document.querySelector('.reader-scroll').getBoundingClientRect(); const e = [...document.querySelectorAll('.reader-flow :is(p, h2, h3)')].find((x) => x.getBoundingClientRect().bottom > s.top + 8); const r = e.getBoundingClientRect(); return { words: e.textContent.replace(/[^\p{L}\p{N}]+/gu, ''), share: (s.top + 8 - r.top) / r.height, chapter: e.closest('.kr-chapter').querySelector('h2').textContent }; });

(async () => {
  const ch = await theBook(); const { bytes, tail, was } = await asItWas(ch);
  const old = path.join(TMP, NAME); fs.writeFileSync(old, bytes);
  const size = fs.statSync(NEW).size;
  ok('the size the app knows its own copy by is that of the file it carries', fs.readFileSync(path.join(SRC, 'samples.ts'), 'utf8').includes(`const IS = \`\${SAMPLES[0].name}:${size}\``), size);
  // (Places as the reader keeps them: the block's number in the whole book, counted over the text of that copy.)
  const blocks = (list) => list.flatMap((h, i) => h.match(BLOCK).map((x) => [letters(x), i, /^<h/.test(x)])), wasAt = blocks(was), isAt = blocks(ch);
  const find = (list, words, chapter) => list.findIndex(([x, i]) => x === words && i === chapter); const title = (i) => letters(ch[i].match(/<h2[^>]*>[^<]+/)[0]);
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const newPage = async () => {
    const ctx = await br.newContext({ viewport: { width: 420, height: 860 }, locale: 'ar', serviceWorkers: 'block' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base); await p.evaluate(() => { localStorage.setItem('kr.lang', 'ar'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous' })); });
    await p.reload(); await p.waitForSelector('.library-view'); return p;
  };
  // (The words of the place: from the middle of a long paragraph of the ninth maqama, and of the end of the third, which stood in the fourth.)
  const inside = letters(ch[9].match(BLOCK).filter((x) => /^<p>/.test(x)).sort((a, b) => b.length - a.length)[0]), moved = tail[4];
  const third = ch[3].match(/<h2[^>]*>([^<]+)/)[1], ninth = ch[9].match(/<h2[^>]*>([^<]+)/)[1];

  // ---- the old copy opened while the new one cannot be had: read as it is
  away = true; const p = await newPage(); const b = await importFile(p, old);
  ok('the old copy is known by its size', b.size === WAS, b.size);
  await openReader(p, b.id);
  ok('the new copy not to be had: the old one opens as it is', (await fileSize(p, b.id)) === WAS && (await p.$$eval('.reader-flow p.verse', (x) => x.length)) === 0);
  await goTo(p, moved.slice(0, 40), 0); const oldTail = await top(p);
  ok('(in it the third maqama\'s end stands in the fourth\'s chapter)', oldTail.chapter !== third && moved.startsWith(oldTail.words), oldTail);
  await p.evaluate(() => document.dispatchEvent(new CustomEvent('kr:command', { detail: 'bookmark' }))); await p.waitForTimeout(600);
  await goTo(p, letters(ch[31].match(/<h2[^>]*>[^<]+<\/h2>/)[0]), 0); await p.evaluate(() => document.dispatchEvent(new CustomEvent('kr:command', { detail: 'bookmark' }))); await p.waitForTimeout(600);
  await goTo(p, inside, 0.4); const read = await top(p); ok('(read to the middle of a paragraph of the ninth)', read.words === inside && Math.abs(read.share - 0.4) < 0.1, { share: read.share, words: read.words.slice(0, 40) });
  // (A highlight as the app keeps one — its words, in the chapter they stood in —, a cover of the reader's own, and the book's words counted.)
  const saved = (await allBooks(p)).find((x) => x.id === b.id);
  ok('(two bookmarks and the place are kept)', saved.bookmarks.length === 2 && saved.progress?.block > 0, { b: saved.bookmarks.length, at: saved.progress });
  await p.evaluate(([id, words]) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const tx = r.result.transaction('books', 'readwrite'), st = tx.objectStore('books'), q = st.get(id); q.onsuccess = () => { const x = q.result; x.highlights = [{ id: 'h1', text: words, anchor: `${id}-c4`, color: 'mint', createdAt: 1 }]; x.cover = new Blob(['mine']); x.coverOrig = null; x.stats = { ...x.stats, bookWords: 1, bookChars: 1 }; st.put(x); }; tx.oncomplete = () => res(); }; }), [b.id, plain(ch[3].slice(ch[3].lastIndexOf('<p>'))).trim().split(' ').slice(0, 4).join(' ')]);

  // ---- opened again with the new one there: repaired before it is shown, the place kept
  away = false; await p.goto(base + '#/read/' + b.id); await p.reload(); await p.waitForSelector('.reader-flow .kr-content', { timeout: 30000 }); await p.waitForTimeout(2500);
  let now = (await allBooks(p)).find((x) => x.id === b.id);
  ok('opened with the new copy there: the book is the new one', now.size === size && (await fileSize(p, b.id)) === size && (await p.$$eval('.reader-flow p.verse', (x) => x.length)) > 1000, now.size);
  let at = await top(p); ok('the place: the same words, as far through them', at.words === inside && Math.abs(at.share - 0.4) < 0.12 && at.chapter === ninth, { share: at.share, ch: at.chapter, words: at.words.slice(0, 40) });
  ok('the old text\'s words are counted no more', now.stats?.bookWords !== 1 && now.stats?.bookChars !== 1, now.stats);
  ok('the highlight is shown, in its own chapter now', await p.evaluate((t) => [...document.querySelectorAll('.reader-flow mark.kr-hl')].some((m) => m.closest('.kr-chapter').querySelector('h2').textContent === t), third));
  ok('the reader\'s own cover is left, the book\'s kept behind it', now.cover === 4 && now.coverOrig > 1000, [now.cover, now.coverOrig]);
  // (Each bookmark gone to, as from the contents: the place it holds put in the reader's address.)
  for (const [k, want, chapter] of [[0, moved, third], [1, letters(ch[31].match(/<h2[^>]*>([^<]+)/)[1]), ch[31].match(/<h2[^>]*>([^<]+)/)[1]]]) {
    const loc = now.bookmarks[k].locator; const got = await p.evaluate((i) => { const e = [...document.querySelectorAll('.reader-flow :is(p, h2, h3)')][i]; return { words: e.textContent.replace(/[^\p{L}\p{N}]+/gu, ''), chapter: e.closest('.kr-chapter').querySelector('h2').textContent }; }, loc.block);
    ok(k ? 'a bookmark at a heading is at that heading' : 'the bookmark in what stood in the next chapter is in its own', want.startsWith(got.words) && got.chapter === chapter, { loc, got: { ...got, words: got.words.slice(0, 50) }, want: want.slice(0, 50) });
    ok('… and says the right chapter', loc.chapter === (k ? 31 : 3) && Number.isInteger(loc.toc), loc);
  }
  const before = asked; await p.reload(); await p.waitForSelector('.reader-flow .kr-content', { timeout: 30000 }); await p.waitForTimeout(1500);
  at = await top(p); ok('opened again: there still, and nothing is fetched any more', at.words === inside && asked === before, { asked: asked - before, words: at.words.slice(0, 40) });
  await p.context().close();

  // ---- not opened: after a start; and another book of that name left alone
  const q = await newPage(); away = true; const c = await importFile(q, old);
  const other = path.join(TMP, 'other'); fs.mkdirSync(other); { const z = await JSZip.loadAsync(bytes); z.file('fill', 'y'); fs.writeFileSync(path.join(other, NAME), await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })); }
  const d = await importFile(q, path.join(other, NAME)); away = false;
  // (The two copies shipped first, one linked from the reader's folder; and, in the sync file, another device's later place.)
  await again(q, c.id, 'first', { size: 327459 }); await again(q, c.id, 'second', { size: 315169 }); await again(q, c.id, 'linked', { source: { path: '/books/' + NAME } });
  const far = { block: find(isAt, title(37), 37) + 1, offset: 0, chapter: 37, toc: 39, pct: 0.7 };
  await edit(q, c.id, { progress: { bookId: c.id, block: 100, offset: 0, chapter: 0, toc: 4, pct: 0.1 }, progressAt: 5 });
  dav = JSON.stringify({ app: 'KurokawaReader', version: 9, updatedAt: 1, device: 'other', folders: [], tags: [], deleted: {}, books: { [`${NAME}:${size}`]: { title: c.title, progress: far, progressAt: 9, bookmarks: [], highlights: [] } } });
  await q.evaluate((url) => { location.hash = '#/'; localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', syncProvider: 'webdav', syncWebdavUrl: url, syncAuto: true })); }, base + 'dav'); await q.reload(); await q.waitForSelector('.library-view');
  for (let i = 0; i < 60 && (!davPuts || (await allBooks(q)).filter((x) => x.size === size).length < 3); i++) await q.waitForTimeout(500);
  now = await allBooks(q); const by = (id) => now.find((x) => x.id === id);
  ok('after a start: the old copy in the library is the new one', (await fileSize(q, c.id)) === size && by(c.id).size === size, now.map((x) => x.size));
  ok('… and so are the two shipped before it', by('first').size === size && by('second').size === size && (await fileSize(q, 'first')) === size && (await fileSize(q, 'second')) === size, now.map((x) => [x.id, x.size]));
  ok('a linked file is left as it is', by('linked').size === WAS && (await fileSize(q, 'linked')) === WAS, by('linked').size);
  ok('synced at that start: the later place of another device is had', davPuts > 0 && by(c.id).progress.block === far.block && by(c.id).progressAt === 9, [davPuts, by(c.id).progress]);
  ok('another book of the same name is left as it is', (await fileSize(q, d.id)) === d.size && now.find((x) => x.id === d.id).size === d.size, [d.size, now.find((x) => x.id === d.id).size]);
  await q.context().close();

  // ---- two windows at once, and a stop between the file and the record
  const loc = (id) => ({ bookId: id, block: find(wasAt, inside, 9), offset: 0.4, chapter: 0, toc: 9, pct: 0.2 }), mark = (id) => ({ id: 'm1', label: 'x', createdAt: 1, locator: { bookId: id, block: find(wasAt, title(31), 31), offset: 0, chapter: 0, toc: 32, pct: 0.6 } });
  const right = (b, block) => b.size === size && b.progress.block === block && b.bookmarks[0].locator.block === find(isAt, title(31), 31);
  const w = await newPage(); away = true; const e = await importFile(w, old); await edit(w, e.id, { progress: loc(e.id), bookmarks: [mark(e.id)] }, 70275); away = false;
  // (The new copy is given to neither before both have asked for it.)
  const held = []; await w.context().route('**/' + NAME, (r) => { held.push(r); if (held.length === 2) held.forEach((x) => void x.continue()); });
  const w2 = await w.context().newPage(); w2.on('pageerror', (x) => errors.push(x.message)); await Promise.all([w.reload(), w2.goto(base)]);
  for (let i = 0; i < 60 && (await fileSize(w, e.id)) === WAS; i++) await w.waitForTimeout(500);
  await w.waitForTimeout(2500); now = (await allBooks(w))[0];
  ok('two windows started at once: the places are moved once', held.length === 2 && right(now, find(isAt, inside, 9)), [held.length, now.size, now.progress, now.bookmarks[0].locator, find(isAt, inside, 9)]);
  ok('the first copies\' own cover is the new one\'s', now.cover > 100000 && now.coverOrig === undefined, [now.cover, now.coverOrig]);
  await w.context().close();
  const v = await newPage(); away = true; const g = await importFile(v, old); await edit(v, g.id, { progress: loc(g.id), bookmarks: [mark(g.id)] }, 4); away = false;
  // (Stopped at the second of the two writes — the file, the record that says its size —, whichever comes first: what was not finished is undone, as when the app is closed.)
  await v.addInitScript((size) => { let n = 0; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (x, k) { if (localStorage.getItem('stop') && x.size === size && ++n === 2) { window.stopped = true; this.transaction.abort(); return {}; } return put.apply(this, k === undefined ? [x] : [x, k]); }; }, size);
  await v.evaluate(() => localStorage.setItem('stop', '1')); await v.reload(); await v.waitForFunction(() => window.stopped, null, { timeout: 30000 }); await v.waitForTimeout(800); now = (await allBooks(v))[0];
  ok('stopped while it is written: the file and the record are both the old ones', now.size === WAS && (await fileSize(v, g.id)) === WAS && now.progress.block === loc(g.id).block, [now.size, now.progress]);
  await v.evaluate(() => localStorage.removeItem('stop')); await v.reload(); for (let i = 0; i < 60 && (await fileSize(v, g.id)) === WAS; i++) await v.waitForTimeout(500); now = (await allBooks(v))[0];
  ok('… and right at the next start, a cover of the reader\'s own left', right(now, find(isAt, inside, 9)) && now.cover === 4, [now.size, now.progress, now.cover]);
  await v.context().close();

  // ---- what was kept with the old copy, for a copy that has the new text: a full backup, and another device's entry
  let cloud = null;
  /** A device with one book, and the app's modules (nothing is renewed by itself there). */
  const device = async (f, set) => {
    const app = await newPage(); away = true; const b = await importFile(app, f); await edit(app, b.id, set?.(b.id) ?? {}); const m = await app.context().newPage(); m.on('pageerror', (x) => errors.push(x.message));
    await m.exposeFunction('cloudRead', () => cloud); await m.exposeFunction('cloudWrite', (t) => { cloud = t; return true; }); await m.goto(base + 'modules'); await app.close(); away = false;
    await m.evaluate(() => { localStorage.setItem('kr.visual', JSON.stringify({ syncProvider: 'folder', syncFolder: '/cloud', syncAuto: false })); window.kurokawaDesktop = { readTextFile: () => window.cloudRead(), writeTextFile: (_p, t) => window.cloudWrite(t) }; });
    await m.addScriptTag({ content: code }); return m;
  };
  const kept = (id) => ({ progress: loc(id), progressAt: Date.now() + 1000, bookmarks: [mark(id)], rating: 4, ratingAt: 5, highlights: [{ id: 'h1', text: inside.slice(0, 9), color: 'mint', createdAt: 1 }], stats: { ms: 7, words: 7, days: {}, sessionAt: 5, bookWords: 51839, bookChars: 9 } });
  /** All of it there, once, the places at the headings of the ninth and the thirty-first. */
  const came = (list) => { const b = list[0]; return list.length === 1 && b.size === size && b.rating === 4 && b.highlights.length === 1 && b.bookmarks.length === 1 && b.progress.block === find(isAt, title(9), 9) && b.progress.offset === 0 && b.progress.bookId === b.id && b.bookmarks[0].locator.block === find(isAt, title(31), 31) && b.bookmarks[0].locator.chapter === 31; };
  const counted = async (m) => (await allBooks(m))[0].stats?.bookWords;
  const A = await device(old, kept), C = await device(NEW), D = await device(NEW);
  const zip = new JSZip(); const man = await A.evaluate(() => T.B.backupManifest(true)); zip.file('kurokawa-backup.json', JSON.stringify(man)); zip.file(`books/${man.books[0].id}/${NAME}`, bytes);
  away = true;   // (the new text is had from the library's own copy, not asked for again)
  const applied = await C.evaluate((b64) => T.B.restoreBackup(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'b.zip', { type: 'application/zip' })), await zip.generateAsync({ type: 'base64' }));
  ok('a full backup made with the old copy: brought back to the new one, and no second book', applied === 1 && came(await allBooks(C)), [applied, (await allBooks(C)).map((b) => [b.size, b.rating, b.progress, b.bookmarks])]);
  away = false;
  // (Places kept with little to go by: under the entry of the notes at a maqama's end, which led to its start; with no entry; a bookmark by its words.)
  const kept1 = (x) => C.evaluate(async ([k, x]) => (await T.samples.keptBefore(k, x))?.kept, [`${NAME}:${WAS}`, x]);
  const heads = [24, 36, 40].map((i) => find(isAt, title(i), i)); const notes = []; for (const toc of [25, 38, 43]) notes.push((await kept1({ progress: { toc, block: 1, pct: 0.5 } }))?.progress.block);
  ok('a place under the entry of the notes at a maqama\'s end: at the maqama\'s heading', notes.join() === heads.join(), [notes, heads]);
  const upTo = (n) => isAt.slice(0, n).reduce((a, [x, , h]) => a + (h ? 0 : x.length), 0); const share = (upTo(find(isAt, title(31), 31)) + 900) / upTo(isAt.length);
  const none = (await kept1({ progress: { block: 1, pct: share } }))?.progress, end = (await kept1({ progress: { pct: 1 } }))?.progress;
  ok('a place with no entry: by the share read', none?.block === find(isAt, title(31), 31) && end?.chapter === 51 && end.pct === 1, [none, end]);
  const said = plain(ch[3].slice(ch[3].lastIndexOf('<p'))).trim().replace(/\s+/g, ' ').slice(0, 120), m1 = (await kept1({ bookmarks: [{ id: 'm', label: 'x', excerpt: said, createdAt: 1, locator: { toc: 4, block: 1, pct: 0.1 } }] }))?.bookmarks[0].locator;
  ok('a bookmark in what stood in the next chapter: at its words, in its own', !!m1 && m1.chapter === 3 && m1.toc === 3 && isAt[m1.block][0].includes(letters(said).slice(0, 48)), [m1, said]);
  const go = async (m) => { const r = await m.evaluate(() => T.sync.syncNow()); if (!r.ok) errors.push(`sync: ${r.error}`); return r.changed; }; const keys = () => Object.keys(JSON.parse(cloud).books).filter((k) => k.startsWith(NAME));
  /** A synced while the new copy is not to be had: it has the old one still. */
  const goOld = async () => { away = true; await go(A); away = false; };
  await goOld(); const first = keys(); await go(D);
  ok('synced from a device that has the old copy still', first[0] === `${NAME}:${WAS}` && came(await allBooks(D)) && keys().join() === `${NAME}:${size}`, [first, keys(), (await allBooks(D)).map((b) => [b.size, b.rating, b.progress, b.bookmarks])]);
  await goOld(); const more = await go(D); ok('… and again, nothing more', more === 0 && came(await allBooks(D)), more);
  // (A note written later on the device that has the old copy still.)
  await A.evaluate(async () => { const [b] = await T.db.allBooks(); await T.db.updateBook(b.id, (x) => { Object.assign(x.highlights[0], { note: 'later', noteAt: 9 }); }); }); await goOld(); await go(D);
  ok('… a note written there later comes, and stays in the file', (await allBooks(D))[0].highlights[0]?.note === 'later' && cloud.includes('"later"'), [(await allBooks(D))[0].highlights, keys()]);
  // (Being read: not renewed under its reader, by a start or by a sync. Left: at the next sync.)
  await A.evaluate((id) => { location.hash = `#/read/${id}`; }, (await allBooks(A))[0].id); await A.evaluate(() => T.samples.renewSamples()); await go(A); now = (await allBooks(A))[0];
  ok('the old copy being read is not changed under its reader', now.size === WAS && now.progress.block === loc(now.id).block, [now.size, now.progress]);
  await A.evaluate(() => { location.hash = ''; }); await go(A); await go(D); now = (await allBooks(A))[0];
  ok('… and once that one is renewed too, both share one entry, its own places kept', right(now, find(isAt, inside, 9)) && keys().join() === `${NAME}:${size}` && came(await allBooks(D)), [now.progress, keys()]);
  ok('the count of the old text\'s words does not come back', [await counted(A), await counted(C), await counted(D)].every((x) => x == null) && (await allBooks(C))[0].stats?.ms === 7, [await counted(A), await counted(C), await counted(D)]);
  for (const m of [A, C, D]) await m.context().close();

  // ---- another book's verses
  const o = await newPage(); const plainBook = new JSZip(); plainBook.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  plainBook.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  plainBook.file('c.opf', '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">v</dc:identifier><dc:title>Plain</dc:title><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>');
  plainBook.file('a.xhtml', '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>One</h1><p class="verse"><sup>1</sup> In the beginning was the <i>word</i> of the river, and it ran <b>slow</b>.</p><p class="verse"><span class="h1">one half</span> <span class="h2">and the other</span></p><p class="verse"><span class="sadr">the first line</span><span class="ajz">another line</span></p></body></html>');
  fs.writeFileSync(path.join(other, 'plain.epub'), await plainBook.generateAsync({ type: 'nodebuffer' })); const verses = await importFile(o, path.join(other, 'plain.epub')); await openReader(o, verses.id);
  const shown = await o.$$eval('.reader-flow .verse', (x) => x.map((e) => getComputedStyle(e).display)); ok('a line of the class «verse» in another book is a line; two halves stand apart', shown.join() === 'block,flex,block', shown);
  const gap = await o.$$eval('.reader-flow .verse > .sadr, .reader-flow .verse > .ajz', (x) => { const [a, b] = x.map((e) => { const r = document.createRange(); r.selectNodeContents(e.firstChild); return r.getBoundingClientRect(); }); return b.left - a.right; }); ok('halves in spans of other classes are not run together', gap > 2, gap);
  const om = await o.context().newPage(); await om.goto(base + 'modules'); await om.addScriptTag({ content: code }); const units = await om.evaluate(async (id) => T.search.unitsOf(await T.db.getBook(id)), verses.id);
  ok('… nor in the library\'s search', JSON.stringify(units).includes('the first line another line'), units);
  await o.context().close();
  ok('no errors in the page', !errors.length, errors);
  await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
