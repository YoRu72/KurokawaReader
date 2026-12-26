// node tests/uishared.cjs: what every screen shares, so that a fault put right on one does not come back on another.
//  1. In the source: no question, no field and no list of the browser's own (confirm, prompt, <select>); no date in the
//     device's language instead of the interface's; no name of another reading app among the strings.
//  2. A phone: whatever a control looks like, what answers a finger is 48 px high (the library, a sheet, Settings).
//  3. A question's sheet: its buttons as wide as each other on one line; stacked, the answer above «Cancel».
//  4. Arabic: an empty field asks in the interface's direction; a name in Latin letters starts where its row starts and
//     has room between its words; a row's name in Settings is not in small capitals.
// The books are made here; nothing is fetched.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist'); const SRC = path.resolve(__dirname, '../src');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); if (!c) fails++; };

const files = fs.readdirSync(SRC, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));
const find = (re, skip = () => false) => files.flatMap((f) => (skip(f) ? [] : fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').flatMap((l, i) => (!/^\s*(\/\/|\/?\*)/.test(l) && re.test(l) ? [`${f}:${i + 1}`] : []))));
const none = (name, hits) => ok(name, !hits.length, hits);
none('the source asks nothing in a box of the browser (confirm, prompt, alert)', find(/(^|[^.\w])(window\.)?(confirm|prompt|alert)\((?!\):)/));
none('no list of the browser (<select>)', find(/h\('select'/));
none('no date or time in the device\'s language', find(/toLocale(Date|Time)String\((\)|undefined|\[\])/));
none('a name does not lend its direction to a count beside it', find(/dir: 'auto' \}, [\w.()]+, h\('(span|small|b)', \{.{0,90}\}, (` ·|formatPercent|localDigits)/));
none('a number with its sign is written by signed()', find(/`\+\$\{(localDigits|v)\b/));
none('what folds open has the app\'s arrow (.fold), not the browser\'s triangle', find(/h\('details', (null|\{ class: '(?!fold\b|ls-group))/));
none('«Cancel» in a sheet\'s foot is a plain button everywhere', find(/class: 'btn (text|tonal)[^']*'(?:(?!class:).)*\}, (icon\('\w+'\), )?t\('cancel'\)/, (f) => /theme[\\/]editor|librarysearch/.test(f)));
none('Arabic: page numbers to type stand as they are typed (1-3, not 3-1)', find(/^(?!.*\u2066).*\d-(\d|[)،])/, (f) => !/^i18n[\\/]ar/.test(f)));
{ // What a search found, with the words around it: «…» only where something was left out, never half a word.
  const { wordsAround } = (() => { const m = { exports: {} }; new Function('module', 'exports', 'require', require('esbuild').transformSync(fs.readFileSync(path.join(SRC, 'formats/types.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code)(m, m.exports, require); return m.exports; })();
  const all = wordsAround('He lit the ', ' and slept.'), cut = wordsAround('one two three four ', ' five six seven eight', 12);
  ok('the words around a hit: whole words, «…» only where more was left', all.before === 'He lit the ' && all.after === ' and slept.' && cut.before === '… three four ' && cut.after === ' five six …', { all, cut });
}
// (The licence of what the comic reader took over is the one place where a name has to stand.)
none('no other reading app named in the strings', find(/^(?!.*comicCredit:).*(Moon\+|Mihon|Tachiyomi)/i, (f) => !/^i18n[\\/]/.test(f)));

const seed = async () => {
  const day = 864e5, now = Date.now(); const B = (id, title, o = {}) => ({ id, title, format: 'epub', fileName: `${id}.epub`, size: 1.4e6, addedAt: now - day * 9, bookmarks: [], highlights: [], ...o });
  const books = [B('b1', 'The Lantern Keeper of the Northern Harbour', { author: 'A. Montgomery', lastOpenedAt: now - day, progress: { bookId: 'b1', pct: 0.42 } }), B('b2', 'حكايات الميناء', { author: 'م. الأنصاري', lastOpenedAt: now - 2 * day, progress: { bookId: 'b2', pct: 0.3 } }), B('b3', 'Night Watch', { lastOpenedAt: now - 3 * day })];
  await new Promise((res, rej) => { const q = indexedDB.open('kurokawa-reader'); q.onsuccess = () => { const tx = q.result.transaction(['books'], 'readwrite'); for (const b of books) tx.objectStore('books').put(b); tx.oncomplete = res; tx.onerror = rej; }; });
};
/** The controls of `root` a finger 22 px above or below their middle would miss: nothing that answers stands there. */
const missed = (p, root) => p.evaluate((root) => {
  const ACT = 'button, a, label, input, textarea, [role=button]'; const out = []; const R = [...document.querySelectorAll(root)].pop(); if (!R) return ['no ' + root];
  for (const b of R.querySelectorAll('.btn, .icon-btn, .chip, .segmented > button, .stepper > button, .pick-btn')) {
    b.scrollIntoView({ block: 'center', inline: 'center' }); const r = b.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || b.matches('[disabled]') || getComputedStyle(b).pointerEvents === 'none') continue;
    const x = Math.min(innerWidth - 2, Math.max(2, r.left + r.width / 2)), y = r.top + r.height / 2; if (y < 24 || y > innerHeight - 24 || !b.contains(document.elementFromPoint(x, y))) continue;
    for (const d of [-22, 22]) { const e = document.elementFromPoint(x, y + d); if (!b.contains(e) && !e?.closest(ACT)) { out.push(`${b.className} «${(b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24)}» ${Math.round(r.height)} ${d} ${e?.className ?? ''}`); break; } }
  } return out; }, root);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/`; const br = await chromium.launch(); const errors = [];
  const open = async (lang, width = 412) => {
    const ctx = await br.newContext({ viewport: { width, height: 915 }, isMobile: true, hasTouch: true, locale: 'en-US', serviceWorkers: 'block' }); const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => { errors.push('a box of the browser: ' + d.message()); void d.dismiss(); });
    await p.route('**/*', (r) => (r.request().url().startsWith(base) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()));
    await p.addInitScript((l) => { if (!localStorage.getItem('kr.lang')) { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.visual', JSON.stringify({ libraryView: 'cards' })); localStorage.setItem('kr.welcomed', '1'); localStorage.setItem('kr.firstrun.done', '1'); } }, lang);
    await p.goto(base); await p.waitForSelector('.library-view'); await p.evaluate(seed); await p.reload(); await p.waitForSelector('.book-card[data-book=b1]'); await p.waitForTimeout(400); return p;
  };
  for (const lang of ['en', 'ar']) {
    const p = await open(lang);
    let m = await missed(p, '.library-view'); ok(`${lang}: the library's controls answer 48 px high`, !m.length, m);
    // The history's own sheet, and the question it asks.
    await p.evaluate(() => document.querySelector('.history-btn')?.click()); await p.waitForSelector('.history-sheet'); await p.waitForTimeout(500);
    m = await missed(p, '.history-sheet'); ok(`${lang}: a sheet's controls answer 48 px high`, !m.length, m);
    if (lang === 'ar') {
      const names = await p.evaluate(() => { const s = document.querySelector('.history-sheet'); const g = document.createRange(); return [...s.querySelectorAll('[dir=auto]')].filter((e) => /^[A-Za-z][\w ]{8,}/.test(e.textContent) && e.scrollWidth <= e.clientWidth).map((e) => { g.selectNodeContents(e); const i = g.getBoundingClientRect(), b = e.getBoundingClientRect(); const row = e.closest('li, button, .dest-row') ?? s; return { t: e.textContent.slice(0, 20), off: Math.round(Math.abs(b.right - i.right)), align: getComputedStyle(e).textAlign, row: row.className }; }); });
      ok('ar: a name in Latin letters starts where its row starts', names.length > 0 && names.every((n) => n.off <= 2 || n.align === 'center'), names);
    }
    await p.evaluate(() => [...document.querySelectorAll('.history-sheet .btn.danger, .history-sheet .btn')].pop().click()); await p.waitForSelector('.confirm-sheet .confirm-ok'); await p.waitForTimeout(400);
    const acts = () => p.evaluate(() => [...document.querySelectorAll('.confirm-sheet .sheet-actions > .btn')].filter((b) => b.offsetWidth).map((b) => { const r = b.getBoundingClientRect(); return { ok: b.classList.contains('confirm-ok'), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }; }));
    let a = await acts(); ok(`${lang}: a question's two buttons as wide as each other, on one line`, a.length === 2 && Math.abs(a[0].w - a[1].w) <= 1 && a[0].top === a[1].top && a.every((b) => b.h >= 48), a);
    await p.evaluate(() => { document.querySelector('.confirm-ok').lastChild.textContent = 'An answer of so many words that both cannot stand on a line'; }); await p.waitForTimeout(150); a = await acts();
    ok(`${lang}: stacked, the answer stands above «Cancel», both as wide`, a.length === 2 && a.find((b) => b.ok).top < a.find((b) => !b.ok).top && Math.abs(a[0].w - a[1].w) <= 1, a);
    await p.click('.confirm-sheet .confirm-cancel'); await p.waitForTimeout(300); ok(`${lang}: «Cancel» leaves the history`, await p.locator('.history-sheet').count() === 1 && await p.locator('.confirm-sheet').count() === 0);
    await p.evaluate(() => document.querySelectorAll('.sheet').forEach((s) => s.__close?.()));
    const ph = await p.evaluate(() => [...document.querySelectorAll('input[dir=auto][placeholder]')].filter((e) => e.offsetWidth && !e.value).map((e) => getComputedStyle(e).direction));
    ok(`${lang}: an empty field asks in the interface's direction`, ph.every((d) => d === (lang === 'ar' ? 'rtl' : 'ltr')), ph);
    if (lang === 'ar') { const ws = await p.evaluate(() => { const e = document.createElement('span'); e.dir = 'ltr'; e.textContent = 'Two words'; document.querySelector('.library-view').append(e); const x = parseFloat(getComputedStyle(e).wordSpacing) || 0; e.remove(); return x; }); ok('ar: Latin words kept left to right have their space', ws > 0, ws); }
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('.settings-body .card h3.card-title', { state: 'attached' }); await p.waitForTimeout(700);
    for (let i = 0; i < 6; i++) { await p.evaluate((i) => { const c = document.querySelectorAll('.settings-body > .card')[i]; if (c && !c.classList.contains('open')) c.querySelector('h3.card-title')?.click(); }, i); await p.waitForTimeout(120); }
    m = await missed(p, '.settings-body'); ok(`${lang}: the settings' controls answer 48 px high`, !m.length, m);
    const caps = await p.evaluate(() => [...document.querySelectorAll('.settings-body .row > .label')].filter((e) => e.offsetWidth && getComputedStyle(e).textTransform === 'uppercase').map((e) => e.textContent.slice(0, 40))); ok(`${lang}: a row's name is not in capitals`, !caps.length, caps);
    await p.context().close();
  }
  // A sheet with no buttons of its own: what it lists runs to the sheet's foot, no blank band cutting it.
  { const p = await open('en'); await p.click('.sort-btn'); await p.waitForSelector('.sheet .sheet-body'); await p.waitForTimeout(500);
    const f = await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(), b = s.querySelector('.sheet-body'), a = s.querySelector('.sheet-actions'); return { empty: !a || !a.children.length, gap: Math.round(s.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom) }; });
    ok('a sheet without buttons: no blank band under what it lists', f.empty && f.gap <= 1, f); await p.context().close(); }
  ok('no error', !errors.length, [...new Set(errors)].slice(0, 4)); await br.close(); server.close(); console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
