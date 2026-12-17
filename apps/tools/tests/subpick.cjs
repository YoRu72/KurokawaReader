// node tests/subpick.cjs — S1, which subtitle comes on by itself (src/player/subPick.ts) and the show's memory
// (showMem.ts), ported from Harbor's track-selection / langScore / subsOffFor / player-prefs: the reader's language
// first; within it the file's default flag, a styled (ASS) track over plain (D: the Multi-Subs release — Arabic SRT and
// Arabic ASS beside the default English ASS — gives the Arabic ASS), embedded first only when asked; forced (signs)
// tracks never as the main subtitle; no track in a preferred language → the file's default; a show's remembered
// language first; «off» per show over «start off»; an automatic pick re-decided as the video's own tracks arrive,
// never over a choice by hand, and replaced by a later external one only with «upgrade».
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const store = {}; global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const K = load('player/subPick.ts'); const M = load('player/showMem.ts');
const id = (x) => x && x.id;
// ---- langScore (Harbor's numbers)
ok('langScore: first of two exact = 4, second = 2, none = −1, no prefs = 0', K.langScore('ar', ['ar', 'en']) === 4 && K.langScore('eng', ['ar', 'en']) === 2 && K.langScore('ja', ['ar', 'en']) === -1 && K.langScore('ja', []) === 0);
ok('langScore: «ara», «Arabic», «ar-SA» are Arabic; a region asked for: same base one less', K.langScore('ara', ['ar']) === 2 && K.langScore('Arabic', ['ar']) === 2 && K.langScore('ar-SA', ['ar']) === 2 && K.langScore('pt', ['pt-BR']) === 1 && K.langScore('pt-br', ['pt-BR']) === 2);
// ---- D: the real Multi-Subs file (Sintel VARYG): tracks as ffprobe lists them
const multi = [
  { id: 'eng-cr', lang: 'eng', title: 'English [CR]', default: true, styled: true },
  { id: 'eng-signs', lang: 'eng', title: 'English [Signs & Songs]', forced: true, styled: true },
  { id: 'ara-ass', lang: 'ara', title: 'العربية [ASS]', styled: true },
  { id: 'ara-srt', lang: 'ara', title: 'Arabic [SRT]' },
  { id: 'jpn', lang: 'jpn', title: '日本語' },
  { id: 'eng-srt', lang: 'eng', title: 'English [SRT]' },
];
ok('D: Arabic first: the Arabic ASS over the Arabic SRT (styled over plain), whatever order they came in', id(K.pickSubtitle(multi, ['ar', 'en'])) === 'ara-ass' && id(K.pickSubtitle([...multi].reverse(), ['ar', 'en'])) === 'ara-ass');
ok('D: English first: the default-flagged English CR ASS (not the SRT, never the forced signs)', id(K.pickSubtitle(multi, ['en', 'ar'])) === 'eng-cr' && id(K.pickSubtitle([...multi].reverse(), ['en'])) === 'eng-cr');
ok('D: no track in a preferred language → the file\'s default track', id(K.pickSubtitle(multi, ['fr', 'de'])) === 'eng-cr');
ok('D: no preferred language and no default → none (not the first to arrive)', K.pickSubtitle(multi.map((x) => ({ ...x, default: false })), ['fr']) === null);
ok('a lone subtitle beside the video is the last resort', id(K.pickSubtitle([{ id: 'x', lang: 'fr', lastResort: true }], ['ar'])) === 'x');
ok('within a language the default flag beats styled', id(K.pickSubtitle([{ id: 'a', lang: 'en', styled: true }, { id: 'b', lang: 'en', default: true }], ['en'])) === 'b');
// ---- forced and blocked (Harbor: forced / foreign-only never as the main pick; «forced» in a title counts)
ok('forced by flag, by title, foreign-only, «commentary»: never picked by itself', K.pickSubtitle([{ id: 'a', lang: 'en', forced: true }, { id: 'b', lang: 'en', title: 'English (Forced)' }, { id: 'c', lang: 'en', foreignOnly: true }, { id: 'd', lang: 'en', title: 'Director commentary' }], ['en']) === null);
ok('a forced track the file itself flags default may be picked', id(K.pickSubtitle([{ id: 'f', lang: 'en', forced: true, default: true }], ['en'])) === 'f');
ok('«Signs & Songs» flagged default beside a full track: the full one', id(K.pickSubtitle([{ id: 'signs', lang: 'eng', title: 'Signs & Songs', default: true }, { id: 'full', lang: 'eng', title: 'Full Subtitles' }], ['en'])) === 'full' && id(K.pickSubtitle([{ id: 'signs', lang: 'eng', title: 'Signs & Songs' }, { id: 'full', lang: 'eng', title: 'Full Subtitles' }], ['en'])) === 'full');
ok('a forced default signs track beside a full one: still the full one', id(K.pickSubtitle([{ id: 'signs', lang: 'eng', title: 'English', forced: true, default: true }, { id: 'full', lang: 'eng', title: 'English' }], ['en'])) === 'full');
ok('«S&S» and «Signs» are signs only; «Full + Signs» is not', K.isSignsTrack({ id: 'a', title: 'English [S&S]' }) && K.isSignsTrack({ id: 'b', name: 'Show.01.eng.signs.ass' }) && !K.isSignsTrack({ id: 'c', title: 'English [Full + Signs]' }) && id(K.pickForced([{ id: 'full', lang: 'en', title: 'Full' }, { id: 's', lang: 'en', title: 'Signs & Songs' }], ['en'])) === 's');
ok('a «Signs & Songs» track alone in the first language is still taken', id(K.pickSubtitle([{ id: 's', lang: 'ara', title: 'Signs & Songs' }, { id: 'full', lang: 'eng', title: 'Full' }], ['ar', 'en'])) === 's');
ok('an empty track (a voice track not run yet): never picked by itself; one line is enough', K.pickSubtitle([{ id: 'v', lang: 'en', cues: 0 }], ['en']) === null && id(K.pickSubtitle([{ id: 'w', lang: 'en', cues: 1 }], ['en'])) === 'w');
// ---- embedded preference (Harbor subtitle-embedded-preference)
const mix = [{ id: 'ext', lang: 'en', external: true, default: true, styled: true }, { id: 'emb', lang: 'en' }];
ok('prefer embedded on: the video\'s own wins in the same language', id(K.pickSubtitle(mix, ['en'], { preferEmbedded: true })) === 'emb');
ok('prefer embedded off: flags decide', id(K.pickSubtitle(mix, ['en'])) === 'ext');
ok('a better language keeps an external track selectable over embedded', id(K.pickSubtitle([{ id: 'ext', lang: 'ar', external: true }, { id: 'emb', lang: 'en' }], ['ar', 'en'], { preferEmbedded: true })) === 'ext');
ok('embedded preference still respects language and forced exclusion', id(K.pickSubtitle([{ id: 'emb', lang: 'en', forced: true }, { id: 'ext', lang: 'en', external: true }], ['en'], { preferEmbedded: true })) === 'ext');
ok('forced when native audio: the signs track of the language', id(K.pickForced(multi, ['en'])) === 'eng-signs');
// ---- the show's memory and «off»
ok('langsFor: the show\'s language put first', JSON.stringify(K.langsFor(['ar', 'en'], 'eng')) === JSON.stringify(['en', 'ar']) && JSON.stringify(K.langsFor(['ar', 'en'])) === JSON.stringify(['ar', 'en']));
ok('subsOffFor: the show\'s choice wins both ways; else «start off»', K.subsOffFor({ subsOff: true }, false) === true && K.subsOffFor({ subsOff: false }, true) === false && K.subsOffFor(null, true) === true && K.subsOffFor({}, false) === false);
M.writeShow('show:1', { subLang: 'en', subsOff: false }); M.writeShow('show:2', { subsOff: true });
ok('showMem: written and read back per show; nothing for an unknown or empty key', M.readShow('show:1').subLang === 'en' && M.readShow('show:2').subsOff === true && M.readShow('show:3') === null && M.readShow('') === null);
for (let i = 0; i < 205; i++) M.writeShow(`s${i}`, { subsOff: false });
ok('showMem: the 200 most recent kept', Object.keys(JSON.parse(store['kt.player.shows.v1'])).length === 200);
// ---- re-deciding as tracks arrive
const sw = (o) => K.shouldSwitch({ userPicked: false, off: false, currentId: null, autoId: null, pickId: 'b', arrivedExternal: false, upgrade: false, ...o });
ok('nothing on: the pick comes on', sw({}) === true);
ok('the automatic pick re-decided when the video\'s own tracks arrive', sw({ currentId: 'a', autoId: 'a' }) === true);
ok('never over a choice by hand, never while off, never over a track not turned on by itself', sw({ userPicked: true }) === false && sw({ off: true }) === false && sw({ currentId: 'a', autoId: 'z' }) === false);
ok('an external track found later replaces the automatic pick only with «upgrade»', sw({ currentId: 'a', autoId: 'a', arrivedExternal: true }) === false && sw({ currentId: 'a', autoId: 'a', arrivedExternal: true, upgrade: true }) === true);
// ---- the player uses these rules (no other ranking left)
const sub = fs.readFileSync(path.join(SRC, 'player/subtitles.ts'), 'utf8');
ok('subtitles.ts: offer() goes through pickSubtitle/shouldSwitch; the old language-rank offer is gone', /pickSubtitle\(all, langs/.test(sub) && /shouldSwitch\(\{/.test(sub) && !/langRank\(current\)/.test(sub) && !/langRankOf/.test(sub));
ok('the menu writes the show\'s memory; T does not', /if \(by === 'menu'\) showChose\(/.test(sub) && !/toggleSubs[\s\S]{0,2000}writeShow/.test(sub.slice(sub.indexOf('async function toggleSubs'), sub.indexOf('async function applySlots'))));
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
