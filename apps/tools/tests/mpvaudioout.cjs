// node tests/mpvaudioout.cjs: where a computer's mpv sends its sound (src/player/mpvAudioOut.ts) — a chosen device gone
// when the file opens: the system's output, the output reloaded and the audio track put back (mpv drops it when its
// output fails); the chosen device back in the list: taken again (not left on the system's for the rest of the file).
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const load = (f) => { const o = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', o.outputFiles[0].text)(m, m.exports = {}); return m.exports; };
// (A fake page: timers run by hand, no events.)
let timers = []; const noop = () => undefined;
global.window = { setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: noop, addEventListener: noop, removeEventListener: noop };
global.document = { visibilityState: 'visible', addEventListener: noop, removeEventListener: noop };
const A = load('src/player/mpvAudioOut.ts');
const flush = () => new Promise((r) => setTimeout(r, 20));
const runTimers = async () => { const t = timers; timers = []; t.forEach((f) => f()); await flush(); };

const HEAD = 'wasapi/{headphones}'; const SPK = 'wasapi/{speakers}';
const listOf = (...names) => JSON.stringify([{ name: 'auto', description: 'Autoselect' }, ...names.map((n) => ({ name: n, description: n }))]);
function fakeMpv(devs, tracks) {
  const log = []; const st = { devs, tracks };
  return { st, log, m: {
    get: async (k) => (k === 'audio-device-list' ? st.devs : k === 'af' ? '' : null),
    put: async (k, v) => { log.push(`put ${k}=${v}`); if (k === 'aid') st.tracks = st.tracks.map((t) => (t.type === 'audio' ? { ...t, selected: String(t.id) === String(v) } : t)); },
    exec: async (...a) => { log.push(`exec ${a.join(' ')}`); },
    tracks: () => st.tracks,
  } };
}
(async () => {
  // ---- the chosen device gone when the file opens (mpv has dropped the audio track)
  const f = fakeMpv(listOf(SPK), [{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', selected: false }, { id: 2, type: 'audio', selected: false }]);
  const w = A.watchAudioOut(f.m, { device: HEAD, windows: true, live: () => true }); await flush();
  ok('gone at open: the system\'s output', f.log.includes('put audio-device=auto'), f.log);
  ok('gone at open: the output reloaded and the first audio track put back', f.log.indexOf('exec ao-reload') > f.log.indexOf('put audio-device=auto') && f.log.includes('put aid=1'), f.log);
  // ---- the chosen device back: taken again, the track kept
  w.devicesChanged(listOf(SPK)); f.log.length = 0;
  f.st.devs = listOf(SPK, HEAD); w.devicesChanged(f.st.devs); await runTimers();
  ok('back in the list: the chosen device taken again', f.log.includes(`put audio-device=${HEAD}`), f.log);
  ok('back in the list: the output reloaded, the audio track kept', f.log.includes('exec ao-reload') && f.log.includes('put aid=1'), f.log);
  // ---- it drops while playing, and comes back
  f.log.length = 0; f.st.devs = listOf(SPK); w.devicesChanged(f.st.devs); await runTimers();
  ok('dropped while playing: the system\'s output', f.log.includes('put audio-device=auto'), f.log);
  f.log.length = 0; f.st.devs = listOf(SPK, HEAD); w.devicesChanged(f.st.devs); await runTimers();
  ok('back again: the chosen device again', f.log.includes(`put audio-device=${HEAD}`), f.log);
  w.stop();
  // ---- the chosen device there: nothing reloaded at open
  const g = fakeMpv(listOf(SPK, HEAD), [{ id: 1, type: 'audio', selected: true }]);
  A.watchAudioOut(g.m, { device: HEAD, windows: true, live: () => true }).stop(); await flush();
  ok('there at open: put once, no reload, the track left alone', g.log.join() === `put audio-device=${HEAD}`, g.log);
  // ---- the default device: nothing done
  const d = fakeMpv(listOf(SPK), [{ id: 1, type: 'audio', selected: true }]);
  A.watchAudioOut(d.m, { device: '', windows: true, live: () => true }).stop(); await flush();
  ok('no choice: nothing put', !d.log.length, d.log);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
