// node tests/sublangs.cjs [en|ar] [--theme dark|light] [--shots <dir>] — the preferred subtitle languages (PERF1, part C):
//  · the one language table (src/player/langPrefs.ts): two- and three-letter codes and names in English and in the
//    language itself are one language (ar / ara / arabic / العربية; en / eng / english; zh / chi / zho / chs / cht; ja /
//    jpn; ko / kor …); a typed value parsed into rows, an unknown token kept; the track chosen by the order (ar over en
//    when both are there; en when only en; the first track when neither); mpv's slang with the three-letter forms;
//  · every reader of the setting uses the order: a video's own track (subs.ts langOfTrack), a file beside the video
//    (subMatch.ts langOfName: .ar.ass / .ara / [AR] / Arabic), both mpvs' slang (engine.ts, external/run.ts);
//  · the default for a reader who never chose: Arabic, then English — the old default moved to it, a chosen list kept;
//  · Settings → Player → Subtitles: an ordered list in place of the text field (PC and phone, English and Arabic): each
//    row «name · own name», ↑/↓, remove; «Add a language» opens a searchable solid sheet, common languages first,
//    several picked at once with switches; the order written as the same codes list.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const THEME = flag('--theme') || 'dark'; const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const load = async (f, stubs = {}) => { const o = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /.*/ }, (a) => (stubs[a.path] ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } }] }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

const STUBS = { '../settings': 'module.exports = { getSettings: () => ({ subLangs: ["ar", "en"] }), updateSettings: () => {} };', '../i18n': 'module.exports = { t: (k) => k, getLang: () => "en", localDigits: String, asciiDigits: (s) => s, formatBytes: String };', '../native': 'module.exports = { ktPlugin: () => null, nativePlatform: () => "web" };', '../db': 'module.exports = { db: {} };' };
(async () => {
  // ---- the table
  const P = await load('player/langPrefs.ts');
  const same = { ar: ['ar', 'ara', 'Arabic', 'العربية', 'AR', 'ar-SA', 'ar_EG'], en: ['en', 'eng', 'English', 'en-US'], zh: ['zh', 'chi', 'zho', 'chs', 'cht', 'Chinese', '中文', 'zh-Hans'], ja: ['ja', 'jpn', 'Japanese', '日本語'], ko: ['ko', 'kor', 'Korean', '한국어'], fr: ['fr', 'fre', 'fra', 'French', 'Français'], de: ['de', 'ger', 'deu', 'German'], es: ['es', 'spa', 'Spanish', 'Español'], pt: ['pt', 'por'], ru: ['ru', 'rus'], fa: ['fa', 'per', 'fas', 'Persian', 'فارسی'] };
  for (const [code, ws] of Object.entries(same)) ok(`the table: ${ws.join(' / ')} → ${code}`, ws.every((w) => P.normLang(w) === code), ws.map((w) => P.normLang(w)));
  ok('the table: nothing for an unknown word, a blank or «und»', P.normLang('klingonese') === undefined && P.normLang('') === undefined && P.normLang('und') === undefined);
  ok('a typed value parsed into rows: codes normalised, duplicates once, an unknown token kept', eq(P.parseLangList('ara, en ENG  xx-made,arabic'), [{ code: 'ar', known: true }, { code: 'en', known: true }, { code: 'xx-made', known: false }]));
  ok('the default: Arabic, then English', eq(P.DEFAULT_SUB_LANGS, ['ar', 'en']));
  ok('«Add a language»: the common ones first, in the owner\'s order, then the rest alphabetically', eq(P.LANG_ORDER.slice(0, 14), ['ar', 'en', 'ja', 'ko', 'zh', 'fr', 'es', 'de', 'it', 'pt', 'ru', 'tr', 'id', 'hi']) && P.LANG_ORDER.slice(14).every((c, i, a) => i === 0 || P.langInfo(a[i - 1]).en.localeCompare(P.langInfo(c).en) <= 0) && new Set(P.LANG_ORDER).size === P.LANG_ORDER.length);
  ok('a label: the name in the app\'s language and its own', eq(P.langLabel('ar', 'en'), { name: 'Arabic', own: 'العربية' }) && P.langLabel('ar', 'ar').own === '' && P.langLabel('en', 'ar').own === 'English');
  const tracks = [{ id: 1, lang: 'eng' }, { id: 2, lang: 'ara' }, { id: 3, lang: 'jpn' }];
  ok('track choice: ar preferred over en when both are there', P.pickByLang(tracks, (x) => x.lang, ['ar', 'en']).id === 2);
  ok('track choice: en when only en (of ar, en) is there', P.pickByLang([{ id: 5, lang: 'jpn' }, { id: 6, lang: 'English' }], (x) => x.lang, ['ar', 'en']).id === 6);
  ok('track choice: the first track when neither is there', P.pickByLang([{ id: 7, lang: 'jpn' }, { id: 8, lang: 'kor' }], (x) => x.lang, ['ar', 'en']).id === 7);
  ok('track choice: the order wins (en first → en)', P.pickByLang(tracks, (x) => x.lang, ['en', 'ar']).id === 1);
  ok('mpv slang: each with its three-letter forms, in order', eq(P.mpvLangList(['ar', 'en']), ['ar', 'ara', 'en', 'eng']) && eq(P.mpvLangList(['zh']), ['zh', 'chi', 'zho', 'chs', 'cht']) && P.mpvLangList(['ar', 'en', 'zh', 'fr', 'de']).length === 10);
  // ---- the readers of the setting
  const S = await load('player/subs.ts', STUBS);
  ok('the video\'s own track: its tag in any form', ['ara', 'ar', 'Arabic', 'العربية', 'ar-SA'].every((l) => S.langOfTrack({ lang: l, name: 'Track 1' }) === 'ar') && S.langOfTrack({ lang: 'chi', name: '' }) === 'zh');
  ok('the video\'s own track: an unknown tag → read from its name', S.langOfTrack({ lang: 'und', name: 'Arabic subtitles' }) === 'ar' && S.langOfTrack({ lang: '', name: 'show.eng.ass' }) === 'en');
  const M = await load('player/subMatch.ts', STUBS);
  const files = { 'Show - 01.ar.ass': 'ar', 'Show - 01.ara.srt': 'ar', 'Show - 01 [AR].ass': 'ar', 'Show - 01 [Arabic].ass': 'ar', 'Arabic/Show - 01.ass': 'ar', 'Show - 01.eng.forced.srt': 'en', 'Show - 01 (English).srt': 'en', 'Show - 01.chs.ass': 'zh', 'Show - 01.jpn.srt': 'ja', 'Show - 01.kor.srt': 'ko' };
  for (const [f, want] of Object.entries(files)) ok(`a file beside the video: «${f}» → ${want}`, M.langOfName(f) === want, M.langOfName(f));
  const E = await load('player/engine.ts', STUBS);
  ok('the phone\'s mpv slang from the order', E.mpvLangs(['ar', 'en']) === 'ar,ara,en,eng', E.mpvLangs(['ar', 'en']));
  // (The subtitle search and the add-on sources' lists: ranked by the ordered list, a source's «ara»/«English» understood.)
  globalThis.window ??= globalThis; globalThis.addEventListener ??= () => undefined; globalThis.removeEventListener ??= () => undefined; if (!globalThis.localStorage) { const m = new Map(); globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }
  const SR = await load('subs/search.ts', { ...STUBS, '../addons': 'module.exports = { loadIndex: async () => ({ addons: [] }), installed: () => [], moduleUrl: () => "", addonSettings: () => ({}) };', '../http': 'module.exports = { addonFetch: async () => null };' });
  const found = [{ title: 'Show - 03', language: 'English', site: 'A', episode: 3 }, { title: 'Show - 03', language: 'ara', site: 'B', episode: 3 }, { title: 'Show - 03', language: 'jpn', site: 'C', episode: 3 }];
  ok('the add-on sources\' list (rankForEpisode — rankSubs gone, S4): the first of the order wins — «ara» before «English»', eq((await SR.rankForEpisode(found, { langs: ['ar', 'en'], episode: 3 })).map((x) => x.r.site), ['B', 'A', 'C']) && eq((await SR.rankForEpisode(found, { langs: ['en', 'ar'], episode: 3 })).map((x) => x.r.site), ['A', 'B', 'C']) && !('rankSubs' in SR));
  const rk = await SR.rankForEpisode(found, { langs: ['ar', 'en'], episode: 3 });
  ok('the subtitle search (rankForEpisode, what «find subtitles automatically» picks from): Arabic first, English next', rk[0].r.site === 'B' && rk[1].r.site === 'A', rk.map((x) => [x.r.site, x.score]));
  const runSrc = fs.readFileSync(path.join(SRC, 'player/external/run.ts'), 'utf8');
  ok('a computer\'s mpv --slang from the same order (three-letter forms; the shell keeps 2–3 letter codes)', /slang: mpvLangList\(getSettings\(\)\.subLangs/.test(runSrc));
  const subtitlesSrc = fs.readFileSync(path.join(SRC, 'player/subtitles.ts'), 'utf8');
  ok('the player ranks the video\'s own tracks by the order (subPick: langsFor(subLangs) → pickSubtitle)', /langsFor\(getSettings\(\)\.subLangs/.test(subtitlesSrc) && /pickSubtitle\(all, langs/.test(subtitlesSrc));

  // ---- the page
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const port = web.address().port; const br = await chromium.launch();
  const open = async (kind, lang, stored) => {
    const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(([k, lang, theme, stored]) => {
      const any = (o) => new Proxy(o, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      if (!sessionStorage.getItem('sl-init')) { sessionStorage.setItem('sl-init', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: theme, ...(stored ? { subLangs: stored } : {}) })); localStorage.removeItem('kt.subLangsChosen'); }
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.firstrun', '1');
      if (k === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {}, titleBar: async () => null });
      else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({ addListener: async () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }) } };
    }, [kind, lang, THEME, stored]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('#player .set-subs', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(500);
    await p.evaluate(() => { const h = document.querySelector('.set-sub-head[data-sub="subtitles"]'); if (h && !document.querySelector('.set-sub[data-sub="subtitles"]').classList.contains('open')) h.click(); }); await p.waitForTimeout(300);
    return { ctx, p, errs };
  };
  const stored = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).subLangs);
  const rows = (p) => p.evaluate(() => [...document.querySelectorAll('#player .kt-sublangs .kt-sublang-row')].map((r) => r.dataset.k));
  for (const lang of LANGS) {
    const T = (en, ar) => (lang === 'ar' ? ar : en);
    // (Migration: the old default for an English app — «en» alone — becomes ar, en; a chosen list is kept.)
    { const { ctx, p } = await open('phone', 'en', ['en']); ok(`${lang}: an old default (the app's language, then English) moved to ar, en`, eq(await rows(p), ['ar', 'en']), await rows(p)); await ctx.close(); }
    { const { ctx, p } = await open('phone', 'en', ['ja', 'en']); ok(`${lang}: a list the reader chose is kept`, eq(await rows(p), ['ja', 'en']), await rows(p)); await ctx.close(); }
    for (const kind of ['phone', 'pc']) {
      const L = `${kind} ${lang}:`; const { ctx, p, errs } = await open(kind, lang, null);
      { const st = await p.evaluate(() => ({ field: !!document.querySelector('.set-sub[data-sub="subtitles"] input[placeholder="ar, en, ja"]'), list: !!document.querySelector('#player .kt-sublangs') })); const r0 = await rows(p); ok(`${L} no text field; the list in its place, default ar then en`, !st.field && st.list && eq(r0, ['ar', 'en']), { st, r0 }); }
      const look = await p.evaluate(() => { const r = [...document.querySelectorAll('#player .kt-sublang-row')]; return { names: r.map((x) => x.querySelector('.kt-sublang-name').textContent), h: r.map((x) => Math.round(x.getBoundingClientRect().height)), btn: [...document.querySelectorAll('#player .kt-sublang-row button')].map((b) => Math.round(Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))) }; });
      const min = kind === 'pc' ? 40 : 48;
      ok(`${L} rows named in the app's language with their own name`, look.names[0] === T('Arabic · العربية', 'العربية') && look.names[1] === T('English', 'الإنجليزية · English'), look.names);
      ok(`${L} targets at least ${min} px`, look.h.every((x) => x >= min) && look.btn.every((x) => x >= min), look);
      if (SHOTS) { await p.evaluate(() => { const el = document.querySelector('#player .kt-sublangs'); let sc = el.parentElement; while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement; if (sc && sc !== document.body) { const r = el.getBoundingClientRect(), q = sc.getBoundingClientRect(); sc.scrollTop += r.top - q.top - q.height / 2 + r.height / 2; } else el.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `PERF1-sublangs-${kind}-${lang}.png`) }); }
      // (Add: the sheet, common first, search, several at once.)
      await p.evaluate(() => document.querySelector('#player .kt-sublang-add').click()); await p.waitForSelector('.kt-sublang-sheet .kt-sublang-pick');
      const sh = await p.evaluate(() => ({ first: [...document.querySelectorAll('.kt-sublang-pick')].slice(0, 3).map((x) => x.dataset.lang), solid: document.querySelector('.kt-sublang-sheet').classList.contains('p12-solid'), sw: document.querySelectorAll('.kt-sublang-pick input[role=switch]').length, cb: document.querySelectorAll('.kt-sublang-pick input:not([role=switch])').length }));
      ok(`${L} the add sheet: solid, switches, the common languages first (ar, en already chosen left out)`, sh.solid && sh.sw > 20 && sh.cb === 0 && eq(sh.first, ['ja', 'ko', 'zh']), sh);
      if (SHOTS) { await p.waitForTimeout(900); await p.screenshot({ path: path.join(SHOTS, `PERF1-sublangs-add-${kind}-${lang}.png`) }); }
      await p.fill('.kt-sublang-sheet input[type=search]', lang === 'ar' ? 'اليابان' : 'japan'); await p.waitForTimeout(150);
      ok(`${L} search by name`, eq(await p.evaluate(() => [...document.querySelectorAll('.kt-sublang-pick')].map((x) => x.dataset.lang)), ['ja']));
      await p.evaluate(() => document.querySelector('.kt-sublang-pick[data-lang="ja"] input').click());
      await p.fill('.kt-sublang-sheet input[type=search]', 'fr'); await p.waitForTimeout(150); await p.evaluate(() => document.querySelector('.kt-sublang-pick[data-lang="fr"] input').click());
      await p.evaluate(() => document.querySelector('.kt-sublang-sheet [data-act="add-picked"]').click()); await p.waitForTimeout(300);
      ok(`${L} two picked at once: added at the end, in the order picked; stored as the codes list`, eq(await rows(p), ['ar', 'en', 'ja', 'fr']) && eq(await stored(p), ['ar', 'en', 'ja', 'fr']), await stored(p));
      // (Order: ↑ on Japanese → before English; remove French.)
      await p.evaluate(() => document.querySelector('#player .kt-sublang-row[data-k="ja"] .ro-up').click()); await p.waitForTimeout(200);
      await p.evaluate(() => [...document.querySelectorAll('#player .kt-sublang-row[data-k="fr"] button')].pop().click()); await p.waitForTimeout(200);
      ok(`${L} moved up and removed: the order is the priority`, eq(await stored(p), ['ar', 'ja', 'en']), await stored(p));
      ok(`${L} the Subtitles card shows the same list, the same component, kept in step`, eq(await p.evaluate(() => [...document.querySelectorAll('#sublangs .kt-sublangs .kt-sublang-row')].map((r) => r.dataset.k)), ['ar', 'ja', 'en']), await p.evaluate(() => [...document.querySelectorAll('#sublangs .kt-sublang-row')].map((r) => r.dataset.k)));
      ok(`${L} chosen by hand: remembered as chosen (no default migration later)`, await p.evaluate(() => localStorage.getItem('kt.subLangsChosen') === '1'));
      const dirOk = await p.evaluate(() => { const r = document.querySelector('#player .kt-sublang-row'); const hd = r.querySelector('.ro-handle').getBoundingClientRect(); const nm = r.querySelector('.kt-sublang-name').getBoundingClientRect(); return document.documentElement.dir === 'rtl' ? hd.left > nm.left : hd.left < nm.left; });
      ok(`${L} mirrored in Arabic (the handle at the start)`, dirOk);
      ok(`${L} no page errors`, !errs.length, errs); await ctx.close();
    }
  }
  // (A value typed before: «ara, xx» → a row for Arabic and one showing «xx».)
  { const { ctx, p } = await open('phone', 'en', ['ara', 'xx']); ok('a value typed before: parsed into rows, an unknown token kept', eq(await rows(p), ['ar', 'xx']), await rows(p)); await ctx.close(); }
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
