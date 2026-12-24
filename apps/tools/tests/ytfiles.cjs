// node tests/ytfiles.cjs [path of another ytdlp.cjs]: what a video leaves on the disk (desktop/ytdlp.cjs; the shipped
// shells' own copies of these rules are tested in kt-core's videofiles.rs and tests/native/VideoT.java). No yt-dlp, no network:
// - a video of a list is known by its path inside the download folder, so it opens and is deleted there;
// - deleting it takes its own files only: not «Talk 10» beside «Talk 1», not another download's;
// - a subtitle's or a stream's name never becomes the video's.
const Module = require('node:module'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const { EventEmitter } = require('node:events');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktyf-')); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const spawned = [];
const cp = { execFile: (bin, args, opts, cb) => { if (typeof opts === 'function') cb = opts; cb(null, args[0] === '--version' ? '2026.12.12\n' : '{}'); },
  spawn: (bin, args) => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => setTimeout(() => p.emit('close', null), 1); spawned.push({ args, p }); return p; } };
const load = Module._load; Module._load = function (req, ...rest) { if (req === 'electron') return { app: { getPath: () => tmp }, net: { fetch: async () => { throw new Error('offline'); } } }; if (req === 'node:child_process') return cp; return load.call(this, req, ...rest); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const Y = require(process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'desktop', 'ytdlp.cjs')); fs.mkdirSync(path.join(tmp, 'bin'), { recursive: true }); fs.writeFileSync(Y.binPath(), 'x');
  const dir = path.join(tmp, 'D'); const at = (n) => path.join(dir, n); const put = (...ns) => { for (const n of ns) { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), 'x'); } }; const there = (n) => fs.existsSync(at(n));
  const jobs = new Y.VideoJobs(() => {}); const args = ['-f', '137+140', '-o', 'x.%(ext)s'];
  /** One download as yt-dlp tells it: a subtitle, the picture, the sound, the join. */
  const run = async (n, folder, stem) => {
    const t = await jobs.add({ url: `https://www.youtube.com/watch?v=${n}`, dir, title: stem, args }); await sleep(20); const { p } = spawned[spawned.length - 1]; const f = (x) => at(path.join(folder, `${stem}.${x}`)); const kt = (x, a, b) => `KT|${a}|${b}|NA|NA|NA|NA|NA|${f(x)}\n`; const named = [];
    const say = (s) => { p.stdout.emit('data', s); if (t.files[0]) named.push(t.files[0].path); };
    say(`[download] Destination: ${f('en.vtt')}\n${kt('en.vtt', 10, 900)}`); say(`[download] Destination: ${f('f137-drc.mp4')}\n${kt('f137-drc.mp4', 50, 100)}`); say(`[download] Destination: ${f('f140.m4a')}\n${kt('f140.m4a', 20, 20)}`); say(`[Merger] Merging formats into "${f('mp4')}"\n`);
    p.emit('close', 0); await sleep(10); return { t, named };
  };
  put('A list/01 - Talk 1.mp4', 'A list/01 - Talk 1.en.vtt', 'A list/01 - Talk 1.jpg', 'A list/01 - Talk 10.mp4', 'A list/01 - Talk 1 - extended.mkv', 'A list/01 - Talk 1.txt');
  const a = await run('a', 'A list', '01 - Talk 1');
  ok('a video in its list\'s folder is known by its place there', a.t.files[0].path.replace(/\\/g, '/') === 'A list/01 - Talk 1.mp4' && jobs.fileOf(a.t.id) === at('A list/01 - Talk 1.mp4'), a.t.files);
  ok('…and by no subtitle\'s nor stream\'s name on the way', a.named.length > 0 && a.named.every((x) => /^A list\/01 - Talk 1\.\w+$/.test(x.replace(/\\/g, '/'))), a.named);
  ok('…its name without the ending', a.t.name === '01 - Talk 1', a.t.name);
  jobs.remove(a.t.id, true);
  ok('deleted there, with its subtitle and cover', !there('A list/01 - Talk 1.mp4') && !there('A list/01 - Talk 1.en.vtt') && !there('A list/01 - Talk 1.jpg'), fs.readdirSync(at('A list')));
  ok('«Talk 10», «Talk 1 - extended» and a note of the reader\'s stay', there('A list/01 - Talk 10.mp4') && there('A list/01 - Talk 1 - extended.mkv') && there('A list/01 - Talk 1.txt'), fs.existsSync(at('A list')) && fs.readdirSync(at('A list')));
  put('Clip.mp4', 'Clip.en.vtt', 'Clip 2.mp4', 'Clip 2.en.vtt', 'Clipping.mkv');
  const b = await run('b', '', 'Clip'); await run('c', '', 'Clip 2'); jobs.remove(b.t.id, true);
  ok('another download\'s files stay', !there('Clip.mp4') && !there('Clip.en.vtt') && there('Clip 2.mp4') && there('Clip 2.en.vtt') && there('Clipping.mkv'), fs.readdirSync(dir));
  put('Tune.mp4', 'Tune.mp3', 'Tune.jpg'); const e = await run('e', '', 'Tune'); jobs.remove(e.t.id, true); ok('its sound taken before, no longer in the list, stays', !there('Tune.mp4') && there('Tune.mp3') && there('Tune.jpg'), fs.readdirSync(dir));
  put('Only/Song.mp4'); const d = await run('d', 'Only', 'Song'); jobs.remove(d.t.id, true); ok('a list\'s folder left empty goes with its last video', !there('Only'));
  fs.rmSync(tmp, { recursive: true, force: true }); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
