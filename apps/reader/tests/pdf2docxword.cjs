// node tests/pdf2docxword.cjs: PDF → Word («Easy to edit») of a file Word itself made gives back the text its author typed
// and the justification he chose (src/kashida.ts). The file is made up: tests/pdf2docx/wordpdf.cjs.
// 1. «Justify Low»: Word drew a tatweel into words to fill each line. The text comes back without them, the words at the
//    line ends apart, and the paragraph says lowKashida, so that Word stretches its lines itself. The tatweels the author
//    typed stay: «بـ(ما)», and those of the paragraph's last line, which Word never stretches.
// 2. «Justify»: Word widened the spaces and drew no tatweel: one inside a word there was typed, and stays.
// 3. A note's number, small and raised in its brackets, is a Word footnote, and the space the page draws after it stays, at
//    the text's size, and so does one before it, at the end of a line too. A smaller word before them, a verse's reference, keeps its place.
//    Word counts the notes in the page's own digits: ١ ٢ is `decimal` in a right-to-left run whose language
//    is Arabic (`hindiNumbers` would be १ २), 1 2 a run that says nothing. The font that sets only such numbers comes with the file.
// 4. A family with its weight in its name, «KrTest Black», is that family's plain face: no bold on top of it.
// 5. A dash at the end of an Arabic line keeps the space after it (no Arabic word is broken by a hyphen), and so does a letter
//    whose glyph holds its own space, «هـ » before the next word.
// 6. A space that keeps two words on one line («في\u00a0خبر») is told from a common one — the file calls both a space — by its
//    width in a line whose spaces Word widened, and in a line it did not widen by its font, the same as the first's. Spaces
//    typed in another font than the words, widened like the rest, are common ones.
// (KR_DIST=<dir> runs it against another build.)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const JSZip = require('jszip'); const { wordPdf } = require('./pdf2docx/wordpdf.cjs');
const DIST = path.resolve(process.env.KR_DIST || path.join(__dirname, '../dist'));
const PORT = 5196;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p2d-word-'));

const LOW = ['قال المصنف في ذاك الباب إن الفاعل مرفوع بـ(ما) قبله من فعل أو شبهه سواء كان ظاهرا أو مضمرا وسواء تقدم عليه عامله أو تأخر عنه عند بعضهم في مثل هذا الموضع كـ(زيد قام) والـمفعول منصوب',
  'والمبتدأ عند أكثر النحويين مرفوع بالابتداء ورفع خبره بالمبتدأ وقيل كلاهما مرفوع بالابتداء وقيل ترافعا ولا يظهر لهذا الخلاف أثر في الكلام كما ذكر غير واحد منهم'];
const BOTH = ['فصل في الـمشبهات بليس وهي أربعة أحرف ما\u00a0وإن ولا ولات وكلها تعمل عمل ليس بشروط ذكرها المصنف وبينها الشارح في مواضعها وتبعه على ذلك من جاء بعده من العلماء',
  'وتزاد الباء في\u00a0خبر ليس كثيرا وفي خبر ما قليلا وقد تزاد بعد لا وبعد نفي كان وهذا كله مسموع عن العرب ومن أمثلته ما أنشده سيبويه في\u00a0كتابه من شعر المتقدمين'];
const NOTED = '[البقرة] وقد زعم الشارح{1} أن هذا هو المشهور عند جمهور النحويين{2} في هذا الباب {3}', DASHED = 'واعلم أن هذا الباب من أوسع أبواب العربية- والمذكور منه هنا قليل من كثير مما فصله الشارح سنة 22\ue000 وهو في مكة بعد أن رجع إليها من سفره',
  NOTES = ['{1} هو سيبويه صاحب الكتاب المعروف', '{2} وخالف في ذلك بعض المتأخرين منهم', '{3} ينظر باب الأفعال'];
const HINDI = 'ونقل ذلك ابن هشام{١} في كتابه ثم قال وهو الصحيح{٢} عندي في هذا الموضع', HINDIS = ['{١} في المغني عند الكلام على الباء', '{٢} وعليه أكثر المتقدمين منهم'];
const book = () => wordPdf([LOW.map((text, i) => ({ text, y: 520 - i * 200, fill: 'low' })), BOTH.map((text, i) => ({ text, y: 520 - i * 200, fill: 'both', ...(i ? { wide: true } : { spaces: 'F4' }) })),
  ...[[NOTED, NOTES], [HINDI, HINDIS]].map(([text, notes]) => [{ text, y: 520, fill: 'both' }, ...notes.map((t, i) => ({ text: t, tag: 'Note', y: 120 - i * 24, size: 11 }))]),
  [{ text: DASHED, y: 520, fill: 'both' }]], 'KrTest Black');

async function convert(browser, file) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage(); page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await page.goto(`http://127.0.0.1:${PORT}/`); await page.evaluate(() => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.convert', JSON.stringify({ docxResult: 'edit' })); }); await page.reload();
  await page.setInputFiles('input[type=file]', [file]); await page.waitForSelector('.book-card', { timeout: 60000 }); await page.waitForTimeout(300);
  const card = await page.$('.book-card'); await card.dispatchEvent('contextmenu'); await page.waitForSelector('.sel-actions');
  if (!(await page.$('.sel-actions button:has-text("Convert")'))) { await page.click('.sel-actions button:has-text("More")'); await page.waitForSelector('.sheet'); await page.click('.sheet button:has-text("Convert")'); } else await page.click('.sel-actions button:has-text("Convert")');
  await page.waitForSelector('.convert-target'); await page.click('.convert-target:has-text("Word")');
  await page.waitForSelector('.convert-result:not([hidden]) button', { timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.convert-result button:has-text("Save")')]);
  const out = path.join(tmp, 'out.docx'); await dl.saveAs(out); await ctx.close();
  return JSZip.loadAsync(fs.readFileSync(out));
}

(async () => {
  await new Promise((r) => server.listen(PORT, r));
  const browser = await chromium.launch();
  try {
    const f = path.join(tmp, 'word.pdf'); fs.writeFileSync(f, await book());
    const zip = await convert(browser, f), xml = await zip.file('word/document.xml').async('string'), styles = await zip.file('word/styles.xml').async('string');
    const paras = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) => {
      const style = /<w:pStyle w:val="([^"]+)"/.exec(m[0])?.[1], own = /<w:jc w:val="(\w+)"/.exec(m[0])?.[1];
      const ofStyle = style && /<w:jc w:val="(\w+)"/.exec(new RegExp(`<w:style [^>]*w:styleId="${style}"[\\s\\S]*?</w:style>`).exec(styles)?.[0] ?? '')?.[1];
      return { text: [...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join('').trim(), jc: own ?? ofStyle };
    }).filter((p) => p.text);
    ok(`seven paragraphs (${paras.length})`, paras.length === 7);
    [...LOW.map((t) => [t, 'lowKashida', 'Justify Low']), ...BOTH.map((t) => [t, 'both', 'Justify'])].forEach(([t, jc, name], i) => {
      ok(`${name}, ${i % 2 + 1}: the text as it was typed${paras[i]?.text === t ? '' : `\n     ${t}\n     ${paras[i]?.text}`}`, paras[i]?.text === t);
      ok(`${name}, ${i % 2 + 1}: the paragraph is set «${name}» (${paras[i]?.jc})`, paras[i]?.jc === jc);
    });
    const noted = /<w:p[ >](?:(?!<\/w:p>)[\s\S])*<w:footnoteReference[\s\S]*?<\/w:p>/.exec(xml)?.[0] ?? '';
    const said = [...noted.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:footnoteReference /g)].map((m) => m[1] ?? '#').join('');
    ok(`the notes are Word's, the spaces before and after each number kept — ${said}`, said.startsWith('[البقرة] وقد') && said.includes('الشارح(#) أن') && said.includes('النحويين(#) في') && said.endsWith('الباب (#)'));
    const after = [...noted.matchAll(/<w:r>[\s\S]*?<\/w:r>/g)].map((m) => m[0]).find((r) => r.includes('> أن '));
    ok('that space is the text\'s own, not the small raised number\'s', !!after && !/<w:position|<w:vertAlign/.test(after));
    const dashed = paras.find((p) => p.text.startsWith('واعلم'))?.text, want = DASHED.replace('\ue000 ', 'هـ ');
    ok(`a dash at a line's end and a letter with its own space${dashed === want ? '' : `\n     ${want}\n     ${dashed}`}`, dashed === want);
    const table = await zip.file('word/fontTable.xml').async('string');
    ok('«KrTest Black» is no bold of its family', !/<w:b(?:Cs)?\/>/.test(xml + styles) && /w:name="KrTest Black">(?:(?!<\/w:font>)[\s\S])*<w:embedRegular/.test(table));
    ok('«KrTest Signs», the font of notes\' numbers alone, is in the file', /w:name="KrTest Signs">(?:(?!<\/w:font>)[\s\S])*<w:embedRegular/.test(table));
    const all = xml + await zip.file('word/settings.xml').async('string'), notes = await zip.file('word/footnotes.xml').async('string');
    const digits = (s, mark) => [...s.matchAll(/<w:r>[\s\S]*?<\/w:r>/g)].map((m) => m[0]).filter((r) => r.includes(mark)).map((r) => /<w:rtl\/><w:lang w:bidi="ar-SA"\/><\/w:rPr>/.test(r) ? '١' : /<w:rtl\/>|<w:lang/.test(r) ? '?' : '1').join('');
    ok(`the notes counted in no format but Word's own, each in its page's digits — ${digits(xml, '<w:footnoteReference ')}, ${digits(notes, '<w:footnoteRef/>')}`, !all.includes('<w:numFmt') && digits(xml, '<w:footnoteReference ') === '111١١' && digits(notes, '<w:footnoteRef/>') === '111١١');
  } catch (e) { console.log('FAIL', e); fails++; }
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
