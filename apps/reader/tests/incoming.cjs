// node tests/incoming.cjs [part…]: what a file handed over from outside becomes (src/incoming.ts, src/relink.ts,
// src/formats/foreign.ts), on an imitated Android phone (as tests/openwith.cjs) and on a computer's page.
//  kinds    — what the app cannot open is refused in words and adds nothing (old Word, RTF, DjVu, an app package, an
//             empty file, a web page under a book's name); what nothing tells is asked about («Open as…») or taken as
//             the type it was opened as; texts in old encodings stay texts; a wrong extension gives way to the bytes;
//             a picture or a sound no system part can show or play is refused; a file cut short is opened, and said;
//  zip      — a ZIP of books: its books; of pictures: a comic; of neither: words, nothing added;
//  known    — the same file again (a ZIP, a nameless one, no size told, «name (1)»): the book it is; other bytes of the
//             same size, under its name or a like one: a new book; a book whose linked file is gone: mended with the file in hand, notes kept;
//  quick    — left and tapped again a second later: it opens; so after a question answered «no» or a refusal; «copy into the app» obeyed; the system's words translated;
//  several  — several shared at once: all added, the library shown, one word; those already there told; a backup among them told;
//  picture  — a picture: a page for the scanner, or a picture, asked first;
//  words    — words shared: a sheet, no request before a tap; a link to a book's file: «From a link», filled in;
//  look     — a new book says it was added, with «Don't keep»: gone once it is left, two of them too; not for a book already
//             there;
//  picker   — files picked again are left out, with «Add anyway»; a ZIP picked: its books, a question for loose texts, a
//             spoilt one named without stopping the rest;
//  missing  — a book whose file is gone: «Choose the file» gives it the one chosen, in every reader; no view left for it;
//  desk     — a computer: a file dropped over any view, several files, one that cannot be read (its message); one opened
//             while another is being read; the web app's launch;
//  tile     — a book's page on Android: «Open with another app», with the book's type.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const JSZip = require('jszip');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const SHOTS = process.env.KR_SHOTS ? path.resolve(process.env.KR_SHOTS) : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); if (!c) fails++; };
const only = process.argv.slice(2); const want = (part) => !only.length || only.includes(part);

/* ---------- files made here ---------- */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const noise = (n, head, seed = 7) => { const b = Buffer.alloc(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[i] = x >> 16; } Buffer.from(head, 'latin1').copy(b); return b; };
/** (One date for all: the same book made twice is the same bytes.) */
const DATE = new Date(2026, 0, 2);
const zipOf = async (files, stored) => { const z = new JSZip(); for (const [n, d] of files) z.file(n, d, { date: DATE, createFolders: false, ...(stored?.includes(n) ? { compression: 'STORE' } : {}) }); return z.generateAsync({ type: 'nodebuffer', compression: 'STORE' }); };
const epub = (title, words = 'The ferryman counted the lanterns.') => zipOf([['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  ['c.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="p" href="p.png" media-type="image/png"/></manifest><spine><itemref idref="a"/></spine></package>`],
  ['a.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1>${`<p>${words}</p>`.repeat(30)}</body></html>`], ['p.png', png]]);
const pdf = () => { const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>', '<</Length 41>>stream\nBT /F 18 Tf 40 300 Td (Grey lake) Tj ET   \nendstream', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']; let s = '%PDF-1.4\n'; const at = objs.map((o, i) => { const p = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }); const x = s.length; s += `xref\n0 6\n0000000000 65535 f \n${at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`; return Buffer.from(s, 'latin1'); };
const text = (tag, n = 30) => Buffer.from(Array.from({ length: n }, (_, i) => `[${tag}-${i}] The ferryman rowed the empty boat across the grey lake.`).join('\n\n'));
const cp1256 = (s) => { const d = new TextDecoder('windows-1256'); const m = new Map(); for (let i = 0; i < 256; i++) m.set(d.decode(new Uint8Array([i])), i); return Buffer.from([...s].map((c) => m.get(c) ?? 63)); };
const ARABIC = 'هذا كتاب قديم في أدب الرحلات، كتبه رجل من أهل البصرة. '.repeat(40);

/* ---------- the imitated phone ---------- */
const CAP = () => {
  window.__cap = {}; window.__docs = {}; window.__opened = {}; window.__pick = []; window.__sent = [];
  const K = { setVolumeKeys: async () => undefined, setEdgeGuard: async () => ({ ok: true }), backAck: async () => undefined, repaint: async () => undefined, setImmersive: async () => undefined,
    takeOpened: async () => { const o = window.__opened; window.__opened = {}; return o; },
    docInfo: async ({ uri }) => { const d = window.__docs[uri]; return d ? { name: d.name, size: d.nosize ? -1 : atob(d.data).length, persistable: !!d.persist } : { name: '', size: -1, persistable: false }; },
    readDocument: async ({ uri }) => { const d = window.__docs[uri]; if (!d) throw new Error('java.io.FileNotFoundException: open failed: ENOENT (No such file or directory)'); if (d.deny) throw new Error('read failed: Permission Denial: opening provider com.chat requires that you obtain access'); return { data: d.data }; },
    pickDocuments: async () => ({ files: window.__pick }), openWith: async (o) => { window.__sent.push(o); } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
    App: { addListener: (ev, fn) => { window.__cap[ev] = fn; return Promise.resolve({ remove() {} }); }, getLaunchUrl: async () => null, minimizeApp: async () => { window.__minimized = (window.__minimized || 0) + 1; } }, Kurokawa: K,
    Filesystem: { writeFile: async (o) => ({ uri: 'file:///cache/' + o.path }), appendFile: async () => undefined, mkdir: async () => undefined, rmdir: async () => undefined, getUri: async (o) => ({ uri: 'file:///cache/' + o.path }) } } };
};
const WATCH = () => { window.__toasts = []; new MutationObserver((m) => m.forEach((x) => x.addedNodes.forEach((n) => { if (n.nodeType === 1 && /\btoast\b/.test(n.className || '')) window.__toasts.push(n.textContent); }))).observe(document, { childList: true, subtree: true }); };
const books = (p) => p.evaluate(async () => { for (const d of await indexedDB.databases()) { const db = await new Promise((r, j) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); }); if (![...db.objectStoreNames].includes('books')) { db.close(); continue; } const all = await new Promise((r) => { const q = db.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result); }); db.close(); return all.map((b) => ({ id: b.id, title: b.title, file: b.fileName, size: b.size, format: b.format, source: b.source ?? null, marks: b.bookmarks?.length ?? 0 })); } return []; });
const state = (p) => p.evaluate(() => ({ hash: location.hash, opening: !!document.querySelector('.opening-file'), toasts: window.__toasts.slice(), sheet: document.querySelector('.sheet')?.innerText ?? '', rows: [...document.querySelectorAll('.sheet:last-of-type .plain-list button')].map((b) => b.innerText.trim()) }));
const until = (p, fn, arg, ms = 12000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false);
const reading = (p) => until(p, () => /^#\/read\//.test(location.hash) && !document.querySelector('.opening-file') && !!document.querySelector('.reader-view .kr-content, .reader-view canvas, .comic-stage, .audio-view'));
const settled = (p) => until(p, () => !document.querySelector('.opening-file') && (window.__toasts.length > 0 || document.querySelector('.sheet') || /^#\/read\//.test(location.hash)));
const row = (p, words) => p.evaluate((w) => { const b = [...document.querySelectorAll('.sheet .plain-list button')].find((x) => x.innerText.includes(w)); b?.click(); return !!b; }, words);
const act = (p) => p.evaluate(() => { const b = document.querySelector('.toast-action'); b?.click(); return b?.textContent ?? null; });

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  let seq = 100;
  async function phone(fn, { lang = 'en', visual = {} } = {}) {
    const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); const asked = []; p.on('request', (r) => { if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) asked.push(r.url()); });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort());
    await p.addInitScript(CAP); await p.addInitScript(WATCH); await p.goto(base);
    await p.evaluate(([lang, visual]) => { localStorage.setItem('kr.lang', lang); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never', doubleBackExit: false, ...visual })); }, [lang, visual]);
    await p.goto(base); await p.reload(); await p.waitForSelector('.library-view');
    // A file handed to the running app, back on the library first; answers the address it was given.
    const give = async (name, data, o = {}) => {
      const uri = o.uri ?? `content://com.files/item/${++seq}`;
      await p.evaluate(() => { document.querySelectorAll('.sheet [aria-label="Close"], .toast-x').forEach((e) => e.click()); if (location.hash && location.hash !== '#/') location.hash = '#/'; });
      await p.waitForSelector('.library-view'); await p.waitForTimeout(250);
      await p.evaluate(([uri, name, data, o]) => { window.__toasts.length = 0; window.__docs[uri] = { name, data, ...o }; window.__opened = { url: uri, ...(o.type ? { type: o.type } : {}) }; window.__cap.appUrlOpen({ url: uri }); }, [uri, name, data.toString('base64'), { ...o, uri: undefined }]);
      await p.waitForTimeout(150); await settled(p); await p.waitForTimeout(300); return uri;
    };
    const several = async (list, o = {}) => {
      await p.evaluate(() => { if (location.hash && location.hash !== '#/') location.hash = '#/'; }); await p.waitForTimeout(300);
      await p.evaluate(([list, o]) => { window.__toasts.length = 0; const urls = list.map(([n, d], i) => { const u = `content://com.files/many/${n}/${i}`; if (d !== null) window.__docs[u] = { name: n, data: d }; return u; }); window.__opened = { url: urls[0], urls, ...o }; window.__cap.appUrlOpen({ url: urls[0] }); }, [list.map(([n, d]) => [n, d && d.toString('base64')]), o]);
    };
    try { await fn(p, give, { asked, several }); } catch (e) { ok('the part ran to its end', false, String(e.message ?? e)); } finally { await ctx.close(); }
  }
  /** Handed over: refused in words that name the file, nothing added, «Opening…» gone. */
  const refused = async (p, give, label, name, data, re, o) => { const n = (await books(p)).length; await give(name, data, o); const s = await state(p); const m = (await books(p)).length; ok(`${label}: refused in words, nothing added`, m === n && !s.opening && !/read/.test(s.hash) && !s.sheet && s.toasts.some((x) => x.includes(name) && re.test(x)), { n, m, ...s }); };
  const opens = async (p, give, label, name, data, format, o) => { const n = (await books(p)).length; await give(name, data, o); const r = await reading(p); const b = await books(p); const id = decodeURIComponent((await state(p)).hash.split('/')[2] ?? ''); const x = b.find((y) => y.id === id); ok(`${label}: opened as ${format}`, r && b.length === n + 1 && x?.format === format, { n, m: b.length, x, ...(await state(p)) }); return x; };

  if (want('kinds')) await phone(async (p, give) => {
    await refused(p, give, 'an old Word file', 'رسالة.doc', noise(30000, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'), /old .*Word.*\.docx/);
    await refused(p, give, 'an RTF', 'memo.rtf', Buffer.from('{\\rtf1\\ansi\\ansicpg1256\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs24 Hello book\\par}'), /RTF/, { type: 'text/rtf' });
    await refused(p, give, 'a DjVu scan', 'scan.djvu', noise(40000, 'AT&TFORM\0\0\0\0DJVM'), /DjVu/);
    await refused(p, give, 'an app package', 'app.apk', await zipOf([['AndroidManifest.xml', noise(500, '\x03')], ['classes.dex', noise(500, 'dex')], ['res/icon.png', png]]), /APK/);
    await refused(p, give, 'an empty EPUB', 'empty.epub', Buffer.alloc(0), /empty/);
    await refused(p, give, 'a web page saved as a PDF', 'كتاب.pdf', Buffer.from('<!DOCTYPE html><html><head><title>Sign in</title></head><body>Sign in</body></html>'), /web page/);
    // Nothing tells the kind: asked.
    let n = (await books(p)).length; await give('blob.dat', noise(60000, '\x01\x02')); let s = await state(p);
    ok('a file nothing tells the kind of: «Open as…», nothing added before', (await books(p)).length === n && !s.opening && s.rows.length === 3 && /Text/.test(s.rows[0]) && /Audio/.test(s.rows[1]) && /Don.t add/.test(s.rows[2]), s);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'open-as.png') });
    await row(p, 'Don’t add'); await p.waitForTimeout(400); s = await state(p); ok('…«Don’t add it»: nothing added', (await books(p)).length === n && !/read/.test(s.hash), s);
    await give('blob2.dat', noise(60000, '\x01\x02', 9)); await row(p, 'Text'); const r = await reading(p); ok('…«Text»: opened as a text', r && (await books(p)).some((b) => /blob2/.test(b.file) && b.format === 'txt'), await state(p));
    await opens(p, give, 'opened «as text» in the file manager', 'blob3.dat', noise(60000, '\x01\x02', 11), 'txt', { type: 'text/plain' });
    await opens(p, give, 'an EPUB opened «as text»: the EPUB', 'novel.epub', await epub('Novel One'), 'epub', { type: 'text/plain' });
    // Pictures and sounds by their type alone.
    await refused(p, give, 'a TIFF shared as a picture', 'scan.tif', noise(9000, 'II*\0'), /TIFF/, { type: 'image/tiff' });
    await refused(p, give, 'an AMR voice note', 'voice.amr', noise(9000, '#!AMR\n'), /AMR/, { type: 'audio/amr' });
    await refused(p, give, 'a picture of a kind this system cannot show', 'photo.xyz', noise(9000, '\x01\x02'), /XYZ/, { type: 'image/x-xyz' });
    await opens(p, give, 'a sound nothing else tells the kind of', 'note.snd', noise(9000, '\x01\x02', 13), 'audio', { type: 'audio/basic' });
    // Cut short: opened all the same, and said.
    const whole = await epub('Cut Book', 'word '.repeat(300)); await opens(p, give, 'an EPUB cut short', 'cut.epub', whole.subarray(0, whole.length * 0.7 | 0), 'epub'); s = await state(p); ok('…said to be incomplete', s.toasts.some((x) => /incomplete/.test(x)), s.toasts);
    // An archive of pictures squeezed whole, its name lost.
    { const tar = (list) => Buffer.concat([...list.flatMap(([n, d]) => { const o = Buffer.alloc(512); o.write(n); o.write('0000644\0' + '0000000\0' + '0000000\0' + d.length.toString(8).padStart(11, '0') + '\0' + '00000000000\0' + '        0', 100); o.write('ustar\x0000', 257); o.write([...o].reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148); return [o, d, Buffer.alloc((512 - d.length % 512) % 512)]; }), Buffer.alloc(1024)]);
      await give('comic', require('zlib').gzipSync(tar([['1.png', png], ['2.png', png]]))); s = await state(p); await row(p, 'Pictures'); const shown = await reading(p); ok('a squeezed archive without its name: asked, with «Pictures», and opened as a comic', s.rows.length === 4 && shown && (await books(p)).some((b) => /^comic/.test(b.file) && b.format === 'cbz'), { s, now: await state(p) }); }
    // Texts stay texts.
    await opens(p, give, 'a Windows-1256 text without an extension', 'قديم', cp1256(ARABIC), 'txt');
    await opens(p, give, 'a UTF-16 text without a mark or an extension', 'utf16', Buffer.from(ARABIC + 'x', 'utf16le'), 'txt');
    await opens(p, give, 'a Shift-JIS text without an extension', 'sjis', Buffer.concat(Array(60).fill(Buffer.from([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd, 0x81, 0x42, 0x0d, 0x0a]))), 'txt');
    // A backup made when such a file was still taken as a text: restored, as it was kept.
    { const old = noise(9000, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', 21); await give('backup.zip', await zipOf([['kurokawa-backup.json', JSON.stringify({ app: 'KurokawaReader', version: 2, full: true, books: [{ id: 'g1', key: 'old.doc:9000', title: 'Old letter', fileName: 'old.doc', format: 'txt', size: 9000, bookmarks: [], highlights: [] }] })], ['books/g1/old.doc', old]]));
      await p.click('.sheet .sheet-actions .btn.primary'); await until(p, () => !document.querySelector('.sheet')); const b = (await books(p)).find((x) => x.file === 'old.doc'); ok('a backup that holds such a file: restored with it', b?.format === 'txt', b ?? await state(p)); }
    // A wrong extension.
    await opens(p, give, 'a PDF named .epub', 'wrong.epub', pdf(), 'pdf');
    await opens(p, give, 'an EPUB named .pdf', 'wrong.pdf', await epub('Second Novel'), 'epub');
    await opens(p, give, 'an EPUB named .zip', 'novel2.zip', await epub('Third Novel'), 'epub');
  });

  if (want('zip')) await phone(async (p, give) => {
    const two = await zipOf([['Vol 1.epub', await epub('Volume One')], ['Vol 2.epub', await epub('Volume Two', 'Another evening on the lake.')]]);
    await give('series.zip', two); let s = await state(p);
    ok('a ZIP of two books: asked, nothing added before', (await books(p)).length === 0 && /2/.test(s.rows[0] ?? ''), s);
    await row(p, 'inside'); await until(p, () => window.__toasts.some((x) => /Added/.test(x))); s = await state(p); let b = await books(p);
    ok('…its two books added, no empty comic, the library shown with one word', b.length === 2 && b.every((x) => x.format === 'epub') && !/read/.test(s.hash) && s.toasts.some((x) => /Added 2/.test(x)), { b, s });
    await opens(p, give, 'a ZIP of pictures', 'pics.zip', await zipOf([['1.png', png], ['2.png', png], ['read me.txt', 'hello']]), 'cbz');
    await refused(p, give, 'a ZIP with neither', 'data.zip', await zipOf([['a.bin', noise(400, 'x')], ['b.dat', noise(400, 'y')]]), /no books and no pictures/);
    await opens(p, give, 'a ZIP of one book', 'one.zip', await zipOf([['only.epub', await epub('Only One')]]), 'epub');
  });

  if (want('known')) await phone(async (p, give) => {
    const again = async (label, name, data, o) => { const first = await opens(p, give, `${label}, once`, name, data, o?.format ?? 'epub', o); const n = (await books(p)).length; await give(o?.then ?? name, data, { ...o, uri: undefined }); await reading(p); const s = await state(p); ok(`${label}, again: the same book, no copy`, (await books(p)).length === n && s.hash.includes(first?.id ?? '?') && !s.toasts.some((x) => /Added/.test(x)), { n, m: (await books(p)).length, s, first }); return first; };
    await again('a ZIP of pictures', 'pics.zip', await zipOf([['1.png', png], ['2.png', png]]), { format: 'cbz' });
    await again('an EPUB without an extension', 'book-one', await epub('Book One'));
    await again('an EPUB whose size is not told', 'ns.epub', await epub('No Size'), { nosize: 1 });
    const e = await epub('Alice'); await again('the same bytes as «alice (1).epub»', 'alice.epub', e, { then: 'alice (1).epub' });
    const other = await epub('Alice', 'The ferryman counted the willows..'); const n = (await books(p)).length; await give('alice (2).epub', other); await p.waitForTimeout(800);
    ok('other bytes of the same size and a like name: a book of its own', other.length === e.length && (await books(p)).length === n + 1, { n, m: (await books(p)).length, s: await state(p) });
    await give('notes.txt', Buffer.from('The meeting is on 12 May.\n\nBring the map.')); await reading(p); const n1 = (await books(p)).length; await give('notes.txt', Buffer.from('The meeting is on 19 May.\n\nBring the map.')); await reading(p);
    ok('a text corrected, its name and size the same: the new words, a book of its own', (await books(p)).length === n1 + 1 && await until(p, () => /19\sMay/.test(document.querySelector('.kr-content')?.innerText ?? ''), null, 4000), { n1, m: (await books(p)).length, s: await state(p) });
    // A linked book whose file has moved.
    const m = await epub('Moved Book'); const uri = await give('moved.epub', m, { persist: 1 }); await reading(p); let b = (await books(p)).find((x) => x.file === 'moved.epub');
    ok('a file that may be read again: linked', b?.source?.uri === uri, b);
    await p.evaluate((u) => { delete window.__docs[u]; }, uri); const n2 = (await books(p)).length; const now = await give('moved.epub', m, { persist: 1 }); const r = await reading(p); const c = (await books(p)).find((x) => x.id === b.id);
    ok('its file moved, handed over from the new place: the same book, its link mended', r && (await books(p)).length === n2 && c?.source?.uri === now && (await state(p)).hash.includes(b.id), { c, s: await state(p) });
    await p.evaluate((u) => { delete window.__docs[u]; }, now); await give('moved.epub', m); await reading(p); const d = (await books(p)).find((x) => x.id === b.id);
    ok('…and from an app that lets it be read once: kept in the app', (await books(p)).length === n2 && !d?.source, d);
  });

  if (want('quick')) { await phone(async (p, give) => {
    const uri = await give('note.txt', text('A')); await reading(p);
    await p.evaluate(() => window.__cap.backButton({ canGoBack: true })); await p.waitForTimeout(900);
    await p.evaluate((u) => window.__cap.appUrlOpen({ url: u }), uri); const r = await reading(p);
    ok('left, and tapped again a second later: the book is open', r, await state(p));
    for (const [what, name, data, end] of [['«Don’t add it»', 'blob.dat', noise(60000, '\x01\x02'), () => row(p, 'Don’t add')], ['a refusal', 'memo.rtf', Buffer.from('{\\rtf1 Hello}'), () => undefined]]) {
      const u = await give(name, data); await end(); await p.waitForTimeout(900); await p.evaluate((u) => { window.__toasts.length = 0; window.__opened = { url: u }; window.__cap.appUrlOpen({ url: u }); }, u); await p.waitForTimeout(1200); const s = await state(p);
      ok(`tapped again after ${what}: answered again`, s.rows.length > 0 || s.toasts.length > 0, s);
    }
    await give('kept.epub', await epub('Kept'), { persist: 1 }); await reading(p); const b = (await books(p)).find((x) => x.file === 'kept.epub');
    ok('«copy into the app» in the settings: not linked', !!b && !b.source, b);
  }, { visual: { importMode: 'copy' } });
  await phone(async (p, give) => {
    await give('wa.epub', await epub('Denied'), { deny: 1 }); const s = await state(p);
    ok('the other app\'s permission over, in Arabic: no word of the system\'s', !s.opening && s.toasts.length > 0 && s.toasts.every((x) => !/[A-Za-z]/.test(x.replace('wa.epub', ''))), s);
  }, { lang: 'ar' }); }

  if (want('several')) await phone(async (p, give, { several }) => {
    await give('one.epub', await epub('One')); await reading(p);
    await several([['one.epub', await epub('One')], ['two.epub', await epub('Two')], ['three.txt', text('C')], ['old.doc', noise(9000, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')], ['gone.pdf', null]]);
    await until(p, () => window.__toasts.some((x) => /Added 2/.test(x))); await p.waitForTimeout(400); const s = await state(p); const b = await books(p);
    ok('five shared at once: the new ones added, the library shown', b.length === 3 && !/read/.test(s.hash) && !s.opening, { b, s });
    ok('…one word: 2 added, 1 there already, the two that failed by name', s.toasts.some((x) => /Added 2/.test(x) && /Already in the library: 1/.test(x) && /old\.doc/.test(x) && /gone|no longer/.test(x)), s.toasts);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'several.png') });
    const man = JSON.stringify({ app: 'KurokawaReader', version: 2, full: true, books: [] });
    await several([['kurokawa-backup-2026.json', Buffer.from(man)], ['four.txt', text('D')], ['full.zip', await zipOf([['kurokawa-backup.json', man], ['books/g1/old.epub', await epub('Inside Backup')]])]]);
    await until(p, () => window.__toasts.some((x) => /Added \d/.test(x))); await p.waitForTimeout(300); { const s = await state(p); const now = await books(p); ok('backups among them: not added, said by name', now.length === b.length + 1 && s.toasts.some((x) => /Added 1/.test(x) && /2026\.json/.test(x) && /full\.zip/.test(x) && /backup of/.test(x)), { now, t: s.toasts }); }
    { const n = (await books(p)).length, pages = await zipOf([...Array.from({ length: 5 }, (_, i) => [`t/docs/page${i}.html`, `<html><body><p>Leaf ${i} of the manual</p></body></html>`]), ['t/README.md', '# Tool']]);
      await several([['six.epub', await epub('Six')], ['tool.zip', pages], ['vols.zip', await zipOf([['v1.epub', await epub('Vol 1')], ['v2.epub', await epub('Vol 2')]])]]);
      await until(p, () => window.__toasts.some((x) => /Added \d/.test(x))); await p.waitForTimeout(400); const s = await state(p); const now = (await books(p)).length;
      ok('a ZIP of loose pages among them: asked with its count, the others added (a ZIP of books too)', now === n + 3 && s.toasts.some((x) => /Added 3/.test(x)) && /5/.test(s.rows[0] ?? '') && s.rows.length === 2, { n, now, ...s });
      // (Another such ZIP before the answer: its question stands above the first one's, which is still there after it.)
      await several([['seven.txt', text('G')], ['other.zip', await zipOf(Array.from({ length: 3 }, (_, i) => [`m/leaf${i}.html`, `<html><body><p>Leaf ${i} of another manual</p></body></html>`]))]]); await until(p, () => window.__toasts.some((x) => /Added 1/.test(x))); await p.waitForTimeout(400);
      const asks = () => p.evaluate(() => [...document.querySelectorAll('.sheet.open-as')].map((s) => s.querySelector('.src').textContent + ' ' + s.querySelector('li').textContent)); const both = await asks();
      ok('… another before the answer: asked too, above the first', both.length === 2 && /tool\.zip.*5/.test(both[0]) && /other\.zip.*3/.test(both[1]), both);
      const yes = () => p.evaluate(() => { const s = document.querySelectorAll('.sheet.open-as'); s[s.length - 1].querySelector('li button').click(); });
      await yes(); ok('…«Add what is inside»: the upper one\'s added, the first asks still', await until(p, () => window.__toasts.some((x) => /Added 3/.test(x)), null, 6000) && (await books(p)).length === n + 7 && (await asks()).length === 1, [await asks(), await state(p)]);
      await yes(); ok('… and the first one\'s added', await until(p, () => window.__toasts.some((x) => /Added 5/.test(x)), null, 6000) && (await books(p)).length === n + 12, await state(p));
      await p.evaluate(() => { document.querySelectorAll('.sheet [aria-label="Close"]').forEach((e) => e.click()); }); }
    await several([['a.png', png], ['b.png', png]], { type: 'image/png' }); const sc = await until(p, () => document.querySelectorAll('.scan-sheet .page-tile').length === 2);
    ok('two pictures shared: the scanner, with both', sc && (await books(p)).length === 16, await state(p));
  });

  // A cold start with two shared, the shell slow to answer: told of the first (appUrlOpen, which Capacitor keeps for a
  // listener) before the list has come, the page still opens both.
  if (want('several')) await phone(async (p) => {
    await p.addInitScript(([docs, urls]) => {
      Object.assign(window.__docs, docs); let chain = new Promise((r) => setTimeout(r, 1300)); let list = { url: urls[0], urls, type: 'application/octet-stream' };
      const P = window.Capacitor.Plugins; P.Kurokawa.takeOpened = () => { chain = chain.then(() => { const o = list; list = {}; return o; }); return chain; };
      const add = P.App.addListener; P.App.addListener = (ev, fn) => { if (ev === 'appUrlOpen') setTimeout(() => fn({ url: urls[0] }), 60); return add(ev, fn); };
    }, [{ 'content://com.files/cold/1': { name: 'cold1.txt', data: text('J').toString('base64') }, 'content://com.files/cold/2': { name: 'cold2.txt', data: text('K').toString('base64') } }, ['content://com.files/cold/1', 'content://com.files/cold/2']]);
    await p.reload(); await until(p, () => window.__toasts.some((x) => /Added/.test(x))); await p.waitForTimeout(500);
    ok('two shared at a cold start, the shell slow: both added', (await books(p)).length === 2 && !/read/.test((await state(p)).hash), { b: await books(p), s: await state(p) });
  });

  if (want('picture')) await phone(async (p, give) => {
    await give('IMG_1.png', png); let s = await state(p);
    ok('a picture handed over: asked, nothing added before', (await books(p)).length === 0 && s.rows.length === 3 && /Scan/.test(s.rows[0]), s);
    await row(p, 'Scan'); ok('…«Scan as pages»: the scanner with the picture', await until(p, () => document.querySelectorAll('.scan-sheet .page-tile').length === 1), await state(p));
    await p.evaluate(() => document.querySelectorAll('.sheet').forEach((x) => x.__close?.()));
    await give('IMG_2.png', png); await row(p, 'Open the picture'); const r = await reading(p); ok('…«Open the picture»: a picture', r && (await books(p))[0]?.format === 'image', await state(p));
  });

  if (want('words')) await phone(async (p, give, { asked }) => {
    const share = async (w) => { await p.evaluate((w) => { document.querySelectorAll('.sheet').forEach((x) => x.__close?.()); location.hash = '#/'; window.__cap.appUrlOpen({ url: 'kurokawareader://open?shared=' + encodeURIComponent(w) }); }, w); await p.waitForTimeout(1200); };
    await share('العلم في الصغر كالنقش على الحجر'); let s = await state(p);
    ok('words shared: a sheet with them, five things to do, no request made', s.rows.length === 5 && (s.hash === '#/' || s.hash === '') && asked.length === 0 && await p.evaluate(() => document.querySelector('.shared-words textarea')?.value === 'العلم في الصغر كالنقش على الحجر'), { s, asked });
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'words.png') });
    await row(p, 'Search in books'); ok('…«Search in books»: the search across the library, with the words', await until(p, () => [...document.querySelectorAll('.sheet input')].some((i) => i.value.includes('العلم في الصغر'))) && asked.length === 0, { s: await state(p), asked });
    await p.evaluate(() => { document.querySelectorAll('.sheet').forEach((x) => x.__close?.()); location.hash = '#/settings'; }); await p.waitForTimeout(500);
    await p.evaluate(() => window.__cap.appUrlOpen({ url: 'kurokawareader://open?shared=' + encodeURIComponent('lantern') })); await until(p, () => !!document.querySelector('.shared-words')); await row(p, 'Search in books');
    ok('…from another view: the library, its search open', await until(p, () => !!document.querySelector('.library-view') && [...document.querySelectorAll('.sheet input')].some((i) => i.value === 'lantern')), await state(p));
    await share('A novel https://example.org/files/novel.epub'); ok('a link to a book\'s file: «From a link», filled in, nothing fetched', await p.evaluate(() => document.querySelector('.from-link input')?.value === 'https://example.org/files/novel.epub') && !asked.some((u) => /example\.org|archive\.org/.test(u)), { s: await state(p), asked });
    ok('…with a way to the page itself', await p.evaluate(() => [...document.querySelectorAll('.from-link .sheet-actions button')].map((b) => b.textContent.trim()).join('|')) === 'Open the site|Download');
    await share('https://example.org/opds/all.atom'); ok('a catalogue\'s feed: the catalogues', (await state(p)).hash.startsWith('#/catalog?u='), await state(p));
  });

  if (want('look')) await phone(async (p, give) => {
    const f = text('L'); const uri = await give('invoice.txt', f); await reading(p); let s = await state(p);
    ok('a new book: said to be added, with a way out', s.toasts.some((x) => /Added to the library/.test(x) && /Don.t keep/.test(x)), s.toasts);
    await p.waitForTimeout(300); await act(p); await p.waitForTimeout(300); ok('…«Don’t keep»: still open to read', (await books(p)).length === 1 && /read/.test((await state(p)).hash));
    await p.evaluate(() => window.__cap.backButton({ canGoBack: true })); await until(p, () => !!window.__minimized, null, 5000);
    ok('…left: gone from the library, before the app steps aside', (await books(p)).length === 0 && await p.evaluate(() => window.__minimized === 1), await books(p));
    await p.waitForTimeout(500); ok('…and not written back by the closing reader', (await books(p)).length === 0 && !(await p.$('.book-card:not(.folder-card)')));
    // Two of them, the second opened over the first.
    for (const name of ['a.txt', 'b.txt']) { const at = `content://com.files/two/${name}`; await p.evaluate(([at, name, data]) => { document.querySelectorAll('.toast').forEach((x) => x.remove()); window.__docs[at] = { name, data }; window.__opened = { url: at }; window.__cap.appUrlOpen({ url: at }); }, [at, name, text(name).toString('base64')]); await until(p, () => /keep/.test(document.querySelector('.toast-action')?.textContent ?? '')); await act(p); await p.waitForTimeout(400); }
    const two = (await books(p)).length; await p.evaluate(() => window.__cap.backButton({ canGoBack: true })); await p.waitForTimeout(1500); ok('two opened one over the other, neither to be kept: both gone', two === 2 && (await books(p)).length === 0, await books(p));
    await give('invoice.txt', f); await reading(p); await give('invoice.txt', f); await reading(p); s = await state(p);
    ok('a book already there: nothing said', (await books(p)).length === 1 && !s.toasts.length, s);
  });

  if (want('picker')) await phone(async (p, give) => {
    const a = await epub('Picked A'), c = await epub('Picked C');
    const pick = async (list) => { await p.evaluate((list) => { window.__toasts.length = 0; window.__pick = list.map(([name, data], i) => { const uri = `content://picker/${name}/${i}/${Math.random()}`; window.__docs[uri] = { name, data }; return { uri, name, size: atob(data).length }; }); }, list.map(([n, d]) => [n, d.toString('base64')]));
      await p.evaluate(() => { const b = document.querySelector('.fab'); if (b && !b.hidden) b.click(); else document.querySelector('.library-view .topbar button[data-icon="import"], .library-view .topbar .icon-btn')?.click(); }); await p.waitForSelector('.sheet .plain-list button'); await p.click('.sheet .plain-list button >> nth=0');
      await p.waitForTimeout(700); await p.evaluate(() => { const s = document.querySelector('.sheet'); const b = s && [...s.querySelectorAll('.sheet-actions button')].pop(); b?.click(); }); await until(p, () => (window.__toasts.some((x) => /Added \d|Already|Could not/.test(x)) || document.querySelector('.open-as')), null, 6000); await p.waitForTimeout(300); };
    await pick([['a.epub', a]]); ok('picked: added', (await books(p)).length === 1, await state(p));
    await pick([['a (1).epub', a], ['c.epub', c]]); let s = await state(p);
    ok('picked again beside a new one: one added, one there already, with «Add anyway»', (await books(p)).length === 2 && s.toasts.some((x) => /Added 1/.test(x) && /Already in the library: 1/.test(x) && /Add anyway/.test(x)), s);
    await act(p); ok('…«Add anyway»: added', await until(p, () => window.__toasts.filter((x) => /Added 1/.test(x)).length === 2) && (await books(p)).length === 3, await state(p));
    // ZIPs. One remembered by its name, its one book added again; one spoilt inside, beside a good book; loose texts.
    const one = await zipOf([['only.epub', await epub('Only One')]]); await give('one.zip', one); await reading(p); let n = (await books(p)).length;
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(400);
    await pick([['one.zip', one]]); await act(p); ok('a ZIP of one book already there, «Add anyway»: added', await until(p, () => window.__toasts.some((x) => /Added 1/.test(x)), null, 5000) && (await books(p)).length === n + 1, await state(p));
    const vols = await zipOf([['v1.epub', await epub('Vol 1')], ['v2.epub', await epub('Vol 2')], ['README.txt', 'from the site']]); n = (await books(p)).length;
    await pick([['vols.zip', vols]]); ok('a ZIP of books: its books, without a question', (await books(p)).length === n + 2 && !(await state(p)).rows.length, { b: await books(p), s: await state(p) });
    await pick([['vols.zip', vols]]); s = await state(p); ok('…picked again: there already', (await books(p)).length === n + 2 && s.toasts.some((x) => /Already in the library: 2/.test(x)), s);
    const bad = await (async () => { const z = new JSZip(); z.file('v1.txt', text('V').toString()); z.file('v2.txt', text('W').toString()); const b = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); const at = b.indexOf('v1.txt') + 6; for (let i = at; i < at + 60; i++) b[i] = 0xff; return b; })(); n = (await books(p)).length;
    await pick([['spoilt.zip', bad], ['good.epub', await epub('Good One')]]); s = await state(p); let now = (await books(p)).map((b) => b.file);
    ok('a spoilt ZIP beside a good book: the good one added, what is spoilt named', now.includes('good.epub') && now.includes('v2.txt') && now.length === n + 2 && s.toasts.some((x) => /Added 2/.test(x) && /v1\.txt/.test(x) && /damaged/.test(x)), { now, t: s.toasts });
    n = now.length; await pick([['tool-main.zip', await zipOf([['t/README.md', '# Tool'], ['t/LICENSE.txt', 'MIT'], ['t/app.js', 'x'], ...Array.from({ length: 5 }, (_, i) => [`t/docs/page${i}.html`, `<html><body><p>Page ${i} of the manual</p></body></html>`])])]]); s = await state(p);
    ok('a ZIP of loose pages: asked with their count, nothing added before', (await books(p)).length === n && /5/.test(s.rows[0] ?? '') && s.rows.length === 2, s);
    await row(p, 'inside'); ok('…«Add what is inside»: added', await until(p, () => window.__toasts.some((x) => /Added 5/.test(x))) && (await books(p)).length === n + 5, await state(p));
    await p.evaluate(() => { location.hash = '#/'; }); await pick([['kurokawa-full.zip', await zipOf([['kurokawa-backup.json', JSON.stringify({ app: 'KurokawaReader', version: 2, full: true, books: [] })], ['books/g/old.epub', await epub('In A Backup')]])]]);
    ok('a backup picked: offered to be restored, not emptied into the library', (await books(p)).length === n + 5 && await until(p, () => /Restore/.test(document.querySelector('.sheet .sheet-actions')?.textContent ?? ''), null, 4000), await state(p));
  });

  if (want('missing')) await phone(async (p, give) => {
    const e = await epub('Lost Book'); const uri = await give('lost.epub', e, { persist: 1 }); await reading(p); const b = (await books(p))[0];
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(400); await p.reload(); await p.waitForSelector('.library-view');
    await p.evaluate((id) => { location.hash = `#/read/${id}`; }, b.id); const shown = await until(p, () => !!document.querySelector('.find-file-btn'));
    ok('a book whose file is gone: said in the reader, with «Choose the file»', shown, await state(p));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'missing.png') });
    // (The phone keeps the document where it was chosen from: the imitated one is made again once the page is.)
    await p.addInitScript((d) => { window.__docs['content://picker/new'] = { name: 'lost.epub', data: d }; }, e.toString('base64'));
    await p.evaluate((d) => { window.__docs['content://picker/new'] = { name: 'lost.epub', data: d }; window.__pick = [{ uri: 'content://picker/new', name: 'lost.epub', size: atob(d).length }]; document.querySelector('.find-file-btn').click(); }, e.toString('base64'));
    const r = await until(p, () => !!document.querySelector('.reader-view .kr-content h1')); const c = (await books(p))[0];
    ok('…chosen: it is that book\'s file, and the book opens', r && c.id === b.id && c.source?.uri === 'content://picker/new' && (await books(p)).length === 1, { c, uri, s: await state(p) });
  });
  // The other readers say it in the library, with the same way out.
  if (want('missing')) for (const [name, data, seen] of [['lost.pdf', pdf(), '.reader-view canvas'], ['lost.cbz', await zipOf([['1.png', png], ['2.png', png]]), '.comic-stage'], ['lost.mp3', noise(9000, 'ID3\x03\0\0\0\0\0\0'), '.audio-view, .audio-player, audio'], ['lost.apkg', await zipOf([['collection.anki2', noise(3000, 'x')]]), '.anki-main']]) await phone(async (p, give) => {
    await give(name, data, { persist: 1 }); const b = (await books(p))[0]; await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(400); await p.reload(); await p.waitForSelector('.library-view');
    await p.evaluate((id) => { location.hash = `#/read/${id}`; }, b.id); const said = await until(p, () => /Choose the file/.test(document.querySelector('.toast-action')?.textContent ?? '')); await p.waitForTimeout(500); const back = (await state(p)).hash;
    await p.evaluate(([name, d]) => { window.__docs['content://picker/new'] = { name, data: d }; window.__pick = [{ uri: 'content://picker/new', name, size: atob(d).length }]; }, [name, data.toString('base64')]); await act(p);
    const r = await until(p, ([id, seen]) => location.hash === `#/read/${id}` && !!document.querySelector(seen), [b.id, seen]); ok(`${name} gone: said in the library, chosen again, open`, said && back === '#/' && r && (await books(p))[0].source?.uri === 'content://picker/new', { said, back, r, s: await state(p), b: await books(p) });
  });
  // (As the real shell plays a linked sound: from where it is.)
  if (want('missing')) await phone(async (p, give) => {
    await p.addInitScript(() => { window.Capacitor.convertFileSrc = (u) => `/gone/${encodeURIComponent(u)}`; }); await p.route('**/gone/**', (r) => r.fulfill({ status: 404, body: '' }));
    await give('far.mp3', noise(9000, 'ID3\x03\0\0\0\0\0\0'), { persist: 1 }); const b = (await books(p))[0]; await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(400); await p.reload(); await p.waitForSelector('.library-view');
    await p.evaluate((id) => { location.hash = `#/read/${id}`; }, b.id); ok('a sound played from where it was, gone: the same way out', await until(p, () => location.hash === '#/' && /Choose the file/.test(document.querySelector('.toast-action')?.textContent ?? '')), await state(p));
  });
  if (want('missing')) await phone(async (p, give) => {
    for (const [name, data] of [['away.pdf', pdf()], ['away.cbz', await zipOf([['1.png', png], ['2.png', png]])]]) {
      await give(name, data, { persist: 1 }); await reading(p); const b = (await books(p)).find((x) => x.file === name); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(500);
      // (The part that says it comes slowly.)
      const slow = async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue().catch(() => undefined); }; await p.route(/relink-.*\.js/, slow);
      await p.reload(); await p.waitForSelector('.library-view'); await p.evaluate((id) => { location.hash = `#/read/${id}`; }, b.id); await p.waitForTimeout(800); await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForTimeout(2500);
      const s = await state(p); ok(`${name} gone, another view opened meanwhile: it stays`, s.hash === '#/settings' && s.toasts.some((x) => /Choose the file/.test(x)), s); await p.unroute(/relink-.*\.js/, slow);
    }
  });

  if (want('tile')) await phone(async (p, give) => {
    await give('share.epub', await epub('Shared Out')); await reading(p); const id = (await books(p))[0].id;
    await p.evaluate((id) => { location.hash = `#/book/${id}`; }, id); await p.waitForSelector('.book-tiles'); await p.waitForTimeout(300);
    await p.evaluate(() => [...document.querySelectorAll('.book-tiles button')].find((b) => /Open with another app/.test(b.textContent))?.click()); await until(p, () => window.__sent.length > 0, null, 4000);
    const sent = await p.evaluate(() => window.__sent); ok('a book\'s page: «Open with another app», with the EPUB\'s type', sent[0]?.mime === 'application/epub+zip' && /share\.epub/.test(decodeURIComponent(sent[0]?.uri ?? '')), sent);
  });

  if (want('desk')) {
    const ctx = await br.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort());
    await p.addInitScript(WATCH);
    await p.addInitScript(() => { window.kurokawaDesktop = { platform: 'win32', onOpenFile: (cb) => { window.__file = cb; } }; });
    await p.goto(base); await p.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never' })); }); await p.reload(); await p.waitForSelector('.library-view');
    const hand = (list) => p.evaluate((list) => { window.__toasts.length = 0; list.forEach(([name, data, o], i) => { const b = data === null ? null : Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer; window.__file({ name, path: `C:/Books/${name}`, ...(b ? { data: b } : { error: 'The system cannot find the file specified. (os error 2)' }), ...(i < list.length - 1 ? { more: true } : {}), ...o }); }); }, list.map(([n, d, o]) => [n, d && d.toString('base64'), o]));
    await hand([['first.txt', text('F')]]); ok('a computer, one file: opened', await reading(p), await state(p)); const id = (await books(p))[0].id; await p.waitForTimeout(1400);
    await hand([['first.txt', text('F')]]); await p.waitForTimeout(1500); ok('…again: the same book, no copy', (await books(p)).length === 1 && (await state(p)).hash.includes(id), await state(p));
    await hand([['v1.txt', text('G')], ['v2.txt', text('H')], ['gone.epub', null]]); await until(p, () => window.__toasts.some((x) => /Added 2/.test(x)));
    let n0 = 0; let s = await state(p); ok('three at once, one unreadable: the library, 2 added, the third by name', (await books(p)).length === 3 && !/read/.test(s.hash) && s.toasts.some((x) => /Added 2/.test(x) && /gone\.epub/.test(x)), s);
    await p.waitForTimeout(300); await hand([['gone.epub', null]]); await until(p, () => window.__toasts.length > 0); s = await state(p); ok('one that cannot be read: a message with its name', s.toasts.some((x) => /gone\.epub/.test(x) && /no longer/.test(x)), s); await p.waitForTimeout(1400);
    // Kinds the shell does not list: looked into by the page; a big one comes without its bytes.
    n0 = (await books(p)).length; await hand([['رسالة.doc', noise(30000, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')]]); await until(p, () => window.__toasts.length > 0); s = await state(p); const one = s.toasts.some((x) => /رسالة\.doc/.test(x) && /old .*Word/.test(x)); await p.waitForTimeout(1400);
    await hand([['film.mkv', null, { error: undefined }]]); await until(p, () => window.__toasts.length > 0); s = await state(p); ok('a kind the app does not open: said, nothing added', one && s.toasts.some((x) => /film\.mkv/.test(x) && /this kind of file/.test(x)) && (await books(p)).length === n0, s); await p.waitForTimeout(1400);
    await hand([['page.pdf (1)', pdf()]]); ok('a PDF whose name lost its extension: opened', await reading(p) && (await books(p)).some((b) => b.format === 'pdf'), await state(p)); await p.waitForTimeout(1400);
    // A corrected text; a second file while the first is still being read (its reads slowed).
    const lib = async () => { await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(1400); };
    await lib(); await hand([['notes.txt', Buffer.from('The meeting is on 12 May.\n\nBring the map.')]]); await reading(p); await lib(); await hand([['notes.txt', Buffer.from('The meeting is on 19 May.\n\nBring the map.')]]);
    ok('a text corrected, its name and size the same: the new words shown', await until(p, () => /19\sMay/.test(document.querySelector('.kr-content')?.innerText ?? ''), null, 5000), await state(p)); await lib();
    await p.evaluate(() => { const ab = Blob.prototype.arrayBuffer; window.__slow = true; Blob.prototype.arrayBuffer = async function () { if (window.__slow) await new Promise((r) => setTimeout(r, 900)); return ab.call(this); }; });
    await hand([['A.epub', await epub('AAA')]]); await p.waitForTimeout(2000); const early = (await state(p)).hash; await hand([['B.epub', await epub('BBB')]]); await p.waitForTimeout(1000); await p.evaluate(() => { window.__slow = false; });
    ok('a second file while the first is still being read: it opens after it', !/read/.test(early) && await until(p, () => /^#\/read\//.test(location.hash) && /BBB/.test(document.querySelector('.reader-view .topbar .title')?.textContent ?? '')), { early, s: await state(p), b: (await books(p)).map((x) => x.title) }); await lib();
    // Real drops, through the browser's own drag.
    const cdp = await ctx.newCDPSession(p); const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'kr-drop-'));
    const drop = async (names) => { const files = names.map((n) => { const f = path.join(dir, n); fs.writeFileSync(f, text(n[0].toUpperCase(), 31 + n.charCodeAt(0) % 7)); return f; }); const data = { items: [], files, dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data }); await p.waitForTimeout(1500); };
    let n = (await books(p)).length; await p.evaluate((id) => { location.hash = `#/read/${id}`; }, id); await reading(p); await drop(['kite.txt']);
    ok('a file dropped over an open book: added and opened, no other page', (await books(p)).length === n + 1 && ctx.pages().length === 1 && !(await state(p)).hash.includes(id), { m: (await books(p)).length, n, pages: ctx.pages().length, s: await state(p) });
    n = (await books(p)).length; await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForTimeout(600); await drop(['moon.txt', 'pear.txt']);
    ok('two dropped over the settings: both added, the library shown', await until(p, () => window.__toasts.some((x) => /Added 2/.test(x))) && (await books(p)).length === n + 2 && ctx.pages().length === 1, { n, m: (await books(p)).length, s: await state(p) });
    n = (await books(p)).length; await drop(['star.txt']); ok('dropped on the library: added, once', (await books(p)).length === n + 1, { n, m: (await books(p)).length });
    // With a sheet open: nothing is taken, and the browser does not open the file in the app's place.
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForTimeout(600); n = (await books(p)).length; await p.evaluate(() => { const s = document.createElement('div'); s.className = 'sheet'; document.body.append(s); }); await drop(['leaf.txt']);
    ok('dropped while a sheet is open: nothing happens', (await books(p)).length === n && (await state(p)).hash === '#/settings' && p.url().startsWith(base), await state(p));
    fs.rmSync(dir, { recursive: true, force: true }); await ctx.close();
    // The installed web app, opened with files.
    const web = await br.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: 'block' }); const q = await web.newPage(); q.on('pageerror', (e) => errors.push(e.message)); await web.route((u) => !u.href.startsWith(base), (r) => r.abort()); await q.addInitScript(WATCH);
    await q.addInitScript(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never' })); Object.defineProperty(window, 'launchQueue', { value: { setConsumer: (fn) => { window.__launch = (list) => fn({ files: list.map(([name, body]) => ({ getFile: async () => new File([body], name, { type: 'text/plain' }) })) }); } } }); });
    await q.goto(base); await q.waitForSelector('.library-view'); await q.evaluate((d) => window.__launch([['web.txt', d]]), text('W').toString()); ok('the web app opened with a file: it is read', await reading(q) && (await books(q)).length === 1, await state(q));
    await q.evaluate((l) => window.__launch(l), [['x.txt', text('X').toString()], ['y.txt', text('Y').toString()]]); ok('…with two: both added, the library shown', await until(q, () => window.__toasts.some((x) => /Added 2/.test(x))) && (await books(q)).length === 3 && !/read/.test((await state(q)).hash), await state(q)); await web.close();
  }

  ok('no page errors', errors.length === 0, errors); await br.close(); server.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
