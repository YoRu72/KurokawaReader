// node tests/phonelayout.cjs
// The phone player's own layout and the bar's small rules, without a browser (layout.ts, customCmd.ts; made-up layouts):
// - C1: the layout made from the bar's prefs is today's (lock · turn · speed | the rest | skip lifted · your own · Fit,
//   camera, floating window and the grid; the top right capsule; previous · play · next), sideways and upright apart;
// - C1/C2: the editor's steps (REX's PlayerLayoutOps): a button moved across capsule edges, grouped, ungrouped, into a
//   capsule, to another region, removed and added back; a capsule moved, dissolved; one place per button per orientation;
// - C3: the capsules' style kept in range, its CSS; C4: a layout copied as text and pasted sideways, upright or both, with
//   or without its style, unknown buttons dropped, anything else refused;
// - C6: the speed cycle; C19: the decoder's word; C9/G16: the next stop; C34: mpv command lines and the buttons' file.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const run = (text) => { const mod = { exports: {} }; new Function('module', 'exports', 'require', text)(mod, mod.exports, require); return mod.exports; };
const load = async (f) => run((await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' })).outputFiles[0].text);
const shape = (L, rs) => rs.map((r) => (L[r] ?? []).map((x) => (x.g ? `[${x.g.join(',')}]` : x.b)).join(' ')).join(' | ');

(async () => {
  const LY = await load('player/layout.ts'); const C = await load('player/customCmd.ts');
  const LAND = ['tl', 'tr', 'center', 'bl', 'br'], PORT = ['ptl', 'ptr', 'pcenter', 'pb'];
  // ---- the default, from the bar's prefs
  const prefs = { bar: ['skip', 'speed', 'frames', 'cut', 'aspect', 'shot', 'pip', 'rotation'], topTools: ['chapters'], portraitTools: ['zoom'] };
  const D = LY.derivedLayout(prefs);
  ok('default sideways: REX capsules, the skip apart, your own buttons before the right capsule', shape(D, LAND) === ' | [chapters,subs,audio,batch,queue,more] | prev play next | [lock,turn,speed] [frames,cut] skip | custom [pip,aspect,shot,grid]', shape(D, LAND));
  ok('default upright: one bottom row, the portrait tools there, no chapters at the top (the pill)', shape(D, PORT) === ' | [subs,audio,batch,queue,more] | prev play next | [lock,turn,speed] [frames,cut,zoom] skip custom [pip,aspect,shot,grid]', shape(D, PORT));
  ok('the separate A/B button beside Frames', LY.derivedLayout({ ...prefs, abSeparate: true }).bl[1].g.join() === 'frames,ab,cut');
  // ---- edits
  let L = LY.normalize(D); const P = false;
  let [L2, id] = LY.moveButton(L, P, 'speed', 1); ok('a step right past a capsule\'s edge: the button alone after it', shape(L2, ['bl']) === '[lock,turn] speed [frames,cut] skip' && L2.bl[1].id === id, shape(L2, ['bl']));
  [L2, id] = LY.moveButton(L2, P, 'speed', 1); ok('alone, a step right: into the next capsule at its start', shape(L2, ['bl']) === '[lock,turn] [speed,frames,cut] skip', shape(L2, ['bl']));
  [L2] = LY.moveButton(L2, P, 'skip', -1); ok('alone, a step left into a capsule: at its end', shape(L2, ['bl']) === '[lock,turn] [speed,frames,cut,skip]', shape(L2, ['bl']));
  [L2, id] = LY.ungroup(L2, P, 'cut'); ok('ungroup: alone right after its capsule', shape(L2, ['bl']) === '[lock,turn] [speed,frames,skip] cut', shape(L2, ['bl']));
  [L2, id] = LY.groupAlone(L2, P, 'cut'); ok('group: a capsule of its own in its place', shape(L2, ['bl']) === '[lock,turn] [speed,frames,skip] [cut]' && L2.bl[2].id === id);
  L2 = LY.moveIntoGroup(L2, P, 'cut', L2.bl[0].id); ok('move into a capsule: at its end, the empty one kept for the editor', shape(L2, ['bl']) === '[lock,turn,cut] [speed,frames,skip] []', shape(L2, ['bl']));
  ok('…and dropped when saved', shape(LY.normalize(L2, undefined, true), ['bl']) === '[lock,turn,cut] [speed,frames,skip]');
  L2 = LY.moveToRegion(L2, 'bl', L2.bl[1].id, 'tl'); ok('a capsule moved to the top left, whole', shape(L2, ['tl', 'bl']) === '[speed,frames,skip] | [lock,turn,cut] []', shape(L2, ['tl', 'bl']));
  ok('…not to the other orientation', LY.moveToRegion(L2, 'tl', L2.tl[0].id, 'pb') === L2);
  L2 = LY.moveToRegion(L2, 'center', L2.center[1].id, 'br'); ok('play moved off the centre (C1: the centre row is editable too)', shape(L2, ['center', 'br']) === 'prev next | custom [pip,aspect,shot,grid] play', shape(L2, ['center', 'br']));
  L2 = LY.removeButton(L2, P, 'shot'); ok('removed: gone from its capsule, offered again', !LY.placedIn(L2, P).includes('shot') && LY.unused(L2, P, ['shot', 'pip', 'zoom']).join() === 'shot,zoom');
  L2 = LY.addButton(L2, 'tr', 'shot', L2.tr[0].id); ok('added into the top right capsule', L2.tr[0].g.slice(-1)[0] === 'shot');
  L2 = LY.addButton(L2, 'tl', 'pip'); ok('added alone where it was not: taken from its old place (one place per orientation)', LY.placedIn(L2, P).filter((x) => x === 'pip').length === 1 && L2.tl.slice(-1)[0].b === 'pip');
  ok('upright untouched by the sideways edits', shape(L2, PORT) === shape(LY.normalize(D), PORT));
  let [L3, gid] = LY.addGroup(L2, 'br'); L3 = LY.moveNode(L3, 'br', gid, -1); ok('a new capsule moved left among the nodes', L3.br.findIndex((x) => x.id === gid) === L3.br.length - 2);
  L3 = LY.dissolve(L3, 'tr', L3.tr[0].id); ok('a capsule dissolved: its buttons alone in its place', L3.tr.every((x) => x.b) && L3.tr.length === 7);
  L3 = LY.removeNode(L3, 'tr', L3.tr[0].id); ok('a node removed', L3.tr.length === 6);
  ok('normalize: a button twice in one orientation kept at its first place; twice across orientations allowed', shape(LY.normalize({ tl: [{ id: 'a', b: 'x' }], br: [{ id: 'b', g: ['x', 'y'] }], pb: [{ id: 'c', b: 'x' }] }), ['tl', 'br', 'pb']) === 'x | [y] | x');
  // ---- style (C3)
  const st = LY.cleanStyle({ r: 99, bg: false, bgO: -1, bdO: 0.5 }); ok('style kept in range, background off', st.r === LY.MAX_RADIUS && !st.bg && st.bgO === 0 && st.bd && st.bdO === 0.5, st);
  const v = LY.styleVars(LY.DEFAULT_STYLE); ok('the default style is the old capsule (24 px, .55, a 9 % hairline)', v['--kt-cap-r'] === '24px' && /\/ 0\.55\)/.test(v['--kt-cap-bg']) && /\/ 0\.09\)/.test(v['--kt-cap-bd']), v);
  ok('background off: transparent and no blur', LY.styleVars({ ...LY.DEFAULT_STYLE, bg: false })['--kt-cap-bg'] === 'transparent' && LY.styleVars({ ...LY.DEFAULT_STYLE, bg: false })['--kt-cap-blur'] === 'none');
  // ---- copy and paste (C4)
  const known = (x) => x !== 'unknownTool';
  const text = LY.encodeShare(L2, { ...LY.DEFAULT_STYLE, r: 4 }); const got = LY.decodeShare(`  ${text}\n`, known);
  ok('copied and read back, with its style', got.ok && got.style.r === 4 && shape(got.layout, LAND) === shape(LY.normalize(L2, undefined, true), LAND), got);
  const noStyle = LY.decodeShare(LY.encodeShare(L2), known); ok('without its style', noStyle.ok && !noStyle.style);
  const odd = JSON.parse(text); odd.layout.tl.push({ id: 'z', b: 'unknownTool' }); const g2 = LY.decodeShare(JSON.stringify(odd), known); ok('an unknown button dropped, the rest kept', g2.ok && !LY.placedIn(g2.layout, false).includes('unknownTool') && LY.placedIn(g2.layout, false).includes('pip'));
  ok('not a layout: refused', LY.decodeShare('{"a":1}', known).why === 'invalid' && LY.decodeShare('hello', known).why === 'invalid' && LY.decodeShare(JSON.stringify({ ...JSON.parse(text), version: 9 }), known).why === 'invalid');
  ok('nothing pasted: «Clipboard is empty»', LY.decodeShare('   ', known).why === 'empty');
  // ---- a layout saved before the play queue's button: put in after the batch (both orientations); one that knew it and
  // took it away keeps it away; a text pasted from then gets it too
  const old = LY.normalize(D); for (const r of ['tr', 'ptr']) old[r][0].g = old[r][0].g.filter((x) => x !== 'queue');
  const lt = LY.withLate(old, undefined);
  ok('late: a saved layout of before the queue gets it after the batch, sideways and upright', shape(lt, ['tr']) === '[chapters,subs,audio,batch,queue,more]' && shape(lt, ['ptr']) === '[subs,audio,batch,queue,more]', [shape(lt, ['tr']), shape(lt, ['ptr'])]);
  ok('late: a layout that knew the queue and has none keeps none', LY.withLate(old, LY.LATE_IDS) === old && !LY.placedIn(LY.withLate(old, ['queue']), false).includes('queue'));
  const bare = { tr: [{ id: 'a', b: 'more' }], ptr: [], pb: [{ id: 'g', g: ['lock'] }] }; const lb = LY.withLate(bare, []);
  ok('late: before a lone More; with no neighbour, at the top right', shape(lb, ['tr']) === 'queue more' && shape(lb, ['ptr']) === 'queue', [shape(lb, ['tr']), shape(lb, ['ptr'])]);
  const oldText = JSON.parse(LY.encodeShare(old)); delete oldText.knows; const po = LY.decodeShare(JSON.stringify(oldText), known);
  ok('late: a text copied before the queue gets it; one copied now keeps its choice', po.ok && LY.placedIn(po.layout, true).includes('queue') && !LY.placedIn(LY.decodeShare(LY.encodeShare(old), known).layout, true).includes('queue'));
  const base = LY.normalize(D); const onlyLand = LY.applyShare(base, got.layout, 'land');
  ok('applied sideways: upright kept', shape(onlyLand, LAND) === shape(got.layout, LAND) && shape(onlyLand, PORT) === shape(base, PORT));
  const onlyPort = LY.applyShare(base, got.layout, 'port'); ok('applied upright: sideways kept', shape(onlyPort, LAND) === shape(base, LAND) && shape(onlyPort, PORT) === shape(got.layout, PORT));
  ok('applied to both', shape(LY.applyShare(base, got.layout, 'both'), [...LAND, ...PORT]) === shape(got.layout, [...LAND, ...PORT]));
  // ---- the bar's rules
  const cyc = [1, 1.25, 1.5, 1.75, 2];
  ok('speed cycle: 1 → 1.25, 2 → 1 (round), 1.1 → 1.25, 3 → 1, an empty cycle → 1', LY.nextCycleSpeed(cyc, 1) === 1.25 && LY.nextCycleSpeed(cyc, 2) === 1 && LY.nextCycleSpeed(cyc, 1.1) === 1.25 && LY.nextCycleSpeed(cyc, 3) === 1 && LY.nextCycleSpeed([], 1.5) === 1);
  ok('speed cycle: unsorted and repeated presets', LY.nextCycleSpeed([2, 1, 2, 1.5], 1.5) === 2);
  ok('decoder word: mediacodec-copy HW, mediacodec HW+, no SW, d3d11va HW+, unknown empty', LY.decoderTag('mediacodec-copy') === 'HW' && LY.decoderTag('mediacodec') === 'HW+' && LY.decoderTag('no') === 'SW' && LY.decoderTag('') === 'SW' && LY.decoderTag('d3d11va') === 'HW+' && LY.decoderTag(null) === '');
  const ch = [{ start: 0 }, { start: 90 }, { start: 600 }];
  ok('next stop: the next chapter, past the last a bookmark, else none', LY.nextStop(10, ch, []) === 90 && LY.nextStop(89.8, ch, []) === 600 && LY.nextStop(700, ch, [{ t: 800 }]) === 800 && LY.nextStop(900, ch, [{ t: 800 }]) === null);
  // ---- your own buttons (C34)
  ok('mpv line: commands and quoted words', JSON.stringify(C.mpvCommands(' cycle sub-visibility ; show-text "a b; c" 2000;set speed 1.5 ')) === JSON.stringify([['cycle', 'sub-visibility'], ['show-text', 'a b; c', '2000'], ['set', 'speed', '1.5']]), C.mpvCommands(' cycle sub-visibility ; show-text "a b; c" 2000;set speed 1.5 '));
  ok('mpv line: an empty quoted word kept, nothing for blank', JSON.stringify(C.mpvCommands('set sub-font ""')) === JSON.stringify([['set', 'sub-font', '']]) && C.mpvCommands('  ').length === 0);
  const mine = [{ act: 'seek', v: 85, title: 'OP' }, { act: 'mpv', cmd: 'cycle sub-visibility', title: 'Subs', hold: { act: 'speed', v: 2 } }, { act: 'shot', off: true }];
  const back = C.importButtons(C.exportButtons(mine)); ok('buttons written and read back alike (title, hold, hidden)', JSON.stringify(back) === JSON.stringify(mine), back);
  ok('a file that is not ours: refused; bad entries dropped', C.importButtons('{"x":1}') === null && C.importButtons('nope') === null && C.importButtons(JSON.stringify([{ act: 'mpv' }, { act: 'zap' }, { act: 'ab' }])).length === 1);
  const merged = C.mergeButtons(mine, [{ act: 'seek', v: 90, title: 'OP' }, { act: 'sub' }]); ok('import: the same title replaced, the rest added', merged.length === 4 && merged[0].v === 90 && merged[3].act === 'sub');
  ok('import: kept at the most', C.mergeButtons([], Array.from({ length: 30 }, () => ({ act: 'ab' }))).length === C.CUSTOM_MAX);
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
