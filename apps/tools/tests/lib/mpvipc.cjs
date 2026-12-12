// Real mpv driven over its JSON IPC (tests/mpvreal.cjs): find it, start it idle with a socket, send commands, hear
// its events and observed properties, and the page's six-method mpv plugin (src/player/mpv.ts Plug, KtMpv.java on
// the phone) backed by it. Also a small PNG reader, so frames mpv saves can be compared pixel by pixel.
const { spawn, execFileSync } = require('node:child_process');
const net = require('node:net'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const zlib = require('node:zlib');

/** mpv's path, or null when it is not installed (KR_MPV=<path> picks one). */
function findMpv() {
  const cands = [process.env.KR_MPV, ...(process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, process.platform === 'win32' ? 'mpv.exe' : 'mpv'))].filter(Boolean);
  for (const c of cands) { try { fs.accessSync(c, fs.constants.X_OK); return c; } catch { /* next */ } }
  return null;
}
const hasExe = (n) => { try { execFileSync(n, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } };

/** mpv started idle (`args` added), its socket connected. */
async function startMpv(bin, args = [], o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ktmpv-')); const sock = path.join(dir, 's.sock');
  const proc = spawn(bin, ['--idle=yes', '--no-config', '--no-terminal', '--vo=null', '--ao=null', `--input-ipc-server=${sock}`, ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; proc.stderr.on('data', (d) => { stderr += d; });
  for (let i = 0; i < 100 && !fs.existsSync(sock); i++) await new Promise((r) => setTimeout(r, 50));
  const c = net.connect(sock); await new Promise((r, j) => { c.once('connect', r); c.once('error', j); });
  let buf = ''; let rid = 0; const wait = new Map(); const listeners = new Set(); const logs = [];
  c.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.request_id !== undefined && wait.has(m.request_id)) { const w = wait.get(m.request_id); wait.delete(m.request_id); w(m); continue; }
      if (m.event === 'log-message') logs.push(`${m.level} ${m.prefix}: ${String(m.text).trim()}`);
      for (const f of listeners) f(m);
    }
  });
  /** One command: resolves with mpv's reply ({ error: 'success', data }). */
  const raw = (command) => new Promise((r) => { const id = ++rid; wait.set(id, r); c.write(JSON.stringify({ command, request_id: id }) + '\n'); });
  const api = {
    proc, dir, logs, get stderr() { return stderr; },
    raw,
    async cmd(...a) { const r = await raw(a); if (r.error !== 'success') throw new Error(`${a.join(' ')}: ${r.error}`); return r.data; },
    async get(n) { const r = await raw(['get_property', n]); return r.error === 'success' ? r.data : undefined; },
    async getStr(n) { const r = await raw(['get_property_string', n]); return r.error === 'success' ? r.data : null; },
    /** Sets a property; resolves with mpv's own word ('success' or the reason). */
    async set(n, v) { return (await raw(typeof v === 'string' ? ['set_property_string', n, v] : ['set_property', n, v])).error; },
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    /** Waits for an event (name) or a predicate over messages. */
    until(pred, ms = 8000) {
      const p = typeof pred === 'string' ? (m) => m.event === pred : pred;
      return new Promise((r, j) => { const t = setTimeout(() => { listeners.delete(f); j(new Error(`timeout waiting for ${typeof pred === 'string' ? pred : 'a message'}`)); }, ms); const f = (m) => { if (p(m)) { clearTimeout(t); listeners.delete(f); r(m); } }; listeners.add(f); });
    },
    async quit() { try { c.write(JSON.stringify({ command: ['quit'] }) + '\n'); } catch { /* gone */ } await new Promise((r) => { const t = setTimeout(() => { proc.kill('SIGKILL'); r(); }, 3000); proc.once('exit', () => { clearTimeout(t); r(); }); }); c.destroy(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
  if (o.logs !== false) await raw(['request_log_messages', 'warn']);
  return api;
}

/** The page's mpv plugin (src/player/mpv.ts Plug) backed by real mpv, as KtMpv.java does it: the open options (every
 *  one in MPV_OPEN_OPTIONS — the asked value or its reset), start and pause, then loadfile; commands, property
 *  writes and reads by name; the same observed properties and events, as { prop, value } / { event } / { error }. */
async function mpvPlug(m, openOptions) {
  const base = { cache: await m.getStr('cache'), 'demuxer-max-bytes': await m.getStr('demuxer-max-bytes') };
  const fns = new Set(); const emit = (e) => { for (const f of fns) f(e); };
  const sent = []; const failed = [];
  // KtMpv's observed properties: format 1 = string (track-list as JSON text), the others native.
  const props = [['time-pos', 5], ['duration', 5], ['pause', 3], ['paused-for-cache', 3], ['speed', 5], ['volume', 5], ['mute', 3], ['eof-reached', 3], ['demuxer-cache-time', 5], ['track-list', 1], ['video-params/w', 4], ['video-params/h', 4], ['chapter-list', 1], ['hwdec-current', 1], ['aid', 1], ['sid', 1], ['secondary-sid', 1], ['seeking', 3], ['core-idle', 3]];
  let n = 100; const idOf = new Map();
  for (const [p, f] of props) { const id = ++n; idOf.set(id, p); await m.raw([f === 1 ? 'observe_property_string' : 'observe_property', id, p]); }
  const evName = { 'file-loaded': 'loaded', 'end-file': 'end', 'playback-restart': 'restart', seek: 'seek', 'start-file': 'start' };
  m.on((x) => {
    if (x.event === 'property-change' && idOf.has(x.id)) emit({ prop: x.name, value: x.data === undefined ? null : x.data });
    else if (evName[x.event]) emit({ event: evName[x.event] });
  });
  const setOk = async (name, value, how) => { const r = await m.set(name, value); sent.push([how, name, value, r]); if (r !== 'success') failed.push([how, name, value, r]); return r; };
  return {
    sent, failed,
    mpvAvailable: async () => ({ available: true }),
    async mpvOpen({ url, options, headers }) {
      await setOk('start', options.start ?? 'none', 'open');
      for (const [k, reset] of Object.entries(openOptions)) {
        let v = Object.prototype.hasOwnProperty.call(options, k) ? String(options[k]) : null;
        if (v === null) v = reset === null ? null : reset === '=base' ? base[k] : reset;
        if (v !== null && v !== undefined) await setOk(k, v, 'open');
      }
      // (A computer's shell takes the headers as they are — mpvwin imp.rs apply_pre_init: the user agent as mpv's own
      // option, VLC's when none is given, the rest as http-header-fields items, each escaped as kt-core mpv_header_field.)
      if (headers) { let ua = 'VLC/3.0.20 LibVLC/3.0.20'; const f = []; for (const [k, v] of Object.entries(headers)) { if (k.toLowerCase() === 'user-agent') ua = v; else f.push(`${k}: ${v}`.replace(/\\/g, '\\\\').replace(/,/g, '\\,')); } await setOk('user-agent', ua, 'open'); await setOk('http-header-fields', f.join(','), 'open'); }
      if (options.vo) sent.push(['open', 'vo', options.vo, 'kept (the native side owns vo)']);
      await setOk('pause', options.paused === true || options.paused === 'yes' ? 'yes' : 'no', 'open');
      const r = await m.raw(['loadfile', url]); if (r.error !== 'success') emit({ error: r.error });
    },
    async mpvCommand({ args }) { const r = await m.raw(args); sent.push(['command', args, r.error]); if (r.error !== 'success') { failed.push(['command', args, r.error]); throw new Error(r.error); } },
    async mpvSet({ name, value }) { const r = await setOk(name, value, 'set'); if (r !== 'success') throw new Error(r); },
    async mpvGet({ name }) { return { value: await m.getStr(name) }; },
    async mpvClose() { await m.raw(['stop']); },
    async mpvTimeRate() { /* every change sent at once here */ },
    async mpvShot({ name, subs }) {
      const f = path.join(m.dir, name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'frame.png');
      const r = await m.raw(['screenshot-to-file', f, subs ? 'subtitles' : 'video']);
      if (r.error !== 'success' || !fs.existsSync(f) || !fs.statSync(f).size) throw new Error(`mpv wrote no picture (${r.error})`);
      return { name: path.basename(f), path: f, mime: 'image/png' };
    },
    // (As the computer's shell does it — mpvwin imp.rs frame: a temporary file in software, read back as a data URL.)
    async mpvFrame({ subs, format }) {
      const ext = format === 'jpg' ? 'jpg' : 'png'; const f = path.join(m.dir, `frame-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
      await m.set('screenshot-format', ext); await m.set('screenshot-sw', 'yes'); await m.set('screenshot-high-bit-depth', 'no');
      const r = await m.raw(['screenshot-to-file', f, subs ? 'subtitles' : 'video']);
      if (r.error !== 'success' || !fs.existsSync(f) || !fs.statSync(f).size) throw new Error(`mpv wrote no picture (${r.error})`);
      const b = fs.readFileSync(f); fs.unlinkSync(f); return { url: `data:image/${ext === 'jpg' ? 'jpeg' : 'png'};base64,${b.toString('base64')}` };
    },
    async addListener(ev, fn) { fns.add(fn); return { remove: () => fns.delete(fn) }; },
  };
}

/** A PNG as { w, h, ch, px } (8-bit, not interlaced — what mpv writes). */
function readPng(file) {
  const b = fs.readFileSync(file); let o = 8; let w = 0, h = 0, ct = 0; const idat = [];
  while (o < b.length) { const len = b.readUInt32BE(o); const t = b.toString('ascii', o + 4, o + 8); const d = b.subarray(o + 8, o + 8 + len); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[12]) throw new Error('png: only 8-bit, not interlaced'); ct = d[9]; } else if (t === 'IDAT') idat.push(d); else if (t === 'IEND') break; o += 12 + len; }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct]; if (!ch) throw new Error(`png: colour type ${ct}`);
  const raw = zlib.inflateSync(Buffer.concat(idat)); const stride = w * ch; const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)); const row = px.subarray(y * stride, (y + 1) * stride); const up = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? row[i - ch] : 0, u = up ? up[i] : 0, c = up && i >= ch ? up[i - ch] : 0;
      let v = src[i];
      if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1; else if (f === 4) { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      row[i] = v & 255;
    }
  }
  return { w, h, ch, px };
}
/** How two frames differ: the share of pixels whose channels differ by more than `tol`, and the mean absolute difference. */
function pngDiff(a, b, tol = 24) {
  const A = readPng(a), B = readPng(b); if (A.w !== B.w || A.h !== B.h || A.ch !== B.ch) return { frac: 1, mean: 255 };
  let bad = 0, sum = 0; const n = A.w * A.h;
  for (let i = 0; i < n; i++) { let d = 0; for (let k = 0; k < Math.min(3, A.ch); k++) d = Math.max(d, Math.abs(A.px[i * A.ch + k] - B.px[i * A.ch + k])); sum += d; if (d > tol) bad++; }
  return { frac: bad / n, mean: sum / n };
}

module.exports = { findMpv, hasExe, startMpv, mpvPlug, readPng, pngDiff };
