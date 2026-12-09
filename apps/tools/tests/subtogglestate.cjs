// node tests/subtogglestate.cjs — B, T's state machine (src/player/subToggle.ts), one model for both engines (the page's
// tracks on a computer, mpv's sid/secondary-sid on Android). Each known failure of the old T has a case here:
//  1. the delay set while watching was lost on T off → on (it went back to the one saved at the open);
//  2. T on picked by language rank only — not the track the open picks (the default flag, styled over plain);
//  3. a track arriving after T off (the show's pack, a file read late) turned subtitles back on;
//  4. T on before the remembered tracks were loaded fell back to another track and never brought them back;
//  5. a T-off did not carry to the next episode (it opened with subtitles on again); its ids differ there;
//  6. T said nothing («Subtitles off» / «Subtitles: English» now);
//  7. T while it waits for a track: called off, not stuck.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const T = load('player/subToggle.ts');
const P = (id) => ({ k: 'page', id }), Mp = (id) => ({ k: 'mpv', id }); const J = JSON.stringify;
const all = (...ids) => (s) => ids.some((x) => J(x) === J(s));
let st = T.initialToggle(); const never = () => { throw new Error('auto asked'); };
// off: what is on kept, with its delay
let r = T.pressT(st, { slots: [P('en.srt'), P('ar.ass')], delay: 1.25, delay2: 1.25 }, all(P('en.srt'), P('ar.ass')), [], never);
ok('off: everything off, both slots and the delay kept', r.say === 'off' && J(r.apply) === '[]' && J(r.state.stash.slots) === J([P('en.srt'), P('ar.ass')]) && r.state.stash.delay === 1.25); st = r.state;
// 1. on: exactly those back, first stays first, with the delay
r = T.pressT(st, { slots: [], delay: 0, delay2: 0 }, all(P('en.srt'), P('ar.ass')), [P('other')], never);
ok('1. on: the same two, in order, and the delay set while watching (1.25, not the open\'s)', r.say === 'on' && J(r.apply) === J([P('en.srt'), P('ar.ass')]) && r.delay === 1.25);
// 2. nothing kept, nothing remembered: the automatic pick (the open's rules), asked only then
r = T.pressT(T.initialToggle(), { slots: [], delay: 0, delay2: 0 }, () => true, [], () => [Mp(3)]);
ok('2. nothing kept: the automatic pick of the open (subPick)', r.say === 'on' && J(r.apply) === J([Mp(3)]));
r = T.pressT(T.initialToggle(), { slots: [], delay: 0, delay2: 0 }, () => true, [Mp(5), Mp(6)], never);
ok('2. this video\'s remembered tracks before the automatic pick', J(r.apply) === J([Mp(5), Mp(6)]));
// 3. a track arriving while off is not one T waits for: nothing comes on
ok('3. a late track while off: nothing comes on', T.arrived(st, P('pack.ass'), []) === null);
// 4. on before the tracks are loaded: they wait, and come on as they arrive (order kept)
r = T.pressT(st, { slots: [], delay: 0, delay2: 0 }, all(P('ar.ass')), [], never);
ok('4. on with the first not loaded yet: the loaded one now, the other waits', r.say === 'on' && J(r.apply) === J([P('ar.ass')]) && J(r.state.waiting) === J([P('en.srt')]));
let a = T.arrived(r.state, P('en.srt'), [P('ar.ass')]);
ok('4. it arrives: both on, the first first again; nothing left waiting', a && J(a.apply) === J([P('en.srt'), P('ar.ass')]) && a.state.waiting.length === 0);
r = T.pressT(st, { slots: [], delay: 0, delay2: 0 }, () => false, [], never);
ok('4. none loaded yet: «waiting», nothing applied', r.say === 'waiting' && r.apply.length === 0 && r.state.waiting.length === 2);
// 5. carried to the next episode by description (ids differ there)
T.carryOff('show:x', [{ lang: 'en', styled: true, forced: false, title: 'English [CR]' }, { lang: 'ar', styled: false, forced: false, title: 'Ep 01.ar.srt' }], 0.5);
ok('5. a T-off carried for the same show only', T.carriedOff('show:x')?.delay === 0.5 && T.carriedOff('show:y') === null && T.carriedOff(undefined) === null);
const next = [{ lang: 'en', styled: false, forced: false, title: 'English [SRT]' }, { lang: 'en', styled: true, forced: true, title: 'Signs' }, { lang: 'en', styled: true, forced: false, title: 'English [CR]' }, { lang: 'ar', styled: false, forced: false, title: 'Ep 02.ar.srt' }];
ok('5. next episode: the same kinds found (the English CR ASS, not the SRT or the signs; the Arabic file by its name)', J(T.matchDescs(T.carriedOff('show:x').descs, next)) === J([2, 3]));
ok('5. a description not there yet: −1 (it waits)', J(T.matchDescs([{ lang: 'ja', styled: false, forced: false }], next)) === J([-1]));
T.dropCarry(); ok('5. T on / a choice by hand lets the carry go', T.carriedOff('show:x') === null);
// 6/7 and the player's wiring (the page and mpv)
const sub = fs.readFileSync(path.join(SRC, 'player/subtitles.ts'), 'utf8'); const tg = sub.slice(sub.indexOf('async function toggleSubs'), sub.indexOf('async function applySlots'));
ok('6. T says «Subtitles off» and «Subtitles: <language>»', /t\('subsOffNow'\)/.test(tg) && /subsOnNamed/.test(sub));
ok('7. T while waiting calls the wait off', /toggle\.waiting\.length \|\| \(descsWanted/.test(tg));
ok('T never writes the show\'s «off», and never asks the automatic pick to run again later', !/writeShow|showChose/.test(tg) && /toggle\.stash \|\| offAtOpen\(\)\) return;/.test(sub));
ok('a late track goes through noteArrival (page tracks and mpv\'s)', /noteArrival\(\{ k: 'page', id: tr\.id \}\)/.test(sub) && /noteArrival\(\{ k: 'mpv', id: x\.id \}\)/.test(sub));
ok('the show\'s pack never turns subtitles on while they are off', /if \(offNow\(\)\) return;\s*chosenByHand = true; await useTrack\(tr\);/.test(sub));
for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const t = fs.readFileSync(path.join(SRC, `i18n/${l}.ts`), 'utf8'); ok(`${l}: the T words`, /\bsubsOffNow:/.test(t) && /\bsubsOnNamed:/.test(t) && /\bsubsOnNow:/.test(t)); }
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
