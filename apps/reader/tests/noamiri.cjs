// node tests/noamiri.cjs — the owner's rule: the Amiri font family is never used, offered, fetched or shown, in either
// app. Every source, script and catalogue file of both apps and the add-on repository is read; a line naming Amiri is
// allowed only where it keeps Amiri out (the ban itself) or only recognises the name (a system font's name, a script
// guessed from a font's name, a PDF's subset prefix stripped). Anything else — a link, a font stack, a stand-in — fails.
const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..', '..');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 800))); if (!c) fails++; };
const DIRS = ['apps/reader/src', 'apps/reader/scripts', 'apps/tools/src', 'apps/tools/scripts', 'shared/font-ts', 'repo'];
const TEXT = /\.(ts|js|mjs|cjs|css|html|json|py|md|txt|xml|java|kt|rs)$/i;
// (Where the name may stand: the file, and what the line must also say.)
const ALLOWED = [
  ['apps/reader/src/fontextras.ts', /banned|never offered/],
  ['apps/reader/src/fontstandalone.ts', /SYSTEM_FONT = /],
  ['apps/reader/src/convert.ts', /^\s*\/\/ "ABCDEF\+Amiri-Regular" → "Amiri"/],
  ['apps/reader/src/fonts.ts', /'arabic'/],
  ['apps/tools/src/views/aniProfileFont.ts', /notOffered/],
  ['shared/font-ts/normalise.ts', /NEVER/],
  ['apps/tools/src/theme/displayFaces.ts', /banned|never offered/],
  ['apps/tools/src/player/subFont.ts', /never offered/],
];
const hits = [];
const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (TEXT.test(e.name) && fs.statSync(p).size < 4 << 20) { const rel = path.relative(ROOT, p).split(path.sep).join('/'); fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (/amiri/i.test(l)) hits.push({ rel, line: i + 1, text: l.trim().slice(0, 160) }); }); } } };
for (const d of DIRS) walk(path.join(ROOT, d));
const bad = hits.filter((h) => !ALLOWED.some(([f, re]) => f === h.rel && re.test(h.text)));
ok(`no place offers, fetches, uses or shows Amiri (${hits.length} lines name it, each only to keep it out or to recognise it)`, bad.length === 0, bad);
ok('… and the ban itself is still there (Reader\'s optional fonts, the online fonts of both apps, Tools\' profile font)', ALLOWED.filter(([f]) => /fontextras|normalise|aniProfileFont/.test(f)).every(([f]) => hits.some((h) => h.rel === f)));
// (The Reader's «Browse fonts» sheet: Arabic fonts offered by links that neither name nor lead to Amiri.)
const sheet = fs.readFileSync(path.join(ROOT, 'apps/reader/src/views/settings.ts'), 'utf8');
const sites = /function fontSitesSheet\(\)[\s\S]*?\n {2}\}/.exec(sheet)?.[0] ?? '';
ok('«Browse fonts»: still offers Arabic fonts (Scheherazade, Noto Naskh), none of its links names or leads to Amiri', /Scheherazade/.test(sites) && /Noto Naskh/.test(sites) && !/amiri/i.test(sites), sites.slice(0, 400));
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
