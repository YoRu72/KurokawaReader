// node tests/silence.cjs: «Skip silences» (src/player/silenceRules.ts, silence.ts). The rules with a made
// clock: ffmpeg's lines read, the pieces joined (a silence across two is one), the next piece to read, the speed up and
// back with a held speed, a chosen speed, a seek and a pause, mpv's level, the kept maps, the older switch carried over.
// Then the player part on a stand-in video that runs on the same clock: a file read ahead in pieces, a seek reading from
// there, quiet parts played faster or cut out, a stream by mpv's level (and one that gives none). Last, ffmpeg itself on a
// clip made here, when it is on this machine; and the player opened in a browser with the switch on (dist/, ffmpeg).
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src', 'player');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const near = (a, b, d = 0.06) => Math.abs(a - b) <= d; const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const ls = {}; globalThis.window = globalThis;
globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; }, key: (i) => Object.keys(ls)[i] ?? null, get length() { return Object.keys(ls).length; } };
globalThis.document = { documentElement: { classList: { contains: () => false } }, addEventListener() {} };
const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * as R from './silenceRules'; export * as S from './silence'; export * as P from './prefs'; export * as A from './audioPreset'; export { shownRate } from './shownRate';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'empty', '.ttf': 'empty', '.woff': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const line = (a, b) => `[silencedetect @ 0x1] silence_start: ${a}\n[silencedetect @ 0x1] silence_end: ${b} | silence_duration: ${b - a}\n`;

/** A video on a clock of its own: `go(ms)` runs both, in 10 ms steps. Its place is told every 200 ms, as mpv's is. */
function stage(dur, o = {}) {
  let now = 1000; let id = 0; const timers = new Map(); const video = new EventTarget(); let t = 0; let rate = o.speed ?? 1; let paused = false; let told = 0; const rates = []; const jumps = [];
  const fire = (e) => video.dispatchEvent(new Event(e));
  Object.defineProperties(video, {
    // (mpv: the place last told; the page's own video: the place itself.)
    currentTime: { get: () => (o.mpv ? told : t), set: (v) => { t = told = Math.max(0, Math.min(dur, v)); jumps.push(v); fire('seeking'); fire('seeked'); } },
    playbackRate: { get: () => rate, set: (v) => { rate = v; rates.push([Math.round(t * 100) / 100, v]); fire('ratechange'); } },
    duration: { value: dur }, paused: { get: () => paused }, ended: { get: () => t >= dur }, seeking: { value: false }, readyState: { value: 4 },
  });
  const clock = { now: () => now, set: (f, ms) => { timers.set(++id, [now + ms, f]); return id; }, clear: (x) => timers.delete(x) };
  const go = async (ms, till) => {
    for (let i = 0; i < ms / 10; i++) {
      now += 10; if (!paused && t < dur) { t = Math.min(dur, t + (rate * 10) / 1000); if (now % 200 === 0) { told = t; fire('timeupdate'); } if (t >= dur) fire('ended'); }
      for (const [k, [at, f]] of [...timers]) if (at <= now) { timers.delete(k); f(); }
      await flush(); if (till?.()) return;
    }
  };
  return { video, clock, go, rates, jumps, get t() { return t; }, get now() { return now; }, pause: () => { paused = true; told = t; fire('pause'); }, play: () => { paused = false; fire('play'); fire('playing'); } };
}

/** In a browser (dist/): the player opened with the switch on over a local file, ffmpeg run for real on it. */
async function inPlayer() {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); return; }
  const DIST = path.join(__dirname, '..', 'dist'); if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('skip the browser part (no dist/)'); return; }
  const http = require('node:http'); const { spawnSync } = require('node:child_process'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-silence-')); const CLIP = path.join(dir, 'clip.webm'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10', '-f', 'lavfi', '-i', 'sine=f=440:r=48000', '-af', "volume='if(between(t,3,9)+between(t,20,24),0.0005,3)':eval=frame", '-t', '40', '-c:v', 'libvpx', '-b:v', '80k', '-g', '10', '-c:a', 'libopus', '-b:a', '24k', CLIP]);
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = p === '/clip.webm' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream'; const a = r ? Number(r[1]) : 0, b = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    res.writeHead(r ? 206 : 200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(r ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) }); if (!size) { res.end(); return; } fs.createReadStream(f, { start: a, end: b }).pipe(res); }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const ctx = await br.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.exposeFunction('__ff', (args) => { const r = spawnSync('ffmpeg', args.map((x) => (x === '/shows/clip.webm' ? CLIP : x)), { encoding: 'utf8' }); return { code: r.status ?? 1, log: r.stderr }; });
  await p.addInitScript(() => {
    window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffmpeg: (o) => window.__ff(o.args), writeTemp: async () => '/tmp/none', ffprobe: async () => null }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
    localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', skipSilence: true, silenceWay: 'fast' })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en' }));
  });
  await p.goto(`${BASE}/#/`); await sleep(800);
  for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Clip', path: '/shows/clip.webm' } })), `${BASE}/clip.webm`); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
  const st = () => p.evaluate(() => { const v = document.querySelector('.kt-video'), r = document.querySelector('.kt-player'); return { t: v?.currentTime ?? -1, rate: v?.playbackRate, by: r?.dataset.silenceBy, n: r?.dataset.silences }; });
  const seen = []; let s = {}; for (let i = 0; i < 150; i++) { s = await st(); if (s.t > 0 && seen.at(-1)?.[1] !== s.rate) seen.push([Math.round(s.t * 10) / 10, s.rate]); if (s.t > 11) break; await sleep(100); }
  ok('in the player, the switch on: it opens, ffmpeg reads the file, both silences known', s.by === 'map' && s.n === '2' && s.t > 11, s); ok('…3–9 s played at 2.5×, 1× before and after', seen.map((x) => x[1]).join() === '1,2.5,1' && seen[1][0] >= 3 && seen[1][0] < 4.2 && seen[2][0] > 7.5 && seen[2][0] < 9.2, seen); ok('…no page errors', !errors.length, errors);
  await br.close(); web.close(); fs.rmSync(dir, { recursive: true, force: true });
}

(async () => {
  const { R, S, P, A, shownRate } = await load();

  // ---- the older switch, the choices and their ends
  const fresh = async (stored) => { for (const k of Object.keys(ls)) delete ls[k]; if (stored) ls['kt.player'] = JSON.stringify(stored); return (await load()); };
  { const m = await fresh(); const s = m.R.silenceSet(m.P.getPrefs()); ok('nothing stored: off; faster, 2.5×, under −30 dB, from 1.5 s', !s.on && s.way === 'fast' && s.speed === 2.5 && s.db === -30 && s.len === 1.5, s); }
  { const m = await fresh({ skipSilence: true }); const s = m.R.silenceSet(m.P.getPrefs()); ok('the switch on before the update: on, and the silences stay cut out', s.on && s.way === 'cut', s);
    m.P.updatePrefs({ silenceWay: 'fast' }); const m2 = await load(); ok('…«Play faster» chosen after it is kept', m2.P.getPrefs().silenceWay === 'fast' && m2.P.getPrefs().skipSilence); }
  { const m = await fresh({ skipSilence: false }); m.P.updatePrefs({ skipSilence: true }); const m2 = await load(); ok('the switch off before it, on after: «Play faster»', m2.P.getPrefs().silenceWay === 'fast'); }
  { const s = R.silenceSet({ skipSilence: true, silenceWay: 'x', silenceSpeed: 9, silenceDb: -90, silenceMin: 0 }); ok('the four choices kept within their ends', s.way === 'fast' && s.speed === 5 && s.db === -50 && s.len === 0.5, s);
    const L = R.SILENCE; ok('…the ends and steps as asked', JSON.stringify([L.speed, L.db, L.len]) === JSON.stringify([{ min: 1.5, max: 5, step: 0.25, def: 2.5 }, { min: -50, max: -15, step: 5, def: -30 }, { min: 0.5, max: 4, step: 0.1, def: 1.5 }])); }

  // ---- ffmpeg's lines, the pieces joined, the next piece
  { const q = R.parseSilences(line(3, 8) + line(12, 12.8), 120, 120); ok('two silences of the piece at 120 s, in the file\'s own time', q.length === 2 && q[0].start === 123 && q[0].end === 128 && near(q[1].end, 132.8), q);
    ok('…one still quiet at the piece\'s end runs to it', JSON.stringify(R.parseSilences('silence_start: 118.5\n', 0, 120)) === '[{"start":118.5,"end":120}]');
    ok('…the log\'s beginning cut off: the length in the end line gives the start', JSON.stringify(R.parseSilences('nce_start: 3\n[x] silence_end: 8 | silence_duration: 5\n', 0, 120)) === '[{"start":3,"end":8}]');
    ok('…a start just before the piece (−0.02) is its start; no lines: none', R.parseSilences('silence_start: -0.02\nsilence_end: 2 | silence_duration: 2.02', 0, 120)[0].start === 0 && !R.parseSilences('size=N/A', 0, 120).length); }
  { const j = R.join([...R.parseSilences('silence_start: 119.2\n', 0, 120), ...R.parseSilences(line(0, 0.9), 120, 120)]); ok('a silence across two pieces is one (0.8 s + 0.9 s: long enough only together)', j.length === 1 && near(j[0].start, 119.2) && near(j[0].end, 120.9), j);
    ok('…two apart stay two; in any order', R.join([{ start: 9, end: 10 }, { start: 1, end: 2 }]).length === 2); }
  { const n = R.nextPiece; const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    ok('the first piece from where the video is, 120 s', eq(n([], 40, 3000), { from: 40, len: 120 }));
    ok('…then after what is known', eq(n([{ start: 40, end: 160 }], 45, 3000), { from: 160, len: 120 }));
    ok('…never past 6 minutes ahead', n([{ start: 40, end: 400 }], 45, 3000) === null && eq(n([{ start: 40, end: 400 }], 160, 3000), { from: 400, len: 120 }));
    ok('…a seek starts there', eq(n([{ start: 40, end: 400 }], 1500, 3000), { from: 1500, len: 120 }));
    ok('…up to what is known already, not over it', eq(n([{ start: 100, end: 220 }], 60, 3000), { from: 60, len: 40 }));
    ok('…a hair between two known parts is passed over', eq(n([{ start: 0, end: 120 }, { start: 120.2, end: 240 }], 10, 3000), { from: 240, len: 120 }));
    ok('…the last piece short, and none after the end', eq(n([{ start: 0, end: 900 }], 880, 950), { from: 900, len: 50 }) && n([{ start: 0, end: 950 }], 900, 950) === null && n([], 5, NaN) === null); }

  // ---- the part played faster, the part cut
  { const q = { start: 10, end: 14 }; const f = R.fastPart(q, 2.5); const c = R.cutPart(q); ok('faster: up a little after its start, back 0.5 s before the voice at 2.5× (0.2 s of listening)', near(f.start, 10.25) && near(f.end, 13.5), f); ok('cut: to 0.2 s before the voice', near(c.end, 13.8), c);
    const L = [q, { start: 20, end: 21 }, { start: 30, end: 32 }]; const s = { way: 'fast', speed: 2.5, len: 1.5 };
    ok('the next one long enough (1 s left alone at 1.5 s)', near(R.partAt(L, 15, s).start, 30.25) && near(R.partAt(L, 15, { ...s, len: 0.8 }).start, 20.2) && R.partAt(L, 33, s) === null);
    ok('…past its fast part, still quiet: the one after', near(R.partAt(L, 13.7, s).start, 30.25)); }

  // ---- the speed: up, back, and whose word counts
  const mk = () => { let n = 5000; const b = new R.Boost(() => n); return { b, go: (ms) => { n += ms; } }; }; const part = { start: 10.25, end: 13.5 }; const at = (x, o = {}) => ({ at: x, playing: true, held: false, base: 1, rate: 1, ...o });
  { const { b, go } = mk(); const w = b.step(at(8), part, 2.5); ok('before it: nothing set, called again when it starts', w.rate === undefined && near(w.wait, 2250, 1), w);
    const u = b.step(at(10.3), part, 2.5); ok('in it: 2.5×, called again at its end', u.rate === 2.5 && b.on && near(u.wait, 1280, 1), u);
    go(1280); const d = b.step(at(13.5, { rate: 2.5 }), part, 2.5); ok('its end: back to 1×', d.rate === 1 && !b.on, d); ok('…1.92 s saved', near(b.saved, 1.92, 0.01), b.saved); }
  { const { b } = mk(); b.step(at(10.3), part, 2.5); ok('mpv says an earlier place just after the speed went up: no going back and up again', b.step(at(9.8, { rate: 2.5 }), part, 2.5).rate === undefined && b.on);
    b.seeked(); ok('…a seek to before the silence does end it', b.step(at(9.8, { rate: 2.5 }), part, 2.5).rate === 1 && !b.on); }
  { const { b } = mk(); b.step(at(10.3), part, 2.5); const h = b.step(at(11, { held: true, rate: 2 }), part, 2.5); ok('a speed held during it: nothing written over it', h.rate === undefined && !b.on, h);
    ok('…let go, back at 1× and still quiet: up again', b.step(at(11.6), part, 2.5).rate === 2.5); ok('held before it: never raised', mk().b.step(at(10.5, { held: true, rate: 2 }), part, 2.5).rate === undefined); }
  { const { b } = mk(); b.step(at(10.3), part, 2.5); const c = b.step(at(11, { base: 1.5, rate: 1.5 }), part, 2.5); ok('a speed chosen during it stays, for the rest of that silence', c.rate === undefined && !b.on && b.step(at(11.5, { base: 1.5, rate: 1.5 }), part, 2.5).rate === undefined);
    ok('…the next silence is raised over the new speed', b.step(at(20, { base: 1.5, rate: 1.5 }), { start: 19, end: 22 }, 2.5).rate === 2.5); }
  { const { b, go } = mk(); b.step(at(10.3), part, 2.5); ok('mpv\'s own word still the old speed for a moment: not taken for a choice', b.step(at(10.5, { rate: 1 }), part, 2.5).rate === undefined && b.on); go(500);
    ok('…changed by something else for good: left as it is', b.step(at(11.5, { rate: 1 }), part, 2.5).rate === undefined && !b.on); }
  { const { b, go } = mk(); b.step(at(10.3), part, 2.5); ok('a pause in it: back to 1×', b.step(at(11, { rate: 2.5, playing: false }), part, 2.5).rate === 1 && !b.on); go(3000); const sv = b.saved; ok('…nothing counted while paused; played on: up again', b.step(at(11), part, 2.5).rate === 2.5 && b.saved === sv); }
  { const { b, go } = mk(); b.step(at(10.3), part, 2.5); b.seeked(); ok('a seek away: back to 1×', b.step(at(50, { rate: 2.5 }), null, 2.5).rate === 1); b.seeked(); const w = b.step(at(10.4), part, 2.5); ok('a seek into it: up only after 150 ms', w.rate === undefined && w.wait === 150, w); go(150); ok('…then up', b.step(at(10.6), part, 2.5).rate === 2.5); }
  ok('the viewer already at 3×: 2.5× is no gain, left alone', mk().b.step(at(10.5, { base: 3, rate: 3 }), part, 2.5).rate === undefined);

  // ---- mpv's level
  { const l = R.levelOf; ok('mpv\'s level read; digital silence; none', l('{"lavfi.astats.Overall.Peak_level":"-8.257151"}') === -8.257151 && l('{"lavfi.astats.Overall.Peak_level":"-inf"}') === -200 && l(null) === null && l('{}') === null);
    const e = new R.Ear(); for (let i = 0; i <= 10; i++) e.hear(-60, 5 + i * 0.2, -30, 200); const p = e.part(1.5); ok('quiet for 1.5 s: a silence, its end not known', p && near(p.start, 6.5) && p.end === Infinity, p); e.hear(-60, 6.8, -30, 200); ok('…an earlier place without a jump (mpv, its speed just raised): still that silence', e.part(1.5)?.start === p.start); e.hear(-12, 7.2, -30, 200); ok('…a sound: over at once', e.part(1.5) === null);
    const d = new R.Ear(); for (let i = 0; i < 14; i++) d.hear(null, i * 0.2, -30, 200); ok('no level for 2.8 s: still waiting', !d.deaf); d.hear(null, 3, -30, 200); ok('…3 s: none here', d.deaf);
    const g = new R.Ear(); g.hear(-20, 0, -30, 200); for (let i = 0; i < 30; i++) g.hear(null, i, -30, 200); ok('…a level heard once is enough', !g.deaf); }
  ok('mpv is asked for the filter\'s whole word, never one name in it (that ends mpv 0.37)', A.LEVEL_PROP === 'af-metadata/ktlevel');
  { const off = A.mpvAudio({ preset: 'normal', volume: 1 }); const on = A.mpvAudio({ preset: 'normal', volume: 1, level: true }); const both = A.mpvAudio({ preset: 'night', volume: 1, normalize: true, level: true }); const night = A.mpvAudio({ preset: 'night', volume: 1, normalize: true });
    ok('the level measured only when asked; after the effects (one of them holds 4 s back), which stay as they were', off.af === '' && /^@ktlevel:lavfi=\[asetnsamples=n=4096:p=0,astats=[^\]]*reset=2[^\]]*\]$/.test(on.af) && both.af === `${night.af},${on.af}`, both.af); }

  // ---- the kept maps
  { for (const k of Object.keys(ls)) delete ls[k]; const key = R.mapKey('/v/a.mkv', -30, 0); ls['kt.silence.9.abc'] = '[]';
    R.saveMap(key, { known: [{ start: 0, end: 240 }], quiet: [{ start: 10, end: 14 }, { start: 30, end: 30.3 }, { start: 239.8, end: 240 }] }, 1420, 1); const m = R.loadMap(key, 1420);
    ok('kept and read back; one too short for any choice left out, one at the edge of what is known kept', m.known[0].end === 240 && m.quiet.length === 2 && m.quiet[1].start === 239.8, m);
    ok('…another length (another file at that place): not used', !R.loadMap(key, 1500).known.length); ok('…the maps of the older way are let go', !('kt.silence.9.abc' in ls));
    ok('…named by the file, the loudness and the sound track', new Set([key, R.mapKey('/v/b.mkv', -30, 0), R.mapKey('/v/a.mkv', -35, 0), R.mapKey('/v/a.mkv', -30, 1)]).size === 4);
    for (let i = 0; i < 40; i++) R.saveMap(R.mapKey(`/v/${i}`, -30, 0), m, 1420, 10 + i); const n = Object.keys(ls).filter((k) => k.startsWith('kt.silence.')); ok('…the newest 24 files\' only', n.length === 24 && !(key in ls) && R.mapKey('/v/39', -30, 0) in ls, n.length); }

  // ---- the player part: a file of 1000 s, quiet at [10,14], [119,122] (across two pieces) and [600,604]
  const QUIET = [[10, 14], [119, 122], [600, 604]];
  const file = (o = {}) => { const asked = []; const ended = []; return { asked, ended, wait: null, async run({ id, args }) { const a = Number(args[args.indexOf('-ss') + 1]), l = Number(args[args.indexOf('-t') + 1]); asked.push([a, l, args.find((x) => /^silencedetect/.test(x)), args[args.indexOf('-map') + 1]]); if (this.wait) await this.wait(id, a); if (o.fail) return { code: 1, log: 'no sound' };
    return { code: 0, log: QUIET.filter(([x, y]) => y > a && x < a + l).map(([x, y]) => line(Math.max(0, x - a), Math.min(l, y - a))).join('') }; }, cancel: async (id) => { ended.push(id); } }; };
  const play = (st, reader, o = {}) => { const say = { marks: [], level: [], none: 0, held: false, speed: o.speed ?? 1 }; const root = { dataset: {} };
    const p = S.playSilences({ root, video: st.video, get: o.get ?? null, path: reader ? '/v/film.mkv' : undefined, speed: () => say.speed, held: () => say.held, scrubbing: () => false, track: () => o.track ?? 0, level: (on) => say.level.push(on), marks: (q) => say.marks.push(q), jump: (to) => { st.video.currentTime = to; }, none: () => { say.none++; }, reader: async () => reader, clock: st.clock }); return { p, say, root }; };
  const clear = (prefs) => { for (const k of Object.keys(ls)) if (k.startsWith('kt.silence.')) delete ls[k]; P.updatePrefs({ skipSilence: true, silenceWay: 'fast', silenceSpeed: 2.5, silenceDb: -30, silenceMin: 1.5, ...prefs }); };
  { clear(); const st = stage(1000, { mpv: true }); const f = file(); const { p, say, root } = play(st, f, { get: async () => null }); await st.go(100);
    ok('a file: read in pieces of 120 s from where the video is, 6 minutes ahead at most', JSON.stringify(f.asked.map((x) => x.slice(0, 2))) === '[[0,120],[120,120],[240,120]]' && f.asked[0][2] === 'silencedetect=n=-30dB:d=0.25' && f.asked[0][3] === '0:a:0?', f.asked);
    ok('…the silences found so far on the seek bar: the one across the pieces once', say.marks.at(-1).length === 2 && root.dataset.silences === '2' && near(say.marks.at(-1)[1].end, 122), say.marks.at(-1));
    await st.go(9000); ok('nothing before the silence', !st.rates.length, st.rates); await st.go(1500); ok('in it: 2.5×, just after its start', st.rates.length === 1 && st.rates[0][1] === 2.5 && near(st.rates[0][0], 10.25, 0.1), st.rates); ok('…the player still shows and counts with 1×', shownRate(st.video) === 1);
    await st.go(3000); ok('…back to 1× about half a second before the voice', st.rates.length === 2 && st.rates[1][1] === 1 && st.rates[1][0] > 13.1 && st.rates[1][0] <= 13.6, st.rates); ok('…no jump of the picture; about 2 s saved', !st.jumps.length && near(p.saved(), 1.9, 0.2), p.saved());
    await st.go(125000 - st.t * 1000 + 3000); ok('the next one, across the two pieces: raised once and put back', st.rates.length === 4 && near(st.rates[2][0], 119.25, 0.1) && st.rates[3][1] === 1, st.rates);
    const before = f.asked.length; st.video.currentTime = 590; await st.go(50); ok('a seek: the next piece read from there', f.asked[before][0] === 590, f.asked.slice(before)); await st.go(10500); ok('…and its silence passed faster', st.video.playbackRate === 2.5, st.rates);
    st.pause(); ok('a pause in it: 1× at once', st.video.playbackRate === 1); st.play(); await st.go(300); ok('…played on: faster again', st.video.playbackRate === 2.5);
    say.held = true; st.video.playbackRate = 2; await st.go(100); ok('a finger holding 2×: left at 2×', st.video.playbackRate === 2 && shownRate(st.video) === 2, st.rates.at(-1)); say.held = false; st.video.playbackRate = 1; await st.go(100);
    const a = f.asked.length; const st2n = st.rates.length; p.stop(); ok('leaving: the viewer\'s own speed, and nothing read or raised after', st.video.playbackRate === 1); await st.go(3000); ok('…', f.asked.length === a && st.rates.length <= st2n + 1, st.rates.slice(st2n));
    const st3 = stage(1000); const f3 = file(); const q3 = play(st3, f3); await st3.go(100); ok('opened again: what was read is kept — the file asked only past it', f3.asked.every((x) => x[0] >= 360), f3.asked); q3.p.stop(); }
  { clear(); const st = stage(1000); const f = file(); let end; f.wait = (id, a) => (a === 0 ? new Promise((r) => { end = r; }) : null); const { p } = play(st, f); await st.go(50); st.video.currentTime = 595; await st.go(50); ok('a seek away while a piece is read: that run ended, the reading goes on from there', f.ended.length === 1 && f.asked[1][0] === 595, [f.ended, f.asked]); end(); await st.go(50); ok('…and its late answer is not taken', !R.loadMap(R.mapKey('/v/film.mkv', -30, 0), 1000).known.some((k) => k.start < 500)); p.stop(); }
  { clear(); const st = stage(1000); const f = file(); st.pause(); const { p } = play(st, f); await st.go(200); const n = f.asked.length; ok('opened paused: read ahead as far as 6 minutes', n === 3, n); await st.go(31000); st.video.currentTime = 500; await st.go(200); ok('paused for over 30 s: nothing more is read', f.asked.length === n, f.asked); st.play(); await st.go(200); ok('…played on: read again', f.asked.length > n && f.asked[n][0] === 500, f.asked); p.stop(); }
  { clear({ silenceWay: 'cut' }); const st = stage(1000); const f = file(); const { p } = play(st, f); await st.go(11000); ok('«Cut out»: jumped to 0.2 s before the voice, the speed left alone', st.jumps.length === 1 && near(st.jumps[0], 13.8, 0.01) && !st.rates.length, [st.jumps, st.rates]); await st.go(1000); ok('…once', st.jumps.length === 1); ok('…3.7 s saved', near(p.saved(), 3.7, 0.1), p.saved());
    st.video.currentTime = 9; await st.go(2000); ok('…gone back before it: cut out again', st.jumps.length === 3 && near(st.jumps[2], 13.8, 0.01), st.jumps); P.updatePrefs({ silenceMin: 4 }); p.refresh(); await st.go(100000); st.video.currentTime = 118; await st.go(3000); ok('…«Shortest silence» 4 s: the 3 s one is left, with no new reading of what is known', st.jumps.length === 4 && !f.asked.some((x, i) => i > 2 && x[0] < 360), [st.jumps, f.asked]); p.stop(); }
  { clear(); const st = stage(1000, { speed: 1.5 }); const f = file(); const { p, say } = play(st, f, { speed: 1.5 }); await st.go(7300); ok('the viewer at 1.5×: raised to 2.5× over the silence', st.video.playbackRate === 2.5, st.rates); say.speed = 2; st.video.playbackRate = 2; await st.go(3000); ok('…2× chosen in it: 2× from then on, not 1.5×', st.video.playbackRate === 2 && st.rates.length === 2, st.rates);
    P.updatePrefs({ skipSilence: false }); p.refresh(); st.video.currentTime = 9; await st.go(3000); ok('switched off: nothing raised, no marks', st.rates.length === 2 && say.marks.at(-1).length === 0, st.rates); p.stop(); }

  // ---- a stream: mpv's level, the end of a silence not known before it comes
  const stream = (st, quiet) => async () => (quiet.some(([a, b]) => st.t >= a && st.t < b) ? '{"lavfi.astats.Overall.Peak_level":"-70.1"}' : '{"lavfi.astats.Overall.Peak_level":"-9.3"}');
  { clear({ silenceWay: 'cut' }); const st = stage(1000, { mpv: true }); const box = {}; const { p, say, root } = play(st, null, { get: (n) => box.get(n) }); const asked = []; const read = stream(st, [[5, 12], [20, 21]]); box.get = async (n) => { asked.push(n); return read(); }; await st.go(6000);
    ok('a stream: the level filter put in, its whole word asked about five times a second', say.level.join() === 'true' && root.dataset.silenceBy === 'level' && asked.every((n) => n === 'af-metadata/ktlevel') && asked.length > 20 && asked.length < 40, [say.level, asked.length]); ok('…nothing in the first 1.5 s of quiet', !st.rates.length);
    await st.go(1000); ok('…quiet for 1.5 s: faster (never cut, even with «Cut out»)', st.rates[0]?.[1] === 2.5 && near(st.rates[0][0], 6.6, 0.3) && !st.jumps.length, st.rates); await st.go(6000); ok('…the voice back: 1× within a quarter of a second of listening', st.rates.length === 2 && st.rates[1][1] === 1 && st.rates[1][0] - 12 < 0.6, st.rates);
    await st.go(9000); ok('…a silence of 1 s left alone', st.rates.length === 2, st.rates); p.stop(); ok('…leaving: the filter taken out (a phone\'s mpv goes on to the next file)', say.level.join() === 'true,false', say.level); }
  { clear(); const st = stage(1000, { mpv: true }); const { p, say, root } = play(st, null, { get: async () => null }); await st.go(2500); ok('a stream with no level: not said too early', say.none === 0); await st.go(1500); ok('…3 s of playing: said once, the filter taken out, left alone', say.none === 1 && say.level.join() === 'true,false' && root.dataset.silenceBy === 'none', say); await st.go(5000); ok('…only once', say.none === 1); p.stop(); }
  { clear(); const st = stage(1000); const f = file({ fail: true }); const { p, say } = play(st, f, { get: async () => '{"lavfi.astats.Overall.Peak_level":"-9"}' }); await st.go(100); ok('a file ffmpeg cannot read: mpv\'s level instead', say.level.join() === 'true' && f.asked.length === 1, say); p.stop(); }

  // ---- ffmpeg itself: a tone with silences at 3–8 and 14–19 s, read in two pieces cut at 5 s
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kt-silence-')), 'a.mka'); let ff = true;
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=20', '-af', "volume='if(between(t,3,8)+between(t,14,19),0.0005,3)':eval=frame", '-c:a', 'flac', clip]); } catch { ff = false; console.log('skip the ffmpeg part (not on this machine)'); }
  if (ff) {
    const { spawnSync } = require('node:child_process'); const run = (a, l) => R.parseSilences(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-ss', String(a), '-t', String(l), '-i', clip, '-vn', '-sn', '-dn', '-map', '0:a:0?', '-af', `silencedetect=n=-30dB:d=${R.FOUND_S}`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr, a, l);
    const q = R.join([...run(0, 5), ...run(5, 15)]); ok('ffmpeg: the silence cut by the pieces found whole, 3–8 and 14–19 s', q.length === 2 && near(q[0].start, 3, 0.1) && near(q[0].end, 8, 0.1) && near(q[1].start, 14, 0.1) && near(q[1].end, 19, 0.1), q);
  }
  if (ff) await inPlayer();
  fs.rmSync(path.dirname(clip), { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
