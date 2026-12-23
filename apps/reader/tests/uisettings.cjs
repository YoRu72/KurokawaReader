// node tests/uisettings.cjs: Settings and the sheets it opens, for the small faults a glance finds (dist/, imitated
// shells, no network): a phone (Android imitated) in English, Japanese and Arabic, and the computer app.
//  1. Every section open: no row's name in small capitals, no bare check box, the buttons of one row alike in height
//     and look, one choice list to a field, a phone's buttons a finger high, an own font's long name on lines of its own (in «My fonts»).
//  2. The words follow the interface's language, not the device's: the last check's date, an automatic backup's, a kept
//     word's; the decks' sources after the language is changed; the AI key's name; the highlight colours' picker.
//  3. A control with no use yet: «Sync» off shows no switch and no button, one not set up yet says so; the vocabulary's
//     search says «no results», not «no words yet», and an empty one offers nothing to export.
//     A file that can be neither shared nor saved is said to be so, once.
//  4. The device's fonts: one scroller, switches. «Try» of the on-device model keeps its icon after a try.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const strings = (lang) => { const src = fs.readFileSync(path.join(__dirname, `../src/i18n/${lang}.ts`), 'utf8'); return (k) => { const m = new RegExp(`[\\n,] *${k}: (["'])((?:\\\\.|(?!\\1).)*)\\1`).exec(src); if (!m && lang !== 'en') return strings('en')(k); /* (as the app shows it) */ if (!m) throw new Error(`no string ${k}`); return m[2].replace(/\\(.)/g, '$1'); }; };
const LAST = Date.UTC(2026, 11, 20, 12, 4);
const WORDS = [{ w: '図書館', ctx: '彼は毎日図書館で本を読みます。', def: 'library', title: 'A book', at: LAST }];

const INIT = ({ plat, lang, words, last }) => {
  if (plat === 'android') window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
    App: { addListener: async () => ({ remove() {} }), getLaunchUrl: async () => null, minimizeApp: async () => undefined }, Filesystem: {},
    Kurokawa: new Proxy({}, { get: (t, k) => (k === 'then' ? undefined : async () => (k === 'canUnlock' ? { can: true } : {})) }) } };
  else { window.__KR_SHELL__ = 'tauri'; window.kurokawaDesktop = new Proxy({ platform: 'win32', openDefaultApps: async () => true, downloadUpdate: async () => 'none' }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => undefined) });
    window.queryLocalFonts = async () => Array.from({ length: 80 }, (_, i) => ({ family: `A Font Family With A Long Name ${i}`, fullName: `Font ${i}` })); }
  if (sessionStorage.getItem('init')) return; sessionStorage.setItem('init', '1');
  localStorage.setItem('kr.lang', lang); localStorage.setItem('kr.update.lastCheck', String(last)); localStorage.setItem('kr.firstrun.done', '1');
  localStorage.setItem('kr.ext.installed', '{"a/b":"1.0.0"}'); localStorage.setItem('kr.vocab', JSON.stringify(words));
  localStorage.setItem('kr.visual', JSON.stringify({ aiProvider: 'local', updateEvery: 'weekly', anilistEnabled: true }));
};
// What a section shows that a glance would find wrong.
const LOOK = (phone) => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const say = (e) => `${e.className} «${(e.textContent || '').trim().slice(0, 40)}»`; const body = document.querySelector('.settings-body'); const all = (q) => [...body.querySelectorAll(q)].filter(seen);
  const rows = [...new Set(all('.card .btn').map((b) => b.parentElement))].map((p) => [...p.children].filter((b) => b.matches('.btn') && seen(b))).filter((bs) => bs.length > 1);
  const key = (b) => `${Math.round(b.getBoundingClientRect().height)} ${getComputedStyle(b).borderRadius}`;
  return {
    capitals: all('.label').filter((e) => getComputedStyle(e).textTransform === 'uppercase').map(say),
    boxes: all('input[type=checkbox]').filter((e) => getComputedStyle(e).appearance !== 'none' && getComputedStyle(e).opacity !== '0').map((e) => say(e.parentElement)),
    uneven: rows.filter((bs) => new Set(bs.map(key)).size > 1).map((bs) => bs.map((b) => `${b.textContent} ${key(b)}`)),
    unlike: rows.filter((bs) => bs[0].parentElement.matches('.actions-row') && new Set(bs.map((b) => getComputedStyle(b).backgroundColor)).size > 1).map((bs) => bs.map((b) => b.className)),
    twoLists: all('.field').filter((f) => f.querySelectorAll('.pick-btn').length > 1).map(say),
    low: phone ? all('.card .btn, .card .segmented button').filter((b) => b.getBoundingClientRect().height < 47.5).map(say) : [],
    dots: all('.card .btn svg').filter((e) => e.querySelectorAll('circle').length === 3 && e.children.length === 3 && !e.querySelector('line')).map((e) => say(e.parentElement)),
    strayed: all('.card .switch, .card .row > input[type=checkbox]').filter((e) => { const c = e.closest('.card'), r = e.getBoundingClientRect(), k = c.getBoundingClientRect(), pad = parseFloat(getComputedStyle(c).paddingInlineEnd); return Math.abs(document.dir === 'rtl' ? r.left - k.left - pad : k.right - pad - r.right) > 8; }).map((e) => say(e.parentElement)),
    glued: all('.card .field').filter((f) => { const n = f.nextElementSibling; return n && n.matches('.field') && seen(n) && n.getBoundingClientRect().top - f.getBoundingClientRect().bottom < 8 && !document.documentElement.classList.contains('pc'); }).map(say),
    cut: phone ? all('.card .pick-label').filter((e) => e.scrollWidth > e.clientWidth + 1).map(say) : [],
    beyond: all('.card .segmented button').filter((b) => b.getBoundingClientRect().width > b.parentElement.getBoundingClientRect().width + 1).map(say),
    out: all('.card *').filter((e) => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1).slice(0, 4).map(say),
  };
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/`; const br = await chromium.launch();
  const font = path.join(os.tmpdir(), `A Font Family With A Rather Long Name SemiCondensed ${process.pid}.ttf`); fs.copyFileSync(path.join(DIST, 'assets/pdfjs/standard_fonts/LiberationSans-Regular.ttf'), font);
  const open = async (lang, plat, words = WORDS) => {
    const ctx = await br.newContext({ ...(plat === 'android' ? { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 768 } }), serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'UTC' });
    const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await p.route('**/*', (r) => (r.request().url().startsWith(base) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()));
    await p.addInitScript(INIT, { plat, lang, words, last: LAST }); await p.goto(base + '#/settings'); await p.waitForSelector('.settings-body .options-grid', { state: 'attached' }); await p.waitForTimeout(700); return p;
  };
  const unfold = (p) => p.evaluate(() => document.querySelectorAll('.settings-body > .card').forEach((c) => c.classList.remove('collapsed')));
  const press = (p, text, root = '.settings-body') => p.evaluate(([root, text]) => { const b = [...document.querySelectorAll(`${root} .btn`)].find((x) => x.textContent.trim() === text); if (!b) throw new Error(`no button «${text}»`); b.click(); }, [root, text]);
  const shut = async (p) => { await p.evaluate(() => [...document.querySelectorAll('.sheet')].reverse().forEach((s) => s.__close?.())); await p.waitForTimeout(150); };

  /* ---------- 1. Every section ---------- */
  for (const lang of ['en', 'ar']) {
    const p = await open(lang, 'android'); const S = strings(lang); await p.locator('input[type=file][accept*=".ttf"]').setInputFiles(font); await p.waitForSelector('.settings-body [data-act=my-fonts]', { state: 'attached' }); await unfold(p); await p.waitForTimeout(300);
    const l = await p.evaluate(LOOK, true); for (const [k, v] of Object.entries(l)) ok(`${lang} phone: ${{ capitals: 'no row\'s name in small capitals', boxes: 'switches, no bare check box', uneven: 'the buttons of a row have one height and one corner', unlike: 'the buttons of a row look alike', twoLists: 'one choice list to a field', low: 'every button a finger high', dots: 'every button has its own picture', strayed: 'every switch stands at the end of its row', glued: 'a space between one choice and the next', cut: 'no chosen value cut', beyond: 'no choice wider than its row', out: 'nothing runs out of the page' }[k]}`, !v.length, v);
    await p.evaluate(() => document.querySelector('.settings-body [data-act=my-fonts]').click()); await p.waitForSelector('.ff-sheet .ff-row');
    const name = await p.evaluate(() => { const row = document.querySelector('.ff-sheet .ff-row'), b = row.querySelector('.ff-row-text b'), n = b.getBoundingClientRect(), r = row.getBoundingClientRect(); return { name: Math.round(n.width), row: Math.round(r.width), whole: b.scrollWidth <= b.clientWidth + 1 && n.left >= r.left && n.right <= r.right, under: row.querySelector('.ff-hands').getBoundingClientRect().top >= n.bottom - 1 }; });
    ok(`${lang} phone: an own font's long name has the row's width and is whole, its script under it`, name.under && name.whole && name.name > name.row * 0.6, name); await shut(p);

    /* ---------- 3. A control with no use yet ---------- */
    await press(p, S('sync')); await p.waitForSelector('.sheet .pick-btn'); const sync = () => p.evaluate(() => { const s = document.querySelector('.sheet'); const v = (e) => !!e && e.getClientRects().length > 0; const b = s.querySelector('.sheet-actions .btn'); return { sw: v(s.querySelector('.switch')), btn: v(b), off: !!b?.disabled, say: v(s.querySelector('.sync-status')) ? s.querySelector('.sync-status').textContent : '' }; });
    let y = await sync(); ok(`${lang}: sync off: no switch, no button, no «last synced»`, !y.sw && !y.btn && !y.say, y);
    await p.click('.sheet .pick-btn'); await p.locator('.sheet').last().locator('.dest-row', { hasText: S('syncWebdav') }).click(); y = await sync();
    ok(`${lang}: a way chosen, not set up yet: the button waits and the sheet says why`, y.btn && y.off && y.say === S('syncSetUpFirst'), y);
    await p.fill('.sheet input[type=url]', 'https://cloud.example.com/dav'); await p.locator('.sheet input[type=url]').blur(); await p.waitForFunction(() => !document.querySelector('.sheet .sheet-actions .btn')?.disabled, null, { timeout: 8000 }).catch(() => {}); y = await sync(); ok(`${lang}: set up: the button is live`, y.btn && !y.off && y.say !== S('syncSetUpFirst'), y);
    ok(`${lang}: its switch stands after its name`, await p.evaluate(() => { const r = [...document.querySelectorAll('.sheet label.row')].at(-1); return !!r && r.lastElementChild.matches('.switch'); })); await shut(p);
    ok(`${lang} phone: no script error`, !p.errors.length, p.errors); await p.context().close();
  }

  /* ---------- 2. The interface's words and dates ---------- */
  {
    const p = await open('ja', 'android'); const S = strings('ja'); await unfold(p); const day = '2026/12/20';
    const said = await p.evaluate(() => [...document.querySelectorAll('.settings-body p')].map((x) => x.textContent).filter((x) => /2026/.test(x)));
    ok('ja on an English device: the last check\'s date in Japanese', said.some((x) => x.includes(day)) && !said.some((x) => x.includes('20/12/2026')), said);
    await p.click('.auto-backup .btn'); await p.locator('.toast', { hasText: S('autoBackupMade') }).waitFor(); await press(p, S('restore')); await p.waitForSelector('.sheet .dest-row small'); const b = await p.locator('.sheet .dest-row small').first().evaluate((e) => e.parentElement.textContent);
    ok('… and an automatic backup\'s', /\d{4}\/\d{2}\/\d{2}/.test(b), b); await shut(p);
    await press(p, S('openVocabulary')); await p.waitForSelector('.vocab-row'); const m = await p.textContent('.vocab-meta span'); ok('… and a kept word\'s', m.includes(day), m);
    await p.fill('.sheet input[type=search]', 'zzz'); ok('a search that finds no word says so', (await p.textContent('.vocab-list')).trim() === S('noResults'), await p.textContent('.vocab-list')); await shut(p);
    // (The language changed while the app is open: the decks' sources follow.)
    await p.evaluate(() => document.querySelector('.settings-body .card .pick-btn').click()); await p.locator('.sheet .dest-row', { hasText: 'العربية' }).click(); await p.waitForFunction(() => document.documentElement.lang === 'ar'); await p.waitForSelector('.deck-meta', { state: 'attached' }); await p.waitForTimeout(400);
    const A = strings('ar'); const deck = await p.evaluate(() => [...document.querySelectorAll('.deck-meta')].map((x) => x.textContent).join(' | ')); ok('the decks\' sources follow a change of language', deck.includes(A('deckMirror')) && !deck.includes(S('deckMirror')), deck);
    await p.evaluate(() => { const s = [...document.querySelectorAll('.settings-body .field')].find((f) => f.querySelectorAll('.color-swatch').length > 1); s.querySelector('.color-swatch').click(); }); const title = await p.textContent('.sheet h3');
    const ring = await p.evaluate(() => { const c = document.querySelector('.color-wheel'), x = c.getContext('2d'), R = c.width / 2; return [0, 1, 2, 3].map((q) => x.getImageData(Math.round(R + R * 0.915 * Math.cos(q * 1.57 + 0.7)), Math.round(R + R * 0.915 * Math.sin(q * 1.57 + 0.7)), 1, 1).data[3]); }); ok('the colour wheel shows its ring of hues', ring.every((a) => a > 200), ring); ok('a highlight colour\'s picker is named in the interface\'s language', !/[a-z]{3}/.test(title), title); await shut(p);
    ok('ja: no script error', !p.errors.length, p.errors); await p.context().close();
  }
  // (The app lock's delay: only while the lock is on. The imitated device can lock.)
  { const p = await open('en', 'android', []); const S = strings('en'); const v = await p.evaluate((label) => [...document.querySelectorAll('.settings-body .field')].filter((f) => f.querySelector('.label')?.textContent === label).map((f) => f.hidden), S('appLockAfter')); ok('the app lock\'s delay waits until the lock is on', v.length === 1 && v[0], v); await p.context().close(); }
  { const p = await open('en', 'android', []); const S = strings('en'); await press(p, S('openVocabulary')); await p.waitForSelector('.vocab-list .src'); const v = await p.evaluate(() => ({ say: document.querySelector('.vocab-list').textContent, btns: [...document.querySelectorAll('.sheet .btn, .sheet input')].filter((x) => x.getClientRects().length).length }));
    ok('no word kept yet: it says so, and offers nothing to search or export', v.say === S('vocabEmpty') && !v.btns, v); await shut(p);
    // (A full phone: neither the share sheet nor Downloads takes the report. Said once — it went round and round between the two.)
    await p.evaluate(() => { window.__tries = 0; window.Capacitor.Plugins.Share = { share: async () => ({}) }; window.Capacitor.Plugins.Filesystem = { writeFile: async () => { window.__tries++; throw new Error('no space left'); } }; });
    await press(p, S('perfTitle')); await p.waitForSelector('.sheet .sheet-actions .btn'); await press(p, S('perfSave'), '.sheet'); await p.waitForTimeout(1200);
    const n = await p.evaluate(() => ({ tries: window.__tries, say: [...document.querySelectorAll('.toast')].map((x) => x.textContent) })); ok('a file that can be neither shared nor saved: said once, not tried for ever', n.tries === 2 && n.say.join() === S('fileNotSaved'), n); await p.context().close(); }

  /* ---------- 4. The computer: the device's fonts, the AI sheet ---------- */
  {
    const p = await open('ar', 'tauri'); const S = strings('ar'); const l = { capitals: [], boxes: [], uneven: [], unlike: [], twoLists: [], dots: [], strayed: [], out: [] };
    for (const id of await p.evaluate(() => [...document.querySelectorAll('.settings-nav [data-sec]')].filter((x) => !x.hidden).map((x) => x.dataset.sec))) { await p.click(`.settings-nav [data-sec="${id}"]`); await p.waitForTimeout(60); const x = await p.evaluate(LOOK, false); for (const k of Object.keys(l)) l[k].push(...x[k]); }
    ok('computer: every section: names, switches and rows of buttons alike', !Object.values(l).some((x) => x.length), l);
    const caps = await p.evaluate(() => [...document.querySelectorAll('.key-cap')].map((x) => x.textContent)); ok('computer: no raw key name', caps.length > 10 && !caps.some((x) => /Arrow/.test(x)), caps);
    await press(p, S('systemFontsPick')); await p.waitForSelector('.sheet input[type=checkbox]'); const f = await p.evaluate(() => { const s = document.querySelector('.sheet'); const sc = [s, ...s.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map((e) => e.className); return { sc, bare: [...s.querySelectorAll('input[type=checkbox]')].filter((e) => getComputedStyle(e).appearance !== 'none').length }; });
    ok('the device\'s fonts: one scroller, switches', f.sc.length === 1 && !f.bare, f); await shut(p);
    await press(p, S('aiSetup')); await p.waitForSelector('.ai-sheet .local-ai .tool-bar .btn'); const words = await p.evaluate(() => [...document.querySelectorAll('.ai-sheet .label')].map((x) => x.textContent)); ok('the AI key is named in the interface\'s language', !words.includes('API key') && words.includes(S('apiKeyPh')), words);
    const tried = await p.evaluate(async (label) => { const b = [...document.querySelectorAll('.local-ai .btn')].find((x) => x.textContent.trim() === label); b.click(); for (let i = 0; i < 100 && b.disabled; i++) await new Promise((r) => setTimeout(r, 100)); return { icon: !!b.querySelector('svg'), text: b.textContent.trim(), off: b.disabled }; }, S('localTry'));
    ok('«Try» keeps its icon and its name after a try', tried.icon && tried.text === S('localTry') && !tried.off, tried);
    // (The first start's screen: a row's two ends are round, whichever way the interface runs.)
    await p.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); localStorage.removeItem('kr.firstrun.done'); }); await p.reload(); await p.waitForSelector('.firstrun .segmented');
    const ends = await p.evaluate(() => [...document.querySelectorAll('.firstrun .segmented')].map((s) => { const a = getComputedStyle(s); return [parseFloat(a.borderTopRightRadius) > 20 && a.overflowX === 'hidden', parseFloat(a.borderTopLeftRadius) > 20]; })); ok('the first start in Arabic: both ends of a row round', ends.length === 2 && ends.flat().every(Boolean), ends);
    ok('computer: no script error', !p.errors.length, p.errors); await p.context().close();
  }
  fs.rmSync(font, { force: true }); await br.close(); server.close(); console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
