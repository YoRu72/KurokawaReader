// node tests/subruns.cjs [--shots <dir>] — a page-drawn subtitle line cut into script runs (src/player/scriptRuns.ts),
// each run drawn by its own font: a digit, a space or a punctuation mark belongs to the run it sits in (the strong
// letter before it, else the one after it). With the app's style (dist/assets/app.css, .kt-cue and .kt-lat) and the
// Arabic default (Uthman) first in the subtitle font order: «Line 2 of the first English» — the 2 drawn by Inter, as
// its letters; «الحلقة 2 من» — the 2 drawn by Uthman; «قال Hello 2 world ثم 3 مضى» — 2 by Inter, 3 by Uthman. Each
// digit's width is compared with the same digit measured in each font alone. Needs `npm run build` first.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : ''; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();

(async () => {
  const lib = esb.buildSync({ entryPoints: [path.join(SRC, 'player/scriptRuns.ts')], bundle: true, write: false, format: 'iife', globalName: 'SR', logLevel: 'silent' }).outputFiles[0].text;
  const m = {}; new Function('window', lib + '; window.SR = SR;')(m); const R = m.SR;
  const j = (x) => JSON.stringify(R.scriptRuns(x));
  ok('runs: a Latin line is one Latin run, its digit and spaces in it', j('Line 2 of') === JSON.stringify([['lat', 'Line 2 of']]), j('Line 2 of'));
  ok('runs: an Arabic line is one Arabic run, its digit in it', j('الحلقة 2 من') === JSON.stringify([['ar', 'الحلقة 2 من']]), j('الحلقة 2 من'));
  ok('runs: mixed — each neutral follows the strong letter before it', j('قال Hello 2 world ثم 3 مضى') === JSON.stringify([['ar', 'قال '], ['lat', 'Hello 2 world '], ['ar', 'ثم 3 مضى']]), j('قال Hello 2 world ثم 3 مضى'));
  ok('runs: at the line\'s start a neutral takes the letter after it; no letter at all stays neutral', j('2 of') === JSON.stringify([['lat', '2 of']]) && j('«٢» باب')[3] === 'a' && j('12:30') === JSON.stringify([['', '12:30']]), [j('2 of'), j('«٢» باب'), j('12:30')]);

  const fonts = fs.readdirSync(path.join(DIST, 'assets/fonts')); const uth = fonts.find((f) => /^UthmanTN1-.*\.ttf$/.test(f));
  const page = `<!doctype html><html><head><link rel="stylesheet" href="/assets/app.css"><style>@font-face { font-family: 'KFGQPC Uthman Taha Naskh'; src: url('/assets/fonts/${uth}'); } body { margin: 0; background: #234; } .kt-player { position: static; display: block; padding: 20px; } .kt-cue { display: inline-block; margin: 8px 0; font-size: 48px !important; }</style></head>
    <body><div class="kt-player" style="--sub-font: &quot;KFGQPC Uthman Taha Naskh&quot;, ; --sub-font-lat: 'Inter'"><div id="box"></div></div></body></html>`;
  const web = http.createServer((req, res) => { const p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page); return; } const f = path.join(DIST, p); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 900, height: 420 } });
  await p.goto(`http://127.0.0.1:${web.address().port}/`); await p.addScriptTag({ content: lib + '; window.SR = SR;' });
  const LINES = ['Line 2 of the first English', 'الحلقة 2 من الموسم', 'قال Hello 2 world ثم 3 مضى'];
  const draw = (runs) => p.evaluate(([lines, runs]) => { const box = document.getElementById('box'); box.replaceChildren(...lines.map((l) => { const c = document.createElement('div'); const s = document.createElement('span'); s.className = 'kt-cue'; s.dir = 'auto'; if (runs) for (const [sc, x] of window.SR.scriptRuns(l)) { if (sc === 'lat') { const e = document.createElement('span'); e.className = 'kt-lat'; e.textContent = x; s.append(e); } else s.append(x); } else s.textContent = l; c.append(s); return c; })); return document.fonts.ready.then(() => document.fonts.load("48px 'KFGQPC Uthman Taha Naskh'")).then(() => document.fonts.load("600 48px 'Inter'")); }, [LINES, runs]);
  // (A digit's drawn width in the line, against the same digit in each font alone.)
  const widths = () => p.evaluate(() => {
    const g = document.createElement('canvas').getContext('2d'); const alone = (fam, d) => { g.font = `600 48px ${fam}`; return g.measureText(d).width; };
    return [...document.querySelectorAll('.kt-cue')].map((cue) => { const out = []; const walk = (n) => { if (n.nodeType === 3) { for (let i = 0; i < n.data.length; i++) if (/[0-9]/.test(n.data[i])) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); out.push({ d: n.data[i], w: r.getBoundingClientRect().width, inter: alone("'Inter'", n.data[i]), uthman: alone("'KFGQPC Uthman Taha Naskh'", n.data[i]) }); } } else n.childNodes.forEach(walk); }; walk(cue); return out; });
  });
  const near = (a, b) => Math.abs(a - b) < 0.6;
  await draw(false); const before = await widths(); if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, 'digit-page-before.png') }); }
  ok('before (no runs): the Latin line\'s 2 is Uthman\'s (the bug)', near(before[0][0].w, before[0][0].uthman) && !near(before[0][0].w, before[0][0].inter), before[0]);
  await draw(true); const after = await widths(); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'digit-page-after.png') });
  const [lat, ar, mix] = after;
  ok('«Line 2 of the first English»: the 2 drawn by Inter, as the letters', near(lat[0].w, lat[0].inter) && !near(lat[0].w, lat[0].uthman), lat);
  ok('«الحلقة 2 من الموسم»: the 2 drawn by the Arabic font (Uthman)', near(ar[0].w, ar[0].uthman) && !near(ar[0].w, ar[0].inter), ar);
  ok('mixed: the 2 in the Latin run by Inter, the 3 in the Arabic run by Uthman', near(mix[0].w, mix[0].inter) && near(mix[1].w, mix[1].uthman), mix);
  const src = fs.readFileSync(path.join(SRC, 'player/subtitles.ts'), 'utf8');
  ok('the player draws its lines through the runs (kt-lat spans) and sets the Latin run\'s font', /scriptRuns\(l\)/.test(src) && /'kt-lat'/.test(src) && /--sub-font-lat/.test(src));
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
