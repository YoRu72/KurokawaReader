// node tests/clipargs.cjs: the clip sheet's ffmpeg argument lists (src/player/clipArgs.ts, pure — no ffmpeg run; the
// real runs are tests/cutmatrix.cjs). The default result «works everywhere»: MP4, one picture and the sound listened to,
// no subtitle stream, no chapters, no source tags, the clip's length; burnt subtitles always the ass= filter on every
// encoder with no subtitle stream; the original format in MP4 (HEVC tagged hvc1) or MKV, a kept subtitle the clip's own
// file, only the used fonts; a fast copy begun on the output side at the keyframe; the encoders tried in turn on a
// phone; the filter path escaping for Windows drives and Arabic folders; subtitles made of pictures known; a plain
// subtitle turned into ASS in the player's look.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/player/clipArgs.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports = {}); const C = m.exports;
const H264 = [{ index: 0, type: 'video', codec: 'h264', profile: 'High', pixFmt: 'yuv420p', level: 40, width: 1920, height: 1080 }, { index: 1, type: 'audio', codec: 'aac', profile: 'LC', channels: 2 }, { index: 2, type: 'audio', codec: 'eac3', channels: 6 }, { index: 3, type: 'subtitle', codec: 'ass' }, { index: 4, type: 'attachment', codec: 'ttf', filename: 'A.ttf' }];
const HEVC = [{ index: 0, type: 'video', codec: 'hevc', pixFmt: 'yuv420p10le', width: 1920, height: 1080 }, { index: 1, type: 'audio', codec: 'aac', profile: 'LC', channels: 2 }];
const base = { input: '/sdcard/Download/Film.mkv', a: 10, b: 20, from: 9, out: '/sdcard/Movies/clip.mp4', kind: 'video', mode: 'fast', subs: 'none', mute: false, res: '', codec: 'h264', quality: 23, gifWidth: 480, gifFps: 12, android: true, streams: H264 };
const run = (x) => C.clipArgs({ ...base, ...x });
const has = (a, ...seq) => { for (let i = 0; i + seq.length <= a.length; i++) if (seq.every((s, j) => a[i + j] === s)) return true; return false; };
const no = (a, x) => !a.includes(x);

// The default: works everywhere.
let r = run({}); let a = r[0];
ok('share, fast: one attempt, picture copied, the sound listened to copied (AAC-LC stereo)', r.length === 1 && has(a, '-map', '0:V:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'copy'), a);
ok('share, fast: read from 5 s before the keyframe, begun at it on the output side; the clip\'s length', has(a, '-ss', '00:00:04.000', '-to', '00:00:20.000', '-i', base.input) && has(a, '-ss', '4.998', '-t', '11.000'), a);
ok('share: no subtitle stream, no data, no tags, no chapters, faststart, .mp4', has(a, '-sn') && has(a, '-dn') && has(a, '-map_metadata', '-1', '-map_chapters', '-1') && has(a, '-movflags', '+faststart') && a[a.length - 1] === '/sdcard/Movies/clip.mp4' && no(a, '-attach') && !a.some((x) => /^0:s|^0:t|^0$/.test(x)), a);
r = run({ audioTrack: 1 }); ok('share: the second sound track (E-AC3 5.1) → AAC stereo 48 kHz', has(r[0], '-map', '0:a:1?') && has(r[0], '-c:a', 'aac', '-ac', '2', '-ar', '48000'), r[0]);
ok('share: H.264 8-bit ≤ 1080p plays everywhere; HEVC 10-bit, 4:4:4, level 5.1, 4K do not', C.shareVideoOk(H264[0]) && !C.shareVideoOk(HEVC[0]) && !C.shareVideoOk({ ...H264[0], pixFmt: 'yuv444p' }) && !C.shareVideoOk({ ...H264[0], level: 51 }) && !C.shareVideoOk({ ...H264[0], height: 2160 }));
let dd = C.decideClip({ kind: 'video', mode: 'fast', box: 'mp4', a: 10, b: 20, keyframe: 9, streams: HEVC, mute: false });
ok('share, HEVC asked fast → converted (exact), said why', dd.mode === 'exact' && dd.why.includes('shareConvert') && dd.box === 'mp4', dd);
r = run({ mode: 'exact', from: 10, streams: HEVC });
ok('share, exact on a phone: MediaCodec H.264, then x264 (High 4.1), then MPEG-4; at most 1080 lines, square pixels; sound AAC stereo', r.length === 3 && r[0].includes('h264_mediacodec') && has(r[1], '-c:v', 'libx264') && has(r[1], '-profile:v', 'high', '-level:v', '4.1') && r[2].includes('mpeg4') && r.every((x) => x[x.indexOf('-vf') + 1].startsWith("scale=-2:'min(1080,ih)',setsar=1") && has(x, '-c:a', 'aac', '-ac', '2') && no(x, '-tag:v')), r.map((x) => x[x.indexOf('-vf') + 1]));
ok('exact: seeked exactly at A, no output-side start', has(r[0], '-ss', '00:00:10.000', '-to', '00:00:20.000', '-i', base.input) && r[0].filter((x) => x === '-ss').length === 1);
// Burnt: always pixels — every encoder keeps the ass filter, no subtitle stream (the owner's «soft sub, no hardsub»).
r = run({ mode: 'exact', from: 10, subs: 'burn', burnFilter: "ass='/c/clip.ass':fontsdir='/c/fonts':shaping=complex" });
ok('burn: the ass filter (complex shaping) on every encoder, no subtitle stream mapped', r.length === 3 && r.every((x) => x[x.indexOf('-vf') + 1].includes("ass='/c/clip.ass':fontsdir='/c/fonts':shaping=complex,format=") && has(x, '-sn') && !x.some((y) => /^0:s/.test(y)) && no(x, '-c:s')), r.map((x) => x[x.indexOf('-vf') + 1]));
dd = C.decideClip({ kind: 'video', mode: 'exact', box: 'mp4', a: 10, b: 20, keyframe: null, streams: H264, mute: false });
ok('fast with nothing to burn never carries the file\'s subtitle track or fonts (was: -map 0 -c copy)', !run({})[0].some((x) => x === '0' || /^0:s|^0:t/.test(x)));
// Original format.
r = run({ target: 'original', streams: HEVC, out: '/x/clip.mp4' }); a = r[0];
ok('original, fast, HEVC in MP4: copied, tagged hvc1', r.length === 1 && has(a, '-c:v', 'copy') && has(a, '-tag:v', 'hvc1') && a[a.length - 1] === '/x/clip.mp4', a);
r = run({ target: 'original', streams: undefined }); ok('original, fast, streams unknown: MP4 then the same copy to MKV', r.length === 2 && r[0][r[0].length - 1].endsWith('.mp4') && r[1][r[1].length - 1].endsWith('.mkv'));
dd = C.decideClip({ kind: 'video', mode: 'fast', box: 'mp4', a: 10, b: 20, keyframe: 9, streams: [{ type: 'video', codec: 'vp8' }, { type: 'audio', codec: 'vorbis' }], mute: false, target: 'original' });
ok('original: VP8/Vorbis → MKV, said why', dd.box === 'mkv' && dd.why.includes('mkvStreams'), dd);
r = run({ target: 'original', keepAll: true, box: 'mkv' }); ok('original, every sound track', has(r[0], '-map', '0:a?'));
r = run({ target: 'original', box: 'mkv', subs: 'soft', softFile: '/c/clip-track.ass', softTitle: 'Arabic', softLang: 'ara', keepFonts: [4], attach: [{ path: '/c/fonts/Amiri.ttf', mime: 'application/x-truetype-font' }] }); a = r[0];
ok('soft MKV, fast: the clip\'s own file (moved with the output-side start), the used font of the video\'s and the app\'s', has(a, '-itsoffset', '5.000', '-i', '/c/clip-track.ass') && has(a, '-map', '1:0', '-map', '0:4') && has(a, '-c:s', 'copy') && has(a, '-metadata:s:t:0', 'filename=A.ttf') && has(a, '-attach', '/c/fonts/Amiri.ttf', '-metadata:s:t:1', 'mimetype=application/x-truetype-font') && a[a.length - 1].endsWith('.mkv'), a);
ok('soft MKV: title, language, default, the clip\'s length', has(a, '-metadata:s:s:0', 'title=Arabic') && has(a, '-metadata:s:s:0', 'language=ara') && has(a, '-disposition:s:0', 'default') && has(a, '-t', '11.000'));
r = run({ target: 'original', subs: 'soft', softFile: '/c/clip-track-mov.mp4' }); a = r[0];
ok('soft MP4: its text track made first (subMovArgs), then copied; no fonts; MP4 only', r.length === 1 && has(a, '-map', '1:0') && has(a, '-c:s', 'copy') && no(a, '-attach') && !a.some((x) => /^0:\d/.test(x)) && C.subMovArgs('/c/t.srt', '/c/t.mp4').join(' ').includes('-c:s mov_text -f mp4 /c/t.mp4'), a);
r = run({ target: 'original', subs: 'soft', softTrack: 1 }); ok('a subtitle of pictures: its own track copied, MKV only', has(r[0], '-map', '0:s:1') && r[0][r[0].length - 1].endsWith('.mkv'));
r = run({ target: 'original', mode: 'exact', codec: 'hevc', from: 10 }); ok('original, exact, HEVC: only the HEVC encoder\'s output tagged hvc1', has(r[0], '-tag:v', 'hvc1') && no(r[1], '-tag:v') && no(r[2], '-tag:v'));
r = run({ target: 'original', mode: 'exact', from: 10, res: '720', android: false }); ok('smaller: never larger than the source', r[0][r[0].indexOf('-vf') + 1].startsWith("scale=-2:'min(720,ih)'"));
// Kinds and containers.
ok('extension: sound M4A, GIF, else the container', C.clipOutExt('audio', 'mkv') === 'm4a' && C.clipOutExt('gif') === 'gif' && C.clipOutExt('video') === 'mp4' && C.clipOutExt('video', 'mkv') === 'mkv');
r = run({ kind: 'audio', audioTrack: 1 }); ok('sound: the track listened to, AAC stereo, no tags or chapters', has(r[0], '-map', '0:a:1') && has(r[0], '-ac', '2') && has(r[0], '-map_metadata', '-1'));
ok('subtitles made of pictures known (MKV only)', C.pictureSub('hdmv_pgs_subtitle') && C.pictureSub('dvd_subtitle') && !C.pictureSub('ass') && !C.pictureSub('subrip') && !C.pictureSub(undefined));
// A network source: reconnects, gives up after two minutes with no data.
r = run({ input: 'http://127.0.0.1:8080/stream/1' }); ok('stream: reconnect and a read timeout', has(r[0], '-reconnect', '1') && has(r[0], '-rw_timeout', '120000000'));
// The filter path: a Windows drive, spaces, an Arabic folder, quotes and brackets.
ok('filter path: C:\\ → C\\:/, quotes, brackets, commas escaped; Arabic kept', C.escFilterPath("C:\\Users\\وسام\\My Clips [1]\\it's,a;b.ass") === "C\\:/Users/وسام/My Clips \\[1\\]/it\\'s\\,a\\;b.ass" && C.escFilterPath('/data/user/0/app/cache/clip/clip.ass') === '/data/user/0/app/cache/clip/clip.ass', C.escFilterPath("C:\\Users\\وسام\\My Clips [1]\\it's,a;b.ass"));
// The keyframe from framecrc: showing and decoding time, the file's start time taken off.
const crc = '#tb 0: 1/1000\n0, 2900, 3000, 33, 100, 0x1, F=0x1\n0, 5900, 6000, 33, 100, 0x2, F=0x1\n0, 5933, 6100, 33, 100, 0x3, F=0x0\n';
ok('keyframe: 6.0 s (decoded at 5.9) before 7.3; with a 1.4 s start, 4.6', JSON.stringify(C.keyframeAt(crc, 7.3)) === '{"pts":6,"dts":5.9}' && Math.abs(C.keyframeFromCrc(crc, 7.3, 1.4) - 4.6) < 1e-9);
// A plain subtitle in the player's look
const ass = C.cuesToStyledAss([{ start: 1, end: 2.5, text: 'Hello <i>there</i>\nfriend' }, { start: 3, end: 4, text: 'Top', top: true }], { font: 'Inter', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: true, italic: false, pos: 100, background: 'none' }, 720);
ok('styled ASS: the font and size (the page\'s em in Inter\'s ASS units), bold, the lines with their breaks and italics', /Style: Default,Inter,59.7,&H00FFFFFF&,/.test(ass) && /,-1,0,0,0,100,100/.test(ass) && ass.includes('Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,Hello {\\i1}there{\\i0}\\Nfriend') && ass.includes(',Top,,0,0,0,,Top'), ass);
ok('shifted cues: those before the clip left out', C.shiftCues([{ start: 1, end: 2, text: 'a' }, { start: 12, end: 14, text: 'b' }], -10).length === 1);
if (fails) { console.log(`${fails} failed`); process.exit(1); } console.log('all passed');
