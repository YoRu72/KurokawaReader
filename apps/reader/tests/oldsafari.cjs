// node tests/oldsafari.cjs: the app where a pattern cannot look behind: Safari before 16.4 refuses such a one the moment it is
// made, so that one of them in what the library loads leaves an iPhone on iOS 16.0–16.3 with a blank page. None is in the app's
// source; and where RegExp refuses them as that Safari does, the app opens its library, and a book in it.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..'), DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.join(ROOT, 'dist'), BEHIND = '\\(\\?<[=!]';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.ts$/.test(e.name) ? [path.join(d, e.name)] : []));
(async () => {
  const had = [path.join(ROOT, 'src'), path.resolve(ROOT, '../../shared')].filter(fs.existsSync).flatMap(files).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (new RegExp(BEHIND).test(l) ? [`${path.relative(ROOT, f)}:${i + 1}`] : [])));
  ok('no pattern in the source looks behind', !had.length, had);
  await new Promise((r) => server.listen(0, r)); const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript((behind) => { const own = RegExp, is = new own(behind), no = (a) => { if (typeof a[0] === 'string' && is.test(a[0])) throw new SyntaxError('Invalid regular expression: invalid group specifier name'); }; globalThis.RegExp = new Proxy(own, { construct: (t, a, n) => { no(a); return Reflect.construct(t, a, n); }, apply: (t, x, a) => { no(a); return Reflect.apply(t, x, a); } }); }, BEHIND);
  const p = await ctx.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); const there = await p.waitForSelector('.library-view', { timeout: 15000 }).then(() => true, () => false); ok('the library opens', there, errs.slice(0, 2));
  if (there) {
    await p.setInputFiles('input[type=file]', [path.join(ROOT, 'public/samples/alice-in-wonderland.epub')]); await p.waitForSelector('.book-card[data-book]', { timeout: 30000 }); await p.evaluate(() => { location.hash = `#/read/${document.querySelector('.book-card[data-book]').dataset.book}`; });
    const words = await p.waitForFunction(() => /Rabbit/.test(document.querySelector('.reader-view .reader')?.textContent ?? ''), null, { timeout: 30000 }).then(() => true, () => false); ok('and a book in it', words, errs.slice(0, 2));
  }
  ok('nothing fails on the way', !errs.length, errs.slice(0, 3));
  await b.close(); server.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
