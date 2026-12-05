// node tests/cliplogic.cjs: the Capture editor's pure rules, no browser — the segments (the player's A|B: A, A again
// moving the start, B making a segment, B before A doing nothing; snapping to cuts and subtitle lines; edges dragged,
// a segment moved, split, deleted, renamed; the per-file store), and the clip planner's page-side twin
// (src/capture/clipPlan.ts) against the table it shares with the PC shell's Rust planner
// (tests/data/burnplan-cases.txt, run there by `rustc --test burnplan.rs`): shapes, sizes never up, encoders (the
// hardware ones the pack reports first), stream copy only when nothing changes, soft subtitles (MP4: text only),
// burned-in ones through `ass=…:shaping=complex` at the file's own times, the Arabic fallback given to Arabic text
// only. With this machine's ffmpeg (KT_REQUIRE_FFMPEG=1 makes it required): a made-up clip and a made-up subtitle line
// burned into an MP4 cut from the middle — the line shows in its own second only —, a GIF and a stream copy.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); } };
const src = path.join(__dirname, '..', 'src/capture');
const entry = ['segments', 'clipPlan'].map((m) => `export * from ${JSON.stringify(path.join(src, m))};`).join('\n');
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const C = m.exports;

/* ---------- A|B ---------- */
let st = { pending: null }; let segs = [];
let r = C.pressB(st, 5, segs, 100); ok('B before A: nothing', r.added === null && r.segs.length === 0);
st = C.pressA(st, 10); ok('A sets the start', st.pending === 10);
st = C.pressA(st, 12); ok('A again before B moves the start', st.pending === 12);
r = C.pressB(st, 12.05, segs, 100); ok('B too close to A: nothing (the start kept)', r.added === null && r.state.pending === 12);
r = C.pressB(st, 20, segs, 100); ok('B after A: a segment 12–20, A cleared', r.added && r.added.a === 12 && r.added.b === 20 && r.state.pending === null && r.segs.length === 1 && r.added.from === 'ab');
segs = r.segs; st = r.state;
st = C.pressA(st, 2); r = C.pressB(st, 6, segs, 100); segs = r.segs;
ok('several segments, kept in time order', segs.length === 2 && segs[0].a === 2 && segs[1].a === 12);
st = C.pressA({ pending: null }, 95); r = C.pressB(st, 140, segs, 100); ok('B past the end: held at the end', r.added.b === 100);
r = C.pressToggle({ pending: null }, 3, [], 50); ok('one-key marker: A first', r.state.pending === 3 && !r.added);
r = C.pressToggle(r.state, 8, [], 50); ok('one-key marker: then B', r.added && r.added.b === 8);

/* ---------- snapping, edges, moves, split ---------- */
const tg = C.snapTargets([3, 9, 15], [{ start: 4.5, end: 6.25 }, { start: 9.0005, end: 11 }]);
ok('snap targets: cuts and line edges, sorted, each once', JSON.stringify(tg) === JSON.stringify([3, 4.5, 6.25, 9, 11, 15]), tg);
ok('snap: within tolerance moves onto the nearest', C.snap(6.2, tg, 0.1) === 6.25 && C.snap(8.95, tg, 0.1) === 9);
ok('snap: outside tolerance stays', C.snap(7.5, tg, 0.2) === 7.5);
ok('snap: no tolerance, no snap', C.snap(8.99, tg, 0) === 8.99);
const s0 = { id: 'x', a: 4, b: 10 };
let e = C.setEdge(s0, 'a', 4.48, 60, tg, 0.1); ok('edge A snaps to a line start', e.a === 4.5 && e.b === 10);
e = C.setEdge(s0, 'b', 3, 60); ok('edge B never before A + the minimum', Math.abs(e.b - (4 + C.MIN_LEN)) < 1e-9);
e = C.setEdge(s0, 'a', 12, 60); ok('edge A never past B − the minimum', Math.abs(e.a - (10 - C.MIN_LEN)) < 1e-9);
e = C.setEdge(s0, 'b', 99, 60); ok('edge held inside the video', e.b === 60);
let mv = C.moveSeg(s0, 4.95, 60, tg, 0.1); ok('move keeps the length; its start snaps to a cut', mv.a === 9 && mv.b === 15, mv);
mv = C.moveSeg(s0, 100, 60); ok('move held inside the video', mv.b === 60 && mv.a === 54);
mv = C.moveSeg(s0, -100, 60); ok('move held at 0', mv.a === 0 && mv.b === 6);
let sp = C.splitSeg({ ...s0, name: 'Fight' }, 7); ok('split at the playhead: two, the second named after the first', sp.length === 2 && sp[0].b === 7 && sp[1].a === 7 && sp[1].b === 10 && sp[1].id !== sp[0].id && sp[1].name === 'Fight 2');
ok('split outside or at an edge: unchanged', C.splitSeg(s0, 11).length === 1 && C.splitSeg(s0, 4.05).length === 1);
let list = [{ id: 'a', a: 1, b: 2 }, { id: 'b', a: 5, b: 9 }];
list = C.replaceSeg(list, 'b', C.splitSeg(list[1], 6)); ok('replace with the split pair, in order', list.length === 3 && list.map((x) => x.a).join() === '1,5,6');
list = C.deleteSeg(list, 'a'); ok('delete', list.length === 2 && !list.some((x) => x.id === 'a'));
list = C.renameSeg(list, list[0].id, '  Opening line  '); ok('rename (trimmed)', list[0].name === 'Opening line');
list = C.renameSeg(list, list[0].id, '   '); ok('rename to nothing: the default name again', list[0].name === undefined);
ok('segment under a time', C.segAt([{ id: 'p', a: 1, b: 4 }, { id: 'q', a: 3, b: 8 }], 3.5).id === 'q' && C.segAt([{ id: 'p', a: 1, b: 4 }], 5) === undefined);
ok('previous / next cut', C.neighbourCut([3, 9, 15], 9, 1) === 15 && C.neighbourCut([3, 9, 15], 9, -1) === 3 && C.neighbourCut([3, 9], 20, 1) === null);
ok('times: m:ss.cc and hours', C.segTime(65.5) === '1:05.50' && C.segTime(3725.25) === '1:02:05.25' && C.frameOf(2, 23.976) === 48);

/* ---------- the store ---------- */
let store = C.emptySegs(); store = C.putSegs(store, '/v/a.mkv', [{ id: '2', a: 5, b: 6 }, { id: '1', a: 1, b: 2 }], 1);
store = C.putSegs(store, '/v/b.mkv', [{ id: '3', a: 1, b: 3 }], 2);
ok('per file, the newest first, each sorted', store.files[0].key === '/v/b.mkv' && C.segsOf(store, '/v/a.mkv').map((x) => x.id).join() === '1,2');
store = C.putSegs(store, '/v/b.mkv', [], 3); ok('a file left with none is let go', store.files.length === 1);
const back = C.parseSegs(JSON.stringify(store)); ok('read back the same', JSON.stringify(back) === JSON.stringify(store));
ok('broken storage: empty, no throw', C.parseSegs('{oops').files.length === 0 && C.parseSegs(JSON.stringify({ v: 1, files: [{ key: 'k', segs: [{ a: 'x', b: 2 }, { id: 'ok', a: 1, b: 3 }] }] })).files[0].segs.length === 1);
ok('the key of a file: its path, an address without its query', C.segKey('http://127.0.0.1:9/f.mkv?tok=1#t') === 'http://127.0.0.1:9/f.mkv' && C.segKey('C:\\v\\a.mkv') === 'C:\\v\\a.mkv');

/* ---------- the planner: the table shared with the Rust twin ---------- */
const lines = fs.readFileSync(path.join(__dirname, 'data/burnplan-cases.txt'), 'utf8').split('\n');
const cases = []; let cur = null;
for (const l of lines) {
  if (!l || l.startsWith('#')) continue; const [k, a, b = ''] = (() => { const i = l.indexOf('\t'); const j = l.indexOf('\t', i + 1); return j < 0 ? [l.slice(0, i), l.slice(i + 1)] : [l.slice(0, i), l.slice(i + 1, j), l.slice(j + 1)]; })();
  if (k === 'case' || k === 'asscase' || k === 'framescase') { cur = { kind: k, name: a, q: {}, available: null, phone: false, want: [], ins: [], have: [], wants: [], size: null }; cases.push(cur); }
  else if (k === 'size') cur.size = [Number(a), Number(b)];
  else if (k === 'set') { if (a === 'available') cur.available = b ? b.split(',') : []; else if (a === 'phone') cur.phone = b === 'true'; else cur.q[a] = ['a', 'b', 'cropPos', 'srcW', 'srcH', 'softTrack', 'gifFps', 'gifWidth'].includes(a) ? Number(b) : ['mute', 'copy', 'softText'].includes(a) ? b === 'true' : b; }
  else if (k === 'enc') cur.want.push([a, []]); else if (k === 'arg') cur.want[cur.want.length - 1][1].push(a);
  else if (k === 'have') cur.have.push(a); else if (k === 'in') cur.ins.push(a); else if (k === 'want') cur.wants.push(a);
}
ok('the shared table: at least 13 cases, 2 ASS cases and 4 GIF frames cases', cases.filter((c) => c.kind === 'case').length >= 13 && cases.filter((c) => c.kind === 'asscase').length >= 2 && cases.filter((c) => c.kind === 'framescase').length >= 4);
for (const c of cases) {
  if (c.kind === 'asscase') { const got = C.assDefaultFont(c.ins.join('\n'), c.have).ass; ok(`shared ASS case: ${c.name}`, got === c.wants.join('\n'), got); continue; }
  if (c.kind === 'framescase') { const sz = C.gifFrameSize(c.q); const got = C.gifFramesArgs(c.q, c.q.out); ok(`shared GIF frames case: ${c.name}`, JSON.stringify(sz) === JSON.stringify(c.size) && JSON.stringify(got) === JSON.stringify(c.want[0][1]), { sz, got }); continue; }
  const got = C.clipAttempts(c.q, c.available, c.phone); ok(`shared case: ${c.name}`, JSON.stringify(got) === JSON.stringify(c.want), { got: got.map((x) => x[0]), want: c.want.map((x) => x[0]) });
}
const find = (name) => cases.find((c) => c.name === name);
const burnCase = C.clipAttempts(find('mp4 burned in, Windows paths, 9:16, 720, best').q, null, false)[0][1];
const vf = burnCase[burnCase.indexOf('-vf') + 1];
ok('burn: setpts to the file\'s time, ass= with complex shaping and the fonts dir, back to 0, then the shape (608 wide: no 720 scale, never up)', /^setpts=PTS\+10\.000\/TB,ass='C\\:\/Temp\/kt-burn-x\/clip\.ass':fontsdir='C\\:\/Temp\/kt-burn-x\/fonts\\, it\\'s':shaping=complex,setpts=PTS-STARTPTS,crop=608:1080:656:0,format=yuv420p$/.test(vf), vf);
ok('never subtitles= (simple shaping) in a burn', !JSON.stringify(cases).includes('subtitles='));
const phone = C.clipAttempts(find('phone: software only').q, find('phone: software only').available, true);
ok('a phone: software encoders only, even when the pack lists hardware ones', phone.map((x) => x[0]).join() === 'libx264,mpeg4');
ok('hardware first on a computer, then x264, then MPEG-4', C.encoderOrder(['libx264', 'h264_qsv', 'h264_nvenc'], false).join() === 'h264_nvenc,h264_qsv,libx264,mpeg4');
ok('ffmpeg -encoders read', C.parseEncoders(' V..... = Video\n ------\n V....D libx264  x\n A....D aac  y\n V....D h264_nvenc  z\n').join() === 'libx264,h264_nvenc');

/* ---------- shapes, sizes, copy, soft subtitles, estimates ---------- */
ok('9:16 from 1920×1080, middle', JSON.stringify(C.cropBox('9:16', 0.5, 1920, 1080)) === '[608,1080,656,0]');
ok('4:5 from 1920×1080, right', JSON.stringify(C.cropBox('4:5', 1, 1920, 1080)) === '[864,1080,1056,0]');
ok('16:9 from 1440×1080 (4:3), top', JSON.stringify(C.cropBox('16:9', 0, 1440, 1080)) === '[1440,810,0,0]');
ok('a shape the picture already has: no crop', C.cropBox('16:9', 0.5, 1920, 1080) === null && C.cropBox('16:9', 0.5, 1280, 720) === null);
ok('never upscaled', C.scaleFilter('1080', 1280, 720) === '' && C.scaleFilter('480', 1280, 720) === 'scale=-2:480:flags=lanczos' && C.scaleFilter('720', 608, 1080) === '' && C.scaleFilter('480', 608, 1080) === 'scale=480:-2:flags=lanczos' && JSON.stringify(C.outSize({ shape: '9:16', cropPos: 0.5, srcW: 1920, srcH: 1080, res: '480' })) === '[480,852]');
const base = { output: 'mp4', shape: 'original', cropPos: 0.5, srcW: 1920, srcH: 1080, res: 'keep', subs: 'none' };
ok('copy when nothing changes', C.canCopy(base) && C.canCopy({ ...base, res: '1080' }));
ok('no copy with a shape, a smaller size, a burn, a GIF', !C.canCopy({ ...base, shape: '1:1' }) && !C.canCopy({ ...base, res: '720' }) && !C.canCopy({ ...base, subs: 'burn' }) && !C.canCopy({ ...base, output: 'gif' }));
ok('soft in MP4: text only (mov_text); a picture subtitle needs MKV', C.softProblem('mp4', false) === 'picture-mp4' && C.softProblem('mp4', true) === '' && C.softProblem('mkv', false) === '' && C.softProblem('gif', true) === 'gif');
const est = (x) => C.estimateClip({ a: 0, b: 10, output: 'mp4', shape: 'original', cropPos: 0.5, srcW: 1920, srcH: 1080, res: 'keep', quality: 'balanced', mute: false, copy: false, gifFps: 12, gifWidth: 480, ...x }, 24);
ok('estimates: smaller < balanced < best; 480p < keep; muted < with sound', est({ quality: 'small' }) < est({}) && est({}) < est({ quality: 'best' }) && est({ res: '480' }) < est({}) && est({ mute: true }) < est({}));
ok('estimate of a copy: the file\'s own rate', C.estimateClip({ a: 0, b: 10, output: 'mp4', shape: 'original', cropPos: 0.5, srcW: 1920, srcH: 1080, res: 'keep', quality: 'balanced', mute: false, copy: true, gifFps: 12, gifWidth: 480 }, 24, 8_000_000) === 10_000_000);
ok('concat list quotes paths', C.concatList(["/t/it's a.mp4", 'C:\\x\\b.mp4']) === "file '/t/it'\\''s a.mp4'\nfile 'C:/x/b.mp4'\n");

/* ---------- with this machine's ffmpeg ---------- */
let ff = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ff = false; }
if (!ff) { if (process.env.KT_REQUIRE_FFMPEG) ok('ffmpeg is required here (KT_REQUIRE_FFMPEG)', false); else console.log('ffmpeg not available - the real runs skipped'); }
else {
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-cliplogic-'));
  try {
    const clip = path.join(D, 'made-up.mkv');
    // Ten seconds of a grey test picture at 25 fps with a tone, keyframes every second.
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x303030:s=320x180:r=25:d=10', '-f', 'lavfi', '-i', 'sine=f=440:d=10', '-c:v', 'libx264', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
    // A made-up line from 5.0 to 6.0 s: a large white block (█ in a big size), bottom centre.
    const ass = path.join(D, 'line.ass'); fs.mkdirSync(path.join(D, 'fonts'));
    fs.writeFileSync(ass, '[Script Info]\nScriptType: v4.00+\nPlayResX: 320\nPlayResY: 180\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Sans,60,&H00FFFFFF,&H000000FF,&H00FFFFFF,&H00FFFFFF,0,0,0,0,100,100,0,0,3,20,0,5,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,XX\n');
    const q = { input: clip, out: path.join(D, 'burn.mp4'), a: 4, b: 7, output: 'mp4', shape: 'original', cropPos: 0.5, srcW: 320, srcH: 180, res: 'keep', quality: 'small', mute: false, subs: 'burn', ass, fontsDir: path.join(D, 'fonts'), copy: false, gifFps: 10, gifWidth: 160 };
    const run = (args) => execFileSync('ffmpeg', args.filter((x) => x !== '-progress' && x !== 'pipe:1' && x !== '-nostats').concat([]), { stdio: ['ignore', 'ignore', 'pipe'] });
    run(C.clipArgsFor(q, 'libx264'));
    const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', q.out]).toString());
    ok('burned-in MP4 made, three seconds long', Math.abs(dur - 3) < 0.15, dur);
    const mean = (at) => { const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', q.out, '-frames:v', '1', '-vf', 'scale=32:18,format=gray', '-f', 'rawvideo', '-']); return raw.reduce((s, x) => s + x, 0) / raw.length; };
    const before = mean(0.5), during = mean(1.5), after = mean(2.6);
    ok('the line shows in its own second only (the file\'s 5–6 s = the clip\'s 1–2 s)', during > before + 15 && during > after + 15, { before, during, after });
    // GIF: shaped 1:1, the same planner.
    const g = { ...q, out: path.join(D, 'a.gif'), output: 'gif', subs: 'none', shape: '1:1', b: 6 };
    run(C.clipArgsFor(g, '')); const gd = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', g.out]).toString().trim();
    ok('GIF made, square, at its width', gd === '160,160', gd);
    // Stream copy from a keyframe: no re-encode (same codec, about the same length).
    const c = { ...q, out: path.join(D, 'copy.mkv'), output: 'mkv', subs: 'none', copy: true, a: 2, b: 5 };
    run(C.clipArgsFor(c, '')); const cd = Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', c.out]).toString());
    // (Begun on the 2 s keyframe — not the one before it — and ended at 5 s: about 75 frames at 25 fps.)
    ok('stream copy from a keyframe (2 s, B-frames): three seconds of frames, the audio kept', cd >= 74 && cd <= 79 && execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', c.out]).toString().includes('audio'), cd);
  } finally { fs.rmSync(D, { recursive: true, force: true }); }
}
console.log(fails ? `${fails} failed, ${passes} passed` : `all ${passes} passed`);
process.exit(fails ? 1 : 0);
