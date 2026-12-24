// «Sync to speech» on a stream (src/player/streamSound.ts), without a browser: the ffmpeg arguments, what a server's
// refusal looks like in its log, when it may run and when it stops — pure —; then the real ffmpeg on a local server
// that serves a made-up sound file with ranges: the headers and the player's name sent, each stretch read from its own place,
// the subtitle's +0.84 s found; a 403 ends it with one request; a sound track that is not there; a slow
// server given up (what was read used); a stall and leaving the video stop ffmpeg at once.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { spawn, spawnSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 500)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (f) => { const out = await esb.build({ stdin: { contents: f, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const end = () => { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); };

// ---- a made-up 12-minute episode (bursts of voice-band noise) and its subtitle 0.84 s early
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const RATE = 8000, DUR = 720, SHIFT = 0.84; const bursts = []; for (let t = 2; t < DUR - 4;) { const len = 0.6 + rnd() * 2.6; bursts.push({ start: t, end: t + len }); t += len + 0.3 + rnd() * 2; }
function wav() {
  const n = DUR * RATE; const b = Buffer.alloc(44 + n * 2); let s1 = 0, k = 0;
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / RATE; while (k < bursts.length && t >= bursts[k].end) k++; let v = (rnd() - 0.5) * 0.004; const x = bursts[k]; if (x && t >= x.start) { const w = rnd() - 0.5; s1 = 0.6 * s1 + 0.4 * w; v += 0.35 * (0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 5 * (t - x.start)))) * (w - s1); } b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2); }
  return b;
}
const cues = bursts.map((b, i) => ({ start: b.start - 0.25 - SHIFT, end: b.end + 0.3 - SHIFT, text: `Line ${i + 1}` }));

let slowSent = 0;
(async () => {
  const L = await load(`export * from './player/streamSound'; export * as S from './player/subsync';`); const S = L.S;
  // ---- the arguments
  const a = L.soundArgs({ url: 'https://cdn.example/v.mkv?t=1', headers: { 'User-Agent': 'Player/1', Referer: 'https://site.example/', Range: 'bytes=0-', 'Accept-Encoding': 'gzip', Cookie: 'a=1\r\nX-Evil: 1' }, ua: 'libmpv' }, { start: 300, len: 90 }, 2, '/tmp/x.pcm');
  const after = (k, xs = a) => xs[xs.indexOf(k) + 1]; const inAt = a.indexOf('-i');
  ok('args: the headers and the name before the input, no range or packing of the player\'s, no line break through', after('-user_agent') === 'Player/1' && after('-headers') === 'Referer: https://site.example/\r\nCookie: a=1 X-Evil: 1\r\n' && a.indexOf('-headers') < inAt && a.indexOf('-user_agent') < inAt, a);
  ok('args: the seek and the length before the input, a read that gives up, only the chosen sound track, 8 kHz mono samples', a.indexOf('-ss') < inAt && after('-ss') === '300.00' && a.indexOf('-t') < inAt && after('-t') === '90' && a.indexOf('-rw_timeout') < inAt && after('-map') === '0:a:2?' && ['-vn', '-sn', '-dn'].every((x) => a.includes(x)) && after('-ar') === '8000' && after('-ac') === '1' && a[inAt + 1] === 'https://cdn.example/v.mkv?t=1' && a.at(-1) === '/tmp/x.pcm', a);
  const b = L.soundArgs({ url: 'https://x/y', ua: 'libmpv' }, { start: 0, len: 90 }, -1, 'o'); ok('args: no headers of its own → the player\'s name, the first track', after('-user_agent', b) === 'libmpv' && !b.includes('-headers') && after('-map', b) === '0:a:0?', b);
  // ---- the log
  ok('log: 403, 429, 4XX, 5XX and a shut line are refusals; a decode warning is none', [L.refusalIn('[https @ 0x1] HTTP error 429 Too Many Requests'), L.refusalIn('Error opening input: Server returned 403 Forbidden (access denied)'), L.refusalIn('Server returned 4XX Client Error, but not one of 40{0,1,3,4}'), L.refusalIn('Server returned 5XX Server Error reply'), L.refusalIn('Connection reset by peer'), L.refusalIn('[mp3] Header missing')].join() === '429,403,400,500,-1,0');
  // ---- when it may
  const y = { url: 'https://cdn.example/v.mkv', duration: 1400 }; const no = (o) => L.whyNotLink({ ...y, ...o });
  ok('may: a direct or debrid link, HLS, a finished torrent', no({}) === null && no({ url: 'https://x/a.m3u8' }) === null && no({ task: { kind: 'torrent', state: 'done' }, url: 'http://127.0.0.1:9/t/1' }) === null);
  ok('may not: a torrent or a download still coming', no({ task: { kind: 'torrent', state: 'downloading' } }) === 'downloading' && no({ task: { kind: 'http', state: 'downloading' }, url: 'http://127.0.0.1:9/f' }) === 'downloading');
  ok('may not: live, of no length, one that grows, one that cannot be sought, no link', no({ duration: Infinity }) === 'live' && no({ duration: NaN }) === 'live' && no({ grew: true }) === 'live' && no({ seekable: false }) === 'live' && no({ url: 'stream:/1/0' }) === 'link');
  ok('may not: the video\'s own subtitle', no({ own: true }) === 'own');
  const R = (s, full = false, toEnd = false) => ({ s, full, toEnd });
  ok('room: 20 s ahead, a full cache or all to the end; less waits', L.roomToStart(R(20)) && !L.roomToStart(R(19)) && L.roomToStart(R(12, true)) && L.roomToStart(R(3, false, true)) && !L.roomToStart(R(0.5, true)));
  const stop = (o) => L.stopWhy({ gone: false, ms: 1000, room: R(18), had: 24, ...o });
  ok('stop: under 5 s ahead, after 45 s, on leaving — not near the end, nor for a player that keeps little', stop({}) === null && stop({ room: R(4.9) }) === 'stall' && stop({ ms: 45000 }) === 'limit' && stop({ gone: true }) === 'gone' && stop({ room: R(1, false, true) }) === null && stop({ room: R(4), had: 6 }) === null);
  const m = { network: true, ffmpeg: true, refused: false, done: false, kept: false };
  ok('by itself: not on mobile data («Wi-Fi only»), without ffmpeg, after a refusal, twice, or with a delay kept already', L.autoMay(m) && !L.autoMay({ ...m, network: false }) && !L.autoMay({ ...m, ffmpeg: false }) && !L.autoMay({ ...m, refused: true }) && !L.autoMay({ ...m, done: true }) && !L.autoMay({ ...m, kept: true }));

  // ---- the real ffmpeg on a local server
  if (spawnSync('ffmpeg', ['-version']).status !== 0) { console.log('ffmpeg not available — the reading skipped'); end(); return; }
  const file = wav(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-link-')); let mode = 'ok'; let reqs = [];
  const web = http.createServer((req, res) => {
    reqs.push({ url: req.url, h: req.headers });
    if (mode === '403' || (mode === 'later' && runs > 1) || req.headers.referer !== 'https://site.example/') { res.writeHead(403); res.end(); return; }
    const m0 = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const from = m0 ? +m0[1] : 0; const to = m0 && m0[2] ? +m0[2] : file.length - 1;
    res.writeHead(m0 ? 206 : 200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m0 ? { 'content-range': `bytes ${from}-${to}/${file.length}` } : {}) });
    let p = from; let open = true; res.on('close', () => { open = false; });
    // (slow: 40 s of sound at once, then a trickle — the line of a server that holds a second reader back; counted over
    // every request, for a newer ffmpeg asks more than once.)
    const push = () => { if (!open) return; const n = Math.min(to + 1 - p, 32768); if (n <= 0) { res.end(); return; } const more = res.write(file.subarray(p, p + n)); p += n; if (mode === 'slow') slowSent += n; if (mode === 'slow' && slowSent > 40 * RATE * 2) setTimeout(push, 400); else if (mode === 'crawl') setTimeout(push, 300); else if (more) setImmediate(push); else res.once('drain', push); };
    push();
  }).listen(0); await sleep(50); const url = `http://127.0.0.1:${web.address().port}/v.wav`;
  const jobs = new Map(); let runs = 0, cancels = 0;
  const route = { phone: false, temp: async (n) => path.join(dir, n), remove: async (p) => fs.rmSync(p, { force: true }), cancel: async (id) => { cancels++; jobs.get(id)?.kill('SIGTERM'); },
    run: ({ id, args }) => new Promise((done) => { runs++; const c = spawn('ffmpeg', args); jobs.set(id, c); let log = ''; c.stderr.on('data', (d) => { log += d; }); c.on('close', (code) => { jobs.delete(id); done({ code: code ?? 255, log }); }); }) };
  const sp = S.dialogueSpans(cues); const windows = S.windowsFor(DUR, sp); const steps = [];
  const read = (o = {}) => { reqs = []; runs = cancels = 0; steps.length = 0; return L.readLink({ route, ask: { url, headers: { Referer: 'https://site.example/', 'User-Agent': 'Player/1' }, ua: 'libmpv' }, audio: 0, windows, room: async () => R(60), gone: () => false, step: (d, n, w) => steps.push(`${d}/${n}${w ? 'w' : ''}`), tickMs: 40, read: async (p) => (fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null), ...o }); };
  let r = await read(); const al = S.alignSpeech(r.ws, sp);
  ok(`read: three stretches, one after the other, the subtitle's +0.84 s found (${al.ok ? al.shift : al.why})`, r.end === 'done' && r.ws.length === 3 && runs === 3 && al.ok && Math.abs(al.shift - SHIFT) <= 0.08 && steps.join() === '0/3,1/3,2/3,3/3', { end: r.end, n: r.ws.length, al, steps });
  ok('read: every request with the stream\'s headers and name', reqs.length >= 3 && reqs.every((q) => q.h.referer === 'https://site.example/' && q.h['user-agent'] === 'Player/1'), reqs.map((q) => q.h));
  const froms = reqs.map((q) => Math.round(+(/bytes=(\d+)/.exec(q.h.range ?? '')?.[1] ?? 0) / (RATE * 2))); const far = froms.filter((x) => x > 0);
  ok(`read: each stretch from its own place in the file (asked from ${froms.join(', ')} s), nothing left on disk`, windows.filter((w) => w.start > 60).every((w) => far.some((x) => Math.abs(x - w.start) < 10)) && far.every((x) => windows.some((w) => x > w.start - 10 && x <= w.start + w.len)) && fs.readdirSync(dir).length === 0, { windows, left: fs.readdirSync(dir) });
  mode = '403'; r = await read(); ok('403: ended as a refusal after one request, nothing more asked', r.end === 'refused' && !r.ws.length && runs === 1 && reqs.length === 1, { end: r.end, runs, n: reqs.length });
  mode = 'later'; r = await read(); ok('403 from the second stretch on: ended there, the first one kept', r.end === 'refused' && r.ws.length === 1 && runs === 2, { end: r.end, n: r.ws.length, runs });
  mode = 'ok'; r = await read({ audio: 3, windows: windows.slice(0, 1) }); ok('a sound track the link does not have → the one it has, in the same ask', r.end === 'done' && r.ws.length === 1 && runs === 1, { end: r.end, runs, n: r.ws.length });
  mode = 'slow'; slowSent = 0; r = await read({ limitMs: 5000, windows: windows.slice(1, 2) }); ok(`a slow server: stopped at the limit, the sound read by then used (${r.ws[0] ? (r.ws[0].on.length / 100).toFixed(0) : 0} s)`, r.end === 'done' && r.ws.length === 1 && r.ws[0].on.length >= 2000 && r.ws[0].on.length < 9000 && cancels === 1, { end: r.end, n: r.ws.length, cancels });
  mode = 'crawl'; r = await read({ limitMs: 500 }); ok('a crawling server: two stretches given up → too slow, no third', r.end === 'slow' && !r.ws.length && runs === 2, { end: r.end, runs });
  { let polls = 0; r = await read({ limitMs: 60000, room: async () => R(polls++ < 3 ? 30 : polls < 8 ? 3 : 30), windows: windows.slice(0, 1), waitMs: 900 });
    ok('the picture\'s room falls under 5 s: ffmpeg stopped, a wait for room said, begun again', cancels >= 1 && steps.includes('0/1w') && runs === 2, { end: r.end, steps, cancels, runs }); }
  r = await read({ room: async () => R(6), waitMs: 200 }); ok('never 20 s ahead: nothing asked of the server, «too slow»', r.end === 'slow' && runs === 0 && reqs.length === 0 && steps.every((x) => x.endsWith('w')), { end: r.end, runs });
  { let gone = false; setTimeout(() => { gone = true; }, 300); const t0 = Date.now(); r = await read({ gone: () => gone, limitMs: 60000 }); ok(`the video left: ffmpeg stopped at once (${Date.now() - t0} ms)`, r.end === 'gone' && cancels === 1 && jobs.size === 0 && Date.now() - t0 < 4000, { end: r.end, cancels, jobs: jobs.size }); }
  web.closeAllConnections?.(); web.close(); fs.rmSync(dir, { recursive: true, force: true }); end();
})().catch((e) => { console.error(e); process.exit(1); });
