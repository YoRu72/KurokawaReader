// (A helper, not a test of its own.) A pretend phone for the Files tests (tests/filesclip.cjs, tests/filesback.cjs): the plugin's files methods answered
// from an in-memory tree that copy / move / delete jobs really change — names taken asked about (and «apply to all»),
// «keep both» numbered «name (2)», a folder into itself refused, an unreadable file failing while the others go on,
// Cancel mid-way — and a real zip, built here with dated entries, nested folders, a long name, an Arabic name and
// names with brackets, listed by the desktop's own zip reader (desktop/archive.cjs) and «extracted» into the tree.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const zlib = require('node:zlib'); const http = require('node:http');

const K = '/storage/emulated/0/Download/Kurokawa', P = '/storage/emulated/0', SD = '/storage/1234-5678';
const ZIP = 'LANTERN_GROVE_03_KARAOKE_OP_ED (1).ZIP';
const LONG = '[Kumo] Lantern Grove - 03 (1080p) [B6A1C0D2] Karaoke Signs Final Version.ass';
const ARABIC = 'أغنية النهاية (كاريوكي).ass';
const WHEN = new Date(2025, 2, 9, 14, 30, 20).getTime();

/** A zip of stored entries (folders included), each dated `WHEN` plus its index in minutes. */
function buildZip(file) {
  const items = [['Fonts/', null], ['Fonts/Arial (Bold).ttf', 'font-a'], ['Fonts/sub/', null], ['Fonts/sub/Noto.otf', 'font-b'], [LONG, 'long'], ['Lantern_Grove_03_ED_Karaoke (Arabic Version Final).ass', 'ed'], [ARABIC, 'ar'], ['notes.txt', 'hello'], ['Lantern_Grove_03_OP_Karaoke.ass', 'op']];
  const locals = []; const central = []; let off = 0;
  items.forEach(([name, text], i) => {
    const data = Buffer.from(text ?? '', 'utf8'); const nb = Buffer.from(name, 'utf8'); const d = new Date(WHEN + i * 60000);
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1); const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const crc = zlib.crc32(data) >>> 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(0, 8); lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, data); central.push(ch, nb); off += 30 + nb.length + data.length;
  });
  const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(items.length, 8); end.writeUInt16LE(items.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, end]));
}
/** The zip's listing as the app gets it — read by the desktop app's zip reader, the dates included. */
async function zipListing() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-fzip-')); const f = path.join(dir, ZIP); buildZip(f);
  const info = await require(path.join(__dirname, '..', 'desktop', 'archive.cjs')).list(f); fs.rmSync(dir, { recursive: true, force: true }); return info;
}

const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => new Promise((res) => { const s = http.createServer((req, r) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); r.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); }); s.listen(0, () => res(s)); });

/** The in-page pretend phone (runs in the browser). `z`: the zip's listing; `lang`: the page's language. */
function phone({ z, lang, K, P, SD, ZIP, many, rich }) {
  localStorage.setItem('kr.lang', lang);
  localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files', 'archives'] }));
  localStorage.setItem('kt.files.prefs', JSON.stringify({ view: 'list', sort: 'name', desc: false, hidden: false, kind: 'all', last: K, start: rich ? 'home' : 'last' }));
  const T = 1760000000000; const tree = new Map(); window.__tree = tree; window.__calls = []; window.__slow = 0; window.__failName = 'broken.bin';
  const put = (p, dir, size = 0, mtime = T) => { tree.set(p, { dir, size, mtime }); }; window.__put = put;
  const parent = (p) => p.replace(/\/[^/]*$/, '');
  const base = (p) => p.split('/').pop();
  for (const d of [P, K, `${K}/Sub`, `${K}/Sub/Deeper`, `${K}/Many`, SD, `${P}/ReadOnly`, `${P}/Music`]) put(d, true);
  put(`${K}/${ZIP}`, false, 1234567); put(`${K}/Song.mp3`, false, 5e6); put(`${K}/photo.jpg`, false, 25e5); put(`${K}/broken.bin`, false, 300); put(`${K}/Sub/in.txt`, false, 10); put(`${K}/Sub/Deeper/deep.txt`, false, 10);
  put(`${K}/undated.bin`, false, 2048, 0);
  if (many > 20) put(`${K}/Many/Inner`, true);
  for (let i = 0; i < (many || 0); i++) put(`${K}/Many/file ${String(i).padStart(3, '0')}.txt`, false, 100 + i);
  const kids = (dir) => [...tree.keys()].filter((k) => parent(k) === dir && k !== dir);
  const entry = (p) => { const n = tree.get(p); const name = base(p); return { name, path: p, dir: n.dir, size: n.size, mtime: n.mtime, ext: n.dir ? undefined : (name.includes('.') ? name.split('.').pop().toLowerCase() : ''), count: n.dir ? kids(p).length : undefined }; };
  const keepBoth = (to, dir) => { const n = base(to); const m = dir ? null : /^(.*)(\.[^.]{1,7})$/.exec(n); const stem = m && m[1] ? m[1] : n, ext = m && m[1] ? m[2] : ''; for (let i = 2; ; i++) { const c = `${parent(to)}/${stem} (${i})${ext}`; if (!tree.has(c)) return c; } };
  const subtree = (p) => [...tree.keys()].filter((k) => k === p || k.startsWith(p + '/'));
  const copyTree = (from, to) => { for (const k of subtree(from)) { const n = tree.get(k); tree.set(to + k.slice(from.length), { ...n }); } };
  const removeTree = (p) => { for (const k of subtree(p)) tree.delete(k); };
  const ls = {}; const emit = (ev, o) => (ls[ev] || []).forEach((f) => f(o)); window.__emit = emit;
  // (`rich`: a phone as people have it — photos, films, music, documents, what apps left —, and a file index that answers from the tree.)
  const DAY = 86400000; const KX = { image: /\.(jpe?g|png|webp|gif)$/i, video: /\.(mp4|mkv|webm)$/i, audio: /\.(mp3|m4a|flac)$/i, doc: /\.(pdf|epub|docx?|txt|cbz)$/i, archive: /\.(zip|7z|rar)$/i, apk: /\.apk$/i };
  const kindIs = (p) => { if (tree.get(p).dir) return 'folder'; for (const k of Object.keys(KX)) if (KX[k].test(p)) return k; return 'other'; };
  if (rich) {
    tree.clear(); const now = window.__now = Date.now(); const f = (p, mb, days) => { const parts = p.split('/'); for (let i = 2; i < parts.length; i++) { const d = parts.slice(0, i).join('/'); if (!tree.has(d)) put(d, true, 0, now - 3 * DAY); } put(p, false, Math.round(mb * 1048576), now - Math.round(days * DAY) - 3600000); };
    for (const d of [P, SD, K]) put(d, true, 0, now); for (let i = 0; i < 42; i++) f(`${P}/DCIM/Camera/IMG_2025${String(1201 - i * 7).padStart(4, '0')}_18${String(i).padStart(2, '0')}22.jpg`, 3.1 + (i % 7), i * 2.2);
    f(`${P}/DCIM/Camera/VID_20251118_201455.mp4`, 1840, 9); f(`${P}/DCIM/Camera/VID_20250704_110020.mp4`, 612, 170); for (let i = 0; i < 18; i++) f(`${P}/Pictures/Screenshots/Screenshot_202511${String(28 - i).padStart(2, '0')}-2210${10 + i}.png`, 1.2, 3 + i);
    f(`${P}/Movies/Lantern Grove - The Movie (2024) [1080p].mkv`, 4210, 30); f(`${P}/Movies/Harbor Lights S02/Harbor Lights - S02E01 - The Long Way Back.mkv`, 1320, 44); f(`${P}/Movies/Harbor Lights S02/Harbor Lights - S02E02 - Undertow.mkv`, 1290, 43); f(`${P}/Movies/رحلة إلى الشمال (2023).mp4`, 1980, 420);
    for (let i = 1; i < 15; i++) f(`${P}/Music/Glasshouse/${String(i).padStart(2, '0')} Track.flac`, 31, 300 + i); f(`${P}/Music/أغنية النهاية.mp3`, 8.4, 61);
    f(`${P}/Documents/Rental agreement 2025 (signed).pdf`, 2.6, 12); f(`${P}/Documents/تقرير المشروع النهائي.docx`, 0.9, 5); f(`${P}/Documents/Books/The Cartographer.epub`, 6.2, 500); f(`${P}/Documents/Books/Field Guide to Birds.pdf`, 88, 700);
    f(`${P}/Download/backup-2023-11.zip`, 940, 760); f(`${P}/Download/fonts (1).zip`, 24, 33); f(`${P}/Download/fonts.zip`, 24, 34); f(`${P}/Download/Kurokawa.Tools_0.27.5.apk`, 61, 2); f(`${P}/Download/maps-offline.apk`, 118, 190); f(`${P}/Download/video.mp4.part`, 310, 95); f(`${P}/Download/Rental agreement 2025 (signed).pdf`, 2.6, 11.5);
    f(`${K}/Lantern Grove/Lantern Grove - 03 (1080p).mkv`, 1410, 6); f(`${K}/Lantern Grove/Lantern Grove - 04 (1080p).mkv`, 1385, 1); f(`${K}/Lantern Grove/Lantern Grove - 03 (1080p).ass`, 0.08, 6); f(`${P}/Android/media/chat/Images/IMG-WA0042.jpg`, 0.4, 20); f(`${P}/Telegram/Rental agreement 2025 (signed).pdf`, 2.6, 11); f(`${P}/model.bin`, 720, 210);
    f(`${SD}/Camera backup/IMG_20250101_000001.jpg`, 4, 340); f(`${SD}/Series/Harbor Lights/Harbor Lights - S01E01.mkv`, 1100, 600);
    window.__same = [[`${P}/Documents/Rental agreement 2025 (signed).pdf`, `${P}/Download/Rental agreement 2025 (signed).pdf`, `${P}/Telegram/Rental agreement 2025 (signed).pdf`], [`${P}/Download/fonts.zip`, `${P}/Download/fonts (1).zip`]];
  }
  const index = (what, a) => {
    if (window.__noIndex) return { off: window.__noIndex }; const files = (dir) => [...tree.keys()].filter((k) => !tree.get(k).dir && (!dir || k.startsWith(`${dir}/`))); const sum = (l) => l.reduce((x, k) => x + tree.get(k).size, 0); const sure = !window.__unsure; const slim = (p) => ({ ...entry(p), kind: kindIs(p), count: undefined });
    const inside = (p) => { const fs = files(p); return { ...slim(p), size: sum(fs), files: fs.length }; };
    if (what === 'open') return { open: true, busy: !sure, ready: true }; if (what === 'status') return { open: true, busy: !sure, paused: false, ready: true, entries: tree.size, roots: [{ path: P }, { path: SD }] }; if (what === 'set' || what === 'changed' || what === 'refresh') return { open: true };
    if (what === 'sizes') { if (a.paths) return { sizes: Object.fromEntries(a.paths.map((p) => { const fs = files(p); return [p, [sum(fs), fs.length, 0, sure]]; })) }; return { known: true, sure, total: { size: sum(files(a.dir)), files: files(a.dir).length, folders: 0 }, sizes: Object.fromEntries(kids(a.dir).filter((k) => tree.get(k).dir).map((k) => [base(k), [sum(files(k)), files(k).length, 0]])) }; }
    if (what === 'children') { const l = kids(a.path).map((k) => (tree.get(k).dir ? inside(k) : slim(k))).sort((x, y) => y.size - x.size); return { known: true, sure, total: { size: sum(files(a.path)), files: files(a.path).length, folders: 0 }, entries: l.slice(0, a.limit || 200), more: { size: 0, files: 0, folders: 0 } }; }
    if (what === 'summary') { const l = files(a.path); const kinds = ['image', 'video', 'audio', 'doc', 'archive', 'apk', 'other'].map((k) => { const x = l.filter((p) => kindIs(p) === k); return { kind: k, size: sum(x), count: x.length }; }).filter((x) => x.count); const big = l.slice().sort((x, y) => tree.get(y).size - tree.get(x).size), old = l.filter((p) => tree.get(p).mtime < a.oldBefore && tree.get(p).size >= a.oldMin), shots = l.filter((p) => /Screenshots\//.test(p)), temp = l.filter((p) => /\.(part|tmp|crdownload)$/.test(p)), apks = l.filter((p) => /\.apk$/.test(p)); const row = (x) => x.slice(0, a.rows).map(slim);
      return { known: true, sure, total: sum(l), files: l.length, kinds, folders: [], largest: row(big), old: row(old), oldSize: sum(old), oldCount: old.length, screenshots: row(shots), screenshotsSize: sum(shots), screenshotsCount: shots.length, temp: row(temp), tempSize: sum(temp), tempCount: temp.length, apks: row(apks), apksSize: sum(apks), apksCount: apks.length, same: [] }; }
    if (what === 'search') { (window.__asked = window.__asked || []).push(a); const words = String(a.text || '').toLowerCase().split(/\s+/).filter(Boolean); let l = [...tree.keys()].filter((p) => p !== P && p !== SD && (!a.under || p.startsWith(`${a.under}/`)) && words.every((w) => base(p).toLowerCase().includes(w)) && (!a.kinds || a.kinds.includes(kindIs(p))) && (a.sizeMin === undefined || (!tree.get(p).dir && tree.get(p).size >= a.sizeMin)) && (a.sizeMax === undefined || tree.get(p).size <= a.sizeMax) && (a.after === undefined || tree.get(p).mtime >= a.after) && (a.before === undefined || tree.get(p).mtime <= a.before)); const by = { date: (x, y) => tree.get(x).mtime - tree.get(y).mtime, size: (x, y) => tree.get(x).size - tree.get(y).size, name: (x, y) => base(x).localeCompare(base(y)) }[a.sort] || ((x, y) => base(x).length - base(y).length); l.sort((x, y) => (a.desc ? -1 : 1) * by(x, y)); if (window.__ghost) l.unshift(window.__ghost); return { total: l.length, sure, entries: l.slice(0, a.limit || 200).map((p) => (tree.has(p) ? slim(p) : { name: base(p), path: p, dir: false, size: 5, mtime: 1 })) }; }
    return null;
  };
  const jobs = new Map(); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const runJob = async ({ id, op, paths, dest, conflict }) => {
    const j = { cancel: false, standing: conflict && conflict !== 'ask' ? conflict : null, answer: null, wake: null }; jobs.set(id, j);
    const failed = []; let files = 0, skipped = 0, left = 0; const remaining = []; const total = paths.length;
    const stuck = !!window.__stuck; await sleep(20);
    // (A job that never ends and ignores Cancel — an engine gone wrong: window.__stuck, read when the job starts.)
    if (stuck) await new Promise(() => undefined);
    for (const p of paths) {
      if (j.cancel) { if (op === 'move' && tree.has(p)) { left++; remaining.push(p); } continue; }
      if (window.__slow) await sleep(window.__slow);
      if (j.cancel) { if (op === 'move' && tree.has(p)) { left++; remaining.push(p); } continue; }
      if (!tree.has(p)) { failed.push(`${base(p)}: not found`); continue; }
      if (op === 'delete') { removeTree(p); files++; continue; }
      const n = tree.get(p);
      if (n.dir && (dest === p || dest.startsWith(p + '/'))) { failed.push(`${base(p)}: into itself`); if (op === 'move') { left++; remaining.push(p); } continue; }
      if (base(p) === window.__failName) { failed.push(`${base(p)}: read error`); if (op === 'move') { left++; remaining.push(p); } continue; }
      let to = `${dest}/${base(p)}`;
      if (to === p) { if (op === 'move') continue; to = keepBoth(to, n.dir); }
      if (tree.has(to)) {
        let a = j.standing;
        if (!a) { const ex = tree.get(to); const told = new Promise((r) => { j.wake = r; }); emit('files', { id, status: 'conflict', from: p, to, size: n.size, existingSize: ex.size, mtime: n.mtime, existingMtime: ex.mtime, dir: n.dir }); a = await told; }
        if (j.cancel) { if (op === 'move') { left++; remaining.push(p); } continue; }
        if (a === 'skip') { skipped++; files++; if (op === 'move') { left++; remaining.push(p); } continue; }
        if (a === 'keep') to = keepBoth(to, n.dir); else removeTree(to);
      }
      copyTree(p, to); if (op === 'move') removeTree(p); files++;
      emit('files', { id, status: 'progress', done: files, total, files, ofFiles: total, name: base(p) });
    }
    jobs.delete(id);
    emit('files', { id, status: j.cancel ? 'cancelled' : 'done', done: files, total, files, failed, skipped, ...(op === 'move' ? { left, remaining } : {}) });
  };
  // the archive: the zip's real listing; an extraction writes its chosen entries into the tree (slowly when asked)
  const arcJobs = new Map();
  const Kurokawa = new Proxy({
    addListener: async (ev, fn) => { (ls[ev] = ls[ev] || []).push(fn); return { remove() { ls[ev] = (ls[ev] || []).filter((f) => f !== fn); } }; },
    filesRoots: async () => ({ allFiles: !window.__noAll, roots: [{ kind: 'app', path: K, name: 'Kurokawa', readable: true, free: 12e9, total: 64e9 }, { kind: 'phone', path: P, name: 'Phone', readable: true, free: 12e9, total: 64e9 }, { kind: 'sd', path: SD, name: 'SD card', readable: true, free: 3e10, total: 6.4e10 }] }),
    filesList: async ({ path: d, hidden }) => { if (!tree.has(d)) return { exists: false, entries: [] }; return { exists: true, entries: kids(d).map(entry).filter((e) => !e.name.startsWith('.') || hidden || JSON.parse(localStorage.getItem('kt.files.prefs') || '{}').hidden) }; },
    filesStat: async ({ path: p, shallow }) => { window.__calls.push('stat:' + (shallow ? 'shallow:' : '') + p); const n = tree.get(p) || { dir: true, size: 0, mtime: T }; return { name: base(p), path: p, exists: tree.has(p), dir: n.dir, size: n.size, mtime: n.mtime, readable: true, writable: !p.startsWith(`${P}/ReadOnly`) }; },
    filesSearch: async ({ path: d, q }) => { window.__calls.push('search:' + q + '@' + d); return { entries: [...tree.keys()].filter((k) => k.startsWith(d + '/') && base(k).toLowerCase().includes(String(q).toLowerCase())).map(entry) }; },
    filesThumb: async ({ path: p }) => { if (!rich || window.__noThumbs) return { url: null }; const n = [...p].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, 7) % 360; return { url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${n} 45% 62%)'/><stop offset='1' stop-color='hsl(${(n + 50) % 360} 50% 32%)'/></linearGradient></defs><rect width='160' height='160' fill='url(#g)'/><circle cx='112' cy='46' r='17' fill='#fff8'/><path d='M0 160 60 84l38 44 24-22 38 54z' fill='#0004'/></svg>`)}` }; }, filesAccess: async () => ({ all: true }), filesCollection: async ({ kind, limit }) => ({ entries: !rich ? [] : [...tree.keys()].filter((p) => !tree.get(p).dir && (kind === 'recent' || kindIs(p) === kind)).sort((a, b) => tree.get(b).mtime - tree.get(a).mtime).slice(0, limit || 600).map(entry) }),
    ...(rich ? { filesIndex: async ({ what, args }) => ({ text: JSON.stringify(index(what, JSON.parse(args || '{}'))) }) } : {}),
    filesHead: async ({ path: p }) => ({ text: window.__heads?.[p] ?? `First line of ${base(p)}\nالسطر الثاني\n`, size: tree.get(p)?.size ?? 0 }), filesMeta: async ({ path: p }) => (kindIs(p) === 'image' ? { exif: { make: 'Pixel', model: 'Pixel 9', width: 4080, height: 3072, taken: '2025-12-01 18:00' } } : kindIs(p) === 'video' ? { media: { duration: '8042000', width: '1920', height: '1080' } } : {}),
    filesDuplicates: async ({ path: d }) => { window.__calls.push('dups:' + d); const l = (window.__same || []).map((x) => x.filter((p) => tree.has(p) && p.startsWith(d))).filter((x) => x.length > 1); for (let i = 1; i <= 5; i++) { emit('files', { id: 'analyze', status: 'progress', files: i * 4, ofFiles: 20, name: 'fonts.zip' }); await sleep(window.__dupDelay || 30); if (window.__dupStop) throw new Error('stopped'); } return { duplicates: l.map((x) => ({ size: tree.get(x[0]).size, files: x.map(entry) })) }; },
    filesAnalyzeStop: async () => { window.__dupStop = true; }, appsFor: async () => ({ apps: [] }),
    filesTrashList: async () => ({ items: (window.__bin || []).slice() }), filesTrashRestore: async ({ slot }) => { const i = (window.__bin || []).findIndex((x) => x.slot === slot); const x = window.__bin[i]; window.__bin.splice(i, 1); for (const [k, v] of x.kept) tree.set(k, v); return { path: x.from }; },
    filesMkdir: async ({ path: p }) => { put(p, true); return { ok: true, path: p }; },
    // (The phone's rules: a missing source or a taken name (letter case aside) refused. Tests steer it: __renameDelay (ms), __renameFail(from, to) → throws.)
    filesRename: async ({ path: p, name }) => {
      (window.__renames = window.__renames || []).push(`${base(p)}>${name}`); if (window.__renameDelay) await sleep(window.__renameDelay);
      if (window.__renameFail && window.__renameFail(base(p), name)) throw new Error('read error');
      if (!tree.has(p)) throw new Error('not found'); const to = `${parent(p)}/${name}`;
      if (to !== p && [...tree.keys()].some((k) => parent(k) === parent(p) && k.toLowerCase() === to.toLowerCase() && k !== p)) throw new Error('exists');
      copyTree(p, to); removeTree(p); return { ok: true, path: to };
    },
    filesJob: async (o) => { window.__calls.push(`${o.op}:${o.paths.map(base).join('|')}>${o.dest ?? ''}`); window.__ids = (window.__ids || []).concat([o.id]); if (window.__startDelay) await sleep(window.__startDelay); void runJob(o); return { id: o.id }; },
    filesAnswer: async ({ id, answer }) => { window.__calls.push('answer:' + answer); const j = jobs.get(id); if (!j) return; if (answer.endsWith('All')) j.standing = answer.slice(0, -3); const w = j.wake; j.wake = null; w && w(answer.replace('All', '')); },
    filesCancel: async ({ id }) => { window.__calls.push('cancel'); const j = jobs.get(id); if (!j) return; j.cancel = true; const w = j.wake; j.wake = null; w && w('skip'); },
    archiveList: async ({ path: p }) => { window.__calls.push('arcList:' + base(p)); if (!tree.has(p)) throw new Error('not found'); return z; },
    archiveEntryUrl: async () => ({ url: null }), archiveThumb: async () => ({ url: null }),
    archiveExtract: async ({ id, path: arc, dest, only, replace }) => {
      window.__calls.push(`arcExtract:${(only || []).join('|')}>${dest}:${replace}`); const job = { stop: false }; arcJobs.set(id, job);
      const want = (n) => !only || only.some((w) => n === w || (w.endsWith('/') && n.startsWith(w)));
      const chosen = z.entries.filter((e) => want(e.path)); const total = chosen.reduce((a, e) => a + Math.max(0, e.size), 0); let done = 0;
      if (dest !== 'cache:') put(dest, true);
      for (const e of chosen) {
        if (window.__slowArc) await new Promise((r) => setTimeout(r, window.__slowArc));
        if (job.stop) throw new Error('stopped');
        const to = `${dest === 'cache:' ? '/cache/archive-view' : dest}/${e.path.replace(/\/$/, '')}`; const parts = to.split('/'); for (let i = 2; i < parts.length; i++) { const d = parts.slice(0, i).join('/'); if (!tree.has(d)) put(d, true); }
        put(to, e.dir, e.size, e.mtime || T); done += Math.max(0, e.size); emit('archiveProgress', { id, done, total, file: e.path });
      }
      return { files: chosen.length, dest: dest === 'cache:' ? '/cache/archive-view' : dest };
    },
    archiveCancel: async ({ id }) => { const j = arcJobs.get(id); if (j) j.stop = true; },
    pickDir: async () => ({ dir: window.__pickDir || SD }),
    openChooser: async ({ path: p }) => { window.__calls.push('open:' + base(p)); }, openWith: async ({ path: p }) => { window.__calls.push('openWith:' + base(p)); }, shareFile: async ({ path: p }) => { window.__calls.push('share:' + base(p)); },
    filesTrash: async ({ paths }) => { if (rich) for (const p of paths) { (window.__bin = window.__bin || []).unshift({ slot: `s${Math.random()}`, name: base(p), from: p, at: Date.now(), dir: !!tree.get(p)?.dir, size: tree.get(p)?.size ?? 0, path: `${P}/.kurokawa-trash/${base(p)}`, exists: true, kept: subtree(p).map((k) => [k, tree.get(k)]) }); removeTree(p); } return { moved: paths, failed: [] }; },
  }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  const App = { addListener: (ev, fn) => { if (ev === 'backButton') window.__back = fn; return Promise.resolve({ remove() {} }); }, minimizeApp: () => { window.__min = (window.__min || 0) + 1; }, exitApp: async () => { window.__exit = true; } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: Kurokawa, Filesystem: {}, App }, PluginHeaders: [] };
}

/** A browser page on the pretend phone: `phoneLayout` 412×915, else a computer's 1280×800; pictures at twice the pixels. */
async function open(browser, { lang = 'en', pc = false, z, many = 0, width = 412, height = 915, dense = false, rich = false }) {
  const page = await browser.newPage({ viewport: pc ? { width: 1280, height: 800 } : { width, height }, deviceScaleFactor: 2, hasTouch: !pc, isMobile: false });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|blocked by CORS policy/.test(m.text())) errors.push(m.text()); });
  await page.route(/api\.github\.com/, (r) => r.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }));
  await page.addInitScript(phone, { z, lang, K, P, SD, ZIP, many, rich });
  // (The phone's rows are compact by default — no ⋮ on them; these tests drive the comfortable row unless asked.)
  // (The phone's bar keeps filter / view / sort in the ⋮ sheet; tests that drive those buttons see them — the ⋮ route has its own tests: files.cjs, filesrows.cjs.)
  if (!dense && !pc) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = "html:not(.pc) .files-view .topbar .topbar-actions > :is([data-icon='filter'],[data-icon='sort'],[data-icon='list'],[data-icon='grid'],[data-icon='images']){display:inline-flex !important} html:not(.pc) .files-view .topbar > .files-head{min-width:0 !important}"; document.head.append(st); }); });
  if (!dense) await page.addInitScript(() => { try { const v = JSON.parse(localStorage.getItem('kt.files.prefs') || '{}'); v.density = 'comfortable'; localStorage.setItem('kt.files.prefs', JSON.stringify(v)); } catch { /* none */ } });
  return { page, errors };
}
module.exports = { K, P, SD, ZIP, LONG, ARABIC, WHEN, zipListing, serve, open, buildZip, phone };
