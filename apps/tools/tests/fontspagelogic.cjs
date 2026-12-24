// node tests/fontspagelogic.cjs — the Fonts page's logic (src/fonts/families, samples, asked): the files put together by
// family, searched by any name, narrowed, sorted; what can go; the user's own line and the letters of a script; the names
// subtitles did not get. Alone (node): made-up fonts, no network, no page.
const { makeFont, ARABIC, load, checks, bytes } = require('./fontfake.cjs');
(async () => {
  const { ok, end } = checks();
  const M = await load("export * from '../../fonts/families'; export * as S from '../../fonts/samples'; export * as A from '../../fonts/asked'; export { factsOf } from '../../../../../shared/font-ts/facts'; export { resolveFonts } from '../fontResolve';");
  const DAY = 86_400_000; const now = 100 * DAY; let n = 0;
  const f = (family, o = {}) => { const b = bytes(makeFont(family, o.font ?? {})); const facts = o.facts === null ? null : { ...M.factsOf(b), ...(o.facts ?? {}) }; return { ref: o.ref ?? `db:${++n}`, file: `${family}.ttf`, place: 'added', size: b.length, families: [family], facts, id: o.place === 'folder' || o.place === 'computer' ? undefined : `${n}`, ...o, font: undefined }; };

  // ---- families
  const reg = f('Made Kufi', { font: { chars: ARABIC }, look: { arabic: 'kufi' }, size: 10, lastUsed: now - DAY }); const bold = f('Made Kufi', { font: { chars: ARABIC, weight: 700 }, look: { arabic: 'kufi' }, size: 30, place: 'folder' });
  const sans = f('Plain Made Up', { look: { latin: 'sans' }, size: 900, place: 'fetched', fetchedAt: now - 90 * DAY }); const lone = f('Zebra 10', { size: 5, facts: null }); const nine = f('Zebra 9', { size: 6, look: { latin: 'serif' }, families: ['Zebra 9', 'حمار الوحش'] });
  const no = f('Amiri Quran', {}); const l = M.familiesOf([reg, bold, sans, lone, nine, no]); const by = (k) => l.find((x) => x.name === k);
  ok('one row a family, its weights, places and size put together', l.length === 4 && JSON.stringify(by('Made Kufi').weights) === '[400,700]' && by('Made Kufi').places.length === 2 && by('Made Kufi').size === 40, l.map((x) => x.name));
  ok('a family the owner never wants is not listed', !l.some((x) => /amiri/i.test(x.name)));
  ok('drawn with its regular file; one not read yet is still a row', M.faceOf(by('Made Kufi')) === reg && by('Zebra 10').unread === true);
  ok('its kind is told for the script it writes', JSON.stringify(M.kindOf(by('Made Kufi'))) === '{"hand":"arabic","kind":"kufi"}' && M.kindOf(by('Zebra 10')) === null);
  const q = (o) => M.narrowed(l, o).map((x) => x.name).sort().join();
  ok('searched by any of its names, whatever the spelling of its Arabic', q({ q: 'kufi made' }) === 'Made Kufi' && q({ q: 'حمَار' }) === 'Zebra 9' && q({ q: 'nothing' }) === '');
  ok('narrowed by kind, script and place', q({ kind: 'arabic:kufi' }) === 'Made Kufi' && q({ script: 'arabic' }) === 'Made Kufi' && q({ place: 'fetched' }) === 'Plain Made Up');
  const s = (b) => M.sorted(l, b, 'en').map((x) => x.name);
  ok('by name as people count, by size, by the last use', s('name').join() === 'Made Kufi,Plain Made Up,Zebra 9,Zebra 10' && s('size')[0] === 'Plain Made Up' && s('used')[0] === 'Made Kufi', s('name'));
  const c = M.chipsOf(l); ok('chips only for what there is more than one of', c.places.length === 3 && c.kinds.length === 3 && c.scripts.some((x) => x.id === 'arabic') && M.chipsOf([l[0]]).kinds.length === 0, c);

  // ---- what can go
  const a1 = f('Twice Made Up', { ref: 'db:a1', id: 'a1', place: 'fetched' }), a2 = f('Twice Made Up', { ref: 'path:/x', id: undefined, place: 'folder' }), a3 = f('Twice Made Up', { ref: 'sys:y', id: undefined, place: 'computer' });
  ok('the app\'s copy goes, the user\'s own file stays', M.sparesOf([a1, a2, a3], [{ refs: ['db:a1', 'path:/x', 'sys:y'] }]).map((x) => x.ref).join() === 'db:a1'); ok('a computer\'s own font makes nothing needless', M.sparesOf([a1, a3], [{ refs: ['db:a1', 'sys:y'] }]).length === 0);
  const other = f('Other Name', { ref: 'db:o', id: 'o' }); ok('a copy a subtitle may ask by another name stays', M.sparesOf([a1, other], [{ refs: ['db:a1', 'db:o'] }]).length === 0);
  ok('fetched and not drawn for two months: offered; one chosen for something, one added by the user or drawn lately: not', M.unusedOf([sans, reg, a1], { chosen: [], now }).map((x) => x.file).join() === 'Plain Made Up.ttf' && M.unusedOf([sans], { chosen: ['plain made up'], now }).length === 0);

  // ---- the line, the letters
  let v = M.S.loadSamples(localStorage, true); ok('Arabic first for an Arabic reader', v.on === 'arabic' && v.arabic === M.S.FIRST.arabic); v = M.S.typed(v, 'Hello there'); ok('a line typed is kept as the Latin or the Arabic one by its letters', v.on === 'latin' && v.latin === 'Hello there' && v.arabic === M.S.FIRST.arabic);
  M.S.saveSamples(localStorage, v); ok('…and is there the next time; emptied: the first one again', M.S.loadSamples(localStorage, true).latin === 'Hello there' && M.S.typed(v, ' ').latin === M.S.FIRST.latin);
  ok('a font without the letters looked at is shown in letters it has', M.S.lineFor(['arabic'], v).dir === 'rtl' && M.S.lineFor(['latin', 'arabic'], v).text === 'Hello there' && M.S.lineFor(['kana'], v).text !== 'Hello there');
  const has = new Set([...ARABIC].map((x) => x.codePointAt(0))); const le = M.S.lettersOfScript('arabic', (x) => has.has(x)); ok('its letters in the order they are learnt, only those it has, in parts when many', le.letters.slice(0, 4).join('') === 'ابتث' && le.letters.length === has.size && M.S.lettersOfScript('arabic', (x) => has.has(x), 0, 10).more === true, le);

  // ---- the names not found
  const rep = (asked, files) => ({ ...M.resolveFonts(asked, files), asked }); const file = (names) => ({ names, ref: 'db:1', kind: 'folder' });
  M.A.noteAsked(rep(['Gone One', 'Here Two', 'Amiri'], [file(['Here Two'])]), { title: 'Show A', path: '/a/1.mkv', episode: 1 }, 5); M.A.noteAsked(rep(['Gone One'], []), { title: 'Show B' }, 6);
  let w = M.A.stillAsked(() => false); ok('written down once, with every show that asked; found and never-wanted ones not', w.length === 1 && w[0].name === 'Gone One' && w[0].by.map((x) => x.title).join() === 'Show B,Show A' && w[0].by[1].path === '/a/1.mkv', w);
  ok('outside the settings backup, on this device only', Object.keys(Object.fromEntries([...Array(localStorage.length)].map((_, i) => [localStorage.key(i), 1]))).includes('kt.cache.fontAsked'));
  const gone = M.A.forgetAsked(['gone one']); ok('taken off, and put back', M.A.stillAsked(() => false).length === 0 && (M.A.putAskedBack(gone), M.A.stillAsked(() => false).length === 1));
  M.A.noteAsked(rep(['Gone One'], [file(['Gone One'])]), { title: 'Show A' }, 7); ok('found the next time: no longer there', M.A.stillAsked(() => false).length === 0); M.A.noteAsked(rep(['Gone Two'], []), { title: 'Show A' }, 8); ok('on the device by now: forgotten', M.A.stillAsked((x) => x === 'Gone Two').length === 0 && M.A.stillAsked(() => false).length === 0);
  end();
})().catch((e) => { console.error(e); process.exit(1); });
