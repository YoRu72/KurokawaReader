// Skip segments merged (src/player/segments.ts, chapterKinds.ts, segSources.ts), table-driven: the chapter title
// table in several languages (and what it must not take); a file's chapters (a clip made here by ffmpeg with
// chapters, read back by ffprobe) as segments; the merge vectors — a placeholder length, the first source per kind,
// a service measured on another cut (outside the tolerance) dropped and one inside kept, overlapping ranges cut to
// the free side, clamping to the file, the minimum and maximum lengths, parts that touch joined —; the active part
// and the grace; where a skip lands (the scene after the credits, else their end and the next episode offered); the
// timestamp service with a fake server — never asked with an empty address, its address built, both answer shapes,
// a 4 s limit, a failure as nothing — and the cache per title and episode; the sources' consensus (self-contradicting
// and outvoted parts dropped); untitled openings and endings told by the chapters' shape; the TV and film services
// (by IMDb id) on a stand-in server.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const brief = (l) => l.map((s) => `${s.kind}${s.of ? '/' + s.of : ''}@${s.start}-${s.end}:${s.source}`);

(async () => {
  const G = await load('player/segments.ts'); const C = await load('player/chapterKinds.ts'); const P = await load('player/segSources.ts');

  // ---- the chapter title table
  const titles = [
    ['Opening', 'intro'], ['OP', 'intro'], ['OP2', 'intro'], ['Opening Theme 02', 'intro'], ['[Opening]', null], ['Chapter 2 - Opening', 'intro'], ['Opening (Creditless)', 'intro'],
    ['オープニング', 'intro'], ['오프닝', 'intro'], ['片头曲', 'intro'], ['片頭', 'intro'], ['المقدمة', 'intro'], ['الشارة الافتتاحية', 'intro'], ['Vorspann', 'intro'], ['Apertura', 'intro'],
    ['Ending', 'outro'], ['ED', 'outro'], ['ED 1', 'outro'], ['End Credits', 'outro'], ['Credits', 'outro'], ['エンディング', 'outro'], ['スタッフロール', 'outro'], ['엔딩', 'outro'], ['片尾', 'outro'], ['شارة النهاية', 'outro'], ['Abspann', 'outro'], ['Générique de fin', 'outro'], ['Титры', 'outro'],
    ['Recap', 'recap'], ['Previously On', 'recap'], ['前回のあらすじ', 'recap'], ['지난 이야기', 'recap'], ['前情提要', 'recap'], ['ملخص الحلقة السابقة', 'recap'], ['Rückblick', 'recap'],
    ['Preview', 'preview'], ['Next Episode', 'preview'], ['次回予告', 'preview'], ['예고', 'preview'], ['下集预告', 'preview'], ['إعلان الحلقة القادمة', 'preview'], ['Vorschau', 'preview'],
    ['Post-Credits Scene', 'post'], ['After Credits', 'post'], ['Cパート', 'post'],
    ['Mixed OP', 'mixedIntro'], ['Mixed Credits', 'mixedOutro'],
    ['Intro', 'weakIntro'], ['Prologue', 'weakIntro'],
    ['[SponsorBlock]: Sponsor', 'sponsor'], ['[SponsorBlock] Self-promotion', 'sponsor'], ['Opening - Kirameki no Uta', 'intro'], ['OP: Song', 'intro'], ['ED「夢」', 'outro'], ['Recap | the story so far', 'recap'], ['Ending – Credits', 'outro'],
    ['Part A', null], ['Chapter 3', null], ['Opening Night', null], ['The Ending of Everything', null], ['Aパート', null], ['', null], ['Episode', null],
  ];
  const wrong = titles.filter(([t, k]) => C.chapterKind(t) !== k).map(([t, k]) => [t, k, C.chapterKind(t)]);
  ok(`chapter titles: ${titles.length} in en, ja, ko, zh, ar, de, es, fr, ru read right (a whole title, never a word inside one)`, wrong.length === 0, wrong);

  const ch = (list, d) => C.chapterSegments(list.map(([s, t]) => ({ start: s, title: t })), d);
  { const s = ch([[0, 'Prologue'], [90, 'Opening'], [180, 'Part A'], [1260, 'Ending'], [1350, 'Preview']], 1380);
    ok('chapters: each runs to the next one\'s start, the last to the end; a bare «Prologue» ignored when «Opening» is there', JSON.stringify(brief(s)) === JSON.stringify(['intro@90-180:chapters', 'outro@1260-1350:chapters', 'preview@1350-1380:chapters']), brief(s)); }
  { const s = ch([[0, 'Intro'], [80, 'Part A']], 1400); ok('chapters: a bare «Intro» counts when no chapter says «Opening» (less sure)', s.length === 1 && s[0].kind === 'intro' && s[0].confidence < 0.9, s); }
  { const s = C.chapterSegments([{ start: 12, end: 40, title: '[SponsorBlock]: Sponsor' }], 300);
    ok('a sponsor chapter: kept even alone, its own end, its words', s.length === 1 && s[0].kind === 'sponsor' && s[0].end === 40 && s[0].label === 'Sponsor', s); }
  { const s = G.merge([C.chapterSegments([{ start: 0, title: 'Intro' }, { start: 10, end: 14, title: '[SponsorBlock]: Sponsor' }, { start: 14, title: 'Main' }], 60)], 60);
    ok('a 60 s video: its sponsor stretch (4 s) kept; no episode parts on a clip that short', JSON.stringify(brief(s)) === JSON.stringify(['sponsor@10-14:chapters']), brief(s)); }
  ok('chapters: one chapter, or no length → none', ch([[0, 'Opening']], 1400).length === 0 && ch([[0, 'Opening'], [90, 'A']], 0).length === 0);

  // (A clip made here with chapters, read back by ffprobe — as the player reads a file's.)
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-skipmerge-'));
  try {
    fs.writeFileSync(path.join(MEDIA, 'meta.txt'), ';FFMETADATA1\n' + [[0, 10, 'Cold open'], [10, 40, 'オープニング'], [40, 120, 'Part A'], [120, 150, 'Ending'], [150, 160, 'Next Episode']].map(([a, b, tt]) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${a * 1000}\nEND=${b * 1000}\ntitle=${tt}\n`).join(''));
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:size=64x36:rate=2', '-i', path.join(MEDIA, 'meta.txt'), '-map_metadata', '1', '-map_chapters', '1', '-t', '160', '-c:v', 'libvpx', '-b:v', '20k', path.join(MEDIA, 'ch.webm')]);
    const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_chapters', '-show_format', path.join(MEDIA, 'ch.webm')]).toString());
    const chapters = pr.chapters.map((c) => ({ start: Number(c.start_time), end: Number(c.end_time), title: c.tags?.title ?? '' })); const dur = Number(pr.format.duration);
    const s = G.merge([C.chapterSegments(chapters, dur)], dur);
    ok('a clip with chapters (ffmpeg): intro 10–40, credits 120–150, preview 150–160 from the file', JSON.stringify(s.map((x) => [x.kind, Math.round(x.start), Math.round(x.end)])) === JSON.stringify([['intro', 10, 40], ['outro', 120, 150], ['preview', 150, 160]]), { chapters, s });
  } catch (e) { console.log('ffmpeg/ffprobe not available — the clip part skipped', String(e.message).slice(0, 120)); }
  fs.rmSync(MEDIA, { recursive: true, force: true });

  // ---- the merge vectors
  const seg = (kind, start, end, source, o = {}) => ({ kind, start, end, source, confidence: 0.8, ...o });
  const D = 1420;
  const vectors = [
    ['a placeholder length (120 s): nothing', [[seg('intro', 0, 30, 'chapters')]], 120, []],
    ['one source: kept as it is', [[seg('intro', 60, 150, 'timestamps')]], D, ['intro@60-150:timestamps']],
    ['per kind the first source wins: chapters\' intro over the service\'s, the service fills the outro', [[seg('intro', 62, 151, 'chapters')], [seg('intro', 60, 150, 'timestamps'), seg('outro', 1300, 1390, 'timestamps')]], D, ['intro@62-151:chapters', 'outro@1300-1390:timestamps']],
    ['our fingerprint fills only what the others lack', [[seg('recap', 0, 40, 'fingerprint'), seg('intro', 70, 160, 'fingerprint')], [seg('intro', 60, 150, 'timestamps')]], D, ['recap@0-40:fingerprint', 'intro@60-150:timestamps']],
    ['a mixed intro counts as the intro (the chapters\' intro wins it)', [[seg('intro', 60, 150, 'chapters')], [seg('mixed', 61, 149, 'timestamps', { of: 'intro' })]], D, ['intro@60-150:chapters']],
    ['the service measured on a cut 20 s longer: dropped', [[seg('intro', 60, 150, 'timestamps', { measuredOn: D + 20 })]], D, []],
    ['…10 s longer (inside its 1 %, 14.2 s): kept', [[seg('intro', 60, 150, 'timestamps', { measuredOn: D + 10 })]], D, ['intro@60-150:timestamps']],
    ['…a 2-hour film measured 60 s off (inside 1 %, 72 s): kept', [[seg('outro', 6800, 7100, 'timestamps', { measuredOn: 7260 })]], 7200, ['outro@6800-7100:timestamps'], true],
    ['overlap: the higher source keeps its range, the other cut to its free side', [[seg('intro', 60, 150, 'chapters')], [seg('recap', 0, 90, 'timestamps')]], D, ['recap@0-60:timestamps', 'intro@60-150:chapters']],
    ['overlap leaving under 5 s: dropped', [[seg('intro', 60, 150, 'chapters')], [seg('recap', 57, 152, 'timestamps')]], D, ['intro@60-150:chapters']],
    ['clamped to the file: an end past it → the end; an open end → the end', [[seg('outro', 1350, 1500, 'timestamps'), seg('preview', 1400, Infinity, 'fingerprint')]], D, ['outro@1350-1420:timestamps']],
    ['…a start past the end: dropped; a start below 0 → 0', [[seg('intro', -3, 50, 'timestamps'), seg('outro', 1500, 1600, 'timestamps')]], D, ['intro@0-50:timestamps']],
    ['under 5 s: dropped', [[seg('recap', 10, 14, 'chapters')]], D, []],
    ['over 240 s: dropped (an act, not an intro)', [[seg('intro', 0, 300, 'chapters')]], D, []],
    ['…a film\'s credits may run 10 min', [[seg('outro', 6600, 7200, 'chapters')]], 7200, ['outro@6600-7200:chapters'], true],
    ['parts of one kind 1 s apart: joined', [[seg('outro', 1200, 1260, 'timestamps'), seg('outro', 1261, 1300, 'timestamps')]], D, ['outro@1200-1300:timestamps']],
    ['nonsense (NaN, end before start): dropped', [[seg('intro', NaN, 50, 'timestamps'), seg('outro', 900, 800, 'timestamps')]], D, []],
    ['a post-credits scene kept beside the credits', [[seg('outro', 1300, 1390, 'chapters'), seg('post', 1390, 1420, 'chapters')]], D, ['outro@1300-1390:chapters', 'post@1390-1420:chapters']],
  ];
  for (const [name, lists, d, want, film] of vectors) { const got = brief(G.merge(lists, d, !!film)); ok(`merge: ${name}`, JSON.stringify(got) === JSON.stringify(want), got); }
  ok('the tolerance: 4 s, or 1 % of a long file', G.tolerance(300) === 4 && G.tolerance(7200) === 72);

  // ---- the active part, labels, where a skip lands
  const L = G.merge([[seg('intro', 60, 150, 'chapters'), seg('outro', 1300, 1390, 'chapters'), seg('post', 1395, 1420, 'chapters')]], D);
  ok('active: start ≤ t < end', G.activeAt(L, 60)?.kind === 'intro' && G.activeAt(L, 150) === null && G.activeAt(L, 59.9) === null);
  ok('active: a post-credits scene is never a button', G.activeAt(L, 1400) === null);
  const L2 = G.merge([[seg('intro', 60, 150, 'chapters'), seg('intro', 151.5, 170, 'chapters')]], D);
  ok('active: the same kind starting within 2 s takes over (the grace)', G.activeAt(L2, 150.5, L2[0]) === L2[1] && G.activeAt(L2, 150.5, null) === null);
  ok('labels: Skip intro / recap / credits / preview; a mixed outro → credits', ['intro', 'recap', 'outro', 'preview'].map((k) => G.labelKey({ kind: k })).join() === 'skipIntro,skipRecap,skipCredits,skipPreview' && G.labelKey({ kind: 'mixed', of: 'outro' }) === 'skipCredits' && G.labelKey({ kind: 'mixed' }) === 'skipPart');
  const outro = L.find((s) => s.kind === 'outro');
  ok('skip the credits with a scene after them → the scene\'s start', JSON.stringify(G.skipTarget(L, outro, D)) === JSON.stringify({ to: 1395, scene: true, offerNext: false }));
  const L3 = G.merge([[seg('outro', 1300, 1390, 'chapters')]], D);
  ok('…with none → their end, and the next episode offered', JSON.stringify(G.skipTarget(L3, L3[0], D)) === JSON.stringify({ to: 1390, scene: false, offerNext: true }));
  ok('skip the intro → its end (no next episode)', JSON.stringify(G.skipTarget(L, L[0], D)) === JSON.stringify({ to: 150, scene: false, offerNext: false }));
  const L4 = G.merge([[seg('outro', 1350, 1420, 'chapters')]], D); ok('a skip never lands past the last moment', G.skipTarget(L4, L4[0], D).to < D);

  // ---- the timestamp service, with a fake server
  const asked = []; let mode = 'ours';
  const srv = http.createServer((req, res) => {
    asked.push(req.url);
    if (mode === 'slow') return; // never answers
    if (mode === 'fail') { res.writeHead(500); res.end(); return; }
    const body = mode === 'ours' ? { duration: 1420, segments: [{ kind: 'op', start: 60, end: 150 }, { kind: 'ed', start: 1300, end: 1390, confidence: 0.95 }, { kind: 'weird', start: 1, end: 9 }] }
      : { found: true, results: [{ skipType: 'op', interval: { startTime: 61, endTime: 151 }, episodeLength: 1421 }, { skipType: 'mixed-ed', interval: { startTime: 1301, endTime: 1391 }, episodeLength: 1421 }] };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body));
  }).listen(0);
  const BASE = `http://127.0.0.1:${srv.address().port}`;
  const fetcher = (url, o) => new Promise((resolve, reject) => { const r = http.get(url, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }); r.on('error', reject); setTimeout(() => { r.destroy(); reject(new Error('timeout')); }, o.timeoutMs); });
  let base = '';
  const prov = P.timestampsProvider({ base: () => base, fetch: fetcher, malOf: async (id) => id + 1000, online: () => true });
  const q = { key: 'al:5:3', listId: 5, episode: 3, duration: 1420, film: false, chapters: [] };
  ok('the service: no address given to it (switched off) → nothing asked at all', (await prov.find(q)).length === 0 && asked.length === 0);
  base = BASE;
  const got = await prov.find(q);
  ok('…an address: asked as base/list/episode?duration=', asked[0] === '/5/3?duration=1420', asked);
  ok('…our answer read (op → intro, ed → outro, an unknown type left out, its length kept)', JSON.stringify(brief(got)) === JSON.stringify(['intro@60-150:timestamps', 'outro@1300-1390:timestamps']) && got[0].measuredOn === 1420 && got[1].confidence === 0.95, got);
  base = `${BASE}/v2/{mal}/{episode}?len={duration}`; mode = 'common';
  const got2 = await prov.find(q);
  ok('…a template with {mal} {episode} {duration} filled', asked[1] === '/v2/1005/3?len=1420', asked);
  ok('…the common answer shape read (mixed-ed → a mixed outro)', JSON.stringify(brief(got2)) === JSON.stringify(['intro@61-151:timestamps', 'mixed/outro@1301-1391:timestamps']), got2);
  ok('…no list id or no episode → nothing asked', (await prov.find({ ...q, listId: undefined })).length === 0 && (await prov.find({ ...q, episode: undefined })).length === 0 && asked.length === 2);
  ok('…an address that is not http(s) → nothing asked', P.lookupUrl('file:///etc/x', { listId: 1, episode: 1, duration: 9 }) === null && P.lookupUrl('javascript:alert(1)', { listId: 1, episode: 1, duration: 9 }) === null);
  const off = P.timestampsProvider({ base: () => BASE, fetch: fetcher, online: () => false }); ok('…offline → nothing asked', (await off.find(q)).length === 0 && asked.length === 2);
  mode = 'fail'; base = BASE; ok('…a server error → nothing', (await prov.find(q)).length === 0);
  mode = 'slow'; const t0 = Date.now(); const slow = await prov.find(q); const took = Date.now() - t0;
  ok(`…no answer → given up at 4 s (${took} ms)`, slow.length === 0 && took >= 3900 && took < 5000, took);
  ok('the fingerprint slot (P11) finds nothing yet', (await P.fingerprintProvider().find(q)).length === 0);

  // ---- the shared skip-times source: on by default at its built-in address; the request as the released player made it
  const pr = await (async () => { const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
    // (A page that takes anything: the settings' look applied to nothing.)
    const anything = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'contains' ? () => false : anything()), set: () => true, apply: () => anything() });
    globalThis.window = globalThis.window || globalThis; globalThis.document = globalThis.document || anything();
    const out = await esb.build({ stdin: { contents: "export * from './player/skipPrefs'; export { updateSettings } from './settings'; export { updatePrefs } from './player/prefs';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
    const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; })();
  const DEF = pr.DEFAULT_SKIP_SOURCE;
  ok('the shared source: on by default, at its built-in https address', pr.segmentService() === DEF && /^https:\/\//.test(DEF) && /\{mal\}/.test(DEF) && /\{episode\}/.test(DEF) && /\{duration\}/.test(DEF));
  pr.updateSettings({ playerSkip: { shared: false } }); ok('…switched off → nothing asked', pr.segmentService() === '');
  pr.updateSettings({ playerSkip: { base: '' } }); ok('…an empty address → the built-in one (not off)', pr.segmentService() === DEF && pr.customSkipSource() === '');
  pr.updateSettings({ playerSkip: { base: BASE + '/y', shared: false } }); ok('…switched off with an address of one\'s own → nothing asked', pr.segmentService() === '');
  pr.updateSettings({ playerSkip: { base: BASE + '/x/{episode}' } }); ok('…an address of one\'s own used', pr.segmentService() === BASE + '/x/{episode}');
  pr.updateSettings({ playerSkip: {} });
  mode = 'common'; const nShape = asked.length;
  const viaDefault = P.timestampsProvider({ base: () => DEF.replace(/^https:\/\/[^/]+/, BASE), fetch: fetcher, malOf: async (id) => id + 1000, online: () => true });
  const gotDef = await viaDefault.find(q);
  ok('the default request (on a stand-in): MAL id and episode in the path, op/ed/mixed-op/mixed-ed/recap asked, the length rounded', asked[nShape] === '/v2/skip-times/1005/3?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&types[]=recap&episodeLength=1420', asked[nShape]);
  ok('…its answer read (found, results, skipType, interval, episodeLength)', gotDef.length === 2 && gotDef[0].kind === 'intro' && gotDef[1].kind === 'mixed', gotDef);
  ok('…no MAL id for the title → nothing asked', (await P.timestampsProvider({ base: () => DEF.replace(/^https:\/\/[^/]+/, BASE), fetch: fetcher, malOf: async () => undefined, online: () => true }).find(q)).length === 0 && asked.length === nShape + 1);

  // ---- the older choices carried over (the player's own panel: «Skip openings» off/button/auto, «Sponsor segments», «Skip silences»)
  const md = () => pr.skipPrefs().mode; const four = (m) => ['intro', 'recap', 'outro', 'preview'].map((k) => m[k]).join();
  ok('nothing stored: a button for each part and sponsor stretch, silences left alone', four(md()) === 'button,button,button,button' && md().sponsor === 'button' && md().silence === 'off', md());
  pr.updatePrefs({ autoSkip: 'auto' }); ok('«Skip openings: auto» kept → every part skipped by itself', four(md()) === 'auto,auto,auto,auto', md());
  pr.updatePrefs({ autoSkip: 'off' }); ok('«Skip openings: off» kept → no buttons, no auto-skip', four(md()) === 'off,off,off,off', md());
  pr.updatePrefs({ autoSkip: 'button' }); ok('«Skip openings: a button» kept → buttons', four(md()) === 'button,button,button,button');
  pr.updatePrefs({ autoSkip: 'auto' }); pr.updateSettings({ playerSkip: { auto: { intro: false } } }); ok('a newer per-kind switch wins over the older choice', md().intro === 'button' && md().recap === 'auto', md());
  pr.updateSettings({ playerSkip: {} }); pr.updatePrefs({ autoSkip: 'button', skipSponsor: 'auto' }); ok('«Sponsor segments: auto» kept', md().sponsor === 'auto');
  pr.updatePrefs({ skipSponsor: 'off' }); ok('«Sponsor segments: off» kept', md().sponsor === 'off');
  pr.updatePrefs({ skipSilence: true }); ok('«Skip silences» on kept → silences skipped by themselves', md().silence === 'auto');

  // ---- all of them merged, and kept per title and episode
  mode = 'ours'; base = BASE; const n0 = asked.length;
  const chapterQ = { ...q, chapters: [{ start: 0, title: 'Part A' }, { start: 62, title: 'Opening' }, { start: 152, title: 'Part B' }] };
  const all = await P.findSegments(chapterQ, [P.chaptersProvider, prov, P.fingerprintProvider()], base);
  ok('merged: the file\'s intro (chapters), the service\'s outro', JSON.stringify(brief(all)) === JSON.stringify(['intro@62-152:chapters', 'outro@1300-1390:timestamps']), brief(all));
  await P.findSegments(chapterQ, [P.chaptersProvider, prov, P.fingerprintProvider()], base);
  ok('…asked once: the second time from the cache', asked.length === n0 + 1, asked.length - n0);
  await P.findSegments(chapterQ, [P.chaptersProvider, prov, P.fingerprintProvider()], base + '/other');
  ok('…another address → asked again', asked.length === n0 + 2);
  P.clearSegmentCache(); await P.findSegments(chapterQ, [P.chaptersProvider, prov], base); ok('…cleared → asked again', asked.length === n0 + 3);
  { let up = false; const flaky = P.timestampsProvider({ base: () => base, fetch: fetcher, malOf: async (id) => id + 1000, online: () => up }); const fq = { ...q, key: q.key + '|offline' };
    const a1 = await P.findSegments(fq, [flaky], base); const n1 = asked.length; up = true; const a2 = await P.findSegments(fq, [flaky], base); const n2 = asked.length; await P.findSegments(fq, [flaky], base);
    ok('…offline (no answer, not «nothing there») → not kept: asked once back online, then kept', a1.length === 0 && a2.length > 0 && n2 === n1 + 1 && asked.length === n2, [a1.length, a2.length, n1, n2, asked.length]); }

  // ---- consensus between the sources (segConsensus.ts)
  const sv = (kind, start, end, service, o = {}) => seg(kind, start, end, 'timestamps', { service, ...o });
  { const s = G.merge([[sv('intro', 60, 150, 'a'), sv('recap', 100, 160, 'a'), sv('outro', 1300, 1390, 'a')]], D);
    ok('consensus: one source\'s intro and recap overlapping more than 2 s → both dropped (its outro kept)', JSON.stringify(brief(s)) === JSON.stringify(['outro@1300-1390:timestamps']), brief(s)); }
  { const s = G.merge([[sv('recap', 0, 61.5, 'a'), sv('intro', 60, 150, 'a')]], D);
    ok('…touching by 1.5 s: both kept (the later cut to the earlier\'s end)', JSON.stringify(brief(s)) === JSON.stringify(['recap@0-61.5:timestamps', 'intro@61.5-150:timestamps']), brief(s)); }
  { const s = G.merge([[sv('intro', 0, 90, 'a')], [sv('intro', 300, 390, 'b')], [sv('intro', 302, 393, 'c')]], D);
    ok('consensus: an unbacked intro that does not overlap the one two services agree on is not outvoted (the first service\'s kept)', s[0].start === 0, brief(s)); }
  { const s = G.merge([[sv('intro', 280, 370, 'a')], [sv('intro', 300, 390, 'b')], [sv('intro', 302, 393, 'c')]], D);
    ok('consensus: an unbacked intro overlapping one two services agree on → outvoted; the backed one wins', JSON.stringify(brief(s)) === JSON.stringify(['intro@300-390:timestamps']) && s[0].service === 'b', s); }
  { const s = G.merge([[seg('intro', 280, 370, 'chapters')], [sv('intro', 300, 390, 'b')], [sv('intro', 302, 393, 'c')]], D);
    ok('…even the file\'s own chapters are outvoted by two agreeing services', JSON.stringify(brief(s)) === JSON.stringify(['intro@300-390:timestamps']), brief(s)); }
  { const s = G.merge([[sv('intro', 280, 370, 'a')], [sv('intro', 300, 390, 'b')], [sv('intro', 330, 420, 'c')]], D);
    ok('…no two agree → no vote: the first service in order supplies the intro', JSON.stringify(brief(s)) === JSON.stringify(['intro@280-370:timestamps']) && s[0].service === 'a', s); }
  { const s = G.merge([[sv('intro', 280, 370, 'a'), sv('outro', 1300, 1390, 'a')], [sv('intro', 300, 390, 'b'), sv('outro', 1310, 1400, 'b')], [sv('intro', 302, 393, 'c')]], D);
    ok('…per kind: the first service keeps its unopposed credits, loses its outvoted intro', JSON.stringify(brief(s)) === JSON.stringify(['intro@300-390:timestamps', 'outro@1300-1390:timestamps']) && s[1].service === 'a', s); }
  { const s = G.merge([[seg('sponsor', 10, 40, 'chapters')], [sv('sponsor', 12, 42, 'b')], [sv('sponsor', 12, 42, 'c')]], D);
    ok('…sponsor stretches are never voted on', s.some((x) => x.start === 10), brief(s)); }

  // ---- untitled openings and endings told by their shape (chapterKinds.ts unnamedThemes)
  { const s = ch([[0, 'Chapter 1'], [95, 'Chapter 2'], [185, 'Chapter 3'], [1300, 'Chapter 4']], 1390);
    ok('shape: «Chapter N» only — the 90 s chapter near the start an intro, the one 90 s chapter at the end the credits (guesses)', JSON.stringify(brief(s)) === JSON.stringify(['intro@95-185:heuristic', 'outro@1300-1390:heuristic']) && s.every((x) => x.confidence < 0.9), brief(s)); }
  { const s = ch([[0, ''], [60, ''], [150, ''], [1320, '']], 1420);
    ok('shape: blank titles — the intro closest to 90 s long (60–150 over 0–60); the last chapter (100 s) the credits', JSON.stringify(brief(s)) === JSON.stringify(['intro@60-150:heuristic', 'outro@1320-1420:heuristic']), brief(s)); }
  { const s = ch([[0, 'Opening'], [90, 'A'], [1330, 'C']], 1420);
    ok('shape: a named opening stays, only the credits guessed', JSON.stringify(brief(s)) === JSON.stringify(['intro@0-90:chapters', 'outro@1330-1420:heuristic']), brief(s)); }
  { const s = ch([[0, 'Track 1'], [400, 'Track 2'], [1200, 'Track 3'], [1280, 'Track 4'], [1350, 'Track 5']], 1420);
    ok('shape: several theme-length chapters at the end (a music disc) → no credits guessed', !s.some((x) => x.kind === 'outro'), brief(s)); }
  ok('shape: a film (over 35 min) → no guess', ch([[0, 'Chapter 1'], [95, 'Chapter 2'], [185, 'Chapter 3']], 5400).length === 0);
  ok('shape: a 20 s or a 2-minute chapter is no theme', ch([[0, 'a'], [20, 'b'], [200, 'c'], [1300, 'd']], 1420).length === 0);
  { const s = G.merge([ch([[0, 'Chapter 1'], [95, 'Chapter 2'], [185, 'Chapter 3']], 1420), [sv('intro', 100, 190, 'a')]], D);
    ok('shape: a guess gives way to any service\'s answer', JSON.stringify(brief(s)) === JSON.stringify(['intro@100-190:timestamps']), brief(s)); }

  // ---- the TV and film services (skipServices.ts), on a stand-in server with made-up answers
  const S = await load('player/skipServices.ts');
  const sAsked = []; let sMode = 'ok';
  const srv2 = http.createServer((req, res) => {
    sAsked.push({ url: req.url, key: req.headers['x-api-key'] });
    if (sMode === 'fail') { res.writeHead(503); res.end(); return; }
    if (sMode === 'missing') { res.writeHead(404); res.end(); return; }
    const u = req.url;
    const body = u.startsWith('/skipdb') ? { segments: { intro: { start_ms: 65000, end_ms: 155000, confidence: 0.9, adjusted: true, offset_ms: 5000 }, recap: { start_ms: 0, end_ms: 30000, confidence: 0.2 }, outro: { start_ms: 1300000, end_ms: 1390000, match: 'out-of-range' }, preview: { start_ms: 1390000, end_ms: 1415000 } } }
      : u.startsWith('/tidb') ? { intro: [{ start_ms: 61000, end_ms: 151000 }], recap: [{ start_ms: null, end_ms: 40000 }], credits: [{ start_ms: 1301000, end_ms: null }], preview: [] }
      : { intro: { start_ms: 59000, end_ms: 149000 }, recap: null, outro: { start_ms: 1299000, end_ms: 1388000 } };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body));
  }).listen(0);
  const B2 = `http://127.0.0.1:${srv2.address().port}`;
  let key = '';
  const fetcherH = (url, o) => new Promise((resolve, reject) => { const r = http.get(url, { headers: o.headers || {} }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }); r.on('error', reject); setTimeout(() => { r.destroy(); reject(new Error('timeout')); }, o.timeoutMs); });
  const provs = S.serviceProviders({ fetch: fetcherH, online: () => true, key: () => key, bases: { skipdb: B2 + '/skipdb', theintrodb: B2 + '/tidb', 'introdb-app': B2 + '/idba' } });
  const tq = { key: 'tt:1:4', imdbId: 'tt0000001', season: 1, episode: 4, duration: 1420.4, film: false, chapters: [] };
  const answers = await Promise.all(provs.map((p) => p.find(tq)));
  ok('services: each asked by IMDb id, season and episode (the first with the length)', JSON.stringify(sAsked.map((x) => x.url).sort()) === JSON.stringify(['/idba?imdb_id=tt0000001&season=1&episode=4', '/skipdb?imdb_id=tt0000001&season=1&episode=4&duration=1420', '/tidb?imdb_id=tt0000001&season=1&episode=4']), sAsked);
  ok('…no key of one\'s own → none sent', sAsked.every((x) => !x.key));
  ok('…the first: its move to fit undone, an unsure recap and an out-of-range outro left out, its preview kept', JSON.stringify(brief(answers[0])) === JSON.stringify(['intro@60-150:timestamps', 'preview@1390-1415:timestamps']) && answers[0][0].service === 'skipdb' && answers[0][0].confidence === 0.9, answers[0]);
  ok('…the second: an open start the file\'s start, an open end its end, credits → outro', JSON.stringify(brief(answers[1])) === JSON.stringify(['recap@0-40:timestamps', 'intro@61-151:timestamps', 'outro@1301-1420.4:timestamps']), answers[1]);
  ok('…the third: intro and outro', JSON.stringify(brief(answers[2])) === JSON.stringify(['intro@59-149:timestamps', 'outro@1299-1388:timestamps']), answers[2]);
  ok('…an opening moved to fit, its move undone before the file\'s start → from the start, not dropped', JSON.stringify(brief(S.readSkipDb(JSON.stringify({ segments: { intro: { start_ms: 2000, end_ms: 92000, confidence: 0.9, adjusted: true, offset_ms: 5000 } } })))) === JSON.stringify(['intro@0-87:timestamps']));
  { const s = G.merge(answers, 1420.4);
    ok('…merged: three intros that agree → one (the first service\'s); two credits that differ → the first in order, the preview inside them gone', JSON.stringify(brief(s)) === JSON.stringify(['recap@0-40:timestamps', 'intro@60-150:timestamps', 'outro@1301-1420.4:timestamps']), brief(s)); }
  key = 'my-own-key'; sAsked.length = 0; await provs[1].find(tq);
  ok('…a key of one\'s own sent to the one that takes it', sAsked[0]?.key === 'my-own-key', sAsked);
  sAsked.length = 0;
  ok('…a film: no season or episode; the episode-only service not asked', S.serviceUrl('skipdb', { imdbId: 'tt9', film: true, duration: 7200 }, 'x') === 'x?imdb_id=tt9&duration=7200' && S.serviceUrl('introdb-app', { imdbId: 'tt9', film: true, duration: 7200 }) === null);
  ok('…no IMDb id, or an episode with no season → not asked', S.serviceUrl('skipdb', { imdbId: undefined, season: 1, episode: 2, duration: 1 }) === null && S.serviceUrl('theintrodb', { imdbId: 'tt9', episode: 2, film: false, duration: 1 }) === null && S.serviceUrl('skipdb', { imdbId: 'nm123', season: 1, episode: 2, duration: 1 }) === null);
  sMode = 'missing'; ok('…not known (404) → nothing', (await provs[0].find(tq)).length === 0);
  sMode = 'fail'; await provs[0].find(tq); sMode = 'ok'; const nCool = sAsked.length;
  ok('…a server error → nothing, and that service left alone a while', (await provs[0].find(tq)).length === 0 && sAsked.length === nCool, sAsked.length - nCool);
  ok('…the others still asked', (await provs[2].find(tq)).length === 2);
  const offS = S.serviceProviders({ fetch: fetcher, online: () => false, bases: { skipdb: B2 + '/skipdb' } }); const nOff = sAsked.length;
  ok('…offline → nothing asked', (await offS[0].find(tq)).length === 0 && sAsked.length === nOff);
  srv2.close(); srv2.closeAllConnections?.();
  pr.updateSettings({ playerSkip: {} }); ok('settings: the services on by default, no key', pr.skipServicesOn() === true && pr.skipServiceKey() === '');
  pr.updateSettings({ playerSkip: { services: false, introDbKey: ' k1 ' } }); ok('…switched off; a key kept trimmed', pr.skipServicesOn() === false && pr.skipServiceKey() === 'k1');
  pr.updateSettings({ playerSkip: {} });
  srv.close(); srv.closeAllConnections?.();
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
