// node tests/fontnetplan.cjs — online fonts with many sources: the plan and the run (fontNet/index.ts plan(), stats.ts,
// aliases.ts, normalise.ts). Alone (node). Made-up sources on made-up hosts, answered in-process (never the network);
// made-up families. Cases: the order by the family's scripts (a catalogue of every script among the first), by what
// each source has found before and how fast (the user's order while nothing is known), a source of split files last;
// several sources at once, never more than the cap, a slow one not holding up the next, and none started once the
// font is kept (a late answer let go); a source that lacked a name not asked it again for 12 hours (unless searched
// again); a source failing three times rests, the user's test ending it; a search cut short by its time keeps no
// miss and asks the rest next time; the progress told; a local name found by the name sources know (kept under the
// name asked); a style glued to a name («…-Bold») found by its family.
const path = require('node:path'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
/** A made-up font: its name table (IDs 1, 4, 6) and OS/2 weight. */
function makeFont(family, o = {}) {
  const names = [[1, family], [2, 'Regular'], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const name = Buffer.alloc(6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0)); name.writeUInt16BE(names.length, 2); name.writeUInt16BE(6 + names.length * 12, 4); let off = 0;
  names.forEach(([id], i) => { const r = 6 + i * 12; name.writeUInt16BE(3, r); name.writeUInt16BE(1, r + 2); name.writeUInt16BE(0x409, r + 4); name.writeUInt16BE(id, r + 6); name.writeUInt16BE(strs[i].length, r + 8); name.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = 6 + names.length * 12; for (const s of strs) { s.copy(name, p); p += s.length; }
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(4, 0); os2.writeUInt16BE(o.weight || 400, 4); os2.writeUInt16BE(0x40, 62); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76);
  const head = Buffer.alloc(54); head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x5f0f3cf5, 12);
  const tables = [['OS/2', os2], ['head', head], ['name', name]];
  const dir = Buffer.alloc(12 + tables.length * 16); dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(tables.length, 4);
  let at = dir.length; const bodies = [];
  tables.forEach(([tag, data], i) => { const r = 12 + i * 16; dir.write(tag, r, 'latin1'); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(data.length, r + 12); const padded = Buffer.alloc((data.length + 3) & ~3); data.copy(padded); bodies.push(padded); at += padded.length; });
  return Buffer.concat([dir, ...bodies, Buffer.alloc(64)]);
}

(async () => {
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Nm from '../../../../../shared/font-ts/normalise'; export * as St from './store'; export * as Sx from '../../../../../shared/font-ts/stats'; export { familyNames } from '../fonts'; export { libassNames } from '../../../../../shared/font-ts/fontSet';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const M = mod.exports;

  // ---- made-up sources: `/find?q=<name>` → {name, files}; a host's answers, delays and failures set per case
  const sites = {}; const asked = []; let inFlight = 0, maxInFlight = 0;
  const site = (id, o = {}) => { const host = `${id}.made-up.invalid`; sites[host] = { fonts: {}, delay: 0, fail: false, ...o }; return { kind: 'index', id, label: id, origin: `https://${host}`, hosts: [host], scripts: o.scripts, split: o.split, first: (f) => `/find?q=${encodeURIComponent(f)}`, steps: 1, step: (a, f) => { if (a.status !== 200) return null; const j = JSON.parse(a.body); return j.name ? { files: [`/f/${encodeURIComponent(j.name)}.ttf`] } : null; } }; };
  let T = 1_000_000; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  const answer = async (u) => {
    const x = new URL(u); const s = sites[x.host]; asked.push(`${x.host.split('.')[0]}${x.pathname}${x.search}`); inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (s.delay) await new Promise((r) => setTimeout(r, s.delay)); if (s.tick) T += s.tick;
      if (s.fail) throw new Error('boom');
      if (x.pathname === '/find') { const q = x.searchParams.get('q'); const name = Object.keys(s.fonts).find((n) => n === q); return { status: name ? 200 : 404, body: Buffer.from(JSON.stringify(name ? { name } : {})) }; }
      const name = decodeURIComponent(x.pathname.slice(3).replace(/\.ttf$/, '')); return s.fonts[name] ? { status: 200, body: makeFont(s.fonts[name]) } : { status: 404, body: Buffer.from('') };
    } finally { inFlight--; }
  };
  const net = { text: async (u) => { const r = await answer(u); return { status: r.status, body: r.body.toString(), url: u }; }, bytes: async (u) => { const r = await answer(u); return { status: r.status, bytes: new Uint8Array(r.body), url: u }; } };
  const mem = { files: new Map(), meta: [] }; let nid = 0;
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); } };
  let prefs = { enabled: true, sources: [], wifiOnly: false, twins: true };
  const setup = (srcs, o = {}) => { if (!o.keepLs) ls.clear(); mem.files.clear(); mem.meta = []; asked.length = 0; maxInFlight = 0; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: srcs, prefs: () => prefs, onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, standIn: null, scriptFace: async () => null, arabicBytes: async () => null, concurrency: o.concurrency ?? 4, hedgeMs: o.hedgeMs ?? 2500, budgetMs: o.budgetMs ?? 90_000, width: o.width ?? 3 }); };
  const none = { resting: () => false, lacks: () => false, score: (_id, prior) => prior };

  // ---- 1. the order by script
  const L = site('lat', { scripts: ['latin'] }), A = site('ara', { scripts: ['arabic'] }), C = site('cjk', { scripts: ['cjk'] }), E = site('every', { scripts: ['all'] }), SP = { ...site('split', { scripts: ['all'] }), kind: 'catalogue', split: true, list: () => '', one: () => '' };
  const all = [L, A, C, SP, E]; const ids = (r) => r.ask.map((d) => d.id).join(' ');
  ok('Arabic lines: the Arabic source and the every-script one first, Latin next, the CJK one last, split files after all', ids(M.plan('Zeta Made Up', ['latin', 'arabic'], { sources: [] }, all, none, false)) === 'ara every lat cjk split', ids(M.plan('Zeta Made Up', ['latin', 'arabic'], { sources: [] }, all, none, false)));
  ok('Latin lines: Latin and every-script sources in the user\'s order, then the others', ids(M.plan('Zeta Made Up', ['latin'], { sources: [] }, all, none, false)) === 'lat every ara cjk split', ids(M.plan('Zeta Made Up', ['latin'], { sources: [] }, all, none, false)));
  ok('a name in Japanese letters: the CJK source among the first', ids(M.plan('ゼータ', undefined, { sources: [] }, all, none, false)).startsWith('cjk every'), ids(M.plan('ゼータ', undefined, { sources: [] }, all, none, false)));
  ok('a source turned off: not planned', !ids(M.plan('Zeta Made Up', ['latin'], { sources: [{ id: 'lat', on: false }] }, all, none, false)).includes('lat'));
  // ---- 2. by what each found before, and how fast
  const S1 = M.Sx.makeStats(clock, { get: () => null, set: () => undefined });
  for (let i = 0; i < 6; i++) { S1.record('every', 'saved', 300); S1.record('lat', 'notFound', 300); }
  ok('a source that often had the font goes before one that never did (same script tier)', ids(M.plan('Zeta Made Up', ['latin'], { sources: [] }, [L, E], S1, false)) === 'every lat', ids(M.plan('Zeta Made Up', ['latin'], { sources: [] }, [L, E], S1, false)));
  const S2 = M.Sx.makeStats(clock, { get: () => null, set: () => undefined }); for (let i = 0; i < 4; i++) { S2.record('lat', 'saved', 20000); S2.record('every', 'saved', 200); }
  ok('of two that always have it, the faster first', ids(M.plan('Zeta Made Up', ['latin'], { sources: [] }, [L, E], S2, false)) === 'every lat');

  // ---- 3. several at once; the cap; a slow one does not hold up the next; nothing started once kept
  const s = ['s1', 's2', 's3', 's4', 's5'].map((id) => site(id));
  for (const id of ['s1', 's2', 's3', 's4', 's5']) sites[`${id}.made-up.invalid`].delay = 150;
  sites['s3.made-up.invalid'].fonts = { 'Zeta Made Up': 'Zeta Made Up' }; sites['s3.made-up.invalid'].delay = 10;
  setup(s, { concurrency: 2, hedgeMs: 20 }); const t0 = Date.now(); let r = await M.ensureFonts(['Zeta Made Up']); let st = M.stateOf('Zeta Made Up');
  ok(`slow sources asked side by side (at most 2 at once: ${maxInFlight}); the third kept; the fifth never asked`, r['Zeta Made Up'] === 'saved' && st.source === 's3' && maxInFlight <= 2 && !asked.some((a) => /^s5/.test(a)), { asked, maxInFlight, st });
  ok(`…in less time than one after another (${Date.now() - t0} ms)`, Date.now() - t0 < 600);
  ok('…the slow ones\' late answers let go (no second font kept)', mem.files.size === 1);
  // (fast sources: one after another, as before — nothing asked past the one that had it)
  // (The slow ones asked before were not waited for: let them end first.)
  while (inFlight > 0) await new Promise((r) => setTimeout(r, 20));
  for (const id of ['s1', 's2', 's3', 's4', 's5']) sites[`${id}.made-up.invalid`].delay = 0;
  await new Promise((x) => setTimeout(x, 700)); // (the slow ones of before: nobody waited for them)
  setup(s, { concurrency: 4, hedgeMs: 2500, width: 1 }); r = await M.ensureFonts(['Zeta Made Up']);
  ok('quick answers, one asked at a time: in order, none asked after the one that had it', asked.map((a) => a.slice(0, 2)).join() === 's1,s2,s3,s3' && maxInFlight === 1, asked);
  for (const id of ['s1', 's2', 's3', 's4', 's5']) sites[`${id}.made-up.invalid`].delay = 40;
  setup(s, { concurrency: 4, hedgeMs: 2500 }); r = await M.ensureFonts(['Zeta Made Up']); for (const id of ['s1', 's2', 's3', 's4', 's5']) sites[`${id}.made-up.invalid`].delay = 0;
  ok('…three at once where nothing says who has it', maxInFlight >= 3 && r['Zeta Made Up'] === 'saved', [maxInFlight, asked]);

  // ---- 4. a name a source lacked: not asked of it again for 12 hours; «search again» asks all
  const N1 = site('n1'), N2 = site('n2');
  setup([N1, N2]); r = await M.ensureFonts(['Eta Made Up']); const first = asked.length;
  ls.set('kt.fontNet.cache', JSON.stringify({ miss: {}, paused: {} })); asked.length = 0; M._configure({}); M._configure({ clock }); r = await M.ensureFonts(['Eta Made Up']);
  ok(`a name both lacked (${first} asks): asked of neither again (the day's miss aside)`, first === 2 && asked.length === 0 && r['Eta Made Up'] === 'notFound', asked);
  asked.length = 0; r = await M.ensureFonts(['Eta Made Up'], { force: true }); ok('…«search again»: both asked', asked.length === 2, asked);
  T += 13 * 3600_000; ls.set('kt.fontNet.cache', JSON.stringify({ miss: {}, paused: {} })); asked.length = 0; M._configure({ clock }); r = await M.ensureFonts(['Eta Made Up']);
  ok('…after 12 hours: asked again', asked.length === 2, asked);

  // ---- 5. a source that fails three times running rests; a test ends it
  const B1 = site('bad', { fail: true }), G1 = site('good');
  setup([B1, G1]);
  for (const f of ['Th1 Made Up', 'Th2 Made Up', 'Th3 Made Up']) await M.ensureFonts([f]);
  asked.length = 0; await M.ensureFonts(['Th4 Made Up']); st = M.stateOf('Th4 Made Up');
  ok('three failures running: the source rests (not asked; said in the list of sources tried)', !asked.some((a) => a.startsWith('bad')) && st.tried.some((x) => x.source === 'bad' && x.result === 'resting') && M.sourceResting('bad'), { asked, tried: st.tried });
  T += 16 * 60_000; ok('…after its rest: asked again', !M.sourceResting('bad'));
  T -= 16 * 60_000; sites['bad.made-up.invalid'].fail = false; const tr = await M.testSource('bad');
  ok(`…the user's test, answering: rest ended, the test kept (${tr.result})`, tr.result === 'ok' && !M.sourceResting('bad') && M.sourceStats().bad.test.r === 'ok', [tr, M.sourceStats().bad]);

  // ---- 6. a search cut short by its time: no miss kept; next time the rest are asked
  const K = ['k1', 'k2', 'k3', 'k4'].map((id) => site(id, { tick: 1000 })); sites['k4.made-up.invalid'].fonts = { 'Iota Made Up': 'Iota Made Up' };
  setup(K, { budgetMs: 1500 }); r = await M.ensureFonts(['Iota Made Up']); st = M.stateOf('Iota Made Up');
  const firstAsk = asked.map((a) => a.slice(0, 2)); asked.length = 0; r = await M.ensureFonts(['Iota Made Up']);
  ok(`cut short by its time (asked ${firstAsk.join(' ')}): no miss kept — the next ask goes on with the others and finds it`, !firstAsk.includes('k4') && r['Iota Made Up'] === 'saved' && !asked.some((a) => /^k[12]/.test(a)), { firstAsk, asked, r });

  // (one source still walking when the time is up: its next request never leaves, and it is not counted against it)
  const LONG = { kind: 'index', id: 'long', label: 'long', origin: 'https://long.made-up.invalid', hosts: ['long.made-up.invalid'], scripts: ['latin'], steps: 6, first: () => '/find?q=x', step: (_a, _f, n) => ({ next: `/find?q=x${n}` }) };
  sites['long.made-up.invalid'] = { fonts: {}, tick: 1000 }; setup([LONG], { budgetMs: 2500 }); r = await M.ensureFonts(['Mu Made Up']);
  ok(`a source mid-walk stops at the time limit (${asked.length} of 6 requests); no failure or «not found» kept for it`, asked.length <= 4 && !(M.sourceStats().long?.asks) && !(M.sourceStats().long?.fails), { asked, s: M.sourceStats().long });

  // ---- 7. progress told while searching
  const P = ['p1', 'p2', 'p3'].map((id) => site(id)); setup(P); const seen = []; const un = M.subscribe((x) => { if (x.state === 'searching') seen.push(x.progress && `${x.progress.done}/${x.progress.total}`); });
  await M.ensureFonts(['Kappa Made Up']); un(); ok(`progress told: ${seen.join(' ')}`, seen.join(' ') === '0/3 1/3 2/3 3/3', seen);

  // ---- 8. another name: a local name found by the name sources know, kept under the name asked
  const W = site('w1'); sites['w1.made-up.invalid'].fonts = { Keifont: 'Keifont' }; setup([W]);
  r = await M.ensureFonts(['けいふぉんと']); const kept = [...mem.files.values()];
  ok('a local name (けいふぉんと): found as its other name, kept so that the name asked finds it', r['けいふぉんと'] === 'saved' && kept.length >= 1 && kept.some((f) => M.libassNames(f.bytes).includes('けいふぉんと')) && asked[0].includes(encodeURIComponent('けいふぉんと')) && asked.some((a) => a.includes('Keifont')), { r, asked });
  // ---- 9. a style glued to the name
  sites['w1.made-up.invalid'].fonts = { 'Lambda Made Up': 'Lambda Made Up' }; setup([W]); r = await M.ensureFonts(['LambdaMadeUp-Bold']);
  ok('«LambdaMadeUp-Bold»: asked as written, then by its family «Lambda Made Up», found', r['LambdaMadeUp-Bold'] === 'saved' && asked.some((a) => a.includes('Lambda%20Made%20Up')), asked);
  ok('the name normaliser: «Roboto-Bold» → Roboto 700, «LatoBlack» → Lato 900, «Hiragino W6» → 600', M.Nm.baseName('Roboto-Bold') === 'Roboto' && M.Nm.weightOf('Roboto-Bold') === 700 && M.Nm.baseName('LatoBlack') === 'Lato' && M.Nm.weightOf('LatoBlack') === 900 && M.Nm.weightOf('Hiragino W6') === 600 && M.Nm.baseName('Noto Sans') === 'Noto Sans');

  console.log(`\nfontnetplan: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
