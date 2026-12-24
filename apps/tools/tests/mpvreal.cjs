// The player's mpv side against REAL mpv (libmpv's options, libass's fonts), not a fake: mpv started idle with a JSON
// IPC socket (tests/lib/mpvipc.cjs) stands behind the page's six-method mpv plugin (src/player/mpv.ts Plug, as
// KtMpv.java implements it on the phone), and the page's own code drives it — mpvVideo (seek, speed, volume, pitch,
// subtitles added, tracks, the second subtitle, delays, frame steps, chapters, frames saved with and without
// subtitles), mpvExtra and mpvDecoding('pc'), the open-options filter, buffer.ts, audioPreset.ts's af chains,
// assStyle.ts's subtitle properties, vfx.ts's picture and subPick.ts's choice over mpv's own track list. Each value
// is what our code sends; mpv must take it (no error, the property reads back) and do it. Fonts (the rule: never a
// system font; the app's font for a missing one; the file's own fonts first): frames rendered by libass compared
// pixel by pixel — a missing style font with our options is drawn exactly as the app's font forced, never as mpv's
// defaults (the system's) draw it; a font changed while playing rebuilds the renderer; an MKV's attached font and an
// ASS's [Fonts] still draw in their own font with the system's fonts off. Also: Harbor's option set (its mpv.rs)
// checked against this mpv. Skips (exit 0) when mpv is not installed; the MKV parts need ffmpeg.
//   node tests/mpvreal.cjs [--evidence <dir>] [--harbor]   (--harbor: the whole option table)
//   KR_REAL_ASS=<file.ass> (local only): that file's line at 15:32 drawn with the system's fonts off (evidence).
//   KR_REAL_VIDEO=<file.mkv> (local only): a real multi-track file — its tracks, the pick, mpv's own choice.
const path = require('node:path'); const http = require('node:http'); const fs = require('node:fs'); const os = require('node:os'); const { spawnSync } = require('node:child_process');
const L = require('./lib/mpvipc.cjs');
const BIN = L.findMpv();
if (!BIN) { console.log('mpv not installed — skipped'); process.exit(0); }
const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const FONTS = path.join(SRC, 'assets', 'fonts');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const EVID = flag('--evidence'); if (EVID) fs.mkdirSync(EVID, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c || x === undefined ? '' : JSON.stringify(x).slice(0, 500)); if (!c) fails++; };
const note = (s) => console.log('NOTE', s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const VER = (() => { const r = spawnSync(BIN, ['--version'], { encoding: 'utf8' }); const m = /mpv v?(\d+)\.(\d+)/.exec(r.stdout || ''); return { text: (r.stdout || '').split('\n')[0], n: m ? Number(m[1]) * 1000 + Number(m[2]) : 0 }; })();
/** Properties our code writes that only newer mpv has (their first version): older ones say «property not found». */
const NEWER = { 'sub-border-style': 39, 'secondary-sub-delay': 38, 'secondary-sub-ass-override': 38, 'secondary-sub-pos': 38, 'secondary-sub-scale': 42, 'sub-vsfilter-bidi-compat': 38 };
const tooOld = (name) => NEWER[name] !== undefined && VER.n < NEWER[name];
const FFMPEG = L.hasExe('ffmpeg');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ktmpvreal-'));
const UTHMAN = 'KFGQPC Uthman Taha Naskh';
const fontsDir = path.join(TMP, 'subfonts'); fs.mkdirSync(fontsDir); fs.copyFileSync(path.join(FONTS, 'UthmanTN1.ttf'), path.join(fontsDir, 'UthmanTN1.ttf')); fs.copyFileSync(path.join(FONTS, 'Inter-Regular.ttf'), path.join(fontsDir, 'Inter-Regular.ttf'));
const uthmanOnly = path.join(TMP, 'uthmanonly'); fs.mkdirSync(uthmanOnly); fs.copyFileSync(path.join(FONTS, 'UthmanTN1.ttf'), path.join(uthmanOnly, 'UthmanTN1.ttf'));
const evid = (name, f) => { if (EVID && f && fs.existsSync(f)) fs.copyFileSync(f, path.join(EVID, name)); };

const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis;
globalThis.document = { createElement: () => Object.assign(new EventTarget(), { className: '', style: {}, removeAttribute() {} }), documentElement: { classList: { add() {}, remove() {} } } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'dataurl', '.ttf': 'dataurl', '.woff': 'dataurl' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const once = (el, type, ms = 8000) => new Promise((r, j) => { const t = setTimeout(() => j(new Error(`no «${type}»`)), ms); el.addEventListener(type, () => { clearTimeout(t); r(); }, { once: true }); });
/** Waits until mpv's place is `t` (a seek landed) and the frame is there. */
async function landed(m, t, ms = 4000) { const end = Date.now() + ms; while (Date.now() < end) { const p = await m.get('time-pos'); if (typeof p === 'number' && Math.abs(p - t) < 0.06 && (await m.get('seeking')) === false) { await sleep(120); return true; } await sleep(40); } return false; }
const lav = (s) => `%${Buffer.byteLength(s)}%${s}`;
const GRAY = 'av://lavfi:color=c=gray:s=640x360:r=24:d=20';
const BASE = ['--keep-open=yes', '--sub-auto=no', '--embeddedfonts=yes', '--sub-ass-shaper=complex', '--sub-use-margins=no', '--sub-ass-force-margins=no', '--sub-scale-with-window=no', '--input-default-bindings=no', '--osd-level=0', '--screenshot-format=png', '--hr-seek=yes'];

const assFile = (name, font, text, extra = '') => { const f = path.join(TMP, name); fs.writeFileSync(f, `[Script Info]\nScriptType: v4.00+\nPlayResX: 640\nPlayResY: 360\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${font},44,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,30,1\n\n${extra}[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:19.00,Default,,0,0,0,,${text}\n`); return f; };
/** A font as an ASS [Fonts] entry (libass's own uuencoding: 3 bytes → 4 characters from «!», 80 to a line). */
function assFontsSection(file, name) {
  const b = fs.readFileSync(file); let s = '';
  for (let i = 0; i < b.length; i += 3) { const n = b.length - i; const x = (b[i] << 16) | ((n > 1 ? b[i + 1] : 0) << 8) | (n > 2 ? b[i + 2] : 0); const c = [(x >> 18) & 63, (x >> 12) & 63, (x >> 6) & 63, x & 63].map((v) => String.fromCharCode(v + 33)); s += c.slice(0, n >= 3 ? 4 : n + 1).join(''); }
  return `[Fonts]\nfontname: ${name}\n${s.match(/.{1,80}/g).join('\n')}\n\n`;
}

(async () => {
  console.log(`mpv: ${VER.text}`);
  const O = await load('player/mpvOptions.ts'); const E = await load('player/engine.ts'); const SE = await load('player/subEngine.ts'); const AS = await load('player/assStyle.ts');
  const AP = await load('player/audioPreset.ts'); const B = await load('player/buffer.ts'); const SP = await load('player/subPick.ts'); const P = await load('player/prefs.ts'); const V = await load('player/vfx.ts');
  const M = await load('player/mpv.ts');

  // ---- 1. what the shell hands a computer's mpv on its command line (mpvDecoding('pc') → pcMpvArgs, the font arg)
  const cliErr = (args) => { const r = spawnSync(BIN, ['--no-config', '--idle=no', '--vo=null', '--ao=null', ...args], { encoding: 'utf8' }); const out = `${r.stdout}\n${r.stderr}`; const m = /(Error parsing option[^\n]*|option [^\n]*not found[^\n]*|Invalid value[^\n]*|unsupported[^\n]*)/i.exec(out); return m ? m[1].trim() : ''; };
  for (const a of O.PC_ALLOWED_ARGS) ok(`computer: mpv takes ${a}`, !cliErr([a]), cliErr([a]));
  ok('computer: every setting on at once (pcMpvArgs) taken', !cliErr(O.pcMpvArgs({ hwdec: 'hwcopy', deband: true, gpuNext: true, yuv420p: true, matchRefresh: true, mpvAssRes: 'video', mpvAssScale: true })));
  ok('computer: the font argument (pcFontArgs) taken', !cliErr(O.pcFontArgs(UTHMAN)));
  // (The music engine's core — desktop-tauri mpvwin/music.rs audio_rows and its start: sound only, ReplayGain, ceiling, exclusive output.)
  { const musicArgs = ['--video=no', '--force-window=no', '--keep-open=no', '--replaygain=album', '--replaygain-clip=no', '--replaygain-preamp=0', '--replaygain-fallback=0', '--volume-max=600', '--audio-exclusive=no', '--audio-device=auto', '--cache-secs=30', '--network-timeout=30'];
    ok('music engine: every option its core is given is taken', !cliErr(musicArgs), cliErr(musicArgs)); }
  const pcAll = O.mpvDecoding('pc', { hwdec: 'hwfirst', deband: true, gpuNext: true, yuv420p: true, matchRefresh: true, mpvAssRes: 'video', mpvAssScale: true });
  const lost = Object.keys(pcAll).filter((k) => !Object.keys(O.openOptionsOnly(pcAll)).includes(k));
  ok('computer: every decoding option mpvDecoding(\'pc\') gives is one mpv may take at open (openOptionsOnly keeps it)', !lost.length, lost);

  // ---- 2. Harbor's options (src-tauri/src/mpv.rs: before init 336-530, after 894-1110) on this mpv
  const HARBOR = [['title', 'Harbor'], ['audio-client-name', 'Harbor'], ['terminal', 'no'], ['msg-level', 'all=warn,vo=v'], ['ytdl', 'no'], ['user-agent', 'x'], ['http-header-fields', 'Referer: x'], ['hwdec', 'auto-safe'], ['hwdec', 'd3d11va'], ['force-window', 'immediate'], ['video-timing-offset', '0'], ['input-default-bindings', 'no'], ['input-media-keys', 'no'], ['input-cursor', 'no'], ['osc', 'no'], ['osd-level', '0'], ['cursor-autohide', '200'], ['volume-max', '600'], ['sub-codepage', 'auto'], ['background-color', '#000000'], ['background', 'color'], ['media-controls', 'no'], ['wid', '0'], ['d3d11-flip', 'no'], ['ontop', 'yes'], ['border', 'no'], ['screen', '0'], ['hidpi-window-scale', 'no'], ['keepaspect-window', 'no'], ['geometry', '640x360'], ['gpu-api', 'd3d11'], ['target-colorspace-hint', 'yes'], ['target-peak', '10000'], ['tone-mapping', 'spline'], ['gamut-mapping-mode', 'perceptual'], ['hdr-compute-peak', 'yes'], ['hdr-contrast-recovery', '0.30'], ['hdr-peak-percentile', '99.995'], ['dither-depth', 'auto'], ['target-trc', 'bt.1886'], ['target-prim', 'bt.709'], ['glsl-shaders', ''], ['start', '5'],
    ['vo', 'gpu-next'], ['vf-append', 'format=yuv420p'], ['vo', 'libmpv'], ['cache', 'yes'], ['cache-secs', '30'], ['cache-pause', 'yes'], ['cache-pause-initial', 'no'], ['cache-pause-wait', '2'], ['demuxer-max-bytes', '64MiB'], ['demuxer-max-back-bytes', '16MiB'], ['demuxer-readahead-secs', '20'], ['network-timeout', '60'], ['stream-lavf-o', 'reconnect=1,reconnect_on_network_error=1,reconnect_on_http_error=429,reconnect_delay_max=10,reconnect_delay_total_max=60'], ['demuxer-lavf-o', 'http_seekable=0,http_persistent=0'], ['stream-buffer-size', '16MiB'], ['cache-on-disk', 'yes'], ['sub-auto', 'all'], ['sid', 'no'], ['secondary-sid', 'no'], ['sub-visibility', 'no'], ['secondary-sub-visibility', 'no'], ['sub-fonts-dir', '/tmp'], ['sub-font-provider', 'auto'], ['sub-font', 'sans-serif'], ['sub-ass-shaper', 'complex'], ['embeddedfonts', 'yes']];
  const hRows = HARBOR.map(([k, v]) => { const e = cliErr([`--${k}=${v}`]); return [k, v, e]; });
  const rejected = hRows.filter((r) => r[2]);
  console.log(`Harbor options on ${VER.text.split(' ').slice(0, 2).join(' ')}: ${hRows.length - rejected.length}/${hRows.length} taken; not taken: ${rejected.map((r) => `${r[0]}=${r[1]}`).join(', ') || 'none'}`);
  if (argv.includes('--harbor')) for (const [k, v, e] of hRows) console.log(`  ${e ? 'NO ' : 'yes'} --${k}=${v}${e ? `  (${e})` : ''}`);
  ok('Harbor: every cross-platform option is taken (only Windows/GPU-only ones may not be)', rejected.every((r) => ['gpu-api', 'd3d11-flip', 'media-controls', 'background', 'background-color'].includes(r[0])), rejected);

  // (A computer's picture rows as mpv.conf lines — mpvOptions.ts pcVideo: the profiles, the curve, SDR boost, OLED —, each taken.)
  { const lines = [...new Set([...O.QUALITY_LINES.performance, ...O.QUALITY_LINES.quality, ...O.TONE_MAPPINGS.filter(Boolean).map((v) => O.pcVideo({ toneMapping: v }, true).lines.find((l) => l.startsWith('tone-mapping='))), ...O.pcVideo({ sdrBoost: true, displayPanel: 'oled' }, true).lines])];
    const bad = lines.map((l) => [l, cliErr([`--${l}`])]).filter((x) => x[1]);
    ok(`computer: every picture line pcVideo can give is taken (${lines.length})`, !bad.length && lines.includes('inverse-tone-mapping=yes') && lines.includes('target-contrast=inf'), bad); }

  // ---- 3. the page's mpvVideo on real mpv
  const m = await L.startMpv(BIN, BASE);
  const plug = await L.mpvPlug(m, O.MPV_OPEN_OPTIONS);
  globalThis.Capacitor = { Plugins: { KurokawaTools: plug } };
  ok('mpvAvailable() through the plugin', await M.mpvAvailable());
  // (A 12 s clip, 24 fps, sound, three chapters: tests/data/mpvreal/clip.mkv, made by ffmpeg from lavfi.)
  const url = path.join(__dirname, 'data', 'mpvreal', 'clip.mkv');
  const prefs = { ...P.DEFAULT_PREFS, deband: true, subPos: 90, mpvConf: '# mine\ncache-secs=90\nsub-ass-override=scale\nnot-an-open-option=1' };
  const buf = B.mpvBufferOptions(B.clampBuffer({ on: true, cacheSecs: 60, readAhead: 20, cacheMb: 150 }, 'phone', 4));
  const extra = { ...buf, ...E.mpvExtra(prefs) };
  ok('mpvExtra: an mpv.conf name that is not an open option is dropped', !('not-an-open-option' in extra), extra);
  const openIt = (x) => M.mpvVideo(url, { start: 0, slang: E.mpvLangs(['ar', 'en']), alang: E.mpvLangs(['ja']), speed: 1, headers: { Referer: 'https://a.example/x,y' }, extra: x, before: async () => SE.fontOpenOptions(UTHMAN, fontsDir) });
  const v0 = openIt({ ...extra, ...O.openOptionsOnly({ 'video-sync': pcAll['video-sync'] }) });
  await once(v0, 'loadeddata', 10000).catch((e) => ok('loaded', false, e.message));
  await sleep(300);
  ok('open: mpv took every option our code sent (newer-mpv-only names apart)', plug.failed.every((f) => tooOld(f[1])), plug.failed);
  const rb = async (n) => m.getStr(n);
  ok('open: the font options read back (provider auto as Harbor, the folder, the family)', (await rb('sub-font-provider')) === 'auto' && (await rb('sub-fonts-dir')) === fontsDir && (await rb('sub-font')) === UTHMAN);
  ok('open: buffering (buffer.ts) and the reader\'s mpv.conf last', (await rb('cache-secs')) === '90.000000' && (await rb('demuxer-readahead-secs')) === '20.000000' && Number(await rb('demuxer-max-bytes')) === 150 * 1048576, [await rb('cache-secs'), await rb('demuxer-readahead-secs'), await rb('demuxer-max-bytes')]);
  // (Buffer sizes — buffer.ts, a computer's max — and the subtitle file's frame rate — subFps.ts —: every option taken by this mpv.)
  { const sz = B.mpvBufferOptions(B.clampBuffer({ size: 'max' }, 'pc'), 'pc'); const errs = []; for (const [k, v] of Object.entries({ ...sz, 'sub-fps': '25' })) { const e = await m.set(k, v); if (e && e !== 'success') errs.push([k, v, e]); }
    ok('buffer size max and sub-fps 25: mpv takes them and reads them back', !errs.length && (await rb('cache-secs')) === '1800.000000' && (await rb('cache-pause-wait')) === '20.000000' && Number(await rb('demuxer-max-back-bytes')) === 256 * 1048576 && (await rb('sub-fps')) === '25.000000', { errs, secs: await rb('cache-secs'), fps: await rb('sub-fps') });
    await m.set('sub-fps', '0'); }
  ok('open: sound and plain-subtitle placement (volume-max 200, audio-channels, sub-pos 90, margins off)', (await rb('volume-max')) === '200.000000' && (await rb('audio-channels')) === 'auto-safe' && (await rb('sub-pos')) === '90.000000' && (await rb('sub-use-margins')) === 'no', [await rb('volume-max'), await rb('audio-channels'), await rb('sub-pos')]);
  ok('open: languages as lists, the header with its comma escaped', (await rb('slang')).startsWith('ar,ara') && (await rb('alang')).startsWith('ja,jpn') && (await rb('http-header-fields')) === 'Referer: https://a.example/x,y', [await rb('slang'), await rb('http-header-fields')]);
  ok('open: deband and plain ASS from the decoding settings', (await rb('deband')) === 'yes' && (await rb('sub-ass-override')) === 'scale', [await rb('deband'), await rb('sub-ass-override')]);
  ok('open: «Match the display\'s refresh rate» (video-sync=display-resample) taken at open', (await rb('video-sync')) === 'display-resample', await rb('video-sync'));
  // (Opened again with the buffering off: the cache goes back to mpv's own.)
  v0._mpv.close(); await sleep(300);
  const video = openIt(E.mpvExtra(prefs)); const ctl = video._mpv;
  await once(video, 'loadeddata', 10000).catch((e) => ok('loaded again', false, e.message)); await sleep(300);
  ok('opened again: the cache back to mpv\'s own (MPV_OPEN_OPTIONS «=base»)', (await rb('cache')) === 'auto' && plug.failed.every((f) => tooOld(f[1])), [await rb('cache'), plug.failed]);
  ok('opened again without it: video-sync back to mpv\'s own (audio), not left from the last file', (await rb('video-sync')) === 'audio', await rb('video-sync'));
  ok('the page heard the length (12 s) and the track list (video + audio)', Math.abs(video.duration - 12) < 0.2 && ctl.tracksKnown() && ctl.tracks().some((t) => t.type === 'video') && ctl.tracks().some((t) => t.type === 'audio'), [video.duration, ctl.tracks()]);
  video.pause(); await sleep(300); ok('pause(): mpv paused, the page says so', (await m.get('pause')) === true && video.paused);

  // seek, speed, volume, pitch
  { const p = once(video, 'seeked'); video.currentTime = 5; await p.catch(() => undefined); await landed(m, 5); ok('currentTime = 5: mpv went there, «seeked» heard', Math.abs((await m.get('time-pos')) - 5) < 0.06 && Math.abs(video.currentTime - 5) < 0.1, [await m.get('time-pos'), video.currentTime]); }
  video.playbackRate = 1.5; video.volume = 1.8; video.muted = true; video.preservesPitch = false; await sleep(250);
  ok('speed 1.5, volume 180 (past 100), mute, pitch correction off — all taken', (await m.get('speed')) === 1.5 && (await m.get('volume')) === 180 && (await m.get('mute')) === true && (await m.get('audio-pitch-correction')) === false, plug.failed);
  video.playbackRate = 1; video.muted = false;

  // chapters (mpv's own list) and frame steps
  const chapters = await m.get('chapter-list');
  ok('chapters: three, as mpv lists them', Array.isArray(chapters) && chapters.length === 3 && chapters[1].title === 'Two' && Math.abs(chapters[2].time - 8) < 0.01, chapters);
  { const pc = M.mpvChapters(await ctl.get('chapter-list'), video.duration); ok('the player\'s chapters from mpv\'s list (mpvChapters over ctl.get): three, each to the next, the last to the end', pc.length === 3 && pc[1].title === 'Two' && Math.abs(pc[1].end - 8) < 0.01 && Math.abs(pc[2].end - 12) < 0.2, pc); }
  ok('ctl.get: stats numbers read (fps, codec, the frame-drop counters)', Number(await ctl.get('container-fps')) === 24 && !!(await ctl.get('video-codec')) && (await ctl.get('frame-drop-count')) !== null && (await ctl.get('no-such-property')) === null);
  ctl.set('chapter', 2); await sleep(500); ok('chapter = 2: to the third chapter', (await m.get('chapter')) === 2 && (await m.get('time-pos')) >= 7.9, [await m.get('chapter'), await m.get('time-pos')]);
  { const p0 = once(video, 'seeked'); video.currentTime = 3; await p0.catch(() => undefined); await landed(m, 3); video.pause(); await sleep(200);
    const t0 = await m.get('time-pos'); ctl.command('frame-step'); await sleep(600); const t1 = await m.get('time-pos'); ctl.command('frame-back-step'); await sleep(900); const t2 = await m.get('time-pos');
    ok('frame-step: one frame on (1/24 s), still paused', Math.abs(t1 - t0 - 1 / 24) < 0.01 && (await m.get('pause')) === true, [t0, t1]);
    ok('frame-back-step: one frame back', Math.abs(t2 - t0) < 0.01, [t0, t1, t2]); }

  // subtitles added (a file, and text handed over as memory://), mpv's track list, subPick's choice over it
  const srtEn = path.join(TMP, 'en.srt'); fs.writeFileSync(srtEn, '1\n00:00:01,000 --> 00:00:03,000\n[MUSIC PLAYING]\n\n2\n00:00:03,000 --> 00:00:05,000\n[laughs] Hello there\n\n3\n00:00:05,000 --> 00:00:07,000\nSecond line\n');
  const srtAr = '1\n00:00:01,000 --> 00:00:09,000\nمرحبا بكم\n';
  { const p = once(video, 'tracks'); ctl.addSub(srtEn, 'English'); await p.catch(() => undefined); await sleep(300); }
  { ctl.addSub(srtAr, 'Arabic', true); await sleep(600); }
  const subs = ctl.tracks().filter((t) => t.type === 'sub');
  ok('addSub ×2 (a file, memory://): both in mpv\'s track list, external, titled', subs.length === 2 && subs.every((t) => t.external) && subs.map((t) => t.title).join() === 'English,Arabic', subs);
  // (The same subtitle added again — re-fetched, or a styled one chosen again —: the copy before taken away, sub-remove.)
  { const cmds = []; const was = plug.mpvCommand; plug.mpvCommand = (o) => { cmds.push(o.args[0]); return was(o); };
    ctl.addSub(srtAr, 'Arabic', true); await sleep(700); plug.mpvCommand = was; const again = ctl.tracks().filter((t) => t.type === 'sub');
    ok('addSub of the same text again: the copy before removed first (sub-remove, then sub-add), one copy in the list, on', cmds.join() === 'sub-remove,sub-add' && again.length === 2 && again.filter((t) => t.title === 'Arabic').length === 1 && (await m.get('sid')) === again[1].id, { cmds, again: again.map((t) => [t.id, t.title]) });
    subs.splice(0, subs.length, ...again); }
  ok('the last one added is on (sid), the page mirrors it', ctl.sid() === subs[1]?.id && (await m.get('sid')) === subs[1]?.id, [ctl.sid(), await m.get('sid')]);
  // (mpv's own tracks with languages, added here as a file's would be: subPick chooses among them as the page does)
  await m.cmd('sub-add', srtEn, 'auto', 'Full', 'eng'); await m.cmd('sub-add', srtEn, 'auto', 'Signs (forced)', 'eng'); const arFile = path.join(TMP, 'ar.srt'); fs.writeFileSync(arFile, srtAr); await m.cmd('sub-add', arFile, 'auto', 'Arabic', 'ara'); await sleep(500);
  const cands = ctl.tracks().filter((t) => t.type === 'sub').map((t) => ({ id: String(t.id), lang: t.lang, title: t.title, external: t.external, default: t.default, cues: 3 }));
  const pickAr = SP.pickSubtitle(cands, ['ar', 'en']); const pickEn = SP.pickSubtitle(cands, ['en']);
  ok('subPick over mpv\'s list: Arabic first for [ar, en]; for [en] the full English, not the forced', pickAr?.title === 'Arabic' && pickAr.lang === 'ara' && pickEn?.title === 'Full', [pickAr, pickEn, cands]);
  ctl.setTrack('sub', Number(pickAr.id)); await sleep(300); ok('setTrack(sub, the pick): mpv\'s sid is it', (await m.get('sid')) === Number(pickAr.id) && ctl.sid() === Number(pickAr.id));
  ctl.setTrack('sub', subs[0].id); await sleep(200);

  // sub-text at a time, the subtitle delay, SDH
  const textAt = async (t) => { await m.raw(['seek', String(t), 'absolute', 'exact']); await landed(m, t); return m.get('sub-text'); };
  ok('sub-text at 4 s: the line there', (await textAt(4)) === '[laughs] Hello there', await m.get('sub-text'));
  ctl.set('sub-delay', 2); await sleep(150); ok('sub-delay 2: at 6 s the line of 4 s', (await textAt(6)) === '[laughs] Hello there' && (await m.get('sub-delay')) === 2, await m.get('sub-text'));
  ctl.set('sub-delay', 0); ctl.set('sub-speed', 1);
  const rs = { size: 110, pos: 100, color: '#ffee00', outline: '#000000', outlineWidth: 2.5, background: 'box', bgOpacity: 0.6, bold: true, italic: false, font: UTHMAN };
  plug.failed.length = 0;
  for (const [n, v] of AS.mpvSubProps(rs, 'no', { sdh: true })) ctl.set(n, v);
  for (const [n, v] of AS.mpvSubProps({ ...rs, background: 'shadow' }, 'force', { sdh: true })) ctl.set(n, v);
  await sleep(400);
  const subFail = plug.failed.filter((f) => !tooOld(f[1])); const subOld = plug.failed.filter((f) => tooOld(f[1]));
  ok('assStyle mpvSubProps: every property taken', subFail.length === 0, subFail);
  if (subOld.length) note(`mpv ${VER.text.split(' ')[1]} has no ${[...new Set(subOld.map((f) => f[1]))].join(', ')} (newer mpv has) — assStyle.ts mpvSubProps sends it; harmless here, needed for the box on new mpv`);
  ok('sub colours and size read back (#AARRGGBB, scale)', (await m.getStr('sub-color')).toUpperCase() === '#FFFFEE00' && (await m.get('sub-scale')) === 1.1 && (await m.get('sub-filter-sdh')) === true, [await m.getStr('sub-color'), await m.get('sub-scale')]);
  const sdhLive = await textAt(4);
  if (sdhLive !== 'Hello there') note(`sub-filter-sdh set while a text track is loaded does not filter it on mpv ${VER.text.split(' ')[1]} (sub-text at 4 s still «${sdhLive}»): the page sets it live (subtitles.ts:95 via assStyle.ts mpvSubProps) — it needs the track reloaded (sub-reload for an added one) or the option before the open`);
  { await m.cmd('sub-add', srtEn, 'select', 'English again'); await sleep(300); ok('SDH on before the track loads: «[laughs]» gone, the «[MUSIC PLAYING]» line empty', (await textAt(4)) === 'Hello there' && (await textAt(2)) === '', [await textAt(4), await textAt(2)]); }
  ctl.set('sub-filter-sdh', false);

  // the second subtitle (mpv's second slot), as subtitles.ts sets it
  plug.failed.length = 0;
  ctl.set('secondary-sub-ass-override', 'force'); ctl.set('secondary-sid', subs[1].id); ctl.set('secondary-sub-delay', 0.5); await sleep(300);
  ok('second subtitle: secondary-sid on, its text read', (await m.get('secondary-sid')) === subs[1].id && ctl.secondarySid() === subs[1].id && (await textAt(4.2)) !== undefined && (await m.get('secondary-sub-text')) === 'مرحبا بكم', [await m.get('secondary-sid'), await m.get('secondary-sub-text')]);
  const secFail = plug.failed.filter((f) => !tooOld(f[1])); ok('second subtitle: every property taken', secFail.length === 0, secFail);
  if (plug.failed.some((f) => tooOld(f[1]))) note(`mpv ${VER.text.split(' ')[1]}: ${plug.failed.filter((f) => tooOld(f[1])).map((f) => f[1]).join(', ')} not there (subtitles.ts:620,642 send them) — newer mpv has them`);
  ctl.set('secondary-sid', 'no');

  // sound: the presets as af chains, the delay
  ctl.set('pause', false); await sleep(200);
  for (const preset of AP.AUDIO_PRESETS) {
    const a = AP.mpvAudio({ preset, volume: 1.4 }); const before = m.logs.length; plug.failed.length = 0;
    ctl.set('af', a.af); ctl.set('volume', a.volume); await sleep(500);
    const errs = m.logs.slice(before).filter((l) => /^(error|fatal)/.test(l)); const af = await m.getStr('af');
    ok(`audio preset ${preset}: af taken, the filter graph built, volume ${a.volume}`, plug.failed.length === 0 && errs.length === 0 && (preset === 'normal' ? af === '' : /^lavfi=/.test(af)) && (await m.get('volume')) === a.volume, [a.af, af, errs, plug.failed]);
  }
  { const a = AP.mpvAudio({ preset: 'night', volume: 1, eq: { on: true, bands: [4, 2, 0, -1, 0, 0, 3, 2, 0, -3], pre: -2 }, normalize: true, mono: true, balance: 30 }); const before = m.logs.length; plug.failed.length = 0;
    ctl.set('af', a.af); await sleep(700); const errs = m.logs.slice(before).filter((l) => /^(error|fatal)/.test(l) || /failed|No such filter|Error/i.test(l)); const af = await m.getStr('af');
    ok('the sound choices (equaliser, preset, loudness, mono, balance, limiter) as one af chain: taken, the graph built, still playing', plug.failed.length === 0 && errs.length === 0 && /dynaudnorm/.test(af) && /alimiter/.test(af) && (await m.get('pause')) === false && (await m.get('audio-params/channel-count')) > 0, [a.af, af, errs, plug.failed]);
    ctl.set('af', ''); }
  { const before = m.logs.length; ctl.set('af', 'lavfi=[nosuchfilter=f=1]'); await sleep(500); ok('(the check can fail: a broken graph is reported in mpv\'s log)', m.logs.slice(before).some((l) => /No such filter|filter.*failed/i.test(l))); ctl.set('af', ''); }
  ctl.set('audio-delay', 0.35); await sleep(150); ok('audio-delay 0.35 taken', (await m.get('audio-delay')) === 0.35);
  ctl.set('pause', true);

  // the picture (vfx.ts on mpv): colour properties, rotation, zoom, pan, mirroring, crop
  plug.failed.length = 0;
  const fakeVideo = Object.assign(Object.create(null), { _mpv: ctl, getBoundingClientRect: () => ({ width: 640, height: 360 }), style: {}, videoWidth: 640, videoHeight: 360 });
  const pic = new V.Picture(fakeVideo, { append() {} });
  pic.apply({ ...P.DEFAULT_PREFS.filters, brightness: 120, contrast: 90, saturation: 130, gamma: 110, hue: 30, sharpness: 40 }, 1, 'vivid');
  pic.transform({ rotate: 90, flipH: true, flipV: false, zoom: 1.5, panX: 0.1, panY: -0.1, crop: '2.35:1' }); await sleep(300);
  ok('vfx: every picture property taken', plug.failed.length === 0, plug.failed);
  ok('vfx: rotation, zoom (log2), pan, mirroring, crop read back', (await m.get('video-rotate')) === 90 && Math.abs((await m.get('video-zoom')) - Math.log2(1.5)) < 0.001 && Math.abs((await m.get('video-pan-x')) - 0.1) < 0.001 && /hflip/.test(await m.getStr('vf')) && (await m.get('panscan')) === 1 && (await m.get('saturation')) === 35, [await m.get('video-rotate'), await m.getStr('vf'), await m.get('saturation'), await m.get('video-zoom'), await m.get('video-pan-x'), await m.get('panscan')]);
  pic.apply(P.DEFAULT_PREFS.filters); pic.transform({ rotate: 0, flipH: false, flipV: false, zoom: 1, panX: 0, panY: 0, crop: '' });

  // frames saved with and without the subtitles
  ctl.setTrack('sub', subs[1].id); await textAt(4);
  const shotS = await ctl.screenshot({ subs: true, name: 'with subs.png' }).catch((e) => ({ err: e.message })); const shotV = await ctl.screenshot({ subs: false, name: 'video.png' }).catch((e) => ({ err: e.message }));
  ok('screenshot-to-file: both written', !!shotS.path && !!shotV.path && fs.statSync(shotS.path).size > 1000 && fs.statSync(shotV.path).size > 1000, [shotS, shotV]);
  if (shotS.path && shotV.path) { const d = L.pngDiff(shotS.path, shotV.path); ok('… and with subtitles on the frame differs from the video alone', d.frac > 0.001, d); evid('shot-with-subs.png', shotS.path); evid('shot-video.png', shotV.path); }
  { const fV = await ctl.frame({ subs: false, format: 'png' }).catch((e) => e.message); const fS = await ctl.frame({ subs: true, format: 'png' }).catch((e) => e.message);
    const toFile = (u, n) => { const f = path.join(TMP, n); fs.writeFileSync(f, Buffer.from(String(u).replace(/^data:image\/png;base64,/, ''), 'base64')); return f; };
    const ok1 = /^data:image\/png;base64,/.test(fV) && /^data:image\/png;base64,/.test(fS);
    ok('frame(): the frame on screen as a PNG data URL, with and without mpv\'s subtitles', ok1, [String(fV).slice(0, 40), String(fS).slice(0, 40)]);
    if (ok1 && shotV.path) { const a = toFile(fV, 'frame-video.png'), b = toFile(fS, 'frame-subs.png'); ok('… the video alone is the saved frame\'s picture; with subtitles it differs', L.pngDiff(a, shotV.path).frac < 0.001 && L.pngDiff(a, b).frac > 0.001, [L.pngDiff(a, shotV.path), L.pngDiff(a, b)]); } }
  { const p = once(video, 'seeked'); video.currentTime = 11.9; await p.catch(() => undefined); video.play(); const e = await once(video, 'ended', 4000).then(() => true, () => false); ok('the end: «ended» heard (keep-open)', e && video.ended); }
  // (A plain track beside the file mixing Arabic and Latin: mpvRuns.ts reads it, adds its per-run ASS, and mpv draws
  // that instead — kept out of the page's list, the plain track still the one «on», the reader's plain style forced.)
  { const MR = await load('player/mpvRuns.ts'); const mixFile = path.join(TMP, 'mixed-side.srt'); fs.writeFileSync(mixFile, '1\n00:00:00,000 --> 00:00:11,000\nقال Hello 2 world ثم 3 مضى\n');
    await m.cmd('sub-add', mixFile, 'select', 'Mixed', 'ara'); await sleep(500);
    const orig = ctl.tracks().find((t) => t.type === 'sub' && t.title === 'Mixed'); const before = await rb('sub-ass-override');
    globalThis.kurokawaTools = { readFile: async (f) => fs.readFileSync(f) }; MR.watchRuns(ctl, async () => undefined)(); await sleep(1500); delete globalThis.kurokawaTools;
    const vis = ctl.tracks().filter((t) => t.type === 'sub'); const raw = ctl.rawSid(); const all = JSON.parse(await rb('track-list')).filter((t) => t.type === 'sub');
    ok('per-run track: added in mpv (memory ASS), on in its place, out of the page\'s list, the plain one still «on», style forced', !!orig && raw !== orig.id && all.some((t) => t.id === raw && /^memory:/.test(t['external-filename'] || '')) && !vis.some((t) => t.id === raw) && ctl.sid() === orig.id && vis.find((t) => t.id === orig.id)?.selected && (await rb('sub-ass-override')) === 'force', { raw, orig: orig?.id, sid: ctl.sid(), ov: await rb('sub-ass-override') });
    ctl.setTrack('sub', subs[0].id); await sleep(400);
    ok('per-run track: another subtitle chosen → the style override back as it was', (await rb('sub-ass-override')) === before, [before, await rb('sub-ass-override')]);
    ctl.setTrack('sub', orig.id); await sleep(400); ok('per-run track: the plain one chosen again → its per-run copy on', ctl.rawSid() === raw, [ctl.rawSid(), raw]); ctl.setTrack('sub', subs[0].id); await sleep(300); }
  ctl.close(); M.mpvDone(); await sleep(200); ok('close(): mpv stopped, idle again', (await m.get('idle-active')) === true);

  // ---- 3b. a computer's shell (mpvDesk.ts's plug in place of the phone's): the source's headers handed over as they are
  // and set as mpvwin imp.rs sets them — seen on the wire by a server here —; the software retry's open (hwdec=no) taken
  // and playing; the big-source rule (highBitrate) for the shell's larger cache.
  {
    const seen = []; const clip = fs.readFileSync(url);
    const srv = http.createServer((req, res) => { seen.push(req.headers); const mm = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const a = mm ? Number(mm[1]) : 0; const b = mm && mm[2] ? Number(mm[2]) : clip.length - 1;
      res.writeHead(mm ? 206 : 200, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(mm ? { 'content-range': `bytes ${a}-${b}/${clip.length}` } : {}) }); res.end(clip.subarray(a, b + 1)); }).listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    const ua0 = await m.getStr('user-agent');
    const cap = globalThis.Capacitor; delete globalThis.Capacitor; globalThis.kurokawaTools = { ...plug, onMpv: (cb) => { void plug.addListener('mpv', cb); return () => undefined; } };
    let opened = null; const realOpen = plug.mpvOpen; globalThis.kurokawaTools.mpvOpen = async (o) => { opened = o; return realOpen(o); };
    const src = `http://127.0.0.1:${srv.address().port}/clip.mkv`;
    const vd = M.mpvVideo(src, { headers: { Referer: 'https://site.test/a,b', 'User-Agent': 'KT-Test/1', Cookie: 'k=v' }, extra: E.mpvExtra(P.DEFAULT_PREFS, { softwareOnce: true }), highBitrate: O.highBitrate({ title: 'Show S01E01 2160p WEB-DL' }) });
    await once(vd, 'loadeddata', 10000).catch((e) => ok('desk: loaded over HTTP', false, e.message)); await sleep(800);
    const got = seen.find((h) => h.referer) || {};
    ok('desk: the headers reach the shell as they are (not as an mpv option), with the big-source flag', !!opened && opened.headers?.Referer === 'https://site.test/a,b' && !('http-header-fields' in opened.options) && opened.highBitrate === true, opened && { headers: opened.headers, hb: opened.highBitrate });
    ok('desk: on the wire — Referer with its comma, Cookie, and the user agent as given', got.referer === 'https://site.test/a,b' && got.cookie === 'k=v' && got['user-agent'] === 'KT-Test/1', got);
    const t0 = await m.get('time-pos'); await sleep(700); const t1 = await m.get('time-pos');
    ok('desk: the software retry\'s open — hwdec=no taken, decoding in software (hwdec-current no), playing', (await m.getStr('hwdec')) === 'no' && ['no', ''].includes(String(await m.getStr('hwdec-current'))) && t1 > t0 && plug.failed.length === 0, [await m.getStr('hwdec'), await m.getStr('hwdec-current'), t0, t1, plug.failed]);
    ok('highBitrate: 12 GB or more, or 4K / 2160p / UHD / remux in the name; not a 1080p file of 4 GB', O.highBitrate({ size: 13e9 }) && O.highBitrate({ title: 'Film.2019.UHD.BluRay.REMUX' }) && O.highBitrate({ title: '[Group] Show - 01 (4K)' }) && !O.highBitrate({ size: 4e9, title: 'Show S01E01 1080p' }) && !O.highBitrate({ title: 'remuxed-notes' }));
    vd._mpv.close(); M.mpvDone(); await sleep(200);
    delete globalThis.kurokawaTools; globalThis.Capacitor = cap; await m.set('user-agent', ua0); await m.set('http-header-fields', ''); srv.close();
  }
  await m.quit();

  // ---- 4. fonts with real libass (the rule: never a system font; the app's font for a missing one; the file's own first)
  /** One frame of `ass` drawn over gray at 2 s: `opts` as the page's open options (fontOpenOptions), or null = mpv's defaults. */
  const render = async (tag, ass, opts, o = {}) => {
    const r = await L.startMpv(BIN, [...BASE, ...(o.args ?? [])]); const pl = await L.mpvPlug(r, O.MPV_OPEN_OPTIONS); const f = path.join(TMP, `${tag}.png`);
    if (opts) await pl.mpvOpen({ url: o.url ?? GRAY, options: { paused: true, ...opts } }); else { await r.set('pause', 'yes'); await r.raw(['loadfile', o.url ?? GRAY]); }
    await r.until('file-loaded'); if (ass) await r.cmd('sub-add', ass, 'select'); if (o.sid) await r.set('sid', String(o.sid));
    if (o.after) await o.after(pl, r);
    await r.raw(['seek', String(o.at ?? 2), 'absolute', 'exact']); await landed(r, o.at ?? 2);
    await r.cmd('screenshot-to-file', f, 'subtitles'); const logs = r.logs.slice(); await r.quit(); return { f, logs, failed: pl.failed };
  };
  const AR = 'بسم الله الرحمن الرحيم';
  const ours = SE.fontOpenOptions(UTHMAN, fontsDir, false, true);
  const a = await render('font-a-ours', assFile('missing.ass', 'No Such Font Zz', AR), ours);
  const ref = await render('font-ref-uthman', assFile('forced.ass', UTHMAN, AR), ours);
  const b = await render('font-b-defaults', assFile('missing2.ass', 'No Such Font Zz', AR), null);
  const plain = await render('font-video', null, ours);
  const dAref = L.pngDiff(a.f, ref.f); const dAb = L.pngDiff(a.f, b.f); const dAv = L.pngDiff(a.f, plain.f);
  ok('fonts (a): a missing style font with our options is drawn in the app\'s font — the same pixels as Uthman forced', dAv.frac > 0.003 && dAref.frac === 0, { dAref, dAv });
  ok('fonts (b): mpv\'s defaults draw it in a system font — clearly different from (a)', dAb.frac > 0.003, dAb);
  evid('font-a-ours.png', a.f); evid('font-b-defaults.png', b.f); evid('font-ref-uthman.png', ref.f);
  // (Latin in the same line: Uthman has no Latin letters, and with the system's fonts off libass falls back only within
  // one family — so the fonts folder alone (Uthman + Inter under their own names) draws no Latin. The subtitle font set
  // (fontSet.ts: copies of Uthman and Inter both named as the family in use, Uthman first) draws both scripts of a
  // mixed line, the Arabic exactly as before.)
  { const FSET = await load('../../../shared/font-ts/fontSet.ts'); const setDir = path.join(TMP, 'fontset'); fs.mkdirSync(setDir);
    // (As the app builds it: Inter fitted beside Uthman — LATIN_BESIDE_UTHMAN of its size, on Uthman's baseline. A second
    // set with Inter as it is, for the size compared.)
    const uth = new Uint8Array(fs.readFileSync(path.join(FONTS, 'UthmanTN1.ttf'))), inter = new Uint8Array(fs.readFileSync(path.join(FONTS, 'Inter-Regular.ttf')));
    const fit = { scale: FSET.LATIN_BESIDE_UTHMAN, box: FSET.lineBox(uth) }; const rawDir = path.join(TMP, 'fontset-raw'); fs.mkdirSync(rawDir);
    [uth, inter].forEach((b, i) => { fs.writeFileSync(path.join(setDir, FSET.setFileName(i, UTHMAN)), FSET.intoSet(b, i, UTHMAN, i ? fit : undefined)); fs.writeFileSync(path.join(rawDir, FSET.setFileName(i, UTHMAN)), FSET.intoSet(b, i, UTHMAN)); });
    const set = SE.fontOpenOptions(UTHMAN, setDir, false, true); const MIX = 'قال لي Hello world ثم مضى';
    const lat = await render('font-latin', assFile('latin.ass', 'No Such Font Zz', 'Hello there'), ours);
    const latSet = await render('font-latin-set', assFile('latin2.ass', 'No Such Font Zz', 'Hello there'), set);
    const arSet = await render('font-ar-set', assFile('missing4.ass', 'No Such Font Zz', AR), set);
    const mixOld = await render('font-mixed-folder', assFile('mixed.ass', 'No Such Font Zz', MIX), ours);
    const mixSet = await render('font-mixed-set', assFile('mixed2.ass', 'No Such Font Zz', MIX), set);
    ok('fonts: the fonts folder alone draws no Latin with the system\'s off (the bug the set fixes)', L.pngDiff(lat.f, plain.f).frac === 0);
    ok('font set: a Latin line drawn (Inter, within the set)', L.pngDiff(latSet.f, plain.f).frac > 0.003, L.pngDiff(latSet.f, plain.f));
    ok('font set: an Arabic line drawn exactly as Uthman alone draws it (the Arabic face first)', L.pngDiff(arSet.f, a.f).frac === 0, L.pngDiff(arSet.f, a.f));
    ok('font set: a mixed Arabic + English line draws both (more than the folder alone, which drops the English)', L.pngDiff(mixSet.f, mixOld.f).frac > 0.002 && L.pngDiff(mixOld.f, plain.f).frac > 0.002, [L.pngDiff(mixSet.f, mixOld.f), L.pngDiff(mixOld.f, plain.f)]);
    // (Inter's letters at about LATIN_BESIDE_UTHMAN of their own size: the ink of a Latin line's capitals compared.)
    const ink = (f) => { const A = L.readPng(f), P = L.readPng(plain.f); let top = A.h, bot = -1; for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * A.ch; if (Math.abs(A.px[i] - P.px[i]) + Math.abs(A.px[i + 1] - P.px[i + 1]) > 120) { if (y < top) top = y; if (y > bot) bot = y; break; } } return { top, bot, h: bot - top + 1 }; };
    const latRaw = await render('font-latin-raw', assFile('latin3.ass', 'No Such Font Zz', 'HHHH'), SE.fontOpenOptions(UTHMAN, rawDir, false, true));
    const latFit = await render('font-latin-fit', assFile('latin4.ass', 'No Such Font Zz', 'HHHH'), set);
    const iR = ink(latRaw.f), iF = ink(latFit.f); const ratio = iF.h / iR.h;
    ok(`font set: Inter beside Uthman drawn at about ${FSET.LATIN_BESIDE_UTHMAN} of its size (capitals ${iF.h} px of ${iR.h})`, Math.abs(ratio - FSET.LATIN_BESIDE_UTHMAN) < 0.06, [iR, iF]);
    const mixRaw = await render('font-mixed-raw', assFile('mixed3.ass', 'No Such Font Zz', MIX), SE.fontOpenOptions(UTHMAN, rawDir, false, true));
    evid('font-mixed-set.png', mixSet.f); evid('font-mixed-folder.png', mixOld.f); evid('font-mixed-unscaled.png', mixRaw.f); evid('mixed-scaled.png', mixSet.f); }
  // (Digits in a plain subtitle mpv draws — an SRT —: libass takes each character from the first member of the set that
  // has it, so the set is ordered by the track's script (fontSet.ts orderForScript): an English line's «2» is Inter's,
  // as its letters (the same pixels as Inter alone), an Arabic line's «2» Uthman's (the same pixels as Uthman alone).)
  { const FSET = await load('../../../shared/font-ts/fontSet.ts'); const uth = new Uint8Array(fs.readFileSync(path.join(FONTS, 'UthmanTN1.ttf'))), inter = new Uint8Array(fs.readFileSync(path.join(FONTS, 'Inter-Regular.ttf')));
    const mk = (tag, list) => { const d = path.join(TMP, `digits-${tag}`); fs.mkdirSync(d); let fit; list.forEach((x, i) => { if (i === 0 && x.n === 'u') fit = { scale: FSET.LATIN_BESIDE_UTHMAN, box: FSET.lineBox(uth) }; fs.writeFileSync(path.join(d, FSET.setFileName(i, UTHMAN)), FSET.intoSet(x.bytes, i, UTHMAN, x.n === 'i' ? fit : undefined)); }); return SE.fontOpenOptions(UTHMAN, d, false, true); };
    const both = [{ n: 'u', bytes: uth }, { n: 'i', bytes: inter }];
    const srt = (name, text) => { const f = path.join(TMP, name); fs.writeFileSync(f, `1\n00:00:00,000 --> 00:00:10,000\n${text}\n`); return f; };
    const EN = 'Line 2 of the first English', ARL = 'الحلقة 2 من';
    ok('font set order: Latin → Inter first, Arabic → Uthman first; an unknown language keeps the order', FSET.orderForScript(both, 'latin')[0].n === 'i' && FSET.orderForScript([...both].reverse(), 'arabic')[0].n === 'u' && FSET.orderForScript(both, FSET.scriptOfLang('jpn'))[0].n === 'u' && FSET.scriptOfLang('eng') === 'latin' && FSET.scriptOfLang('ara') === 'arabic');
    const enSet = await render('digits-en-set', srt('digits-en.srt', EN), mk('en', FSET.orderForScript(both, 'latin')));
    const enInter = await render('digits-en-inter', srt('digits-en2.srt', EN), mk('en-inter', [{ n: 'i', bytes: inter }]));
    const enOld = await render('digits-en-old', srt('digits-en3.srt', EN), mk('en-old', both));
    ok('digits: «Line 2 of the first English» (an English track) — the «2» in Inter, as its letters (the same pixels as Inter alone)', L.pngDiff(enSet.f, enInter.f).frac === 0 && L.pngDiff(enOld.f, enInter.f).frac > 0.001, [L.pngDiff(enSet.f, enInter.f), L.pngDiff(enOld.f, enInter.f)]);
    const arSet = await render('digits-ar-set', srt('digits-ar.srt', ARL), mk('ar', FSET.orderForScript([...both].reverse(), 'arabic')));
    const arUth = await render('digits-ar-uthman', srt('digits-ar2.srt', ARL), mk('ar-uth', [{ n: 'u', bytes: uth }]));
    const arOld = await render('digits-ar-old', srt('digits-ar3.srt', ARL), mk('ar-old', [...both].reverse()));
    ok('digits: «الحلقة 2 من» (an Arabic track) — the «2» in the Arabic font (the same pixels as Uthman alone)', L.pngDiff(arSet.f, arUth.f).frac === 0 && L.pngDiff(arOld.f, arUth.f).frac > 0, [L.pngDiff(arSet.f, arUth.f), L.pngDiff(arOld.f, arUth.f)]);
    // (Per run, a line mixing both: runAss.ts turns a plain track into ASS with each script run in its family — copies of
    // the whole set, Arabic first / Latin first. «قال Hello 2 world ثم 3 مضى»: the 2 in Inter, the 3 in Uthman — the same
    // pixels as each run drawn from a family holding only that font; one set for the whole line gets one of them wrong.)
    { const RA = await load('player/runAss.ts'); const MIXD = 'قال Hello 2 world ثم 3 مضى'; const d = path.join(TMP, 'runfams'); fs.mkdirSync(d);
      const uFit = { scale: FSET.LATIN_BESIDE_UTHMAN, box: FSET.lineBox(uth) };
      const put = (fam, list) => list.forEach((x, i) => fs.writeFileSync(path.join(d, FSET.setFileName(i, fam)), FSET.intoSet(x.bytes, i, fam, x.n === 'i' ? uFit : undefined)));
      put(RA.RUN_FAMILY.ar, FSET.orderForScript(both, 'arabic')); put(RA.RUN_FAMILY.lat, FSET.orderForScript(both, 'latin')); put('KT Only Uthman', [{ n: 'u', bytes: uth }]); put('KT Only Inter', [{ n: 'i', bytes: inter }]);
      const runs = RA.cuesToRunAss([{ start: 0, end: 10, text: MIXD }]); const only = runs.split(RA.RUN_FAMILY.ar).join('KT Only Uthman').split(RA.RUN_FAMILY.lat).join('KT Only Inter');
      const w = (n, t) => { const f = path.join(TMP, n); fs.writeFileSync(f, t); return f; };
      const opts = { ...SE.fontOpenOptions(UTHMAN, d, false, true), 'sub-ass-override': 'force' };
      ok('runAss: the mixed line cut into runs — Arabic, Latin (with the 2), Arabic (with the 3)', RA.mixesScripts([{ start: 0, end: 1, text: MIXD }]) && /\\fnKT Run Latin\}Hello 2 world /.test(runs) && /\\fnKT Run Arabic\}ثم 3 مضى/.test(runs), runs.split('\n').pop() || runs.split('\n').slice(-2)[0]);
      const rRun = await render('runs-mixed', w('runs.ass', runs), opts); const rOnly = await render('runs-only', w('only.ass', only), opts);
      const oneSet = await render('runs-oneset', srt('digits-mixed.srt', MIXD), mk('mixed-old', both));
      ok('digits per run: «قال Hello 2 world ثم 3 مضى» — 2 in the Latin font, 3 in the Arabic font (the same pixels as each run from its font alone)', L.pngDiff(rRun.f, rOnly.f).frac === 0 && L.pngDiff(rRun.f, plain.f).frac > 0.002, [L.pngDiff(rRun.f, rOnly.f), L.pngDiff(rRun.f, plain.f)]);
      ok('digits per run: one ordered set for the whole line draws a different picture (one digit in the wrong font)', L.pngDiff(oneSet.f, rOnly.f).frac > 0, L.pngDiff(oneSet.f, rOnly.f));
      evid('runs-mixed.png', rRun.f); evid('runs-oneset.png', oneSet.f); }
    evid('digits-en-set.png', enSet.f); evid('digits-en-old.png', enOld.f); evid('digits-ar-set.png', arSet.f); evid('digits-ar-old.png', arOld.f); }
  // (Harbor's fonts and sizes — the defaults now, imp.rs / KtMpv.java: provider auto, sub-font-size 32, sub-margin-y 12 —:
  // a font a styled line names that is neither the file's nor in the app's folder comes from the system, as mpv's own
  // defaults draw it; before, with the rule on, it was replaced by the app's font. The default family stays the app's.)
  { const hb = ['--sub-font-size=32', '--sub-margin-y=12']; const harbor = SE.fontOpenOptions(UTHMAN, fontsDir); const strict = SE.fontOpenOptions(UTHMAN, fontsDir, false, true);
    ok('Harbor: the defaults give provider auto', harbor['sub-font-provider'] === 'auto' && strict['sub-font-provider'] === 'none');
    const EN = 'A sign in a system font'; const ARS = 'لافتة بخط من النظام';
    for (const [tag, fam, text] of [['en', 'DejaVu Serif', EN], ['ar', 'DejaVu Sans', ARS]]) {
      const after = await render(`named-${tag}-after`, assFile(`named-${tag}.ass`, fam, text), harbor, { args: hb });
      const before = await render(`named-${tag}-before`, assFile(`named-${tag}2.ass`, fam, text), strict, { args: hb });
      const sys = await render(`named-${tag}-system`, assFile(`named-${tag}3.ass`, fam, text), null, { args: hb });
      ok(`Harbor (${tag}): «${fam}» (on the system, not in the file or the app's folder) drawn from the system — the same pixels as mpv's own defaults; before, replaced (different)`, L.pngDiff(after.f, sys.f).frac === 0 && L.pngDiff(before.f, after.f).frac > 0.002, [L.pngDiff(after.f, sys.f), L.pngDiff(before.f, after.f)]);
      evid(`named-font-${tag}-before.png`, before.f); evid(`named-font-${tag}-after.png`, after.f);
    }
    const pa = await render('plain-default-auto', assFile('plain-a.ass', UTHMAN, AR), harbor, { args: hb }); const pn = await render('plain-default-none', assFile('plain-n.ass', UTHMAN, AR), strict, { args: hb });
    ok('Harbor: the default family (the app\'s, in its folder) drawn the same with the system\'s fonts allowed', L.pngDiff(pa.f, pn.f).frac === 0, L.pngDiff(pa.f, pn.f));
    const srtF = path.join(TMP, 'size.srt'); fs.writeFileSync(srtF, '1\n00:00:00,000 --> 00:00:10,000\nHHHH\n');
    // (55 named here: mpv's own default was that until 0.40 made it 38. The app names its size itself, on both platforms.)
    const s32 = await render('size-32', srtF, harbor, { args: hb }); const s55 = await render('size-55', srtF, harbor, { args: ['--sub-font-size=55', '--sub-margin-y=22'] });
    const inkH = (f) => { const A = L.readPng(f), P = L.readPng(plain.f); let top = A.h, bot = -1; for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * A.ch; if (Math.abs(A.px[i] - P.px[i]) > 60) { if (y < top) top = y; if (y > bot) bot = y; break; } } return { top, bot, h: bot - top + 1 }; };
    const i32 = inkH(s32.f), i55 = inkH(s55.f);
    ok(`Harbor: a plain line at sub-font-size 32 is about 32/55 of the height at 55 (${i32.h} px of ${i55.h}) and sits lower (margin 12, not 22)`, Math.abs(i32.h / i55.h - 32 / 55) < 0.12 && i32.bot > i55.bot, [i32, i55]);
    evid('size-harbor-32.png', s32.f); evid('size-mpv-55.png', s55.f);
    // (The subtitles window — pc/subPop.ts — hides mpv's own drawing, sub-visibility=no, and reads sub-text: still the line.)
    let got = null; await render('subtext-hidden', srtF, harbor, { args: [...hb, '--sub-visibility=no'], after: async (pl, r) => { await r.raw(['seek', '2', 'absolute', 'exact']); await landed(r, 2); got = await r.getStr('sub-text'); } });
    ok('subtitles window: with sub-visibility=no mpv still gives the line as sub-text', got === 'HHHH', got); }
  // a font changed while playing (fontChangeWrites: the family, then the folder respelled → the renderer rebuilt)
  { const ch = await render('font-changed', assFile('missing3.ass', 'No Such Font Zz', AR), SE.fontOpenOptions('Inter', fontsDir, false, true), { after: async (pl, r) => { await r.raw(['seek', '2', 'absolute', 'exact']); await landed(r, 2); await r.cmd('screenshot-to-file', path.join(TMP, 'font-before-change.png'), 'subtitles'); for (const [n, v] of SE.fontChangeWrites(UTHMAN, fontsDir, false, true)) await pl.mpvSet({ name: n, value: v }).catch(() => undefined); await sleep(200); } });
    ok('font change while playing: every write taken', ch.failed.length === 0, ch.failed);
    ok('font change while playing: the frame is now the app\'s font exactly (renderer rebuilt), and was not before', L.pngDiff(ch.f, a.f).frac === 0 && L.pngDiff(path.join(TMP, 'font-before-change.png'), a.f).frac > 0.001, [L.pngDiff(ch.f, a.f), L.pngDiff(path.join(TMP, 'font-before-change.png'), a.f)]); }
  // an ASS's own [Fonts], with only Uthman in the folder
  { const LAT = 'Hello Kurokawa 123';
    const interRef = await render('font-inter-ref', assFile('inter.ass', 'Inter', LAT), SE.fontOpenOptions(UTHMAN, fontsDir, false, true));
    const withFonts = await render('font-assfonts', assFile('interfonts.ass', 'Inter', LAT, assFontsSection(path.join(FONTS, 'Inter-Regular.ttf'), 'Inter-Regular.ttf')), SE.fontOpenOptions(UTHMAN, uthmanOnly, false, true));
    const without = await render('font-assnofonts', assFile('internofonts.ass', 'Inter', LAT), SE.fontOpenOptions(UTHMAN, uthmanOnly, false, true));
    ok('ASS [Fonts]: its own font drawn with the system\'s off (same pixels as Inter from the folder); without it, not', L.pngDiff(withFonts.f, interRef.f).frac === 0 && L.pngDiff(without.f, interRef.f).frac > 0.003, [L.pngDiff(withFonts.f, interRef.f), L.pngDiff(without.f, interRef.f)]);
    evid('font-assfonts.png', withFonts.f);
    // an MKV with the font attached (and the tracks, languages and chapters of a real file)
    if (FFMPEG) {
      const mkv = path.join(TMP, 'attached.mkv'); const meta = path.join(TMP, 'meta.txt'); fs.writeFileSync(meta, ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=3000\ntitle=Intro\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=3000\nEND=6000\ntitle=Part A\n');
      const ar = path.join(TMP, 'ar.srt');
      const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=640x360:r=24:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-i', path.join(TMP, 'inter.ass'), '-i', ar, '-i', meta, '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-map_metadata', '4', '-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'pcm_s16le', '-c:s:0', 'ass', '-c:s:1', 'srt', '-metadata:s:s:0', 'language=eng', '-metadata:s:s:0', 'title=English', '-metadata:s:s:1', 'language=ara', '-metadata:s:s:1', 'title=Arabic', '-attach', path.join(FONTS, 'Inter-Regular.ttf'), '-metadata:s:t', 'mimetype=application/x-truetype-font', mkv], { encoding: 'utf8' });
      ok('ffmpeg made the MKV (video, sound, ASS + SRT, an attached font, chapters)', r.status === 0 && fs.existsSync(mkv), r.stderr);
      const emb = await render('font-mkv-embedded', null, SE.fontOpenOptions(UTHMAN, uthmanOnly, false, true), { url: mkv, sid: 1 });
      const embRef = await render('font-mkv-ref', null, SE.fontOpenOptions(UTHMAN, fontsDir, false, true), { url: mkv, sid: 1, args: ['--embeddedfonts=no'] });
      const noEmb = await render('font-mkv-noembedded', null, SE.fontOpenOptions(UTHMAN, uthmanOnly, false, true), { url: mkv, sid: 1, args: ['--embeddedfonts=no'] });
      ok('MKV attached font: drawn in it with the system\'s fonts off (same pixels as Inter from the folder); with embeddedfonts=no, not', L.pngDiff(emb.f, embRef.f).frac === 0 && L.pngDiff(noEmb.f, embRef.f).frac > 0.003, [L.pngDiff(emb.f, embRef.f), L.pngDiff(noEmb.f, embRef.f)]);
      evid('font-mkv-embedded.png', emb.f);
      // the file's tracks through the page: mpv's own choice by slang, subPick agreeing, chapters
      const mm = await L.startMpv(BIN, BASE); const pl2 = await L.mpvPlug(mm, O.MPV_OPEN_OPTIONS); globalThis.Capacitor = { Plugins: { KurokawaTools: pl2 } };
      const v2 = M.mpvVideo(mkv, { slang: E.mpvLangs(['ar', 'en']), extra: E.mpvExtra(P.DEFAULT_PREFS), before: async () => SE.fontOpenOptions(UTHMAN, uthmanOnly) }); await once(v2, 'loadeddata').catch(() => undefined); await sleep(400);
      const t2 = v2._mpv.tracks().filter((t) => t.type === 'sub'); const pick = SP.pickSubtitle(t2.map((t) => ({ id: String(t.id), lang: t.lang, title: t.title, external: t.external, default: t.default, cues: 1 })), ['ar', 'en']);
      ok('MKV: mpv chose the Arabic track by slang; subPick picks the same; the page mirrors it', t2.length === 2 && v2._mpv.sid() === t2.find((t) => t.lang === 'ara')?.id && pick?.id === String(v2._mpv.sid()), [t2, v2._mpv.sid(), pick]);
      const ch2 = await mm.get('chapter-list'); ok('MKV: its chapters', ch2?.length === 2 && ch2[1].title === 'Part A', ch2);
      // (The stats' «Audio track» is the selected audio track of mpv's list: selected with a sound output; with none
      // that opens, mpv drops the track — «no sound», nothing selected, the row «—» — as in the Linux test build.)
      const a2 = v2._mpv.tracks().filter((t) => t.type === 'audio'); const at2 = v2.audioTracks;
      ok('MKV: its sound track selected, as the page lists it', a2.length === 1 && a2[0].selected && at2.length === 1 && at2[0].enabled, a2);
      v2._mpv.close(); await mm.quit();
      const mn = await L.startMpv(BIN, [...BASE, '--ao=alsa', '--audio-device=alsa/kt-no-such-device']); await mn.cmd('loadfile', mkv); await mn.until('playback-restart').catch(() => undefined);
      const an = ((await mn.get('track-list')) ?? []).filter((t) => t.type === 'audio');
      ok('MKV with no sound output that opens: mpv deselects its sound track (aid no)', an.length === 1 && !an[0].selected && (await mn.getStr('aid')) === 'no', [an, await mn.getStr('aid')]);
      await mn.quit();
    } else note('ffmpeg not installed: the MKV parts (attached font, file tracks, chapters) skipped');
  }

  // ---- 5. local only: a real ASS (its [Fonts]) at 15:32 with the system's fonts off; a real multi-track file
  const REAL_ASS = process.env.KR_REAL_ASS; if (REAL_ASS && fs.existsSync(REAL_ASS)) {
    const at = 15 * 60 + 33; const rr = await render('user-ass-1532', REAL_ASS, ours, { url: 'av://lavfi:color=c=gray:s=1920x1080:r=24:d=1000', at });
    const rd = await render('user-ass-1532-defaults', REAL_ASS, null, { url: 'av://lavfi:color=c=gray:s=1920x1080:r=24:d=1000', at });
    const bare = await render('user-ass-bare', null, ours, { url: 'av://lavfi:color=c=gray:s=1920x1080:r=24:d=5', at: 1 });
    ok('real ASS at 15:33 drawn with the system\'s fonts off (its own [Fonts])', L.pngDiff(rr.f, bare.f).frac > 0.002, L.pngDiff(rr.f, bare.f));
    note(`real ASS at 15:33: ours vs mpv's defaults differ in ${(L.pngDiff(rr.f, rd.f).frac * 100).toFixed(2)} % of pixels (0: the file's own font drawn either way)`);
    evid('user-ass-1532.png', rr.f); evid('user-ass-1532-defaults.png', rd.f);
  }
  // «Skip silences» on a stream (silence.ts over mpv's own level, audioPreset.ts LEVEL): a tone, quiet from 4 to 11 s, a
  // sound preset on at the same time; faster while it is quiet, back once the tone is; the level read all along with the
  // filters rebuilt, seeks and pauses under it (one name of the filter's metadata read this way ends mpv 0.37: a crash).
  { ls['kt.player'] = JSON.stringify({ skipSilence: true, silenceWay: 'fast', silenceSpeed: 2.5, silenceDb: -30, silenceMin: 1.5 }); const S = await load('player/silence.ts'); delete ls['kt.player'];
    const ms = await L.startMpv(BIN, ['--keep-open=yes']); const pl = await L.mpvPlug(ms, O.MPV_OPEN_OPTIONS); globalThis.Capacitor = { Plugins: { KurokawaTools: pl } }; let died = ''; ms.proc.on('exit', (c, sig) => { died = `${c} ${sig}`; });
    const v = M.mpvVideo("av://lavfi:sine=f=440:r=48000:d=30,volume='if(between(t,4,11),0.0005,3)':eval=frame", { start: 0, speed: 1, extra: {} }); await once(v, 'loadeddata', 10000).catch(() => undefined);
    const rates = []; v.addEventListener('ratechange', () => { if (rates.at(-1)?.[1] !== v.playbackRate) rates.push([Math.round(v.currentTime * 100) / 100, v.playbackRate]); }); let none = 0; const root = { dataset: {} };
    const before = ms.logs.length; const p = S.playSilences({ root, video: v, get: (n) => v._mpv.get(n), speed: () => 1, held: () => false, scrubbing: () => false, track: () => 0, level: (on) => v._mpv.set('af', AP.mpvAudio({ preset: 'night', volume: 1, normalize: true, level: on }).af), marks() {}, jump() {}, none: () => { none++; } });
    for (let i = 0; i < 160 && !died && v.currentTime < 13; i++) await sleep(100);
    const [up, back] = rates; ok(`skip silences by mpv's level: 2.5× once 1.5 s were quiet (at ${up?.[0]} s), 1× again when the sound is back (at ${back?.[0]} s, back at 11)`, !died && none === 0 && rates.length === 2 && up[1] === 2.5 && up[0] > 5 && up[0] < 7 && back[1] === 1 && back[0] > 9.8 && back[0] < 12 && (await ms.get('speed')) === 1, [died, none, rates]);
    ok(`…${p.saved().toFixed(1)} s saved; the filters built without a word against them`, p.saved() > 1.5 && p.saved() < 4 && !ms.logs.slice(before).some((l) => /^(error|fatal)/.test(l)), [p.saved(), ms.logs.slice(before)]);
    for (let i = 0; i < 60 && !died; i++) { const k = i % 6; if (k === 0) v._mpv.set('af', AP.mpvAudio({ preset: 'normal', volume: 1, level: true }).af); else if (k === 1) v.currentTime = Math.random() * 25; else if (k === 2) v.pause(); else if (k === 3) void v.play(); else if (k === 4) v._mpv.set('af', AP.mpvAudio({ preset: 'night', volume: 1, level: true }).af); else v._mpv.set('af', ''); void v._mpv.get(AP.LEVEL_PROP); await sleep(50); }
    p.stop(); await sleep(200); ok('…filters rebuilt, seeks and pauses under the reading: mpv still runs, at 1×', !died && (await ms.get('speed')) === 1, died);
    v._mpv.close(); if (!died) await ms.quit(); globalThis.Capacitor = { Plugins: { KurokawaTools: plug } }; }
  const REAL = process.env.KR_REAL_VIDEO; if (REAL && fs.existsSync(REAL)) {
    const mm = await L.startMpv(BIN, BASE); const pl3 = await L.mpvPlug(mm, O.MPV_OPEN_OPTIONS); globalThis.Capacitor = { Plugins: { KurokawaTools: pl3 } };
    const v3 = M.mpvVideo(REAL, { slang: E.mpvLangs(['ar', 'en']), extra: E.mpvExtra(P.DEFAULT_PREFS), before: async () => SE.fontOpenOptions(UTHMAN, fontsDir) }); await once(v3, 'loadeddata', 15000).catch(() => undefined); await sleep(800);
    const t3 = v3._mpv.tracks(); const s3 = t3.filter((t) => t.type === 'sub');
    const pick = SP.pickSubtitle(s3.map((t) => ({ id: String(t.id), lang: t.lang, title: t.title, external: t.external, default: t.default, cues: 1 })), ['ar', 'en']);
    ok(`real file: ${s3.length} subtitle tracks, ${t3.filter((t) => t.type === 'audio').length} audio; mpv's slang choice ${v3._mpv.sid()} (${s3.find((t) => t.id === v3._mpv.sid())?.lang}), subPick ${pick?.id} (${pick?.lang}); open options all taken`, s3.length > 1 && pl3.failed.length === 0, pl3.failed);
    const shot = await v3._mpv.screenshot({ subs: true, name: 'real.png' }).catch(() => null); if (shot) evid('real-file-frame.png', shot.path);
    v3._mpv.close(); await mm.quit();
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
