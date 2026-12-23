// The decoding settings as mpv's options (src/player/mpvOptions.ts), both mpvs: the phone's own (the Android engine)
// and mpv on a computer (the shell's arguments, desktop/extcmd.cjs). Alone: the defaults give exactly the options used
// before (the phone: MediaCodec with a copy back, the usual renderer, no debanding; the computer: nothing added, the
// shell's «--hwdec=auto-safe»); each choice maps to its option on each platform; a value unknown or of no use to the
// platform is dropped (never passed on); the shell keeps only its own list — the same list as the page's — and puts a
// hwdec asked for in place of auto-safe; a decode failure is told from a network one; the software retry comes first
// in the chain once; the display mode for a frame rate. In a browser: Settings → Player → «Decoding» on a phone and a
// computer (English and Arabic) — the phone's rows only on the phone, the computer's hint line; switches, no controls
// touching, targets ≥ 48 / 40 px; «Reset decoding settings» with Undo; on the stubbed phone, the default options sent to
// mpv unchanged, a failed start tried again once in software, then the failure screen offering «Reset decoding settings
// and try again» after a change, which reopens with the defaults. Shots only with --shots <dir>.
// KR_REAL_VIDEO=<file> (local only): when an mpv binary is on this machine, each option set is played headless on it.
const { showGroup } = require('./playergroups.cjs');
const path = require('node:path'); const fs = require('node:fs'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.otf': 'empty' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }

(async () => {
  const M = await load('player/mpvOptions.ts'); const R = await load('player/recovery.ts'); const X = require('../desktop/extcmd.cjs');
  // ---- the phone
  const A = (p, o) => M.mpvDecoding('android', p, o);
  ok('phone, defaults: exactly the options before (hwdec mediacodec-copy, vo gpu, deband no) and nothing else', eq(A({}), { hwdec: 'mediacodec-copy', deband: 'no', vo: 'gpu' }), A({}));
  ok('phone, an empty or broken store: the defaults', eq(A(undefined), A({})) && eq(A({ hwdec: 'turbo', deband: 'yes', gpuNext: 1, mpvAssRes: 'huge' }), A({})));
  ok('phone, Hardware first (direct): MediaCodec straight to the screen with its own output', eq(A({ hwdec: 'direct' }), { hwdec: 'mediacodec', deband: 'no', vo: 'mediacodec_embed' }));
  ok('phone, Software only: hwdec no', A({ hwdec: 'sw' }).hwdec === 'no');
  ok('phone, choices the phone does not offer (hwfirst, hwcopy) → its default', A({ hwdec: 'hwfirst' }).hwdec === 'mediacodec-copy' && A({ hwdec: 'hwcopy' }).hwdec === 'mediacodec-copy');
  ok('phone, the newer renderer falls back by itself: vo gpu-next,gpu', A({ gpuNext: true }).vo === 'gpu-next,gpu');
  ok('phone, deband on: yes', A({ deband: true }).deband === 'yes');
  ok('phone, 10-bit to 8-bit: vf format=yuv420p (not with direct, mpv draws nothing there)', A({ yuv420p: true }).vf === 'format=yuv420p' && !('vf' in A({ yuv420p: true, hwdec: 'direct' })));
  ok('phone, styled subtitles at the video\'s resolution / scaled with the window (S10: their style is the subtitle settings\' three ways, not a decoding choice)', !('sub-ass-override' in A({ mpvAssPlain: true })) && A({ mpvAssRes: 'video' })['blend-subtitles'] === 'video' && A({ mpvAssScale: true })['sub-ass-scale-with-window'] === 'yes');
  ok('phone, matching the refresh rate is no mpv option (the screen\'s mode is set apart)', eq(A({ matchRefresh: true }), A({})));
  ok('phone, a software retry: hwdec no and the usual output even when direct is chosen', eq(A({ hwdec: 'direct' }, { softwareOnce: true }), { hwdec: 'no', deband: 'no', vo: 'gpu' }));
  ok('phone, the 10-bit filter kept first beside the mirroring filters', M.mpvVf({ yuv420p: true }, ['hflip', '']) === 'format=yuv420p,hflip' && M.mpvVf({}, ['vflip']) === 'vflip' && M.mpvVf({}, []) === '');
  const E = await load('player/engine.ts');
  const P0 = (await load('player/prefs.ts')).DEFAULT_PREFS;
  ok('phone, the engine\'s whole map with the default preferences: the options of before (+ the sound\'s two, + PLY2\'s three subtitle-placement ones, + A1\'s subtitle style, sub-ass-override «no», Harbor\'s «Keep original» (S10), the subtitle frame rate 0)', eq(Object.keys(E.mpvExtra(P0)).sort(), [...new Set(['audio-channels', 'deband', 'hwdec', 'sub-ass-force-margins', 'sub-pos', 'sub-use-margins', 'sub-fps', 'vo', 'volume-max', 'sub-ass-override', ...M.PHONE_STYLE_OPEN_KEYS])].sort()) && E.mpvExtra(P0)['sub-ass-override'] === 'no' && E.mpvExtra(P0).hwdec === 'mediacodec-copy' && E.mpvExtra(P0).vo === 'gpu' && E.mpvExtra(P0).deband === 'no' && E.mpvExtra(P0)['sub-fps'] === '0', E.mpvExtra(P0));
  // ---- the computer
  ok('computer, defaults: nothing added (the shell keeps its own --hwdec=auto-safe)', eq(M.mpvDecoding('pc', {}), {}) && eq(M.pcMpvArgs({}), []) && eq(M.pcMpvArgs(P0), []));
  ok('computer, Hardware first / copied back / software → auto / auto-copy / no', M.pcMpvArgs({ hwdec: 'hwfirst' })[0] === '--hwdec=auto' && M.pcMpvArgs({ hwdec: 'hwcopy' })[0] === '--hwdec=auto-copy' && M.pcMpvArgs({ hwdec: 'sw' })[0] === '--hwdec=no');
  ok('computer, the phone-only «direct» → dropped (the default)', eq(M.pcMpvArgs({ hwdec: 'direct' }), []));
  const all = M.pcMpvArgs({ hwdec: 'sw', gpuNext: true, deband: true, yuv420p: true, matchRefresh: true, mpvAssRes: 'video', mpvAssScale: true, decodeRetrySw: false });
  ok('computer, everything on: one argument per option, in a fixed order', eq(all, ['--hwdec=no', '--vo=gpu-next,gpu', '--deband=yes', '--vf=format=yuv420p', '--video-sync=display-resample', '--blend-subtitles=video', '--sub-ass-scale-with-window=yes']), all);
  ok('the allow-list: unknown keys and values dropped', eq(M.allowedOnly('pc', { hwdec: 'vaapi', 'glsl-shaders': '/x', deband: 'yes', vo: 1 }), { deband: 'yes' }) && eq(M.allowedOnly('android', { 'video-sync': 'display-resample', vf: 'lavfi=[x]' }), {}));
  ok('the shell\'s list is exactly the page\'s computer list', eq([...X.MPV_DECODING].sort(), [...M.PC_ALLOWED_ARGS].sort()), { shell: [...X.MPV_DECODING], page: M.PC_ALLOWED_ARGS });
  const sh = (mpv) => { const r = X.check({ target: 'https://cdn.test/v.mkv', ...(mpv ? { mpv } : {}) }, []); return X.build('mpv', r.req).args; };
  const before = ['--hwdec=auto-safe', '--input-ipc-server=${ipc}', '--idle=no', '--keep-open=no', '--', 'https://cdn.test/v.mkv'];
  ok('shell: no decoding asked → the arguments exactly as before', eq(sh(), before) && eq(sh([]), before), sh());
  ok('shell: a hwdec asked in place of auto-safe, the rest after it', eq(sh(['--hwdec=no', '--deband=yes']), ['--hwdec=no', '--deband=yes', ...before.slice(1)]), sh(['--hwdec=no', '--deband=yes']));
  ok('shell: unknown arguments dropped, one per option, not a string → dropped', eq(sh(['--glsl-shaders=/tmp/x', '--hwdec=auto', '--hwdec=no', '--script=/x.lua', 5, '--deband=no']), ['--hwdec=auto', ...before.slice(1)]));
  // (PERF1: the default font by name on a computer's mpv — one rule on the page, the shell and its Rust twin — and the
  // font folders as mpv's ONE flat folder, sub-folders included.)
  ok('computer: --sub-font=<the default family> made by the page', eq(M.pcFontArgs('KFGQPC Uthman Taha Naskh'), ['--sub-font=KFGQPC Uthman Taha Naskh']) && eq(M.pcFontArgs(''), []) && eq(M.pcFontArgs('a\nb'), []) && eq(M.pcFontArgs('x'.repeat(129)), []));
  ok('the same --sub-font rule on the page and in the shell', M.SUB_FONT_ARG.source === X.SUB_FONT_ARG.source);
  const relay = fs.readFileSync(path.join(__dirname, '..', 'desktop-tauri/src-tauri/src/relaylogic.rs'), 'utf8');
  ok('the Rust shell: the same decoding list and a --sub-font rule (1..128, no control characters)', eq(JSON.parse('[' + /MPV_DECODING: \[&str; \d+\] = \[([^\]]*)\]/.exec(relay)[1] + ']').sort(), [...M.PC_ALLOWED_ARGS].sort()) && /strip_prefix\("--sub-font="\)/.test(relay) && /\(1\.\.=128\)\.contains/.test(relay) && /is_control/.test(relay));
  ok('shell: --sub-font kept (after the decoding ones), a broken one dropped', eq(sh(['--deband=yes', '--sub-font=KFGQPC Uthman Taha Naskh', '--sub-font=\u0007bad']), ['--hwdec=auto-safe', '--deband=yes', '--sub-font=KFGQPC Uthman Taha Naskh', ...before.slice(1)]), sh(['--deband=yes', '--sub-font=KFGQPC Uthman Taha Naskh']));
  {
    const os = require('node:os'); const R0 = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-mpvfonts-')); const U = path.join(R0, 'user'), D = path.join(R0, 'def'), DEST = path.join(R0, 'mpv-fonts');
    fs.mkdirSync(path.join(U, 'a', 'b'), { recursive: true }); fs.mkdirSync(D); fs.writeFileSync(path.join(U, 'top.ttf'), '0123'); fs.writeFileSync(path.join(U, 'a', 'Regular.otf'), '01234'); fs.writeFileSync(path.join(U, 'a', 'b', 'Regular.otf'), '012345'); fs.writeFileSync(path.join(U, 'a', 'notes.txt'), 'x'); fs.writeFileSync(path.join(D, 'KT-Uthman.ttf'), 'ttf');
    const r = X.check({ target: 'https://cdn.test/v.mkv', fontsDirs: [U, D, path.join(R0, 'unplugged')] }, []);
    ok('shell: font folders checked; one not there left out (not refused); relative refused', !r.error && eq(r.req.fontDirs, [U, D]) && X.check({ target: 'https://cdn.test/v.mkv', fontsDirs: ['rel/x'] }, []).error === 'fonts', r);
    ok('one flat folder: a single folder with no sub-folders passed as it is', X.fontsDirFor([D], DEST) === D && X.fontsDirFor([], DEST) === '');
    const got = X.fontsDirFor(r.req.fontDirs, DEST); const names = fs.readdirSync(DEST);
    ok('one flat folder: sub-folders\' fonts and the default font mirrored, same names kept apart, no non-font', got === DEST && names.length === 4 && names.filter((n) => n.endsWith('-Regular.otf')).length === 2 && names.some((n) => n.endsWith('-KT-Uthman.ttf')), names);
    const ino = fs.statSync(path.join(DEST, names.find((n) => n.endsWith('-top.ttf')))).ino; X.fontsDirFor(r.req.fontDirs, DEST);
    ok('one flat folder: incremental (an unchanged file left as it is)', fs.statSync(path.join(DEST, names.find((n) => n.endsWith('-top.ttf')))).ino === ino);
    fs.rmSync(path.join(U, 'top.ttf')); X.fontsDirFor(r.req.fontDirs, DEST);
    ok('one flat folder: a font gone from the folders removed', fs.readdirSync(DEST).length === 3);
    X.fontsDirFor(r.req.fontDirs, DEST, { files: 1, bytes: 1 << 30 }); ok('one flat folder: capped', fs.readdirSync(DEST).length === 1);
    const a = X.build('mpv', { ...r.req, fontsDir: X.fontsDirFor(r.req.fontDirs, DEST) }).args; ok('mpv gets --sub-fonts-dir=<the flat folder>', a.includes(`--sub-fonts-dir=${DEST}`), a);
    fs.rmSync(R0, { recursive: true, force: true });
  }
  ok('shell: a program picked by hand takes none of it', !X.build('chosen', X.check({ target: 'https://cdn.test/v.mkv', mpv: ['--deband=yes'] }, []).req, '{url}').args.some((x) => /deband/.test(x)));
  // ---- defaults and rows
  ok('defaults are default on both; a row the platform does not show does not count', M.decodingIsDefault('android', {}) && M.decodingIsDefault('pc', {}) && !M.decodingIsDefault('android', { deband: true }) && M.decodingIsDefault('pc', { decodeRetrySw: false }) && M.decodingIsDefault('pc', { hwdec: 'direct' }));
  ok('rows: the retry in software on the phone only; the computer\'s renderer choice in place of «newer renderer», plus Harbor\'s picture rows (HDR, RTX, quality, curve, interpolation)', M.DECODING_ROWS.android.includes('decodeRetrySw') && !M.DECODING_ROWS.pc.includes('decodeRetrySw') && !M.DECODING_ROWS.pc.includes('gpuNext') && ['pcRenderer', 'motionInterp', 'hdrToSdr', 'rtxHdr', 'mpvQuality', 'toneMapping'].every((k) => M.DECODING_ROWS.pc.includes(k)));
  ok('the display\'s HDR: Windows only, never while mapping HDR to SDR', M.pcVideo({ hdrDisplay: true, hdrToSdr: false }, true).hdrDisplay === true && M.pcVideo({ hdrDisplay: true, hdrToSdr: false }, false).hdrDisplay === false && M.pcVideo({ hdrDisplay: true }, true).hdrDisplay === false && M.pcVideo({}, true).hdrDisplay === false && M.PC_WINDOWS_ROWS.includes('hdrDisplay'));
  ok('no HDR options anywhere (tone mapping, peak, gamut, Dolby Vision)', !JSON.stringify(M.MPV_ALLOWED).match(/tone|peak|gamut|dolby|hdr/i));
  // ---- recovery
  const df = (kind, why, startup = true) => R.decodeFailure({ kind, why, startup });
  ok('a decode failure: at the start, an error or no frame; not a stall, a cap, a start-up limit, an error naming the network, nor one mid-way', df('error', 'libmpv: cannot open') && df('frame', 'frame') && !df('stall', 'stall') && !df('cap', 'cap') && !df('startup', 'startup') && !df('error', 'HTTP error 403 Forbidden') && !df('error', 'tcp: connection refused') && !df('error', 'libmpv: cannot open', false));
  const ctx = { platform: 'android', engine: 'mpv', switched: false, switchOn: true, mpvHere: true, canFallback: false, codecError: false, canConvert: false, converted: false };
  ok('the chain: software first when asked (mpv only), else as before', R.nextStep({ ...ctx, softwareRetry: true }) === 'software' && R.nextStep(ctx) === 'final' && R.nextStep({ ...ctx, engine: 'web', softwareRetry: true }) === 'final');
  // ---- the screen's mode
  const modes = [{ id: 1, w: 1080, h: 2400, hz: 60 }, { id: 2, w: 1080, h: 2400, hz: 120 }, { id: 3, w: 1080, h: 2400, hz: 48 }, { id: 4, w: 720, h: 1600, hz: 24 }, { id: 5, w: 1080, h: 2400, hz: 90 }];
  ok('display mode: 23.976 fps → 48 Hz (same size, a whole multiple), not the 24 Hz of another size', M.refreshModeFor(23.976, modes, modes[0])?.id === 3);
  ok('display mode: 30 fps at 60 Hz → none (fits already); 25 fps → none fits; unknown fps → none', M.refreshModeFor(30, modes, modes[0]) === null && M.refreshModeFor(25, modes, modes[0]) === null && M.refreshModeFor(NaN, modes, modes[0]) === null);

  // ---- the phone's mpv: every option the page can send at open is one the native side really applies
  const java = fs.readFileSync(path.join(__dirname, '..', 'native', 'android', 'KtMpv.java'), 'utf8');
  const blk = (java.split('// open-options:begin')[1] || '').split('// open-options:end')[0];
  const jPairs = {}; for (const m of blk.matchAll(/\{\s*"([^"]+)",\s*(null|"([^"]*)")\s*\}/g)) jPairs[m[1]] = m[2] === 'null' ? null : m[3];
  ok('KtMpv.java\'s open list has the very pairs of MPV_OPEN_OPTIONS (names and reset values)', eq(jPairs, M.MPV_OPEN_OPTIONS), { java: jPairs, ts: M.MPV_OPEN_OPTIONS });
  ok('KtMpv.java applies the open list (no second, shorter list of names)', /for \(String\[\] kv : OPEN_OPTIONS\)/.test(java) && !/new String\[\] \{ "aid", "sid"/.test(java));
  // (subtitles-2: the computer's subtitle encoding — the shell's default mpv's own auto-detection (UTF-8 first), never a
  // fixed utf-8; the reader's «Encoding» sent at open, taken by the shell's open list, and live through the property bridge.)
  { const imp = fs.readFileSync(path.join(__dirname, '..', 'desktop-tauri/src-tauri/src/mpvwin/imp.rs'), 'utf8');
    const rules = fs.readFileSync(path.join(__dirname, '..', 'core/kt-core/src/mpvrules.rs'), 'utf8');
    const cps = [...imp.matchAll(/set\("sub-codepage", "([^"]*)"\)/g)].map((m) => m[1]);
    ok('Windows shell: sub-codepage «auto» at start (a file in UTF-8 stays UTF-8, another is guessed), no fixed utf-8', eq(cps, ['auto']), cps);
    const openList = JSON.parse('[' + /pub const OPEN_OPTIONS: &\[&str\] = &\[([^\]]*)\]/.exec(rules)[1].replace(/,\s*$/, '') + ']');
    ok('Windows shell: the page\'s sub-codepage is an open option it takes, and not a blocked property', openList.includes('sub-codepage') && !/"sub-codepage"|"sub-code/.test(/BLOCKED: &\[&str\] = &\[([^\]]*)\]/.exec(rules)[1]));
    const desk = (p) => { globalThis.window = { kurokawaTools: {} }; try { return E.mpvExtra({ ...P0, ...p }); } finally { delete globalThis.window; } };
    ok('computer: the encoding sent at open — «auto» by default, the reader\'s choice when made, the mpv.conf line last', desk({})['sub-codepage'] === 'auto' && desk({ subCodepage: 'windows-1256' })['sub-codepage'] === 'windows-1256' && desk({ subCodepage: 'windows-1256', mpvConf: 'sub-codepage=cp1251' })['sub-codepage'] === 'cp1251', [desk({}), desk({ subCodepage: 'windows-1256' })]);
    ok('computer: of the phone\'s style rows only the encoding is sent at open', M.PHONE_STYLE_OPEN_KEYS.filter((k) => k in desk({}) && k !== 'sub-pos').join() === 'sub-codepage', Object.keys(desk({})));
    const subs = fs.readFileSync(path.join(__dirname, '..', 'src/player/subtitles.ts'), 'utf8');
    ok('computer: the encoding written live as the style is applied (the property bridge)', /if \(mpv && !phoneMpv\) \{[^}]*mpv\.set\('sub-codepage'/.test(subs)); }
  const B = await load('player/buffer.ts');
  const sent = new Set(['start', 'paused', 'alang', 'slang', 'speed', 'http-header-fields']);
  const decoSets = [{}, { hwdec: 'direct' }, { hwdec: 'sw' }, { gpuNext: true, deband: true, yuv420p: true, mpvAssRes: 'video', mpvAssScale: true }];
  for (const s of decoSets) for (const k of Object.keys(E.mpvExtra({ ...P0, ...s }))) sent.add(k);
  for (const k of Object.keys(B.mpvBufferOptions(B.clampBuffer({ on: true }, 'phone')))) sent.add(k);
  for (const k of Object.keys(M.MPV_ALLOWED.android)) sent.add(k);
  const missing = [...sent].filter((k) => !['start', 'paused', 'vo'].includes(k) && !(k in jPairs));
  ok(`every option the page sends at open (${sent.size}: decoding, sound, buffering, tracks) is in the native list`, missing.length === 0, missing);
  ok('volume-max 200, the buffer options and the channels among them', ['volume-max', 'cache-secs', 'demuxer-readahead-secs', 'demuxer-max-bytes', 'cache', 'audio-channels'].every((k) => sent.has(k) && k in jPairs));
  ok('start / paused / vo: handled apart by the native side', /opt\.has\("start"\)/.test(java) && /optBoolean\("paused"/.test(java) && /optString\("vo"/.test(java));
  ok('properties set while playing (af, audio-delay, sub-delay) are kept until mpv is made, never dropped', /early\.put\(name, value\)/.test(java) && /early\.entrySet\(\)/.test(java));
  const conf = E.mpvExtra({ ...P0, mpvConf: 'cache-secs=60\nsub-ass-override=force\nscript=/x.lua\n# c\nprofile=low-latency' });
  ok('the reader\'s own mpv.conf: names the phone takes are kept, others dropped (not sent to be ignored)', conf['cache-secs'] === '60' && conf['sub-ass-override'] === 'force' && !('script' in conf) && !('profile' in conf), conf);

  // ---- the real episode on a real mpv (local only)
  const REAL = process.env.KR_REAL_VIDEO || '';
  if (REAL) {
    let mpvBin = ''; try { mpvBin = execFileSync('which', ['mpv']).toString().trim(); } catch { mpvBin = ''; }
    if (!mpvBin) console.log('real: no mpv binary on this machine — the options were not played (nothing installed)');
    else {
      const sets = [{}, { hwdec: 'hwfirst' }, { hwdec: 'hwcopy' }, { hwdec: 'sw' }, { gpuNext: true }, { deband: true }, { yuv420p: true }, { matchRefresh: true }, { mpvAssRes: 'video' }, { mpvAssScale: true }, { hwdec: 'sw', gpuNext: true, deband: true, yuv420p: true, matchRefresh: true, mpvAssRes: 'video', mpvAssScale: true }];
      for (const s of sets) {
        const args = M.pcMpvArgs(s).filter((a) => !/^--vo=/.test(a)); let okRun = true; let err = '';
        try { execFileSync(mpvBin, ['--no-config', '--vo=null', '--ao=null', '--frames=48', '--msg-level=all=error', ...args, '--', REAL], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }); } catch (e) { okRun = false; err = String(e.stderr || e.message).slice(0, 300); }
        ok(`real mpv accepts ${JSON.stringify(args)}`, okRun, err);
      }
      let voOk = true; try { execFileSync(mpvBin, ['--no-config', '--vo=gpu-next,gpu,null', '--ao=null', '--frames=10', '--', REAL], { stdio: 'ignore', timeout: 120000 }); } catch { voOk = false; }
      ok('real mpv accepts the renderer list with its fall-back', voOk);
    }
  }

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const errors = [];
  const open = async (kind, lang, o = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark', hasTouch: kind !== 'pc' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rr) => rr.fulfill({ status: 404, body: '' }));
    await p.addInitScript(([k, l, ex]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__toasts = [];
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, extPlayers: async () => ({ found: [{ id: 'mpv', name: 'mpv' }], chosen: null }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else {
        const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
        const plugin = new Proxy({ addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
          mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); if (window.__mpvRefuse) throw new Error('libmpv: cannot open'); },
          mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); }, mpvGet: async () => ({ value: null }),
          localUrl: async () => ({ url: 'http://127.0.0.1:9/nothing.mkv' }) },
        { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); if (ex.prefs) localStorage.setItem('kt.player', JSON.stringify(ex.prefs)); if (ex.mark) localStorage.setItem('kt.player.decodingChanged', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', ...(ex.settings || {}) })); }
    }, [kind, lang, o]);
    await p.goto(base + '#/'); await p.waitForTimeout(600);
    return { p, ctx };
  };
  const decRows = (p) => p.evaluate(() => { const g = document.querySelector('.kt-dec-rows'); if (!g) return null; const r = (e) => e.getBoundingClientRect();
    const ctrls = [...g.querySelectorAll('.row > button, .row > input, .switch-row > input, .kt-dec-reset')].filter((e) => e.offsetParent);
    const touching = []; for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) { const a = r(ctrls[i]), b = r(ctrls[j]); if (a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2) touching.push([ctrls[i].className, ctrls[j].className]); }
    const rows = [...g.querySelectorAll('[data-dec]')].filter((e) => e.classList.contains('row')).map((e) => ({ k: e.dataset.dec, h: r(e).height }));
    const boxes = [...g.querySelectorAll('input[type=checkbox]')].map((e) => e.getAttribute('role'));
    const btns = [...g.querySelectorAll('.row > button, .kt-dec-reset')].map((e) => r(e).height);
    return { text: g.innerText, keys: rows.map((x) => x.k), minRow: Math.min(...rows.map((x) => x.h)), minBtn: Math.min(...btns), roles: boxes, touching, hint: !!g.querySelector('.kt-dec-pc-hint'), reset: g.querySelector('.kt-dec-reset')?.disabled };
  });
  const toSettings = async (p) => { await p.evaluate(() => { location.hash = '#/settings/player'; }); await p.waitForSelector('.kt-dec-rows', { state: 'attached', timeout: 10000 }); await showGroup(p, 'dec'); await p.waitForTimeout(500); };
  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const pc = kind === 'pc'; const ar = lang === 'ar';
    const { p, ctx } = await open(kind, lang); await toSettings(p);
    const d = await decRows(p);
    ok(`${tag}: the Decoding group, titled`, !!d && (ar ? /فك الترميز/ : /Decoding/).test(d.text), d && d.text.slice(0, 80));
    ok(`${tag}: ${pc ? 'the computer\'s rows (no retry in software) and the hint line about the app\'s own player' : 'the phone\'s rows (with the retry in software), no computer hint'}`, !!d && eq(d.keys.filter((k) => !['mpvCacheDir', 'mpvLog', 'mpvConf'].includes(k)), M.DECODING_ROWS[pc ? 'pc' : 'android'].filter((k) => !pc || !M.PC_WINDOWS_ROWS.includes(k) || d.keys.includes(k))) && d.hint === pc, d && d.keys);
    ok(`${tag}: switches, not checkboxes; no controls touching; targets ≥ ${pc ? 40 : 48} px`, !!d && d.roles.every((x) => x === 'switch') && !d.touching.length && d.minRow >= (pc ? 40 : 48) - 0.5 && d.minBtn >= (pc ? 40 : 48) - 0.5, d && { touching: d.touching, minRow: d.minRow, minBtn: d.minBtn });
    ok(`${tag}: digits 0-9 only`, !!d && !/[٠-٩۰-۹]/.test(d.text));
    ok(`${tag}: ${pc ? 'Harbor\'s HDR rows (HDR to SDR, the curve)' : 'the HDR curve (the phone too, now) and no Dolby rows'}`, !!d && (pc ? /HDR/.test(d.text) : !/Dolby/i.test(d.text) && d.keys.includes('toneMapping')));
    ok(`${tag}: Reset not offered with everything at its default`, !!d && d.reset === true);
    if (SHOTS) { await p.evaluate(() => document.querySelector('.kt-dec-rows > h4').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `P09-decoding-${pc ? 'pc1280' : 'phone412'}-${lang}.png`) }); }
    if (!ar) {
      // (10-bit to 8-bit on — deband is a choice of three now —, then the reset with its Undo.)
      await p.click('.kt-dec-rows [data-dec="yuv420p"] input'); await p.waitForTimeout(300);
      const after = await p.evaluate(() => ({ yuv420p: JSON.parse(localStorage.getItem('kt.player')).yuv420p, mark: localStorage.getItem('kt.player.decodingChanged'), reset: document.querySelector('.kt-dec-reset').disabled }));
      ok(`${tag}: a switch kept, the change marked, Reset offered`, after.yuv420p === true && !!after.mark && after.reset === false, after);
      await p.click('.kt-dec-reset'); await p.waitForTimeout(400);
      const r1 = await p.evaluate(() => ({ yuv420p: JSON.parse(localStorage.getItem('kt.player')).yuv420p, on: document.querySelector('.kt-dec-rows [data-dec="yuv420p"] input').checked, undo: [...document.querySelectorAll('.toast button, .undo button, [class*="undo"] button')].map((b) => b.textContent) }));
      ok(`${tag}: Reset → back to the default, with Undo offered`, r1.yuv420p === false && !r1.on && r1.undo.some((x) => /Undo/.test(x)), r1);
      await p.evaluate(() => [...document.querySelectorAll('.toast button, .undo button, [class*="undo"] button')].find((b) => /Undo/.test(b.textContent))?.click()); await p.waitForTimeout(400);
      const r2 = await p.evaluate(() => ({ yuv420p: JSON.parse(localStorage.getItem('kt.player')).yuv420p, on: document.querySelector('.kt-dec-rows [data-dec="yuv420p"] input').checked }));
      ok(`${tag}: Undo → 10-bit to 8-bit back on`, r2.yuv420p === true && r2.on, r2);
    }
    await ctx.close();
  }
  const play = async (p) => { await p.waitForSelector('.task-card', { timeout: 15000 }); await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary'); await p.waitForTimeout(400); };
  // (Once the player has asked mpv to open: on a busy machine that comes later than any fixed wait.)
  const opens = async (p) => { await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'open'), null, { timeout: 15000 }).catch(() => undefined); return p.evaluate(() => window.__calls.filter((c) => c[0] === 'open').map((c) => c[2])); };
  {
    const { p, ctx } = await open('phone', 'en'); await play(p);
    const o = (await opens(p))[0] || {};
    ok('phone player, defaults: mpv opened with the options of before and none of the new ones', o.hwdec === 'mediacodec-copy' && o.vo === 'gpu' && o.deband === 'no' && !['vf', 'blend-subtitles', 'sub-ass-scale-with-window', 'video-sync'].some((k) => k in o) && (o['sub-ass-override'] ?? 'no') === 'no', o);
    await ctx.close();
  }
  {
    const { p, ctx } = await open('phone', 'en', { prefs: { yuv420p: true, gpuNext: true, mpvAssRes: 'video' } }); await play(p);
    const o = (await opens(p))[0] || {};
    ok('phone player, set: vf, the renderer with its fall-back, subtitles at the video\'s resolution', o.vf === 'format=yuv420p' && o.vo === 'gpu-next,gpu' && o['blend-subtitles'] === 'video', o);
    await ctx.close();
  }
  {
    const { p, ctx } = await open('phone', 'en', { prefs: { hwdec: 'direct' }, mark: true });
    await p.evaluate(() => { window.__mpvRefuse = true; }); await play(p);
    await p.waitForSelector('.sheet .kt-fail', { timeout: 8000 }).catch(() => undefined);
    const os = await opens(p); const toasts = await p.evaluate(() => window.__toasts); const sheet = await p.$eval('.sheet', (e) => e.innerText).catch(() => '');
    ok('a failed start: tried again once in software (hwdec no), with a toast', os.length === 2 && os[0].hwdec === 'mediacodec' && os[1].hwdec === 'no' && toasts.some((x) => /trying in software/.test(x)), { os: os.map((x) => x.hwdec), toasts });
    ok('…then the failure screen lists it and offers «Reset decoding settings and try again»', /Decoding in software/.test(sheet) && /Reset decoding settings and try again/.test(sheet), sheet);
    const widths = await p.$$eval('.sheet .kt-fail .ext-error-actions .btn', (bs) => bs.map((b) => Math.round(b.getBoundingClientRect().width)));
    ok('…its buttons of equal width', widths.length >= 3 && widths.every((w) => w === widths[0]), widths);
    if (SHOTS) { await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); await p.screenshot({ path: path.join(SHOTS, 'P09-fail-reset-phone412-en.png') }); }
    await p.evaluate(() => { window.__mpvRefuse = false; }); await p.click('.sheet .kt-fail .btn:has-text("Reset decoding settings")'); await p.waitForTimeout(1200);
    const os2 = await opens(p); const pr = await p.evaluate(() => ({ hw: JSON.parse(localStorage.getItem('kt.player')).hwdec, mark: localStorage.getItem('kt.player.decodingChanged') }));
    ok('…which puts the defaults back and reopens with them', pr.hw === 'hw' && !pr.mark && os2.length === 3 && os2[2].hwdec === 'mediacodec-copy' && os2[2].vo === 'gpu', { pr, last: os2[2] });
    await ctx.close();
  }
  {
    const { p, ctx } = await open('phone', 'en');
    await p.evaluate(() => { window.__mpvRefuse = true; }); await play(p);
    await p.waitForSelector('.sheet .kt-fail', { timeout: 8000 }).catch(() => undefined); const sheet = await p.$eval('.sheet', (e) => e.innerText).catch(() => '');
    ok('nothing changed: no reset offered on the failure screen', /Couldn't play this/.test(sheet) && !/Reset decoding/.test(sheet), sheet);
    await ctx.close();
  }
  {
    const { p, ctx } = await open('phone', 'en', { prefs: { decodeRetrySw: false } });
    await p.evaluate(() => { window.__mpvRefuse = true; }); await play(p);
    await p.waitForSelector('.sheet .kt-fail', { timeout: 8000 }).catch(() => undefined);
    ok('the retry in software switched off: opened once', (await opens(p)).length === 1);
    await ctx.close();
  }
  await br.close(); web.close();
  ok('no page errors', errors.length === 0, errors.slice(0, 5));
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
