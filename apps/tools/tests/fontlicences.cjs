// node tests/fontlicences.cjs — the bundled OFL fonts' licences (Harbor ships its own as src-tauri/fonts/LICENSE-OFL-*):
// Inter, and Fredoka, Vazirmatn and Noto Sans JP (scripts/fetch-fonts.mjs, bundled with the program and the APK), each
// with its full SIL Open Font License 1.1 text and its own copyright line in LICENSES/, every one linked from NOTICE.md.
// Licence notices only: nothing of them in the app's words.
const fs = require('node:fs'); const path = require('node:path');
const APP = path.join(__dirname, '..'); const DIR = path.join(APP, 'LICENSES');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const notice = fs.readFileSync(path.join(APP, 'NOTICE.md'), 'utf8'); const fetchList = fs.readFileSync(path.join(APP, 'scripts', 'fetch-fonts.mjs'), 'utf8');
const FONTS = [['Inter', /Copyright 20\d\d The Inter Project Authors/], ['Fredoka', /Copyright 2016 The Fredoka Project Authors/], ['Vazirmatn', /Copyright 2015 The Vazirmatn Project Authors/], ['NotoSansJP', /Copyright 2014-2021 Adobe/]];
ok('the fonts fetched at build time are the ones with a licence file here', ['Fredoka', 'Vazirmatn', 'NotoSansJP'].every((f) => fetchList.includes(f)));
for (const [f, copy] of FONTS) {
  const p = path.join(DIR, `OFL-${f}.txt`); const t = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  ok(`${f}: the full SIL Open Font License 1.1 with its copyright line (LICENSES/OFL-${f}.txt)`, copy.test(t.split('\n')[0]) && /SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007/.test(t) && /PREAMBLE/.test(t) && /PERMISSION & CONDITIONS/.test(t) && /TERMINATION/.test(t) && /DISCLAIMER/.test(t) && t.length > 4000, t.slice(0, 120));
  ok(`${f}: … linked from NOTICE.md`, notice.includes(`](LICENSES/OFL-${f}.txt)`));
}
ok('nothing else in LICENSES/ (no font file)', fs.readdirSync(DIR).every((f) => /^OFL-[A-Za-z]+\.txt$/.test(f)), fs.readdirSync(DIR));
ok('licence notices only: no credits for them in the app\'s words', ['en', 'ar'].every((l) => !/LICENSES\/OFL|Open Font License/i.test(fs.readFileSync(path.join(APP, 'src', 'i18n', `${l}.ts`), 'utf8'))));
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
