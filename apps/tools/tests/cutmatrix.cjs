// node tests/cutmatrix.cjs: the video cutter's argument lists (src/player/clipArgs.ts) run for real with this machine's
// ffmpeg, and every result probed — so no choice gives a broken file. Made-up sources (ffmpeg's test picture and tone):
// MKV with an ASS track (a line that lasts past the clip, a \fn line, a style with no font) and two tiny made-up fonts;
// MKV with an SRT track, with two sound tracks, with HEVC; MP4, MP4 with no sound; WebM (VP9 + Opus, and VP8 + Vorbis
// that MP4 cannot hold); MOV with PCM sound; MPEG-TS (begins at 1.4 s, MP2 sound). Cuts in the middle, from the start,
// to the end, shorter than a second, and with the keyframe far before A. Kinds: video (fast and exact, MP4 and MKV,
// subtitles none, burnt, kept from the file's own track or from a loaded file, muted, smaller, HEVC, the phone's
// encoder list), sound, GIF. Then streams: served by a local HTTP server with Range (MKV, MKV without an index, a
// fragmented MP4), a server that has only the start of the file, and a file cut short on disk.
// Each result: ffprobe opens it; the picture begins at 0 and the sound with it (< 0.1 s); every stream ends with the
// picture (0.25 s) and the file's length is what plays; ffmpeg decodes it all with no error; the container and codecs
// expected (HEVC tagged hvc1 in MP4); a kept subtitle's lines inside the clip, the long line cut at its end; only the
// fonts the clip's lines use; a sane size. A source whose part is not there gives no file and a reason.
// The driver below does what src/player/cut.ts and clipJob.ts do (keyframe → decideClip → the subtitle cut → the
// attempts in turn → clipVerdict); it is exported for a local run on a real file (not part of this test).
// Run: NODE_PATH=$(npm root -g) node tests/cutmatrix.cjs   (KT_REQUIRE_FFMPEG=1: ffmpeg and ffprobe required)
'use strict';
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http');
const { spawnSync, spawn } = require('node:child_process');

const has = (bin) => spawnSync(bin, ['-version'], { encoding: 'utf8' }).status === 0;
const SRC = path.join(__dirname, '..', 'src');
async function load() {
  // (fonts.ts's name-table reader only: its storage imports stubbed.)
  const stub = { name: 'stub', setup(b) { /* (what the code loads only when asked is left out: the name-table reader and the clip rules need none of it) */ b.onResolve({ filter: /.*/ }, (a) => (a.kind === 'dynamic-import' ? { path: a.path, external: true } : undefined)); b.onResolve({ filter: /^(\.\.\/db|\.\.\/settings|\.\/files)$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const db = {}, uid = () => "x", getSettings = () => ({}), readLocal = async () => null;', loader: 'js' })); } };
  const out = await esbuild.build({ stdin: { contents: "export * from './player/clipArgs'; export { familyNames } from './player/fonts'; export { parseCues } from './player/subs';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [stub], loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.otf': 'empty' } });
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports;
}

/* ---------- ffmpeg / ffprobe helpers ---------- */
const ff = (args, timeout = 240000) => spawnSync('ffmpeg', args, { encoding: 'utf8', timeout, maxBuffer: 64 << 20 });
const ffAsync = (args, timeout = 240000) => new Promise((res) => { const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] }); let err = ''; p.stdout.on('data', () => undefined); p.stderr.on('data', (d) => { err += d; if (err.length > 200000) err = err.slice(-100000); }); const tm = setTimeout(() => p.kill('SIGKILL'), timeout); p.on('close', (code) => { clearTimeout(tm); res({ status: code ?? 1, stderr: err }); }); });
const probe = (f) => { const r = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8', maxBuffer: 64 << 20 }); try { return r.status === 0 ? JSON.parse(r.stdout) : null; } catch { return null; } };
/** Each stream's first and last time from its packets (start, end = last pts + its duration). */
function spans(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'packet=stream_index,pts_time,duration_time', '-of', 'csv=p=0', f], { encoding: 'utf8', maxBuffer: 256 << 20 });
  const out = {}; for (const l of r.stdout.split('\n')) { const [s, p, d] = l.split(','); const pts = Number(p); if (!l || !Number.isFinite(pts)) continue; const e = pts + (Number(d) || 0); const o = (out[s] ??= { start: pts, end: e }); o.start = Math.min(o.start, pts); o.end = Math.max(o.end, e); }
  return out;
}
const streamsOf = (pr) => (pr?.streams ?? []).map((s) => ({ index: s.index, type: s.codec_type, codec: s.codec_name ?? '', filename: s.tags?.filename }));

/* ---------- the made-up sources ---------- */
/** A tiny sfnt with only a «name» table: enough for the name reader (and for libass to skip it quietly). */
function madeUpFont(family) {
  const recs = [1, 4].map((nid) => ({ nid, str: Buffer.from(family, 'utf16le').swap16() }));
  const strOff = 6 + recs.length * 12; const strings = Buffer.concat(recs.map((r) => r.str));
  const name = Buffer.alloc(strOff + strings.length); name.writeUInt16BE(0, 0); name.writeUInt16BE(recs.length, 2); name.writeUInt16BE(strOff, 4);
  let o = 0; recs.forEach((r, i) => { const b = 6 + i * 12; name.writeUInt16BE(3, b); name.writeUInt16BE(1, b + 2); name.writeUInt16BE(0x409, b + 4); name.writeUInt16BE(r.nid, b + 6); name.writeUInt16BE(r.str.length, b + 8); name.writeUInt16BE(o, b + 10); o += r.str.length; });
  strings.copy(name, strOff);
  const head = Buffer.alloc(12 + 16); head.writeUInt32BE(0x00010000, 0); head.writeUInt16BE(1, 4); head.write('name', 12, 'latin1'); head.writeUInt32BE(0, 16); head.writeUInt32BE(28, 20); head.writeUInt32BE(name.length, 24);
  return Buffer.concat([head, name]);
}
const ASS = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 320', 'PlayResY: 180', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Alpha Test,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1',
  'Style: Sign,Gamma Test,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,8,10,10,10,1', '', '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,first line',
  'Dialogue: 0,0:00:05.00,0:00:19.50,Default,,0,0,0,,long line',
  'Dialogue: 0,0:00:08.00,0:00:09.00,Default,,0,0,0,,{\\fnBeta Test}beta line',
  'Dialogue: 0,0:00:16.00,0:00:17.00,Sign,,0,0,0,,sign line', ''].join('\n');
const SRT = '1\n00:00:01,000 --> 00:00:02,000\nfirst line\n\n2\n00:00:05,000 --> 00:00:19,500\nlong line\n\n3\n00:00:08,000 --> 00:00:09,000\nbeta line\n';
const D = 20; // every source lasts 20 s; keyframes every 3 s (0, 3, 6, …)
const ARABIC = '1\n00:00:05,000 --> 00:00:19,500\nمرحبًا بكم في المقطع\n';
function makeSources(dir, log) {
  fs.writeFileSync(path.join(dir, 'subs.ass'), ASS); fs.writeFileSync(path.join(dir, 'subs.srt'), SRT); fs.writeFileSync(path.join(dir, 'arabic.srt'), ARABIC);
  fs.writeFileSync(path.join(dir, 'Alpha.ttf'), madeUpFont('Alpha Test')); fs.writeFileSync(path.join(dir, 'Beta.ttf'), madeUpFont('Beta Test'));
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(dir, `t${i}.srt`), i === 4 ? '1\n00:00:19,900 --> 00:00:19,950\n.\n' : SRT);
  fs.writeFileSync(path.join(dir, 'chapters.txt'), ';FFMETADATA1\ntitle=Source Title Tag\ncomment=source comment\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=505104\ntitle=Part 1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=505104\nEND=691224\ntitle=Credits\n');
  const V = ['-f', 'lavfi', '-i', `testsrc2=s=320x180:r=30:d=${D}`]; const A = (f, cl = 'stereo') => ['-f', 'lavfi', '-i', `sine=f=${f}:r=48000:d=${D},aformat=channel_layouts=${cl}`];
  const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '90', '-keyint_min', '90', '-sc_threshold', '0', '-pix_fmt', 'yuv420p'];
  const x265 = (pf) => ['-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'keyint=90:min-keyint=90:scenecut=0:log-level=error', '-pix_fmt', pf];
  const S = {
    'mkv-ass': [...V, ...A(440), '-i', 'subs.ass', '-map', '0', '-map', '1', '-map', '2', ...x264, '-c:a', 'aac', '-c:s', 'ass', '-attach', 'Alpha.ttf', '-attach', 'Beta.ttf', '-metadata:s:t', 'mimetype=application/x-truetype-font'],
    'mkv-srt': [...V, ...A(440), '-i', 'subs.srt', '-map', '0', '-map', '1', '-map', '2', ...x264, '-c:a', 'aac', '-c:s', 'srt'],
    'mkv-2audio': [...V, ...A(440), ...A(660), '-map', '0', '-map', '1', '-map', '2', ...x264, '-c:a:0', 'aac', '-c:a:1', 'ac3'],
    'mkv-hevc': [...V, ...A(440), '-map', '0', '-map', '1', ...x265('yuv420p'), '-c:a', 'aac'],
    'mkv-hevc10': [...V, ...A(440), '-map', '0', '-map', '1', ...x265('yuv420p10le'), '-c:a', 'aac'],
    // (Shaped like a release: H.264, two 5.1 E-AC3 tracks, several SubRip tracks — one empty and forced —, chapters
    // far past any clip, a title and a comment.)
    'mkv-multi': [...V, ...A(440, '5.1(side)'), ...A(660, '5.1(side)'), ...[0, 1, 2, 3, 4].flatMap((i) => ['-i', `t${i}.srt`]), '-i', 'chapters.txt', '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-map', '4', '-map', '5', '-map', '6', '-map', '7', '-map_metadata', '8', '-map_chapters', '8', ...x264, '-c:a', 'eac3', '-b:a', '640k', '-c:s', 'srt', '-disposition:s:4', 'forced', '-metadata:s:a:0', 'language=jpn', '-metadata:s:a:1', 'language=eng'],
    mp4: [...V, ...A(440), '-map', '0', '-map', '1', ...x264, '-c:a', 'aac'],
    'mp4-noaudio': [...V, '-map', '0', ...x264],
    webm: [...V, ...A(440), '-map', '0', '-map', '1', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-g', '90', '-b:v', '300k', '-c:a', 'libopus'],
    'webm-vp8': [...V, ...A(440), '-map', '0', '-map', '1', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-g', '90', '-b:v', '300k', '-c:a', 'libvorbis'],
    mov: [...V, ...A(440), '-map', '0', '-map', '1', ...x264, '-c:a', 'pcm_s16le'],
    ts: [...V, ...A(440), '-map', '0', '-map', '1', ...x264, '-c:a', 'mp2'],
  };
  const made = {};
  for (const [k, a] of Object.entries(S)) {
    const f = path.join(dir, `${k}.${k.split('-')[0]}`); const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a, f], { cwd: dir, encoding: 'utf8' });
    if (r.status === 0) made[k] = f; else log(`(no ${k} source: this ffmpeg cannot make it — ${(r.stderr || '').trim().split('\n').pop()})`);
  }
  // For the streams: an MKV with no index (written to a pipe, so no cues) and a fragmented MP4.
  if (made.mp4) {
    const r = spawnSync('sh', ['-c', `ffmpeg -v error -y -i "${made.mp4}" -map 0 -c copy -f matroska - > "${path.join(dir, 'nocues.mkv')}"`], { encoding: 'utf8' }); if (r.status === 0) made['mkv-nocues'] = path.join(dir, 'nocues.mkv');
    if (ff(['-v', 'error', '-y', '-i', made.mp4, '-map', '0', '-c', 'copy', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', path.join(dir, 'frag.mp4')]).status === 0) made['mp4-frag'] = path.join(dir, 'frag.mp4');
  }
  return made;
}

/* ---------- the driver: what cut.ts and clipJob.ts do ---------- */
const plainLook = { font: '', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'none' };
/** One clip: `c` = { kind, mode, target ('share'|'original'), box, subs ('none'|'soft'|'burn'), from ('own'|'file'|'arabic'),
 *  mute, res, codec, android, keepAll, audioTrack, a, b }. Returns { out, plan, decided, attempts, len } or { refused, why }. */
async function drive(C, src, c, outDir, input = src) {
  const pr = probe(src); const streams = C.clipStreams(pr); const start0 = Number(pr?.format?.start_time) || 0;
  const name = `${path.basename(src).replace(/\.[^.]+$/, '')}-${c.id}`.replace(/[^\w.-]+/g, '_'); const tmp = path.join(outDir, `${name}.tmp`); fs.mkdirSync(tmp, { recursive: true });
  const target = c.target ?? 'share';
  let kf;
  if (c.kind === 'video' && c.mode === 'fast') { const crc = path.join(tmp, 'kf.txt'); const r = await ffAsync(C.keyframeArgs(input, c.a, crc, undefined, start0)); kf = r.status === 0 && fs.existsSync(crc) ? C.keyframeAt(fs.readFileSync(crc, 'utf8'), c.a, start0) : null; }
  const subStream = streams.filter((s) => s.type === 'subtitle')[0];
  const soft = c.kind === 'video' && c.subs === 'soft'; const burn = c.subs === 'burn' && c.kind !== 'audio';
  // (Burnt words need the picture re-encoded: exact, always.)
  const d = C.decideClip({ kind: c.kind, mode: burn ? 'exact' : c.mode, box: c.box ?? 'mp4', a: c.a, b: c.b, keyframe: kf?.pts ?? null, streams, mute: !!c.mute, picSub: soft && c.from === 'own' && C.pictureSub(subStream?.codec), target, audioTrack: c.audioTrack ?? 0, keepAll: c.keepAll, res: c.res });
  const plan = { input, a: c.a, b: c.b, from: d.from, fromDts: d.mode === 'fast' ? kf?.dts : undefined, out: path.join(outDir, `${name}.${C.clipOutExt(c.kind, d.box)}`), kind: c.kind, mode: d.mode, subs: soft ? 'soft' : burn ? 'burn' : 'none', mute: !!c.mute, res: c.res ?? '', codec: c.codec ?? 'h264', quality: 23, gifWidth: 240, gifFps: 10, android: !!c.android, box: d.box, streams, target, audioTrack: c.audioTrack ?? 0, keepAll: c.keepAll, subFrom: c.from };
  const len = c.b - d.from;
  if (soft || burn) {
    // The words: the file's own track cut to the clip, or a loaded file (on the player's clock).
    let text, isAss, shift;
    if (c.from === 'own') {
      if (!subStream) return { refused: true, why: 'no subtitle track', plan, decided: d };
      isAss = /^(ass|ssa)$/.test(subStream.codec); const f = path.join(tmp, `track.${isAss ? 'ass' : 'srt'}`);
      const r = await ffAsync(C.subTrackArgs(input, 0, subStream.codec, d.from, c.b, f)); if (r.status !== 0) return { refused: true, why: 'subtrack: ' + r.stderr.trim().split('\n').pop(), plan, decided: d };
      text = fs.readFileSync(f, 'utf8'); shift = -(d.from + start0);
    } else { const f = path.join(path.dirname(src), c.from === 'arabic' ? 'arabic.srt' : 'subs.ass'); text = fs.readFileSync(f, 'utf8'); isAss = f.endsWith('.ass'); shift = -d.from; }
    const assText = isAss ? C.clipAss(text, shift, len) : C.cuesToStyledAss(C.clipCues(C.parseCues(text, 'srt'), shift, len), plainLook, 180);
    // The video's own fonts: dumped, their names read; only the used ones kept (MKV) or handed to libass (burnt).
    const atts = streams.filter((s) => s.type === 'attachment' && s.filename); const fdir = path.join(tmp, 'fonts'); fs.mkdirSync(fdir, { recursive: true });
    if (atts.length) {
      ff(['-v', 'error', '-y', ...atts.flatMap((s) => [`-dump_attachment:${s.index}`, path.join(fdir, s.filename)]), '-i', src]);
      const files = atts.map((s) => { let fam = []; try { fam = C.familyNames(new Uint8Array(fs.readFileSync(path.join(fdir, s.filename)))); } catch { /* unread */ } return { index: s.index, filename: s.filename, families: fam }; });
      if (soft && d.box === 'mkv') plan.keepFonts = C.pickFonts(C.assFontsUsed(assText), files);
    }
    if (burn) { const f = path.join(tmp, 'burn.ass'); fs.writeFileSync(f, assText); const esc = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"); plan.burnFilter = `ass='${esc(f)}':fontsdir='${esc(fdir)}':shaping=complex`; }
    else {
      const w = C.clipSubText(text, isAss, shift, len, d.box); const f = path.join(tmp, `clip.${w.ext}`); fs.writeFileSync(f, w.text);
      if (d.box === 'mp4') { const m = path.join(tmp, 'clip-sub.mp4'); const r = ff(C.subMovArgs(f, m)); if (r.status !== 0) return { refused: true, why: 'mov_text: ' + r.stderr.trim(), plan, decided: d }; plan.softFile = m; } else plan.softFile = f;
    }
  }
  const attempts = C.clipArgs(plan); let kept = null; let why = '';
  for (const a of attempts) {
    const out = a[a.length - 1]; const r = await ffAsync(a);
    if (r.status === 0 && fs.existsSync(out)) { kept = out; break; }
    why = (r.stderr || '').trim().split('\n').filter((l) => /error|invalid|not|could|unable|fail/i.test(l)).slice(-1)[0] || `ffmpeg ${r.status}`;
    fs.rmSync(out, { force: true }); // (a failed attempt leaves nothing behind)
  }
  if (!kept) return { refused: true, why, plan, decided: d, attempts };
  const v = C.clipVerdict(probe(kept), { kind: c.kind, len: c.kind === 'video' ? len : c.b - c.a });
  if (!v.ok) { fs.rmSync(kept, { force: true }); return { refused: true, why: `verdict ${v.why} (${v.got.toFixed(2)} s of ${len.toFixed(2)})`, plan, decided: d, attempts }; }
  return { out: kept, plan, decided: d, attempts, len };
}

/* ---------- the checks on one result ---------- */
/** MP4's top-level boxes in order (moov must come before mdat for a clip to start playing before it is whole). */
function topAtoms(f) { const b = fs.readFileSync(f); const out = []; for (let o = 0; o + 8 <= b.length;) { let n = b.readUInt32BE(o); const t = b.toString('latin1', o + 4, o + 8); if (n === 1) n = Number(b.readBigUInt64BE(o + 8)); if (n < 8) break; out.push(t); o += n; } return out; }
/** The grey pixels of the lower third of the frame at `t` (where subtitles are drawn). */
const lowerThird = (f, t) => spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=320:180,crop=320:60:0:120,format=gray', '-f', 'rawvideo', '-'], { timeout: 60000, maxBuffer: 16 << 20 }).stdout;
function checkOut(C, res, c, src, ok) {
  const tag = `${path.basename(src)} ${c.id}`; const out = res.out; const pr = probe(out);
  if (!ok(`${tag}: ffprobe opens it`, !!pr, res.why)) return;
  const st = pr.streams; const sp = spans(out); const fdur = Number(pr.format.duration);
  const v = st.find((s) => s.codec_type === 'video'); const au = st.filter((s) => s.codec_type === 'audio'); const sub = st.filter((s) => s.codec_type === 'subtitle'); const att = st.filter((s) => s.codec_type === 'attachment');
  const dec = ff(['-v', 'error', '-i', out, '-map', '0:v?', '-map', '0:a?', '-f', 'null', '-']);
  ok(`${tag}: decodes with no error`, dec.status === 0 && !dec.stderr.trim(), dec.stderr.trim().split('\n').slice(0, 3));
  const ext = path.extname(out).slice(1);
  // (A shell with no ffprobe reads ffmpeg's own words: the same length, streams and codecs, the same verdict.)
  { const lg = C.probeFromFfmpegLog(ff(['-hide_banner', '-nostdin', '-i', out]).stderr); const want = st.filter((s) => s.codec_type !== 'data').map((s) => `${s.codec_type}:${s.codec_name}`).join(',');
    ok(`${tag}: ffmpeg's log read like ffprobe (length, streams, codecs)`, lg && Math.abs(Number(lg.format.duration) - fdur) < 0.02 && lg.streams.map((s) => `${s.codec_type}:${s.codec_name}`).join(',') === want && JSON.stringify(C.clipVerdict(lg, { kind: c.kind, len: res.len ?? c.b - c.a })) === JSON.stringify(C.clipVerdict(pr, { kind: c.kind, len: res.len ?? c.b - c.a })), { lg: lg && lg.streams.map((s) => `${s.codec_type}:${s.codec_name}`).join(','), want, d: lg?.format.duration, fdur }); }
  if (c.kind === 'audio') { ok(`${tag}: M4A with AAC stereo, ${(c.b - c.a).toFixed(2)} s`, ext === 'm4a' && au[0]?.codec_name === 'aac' && au[0].channels <= 2 && !v && Math.abs(fdur - (c.b - c.a)) < 0.25, { ext, fdur, ch: au[0]?.channels }); return; }
  if (c.kind === 'gif') { ok(`${tag}: a GIF of the clip's length`, ext === 'gif' && v?.codec_name === 'gif' && Math.abs(fdur - (c.b - c.a)) < 0.3, { ext, fdur }); return; }
  if (!ok(`${tag}: has a picture`, !!v)) return;
  const vs = sp[v.index]; const want = res.len; const d = res.decided; const share = (c.target ?? 'share') === 'share';
  ok(`${tag}: picture begins at 0`, vs && vs.start <= 0.1, vs);
  ok(`${tag}: picture as long as the clip (${want.toFixed(2)} s)`, vs && Math.abs(vs.end - want) < 0.25, vs);
  for (const a of au) { const s = sp[a.index]; ok(`${tag}: sound #${a.index} with the picture (start < 0.1 s apart, ends within 0.25 s)`, s && Math.abs(s.start - vs.start) < 0.1 && Math.abs(s.end - vs.end) < 0.25, { a: s, v: vs }); }
  for (const s of sub) { const x = sp[s.index]; ok(`${tag}: subtitle #${s.index} inside the clip`, !x || (x.start >= -0.05 && x.end <= vs.end + 0.25), { s: x, v: vs }); }
  ok(`${tag}: the file's length is what plays (±0.25 s)`, Math.abs(fdur - vs.end) < 0.25, { fdur, v: vs.end });
  const ch = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', out], { encoding: 'utf8' }).stdout || '{}').chapters ?? [];
  ok(`${tag}: no chapters`, ch.length === 0, ch.length);
  const tags = Object.keys(pr.format.tags ?? {}).filter((k) => !/^(major_brand|minor_version|compatible_brands|encoder)$/i.test(k));
  ok(`${tag}: none of the source's tags`, tags.length === 0 && !JSON.stringify(pr).includes('Source Title Tag'), tags);
  ok(`${tag}: container ${d.box}`, ext === d.box && (d.box === 'mp4' ? /mp4/.test(pr.format.format_name) : /matroska/.test(pr.format.format_name)), { ext, f: pr.format.format_name });
  if (ext === 'mp4') { const at = topAtoms(out); ok(`${tag}: moov before mdat (faststart)`, at.indexOf('moov') >= 0 && at.indexOf('moov') < at.indexOf('mdat'), at); }
  const srcV = C.clipStreams(probe(src)).find((s) => s.type === 'video');
  { const lv = C.clipStreams(C.probeFromFfmpegLog(ff(['-hide_banner', '-nostdin', '-i', src]).stderr)).find((s) => s.type === 'video'); ok(`${tag}: the source read from ffmpeg's log gives the same «plays everywhere» answer`, C.shareVideoOk(lv) === C.shareVideoOk(srcV), { lv, srcV }); }
  if (share) {
    // Works everywhere: H.264 8-bit 4:2:0, level ≤ 4.2, at most 1080 lines; one picture, at most one sound (AAC/MP3, ≤ 2 channels); nothing else.
    ok(`${tag}: plays everywhere — H.264 ${v.profile} ${v.pix_fmt} level ${v.level}`, ext === 'mp4' && v.codec_name === 'h264' && /^yuvj?420p$/.test(v.pix_fmt) && /^(Constrained Baseline|Baseline|Main|High)$/.test(v.profile) && v.level <= 42 && v.height <= 1080 && v.width % 2 === 0, { c: v.codec_name, p: v.profile, f: v.pix_fmt, l: v.level });
    ok(`${tag}: one picture, at most one sound (AAC-LC/MP3, ≤ 2 channels), no other stream`, st.length === 1 + au.length && au.length <= 1 && au.every((a) => (a.codec_name === 'aac' && a.profile === 'LC' || a.codec_name === 'mp3') && a.channels <= 2), st.map((s) => `${s.codec_type}:${s.codec_name}:${s.channels ?? ''}`));
    if (C.shareVideoOk(srcV) && d.mode === 'fast') ok(`${tag}: an H.264 picture that plays everywhere is copied`, v.codec_name === srcV.codec);
  } else if (d.mode === 'fast') ok(`${tag}: picture copied (${srcV.codec})`, v.codec_name === srcV.codec, v.codec_name);
  else ok(`${tag}: picture re-encoded`, c.codec === 'hevc' && !c.android ? v.codec_name === 'hevc' : /h264|mpeg4|hevc/.test(v.codec_name), v.codec_name);
  if (v.codec_name === 'hevc' && ext === 'mp4') ok(`${tag}: HEVC tagged hvc1 in MP4`, v.codec_tag_string === 'hvc1', v.codec_tag_string);
  if (!c.keepAll && !c.mute) ok(`${tag}: only the sound being listened to`, au.length === (C.clipStreams(probe(src)).some((s) => s.type === 'audio') ? 1 : 0), au.length);
  if (c.mute) ok(`${tag}: no sound when muted`, au.length === 0);
  if (c.res && d.mode === 'exact') ok(`${tag}: ${c.res}p asked → never larger than the source`, v.height <= 180);
  if (c.subs === 'soft') {
    ok(`${tag}: one subtitle track (${ext === 'mp4' ? 'mov_text' : 'ass/subrip'})`, sub.length === 1 && (ext === 'mp4' ? sub[0].codec_name === 'mov_text' : /ass|subrip/.test(sub[0].codec_name)), sub.map((s) => s.codec_name));
    const srt = ff(['-v', 'error', '-i', out, '-map', '0:s:0', '-f', 'srt', '-']).stdout; const cues = C.parseCues(srt, 'srt');
    ok(`${tag}: subtitle lines inside the picture`, cues.length > 0 && cues.every((q) => q.start >= vs.start - 0.1 && q.end <= vs.end + 0.1), cues.map((q) => [q.start, q.end]));
    if (c.b > 5 && c.a < 19.5) ok(`${tag}: the long line is there and cut at the clip's end`, cues.some((q) => /long line/.test(q.text) && Math.abs(q.end - vs.start - Math.min(want, 19.5 - d.from)) < 0.1), cues);
    if (ext === 'mkv' && c.fonts) ok(`${tag}: fonts carried = the used ones (${c.fonts.join(', ') || 'none'})`, att.map((s) => s.tags?.filename).sort().join(',') === [...c.fonts].sort().join(','), att.map((s) => s.tags?.filename));
    if (ext === 'mp4') ok(`${tag}: no fonts in MP4`, att.length === 0);
  } else ok(`${tag}: no subtitle track and no fonts`, sub.length === 0 && att.length === 0, st.map((s) => s.codec_type));
  const size = fs.statSync(out).size; const srcSize = fs.statSync(src).size;
  ok(`${tag}: size sane (${size} B)`, size > 2000 && (d.mode !== 'fast' || size < srcSize * (want / D) * 1.6 + 65536), { size, srcSize });
}

/* ---------- the matrix ---------- */
const CUTS = { mid: [7.3, 12.1], start: [0, 4], end: [13.3, D], short: [8.2, 8.9], keyfar: [5.9, 12] };
function matrix(srcs) {
  const L = []; const add = (s, c) => { if (srcs[s]) L.push({ s, c }); };
  const V = (o) => ({ kind: 'video', mode: 'fast', subs: 'none', ...o }); const O = (o) => V({ target: 'original', box: 'mp4', ...o });
  const [a, b] = CUTS.mid;
  // Every source: fast and exact to share (the default), the original format in MP4 and MKV, sound and GIF; in the middle.
  for (const s of ['mkv-ass', 'mkv-srt', 'mkv-2audio', 'mkv-hevc', 'mkv-hevc10', 'mkv-multi', 'mp4', 'mp4-noaudio', 'webm', 'webm-vp8', 'mov', 'ts']) {
    add(s, V({ id: 'share-fast', a, b })); add(s, V({ id: 'share-exact', mode: 'exact', a, b }));
    add(s, O({ id: 'orig-fast-mp4', a, b })); add(s, O({ id: 'orig-fast-mkv', box: 'mkv', a, b }));
    if (s !== 'mp4-noaudio') add(s, { id: 'audio', kind: 'audio', mode: 'fast', subs: 'none', a, b });
    if (s === 'mp4' || s === 'mkv-ass') add(s, { id: 'gif', kind: 'gif', mode: 'exact', subs: 'none', a, b });
  }
  add('mkv-multi', V({ id: 'share-fast-2nd-sound', audioTrack: 1, a, b })); add('mkv-multi', O({ id: 'orig-mkv-every-sound', box: 'mkv', keepAll: true, a, b }));
  // Where the cut falls.
  for (const s of ['mkv-ass', 'mp4', 'ts']) for (const [k, [x, y]] of Object.entries(CUTS)) if (k !== 'mid') { add(s, V({ id: `fast-${k}`, a: x, b: y })); add(s, V({ id: `exact-${k}`, mode: 'exact', a: x, b: y })); }
  // Subtitles kept as a track (original format) and their fonts (ASS: Alpha by its style, Beta by \fn at 8–9 s).
  add('mkv-ass', O({ id: 'soft-own-mp4', subs: 'soft', from: 'own', a, b }));
  add('mkv-ass', O({ id: 'soft-own-mkv', subs: 'soft', from: 'own', box: 'mkv', a, b, fonts: ['Alpha.ttf', 'Beta.ttf'] }));
  add('mkv-ass', O({ id: 'soft-own-mkv-late', subs: 'soft', from: 'own', box: 'mkv', a: 13, b: 18, fonts: ['Alpha.ttf'] }));
  add('mkv-ass', O({ id: 'soft-own-mkv-exact', subs: 'soft', from: 'own', box: 'mkv', mode: 'exact', a, b, fonts: ['Alpha.ttf', 'Beta.ttf'] }));
  add('mkv-ass', O({ id: 'soft-own-mp4-exact', subs: 'soft', from: 'own', mode: 'exact', a, b }));
  add('mkv-ass', O({ id: 'soft-file-mp4', subs: 'soft', from: 'file', a, b })); add('mkv-ass', O({ id: 'soft-file-mkv', subs: 'soft', from: 'file', box: 'mkv', a, b, fonts: ['Alpha.ttf', 'Beta.ttf'] }));
  add('mkv-ass', O({ id: 'soft-own-mkv-start', subs: 'soft', from: 'own', box: 'mkv', a: 0, b: 4, fonts: ['Alpha.ttf'] }));
  add('mkv-srt', O({ id: 'soft-own-mp4', subs: 'soft', from: 'own', a, b })); add('mkv-srt', O({ id: 'soft-own-mkv', subs: 'soft', from: 'own', box: 'mkv', a, b }));
  // Burnt into the picture (asked with fast: still exact), checked by pixels against the same clip without.
  for (const [s, from] of [['mkv-ass', 'own'], ['mkv-srt', 'own'], ['mp4', 'file'], ['mp4', 'arabic'], ['mkv-hevc10', 'file']]) { add(s, V({ id: `burn-${from}`, subs: 'burn', from, a, b, pixels: true })); add(s, V({ id: `burn-${from}-phone`, subs: 'burn', from, android: true, a, b, pixels: true })); }
  add('mkv-ass', O({ id: 'burn-orig-mkv', subs: 'burn', from: 'own', box: 'mkv', a, b, pixels: true }));
  // Mute, smaller, HEVC, the phone's encoder list (MediaCodec is not here: the next encoder takes over).
  add('mkv-ass', V({ id: 'fast-mute', mute: true, a, b })); add('mkv-2audio', V({ id: 'exact-mute', mode: 'exact', mute: true, a, b }));
  add('mp4', V({ id: 'exact-720', mode: 'exact', res: '720', a, b })); add('mp4', O({ id: 'orig-exact-hevc', mode: 'exact', codec: 'hevc', a, b }));
  add('mp4', V({ id: 'exact-phone', mode: 'exact', android: true, a, b })); add('mkv-hevc', V({ id: 'share-fast-phone', android: true, a, b }));
  add('mp4', O({ id: 'orig-exact-phone-hevc', mode: 'exact', android: true, codec: 'hevc', a, b }));
  return L;
}

/* ---------- streams: a local server with Range, one that has only the start, a file cut short ---------- */
function server(dir) {
  const srv = http.createServer((q, r) => {
    const m = /^\/(full|part)\/(.+)$/.exec(decodeURIComponent(q.url.split('?')[0])); const f = m && path.join(dir, m[2]); if (!f || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
    const size = fs.statSync(f).size; const have = m[1] === 'part' ? Math.floor(size * 0.4) : size; // (part: only the first 40 % has come)
    const rg = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''); let s = rg ? Number(rg[1]) : 0; let e = rg && rg[2] ? Number(rg[2]) : size - 1;
    if (s >= have) { r.writeHead(416, { 'Content-Range': `bytes */${size}` }); r.end(); return; }
    const sendTo = Math.min(e, have - 1);
    r.writeHead(rg ? 206 : 200, { 'Accept-Ranges': 'bytes', 'Content-Length': String(e - s + 1), ...(rg ? { 'Content-Range': `bytes ${s}-${e}/${size}` } : {}), 'Content-Type': 'video/x-matroska' });
    const st = fs.createReadStream(f, { start: s, end: sendTo }); st.pipe(r, { end: false }); st.on('end', () => { if (sendTo < e) r.destroy(); else r.end(); });
  });
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => res(srv)));
}

async function main() {
  const need = process.env.KT_REQUIRE_FFMPEG === '1';
  if (!has('ffmpeg') || !has('ffprobe')) { console.log(need ? 'FAIL ffmpeg and ffprobe are required (KT_REQUIRE_FFMPEG=1)' : 'skipped: no ffmpeg/ffprobe on this machine — the cutter matrix needs both'); process.exit(need ? 1 : 0); }
  const C = await load(); let fails = 0, passes = 0; const lines = [];
  const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); } return c; };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutmatrix-')); const outDir = path.join(dir, 'out'); fs.mkdirSync(outDir);
  try {
    const srcs = makeSources(dir, (m) => console.log(m));
    // The pure rules first.
    ok('mp4Holds: H.264 + AAC yes, VP8 or Vorbis or PCM no, unknown → undefined, a picture subtitle never', C.mp4Holds([{ type: 'video', codec: 'h264' }, { type: 'audio', codec: 'aac' }], 'fast', false) === true && C.mp4Holds([{ type: 'video', codec: 'vp8' }], 'fast', false) === false && C.mp4Holds([{ type: 'video', codec: 'h264' }, { type: 'audio', codec: 'pcm_s16le' }], 'fast', false) === false && C.mp4Holds([{ type: 'video', codec: 'h264' }, { type: 'audio', codec: 'pcm_s16le' }], 'fast', true) === true && C.mp4Holds(undefined, 'fast', false) === undefined && C.mp4Holds([], 'exact', false, true) === false);
    ok('decideClip: keyframe unknown → exact; 2.9 s before a 6 s clip → exact; 1.3 s before → fast from it', C.decideClip({ kind: 'video', mode: 'fast', box: 'mp4', a: 7, b: 12, keyframe: null, mute: false }).mode === 'exact' && C.decideClip({ kind: 'video', mode: 'fast', box: 'mp4', a: 5.9, b: 12, keyframe: 3, mute: false }).why.includes('keyFar') && C.decideClip({ kind: 'video', mode: 'fast', box: 'mp4', a: 7.3, b: 12, keyframe: 6, mute: false }).from === 6);
    ok('clipAss: the long line cut to the clip, lines outside left out', (() => { const t = C.clipAss(ASS, -6, 6.1); return t.includes('Dialogue: 0,0:00:00.00,0:00:06.10,Default,,0,0,0,,long line') && !t.includes('first line') && !t.includes('sign line') && t.includes('[V4+ Styles]'); })());
    ok('flattenCues: overlapping lines never overlap (MP4 shows one sample at a time)', (() => { const f = C.flattenCues([{ start: 0, end: 6, text: 'long' }, { start: 2, end: 3, text: 'beta' }]); return f.length === 3 && f[1].text === 'long\nbeta' && f[2].start === 3 && f[2].end === 6; })());
    ok('assFontsUsed: only the styles and \\fn of the kept lines', C.assFontsUsed(C.clipAss(ASS, -13, 5)).sort().join(',') === 'Alpha Test,Gamma Test' && C.assFontsUsed(C.clipAss(ASS, -6, 6)).sort().join(',') === 'Alpha Test,Beta Test');
    ok('clipVerdict: short (a stream not there yet) and long (a file that says more than plays) refused', C.clipVerdict({ format: { duration: '3' }, streams: [{ codec_type: 'video' }] }, { kind: 'video', len: 12 }).why === 'short' && C.clipVerdict({ format: { duration: '17.2' }, streams: [{ codec_type: 'video' }] }, { kind: 'video', len: 12.7 }).why === 'long' && C.clipVerdict({ format: { duration: '12.7' }, streams: [{ codec_type: 'video' }] }, { kind: 'video', len: 12.7 }).ok && C.clipVerdict(null, { kind: 'video', len: 1 }).why === 'empty');
    // The real runs.
    const only = process.env.KT_ONLY ? new RegExp(process.env.KT_ONLY) : null;
    for (const { s, c } of matrix(srcs)) {
      if (only && !only.test(`${s} ${c.id}`)) continue;
      const res = await drive(C, srcs[s], c, outDir);
      if (!ok(`${path.basename(srcs[s])} ${c.id}: made`, !!res.out, res.why)) { lines.push(`${s} ${c.id}: REFUSED ${res.why}`); continue; }
      const before = fails; checkOut(C, res, c, srcs[s], ok);
      if (c.pixels) {
        // The same clip without the words: the lower third must differ inside a line (8.5 s → 8.5 − from in the clip).
        const plain = await drive(C, srcs[s], { ...c, id: c.id + '-plain', subs: 'none', mode: 'exact' }, outDir); const at = (8.5 - res.decided.from).toFixed(2);
        const x = lowerThird(res.out, at), y = plain.out ? lowerThird(plain.out, (8.5 - plain.decided.from).toFixed(2)) : null;
        let diff = 0; if (x && y && x.length === y.length) for (let i = 0; i < x.length; i++) diff += Math.abs(x[i] - y[i]) > 40 ? 1 : 0;
        ok(`${path.basename(srcs[s])} ${c.id}: the words are in the pixels (${diff} pixels differ in the lower third) and no subtitle track`, diff > 150 && !probe(res.out).streams.some((q) => q.codec_type === 'subtitle'), diff);
        if (plain.out) fs.rmSync(plain.out, { force: true });
      }
      lines.push(`${s.padEnd(12)} ${c.id.padEnd(18)} ${res.decided.mode}/${path.extname(res.out).slice(1)}${res.decided.why.length ? ' (' + res.decided.why.join(',') + ')' : ''} ${fails === before ? 'ok' : 'FAIL'}`);
      fs.rmSync(res.out, { force: true });
    }
    // Fallbacks the planner chose: VP8+Vorbis and PCM to MKV, a far keyframe re-encoded.
    ok('original format: VP8 + Vorbis cut fast to «MP4» → MKV (said why)', lines.some((l) => /^webm-vp8\s+orig-fast-mp4\s+fast\/mkv \(mkvStreams\) ok/.test(l)), lines.filter((l) => l.startsWith('webm-vp8')));
    ok('original format: MOV with PCM sound cut fast to «MP4» → MKV', lines.some((l) => /^mov\s+orig-fast-mp4\s+fast\/mkv \(mkvStreams\) ok/.test(l)));
    ok('keyframe far before a short clip → exact', lines.some((l) => /^mp4\s+fast-keyfar\s+exact\/mp4 \(keyFar\) ok/.test(l)));
    ok('to share, HEVC / 10-bit / VP9 fast → converted to H.264 (said why); H.264 fast → copied', ['mkv-hevc', 'mkv-hevc10', 'webm'].every((k) => !srcs[k] || lines.some((l) => new RegExp(`^${k}\\s+share-fast\\s+exact/mp4 \\(shareConvert\\) ok`).test(l))) && lines.some((l) => /^mkv-multi\s+share-fast\s+fast\/mp4 ok/.test(l)), lines.filter((l) => /share-fast /.test(l)));
    // Streams.
    const srv = await server(dir); const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      for (const [s, kind] of [['mkv-ass', 'full'], ['mkv-nocues', 'full'], ['mp4-frag', 'full'], ['mp4', 'full']]) {
        if (!srcs[s]) continue; const c = { id: `http-${s}`, kind: 'video', mode: 'fast', target: 'original', box: 'mp4', subs: 'none', a: 7.3, b: 12.1 };
        const res = await drive(C, srcs[s], c, outDir, `${base}/${kind}/${path.basename(srcs[s])}`);
        if (ok(`stream ${s}: cut from the network`, !!res.out, res.why)) { const before = fails; checkOut(C, res, c, srcs[s], ok); lines.push(`${('http ' + s).padEnd(31)} ${res.decided.mode}/${path.extname(res.out).slice(1)} ${fails === before ? 'ok' : 'FAIL'}`); fs.rmSync(res.out, { force: true }); }
        else lines.push(`http ${s}: REFUSED ${res.why}`);
      }
      // Only the first 40 % has come: a range inside it is cut; one past it gives no file and a reason.
      for (const [id, a, b, want] of [['part-inside', 1, 5, true], ['part-past', 13, 18, false]]) for (const mode of ['fast', 'exact']) {
        const c = { id: `${id}-${mode}`, kind: 'video', mode, box: 'mp4', subs: 'none', a, b };
        const res = await drive(C, srcs['mkv-ass'], c, outDir, `${base}/part/${path.basename(srcs['mkv-ass'])}`);
        const left = fs.readdirSync(outDir).filter((f) => f.startsWith(`mkv-ass-${c.id}.`) && !f.endsWith('.tmp'));
        if (want) { if (ok(`stream, part there (${a}–${b} s, ${mode}): cut`, !!res.out, res.why)) { checkOut(C, res, c, srcs['mkv-ass'], ok); fs.rmSync(res.out, { force: true }); } }
        else ok(`stream, part not there (${a}–${b} s, ${mode}): no file left, a reason`, !res.out && left.length === 0 && !!res.why, { why: res.why, left });
        lines.push(`http part ${c.id.padEnd(22)} ${res.out ? 'made' : 'refused: ' + res.why}`);
      }
    } finally { srv.close(); }
    // A file cut short on disk (pieces not there yet): past its end → no file, a reason.
    const cut = path.join(dir, 'short.mkv'); fs.writeFileSync(cut, fs.readFileSync(srcs['mkv-ass']).subarray(0, Math.floor(fs.statSync(srcs['mkv-ass']).size * 0.4)));
    for (const mode of ['fast', 'exact']) {
      const c = { id: `truncated-${mode}`, kind: 'video', mode, box: 'mp4', subs: 'none', a: 13, b: 18 }; const res = await drive(C, cut, c, outDir);
      const left = fs.readdirSync(outDir).filter((f) => f.startsWith(`short-${c.id}.`) && !f.endsWith('.tmp'));
      ok(`file cut short, range past its end (${mode}): no file left, a reason`, !res.out && left.length === 0 && !!res.why, { why: res.why, left });
      lines.push(`truncated ${mode.padEnd(28)} ${res.out ? 'made' : 'refused: ' + res.why}`);
    }
  } finally { if (!process.env.KT_KEEP) fs.rmSync(dir, { recursive: true, force: true }); }
  if (process.env.KT_TABLE) console.log(lines.join('\n'));
  console.log(`${passes} passed, ${fails} failed`);
  if (fails) process.exit(1); console.log('all passed');
}
module.exports = { load, drive, checkOut, probe, spans, matrix, makeSources, lowerThird };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
