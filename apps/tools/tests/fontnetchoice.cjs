// node tests/fontnetchoice.cjs — the user's own word on a font (fontNet/choices.ts): «for this name use this one»,
// «leave it», «not this one», kept, listed, undone, in the app's backup, honoured where every drawer gets its fonts
// (fontSources.ts withChoices, drawnBytes); and the look-alike drawn for a font found nowhere (like.ts). Alone (node):
// made-up fonts, a stub source, no network.
const { makeFont, ARABIC, load, checks, bytes } = require('./fontfake.cjs');
(async () => {
  const { ok, end } = checks();
  const M = await load("export * from './index'; export * as C from './choices'; export * as Lk from './like'; export * as St from './store'; export * as FR from '../fontResolve'; export { withChoices, picksOf } from '../fontSources'; export { familyNames } from '../fonts'; export { libassNames, asFamily } from '../../../../../shared/font-ts/fontSet'; export { faceKey } from '../../../../../shared/font-ts/sfnt';");
  const told = []; M.C._after(async (a) => { told.push(a); });
  // ---- the stub: fonts by name, at one source or two
  let web = {}; let asked = []; const host = (id) => `${id}.example`;
  const src = (id) => ({ id, kind: 'index', name: id, origin: `https://${host(id)}`, hosts: [host(id)], scripts: ['all'], first: (n) => `/find?q=${encodeURIComponent(n)}`, step: (a) => (a.status === 200 ? { files: [JSON.parse(a.body).file] } : null) });
  const net = { text: async (u) => { asked.push(u); const x = new URL(u); const n = x.searchParams.get('q'); const has = web[x.host.split('.')[0]]?.[n]; return has ? { status: 200, body: JSON.stringify({ file: `/f/${encodeURIComponent(n)}.ttf` }), url: u } : { status: 404, body: '', url: u }; },
    bytes: async (u) => { asked.push(u); const x = new URL(u); return { status: 200, bytes: bytes(web[x.host.split('.')[0]][decodeURIComponent(x.pathname.slice(3, -4))]), url: u }; } };
  const mem = { files: new Map(), meta: [], n: 0 }; const user = [];
  const be = { add: async (f) => { const id = `m${++mem.n}`; mem.files.set(id, new Uint8Array(await f.arrayBuffer())); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => (await be.fonts()).flatMap((x) => x.names),
    fonts: async () => [...[...mem.files].map(([id, b]) => ({ names: M.familyNames(b), ref: `db:${id}`, size: b.length, read: async () => b })), ...user.map((b, i) => ({ names: M.familyNames(b), ref: `path:/fonts/${i}.ttf`, size: b.length, read: async () => b }))], read: async () => mem.meta, write: async (v) => { mem.meta = v; } };
  let ready = 0; const clock = { now: () => Date.now(), sleep: async () => undefined };
  const setup = (o = {}) => { localStorage.clear(); told.length = 0; mem.files.clear(); mem.meta = []; user.length = 0; asked = []; ready = 0; web = o.web ?? {}; M.Lk._forgetLooks(); M._configure({ net: async () => net, clock, keep: { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) }, store: M.St.makeStore(be), sources: [src('one'), src('two')], prefs: () => ({ enabled: true, sources: [], wifiOnly: false, twins: o.twins ?? true, keep: false }), onReady: () => { ready++; }, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, scriptFace: async (ar) => (ar ? 'Bahij Nassim' : 'Inter'), arabicBytes: async () => null, keepOut: async () => undefined }); };
  const files = async () => (await be.fonts()).map((f) => ({ names: f.names, ref: f.ref, kind: 'folder' })); const resolve = async (names) => { const fs = await files(); return M.withChoices(M.FR.resolveFonts(names, fs), fs); };
  const ass = (f, text) => `[V4+ Styles]\nFormat: Name, Fontname\nStyle: D,${f}\n[Events]\nFormat: Style, Text\nDialogue: D,${text}\n`;

  // ---- 1. a choice
  setup(); user.push(bytes(makeFont('Nice Made Up'))); let r = await resolve(['Gone Made Up']); ok('found nowhere: missing', r.missing.length === 1 && !Object.keys(r.found).length);
  await M.C.setChoice('@Gone Made Up', { use: 'font', family: 'Nice Made Up' }); r = await resolve(['Gone Made Up', 'Nice Made Up']);
  ok('«for this name use this one»: found, marked as chosen, not missing, the row says which; the screens told', r.found['gone made up']?.chosen === 'Nice Made Up' && !r.missing.length && r.counts.folder === 2 && M.FR.fontRowsOf(r)[0].chosen === 'Nice Made Up' && told.length === 1 && told[0][0] === 'Gone Made Up', r);
  ok('…drawn from a copy under the name asked, whoever draws', M.picksOf(r).find((p) => p.asked === 'Gone Made Up').other === true && !M.picksOf(r).find((p) => p.asked === 'Nice Made Up').other);
  user.push(bytes(makeFont('Gone Made Up'))); r = await resolve(['Gone Made Up']); ok('…even when the font itself is there', r.found['gone made up'].chosen === 'Nice Made Up');
  ok('kept, listed, and in the backup (a plain setting of the player\'s, no secret of the name)', M.C.listChoices().length === 1 && M.C.choiceFor('gone MADE up').family === 'Nice Made Up' && [...Array(localStorage.length)].map((_, i) => localStorage.key(i)).filter((k) => k.startsWith('kt.sub.font') && !/^kt\.(cache|tmp)|token|secret|password/i.test(k)).length === 1);
  const gone = await M.C.undoChoice('Gone Made Up'); r = await resolve(['Gone Made Up']); ok('undone: the font itself again; put back: the choice again', !r.found['gone made up'].chosen && gone.length === 1 && (await M.C.putBack(gone), (await resolve(['Gone Made Up'])).found['gone made up'].chosen === 'Nice Made Up'));
  ok('a family never drawn is not taken as a choice', (await M.C.setChoice('X Made Up', { use: 'font', family: 'Amiri' })) === false && !M.C.choiceFor('X Made Up'));
  localStorage.setItem('kt.sub.fontChoices', '{"x made up":{"asked":"X Made Up","use":"font","family":"Amiri Quran"},"y":5,"z":{"asked":"Z","use":"font"}}'); ok('…nor one a spoilt or an older backup holds', M.C.listChoices().length === 0 && !M.C.choiceFor('x made up'));

  // ---- 2. the engine keeps to it
  setup({ web: { one: { 'Asked Made Up': makeFont('Asked Made Up'), 'Nice Made Up': makeFont('Nice Made Up') } } }); await M.C.setChoice('Asked Made Up', { use: 'font', family: 'Nice Made Up' });
  let s = await M.ensureFonts(['Asked Made Up']); ok('a chosen font not on this device (a backup put back on another one) is fetched by its own name; the one asked is never searched for', s['Asked Made Up'] === 'replaced' && M.stateOf('Asked Made Up').twin === 'Nice Made Up' && M.stateOf('Asked Made Up').by === 'choice' && asked.every((u) => /Nice/.test(u)) && (await resolve(['Asked Made Up'])).found['asked made up']?.chosen === 'Nice Made Up', [s, asked]);
  const gone2 = await M.St.makeStore(be).evict(0, (f) => M.C.isChosen(f)); ok('…and never removed to make room', gone2.length === 0);
  asked = []; await M.C.setChoice('Asked Made Up', { use: 'leave' }); s = await M.ensureFonts(['Asked Made Up'], { force: true }); r = await resolve(['Asked Made Up']); ok('«leave it»: nothing asked, no other font, the usual face said', !asked.length && s['Asked Made Up'] === 'replaced' && M.stateOf('Asked Made Up').by === 'choice' && M.stateOf('Asked Made Up').twin === 'Inter' && r.missing.length === 1 && !M.C.stillWanted(r).length, [s, asked]);

  // ---- 3. «not this one»
  const wrong = makeFont('Same Made Up', { stem: 40 }), right = makeFont('Same Made Up', { stem: 120 }); const wrongToo = M.asFamily(bytes(makeFont('Same Made Up', { stem: 40, vendor: 'ELSE' })), 'Same Made Up');
  setup({ web: { one: { 'Same Made Up': wrong }, two: { 'Same Made Up': right } } }); await M.ensureFonts(['Same Made Up']); const first = M.faceKey([...mem.files.values()][0]);
  const again = await M.notThis('Same Made Up'); const now = [...mem.files.values()]; ok('«not this one»: its files removed, never taken for that name again, the next best taken', again === 'again' && first === M.faceKey(bytes(wrong)) && now.length === 1 && M.faceKey(now[0]) === M.faceKey(bytes(right)) && M.stateOf('Same Made Up').source === 'two', [again, now.length, M.stateOf('Same Made Up')]);
  ok('…the same face in another file neither; another font is', M.C.refuserOf('Same Made Up')(new Uint8Array(wrongToo)) && !M.C.refuserOf('Same Made Up')(bytes(right)) && M.C.refuserOf('Another') === null);
  await M.C.unrefuse('Same Made Up'); ok('allowed again', M.C.refusalsOf('Same Made Up').length === 0 && M.C.listRefusals().length === 0);
  setup({ web: { two: { 'Same Made Up': right } } }); user.push(bytes(wrong)); r = await resolve(['Same Made Up']); const had = r.found['same made up'].refs[0]; await M.notThis('Same Made Up'); r = await resolve(['Same Made Up']);
  ok('a file of the user\'s own refused: set aside, not removed; the font fetched instead', had.startsWith('path:') && user.length === 1 && r.found['same made up'].refs.length === 1 && r.found['same made up'].refs[0].startsWith('db:') && M.faceKey([...mem.files.values()][0]) === M.faceKey(bytes(right)), [r.found, mem.files.size]);

  // ---- 4. look-alikes
  const AR = { text: ass('Zed Titr', 'مرحبا بكم') }; const heavy = { chars: ARABIC, stem: 200 }, thin = { chars: ARABIC, stem: 45 };
  setup(); user.push(bytes(makeFont('Slim Made Naskh', thin)), bytes(makeFont('Bulky Made Title', heavy)), bytes(makeFont('Bulky Latin Title', { stem: 200 }))); s = await M.ensureFonts(['Zed Titr'], AR); r = await resolve(['Zed Titr']);
  ok('a heavy title found nowhere: drawn in the heavy display font on the device that has the letters, said', s['Zed Titr'] === 'replaced' && M.stateOf('Zed Titr').twin === 'Bulky Made Title' && M.stateOf('Zed Titr').by === 'like' && r.found['zed titr']?.like === 'Bulky Made Title' && !r.missing.length && ready > 0, [s, M.stateOf('Zed Titr'), r]);
  ok('…still counted as missing in the list, and still looked for', M.FR.fontRowsOf(r)[0].place === 'missing' && M.FR.foundOf(r).found === 0 && M.FR.reportParts(r)[0].kind === 'missing' && M.C.stillWanted(r)[0] === 'Zed Titr');
  web = { one: { 'Zed Titr': makeFont('Zed Titr', heavy) } }; await M.ensureFonts(['Zed Titr'], { ...AR, force: true }); r = await resolve(['Zed Titr']); ok('the font itself comes later: it takes its place back', r.found['zed titr'] && !r.found['zed titr'].like && !M.C.likeFor('Zed Titr'), r.found);
  setup({ web: { two: { Lalezar: makeFont('Lalezar', heavy) } } }); user.push(bytes(makeFont('Slim Made Naskh', thin))); await M.ensureFonts(['Zed Titr'], AR); r = await resolve(['Zed Titr']); ok('none on the device: the nearest open font fetched, its name alone asked', M.stateOf('Zed Titr').twin === 'Lalezar' && r.found['zed titr']?.like === 'Lalezar' && asked.some((u) => /Lalezar/.test(u)), [M.stateOf('Zed Titr'), asked]);
  asked = []; const again2 = await M.ensureFonts(['Zed Titr'], AR); ok('…asked once: the next time nothing leaves', again2['Zed Titr'] === 'replaced' && !asked.length, asked);
  web.one = { Rakkas: makeFont('Rakkas', { ...heavy, stem: 170 }) }; await M.notThis('Zed Titr', AR); ok('«not this one» of a look-alike: the next nearest', M.stateOf('Zed Titr').twin === 'Rakkas' && M.C.likeFor('Zed Titr').family === 'Rakkas', M.stateOf('Zed Titr'));
  setup(); user.push(bytes(makeFont('Bulky Made Title', heavy))); s = await M.ensureFonts(['Quux Foobar'], { text: ass('Quux Foobar', 'مرحبا') }); ok('a name that says nothing of its look: nothing taken by itself, the usual face', M.stateOf('Quux Foobar').twin === 'Bahij Nassim' && !M.stateOf('Quux Foobar').by, M.stateOf('Quux Foobar'));
  const off = await M.likeOffers('Quux Foobar'); ok('…but fonts are offered, the device\'s marked so, none that is never drawn', off.length > 3 && off.some((x) => x.here && x.family === 'Bulky Made Title') && !off.some((x) => /amiri/i.test(x.family)), off.map((x) => x.ask));
  setup(); user.push(bytes(makeFont('Slim Made Naskh', { chars: ARABIC, stem: 70 }))); await M.ensureFonts(['Foo Naskh'], { text: ass('Foo Naskh', 'مرحبا') }); ok('a plain text face is not replaced by another as plain: the usual face stays', M.stateOf('Foo Naskh').twin === 'Bahij Nassim' && !M.C.likeFor('Foo Naskh'), M.stateOf('Foo Naskh'));
  setup({ twins: false }); user.push(bytes(makeFont('Bulky Made Title', heavy))); s = await M.ensureFonts(['Zed Titr'], AR); ok('the switch off: no look-alike', s['Zed Titr'] === 'notFound' && !M.C.likeFor('Zed Titr'), s);
  end();
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
