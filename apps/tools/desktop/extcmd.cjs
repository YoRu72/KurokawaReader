// A player on this computer (src/player/external; extplayer.cjs runs it, extplayer.rs is the Rust build's twin with
// relaylogic.rs's copy of these rules): the shell's own table of the players it knows and where they usually are,
// and the command line it builds itself from a typed request — the page never names a program nor writes an
// argument. A request is checked first: the address http(s) only, subtitles http(s) or a subtitle file the app saved
// in its own temp folder, no line breaks in a header, languages as codes. Pure (no Electron), so tests run it as is.
'use strict';
const path = require('node:path'); const os = require('node:os');

/** Known players, in the order «Automatic» tries them. `headers`: what goes on its command line — User-Agent and
 *  Referer at most (a cookie or an authorisation on a command line would go to every host the player reaches, and is
 *  readable by other programs: those sources go through the app's relay, which sends them to the source's origin
 *  only); none for PotPlayer, whose switches are not documented well enough. `ipc`: it tells where it is (mpv). */
const PLAYERS = [
  { id: 'mpv', name: 'mpv', headers: 'ua-ref', hls: true, subs: 'url', ipc: true,
    paths: { win32: ['mpv.exe', '%ProgramFiles%\\mpv\\mpv.exe', '%LOCALAPPDATA%\\Programs\\mpv\\mpv.exe', '%USERPROFILE%\\scoop\\apps\\mpv\\current\\mpv.exe'], darwin: ['/opt/homebrew/bin/mpv', '/usr/local/bin/mpv', '/Applications/mpv.app/Contents/MacOS/mpv'], linux: ['mpv', '/usr/bin/mpv', '/usr/local/bin/mpv'] } },
  { id: 'vlc', name: 'VLC', headers: 'ua-ref', hls: true, subs: 'path', ipc: false,
    paths: { win32: ['%ProgramFiles%\\VideoLAN\\VLC\\vlc.exe', '%ProgramFiles(x86)%\\VideoLAN\\VLC\\vlc.exe', 'vlc.exe'], darwin: ['/Applications/VLC.app/Contents/MacOS/VLC'], linux: ['vlc', '/usr/bin/vlc'] } },
  { id: 'iina', name: 'IINA', headers: 'ua-ref', hls: true, subs: 'url', ipc: false, paths: { darwin: ['/Applications/IINA.app/Contents/MacOS/iina-cli', '/opt/homebrew/bin/iina', '/usr/local/bin/iina'] } },
  { id: 'mpc-hc', name: 'MPC-HC', headers: 'none', hls: false, subs: 'path', ipc: false, paths: { win32: ['%ProgramFiles%\\MPC-HC\\mpc-hc64.exe', '%ProgramFiles(x86)%\\MPC-HC\\mpc-hc.exe', '%ProgramFiles%\\K-Lite Codec Pack\\MPC-HC64\\mpc-hc64.exe'] } },
  { id: 'mpc-be', name: 'MPC-BE', headers: 'none', hls: false, subs: 'path', ipc: false, paths: { win32: ['%ProgramFiles%\\MPC-BE x64\\mpc-be64.exe', '%ProgramFiles(x86)%\\MPC-BE\\mpc-be.exe'] } },
  { id: 'potplayer', name: 'PotPlayer', headers: 'none', hls: true, subs: 'path', ipc: false, paths: { win32: ['%ProgramFiles%\\DAUM\\PotPlayer\\PotPlayerMini64.exe', '%ProgramFiles(x86)%\\DAUM\\PotPlayer\\PotPlayerMini.exe'] } },
];
const byId = (id) => PLAYERS.find((p) => p.id === id);
/** The decoding arguments the page may ask mpv for (Settings → Player → Decoding; src/player/mpvOptions.ts makes them):
 *  exactly these strings — anything else in a request is dropped, never passed on. */
const MPV_DECODING = new Set(['--hwdec=auto', '--hwdec=auto-copy', '--hwdec=no', '--vo=gpu-next,gpu', '--vo=gpu', '--deband=yes', '--vf=format=yuv420p', '--video-sync=display-resample', '--sub-ass-override=force', '--blend-subtitles=video', '--sub-ass-scale-with-window=yes']);
/** The one argument with a value of the page's own: `--sub-font=<family>` (printable, 1..128 characters;
 *  src/player/mpvOptions.ts SUB_FONT_ARG, relaylogic.rs mpv_arg_ok). */
const SUB_FONT_ARG = /^--sub-font=[^\u0000-\u001f\u007f]{1,128}$/;
const mpvArgOk = (x) => typeof x === 'string' && (MPV_DECODING.has(x) || SUB_FONT_ARG.test(x));
const SUB_EXT = /\.(srt|ass|ssa|vtt|sub)$/i;
const isHttp = (u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u) && u.length < 8192;
const clean = (s, n = 300) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const noBreak = (s) => typeof s === 'string' && !/[\r\n\0]/.test(s) && s.length < 4096;

/** The request checked; a reason when it is refused. `tempDirs`: where the app saves subtitles for players that read
 *  them only from disk. */
function check(r, tempDirs) {
  if (!r || typeof r !== 'object') return { error: 'request' };
  if (!isHttp(r.target)) return { error: 'target' };
  const subs = [];
  for (const s of Array.isArray(r.subs) ? r.subs.slice(0, 20) : []) {
    const at = String(s && s.at || '');
    if (isHttp(at)) { subs.push({ at, isDefault: !!s.isDefault }); continue; }
    const abs = path.isAbsolute(at) ? path.resolve(at) : '';
    if (abs && SUB_EXT.test(abs) && tempDirs.some((d) => path.dirname(abs) === path.resolve(d))) { subs.push({ at: abs, isDefault: !!s.isDefault }); continue; }
    return { error: 'subtitle' };
  }
  const h = r.headers && typeof r.headers === 'object' ? r.headers : {};
  const headers = {};
  if (h.ua !== undefined) { if (!noBreak(h.ua)) return { error: 'header' }; headers.ua = h.ua; }
  if (h.referer !== undefined) { if (!noBreak(h.referer) || !isHttp(h.referer)) return { error: 'header' }; headers.referer = h.referer; }
  // (Only User-Agent and Referer ever reach a command line; any other header is refused here — the page sends such a
  // source through the relay.)
  if (Array.isArray(h.others) && h.others.length) return { error: 'header' };
  const langs = (a) => (Array.isArray(a) ? a.map(String).filter((x) => /^[a-z]{2,3}$/.test(x)).slice(0, 10) : []);
  const start = Number(r.start);
  // (The show's subtitle pack's fonts folder, for mpv: an absolute folder that is there, no line breaks, no «..».)
  let fontsDir = '';
  if (r.fontsDir !== undefined && r.fontsDir !== '') { const f = String(r.fontsDir); let isDir = false; try { isDir = require('node:fs').statSync(f).isDirectory(); } catch { isDir = false; } if (!path.isAbsolute(f) || !noBreak(f) || /(^|[\\/])\.\.([\\/]|$)/.test(f) || !isDir) return { error: 'fonts' }; fontsDir = path.resolve(f); }
  // (More font folders — the reader's font folder, the default font's — same rules; one not there is left out, not
  // refused: a folder on a drive not plugged in must not stop the video.)
  const fontDirs = fontsDir ? [fontsDir] : [];
  for (const x of Array.isArray(r.fontsDirs) ? r.fontsDirs.slice(0, 4) : []) {
    const f = String(x ?? ''); if (!path.isAbsolute(f) || !noBreak(f) || /(^|[\\/])\.\.([\\/]|$)/.test(f)) return { error: 'fonts' };
    let isDir = false; try { isDir = require('node:fs').statSync(f).isDirectory(); } catch { isDir = false; }
    if (isDir && !fontDirs.includes(path.resolve(f))) fontDirs.push(path.resolve(f));
  }
  // (Buffering for mpv: three whole numbers, clamped here again — read-ahead 5..1200 s, cache read-ahead..1200 s,
  // size 25..2048 MB; anything else in it is refused.)
  let cache = null;
  if (r.cache !== undefined && r.cache !== null) {
    const c = r.cache; const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : NaN);
    if (typeof c !== 'object' || Object.keys(c).some((k) => !['secs', 'readahead', 'mb'].includes(k)) || [c.secs, c.readahead, c.mb].some((v) => Number.isNaN(n(v)))) return { error: 'cache' };
    const readahead = Math.max(5, Math.min(1200, n(c.readahead))); cache = { readahead, secs: Math.max(readahead, Math.min(1200, n(c.secs))), mb: Math.max(25, Math.min(2048, n(c.mb))) };
  }
  // (Decoding: only the arguments on the list, each once, at most one per option.)
  const mpv = []; for (const x of Array.isArray(r.mpv) ? r.mpv.slice(0, 20) : []) { if (!mpvArgOk(x)) continue; const k = x.slice(0, x.indexOf('=')); if (!mpv.some((y) => y.startsWith(k + '='))) mpv.push(x); }
  return { req: { target: r.target, title: clean(r.title), start: Number.isFinite(start) && start > 0 ? start : 0, subs, headers, slang: langs(r.slang), alang: langs(r.alang), fontsDir, fontDirs, cache, mpv } };
}

/** mpv reads ONE flat fonts folder (--sub-fonts-dir): the checked folders as one. A single folder with no sub-folder
 *  holding fonts is passed as it is; otherwise their font files (sub-folders included, 8 deep) are mirrored into
 *  `dest` — linked where the disk allows, else copied —, incrementally (a file kept while its size is the same and
 *  it is not older than its source), capped (4000 files, 500 MB), and files no longer in the folders removed. Names:
 *  an 8-hex hash of the source path and its own name (two «Regular.ttf» in two sub-folders never clash). Returns the
 *  folder for mpv ('' for none). relaylogic.rs fonts_dir_for is the Rust build's twin. */
const FONT_FILE = /\.(ttf|otf|ttc|otc)$/i;
const fnv = (s) => { let h = 0x811c9dc5; for (const b of Buffer.from(s, 'utf8')) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
function fontsDirFor(dirs, dest, cap = { files: 4000, bytes: 500 * 1024 * 1024 }) {
  const fs = require('node:fs'); const list = (dirs || []).filter(Boolean); if (!list.length) return '';
  const fontsIn = (d, depth, out) => { if (depth > 8 || out.length >= cap.files) return out; let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return out; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) fontsIn(p, depth + 1, out); else if (e.isFile() && FONT_FILE.test(e.name) && out.length < cap.files) out.push(p); } return out; };
  if (list.length === 1) { let sub = false; try { sub = fs.readdirSync(list[0], { withFileTypes: true }).some((e) => e.isDirectory() && fontsIn(path.join(list[0], e.name), 1, []).length); } catch { sub = false; } if (!sub) return list[0]; }
  fs.mkdirSync(dest, { recursive: true }); const keep = new Set(); let bytes = 0;
  for (const d of list) for (const src of fontsIn(d, 0, [])) {
    if (keep.size >= cap.files) break; let st; try { st = fs.statSync(src); } catch { continue; } if (bytes + st.size > cap.bytes) continue;
    const name = `${fnv(src)}-${path.basename(src).replace(/[^\w.\- ]+/g, '_').slice(-80)}`; const to = path.join(dest, name); keep.add(name); bytes += st.size;
    try { const o = fs.statSync(to); if (o.size === st.size && o.mtimeMs >= st.mtimeMs) continue; fs.rmSync(to, { force: true }); } catch { /* not there yet */ }
    try { fs.linkSync(src, to); } catch { try { fs.copyFileSync(src, to); } catch { keep.delete(name); bytes -= st.size; } }
  }
  for (const n of fs.readdirSync(dest)) if (!keep.has(n)) try { fs.rmSync(path.join(dest, n), { force: true }); } catch { /* in use */ }
  return dest;
}

const secs = (s) => (s > 0 ? String(Math.round(s * 10) / 10) : '');
const hms = (s) => { const t = Math.floor(s); return `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
/** The arguments for a known player (`id`) or for the program the user chose with its arguments line (`template`). */
function build(id, q, template) {
  const a = []; const ua = q.headers.ua; const ref = q.headers.referer;
  const def = q.subs.find((s) => s.isDefault) || q.subs[0];
  switch (id) {
    case 'mpv': case 'iina': {
      const o = (x) => (id === 'iina' ? `--mpv-${x.replace(/^--/, '')}` : x);
      if (id === 'iina') a.push('--keep-running');                 // (iina-cli stays until IINA's window is closed)
      if (q.title) a.push(o(`--force-media-title=${q.title}`));
      if (q.start) a.push(o(`--start=${secs(q.start)}`));
      // (The pick first: mpv shows an outside file before the video's own, and the earliest of the same language.)
      for (const s of [...q.subs.filter((x) => x.isDefault), ...q.subs.filter((x) => !x.isDefault)]) a.push(o(`--sub-file=${s.at}`));
      if (q.fontsDir) a.push(o(`--sub-fonts-dir=${q.fontsDir}`));
      if (q.slang.length) a.push(o(`--slang=${q.slang.join(',')}`));
      if (q.alang.length) a.push(o(`--alang=${q.alang.join(',')}`));
      if (ua) a.push(o(`--user-agent=${ua}`));
      if (ref) a.push(o(`--referrer=${ref}`));
      if (q.cache) a.push(o('--cache=yes'), o(`--cache-secs=${q.cache.secs}`), o(`--demuxer-readahead-secs=${q.cache.readahead}`), o(`--demuxer-max-bytes=${q.cache.mb}MiB`));
      // (Decoding asked in Settings: its hwdec in place of «auto-safe», the rest after it; none — the arguments as always.)
      if (id === 'mpv') { const dec = q.mpv || []; a.push(dec.find((x) => x.startsWith('--hwdec=')) || '--hwdec=auto-safe', ...dec.filter((x) => !x.startsWith('--hwdec=')), '--input-ipc-server=${ipc}', '--idle=no', '--keep-open=no', '--', q.target); }
      else a.push(q.target);
      return { args: a, ipc: id === 'mpv' };
    }
    case 'vlc':
      if (q.title) a.push(`--meta-title=${q.title}`);
      if (q.start) a.push(`--start-time=${secs(q.start)}`);
      if (def) a.push(`--sub-file=${def.at}`);
      if (q.slang.length) a.push(`--sub-language=${q.slang.join(',')}`);
      if (q.alang.length) a.push(`--audio-language=${q.alang.join(',')}`);
      if (ua) a.push(`--http-user-agent=${ua}`);
      if (ref) a.push(`--http-referrer=${ref}`);
      a.push('--play-and-exit', '--no-one-instance', q.target);
      return { args: a, ipc: false };
    case 'mpc-hc': case 'mpc-be':
      a.push(q.target, '/play', '/close');
      if (q.start) a.push('/start', String(Math.round(q.start * 1000)));
      for (const s of q.subs) a.push('/sub', s.at);
      return { args: a, ipc: false };
    case 'potplayer':
      a.push(q.target);
      if (q.start) a.push(`/seek=${hms(q.start)}`);
      if (def) a.push(`/sub=${def.at}`);
      return { args: a, ipc: false };
    default: return custom(template || '', q);
  }
}
/** The chosen program's arguments line: split like a shell would, never given to one; each placeholder filled inside
 *  its own argument; an argument whose placeholder is empty left out; with no {url}, the address comes last. */
function custom(line, q) {
  const def = q.subs.find((s) => s.isDefault) || q.subs[0];
  const vals = { url: q.target, title: q.title, start: secs(q.start), startms: q.start ? String(Math.round(q.start * 1000)) : '', sub: def ? def.at : '', ua: q.headers.ua || '', referrer: q.headers.referer || '' };
  let hadUrl = false; const out = [];
  for (const w of splitArgs(line)) {
    let empty = false; let any = false;
    const f = w.replace(/\{(url|title|start|startms|sub|ua|referrer)\}/g, (_m, k) => { any = true; if (k === 'url') hadUrl = true; const v = vals[k]; if (!v) empty = true; return v; });
    if (any && empty) continue;
    // (An argument that is only a placeholder and whose value starts with «-» would be read as an option: left out.)
    if (any && /^\{(url|title|start|startms|sub|ua|referrer)\}$/.test(w) && f.startsWith('-')) continue;
    out.push(f);
  }
  if (!hadUrl) out.push(q.target);
  return { args: out, ipc: false };
}
function splitArgs(line) {
  const out = []; let cur = ''; let qt = null; let has = false; line = String(line || '');
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (qt) { if (c === qt) qt = null; else if (c === '\\' && qt === '"' && (line[i + 1] === '"' || line[i + 1] === '\\')) cur += line[++i]; else cur += c; continue; }
    if (c === '"' || c === "'") { qt = c; has = true; continue; }
    if (/\s/.test(c)) { if (cur || has) out.push(cur); cur = ''; has = false; continue; }
    cur += c; has = true;
  }
  if (cur || has) out.push(cur);
  return out;
}
/** What the chosen program's arguments line sends itself: User-Agent and Referer when it places them, else nothing. */
const customHeaders = (line) => (/\{ua\}/.test(line || '') && /\{referrer\}/.test(line || '') ? 'ua-ref' : 'none');
const tempDirs = (extra = []) => [path.join(os.tmpdir(), 'kurokawa-clip'), os.tmpdir(), ...extra];
module.exports = { PLAYERS, MPV_DECODING, SUB_FONT_ARG, mpvArgOk, fontsDirFor, byId, check, build, custom, splitArgs, customHeaders, tempDirs, isHttp };
