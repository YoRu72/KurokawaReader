// A video's remembered subtitle delay and scale (src/player/prefs.ts timingTrackOf, sameSubTrack): they belong to the
// subtitle they were set on and are put back only when that one — or a file of the same name — is chosen again.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', define: { 'import.meta.env': '{}' }, logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
(async () => {
  global.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  global.document = { documentElement: { classList: { contains: () => false } } }; global.window = {}; global.matchMedia = () => ({ matches: false });
  const P = await load('player/prefs.ts');
  ok('the track it was set on wins', P.timingTrackOf({ subTimingTrack: 'a', subSyncTrack: 'b', sub: 'c' }) === 'a');
  ok('an older memory: the measured track', P.timingTrackOf({ subSyncTrack: 'b', sub: 'c' }) === 'b');
  ok('an older memory: the chosen track', P.timingTrackOf({ sub: 'c' }) === 'c');
  ok('nothing to go by', P.timingTrackOf({}) === undefined && P.timingTrackOf(undefined) === undefined);
  const tr = (id, name) => ({ id, name });
  ok('the same track id', P.sameSubTrack('emb:2', tr('emb:2', 'Track 2')));
  ok('another track', !P.sameSubTrack('emb:2', tr('emb:3', 'Track 3')));
  ok('the same file loaded again (same name, other size)', P.sameSubTrack('Ep 04.ass:5120', tr('Ep 04.ass:5333', 'Ep 04.ass')));
  ok('a file of another name', !P.sameSubTrack('Ep 04.ass:5120', tr('Ep 05.ass:5120', 'Ep 05.ass')));
  ok('a translation is not its original', !P.sameSubTrack('Ep 04.ass:5120→ar', tr('Ep 04.ass:5120', 'Ep 04.ass')) && !P.sameSubTrack('Ep 04.ass:5120', tr('Ep 04.ass:5120→ar', 'Ep 04.ass → Arabic')));
  ok('a translation chosen again', P.sameSubTrack('Ep 04.ass:5120→ar', tr('Ep 04.ass:5120→ar', 'Ep 04.ass → Arabic')));
  ok('none chosen: only none matches', P.sameSubTrack('', null) && !P.sameSubTrack('x:1', null) && !P.sameSubTrack('', tr('x:1', 'x')));
  ok('a track named like a file but of another kind', !P.sameSubTrack('Ep 04.ass:5120', tr('emb:1', 'Ep 04.ass')));
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
