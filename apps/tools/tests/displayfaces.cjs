// node tests/displayfaces.cjs — Harbor's display faces the app does not ship (src/theme/displayFaces.ts, the catalogue
// repo/tools/fonts.json), alone (node, a made-up catalogue and the fixture font's bytes; nothing asked of any site):
//  1. the bundled catalogue: well formed, each face at a pinned commit with its size and SHA-256, no Amiri, no font file
//     beside it in the repository;
//  2. a face fetched once, checked, registered and kept; asked again: registered from the device, nothing fetched;
//  3. a size or a checksum that differs, a file that is no font, the catalogue unreachable with nothing kept: nothing
//     kept, nothing registered, false (the app's own font stays); tried again only after a minute;
//  4. offline with the catalogue kept from before: the face still fetched by it; an Amiri entry never listed;
//  5. Harbor's four other faces: the rank face (--font-rank, the TV & Movies Top 10) in fonts.css, the manga, channel
//     and spooky faces each an interface font to choose (theme/uiFont.ts); a font of several faces (the channel face's
//     four weights) fetched whole, or nothing kept when one of them fails.
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const REPO = path.join(__dirname, '..', '..', '..', 'repo', 'tools');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
global.localStorage = { getItem: (k) => (k === 'kt.fontIndex' ? 'http://index.test/fonts.json' : null), setItem() {}, removeItem() {} };
const D = load('theme/displayFaces.ts');
const BYTES = fs.readFileSync(path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf')); const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const face = (o = {}) => ({ url: 'http://files.test/cure.ttf', weight: '400 900', style: 'normal', size: BYTES.length, sha256: sha(BYTES), ...o });
const cat = (fonts) => Buffer.from(JSON.stringify({ kurokawa: 'fonts', app: 'tools', format: 1, fonts }));
const font = (o = {}) => ({ id: 'anime', name: 'Wonderful Fonty Cure', family: 'WonderfulFontyCure', role: '--font-anime', faces: [face()], ...o });
// (A device: its storage, the page's faces, the requests made.)
const device = (served) => { const meta = new Map(); const files = new Map(); const added = []; const asked = [];
  return { meta, files, added, asked, io: {
    fetchBytes: async (u) => { asked.push(u); const b = served[u]; if (b === undefined) throw new Error('offline'); return new Uint8Array(b); },
    getMeta: async (k) => meta.get(k), setMeta: async (k, v) => { meta.set(k, JSON.parse(JSON.stringify(v))); },
    getFile: async (k) => files.get(k), putFile: async (k, b) => { files.set(k, b); },
    sha256: async (b) => sha(b),
    add: async (family, bytes) => { const b = Buffer.from(bytes); if (b.readUInt32BE(0) !== 0x00010000 && b.toString('latin1', 0, 4) !== 'OTTO') throw new Error('not a font'); added.push(family); },
  } }; };

(async () => {
  /* 1. */
  const bundled = JSON.parse(fs.readFileSync(path.join(REPO, 'fonts.json'), 'utf8'));
  ok('repo/tools/fonts.json: a font catalogue for Tools, every font valid (an id, a family, its role, faces with an address, a size and a SHA-256)', bundled.kurokawa === 'fonts' && bundled.app === 'tools' && bundled.fonts.length > 0 && bundled.fonts.every(D.validFont), bundled.fonts.map((f) => [f.id, D.validFont(f)]));
  ok('… each face at a pinned commit of its upstream (or Fontshare\'s content-addressed file), not a moving branch', bundled.fonts.every((f) => f.faces.every((x) => /\/[0-9a-f]{40}\//.test(x.url) || /^https:\/\/cdn\.fontshare\.com\/wf\/[A-Z0-9]{32}\/[A-Z0-9]{32}\/[A-Z0-9]{32}\.woff2$/.test(x.url))), bundled.fonts.flatMap((f) => f.faces.map((x) => x.url)));
  ok('… the anime role there (--font-anime), no Amiri, and no font file in the repository beside it', bundled.fonts.some((f) => f.id === 'anime' && f.role === '--font-anime') && !/amiri/i.test(JSON.stringify(bundled)) && !fs.readdirSync(REPO).some((f) => /\.(ttf|otf|woff2?)$/i.test(f)));
  ok('… and the role is in the app\'s fonts.css, falling to the app\'s own font', /--font-anime: 'WonderfulFontyCure', var\(--font-ui\)/.test(fs.readFileSync(path.join(SRC, 'styles', 'fonts.css'), 'utf8')));
  /* 2. */
  { const d = device({ 'http://index.test/fonts.json': cat([font()]), 'http://files.test/cure.ttf': BYTES }); D.forgetAsked();
    const r = await D.ensureFace('anime', d.io);
    ok('fetched once: checked, registered under its family, kept on the device', r === true && d.added.join() === 'WonderfulFontyCure' && d.files.has('font:display:anime:0') && d.meta.get('displayFaces.kept')?.[0]?.id === 'anime' && d.asked.includes('http://files.test/cure.ttf'), { r, added: d.added, asked: d.asked });
    ok('… asked again the same session: the same answer, nothing more fetched', (await D.ensureFace('anime', d.io)) === true && d.asked.length === 2);
    D.forgetAsked(); d.asked.length = 0; d.added.length = 0;
    ok('a new start: registered from the device, nothing fetched (works offline)', (await D.ensureFace('anime', d.io)) === true && d.asked.length === 0 && d.added.join() === 'WonderfulFontyCure', d.asked); }
  /* 3. */
  for (const [what, served, entry] of [
    ['a size that differs', { 'http://files.test/cure.ttf': BYTES }, font({ faces: [face({ size: BYTES.length + 1 })] })],
    ['a checksum that differs', { 'http://files.test/cure.ttf': BYTES }, font({ faces: [face({ sha256: sha(Buffer.from('x')) })] })],
    ['a file that is no font (its size and checksum the catalogue\'s)', { 'http://files.test/cure.ttf': Buffer.from('not a font at all') }, font({ faces: [face({ size: 17, sha256: sha(Buffer.from('not a font at all')) })] })],
    ['the file not there', {}, font()],
  ]) { const d = device({ 'http://index.test/fonts.json': cat([entry]), ...served }); D.forgetAsked();
    const r = await D.ensureFace('anime', d.io);
    ok(`${what}: false (the app's font stays), nothing registered, nothing kept`, r === false && d.added.length === 0 && d.files.size === 0 && !d.meta.has('displayFaces.kept'), { r, added: d.added });
    const n = d.asked.length; ok(`… not asked again within a minute`, (await D.ensureFace('anime', d.io)) === false && d.asked.length === n); }
  { const d = device({}); D.forgetAsked(); ok('the catalogue unreachable, nothing kept: false, nothing registered', (await D.ensureFace('anime', d.io)) === false && d.added.length === 0); }
  /* 4. */
  { const d = device({ 'http://files.test/cure.ttf': BYTES }); d.meta.set('displayFaces.index', [font()]); D.forgetAsked();
    ok('the catalogue unreachable, the one kept from before: the face fetched by it', (await D.ensureFace('anime', d.io)) === true && d.added.join() === 'WonderfulFontyCure'); }
  { const d = device({ 'http://index.test/fonts.json': cat([font({ id: 'amiri', name: 'Amiri', family: 'Amiri' }), font({ id: 'other', family: 'Amiri Quran' })]), 'http://files.test/cure.ttf': BYTES }); D.forgetAsked();
    ok('an Amiri entry in a catalogue: never listed, never fetched', (await D.ensureFace('amiri', d.io)) === false && (await D.ensureFace('other', d.io)) === false && !d.asked.includes('http://files.test/cure.ttf') && (d.meta.get('displayFaces.index') ?? []).length === 0); }
  /* 5. */
  { const ids = bundled.fonts.map((f) => f.id); const css = fs.readFileSync(path.join(SRC, 'styles', 'fonts.css'), 'utf8'); const ui = fs.readFileSync(path.join(SRC, 'theme', 'uiFont.ts'), 'utf8');
    ok('the catalogue: Harbor\'s rank, manga, channel and spooky faces beside the anime one, each id once', ['anime', 'rank', 'manga', 'channel', 'spooky'].every((id) => ids.filter((x) => x === id).length === 1), ids);
    ok('… the rank face\'s role in fonts.css, falling to the app\'s own font, and the TV Top 10 rows drawn in it', /--font-rank: 'Oswald', var\(--font-ui\)/.test(css) && /\.dc-ranked \.dc-badge \{[^}]*font-family: var\(--font-rank\)/.test(fs.readFileSync(path.join(SRC, 'styles', 'anime.css'), 'utf8')) && /ensureFace\('rank'\)/.test(fs.readFileSync(path.join(SRC, 'views', 'tvDiscover.ts'), 'utf8')));
    const faced = [...ui.matchAll(/\{ id: '([\w-]+)', name: '([^']*)', display: '"([^"]+)"[^}]*face: '(\w+)' \}/g)].map((m) => ({ pair: m[1], family: m[3], face: m[4] }));
    ok('… the manga, channel and spooky faces interface fonts to choose, each pair drawn in its catalogue family', ['manga', 'channel', 'spooky'].every((id) => faced.some((p) => p.face === id && bundled.fonts.find((f) => f.id === id)?.family === p.family)), faced);
    ok('… none of them, nor any pair, Amiri', !/amiri/i.test(ui + css)); }
  { const four = [0, 1, 2, 3].map((i) => face({ url: `http://files.test/made-up-${i}.woff2`, weight: String(400 + i * 100) }));
    const served = Object.fromEntries(four.map((x) => [x.url, BYTES]));
    const d = device({ 'http://index.test/fonts.json': cat([font({ id: 'channel', name: 'Made Up Sans', family: 'Made Up Sans', role: '--font-channel', faces: four })]), ...served }); D.forgetAsked();
    ok('a font of four faces: each fetched, checked, registered and kept', (await D.ensureFace('channel', d.io)) === true && d.added.length === 4 && [0, 1, 2, 3].every((i) => d.files.has(`font:display:channel:${i}`)), { added: d.added, files: [...d.files.keys()] });
    const e = device({ 'http://index.test/fonts.json': cat([font({ id: 'channel', name: 'Made Up Sans', family: 'Made Up Sans', role: '--font-channel', faces: four })]), ...served, 'http://files.test/made-up-2.woff2': Buffer.from('changed') }); D.forgetAsked();
    ok('… one of them that differs: nothing registered, nothing kept', (await D.ensureFace('channel', e.io)) === false && e.added.length === 0 && e.files.size === 0); }
  { const three = ['manga', 'channel', 'spooky'].map((id) => font({ id, family: `Made Up ${id}`, role: `--font-${id}`, faces: [face({ url: `http://files.test/made-up-${id}.ttf` })] }));
    const d = device({ 'http://index.test/fonts.json': cat(three), ...Object.fromEntries(three.map((f) => [f.faces[0].url, BYTES])) }); D.forgetAsked();
    const got = await Promise.all(three.map((f) => D.ensureFace(f.id, d.io)));
    ok('three faces asked for at once (the font picker): each one in the kept list afterwards', got.every(Boolean) && ['manga', 'channel', 'spooky'].every((id) => (d.meta.get('displayFaces.kept') ?? []).some((f) => f.id === id)), d.meta.get('displayFaces.kept')?.map((f) => f.id)); }
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
