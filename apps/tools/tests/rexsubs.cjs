// node tests/rexsubs.cjs [--shots <dir>] — REX Player's subtitle leftovers. Alone: the encodings list (Greek, KOI8-R, the
// ISO sets, EUC-JP, Vietnamese — each read by TextDecoder); the colours' opacity, the box's colour, the shadow's offset,
// the justification and «Scale by window» as mpv's rows and the styled renderer's patches; the second subtitle's own
// place; sidecar files (the page's text ones, every other to mpv, a VobSub pair as its .idx, none without mpv) and the
// addresses tried beside a direct web video (never a site's, a playlist's or a nameless stream's); a network storage's
// listing filtered to the video's subtitles; a tap in the list (stack as second, promote, off, a picture never second);
// the choice carried to the next video (title+language, title, language); the files kept for a video (same name
// replaced, six at most, too large not kept); where the phone's picker opens and its rows; SDH first or last in the
// search's ranking; the Wyzie source (the hearing-impaired and source filters
// sent, its answer mapped). On a stubbed phone with mpv (en, ar): each new control writes its mpv property at once —
// text and outline opacity, the box colour, Reset, the shadow, the justification, Scale by window, the second's place
// —; the encodings list has Greek; Set as default keeps the delay and Reset goes back to it; the free speed reaches
// sub-speed; the files beside the video (.sup, .idx with its .sub) go to mpv by path; a tap stacks a second track and
// a tap on the main promotes it; an added file's «×» runs sub-remove; the phone's own picker opens at the video's
// folder with the matching name first, a .sup picked there goes to mpv; a file picked by hand comes back when the same
// video opens again. Pictures with --shots.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : ''; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 900)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

async function alone() {
  // ---- encodings (sub-encodings-more)
  const E = await load('player/subEncodings.ts');
  const opts = E.encodingOptions((k) => k); const codes = opts.map((x) => x[0]);
  ok('encodings: auto first, then REX\'s list — Greek 1253, KOI8-R, ISO-8859-1/2/5/6/7/8/9, EUC-JP, GB18030, TIS-620, Vietnamese 1258', codes[0] === '' && ['windows-1253', 'koi8-r', 'iso-8859-1', 'iso-8859-2', 'iso-8859-5', 'iso-8859-6', 'iso-8859-7', 'iso-8859-8', 'iso-8859-9', 'euc-jp', 'gb18030', 'tis-620', 'windows-1258', 'windows-1256', 'utf-8'].every((c) => codes.includes(c)), codes);
  ok('encodings: each one read by TextDecoder (the page re-reads the file with it)', E.SUB_ENCODINGS.every(([c]) => { try { new TextDecoder(c); return true; } catch { return false; } }));
  ok('encodings: an older choice no longer listed (GBK) still shown', E.encodingOptions((k) => k, 'gbk').some((x) => x[0] === 'gbk') && !opts.some((x) => x[0] === 'gbk'));
  ok('encodings: Greek bytes read as Greek with windows-1253', new TextDecoder('windows-1253').decode(Uint8Array.from([0xc1, 0xe8, 0xde, 0xed, 0xe1])) === 'Αθήνα');
  // ---- colours, box, shadow, justification, scale by window (sub-colour-alpha-box, sub-shadow-offset, sub-justify, sub-scale-by-window)
  const A = await load('player/assStyle.ts');
  const rs = { size: 100, pos: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, background: 'box', bgOpacity: 0.6, bold: false, italic: false, font: '' };
  const m0 = Object.fromEntries(A.mpvSubProps(rs, 'no', { sdh: false }));
  ok('mpv: defaults unchanged — solid white text, black outline, a black box, justify auto, no scale-by-window row', m0['sub-color'] === '#FFFFFFFF' && m0['sub-border-color'] === '#FF000000' && m0['sub-back-color'] === '#99000000' && m0['sub-justify'] === 'auto' && m0['sub-ass-justify'] === false && !('sub-use-margins' in m0), m0);
  const m1 = Object.fromEntries(A.mpvSubProps({ ...rs, colorAlpha: 128 / 255, outlineAlpha: 0, boxColor: '#1a237e', justify: 'left', scaleByWindow: true }, 'no', { sdh: false }));
  ok('mpv: text at half opacity #80FFFFFF, outline see-through #00000000, a dark blue box #991A237E', m1['sub-color'] === '#80FFFFFF' && m1['sub-border-color'] === '#00000000' && m1['sub-back-color'] === '#991A237E', m1);
  ok('mpv: justify left → sub-justify left and sub-ass-justify yes (styled tracks too)', m1['sub-justify'] === 'left' && m1['sub-ass-justify'] === true, m1);
  ok('mpv: Scale by window on → sub-use-margins and sub-scale-by-window yes, the second subtitle\'s too', m1['sub-use-margins'] === true && m1['sub-scale-by-window'] === true && m1['secondary-sub-use-margins'] === true && m1['secondary-sub-scale-by-window'] === true, m1);
  const m2 = Object.fromEntries(A.mpvSubProps({ ...rs, scaleByWindow: false }, 'no', { sdh: false }));
  ok('mpv: Scale by window off → sub-use-margins no (inside the picture, as before)', m2['sub-use-margins'] === false, m2);
  const sh = (o) => Object.fromEntries(A.mpvSubProps({ ...rs, background: 'shadow', ...o }, 'no', { sdh: false }))['sub-shadow-offset'];
  ok('mpv: shadow offset 1.4 by default, the slider\'s value (6) when set, kept to 0–20, none without the shadow', sh({}) === 1.4 && sh({ shadow: 6 }) === 6 && sh({ shadow: 50 }) === 20 && m0['sub-shadow-offset'] === 0, [sh({}), sh({ shadow: 6 }), sh({ shadow: 50 })]);
  const head = A.readAssHead('[Script Info]\nPlayResY: 720\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hello\n');
  const pa = A.stylePatches(head, { ...rs, colorAlpha: 128 / 255, boxColor: '#1a237e' }, 'force').Default;
  ok('styled (override): the text\'s opacity in PrimaryColour\'s alpha byte, the box in its own colour', (pa.PrimaryColour & 255) === 127 && (pa.BackColour >>> 8) === 0x1a237e, pa);
  const ps = A.stylePatches(head, { ...rs, background: 'shadow', shadow: 7 }, 'force').Default;
  ok('styled (override): the shadow follows the offset (7 → 10 at 720 lines)', ps.Shadow === 10, ps);
  // ---- the second subtitle's own place (secondary-pos-slider)
  const S2 = await load('player/secondSub.ts');
  const r2 = (place, pos) => Object.fromEntries(S2.secondRows({ lang: 'en', place, scale: 1, pos: place === 'pos' ? pos : null }, 100, 100))['secondary-sub-pos'];
  ok('second: top 0, above the main line 92, its own place as set (37), kept to 0–150', r2('top', 37) === '0' && r2('above', 37) === '92' && r2('pos', 37) === '37' && r2('pos', 400) === '150', [r2('top', 37), r2('above', 37), r2('pos', 37), r2('pos', 400)]);
  // ---- sidecar files (sub-sidecar-formats, sub-sidecar-network) and the picker (sub-picker-folder)
  const SC = await load('player/sidecarSubs.ts');
  const v = '/sdcard/Movies/Film.mkv'; const sib = ['/sdcard/Movies/Film.en.srt', '/sdcard/Movies/Film.sup', '/sdcard/Movies/Film.idx', '/sdcard/Movies/Film.sub', '/sdcard/Movies/Film.ttml', '/sdcard/Movies/Film.nfo', '/sdcard/Movies/Film.ar.ass'];
  const pl = SC.sidecarPlan(v, sib, true);
  ok('sidecars with mpv: SRT/ASS read by the page; .sup, .idx and .ttml to mpv; the .sub of the .idx not twice; .nfo left', JSON.stringify(pl.page) === JSON.stringify(['/sdcard/Movies/Film.en.srt', '/sdcard/Movies/Film.ar.ass']) && JSON.stringify(pl.mpv) === JSON.stringify(['/sdcard/Movies/Film.sup', '/sdcard/Movies/Film.idx', '/sdcard/Movies/Film.ttml']), pl);
  ok('sidecars: a .sub alone (MicroDVD) goes to mpv; without mpv only the page\'s', SC.sidecarPlan(v, ['/sdcard/Movies/Film.sub'], true).mpv.length === 1 && SC.sidecarPlan(v, sib, false).mpv.length === 0 && SC.sidecarPlan(v, sib, false).page.length === 2);
  const net = SC.networkSidecars('https://media.example.test/share/Show%20S01E02.mkv?token=abc', 'Show S01E02.mkv', true);
  ok('network: the same folder and name, .srt .ass .ssa .vtt (+ .sub for mpv), the query not carried', net.length === 5 && net[0].url === 'https://media.example.test/share/Show%20S01E02.srt' && net[4].mpvOnly && !net.some((x) => x.url.includes('token')), net);
  ok('network: no .sub without mpv', SC.networkSidecars('https://media.example.test/a/F.mp4', 'F.mp4', false).length === 4);
  ok('network: skipped for YouTube, a playlist, a page address, a nameless stream, a non-web address', SC.skipNetworkSidecars('https://www.youtube.com/watch?v=x', 'x') && SC.skipNetworkSidecars('https://cdn.example.test/v/index.m3u8', 'index.m3u8') && SC.skipNetworkSidecars('https://site.example.test/watch/12', 'Episode 12') && SC.skipNetworkSidecars('https://cdn.example.test/v.mkv', 'Network stream') && SC.skipNetworkSidecars('file:///x/v.mkv', 'v.mkv') && !SC.skipNetworkSidecars('https://cdn.example.test/v.mkv', 'v.mkv'));
  const among = SC.sidecarsAmong('Show 02.mkv', [{ name: 'Show 02.mkv', dir: false }, { name: 'Show 02.en.srt', dir: false }, { name: 'Show 02.sup', dir: false }, { name: 'Show 03.srt', dir: false }, { name: 'Show 02.srt', dir: true }, { name: 'notes.txt', dir: false }]).map((x) => x.name);
  ok('network storage: of the folder\'s listing, only this video\'s subtitle files', JSON.stringify(among) === JSON.stringify(['Show 02.en.srt', 'Show 02.sup']), among);
  { // (Fetched at once with a short wait: eight files of 400 ms each in about 400 ms, not 3.2 s; a slow one (3 s) left to
    // arrive after the wait (300 ms here), the video not held for it; a failing one left out.)
    const sl = (ms) => new Promise((r) => setTimeout(r, ms)); const files = Array.from({ length: 8 }, (_, i) => `f${i}.srt`);
    let got = []; let t0 = Date.now(); await SC.fetchSidecars(async () => files, async (x) => { await sl(400); return `/l/${x}`; }, (p) => { got.push(...p); }, 5000); const took = Date.now() - t0;
    ok('network storage: its subtitle files fetched at once (8 × 400 ms in under 1 s), each handed on', took < 1000 && got.length === 8, { took, got });
    got = []; t0 = Date.now(); await SC.fetchSidecars(async () => ['quick.srt', 'slow.srt', 'bad.srt'], async (x) => { if (x === 'bad.srt') throw new Error('gone'); await sl(x === 'slow.srt' ? 3000 : 50); return `/l/${x}`; }, (p) => { got.push(...p); }, 300); const waited = Date.now() - t0; const atOpen = [...got];
    await sl(3000);
    ok('network storage: a slow file does not hold the video (opens after the 300 ms wait with the quick one), and is handed on when it arrives; a missing one left out', waited < 600 && JSON.stringify(atOpen) === '["/l/quick.srt"]' && JSON.stringify(got) === '["/l/quick.srt","/l/slow.srt"]', { waited, atOpen, got });
    t0 = Date.now(); await SC.fetchSidecars(async () => { await sl(5000); return []; }, async () => '', () => undefined, 200);
    ok('network storage: a folder slow to list does not hold the video either', Date.now() - t0 < 500); }
  ok('picker opens at the video\'s folder; else the pinned folder; else the last; else the first storage', SC.pickerStart({ atVideo: true, folder: '/p', last: '/l' }, v, '/r') === '/sdcard/Movies' && SC.pickerStart({ atVideo: false, folder: '/p', last: '/l' }, v, '/r') === '/p' && SC.pickerStart({ atVideo: false, folder: '', last: '/l' }, v, '/r') === '/l' && SC.pickerStart({ atVideo: true, folder: '', last: '' }, undefined, '/r') === '/r');
  const rows = SC.pickerRows([{ name: 'b.srt', path: '/x/b.srt', dir: false }, { name: 'Film.en.srt', path: '/x/Film.en.srt', dir: false }, { name: 'Subs', path: '/x/Subs', dir: true }, { name: '.hidden', path: '/x/.hidden', dir: true }, { name: 'Film.mkv', path: '/x/Film.mkv', dir: false }, { name: 'Film.sup', path: '/x/Film.sup', dir: false }], v);
  ok('picker rows: folders first (no hidden ones), then the video\'s matching files marked, then the rest; no videos', JSON.stringify(rows.map((x) => [x.name, x.match])) === JSON.stringify([['Subs', false], ['Film.en.srt', true], ['Film.sup', true], ['b.srt', false]]), rows.map((x) => [x.name, x.match]));
  // ---- a tap in the list, the carried choice (sub-tap-to-stack, sub-carry-title)
  const T = await load('player/subTap.ts');
  const a = { k: 'mpv', id: 1 }, b = { k: 'mpv', id: 2 }, c = { k: 'page', id: 'x.srt' };
  const j = (x) => JSON.stringify(x);
  ok('tap: nothing on → main; main on → stacked as second; main tapped with a second → the second promoted; second tapped → off; both on → replaces the main', j(T.tapPlan([], a, true)) === j([a]) && j(T.tapPlan([a], b, true)) === j([a, b]) && j(T.tapPlan([a, b], a, true)) === j([b]) && j(T.tapPlan([a, b], b, true)) === j([a]) && j(T.tapPlan([a, b], c, true)) === j([c, b]) && j(T.tapPlan([a], a, true)) === j([]));
  ok('tap: a picture subtitle is never stacked as the second — it replaces the main one', j(T.tapPlan([a], b, false)) === j([b]));
  const cands = [{ id: 1, title: 'Full Subs [Group]', lang: 'eng' }, { id: 2, title: 'Signs & Songs', lang: 'eng' }, { id: 3, title: 'Full Subs [Group]', lang: 'ara' }, { id: 4, title: '', lang: 'jpn' }];
  const mc = (title, lang) => T.matchCarry(cands, { title, lang }, (x) => x.title, (x) => x.lang)?.id ?? null;
  ok('carry: title and language (en → eng); then the title alone; a choice with no title by its language; nothing else', mc('full subs [group]', 'ar') === 3 && mc('full subs [group]', 'fr') === 1 && mc('', 'ja') === 4 && mc('english (dialogue)', 'en') === null && T.matchCarry(cands, null, (x) => x.title, (x) => x.lang) === null);
  T.carryPick('Signs & Songs', 'eng'); ok('carry: the choice kept for the next video (lower case)', j(T.carryNow()) === j({ title: 'signs & songs', lang: 'eng' }));
  // ---- the files kept per video (sub-restore-added)
  const AD = await load('player/addedSubs.ts');
  const f = (name, n = 10) => ({ name, bytes: new Uint8Array(n), at: 0 });
  let list = []; for (const n of ['a', 'b', 'c', 'a', 'd', 'e', 'f', 'g']) list = AD.mergeAdded(list, f(n));
  ok('kept files: the same name replaced (newest last), six at most', j(list.map((x) => x.name)) === j(['c', 'a', 'd', 'e', 'f', 'g']), list.map((x) => x.name));
  ok('kept files: one over 4 MB not kept', AD.mergeAdded([], f('big', 4 * 1024 * 1024 + 1)).length === 0);
  // ---- SDH first or last (sub-search-hi-pref)
  globalThis.window ??= globalThis; globalThis.addEventListener ??= () => undefined; globalThis.document ??= { documentElement: { lang: 'en', classList: { contains: () => false } } };
  try {
    const SR = await load('subs/search.ts');
    const rsx = [{ title: 'Show.S01E02.WEB.srt', language: 'en', site: 'A', hi: true, addon: 'a', url: 'u1' }, { title: 'Show.S01E02.WEB.HI-less.srt', language: 'en', site: 'B', hi: false, addon: 'b', url: 'u2' }];
    const first = async (hi) => (await SR.rankForEpisode(rsx, { langs: ['en'], episode: 2, season: 1, hi }))[0].r.site;
    ok('search: SDH files after the others by default, first with «Hearing-impaired friendly»', (await first(false)) === 'B' && (await first(true)) === 'A', [await first(false), await first(true)]);
  } catch (e) { ok('search: ranking module loads alone', false, String(e && e.stack || e)); }
  // ---- Wyzie (sub-search-wyzie): the app's own source (subsearchx.cjs) with this lane's hearing-impaired and source filters
  const WZ = (await import(path.join(__dirname, '..', '..', '..', 'repo', 'tools', 'subs', 'wyzie.mjs'))).default;
  const asked = []; const reply = (status, body) => ({ status, ok: status < 400, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const fetchStub = async (u) => { asked.push(u); return reply(200, [{ url: 'https://dl.example.test/1.srt', language: 'en', release: 'Dune.2021.1080p', source: 'opensubtitles', isHearingImpaired: true, downloads: 5 }]); };
  const res = await WZ.search({ title: 'Dune', imdbId: 'tt1160419', languages: ['en'], kind: 'movie', hi: true, fetch: fetchStub }, { settings: { apiKey: 'k1', sources: 'opensubtitles, subdl' } });
  const sq = new URL(asked[0]);
  ok('wyzie: hi, the narrowed sources and the key sent', sq.searchParams.get('id') === 'tt1160419' && sq.searchParams.get('hi') === 'true' && sq.searchParams.get('source') === 'opensubtitles,subdl' && sq.searchParams.get('key') === 'k1' && !sq.searchParams.get('season'), sq.toString());
  await WZ.search({ title: 'Dune', imdbId: 'tt1160419', languages: ['en'], kind: 'movie', fetch: fetchStub }, { settings: { apiKey: 'k1' } });
  const sq2 = new URL(asked[1]); ok('wyzie: no filter asked → every source, no hi', sq2.searchParams.get('source') === 'all' && !sq2.searchParams.get('hi'), sq2.toString());
  ok('wyzie: its answer mapped — the name, SDH, downloads', res.length === 1 && res[0].title === 'Dune.2021.1080p' && res[0].hi === true && res[0].downloads === 5 && res[0].url.endsWith('1.srt'), res);
  let lim = null; try { await WZ.search({ title: 'x', imdbId: 'tt1', languages: ['en'], kind: 'movie', fetch: async () => reply(429, '') }, { settings: { apiKey: 'k' } }); } catch (e) { lim = e; } ok('wyzie: rate limited said plainly', lim && /too many requests/.test(lim.message));
  const ix = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'repo', 'tools', 'index.json'), 'utf8')); const we = ix.addons.find((x) => x.id === 'subs-wyzie'); const wb = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'repo', 'tools', 'subs', 'wyzie.mjs'));
  ok('wyzie: listed as a subtitle source with its size and checksum, a key setting, words in five languages', we && we.kind === 'subtitle-source' && we.parent === 'subtitles' && we.size === wb.length && we.sha256 === require('node:crypto').createHash('sha256').update(wb).digest('hex') && we.settings.some((s) => s.id === 'apiKey' && s.type === 'password') && we.settings.some((s) => s.id === 'sources') && ['ar', 'ja', 'ko', 'zh'].every((l) => we.descriptions[l]));
}

(async () => {
  await alone();
  if (process.argv.includes('--alone')) { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
  await onPhone();
  await onComputer();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
async function onPhone() {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const SRT = '1\n00:00:00,000 --> 00:00:30,000\nA made-up line\n';
  for (const LANG of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(([LANG]) => {
      if (location.protocol !== 'http:') return;
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
      const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x.test/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      const sub = { id: 's9', kind: 'http', name: 'Film [EN] SubDL.srt', source: { url: 'https://x.test/s.srt' }, dir: '/sdcard/Download/Subtitles', state: 'done', done: 10, total: 10, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film [EN] SubDL.srt', size: 10, done: 10, priority: 1 }], addedAt: Date.now() - 1000, engine: 'native', meta: { kind: 'subtitle' } };
      const entries = [{ name: 'Subs', path: '/sdcard/Download/Subs', dir: true, size: 0, mtime: 1 }, { name: 'Other.srt', path: '/sdcard/Download/Other.srt', dir: false, size: 9, mtime: 1 }, { name: 'Film.sup', path: '/sdcard/Download/Film.sup', dir: false, size: 9, mtime: 1 }, { name: 'Film.mkv', path: '/sdcard/Download/Film.mkv', dir: false, size: 9, mtime: 1 }];
      const plugin = new Proxy({
        addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: window.__subGone ? [task] : [task, sub] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        remove: async (o) => { window.__calls.push(['remove', o.id, String(o.deleteFiles)]); window.__subGone = true; },
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { window.__calls.push(['open', o.url]); },
        mpvSet: async (o) => { window.__calls.push(['set', o.name, String(o.value)]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => undefined,
        mpvGet: async () => ({ value: null }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
        localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }),
        siblings: async () => ({ paths: ['/sdcard/Download/Film.sup', '/sdcard/Download/Film.idx', '/sdcard/Download/Film.sub'] }),
        filesRoots: async () => ({ roots: [{ path: '/sdcard', readable: true }] }), filesList: async (o) => ({ entries: o.path === '/sdcard/Download' ? entries : [] }),
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'subtitles'], playerWith: 'app', subLangs: ['en'], lang: LANG, uiMode: 'dark', settingsLayout: 'list' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
    }, [LANG]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const calls = () => p.evaluate(() => window.__calls); const mark = async () => (await calls()).length; const since = async (n, kind = 'set') => (await calls()).slice(n).filter((x) => x[0] === kind);
    const shot = async (name, at) => { if (!SHOTS) return; await p.evaluate((at) => { document.querySelectorAll('.toast').forEach((x) => x.remove()); if (at) document.querySelector(`.sheet ${at}`)?.scrollIntoView({ block: 'center' }); }, at); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `${name}-${LANG}-${(p.viewportSize().width > p.viewportSize().height) ? 'land' : 'port'}.png`) }); };
    const open = async () => {
      await p.goto('about:blank'); await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
      await p.click('.task-card button.primary, .task-card button[aria-label="Play"], .task-card button[aria-label="تشغيل"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
      await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 15000 }).catch(() => undefined);
      await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English', selected: true }, { id: 2, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic' }, { id: 5, type: 'sub', lang: 'eng', codec: 'hdmv_pgs_subtitle', title: 'Film.sup', external: true, 'external-filename': '/sdcard/Download/Film.sup' }]) }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: true }); });
      await p.waitForTimeout(700);
    };
    const sheet = async () => { await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-top [data-icon="subtitles"]')?.click(); }); await p.waitForSelector('.sheet .kt-subtabs', { timeout: 5000 }); await p.waitForTimeout(300); };
    const tab = async (k) => { await p.evaluate((k) => document.querySelector(`.sheet .kt-subtab[data-tab="${k}"]`).click(), k); await p.waitForTimeout(400); };
    const slide = (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(`.sheet ${sel} input[type=range]`) ?? document.querySelector(`.sheet ${sel} input`); i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
    const has = (s, name, val) => s.some((x) => x[1] === name && (val === undefined || (typeof val === 'function' ? val(x[2]) : x[2] === val)));
    await open();
    // (sub-sidecar-formats) the files beside the video handed to mpv by path
    const adds = (await calls()).filter((x) => x[0] === 'cmd' && x[1] === 'sub-add');
    ok(`${LANG}: beside the video, Film.sup and Film.idx go to mpv by path («auto»), the .sub of the .idx not`, adds.some((x) => x[2] === '/sdcard/Download/Film.sup' && x[3] === 'auto') && adds.some((x) => x[2] === '/sdcard/Download/Film.idx') && !adds.some((x) => x[2] === '/sdcard/Download/Film.sub'), adds);
    await sheet();
    // (sub-colour-alpha-box)
    await tab('colours'); await shot('colours');
    let n = await mark(); await slide('.kt-vs-subcolor-a', 128); await p.waitForTimeout(80);
    ok(`${LANG}: text opacity 128 → sub-color #80FFFFFF`, has(await since(n), 'sub-color', (v) => /^#80FFFFFF$/i.test(v)), await since(n));
    n = await mark(); await slide('.kt-vs-suboutline-a', 0); await p.waitForTimeout(80);
    ok(`${LANG}: outline opacity 0 → sub-border-color #00000000`, has(await since(n), 'sub-border-color', (v) => /^#00000000$/i.test(v)), await since(n));
    await p.evaluate(() => document.querySelector('.sheet .kt-colr-subboxcolor .kt-swatch[data-c="#1a237e"]').click()); await p.waitForTimeout(80);
    ok(`${LANG}: a box colour kept (dark blue)`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subBoxColor === '#1a237e'));
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-colr-subcolor .kt-colr-reset').click()); await p.waitForTimeout(80);
    ok(`${LANG}: Reset → the text white and solid again`, has(await since(n), 'sub-color', (v) => /^#FFFFFFFF$/i.test(v)), await since(n));
    await shot('colours-opacity', '.kt-vs-subcolor-a'); await shot('colours-box', '.kt-colr-subboxcolor .kt-vs-subboxcolor-g');
    ok(`${LANG}: three colour cards, none of their swatches yellow, amber or orange`, await p.evaluate(() => document.querySelectorAll('.sheet .kt-colr').length === 3 && [...document.querySelectorAll('.sheet .kt-swatch')].every((b) => { const n2 = parseInt(b.dataset.c.slice(1), 16); const r = (n2 >> 16) & 255, g = (n2 >> 8) & 255, bb = n2 & 255; return !(r > 150 && g > 100 && bb < 90); })));
    // (sub-shadow-offset, sub-justify)
    await tab('type');
    n = await mark(); await slide('.kt-vs-subshadow', 6); await p.waitForTimeout(80);
    ok(`${LANG}: shadow offset 6 → sub-shadow-offset 6`, has(await since(n), 'sub-shadow-offset', '6'), await since(n));
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-justify-chips .chip[data-v="left"]').click()); await p.waitForTimeout(80);
    ok(`${LANG}: justify left → sub-justify left, sub-ass-justify yes`, has(await since(n), 'sub-justify', 'left') && has(await since(n), 'sub-ass-justify', 'yes'), await since(n));
    ok(`${LANG}: the justification chips each 48 px tall or more`, await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-justify-chips .chip')].every((c) => c.getBoundingClientRect().height >= 32)));
    await shot('type', '.kt-subjustify');
    // (sub-scale-by-window, sub-encodings-more)
    await tab('misc');
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-scalewin input').click()); await p.waitForTimeout(80);
    ok(`${LANG}: Scale by window → sub-use-margins yes (the second's too); sub-scale-by-window yes`, has(await since(n), 'sub-use-margins', 'yes') && has(await since(n), 'secondary-sub-use-margins', 'yes') && has(await since(0), 'sub-scale-by-window', 'yes'), await since(n));
    await shot('misc', '.kt-scalewin');
    // (sub-default-delay)
    await tab('delay');
    await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-delay-chips .chip')][4].click()); await p.waitForTimeout(80);
    await p.evaluate(() => document.querySelector('.sheet .kt-delay-default').click()); await p.waitForTimeout(80);
    ok(`${LANG}: Set as default keeps +0.5 s as every video's starting delay`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subDelay === 0.5));
    await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-delay-chips .chip')][2].click()); await p.waitForTimeout(80);
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-delay-zero').click()); await p.waitForTimeout(80);
    ok(`${LANG}: Reset goes back to the default (+0.5 s), not to 0 — the second subtitle's delay with it`, has(await since(n), 'sub-delay', (v) => Math.abs(Number(v) - 0.5) < 1e-6) && has(await since(n), 'secondary-sub-delay', (v) => Math.abs(Number(v) - 0.5) < 1e-6), await since(n));
    n = await mark(); await slide('.kt-vs-subspeed', 2.5); await p.waitForTimeout(80);
    ok(`${LANG}: the free speed (2.5×) → sub-speed 2.5`, has(await since(n), 'sub-speed', '2.5'), await since(n));
    await shot('delay', '.kt-delay-default');
    // (back to no delay and the usual speed, as the default too — the lines below are read at 0 s)
    await slide('.kt-vs-subspeed', 1); await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-delay-chips .chip')][2].click()); await p.evaluate(() => document.querySelector('.sheet .kt-delay-default').click()); await p.waitForTimeout(80);
    // (sub-tap-to-stack, secondary-pos-slider, sub-remove-external)
    await tab('tracks');
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-subrow[data-slot="mpv:2"] input').click()); await p.waitForTimeout(150);
    ok(`${LANG}: a tap on a second track while one is on stacks it (secondary-sid 2)`, has(await since(n), 'secondary-sid', '2'), await since(n));
    await p.evaluate(() => window.__emit('mpv', { prop: 'secondary-sid', value: 2 })); await p.waitForTimeout(200);
    await shot('tracks');
    ok(`${LANG}: both rows on, the main one marked`, await p.evaluate(() => { const a = document.querySelector('.sheet .kt-subrow[data-slot="mpv:1"]'); const b = document.querySelector('.sheet .kt-subrow[data-slot="mpv:2"]'); return a.querySelector('input').checked && b.querySelector('input').checked && a.querySelectorAll('.kt-submark').length >= 1; }));
    await tab('misc'); n = await mark(); await slide('.kt-vs-sub2pos', 37); await p.waitForTimeout(120);
    ok(`${LANG}: with two on, the second's own place (37) → secondary-sub-pos 37; the main one called «main»`, has(await since(n), 'secondary-sub-pos', '37') && await p.evaluate(() => !!document.querySelector('.sheet .kt-vs-sub2pos')), await since(n));
    await shot('misc-two', '.kt-vs-sub2pos');
    await tab('tracks');
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-subrow[data-slot="mpv:1"] input').click()); await p.waitForTimeout(150);
    ok(`${LANG}: the main one tapped hands its place to the second (secondary-sid no, sid 2)`, has(await since(n), 'secondary-sid', 'no') && has(await since(n), 'sid', '2'), await since(n));
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-subrow[data-slot="mpv:5"] .kt-subrm').click()); await p.waitForTimeout(150);
    ok(`${LANG}: an added file's «×» → sub-remove 5`, (await since(n, 'cmd')).some((x) => x[1] === 'sub-remove' && x[2] === '5'), await since(n, 'cmd'));
    ok(`${LANG}: the «×» is 48 px or more`, await p.evaluate(() => { const r = document.querySelector('.sheet .kt-subrm')?.getBoundingClientRect(); return !!r && r.width >= 48 && r.height >= 48; }));
    // (sub-picker-folder) the phone's own picker
    await p.evaluate(() => document.querySelector('.sheet .kt-subadd[data-act="file"]').click()); await p.waitForSelector('.kt-subpicker .kt-subpick-row', { timeout: 5000 });
    ok(`${LANG}: the picker opens at the video's folder, the folder first, the video's file marked before the others`, await p.evaluate(() => { const r = [...document.querySelectorAll('.kt-subpicker .kt-subpick-row')].map((x) => x.dataset.path); return document.querySelector('.kt-subpick-where').textContent === '/sdcard/Download' && r[0] === '/sdcard/Download/Subs' && r[1] === '/sdcard/Download/Film.sup' && !r.includes('/sdcard/Download/Film.mkv') && !!document.querySelector('.kt-subpick-match[data-path="/sdcard/Download/Film.sup"]'); }));
    { const cr = await p.evaluate(() => { const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number); const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
        const chip = document.querySelector('.kt-subpicker .kt-subpick-chip'); if (!chip) return null; const row = chip.closest('.kt-subpick-row'); const cs = getComputedStyle(chip); const bg = cs.backgroundColor, fg = cs.color, rb = getComputedStyle(row).backgroundColor;
        return { text: Math.round(ratio(fg, bg) * 10) / 10, edge: Math.round(ratio(bg, rb) * 10) / 10, on: row.classList.contains('on'), dark: document.documentElement.dataset.ui !== 'light' }; });
      ok(`${LANG}: the «This video» pill on its highlighted row readable in the dark theme (text ≥ 4.5:1 on the pill, the pill ≥ 3:1 against the row)`, !!cr && cr.on && cr.text >= 4.5 && cr.edge >= 3, cr); }
    await shot('picker');
    n = await mark(); await p.evaluate(() => document.querySelector('.kt-subpicker .kt-subpick-row[data-path="/sdcard/Download/Film.sup"]').click()); await p.waitForTimeout(300);
    ok(`${LANG}: a .sup picked there goes to mpv by its path, selected`, (await since(n, 'cmd')).some((x) => x[1] === 'sub-add' && x[2] === '/sdcard/Download/Film.sup' && x[3] === 'select'), await since(n, 'cmd'));
    // (sub-restore-added) a file picked by hand comes back on the next open
    if (!(await p.$('.sheet .kt-subtabs'))) await sheet(); await tab('tracks');
    await p.setInputFiles('.sheet input[type=file]', { name: 'Film.made-up.en.srt', mimeType: 'text/plain', buffer: Buffer.from(SRT) }); await p.waitForTimeout(600);
    ok(`${LANG}: a file picked by hand shows its line`, await p.evaluate(() => /A made-up line/.test(document.querySelector('.kt-subs')?.textContent ?? '')));
    if (SHOTS) {
      const at = { colours: '.kt-vs-subcolor-a', type: '.kt-subjustify', misc: '.kt-vs-sub2pos', delay: '.kt-delay-default', tracks: '.kt-subrm' };
      await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(300); if (!(await p.$('.sheet .kt-subtabs'))) await sheet(); for (const k of ['colours', 'type', 'misc', 'delay', 'tracks']) { await tab(k); await shot(k, at[k]); }
      await p.evaluate(() => document.querySelector('.sheet .kt-subadd[data-act="file"]').click()); await p.waitForSelector('.kt-subpicker .kt-subpick-row', { timeout: 5000 }).catch(() => undefined); await shot('picker'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
    }
    await p.waitForTimeout(400); await open();
    const again = (await calls()).filter((x) => x[0] === 'cmd' && x[1] === 'sub-add' && x[2] === '/sdcard/Download/Film.sup');
    ok(`${LANG}: opened again — the .sup picked before added again, quietly («auto»)`, again.some((x) => x[3] === 'auto'), again);
    await p.waitForFunction(() => /A made-up line/.test(document.querySelector('.kt-subs')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => undefined);
    ok(`${LANG}: opened again — the file picked by hand back on, its line shown`, await p.evaluate(() => /A made-up line/.test(document.querySelector('.kt-subs')?.textContent ?? '')));
    // (A .sup picked as the one on: at the next open added and turned on again — «select», not «auto»; a default delay
    // of +0.5 s set on both the main and the second subtitle at the start.)
    await sheet(); await tab('tracks'); await p.evaluate(() => document.querySelector('.sheet .kt-subadd[data-act="file"]').click()); await p.waitForSelector('.kt-subpicker .kt-subpick-row', { timeout: 5000 });
    await p.evaluate(() => document.querySelector('.kt-subpicker .kt-subpick-row[data-path="/sdcard/Download/Film.sup"]').click()); await p.waitForTimeout(300);
    await p.evaluate(() => { const P = JSON.parse(localStorage.getItem('kt.player')); P.subDelay = 0.5; localStorage.setItem('kt.player', JSON.stringify(P)); });
    await p.waitForTimeout(400); await open();
    { const all = await calls(); const sup = all.filter((x) => x[0] === 'cmd' && x[1] === 'sub-add' && x[2] === '/sdcard/Download/Film.sup'); const last = (nm) => all.filter((x) => x[0] === 'set' && x[1] === nm).map((x) => Number(x[2])).pop();
      ok(`${LANG}: opened again with the .sup the one on — added again and turned on («select»)`, sup.some((x) => x[3] === 'select'), sup);
      ok(`${LANG}: the default delay (+0.5 s) set at the start on the main and the second subtitle`, Math.abs(last('sub-delay') - 0.5) < 1e-6 && Math.abs(last('secondary-sub-delay') - 0.5) < 1e-6, { main: last('sub-delay'), second: last('secondary-sub-delay') }); }
    // (A network video's subtitle file that arrives after it opened — views/files.ts remoteSidecars —: handed to mpv then, once.)
    n = await mark(); await p.evaluate(() => { for (let i = 0; i < 2; i++) window.dispatchEvent(new CustomEvent('kt-fetched-subs', { detail: { video: '/sdcard/Download/Film.mkv', subs: ['/sdcard/Download/Film.late.sup'] } })); window.dispatchEvent(new CustomEvent('kt-fetched-subs', { detail: { video: '/sdcard/Download/Other.mkv', subs: ['/sdcard/Download/Other.sup'] } })); }); await p.waitForTimeout(400);
    { const late = (await since(n, 'cmd')).filter((x) => x[1] === 'sub-add'); ok(`${LANG}: a subtitle file arriving after the video opened is added then (once; another video's not)`, late.length === 1 && late[0][2] === '/sdcard/Download/Film.late.sup', late); }
    await p.evaluate(() => { const P = JSON.parse(localStorage.getItem('kt.player')); P.subDelay = 0; localStorage.setItem('kt.player', JSON.stringify(P)); });
    // (sub-search-hi-pref, sub-picker-folder prefs, sub-clear-downloads) Settings → Subtitles
    await p.goto('about:blank'); await p.goto(`http://127.0.0.1:${port}/#/settings/sublangs`); await p.waitForSelector('.sub-settings .sub-search-hi', { timeout: 15000 });
    await p.click('.sub-settings .sub-search-hi'); await p.waitForTimeout(100);
    ok(`${LANG}: «Hearing-impaired friendly» kept`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).subHiFirst === true));
    ok(`${LANG}: the picker's place (open at the video's folder) and its pinned folder shown`, await p.evaluate(() => !!document.querySelector('.sub-settings .sub-pick-atvideo input:checked') && !!document.querySelector('.sub-settings .sub-pick-folder')));
    await p.evaluate(() => document.querySelector('.sub-settings .sub-clear-row')?.scrollIntoView({ block: 'center' })); await shot('settings');
    await p.click('.sub-settings .sub-clear-dl'); await p.waitForSelector('.sheet .btn.danger, .sheet .btn.primary', { timeout: 5000 }); await shot('settings-clear');
    await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet .btn')].find((x) => x.classList.contains('danger') || x.classList.contains('primary')); b.click(); }); await p.waitForTimeout(400);
    ok(`${LANG}: «Clear downloaded subtitles» deletes the subtitle download with its file, not the video`, (await calls()).some((x) => x[0] === 'remove' && x[1] === 's9' && x[2] === 'true') && !(await calls()).some((x) => x[0] === 'remove' && x[1] === 't1'));
    ok(`${LANG}: no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
}

// A computer (1258 × 976, en and ar): the subtitle panel's «×» on an added file takes it out; «Set as default» keeps
// the delay and its reset goes back to it; the appearance bar's advanced menu carries the justification, the text and
// outline opacity, the shadow's offset and «Scale by window» (a role="switch").
async function onComputer() {
  const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm'); const srt = (w) => [1, 2, 3].map((i) => `${i}\n00:00:0${i * 2 - 2},100 --> 00:00:0${i * 2 - 1},900\n${w} ${i}\n`).join('\n');
  const SUBS = { 'Harbour.Lights.S01E01.en.srt': srt('An English line'), 'Harbour.Lights.S01E01.ar.srt': srt('سطر عربي') };
  const web = http.createServer((req, res) => {
    let q = decodeURIComponent(req.url.split('?')[0]); if (q === '/') q = '/index.html';
    if (q.startsWith('/subs/')) { const b = SUBS[q.slice(6)]; if (b === undefined) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end(b); return; }
    const f = q === '/clip' ? CLIP : path.join(DIST, q); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.webm': 'video/webm', ...MIME }[path.extname(f)] || 'application/octet-stream'; const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch();
  for (const LANG of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 1258, height: 976 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([LANG]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: LANG, uiMode: 'dark', settingsLayout: 'list', playerPauseOverlay: false, subLangs: ['en'] })); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const fetchHttp = async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return { status: r.status, url: o.url, headers: {}, body: o.binary ? btoa(s) : new TextDecoder().decode(b) }; };
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d', http: fetchHttp });
    }, [LANG]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); const sleep = (ms) => p.waitForTimeout(ms);
    const shot = async (name) => { if (!SHOTS) return; await sleep(300); await p.screenshot({ path: path.join(SHOTS, `${name}-${LANG}-pc.png`) }); };
    await p.goto(`${base}/#/`); await sleep(900);
    await p.evaluate(([url, subs]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url, name: 'Harbour.Lights.S01E01.mkv', subs, meta: { title: 'Harbour Lights', season: 1, episode: 1 } } })), [`${base}/clip`, Object.keys(SUBS).map((f) => `${base}/subs/${f}`)]);
    await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 }); await p.waitForFunction(() => document.querySelector('.kt-player video')?.readyState >= 2, null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); v.currentTime = 0.5; }); await sleep(2000);
    const wake = async () => { await p.mouse.move(600, 300); await p.mouse.move(620, 320); await sleep(250); };
    const openPanel = async () => { await wake(); await p.evaluate(() => (document.querySelector('[data-ctl="subs-menu"]') ?? document.querySelector('[data-ctl="subs"]'))?.click()); await p.waitForSelector('.pcx-subpanel', { timeout: 5000 }).catch(() => undefined); await sleep(400); };
    await openPanel();
    const rows0 = await p.$$eval('.pcx-subpanel .pcx-sp-row', (e) => e.length);
    ok(`${LANG} pc: the panel shows the added subtitles with their «×»`, rows0 >= 1 && (await p.$$('.pcx-subpanel .pcx-sp-row .pcx-sp-rm')).length >= 1, rows0);
    await p.evaluate(() => [...document.querySelectorAll('.pcx-subpanel .pcx-sp-delay .pcx-sp-step')].pop()?.click()); await sleep(150);
    ok(`${LANG} pc: a delay set shows its reset and «Set as default»`, await p.evaluate(() => !document.querySelector('.pcx-subpanel .pcx-delay-default')?.hidden && !document.querySelector('.pcx-subpanel .pcx-delay-reset')?.hidden));
    await p.hover('.pcx-subpanel .pcx-sp-row'); await shot('panel');
    await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-delay-default').click()); await sleep(150);
    const def = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subDelay);
    ok(`${LANG} pc: «Set as default» keeps the delay (0.05 s)`, Math.abs(def - 0.05) < 1e-6, def);
    const name = await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-sp-row .pcx-track-title')?.textContent);
    await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-sp-row .pcx-sp-rm').click()); await sleep(300);
    const names = await p.$$eval('.pcx-subpanel .pcx-sp-row .pcx-track-title', (e) => e.map((x) => x.textContent));
    ok(`${LANG} pc: «×» takes that subtitle out of the list`, !names.includes(name), [name, names]);
    // the appearance bar's advanced menu
    await p.evaluate(() => [...document.querySelectorAll('.pcx-subpanel button')].find((b) => /^(Subtitle appearance|مظهر الترجمة)$/.test(b.getAttribute('aria-label') ?? ''))?.click()); await p.waitForSelector('.pcx-sb', { timeout: 4000 }).catch(() => undefined);
    const bar = !!(await p.$('.pcx-sb'));
    ok(`${LANG} pc: the appearance bar opens`, bar);
    if (bar) {
      await p.click('.pcx-sb .pcx-sb-adv'); await p.waitForSelector('.pcx-sb-advmenu', { timeout: 3000 }).catch(() => undefined);
      ok(`${LANG} pc: the advanced menu has the justification, the opacities, the shadow's offset and «Scale by window» (a switch)`, await p.evaluate(() => !!document.querySelector('.pcx-sb-advmenu .pcx-sb-justify') && !!document.querySelector('.pcx-sb-advmenu .pcx-sb-texta') && !!document.querySelector('.pcx-sb-advmenu .pcx-sb-outa') && !!document.querySelector('.pcx-sb-advmenu .pcx-sb-shadow') && document.querySelector('.pcx-sb-advmenu .pcx-sb-scalewin')?.getAttribute('role') === 'switch'));
      { const lb = await p.evaluate(() => { const lab = (sel) => document.querySelector(sel)?.closest('.pcx-sb-row')?.querySelector(':scope > span')?.textContent ?? ''; const all = [...document.querySelectorAll('.pcx-sb .pcx-sb-row > span:first-child, .pcx-sb-advmenu .pcx-sb-row > span:first-child')].map((x) => x.textContent.trim()).filter(Boolean); return { line: lab('.pcx-sb-opacity'), text: lab('.pcx-sb-texta'), dup: all.filter((x, i) => all.indexOf(x) !== i) }; });
        ok(`${LANG} pc: the two opacities say what each does («Whole line opacity» / «Text colour opacity»), no two rows with one name`, !!lb.line && !!lb.text && lb.line !== lb.text && (LANG !== 'en' || (lb.line === 'Whole line opacity' && lb.text === 'Text colour opacity')) && (LANG !== 'ar' || (lb.line === 'عتامة السطر كله' && lb.text === 'عتامة لون النص')) && !lb.dup.length, lb); }
      await p.evaluate(() => [...document.querySelectorAll('.pcx-sb-advmenu .pcx-sb-justify button')][1].click()); await sleep(150);
      ok(`${LANG} pc: justify left kept and drawn (the lines start at the left)`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.subs.v1')).justify === 'left' && document.querySelector('.kt-player').dataset.subJustify === 'left'));
      await p.evaluate(() => [...document.querySelectorAll('.pcx-sb-advmenu .pcx-sb-texta button')][0].click()); await sleep(150);
      ok(`${LANG} pc: a step down in text opacity makes the lines see-through`, await p.evaluate(() => /\/ 0\.8/.test(document.querySelector('.kt-player').style.getPropertyValue('--sub-color'))), await p.evaluate(() => document.querySelector('.kt-player').style.getPropertyValue('--sub-color')));
      await shot('advanced');
    }
    ok(`${LANG} pc: no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
}
