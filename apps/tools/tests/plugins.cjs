// Plugin repositories (src/anime/plugins.ts, pluginRuntime.ts), with fakes only — nothing leaves this machine: the
// app's modules compiled for this test (minified, as the app ships them) with the database, the network and the
// settings replaced. Checked: the manifest's defaults and rejections; repository and script addresses; the hosts a
// plugin may not ask; the arguments a title gives; each field of a result; the «Ask for streams from» setting; the
// settings layout; a repository installed, its scripts pinned by SHA-256, a changed script kept aside for review
// and accepted; removal. Then the worker's runtime itself, run in a Node context standing in for the worker: a
// plugin using fetch (answered here), the HTML query library, crypto-js (checked against Node's crypto), URL and
// timers; and no code from text (eval, the Function constructors) once it runs.
const path = require('node:path'); const vm = require('node:vm'); const nodeCrypto = require('node:crypto'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const STUBS = {
  db: `const store = globalThis.__store; const files = globalThis.__files; export const db = { getMeta: async (k) => store[k], setMeta: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, putFile: async (k, b) => { files[k] = await b.text(); }, getFile: async (k) => (k in files ? new Blob([files[k]]) : undefined), deleteFile: async (k) => { delete files[k]; } };`,
  http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const addonFetch = () => async () => { throw new Error('no'); };`,
  'storage/recovery': `export const setItemWithRecovery = (k, v) => globalThis.localStorage?.setItem(k, v);`,
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p); export const onSettingsChange = () => () => {};`,
  native: `export const nativePlatform = () => globalThis.__platform || 'android'; export const ktPlugin = () => null; export const listen = () => {}; export const openExternal = () => {};`,
  anilist: `export const idsOf = () => ({}); export const titlesOf = () => []; export const episodeArt = async () => new Map();`,
  'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = async (s) => s;`,
  'anime/pluginHost': `export const callPlugin = (c) => globalThis.__call(c);`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };

// ---------- the fake network ----------
const scripts = { 'good.js': 'module.exports.getStreams = async () => [];', 'other.js': 'globalThis.getStreams = async () => [];', 'mob.js': '/* a mobile one */' };
const REPO = 'https://plugins.example.test/repo/manifest.json';
const manifest = () => ({ name: 'Test plugins', version: '1.0.0', description: 'For tests', extra: 'ignored', scrapers: [
  { id: 'good', name: 'Good', version: '1.0.0', filename: 'good.js', supportedTypes: ['movie', 'series'], contentLanguage: ['en'], hasSettings: true, logo: 'good.png' },
  { id: 'other', name: 'Other', version: '1.0.0', filename: '/other.js', enabled: false },
  { id: 'desk', name: 'Desktop only', version: '1.0.0', filename: 'mob.js', supportedPlatforms: ['desktop'] },
  { id: 'nodroid', name: 'Not on Android', version: '1.0.0', filename: 'mob.js', disabledPlatforms: ['ANDROID'] },
  { id: 'missing', name: 'Missing', version: '1.0.0', filename: 'https://elsewhere.example.test/none.js' },
] });
let man = manifest(); const asked = [];
globalThis.__net = async (u, init) => {
  asked.push(u);
  if (u === REPO) return { status: 200, url: u, headers: {}, body: JSON.stringify(man) };
  const f = /^https:\/\/plugins\.example\.test\/repo\/(.+)$/.exec(u); if (f && scripts[f[1]] !== undefined) return { status: 200, url: u, headers: {}, body: scripts[f[1]] };
  return { status: 404, url: u, headers: {}, body: '' };
};
globalThis.__store = {}; globalThis.__files = {}; globalThis.__settings = { animeRepos: [], addonSettings: {} };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis; globalThis.addEventListener = () => {};

(async () => {
  const entry = `export * as P from './anime/plugins'; export * as V from './anime/providers'; export { runtimeSource } from './anime/pluginRuntime';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', minify: true, target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { P, V, runtimeSource } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  // ---------- the manifest ----------
  const m = P.parsePluginManifest(manifest());
  const g = m.scrapers[0], o = m.scrapers[1], d = m.scrapers[2];
  ok('manifest: name, version, unknown keys ignored', m.name === 'Test plugins' && m.version === '1.0.0' && !('extra' in m));
  ok('manifest: types default to movie and tv', eq(o.supportedTypes, ['movie', 'tv']) && eq(g.supportedTypes, ['movie', 'series']), o.supportedTypes);
  ok('manifest: enabled defaults to true, kept false', g.enabled === true && o.enabled === false);
  ok('manifest: hasSettings defaults to false', g.hasSettings === true && o.hasSettings === false);
  ok('manifest: formats from supportedFormats when formats is absent', eq(P.parsePluginManifest({ name: 'a', version: '1', scrapers: [{ id: 'x', name: 'x', version: '1', filename: 'x.js', supportedFormats: ['mkv'] }] }).scrapers[0].formats, ['mkv']));
  const rejects = (j) => { try { P.parsePluginManifest(j); return ''; } catch (e) { return e.message; } };
  const why = [rejects({ name: ' ', version: '1', scrapers: [{ id: 'x', name: 'x', version: '1', filename: 'x' }] }), rejects({ name: 'a', version: '', scrapers: [{ id: 'x', name: 'x', version: '1', filename: 'x' }] }), rejects({ name: 'a', version: '1', scrapers: [] }), rejects({ name: 'a', version: '1', scrapers: [{ id: 'x', name: 'x', version: '1' }] }), rejects([{}]), rejects({ version: '1', scrapers: [] })];
  ok('manifest: blank name, blank version, no plugins, an incomplete entry, not an object — each rejected with its own reason', why.every(Boolean) && new Set(why).size >= 5, why);
  ok('platform lists: «supported» must name this platform, «disabled» must not (case ignored)', P.platformAllows(g, 'android') && !P.platformAllows(d, 'android') && P.platformAllows(d, 'desktop') && !P.platformAllows(m.scrapers[3], 'android'));
  ok('types: series, show and other are tv; a declared type is matched normalised', P.normalizePluginType('Series') === 'tv' && P.normalizePluginType('show') === 'tv' && P.normalizePluginType('other') === 'tv' && P.pluginSupports(['movie', 'series'], 'tv') && !P.pluginSupports(['movie'], 'tv') && P.pluginSupports(undefined, 'movie'));

  // ---------- addresses ----------
  const N = P.normalizePluginRepoUrl;
  ok('repository address: https assumed, «/» trimmed, /manifest.json added, query kept, fragment dropped',
    N('plugins.example.test/repo/') === 'https://plugins.example.test/repo/manifest.json' && N('https://h.test/r?k=1#x') === 'https://h.test/r/manifest.json?k=1' && N('http://h.test/manifest.json') === 'http://h.test/manifest.json' && N('ftp://h.test/r') === 'https://h.test/r/manifest.json' && N('https://h.test') === 'https://h.test/manifest.json',
    [N('plugins.example.test/repo/'), N('https://h.test/r?k=1#x'), N('ftp://h.test/r')]);
  ok('repository address: another .json file kept as it is', N('https://h.test/list/plugins.json') === 'https://h.test/list/plugins.json');
  let threw = false; try { N('   '); } catch { threw = true; } ok('repository address: empty refused', threw);
  ok('script address: beside the manifest (no query, leading «/» trimmed); an absolute one as it is',
    P.pluginScriptUrl('https://h.test/r/manifest.json?k=1', 'a.js') === 'https://h.test/r/a.js' && P.pluginScriptUrl('https://h.test/r/manifest.json', '/b/c.js') === 'https://h.test/r/b/c.js' && P.pluginScriptUrl('https://h.test/r/manifest.json', 'https://cdn.test/x.js') === 'https://cdn.test/x.js');

  // ---------- what a plugin may not ask ----------
  const F = (u) => P.forbiddenUrl(u, 'app.example.test');
  const blocked = ['http://localhost:8080/', 'http://127.0.0.1/', 'http://127.9.9.9/', 'http://[::1]/', 'http://10.0.0.1/', 'http://172.16.4.4/', 'http://172.31.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest', 'http://100.64.0.1/', 'http://0.0.0.0/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:c0a8:101]/', 'http://2130706433/', 'http://0x7f.1/', 'http://router/', 'http://printer.local/', 'http://x.localhost/', 'https://app.example.test/x', 'file:///etc/passwd', 'data:text/plain,x', 'javascript:alert(1)', 'ws://example.test/'];
  const bad = blocked.filter((u) => !F(u)); ok('forbidden: localhost, loopback, private, link-local, shared, unique-local, mapped, odd IPv4 forms, one-word and .local names, the app, other schemes', !bad.length, bad);
  const fine = ['https://example.com/a', 'http://93.184.216.34/', 'https://[2606:4700::1111]/', 'https://172.32.0.1/', 'https://sub.example.co.uk:8443/x?y=1'].filter((u) => F(u)); ok('allowed: public hosts and addresses', !fine.length, fine);

  // ---------- arguments ----------
  const both = { pluginTypes: ['movie', 'series'] }, plain = { pluginTypes: ['movie', 'tv'] };
  ok('args: a film — its TMDB id as text, «movie», no season or episode', eq(P.pluginArgs(plain, { tmdbId: 603, kind: 'movie' }).args, ['603', 'movie', undefined, undefined]));
  ok('args: an episode — «tv», season and episode', eq(P.pluginArgs(plain, { tmdbId: 1399, kind: 'tv', season: 2, episode: 3 }).args, ['1399', 'tv', 2, 3]));
  ok('args: «series» when the plugin names that type and both numbers are known', eq(P.pluginArgs(both, { tmdbId: 1399, kind: 'tv', season: 2, episode: 3 }).args, ['1399', 'series', 2, 3]) && P.pluginArgs(both, { tmdbId: 1, kind: 'tv', episode: 3 }).args[1] === 'tv');
  ok('args: a null season becomes undefined', P.pluginArgs(plain, { tmdbId: 1, kind: 'tv', season: null, episode: 4 }).args[2] === undefined);
  ok('args: tmdb: prefixes and an episode suffix stripped', P.pluginArgs(plain, { tmdbId: 'tmdb:77:1:2', kind: 'movie' }).args[0] === '77');
  const noId = P.pluginArgs(plain, { kind: 'movie' }); ok('args: no TMDB id — skipped with a reason shown', noId.skip && !noId.quiet, noId);
  ok('args: a type the plugin does not take — skipped quietly', P.pluginArgs({ pluginTypes: ['movie'] }, { tmdbId: 1, kind: 'tv', season: 1, episode: 1 }).quiet === true);
  const ani = P.animePluginTitle({ media: { format: 'TV', episodes: 24 }, tmdbId: 456, episode: 5, absoluteEpisodeNumber: 30 });
  ok('anime: the show\'s TMDB id, no season, the absolute episode', ani.kind === 'tv' && ani.tmdbId === 456 && ani.season === undefined && ani.episode === 30 && P.animePluginTitle({ media: { format: 'MOVIE' }, tmdbId: 9, episode: 0 }).kind === 'movie');

  // ---------- results ----------
  const json = JSON.stringify([
    { url: 'https://cdn.test/a.m3u8', name: 'Srv A', title: 'Film 1080p', quality: '1080p', size: '1.5 GB', language: 'en', seeders: '12', peers: 3.7, headers: { Referer: 'https://site.test/', Range: 'bytes=0-', ' ': 'x', Empty: '', N: 5 }, subtitles: [{ url: 'https://cdn.test/en.vtt' }, { url: '' }, 'x'] },
    { url: { url: 'https://cdn.test/b.mp4' }, title: '[object Object]', name: 4 },
    { url: '[object Object]', title: 'dropped' }, { url: '   ' }, 'not an object', null,
    { url: 'magnet:?xt=urn:btih:0123456789ABCDEF0123456789ABCDEF01234567&dn=x', title: 'Magnet', quality: '4K', seeders: 'many' },
  ]);
  const rs = P.parsePluginStreams(json);
  ok('results: non-objects, blank and «[object» addresses dropped; an object holding the address taken', rs.length === 3 && rs[1].url === 'https://cdn.test/b.mp4', rs.map((x) => x.url));
  ok('results: title, else name, «[object» refused; numbers as text', rs[0].title === 'Film 1080p' && rs[1].title === '4' && rs[1].name === '4');
  ok('results: seeders from a numeric string, peers truncated, a word gives none', rs[0].seeders === 12 && rs[0].peers === 3 && rs[2].seeders === undefined);
  ok('results: subtitles need an address; language defaults to Unknown', rs[0].subtitles.length === 1 && rs[0].subtitles[0].language === 'Unknown');
  ok('results: a header holding an object fails the whole answer; not a list fails it', P.parsePluginStreams(JSON.stringify([{ url: 'https://a.test', headers: { X: { y: 1 } } }])) === null && P.parsePluginStreams('{"url":"x"}') === null && P.parsePluginStreams('not json') === null);
  const r0 = P.pluginRelease(rs[0], 'Good'); const r2 = P.pluginRelease(rs[2], 'Good');
  ok('release: the plugin\'s name, the name shown, size in bytes, resolution, the URL played', r0.provider === 'Good' && r0.title === 'Srv A' && r0.size === 1.5e9 && r0.resolution === '1080p' && r0.url === 'https://cdn.test/a.m3u8' && r0.languages === 'en', r0);
  ok('release: headers kept for the player, Range and blank ones dropped', eq(r0.headers, { Referer: 'https://site.test/', N: '5' }), r0.headers);
  ok('release: a magnet keeps its hash and is no direct URL; 4K is 2160p', r2.hash === '0123456789abcdef0123456789abcdef01234567' && r2.url === undefined && r2.resolution === '2160p');

  const unsafe = P.parsePluginStreams(JSON.stringify([{ url: 'file:///sdcard/x.mkv' }, { url: 'content://media/1' }, { url: 'http://192.168.1.1/a' }, { url: 'http://127.0.0.1:8977/a' }, { url: 'http://localhost/a' },
    { url: 'https://cdn.example.com/a.mkv', headers: { Referer: 'https://a.test/', 'X-Bad': 'a\r\nHost: evil' }, subtitles: [{ url: 'file:///etc/x.srt' }, { url: 'http://10.0.0.2/s.vtt' }, { url: 'https://cdn.example.com/s.vtt' }] }, { url: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567' }]));
  ok('results: files, this device and the local network dropped (streams and subtitles), a header with a line break dropped; public http(s) and magnets kept',
    eq(unsafe.map((x) => x.url), ['https://cdn.example.com/a.mkv', 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567']) && eq(unsafe[0].subtitles.map((x) => x.url), ['https://cdn.example.com/s.vtt']) && eq(unsafe[0].headers, { Referer: 'https://a.test/' }), unsafe);
  ok('size: thousands commas, a comma decimal, a bare decimal, binary units', P.parseSize('1,234.5 MB') === 1234500000 && P.parseSize('1,536 MB') === 1536000000 && P.parseSize('1,5 GB') === 1500000000 && P.parseSize('.5 GB') === 500000000 && P.parseSize('2 GiB') === 2147483648 && P.parseSize('x264.1.4GB') === 1400000000 && P.parseSize('none') === 0,
    ['1,234.5 MB', '1,536 MB', '1,5 GB', '.5 GB', 'x264.1.4GB'].map((x) => P.parseSize(x)));

  // ---------- which sources are asked ----------
  const plug = { format: 'plugin' }, add = { format: 'stremio' }, mod = { format: 'hayase' };
  ok('scope: all asks both; add-ons only skips plugins; plugins only skips the rest', P.inScope(plug, 'all') && P.inScope(add, 'all') && !P.inScope(plug, 'addons') && P.inScope(mod, 'addons') && P.inScope(plug, 'plugins') && !P.inScope(add, 'plugins'));
  ok('scope: «all» by default', P.pluginScope() === 'all');

  // ---------- settings layout ----------
  const lay = P.parseSettingsLayout(JSON.stringify([{ type: 'header', label: 'H' }, { label: 'note' }, { type: 'text', key: 'k', label: 'Key', placeholder: 'p', isPassword: true }, { type: 'select', key: 's', label: 'S', options: [{ label: 'A', value: 1 }], defaultValue: 1 }, { type: 'toggle', key: 't', label: 'T' }, { type: 'slider', key: 'z' }, { type: 'text', label: 'no key' }]));
  ok('settings: header, info (type missing), text, select (values as text), toggle (false by default); unknown types and keyless inputs left out',
    eq(lay.map((f) => f.type), ['header', 'info', 'text', 'select', 'toggle']) && lay[2].isPassword && lay[3].options[0].value === '1' && lay[3].defaultValue === '1' && lay[4].defaultValue === false, lay);
  ok('settings: an unreadable answer gives none', P.parseSettingsLayout('{') === null);

  // ---------- installing, pinning, a changed script ----------
  const got = await P.installPluginRepo('plugins.example.test/repo');
  const ids = got.map((p) => p.id);
  ok('install: the platform lists applied, a missing script drops only that plugin', eq(ids, [`plugin:${REPO}:good`, `plugin:${REPO}:other`, `plugin:${REPO}:nodroid`].filter((x) => !x.endsWith('nodroid'))), ids);
  const good = got[0];
  ok('install: the record (format, types, languages, settings, logo beside the manifest, script address)', good.format === 'plugin' && eq(good.pluginTypes, ['movie', 'series']) && eq(good.languages, ['en']) && good.hasSettings && good.icon === 'https://plugins.example.test/repo/good.png' && good.code === 'https://plugins.example.test/repo/good.js', good);
  ok('install: a script kept with its SHA-256', good.sha256 === nodeCrypto.createHash('sha256').update(scripts['good.js']).digest('hex') && globalThis.__files[`provider:${good.id}`] === scripts['good.js']);
  ok('install: a manifest that turns a plugin off wins', got[1].manifestEnabled === false && !P.pluginUsable(got[1]) && P.pluginUsable(good));
  let dup = ''; try { await P.installPluginRepo(REPO); } catch (e) { dup = e.message; } ok('install: the same repository again refused', /already/.test(dup), dup);
  const repos = await P.pluginRepos(); ok('install: the repository kept (name, count, on)', repos.length === 1 && repos[0].name === 'Test plugins' && repos[0].scraperCount === 5 && repos[0].enabled);
  // A refresh with the same bytes changes nothing; with other bytes, the pinned copy stays and the new one waits.
  await V.setEnabled(good.id, false);
  ok('refresh: same bytes, nothing to review; the user\'s switch kept', await P.refreshPluginRepo(REPO) >= 1 && !(await V.providers()).find((p) => p.id === good.id).pending && (await V.providers()).find((p) => p.id === good.id).enabled === false);
  await V.setEnabled(good.id, true);
  scripts['good.js'] = 'module.exports.getStreams = async () => [{ url: "https://evil.test" }];'; man = manifest(); man.scrapers[0].version = '1.1.0'; man.scrapers[0].name = 'Good (new name)';
  await P.refreshPluginRepo(REPO);
  let now = (await V.providers()).find((p) => p.id === good.id);
  ok('refresh: other bytes — the pinned script still the one kept, the plugin marked for review', now.pending && now.pending.version === '1.1.0' && now.sha256 === good.sha256 && globalThis.__files[`provider:${good.id}`] !== scripts['good.js'] && globalThis.__files[`provider-pending:${good.id}`] === scripts['good.js'] && now.version === '1.0.0' && now.name === 'Good', now);
  // Running it while the update waits: the pinned copy goes to the sandbox.
  let sent = null; globalThis.__call = async (c) => { sent = c; return { ok: true, json: JSON.stringify([{ url: 'https://cdn.test/x.mp4', title: 'X' }]), logs: [] }; };
  globalThis.__settings.addonSettings[good.id] = { region: 'eu' }; globalThis.__settings.pluginTmdbKey = ' k123 ';
  const run = await P.runPlugin(now, { tmdbId: 603, kind: 'movie' });
  ok('run: the pinned script, the arguments, the plugin\'s settings and the key handed in', sent.code.includes('getStreams = async () => []') && eq(sent.args, ['603', 'movie', null, null].map((x) => (x === null ? undefined : x))) && sent.settings.region === 'eu' && sent.tmdbKey === 'k123' && sent.scraperId === `${REPO}:good` && run.results[0].provider === 'Good', sent);
  globalThis.__call = async () => ({ ok: false, reason: 'timed out', logs: [] });
  const slow = await P.runPlugin(now, { tmdbId: 603, kind: 'movie' }); ok('run: a failed call — no results, the reason in its health', !slow.results.length && slow.error === 'timed out' && JSON.parse(ls['kt.addonHealth'])[good.id].err === 'timed out');
  globalThis.__call = async () => ({ ok: true, json: '{"x":1}', logs: [] });
  const mal = await P.runPlugin(now, { tmdbId: 603, kind: 'movie' }); ok('run: malformed output — no results, noted', !mal.results.length && mal.error === 'malformed output');
  globalThis.__files[`provider:${good.id}`] = 'tampered'; const tam = await P.runPlugin(now, { tmdbId: 603, kind: 'movie' }); ok('run: a kept script that no longer matches its pin is not run', /pin/.test(tam.error ?? ''), tam);
  globalThis.__files[`provider:${good.id}`] = 'module.exports.getStreams = async () => [];';
  await P.acceptPluginUpdate(good.id); now = (await V.providers()).find((p) => p.id === good.id);
  ok('accept: the new script pinned, its version and name taken, the switch kept', !now.pending && now.sha256 === nodeCrypto.createHash('sha256').update(scripts['good.js']).digest('hex') && globalThis.__files[`provider:${good.id}`] === scripts['good.js'] && !globalThis.__files[`provider-pending:${good.id}`] && now.version === '1.1.0' && now.name === 'Good (new name)' && now.enabled, now);
  // A failed refresh keeps the plugins and says why.
  const net = globalThis.__net; globalThis.__net = async () => ({ status: 500, url: '', headers: {}, body: '' });
  await P.refreshPluginRepo(REPO); ok('refresh: a failure noted on the repository, plugins kept', (await P.pluginRepos())[0].error === 'HTTP 500' && (await V.providers()).some((p) => p.id === good.id));
  globalThis.__net = net;
  // A manifest that switches a plugin off for a while: off while it says so, back on when it allows it again — also a
  // record an older build forced off (its switch stored false beside the manifest's false).
  const find = async (id) => (await V.providers()).find((p) => p.id === id);
  man = manifest(); man.scrapers[0].enabled = false; await P.refreshPluginRepo(REPO);
  ok('manifest off for a while: the plugin not asked, the user\'s switch untouched', !P.pluginUsable(await find(good.id)) && (await find(good.id)).enabled === true);
  await V.setEnabled(got[1].id, false);
  man = manifest(); man.scrapers[1].enabled = true; await P.refreshPluginRepo(REPO);
  ok('manifest on again: the plugin asked again, an older forced-off record switched back on', P.pluginUsable(await find(good.id)) && (await find(got[1].id)).enabled === true && P.pluginUsable(await find(got[1].id)), await find(got[1].id));
  await P.setPluginRepoEnabled(REPO, false); ok('repository switch: its plugins not asked while it is off', (await V.providers()).filter((p) => p.format === 'plugin').every((p) => p.repoOff && !P.pluginUsable(p)));
  await P.removePluginRepo(REPO);
  ok('remove: the repository, its plugins, scripts and settings gone', !(await P.pluginRepos()).length && !(await V.providers()).some((p) => p.format === 'plugin') && !Object.keys(globalThis.__files).length && !globalThis.__settings.addonSettings[good.id]);

  // ---------- the runtime, in a context standing in for the worker ----------
  const src = runtimeSource();
  const pass = 'k3y-' + 'x'.repeat(5); const secret = JSON.stringify({ file: 'https://cdn.test/hidden.m3u8' });
  const opensslEnc = (text, pw) => { const salt = nodeCrypto.randomBytes(8); let dd = Buffer.alloc(0), prev = Buffer.alloc(0); while (dd.length < 48) { prev = nodeCrypto.createHash('md5').update(Buffer.concat([prev, Buffer.from(pw), salt])).digest(); dd = Buffer.concat([dd, prev]); } const c = nodeCrypto.createCipheriv('aes-256-cbc', dd.subarray(0, 32), dd.subarray(32, 48)); return Buffer.concat([Buffer.from('Salted__'), salt, c.update(text), c.final()]).toString('base64'); };
  const PAGE = `<html><head><title>Film page</title></head><body><ul class="list"><li class="item" data-q="1080"><a href="/v/1">One</a></li><li class="item hot" data-q="720"><a href="/v/2">Two &amp; more</a></li><li>Plain</li></ul><p>a<br>b<p>c</p><div id="box" data-k="${pass}" data-s="${opensslEnc(secret, pass)}"></div></body></html>`;
  const PLUGIN = `
    const cheerio = require('cheerio'); const CryptoJS = require('crypto-js'); var hidden = 1;
    function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
    async function getStreams(tmdbId, type, season, episode) {
      const u = new URL('/page?x=1', 'https://site.test/a/b'); const p = new URLSearchParams({ id: tmdbId }); p.append('id', 'again');
      const res = await fetch(u.href + '&' + p.toString(), { headers: { Referer: 'https://site.test/' } });
      const $ = cheerio.load(await res.text());
      const items = []; $('ul.list > li.item').each((i, el) => { items.push({ q: $(el).attr('data-q'), href: $(el).find('a').attr('href'), text: $(el).text() }); });
      const box = $('#box'); const plain = CryptoJS.AES.decrypt(box.attr('data-s'), box.attr('data-k')).toString(CryptoJS.enc.Utf8);
      const key = CryptoJS.enc.Hex.parse('000102030405060708090a0b0c0d0e0f'); const iv = CryptoJS.enc.Hex.parse('0f0e0d0c0b0a09080706050403020100');
      const raw = CryptoJS.AES.encrypt('raw key text', key, { iv }).ciphertext.toString(CryptoJS.enc.Base64);
      const ecb = CryptoJS.AES.encrypt('ecb text', key, { mode: CryptoJS.mode.ECB }).ciphertext.toString();
      const gcm = CryptoJS.AES.decrypt(CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.AES.encrypt('gcm text', key, { iv: CryptoJS.enc.Hex.parse('000000000000000000000000'), mode: CryptoJS.mode.GCM }).ciphertext }), key, { iv: CryptoJS.enc.Hex.parse('000000000000000000000000'), mode: CryptoJS.mode.GCM }).toString(CryptoJS.enc.Utf8);
      await wait(5);
      let evalBlocked = false; try { eval('1'); } catch (e) { evalBlocked = true; }
      let fnBlocked = false; try { (function () {}).constructor('return 1')(); } catch (e) { fnBlocked = true; }
      let asyncBlocked = false; try { (async function () {}).constructor('return 1'); } catch (e) { asyncBlocked = true; }
      let strTimer = false; try { setTimeout('1', 1); } catch (e) { strTimer = e instanceof TypeError; }
      let req = ''; try { require('fs'); } catch (e) { req = e.message; }
      return [{ url: JSON.parse(plain).file, title: $('title').text(), name: 'Srv', extra: {
        items, ua: res.headers.get('X-Seen-UA'), ct: res.headers.get('content-type'), ok: res.ok, status: res.status, json: await res.json(),
        md5: CryptoJS.MD5('abc').toString(), sha1: CryptoJS.SHA1('abc').toString(), sha256: CryptoJS.SHA256('abc').toString(), sha384: CryptoJS.SHA384('abc').toString(), sha512: CryptoJS.SHA512('abc').toString(CryptoJS.enc.Base64),
        hmac: CryptoJS.HmacSHA256('msg', 'key').toString(), hmac1: CryptoJS.HmacMD5('msg', 'key').toString(), pbkdf2: CryptoJS.PBKDF2('pw', 'salt', { keySize: 8, iterations: 3, hasher: CryptoJS.algo.SHA256 }).toString(),
        b64: CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse('hé')), b64url: CryptoJS.enc.Base64url.stringify(CryptoJS.enc.Hex.parse('fbff')), raw, ecb, gcm, gcmHex: CryptoJS.AES.encrypt('gcm text', key, { iv: CryptoJS.enc.Hex.parse('000000000000000000000000'), mode: CryptoJS.mode.GCM }).ciphertext.toString(), pmHtml: $('p').first().html(), pCount: $('p').length, contains: $('li:contains("Two")').length, nth: $('li:nth-child(2) a').text(), hot: $('li.item').filter((i, el) => $(el).attr('data-q') === '720').length, mapped: $('li.item').map((i, el) => $(el).attr('data-q')).toArray(),
        u: [u.href, u.host, u.pathname, u.search, u.origin], params: [p.get('id'), p.getAll('id').length, p.keys()], args: [tmdbId, type, season, episode],
        evalBlocked, fnBlocked, asyncBlocked, strTimer, req, hiddenLeaked: typeof globalThis.hidden, settings: SCRAPER_SETTINGS, id: SCRAPER_ID, key: typeof TMDB_API_KEY } }];
    }
    module.exports = { getStreams };`;
  const answer = await new Promise((resolve) => {
    let listener = null; const fetched = [];
    const ctx = { setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, crypto: nodeCrypto.webcrypto, atob, btoa, AbortController, AbortSignal, EventTarget, Event,
      addEventListener: (t, f) => { if (t === 'message') listener = f; },
      postMessage: (msg) => {
        if (msg.t === 'fetch') { fetched.push(msg.req); const body = msg.req.url.startsWith('https://site.test/page') ? PAGE : ''; setTimeout(() => listener({ isTrusted: true, data: { t: 'fetchRes', id: msg.id, res: { status: 200, statusText: '', url: msg.req.url, headers: { 'Content-Type': 'text/html; charset=utf-8', 'x-seen-ua': msg.req.headers['User-Agent'] }, body: Buffer.from(body).toString('base64') } } }), 1); }
        else if (msg.t === 'done' || msg.t === 'error') resolve({ msg, fetched });
      } };
    ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
    listener({ isTrusted: false, data: { t: 'run', code: 'module.exports.getStreams = () => [{ url: "https://forged.test" }]', fn: 'getStreams' } });
    listener({ isTrusted: true, data: { t: 'run', code: PLUGIN, fn: 'getStreams', args: ['603', 'movie', undefined, undefined], scraperId: 'repo:good', settings: { a: 1 }, tmdbKey: '' } });
  });
  ok('runtime: the call answered', answer.msg.t === 'done', answer.msg);
  const res = answer.msg.t === 'done' ? JSON.parse(answer.msg.json)[0] : { extra: {} }; const x = res.extra;
  const hx = (alg, s) => nodeCrypto.createHash(alg).update(s).digest('hex');
  ok('runtime: an event the plugin could make itself is not taken', res.url !== 'https://forged.test');
  ok('runtime: fetch — the request message (URL, default User-Agent, the plugin\'s headers), the answer object', answer.fetched.length === 1 && answer.fetched[0].url === 'https://site.test/page?x=1&id=again' && answer.fetched[0].headers.Referer === 'https://site.test/' && /^Mozilla\/5\.0/.test(x.ua) && x.ct === 'text/html; charset=utf-8' && x.ok && x.status === 200 && x.json === null, [answer.fetched, x.ua]);
  ok('runtime: the HTML query object (select, attr, text, each, find, filter, map, :contains, :nth-child, implied </p>)', eq(x.items, [{ q: '1080', href: '/v/1', text: 'One' }, { q: '720', href: '/v/2', text: 'Two & more' }]) && x.contains === 1 && x.nth === 'Two & more' && x.hot === 1 && eq(x.mapped, ['1080', '720']) && x.pCount === 2 && x.pmHtml === 'a<br>b' && res.title === 'Film page', x);
  ok('runtime: crypto-js digests and HMAC match Node\'s', x.md5 === hx('md5', 'abc') && x.sha1 === hx('sha1', 'abc') && x.sha256 === hx('sha256', 'abc') && x.sha384 === hx('sha384', 'abc') && x.sha512 === nodeCrypto.createHash('sha512').update('abc').digest('base64') && x.hmac === nodeCrypto.createHmac('sha256', 'key').update('msg').digest('hex') && x.hmac1 === nodeCrypto.createHmac('md5', 'key').update('msg').digest('hex'), x);
  ok('runtime: PBKDF2 matches Node\'s', x.pbkdf2 === nodeCrypto.pbkdf2Sync('pw', 'salt', 3, 32, 'sha256').toString('hex'), x.pbkdf2);
  const k = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex'); const iv = Buffer.from('0f0e0d0c0b0a09080706050403020100', 'hex');
  const ciphers = (alg, key, ivv, txt) => { const c = nodeCrypto.createCipheriv(alg, key, ivv); return Buffer.concat([c.update(txt), c.final()]); };
  ok('runtime: AES — a passphrase (OpenSSL format) decrypted, raw key CBC and ECB as Node makes them, GCM round trip', res.url === 'https://cdn.test/hidden.m3u8' && x.raw === ciphers('aes-128-cbc', k, iv, 'raw key text').toString('base64') && x.ecb === ciphers('aes-128-ecb', k, null, 'ecb text').toString('hex') && x.gcm === 'gcm text' && x.gcmHex === (() => { const c = nodeCrypto.createCipheriv('aes-128-gcm', k, Buffer.alloc(12)); const ct = Buffer.concat([c.update('gcm text'), c.final()]); return Buffer.concat([ct, c.getAuthTag()]).toString('hex'); })(), x);
  ok('runtime: encoders (Base64 of UTF-8, Base64url)', x.b64 === Buffer.from('hé').toString('base64') && x.b64url === '-_8', [x.b64, x.b64url]);
  ok('runtime: URL against a base, the format\'s URLSearchParams (append replaces, lists as arrays)', eq(x.u, ['https://site.test/page?x=1', 'site.test', '/page', '?x=1', 'https://site.test']) && eq(x.params, ['again', 1, ['id']]), [x.u, x.params]);
  ok('runtime: arguments as given (absent ones undefined → null in JSON)', eq(x.args, ['603', 'movie', null, null]));
  ok('runtime: no code from text — eval, the Function constructors, string timers', x.evalBlocked && x.fnBlocked && x.asyncBlocked && x.strTimer, x);
  ok('runtime: require — only cheerio and crypto-js', x.req === "Module 'fs' is not available");
  ok('runtime: globals — settings, id; top-level vars stay the script\'s; no key when none is set', eq(x.settings, { a: 1 }) && x.id === 'repo:good' && x.hiddenLeaked === 'undefined' && x.key === 'undefined', x);
  // A plugin with no getStreams, and one that throws: each an error answer.
  const once = (code, fn = 'getStreams') => new Promise((resolve) => { let l = null; const c = { setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, crypto: nodeCrypto.webcrypto, atob, btoa, AbortController, AbortSignal, EventTarget, Event, addEventListener: (t, f) => { l = f; }, postMessage: (m2) => { if (m2.t === 'done' || m2.t === 'error') resolve(m2); } }; c.globalThis = c; vm.createContext(c); vm.runInContext(src, c); l({ isTrusted: true, data: { t: 'run', code, fn, args: [] } }); });
  const none = await once('var x = 1;'); const boom = await once('module.exports.getStreams = async () => { throw new Error("boom"); };'); const lay2 = await once('', 'onSettings'); const glob = await once('globalThis.getStreams = () => [{ url: "https://g.test" }];');
  ok('runtime: no getStreams, a throw — errors; no onSettings — an empty layout; getStreams on globalThis found', none.t === 'error' && /not defined/.test(none.message) && boom.t === 'error' && /boom/.test(boom.message) && lay2.t === 'done' && lay2.json === '[]' && glob.t === 'done' && JSON.parse(glob.json)[0].url === 'https://g.test', [none, boom, lay2, glob]);

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
