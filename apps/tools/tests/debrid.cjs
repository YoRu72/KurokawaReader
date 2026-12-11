// The Debrid add-on. First its clients by themselves (src/debrid, ported from Harbor), the services' APIs faked:
// TorBox's cache check in batches of 25 (null or false not cached, a failed batch nothing cached), a torrent already
// on the account reused and its copies removed, a hoster link made a web download before its link is asked for;
// Real-Debrid's files chosen only once the magnet is converted (the episode alone when playing); Debrid-Link (its
// cache asked 20 hashes at a time, a magnet added async and watched until done — the episode's file played —, one not
// cached let go, the account's premium left read, a key page for every service); an account active, expiring within
// 7 days, or expired; 401/402/429 and a
// dead network turned into the user's words. Then in a browser: Real-Debrid stubbed; a magnet sent through it from
// the add sheet, the cloud watched until ready, the files queued as HTTP downloads on the (faked) engine; the Cloud sheet.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const STUBS = {
  http: `export const request = (url, init = {}) => globalThis.__req(url, init);`,
  addons: `export const loadIndex = async () => ({ addons: [{ id: 'debrid' }] }); export const addonSettings = () => globalThis.__keys;`,
  settings: `export const getSettings = () => ({ addons: ['debrid'] });`,
  i18n: `export const t = (k, v) => k + (v ? JSON.stringify(v) : '');`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
async function unit() {
  const out = await esb.build({ stdin: { contents: `export * from './debrid/index';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { debridMessage, debridServices, accountHealth, DEBRID_KEY_PAGES } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const make = async (id, key) => { globalThis.__keys = { preferred: id, [`${id}Key`]: key }; return (await debridServices())[0]; };
  let calls = []; let handler = () => ({ status: 404, body: '{}' });
  globalThis.__req = async (url, init) => { calls.push({ url, method: init.method || 'GET', body: init.body || '' }); const r = await handler(url, init); return { status: r.status ?? 200, url, headers: {}, body: typeof r.body === 'string' ? r.body : JSON.stringify(r.json) }; };
  const sig = () => new AbortController().signal;
  const H = (n) => n.toString(16).padStart(40, '0');

  // ---------- TorBox ----------
  const tb = await make('torbox', 'TBKEY'); ok('TorBox made from its key', tb && tb.id === 'torbox', tb && tb.id);
  const hashes = Array.from({ length: 60 }, (_, i) => H(i + 1));
  calls = []; handler = (u) => { const q = new URL(u).searchParams; const hs = q.getAll('hash'); if (hs.includes(H(30))) return { status: 500, json: { detail: 'boom' } }; const data = {}; for (const h of hs) data[h] = h === H(2) ? null : h === H(3) ? false : { name: 'x', hash: h }; return { json: { success: true, data } }; };
  let r = await tb.cacheCheck(hashes, sig());
  const sizes = calls.map((c) => new URL(c.url).searchParams.getAll('hash').length);
  ok('TorBox: checked in batches of 25, as repeated hash= with format=object&list_files=false', JSON.stringify(sizes) === '[25,25,10]' && calls.every((c) => /format=object/.test(c.url) && /list_files=false/.test(c.url)), sizes);
  ok('TorBox: null and false are not cached; a failed batch counts as nothing cached', r.ok && r.data[H(1)] === true && !(H(2) in r.data) && !(H(3) in r.data) && !(H(30) in r.data) && !(H(26) in r.data) && r.data[H(51)] === true && Object.keys(r.data).length === 25 - 2 + 10, Object.keys(r.data).length);

  const HASH = H(0xabc); const mag = `magnet:?xt=urn:btih:${HASH}&dn=Show`;
  calls = []; handler = (u, init) => {
    if (u.includes('/torrents/mylist?bypass_cache=true')) return { json: { success: true, data: [{ id: 5, hash: HASH, download_state: 'downloading', progress: 0.2 }, { id: 7, hash: HASH.toUpperCase(), download_finished: true, download_present: true }, { id: 9, hash: HASH, download_state: 'stalled (no seeds)' }, { id: 1, hash: H(1), download_finished: true }] } };
    if (u.includes('/torrents/controltorrent')) return { json: { success: true } };
    if (u.includes('/torrents/mylist?id=7')) return { json: { success: true, data: { id: 7, hash: HASH, download_finished: true, files: [{ id: 0, name: 'Show/Show.S01E01.mkv', short_name: 'Show.S01E01.mkv', size: 900 }, { id: 1, name: 'Show/Show.S01E02.mkv', short_name: 'Show.S01E02.mkv', size: 800 }, { id: 2, name: 'Show/sample.mkv', short_name: 'sample.mkv', size: 10 }] } } };
    if (u.includes('/torrents/requestdl')) return { json: { success: true, data: `https://tb.example/dl/${new URL(u).searchParams.get('file_id')}` } };
    if (u.includes('/torrents/createtorrent')) return { json: { success: true, data: { torrent_id: 99 } } };
    return { status: 404, json: {} };
  };
  r = await tb.playableUrl(mag, undefined, sig(), { season: 1, episode: 2 });
  await new Promise((res) => setTimeout(res, 20));
  const deleted = calls.filter((c) => c.url.includes('controltorrent')).map((c) => JSON.parse(c.body).torrent_id).sort();
  ok('TorBox: the finished torrent already on the account reused (none created)', r.ok && !calls.some((c) => c.url.includes('createtorrent')), r);
  ok('TorBox: the episode asked for picked from the pack', r.ok && r.data.url === 'https://tb.example/dl/1' && r.data.name === 'Show.S01E02.mkv', r.data);
  ok('TorBox: its copies removed', JSON.stringify(deleted) === '[5,9]', deleted);
  ok('TorBox: requestdl with token, torrent_id, file_id and zip_link=false', calls.some((c) => /requestdl\?token=TBKEY&torrent_id=7&file_id=1&zip_link=false/.test(c.url)));
  calls = []; r = await tb.queueCache(mag, sig());
  ok('TorBox: queueCache reuses it too', r.ok && r.data.id === '7' && !calls.some((c) => c.url.includes('createtorrent')), r);
  const tb2 = await make('torbox', 'TB2');
  calls = []; handler = (u) => u.includes('/torrents/mylist?bypass_cache=true') ? { json: { success: true, data: [] } } : u.includes('createtorrent') ? { json: { success: true, data: { queued_id: 41 } } } : { status: 404, json: {} };
  r = await tb2.queueCache(H(5), sig()); const cr = calls.find((c) => c.url.includes('createtorrent'));
  ok('TorBox: queueCache adds a new one queued, the magnet built from the hash', r.ok && r.data.id === '41' && /as_queued=true/.test(cr.body) && /allow_zip=false/.test(cr.body) && decodeURIComponent(cr.body).includes(`magnet:?xt=urn:btih:${H(5)}`) && !/seed=/.test(cr.body), cr && cr.body);

  let polls = 0; calls = []; handler = (u) => {
    if (u.includes('/webdl/createwebdownload')) return { json: { success: true, data: { webdownload_id: 314 } } };
    if (u.includes('/webdl/mylist?id=314')) { polls++; return { json: { success: true, data: { id: 314, name: 'file.zip', download_finished: polls > 1, files: [{ id: 3, short_name: 'file.zip', size: 55 }] } } }; }
    if (u.includes('/webdl/requestdl')) return { json: { success: true, data: 'https://tb.example/web/314' } };
    return { status: 404, json: {} };
  };
  r = await tb.unrestrict('https://hoster.example/abc');
  const order = calls.map((c) => new URL(c.url).pathname.split('/').slice(-2).join('/'));
  ok('TorBox hoster link: the web download created first, waited for, then its link asked for', r.ok && r.data.url === 'https://tb.example/web/314' && order[0] === 'webdl/createwebdownload' && order[order.length - 1] === 'webdl/requestdl' && /web_id=314/.test(calls[calls.length - 1].url) && /link=https%3A%2F%2Fhoster/.test(calls[0].body), order);

  // ---------- Debrid-Link ----------
  const dl = await make('debridlink', 'DLKEY'); ok('Debrid-Link made from its key', dl && dl.id === 'debridlink' && dl.name === 'Debrid-Link', dl && dl.id);
  calls = []; handler = (u) => { const hs = decodeURIComponent(new URL(u).searchParams.get('url')).split(','); const value = {}; for (const h of hs) if (h !== H(2)) value[h] = { name: 'x', hash: h }; return { json: { success: true, value } }; };
  r = await dl.cacheCheck(hashes.slice(0, 45), sig());
  ok('Debrid-Link: cache asked 20 at a time (/seedbox/cached?url=a,b,…), with the key as a bearer token', JSON.stringify(calls.map((c) => decodeURIComponent(new URL(c.url).searchParams.get('url')).split(',').length)) === '[20,20,5]' && calls.every((c) => c.url.startsWith('https://debrid-link.com/api/v2/seedbox/cached')) && r.ok && Object.keys(r.data).length === 44 && !(H(2) in r.data), calls.length);
  let lpolls = 0; calls = []; handler = (u, init) => {
    if (u.endsWith('/seedbox/add')) return { json: { success: true, value: { id: 'sb1', status: 2 } } };
    if (u.includes('/seedbox/list?ids=sb1')) { lpolls++; return { json: { success: true, value: [{ id: 'sb1', status: lpolls > 1 ? 6 : 2, downloadPercent: lpolls > 1 ? 100 : 50, files: [{ id: 'f0', name: 'Show.S01E01.mkv', size: 900, downloadUrl: 'https://dl.example/f0' }, { id: 'f1', name: 'Show.S01E02.mkv', size: 800, downloadUrl: 'https://dl.example/f1' }] }] } }; }
    return { status: 404, json: {} };
  };
  r = await dl.playableUrl(H(9), undefined, sig(), { season: 1, episode: 2 });
  const addCall = calls.find((c) => c.url.endsWith('/seedbox/add'));
  ok('Debrid-Link: the magnet added async, watched until done, the episode\'s file\'s link', r.ok && r.data.url === 'https://dl.example/f1' && r.data.name === 'Show.S01E02.mkv' && /async=true/.test(addCall.body) && decodeURIComponent(addCall.body).includes(`magnet:?xt=urn:btih:${H(9)}`) && lpolls === 2, r);
  calls = []; handler = (u, init) => u.endsWith('/seedbox/add') ? { json: { success: true, value: { id: 'sb2' } } } : u.includes('/seedbox/list?ids=sb2') ? { json: { success: true, value: [{ id: 'sb2', status: 100 }] } } : u.includes('/seedbox/sb2/remove') ? { json: { success: true } } : { status: 404, json: {} };
  r = await dl.playableUrl(H(10), undefined, sig());
  await new Promise((res) => setTimeout(res, 20));
  ok('Debrid-Link: an error on the service: failed, the seedbox removed', !r.ok && calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/seedbox/sb2/remove')), r);
  calls = []; handler = () => ({ json: { success: true, value: { username: 'u1', accountType: 1, premiumLeft: 3 * 86400 + 100 } } });
  r = await dl.account(sig());
  ok('Debrid-Link: the account — name, premium, its end from the seconds left', r.ok && r.data.user === 'u1' && r.data.premium && Math.abs(Date.parse(r.data.expires) - (Date.now() + (3 * 86400 + 100) * 1000)) < 5000, r);
  handler = () => ({ status: 401, json: { success: false, error: 'badToken' } });
  r = await dl.account(sig()); ok('Debrid-Link: a refused key is «unauthorized»', !r.ok && r.code === 'unauthorized', r);
  const now = Date.now(); const iso = (d) => new Date(now + d * 864e5).toISOString();
  ok('account state: active (more than 7 days), expiring (7 or fewer), expired (past, or not premium)', accountHealth({ user: 'a', premium: true, expires: iso(30) }, now).status === 'active' && accountHealth({ user: 'a', premium: true }, now).status === 'active'
    && JSON.stringify(accountHealth({ user: 'a', premium: true, expires: iso(3.5) }, now)) === '{"status":"expiring","daysLeft":3}' && accountHealth({ user: 'a', premium: true, expires: iso(-1) }, now).status === 'expired' && accountHealth({ user: 'a', premium: false }, now).status === 'expired');
  ok('a key page for every service', ['realdebrid', 'alldebrid', 'premiumize', 'torbox', 'debridlink'].every((k) => /^https:\/\//.test(DEBRID_KEY_PAGES[k])));

  // ---------- Real-Debrid ----------
  const rd = await make('realdebrid', 'RDK');
  const rdFiles = [{ id: 1, path: '/Show/Show.S01E01.mkv', bytes: 900 }, { id: 2, path: '/Show/Show.S01E02.mkv', bytes: 800 }, { id: 3, path: '/Show/info.nfo', bytes: 1 }];
  let st = []; let chosen = null; calls = []; handler = (u, init) => {
    if (u.endsWith('/torrents/addMagnet')) return { status: 201, json: { id: 'R1' } };
    if (u.includes('/torrents/info/R1')) { const s = st.length > 1 ? st.shift() : st[0]; return { json: { id: 'R1', filename: 'Show', hash: HASH, bytes: 1700, progress: s === 'downloaded' ? 100 : 0, status: s, files: rdFiles.map((f) => ({ ...f, selected: chosen && chosen.includes(String(f.id)) ? 1 : 0 })), links: s === 'downloaded' ? chosen.map((id) => `https://real-debrid.com/d/${id}`) : [] } }; }
    if (u.includes('/torrents/selectFiles/R1')) { chosen = new URLSearchParams(init.body).get('files').split(','); return { status: 204, body: '' }; }
    if (u.endsWith('/unrestrict/link')) { const l = new URLSearchParams(init.body).get('link'); return { json: { download: l.replace('real-debrid.com/d', 'dl.rd'), filename: 'E.mkv', filesize: 800 } }; }
    if (u.includes('/torrents/delete/')) return { status: 204, body: '' };
    return { status: 404, json: {} };
  };
  st = ['magnet_conversion', 'magnet_conversion', 'waiting_files_selection', 'downloaded'];
  r = await rd.playableUrl(mag, undefined, sig(), { season: 1, episode: 2 });
  const selAt = calls.findIndex((c) => c.url.includes('selectFiles')); const infosBefore = calls.slice(0, selAt).filter((c) => c.url.includes('/info/')).length;
  ok('Real-Debrid playing: files chosen only once converted (after 3 looks), the episode alone', selAt > 0 && infosBefore === 3 && JSON.stringify(chosen) === '["2"]', { infosBefore, chosen });
  ok('Real-Debrid playing: its link unrestricted', r.ok && r.data.url === 'https://dl.rd/2', r);
  chosen = null; calls = []; st = ['waiting_files_selection', 'downloading'];
  r = await rd.playableUrl(mag, undefined, sig(), { season: 1, episode: 1 });
  ok('Real-Debrid playing: not cached → not-cached, the torrent deleted', !r.ok && r.code === 'not-cached' && calls.some((c) => c.method === 'DELETE' && c.url.includes('/torrents/delete/R1')), r);
  chosen = null; calls = []; st = ['waiting_files_selection', 'downloading'];
  const ad = await rd.addMagnet(mag); const tinfo = await rd.torrent('R1');
  ok('Real-Debrid download: the whole torrent taken once it waits for a choice (as before)', ad.ok && ad.data === 'R1' && JSON.stringify(chosen) === '["all"]' && tinfo.ok && tinfo.data.status === 'downloading', { chosen, tinfo });
  ok('Real-Debrid: no cache check (the service closed it)', (await rd.cacheCheck([HASH], sig())).ok && calls.every((c) => !/instantAvailability/.test(c.url)));

  // ---------- codes → words ----------
  for (const [status, body, code, key] of [[401, { error: 'bad_token' }, 'unauthorized', 'debridErrUnauthorized'], [403, { error: 'permission_denied (subscription)' }, 'not-premium', 'debridErrNotPremium'], [402, {}, 'not-premium', 'debridErrNotPremium'], [429, {}, 'rate-limited', 'debridErrRateLimited']]) {
    handler = () => ({ status, json: body }); const a = await rd.account();
    ok(`HTTP ${status} → ${code} → ${key}`, !a.ok && a.code === code && debridMessage('Real-Debrid', a) === `${key}{"service":"Real-Debrid"}`, a);
  }
  handler = () => ({ json: { success: false, error: 'BAD_TOKEN', detail: 'Invalid token' } }); let a = await tb.account();
  ok('TorBox BAD_TOKEN in a 200 → unauthorized', !a.ok && a.code === 'unauthorized', a);
  handler = () => { throw new Error('offline'); }; a = await tb.account();
  ok('a dead network → network → its words', !a.ok && a.code === 'network' && debridMessage('TorBox', a).startsWith('debridErrNetwork'), a);
  handler = () => ({ body: '<html>' }); a = await tb.account();
  ok('an unreadable answer → parse', !a.ok && a.code === 'parse', a);
  const ac = new AbortController(); handler = () => new Promise(() => {}); const pend = tb.account(ac.signal); ac.abort(); a = await pend;
  ok('stopped by its signal → aborted', !a.ok && a.code === 'aborted', a);
  a = { ok: false, code: 'magnet-error', status: 0 };
  ok('another code is shown as it is', debridMessage('X', a) === 'debridErrOther{"service":"X","code":"magnet-error"}');

  const ep = await esb.build({ stdin: { contents: `export { pickFile } from './debrid/episode';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error' });
  const { pickFile } = await import('data:text/javascript;base64,' + Buffer.from(ep.outputFiles[0].text).toString('base64'));
  // ---------- pickFile: the asked episode, or none — never another episode (a live test's real names) ----------
  const VF = (n, s = 100) => ({ n, s }); const nm = (x) => x.n, sz = (x) => x.s;
  ok('pickFile: a single file of another episode (S01E1163 for 1162) → none', pickFile([VF('One.Piece.S01E1163.1080p.CR.WEB-DL.mkv')], nm, sz, undefined, { season: 1, episode: 1162 }) === null);
  ok('pickFile: its own episode → it', pickFile([VF('One.Piece.S01E1163.1080p.CR.WEB-DL.mkv')], nm, sz, undefined, { season: 1, episode: 1163 })?.n === 'One.Piece.S01E1163.1080p.CR.WEB-DL.mkv');
  ok('pickFile: S01E09 for episode 10 → none', pickFile([VF('DARK MACHINE THE ANIMATION S01E09 1080p.mkv')], nm, sz, undefined, { season: 1, episode: 10 }) === null);
  ok('pickFile: a single unnumbered video → it (largest-file fallback)', pickFile([VF('movie.mkv', 900), VF('info.nfo', 1)], nm, sz, undefined, { season: 1, episode: 3 })?.n === 'movie.mkv');
  ok('pickFile: a single anime-numbered video → it', pickFile([VF('[SubsPlease] Kanata kara - 09 (1080p).mkv')], nm, sz, undefined, { season: 1, episode: 9 })?.n.includes('09'));
  const pack = [1, 2, 3].map((i) => VF(`Show/Show.S01E0${i}.mkv`, 100 + i));
  ok('pickFile: a pack without the episode → none, not the largest', pickFile(pack, nm, sz, undefined, { season: 1, episode: 7 }) === null);
  ok('pickFile: a pack with it → it', pickFile(pack, nm, sz, undefined, { season: 1, episode: 2 })?.n === 'Show/Show.S01E02.mkv');
  const apack = [1, 2, 3].map((i) => VF(`[Lumen] Starlit Cafe - 0${i} [1080p].mkv`, 100 + i));
  ok('pickFile: an anime pack by its own numbering', pickFile(apack, nm, sz, undefined, { season: 1, episode: 2 })?.n.includes('- 02') && pickFile(apack, nm, sz, undefined, { season: 1, episode: 5 }) === null);
  ok('pickFile: no episode asked → the largest video, as before', pickFile(pack, nm, sz, undefined)?.n === 'Show/Show.S01E03.mkv');
}
(async () => {
  await unit();
  if (process.argv.includes('--unit')) process.exit(fails ? 1 : 0);   // (the clients alone, no browser)
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: /\.mjs$/.test(f) ? 'text/plain' : (MIME[path.extname(f)] || 'application/octet-stream') }); });  // (GitHub serves .mjs as text/plain)
  let polls = 0; let rdSel = null;
  await p.route('https://api.real-debrid.com/**', (r) => { const u = r.request().url(); const auth = r.request().headers().authorization; if (auth !== 'Bearer RDKEY') return r.fulfill({ status: 401, json: { error: 'bad_token' } });
    if (u.endsWith('/user')) return r.fulfill({ json: { username: 'maomao', type: 'premium', expiration: '2027-01-01T00:00:00Z' } });
    if (u.includes('/torrents/addMagnet')) return r.fulfill({ json: { id: 'RD1', uri: 'x' } });
    if (u.includes('/torrents/selectFiles')) { rdSel = new URLSearchParams(r.request().postData() || '').get('files'); return r.fulfill({ status: 204, body: '' }); }
    if (u.includes('/torrents/info/RD1') && !rdSel) return r.fulfill({ json: { id: 'RD1', filename: 'Show.S01', hash: 'abc', bytes: 2000, progress: 0, status: 'waiting_files_selection', files: [{ id: 1, path: '/Show.S01/E01.mkv', bytes: 1000, selected: 0 }, { id: 2, path: '/Show.S01/E02.mkv', bytes: 1000, selected: 0 }], links: [] } });
    if (u.includes('/torrents/info/RD1')) { polls++; return r.fulfill({ json: { id: 'RD1', filename: 'Show.S01', hash: 'abc', bytes: 2000, progress: polls < 2 ? 40 : 100, status: polls < 2 ? 'downloading' : 'downloaded', speed: 5000000, seeders: 12, files: [{ id: 1, path: '/Show.S01/E01.mkv', bytes: 1000, selected: 1 }, { id: 2, path: '/Show.S01/E02.mkv', bytes: 1000, selected: 1 }], links: ['https://real-debrid.com/d/AAA', 'https://real-debrid.com/d/BBB'] } }); }
    if (u.endsWith('/torrents?limit=100')) return r.fulfill({ json: [] });
    if (u.includes('/unrestrict/link')) { const body = r.request().postData() || ''; return r.fulfill({ json: { download: `https://dl.real-debrid.com/${/AAA/.test(body) ? 'E01.mkv' : 'E02.mkv'}`, filename: /AAA/.test(body) ? 'E01.mkv' : 'E02.mkv', filesize: 1000 } }); }
    r.fulfill({ status: 404, json: { error: 'unknown' } }); });
  await p.addInitScript(() => {
    const tasks = []; window.__added = [];
    window.kurokawaTools = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => tasks, add: async (o) => { window.__added.push(o); const tk = { id: 't' + tasks.length, name: o.name || 'x', state: 'downloading', done: 0, total: 0, kind: 'http', source: o.source, dir: o.dir || '', ...o }; tasks.push(tk); return tk; }, pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, torrentInfo: async () => null, open: async () => {}, defaultDir: async () => '/dl', pickDir: async () => null, onTasks: (cb) => { cb(tasks); return () => {}; },
      http: async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers || {}, body: o.body }); const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; }); return { status: r.status, url: r.url, headers, body: await r.text() }; } };
    if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ downloadDir: '/dl', addonSettings: { debrid: { preferred: 'realdebrid', realdebridKey: 'RDKEY' } } }));
  });
  await p.goto(`http://127.0.0.1:${port}/#/settings/addons`); await p.waitForSelector('.addon-row'); await p.click('.addon-row:has-text("Debrid") .btn'); await p.waitForSelector('.toast');
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.reload(); await p.waitForSelector('.fab'); await p.click('.fab'); await p.click('.fab-item >> nth=0'); await p.waitForSelector('.sheet textarea');
  await p.waitForSelector('.debrid-row:not([hidden])'); console.log('debrid row:', await p.$eval('.debrid-row span', (e) => e.textContent));
  await p.fill('.sheet textarea', 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Show.S01'); await p.click('.debrid-row input'); await p.click('.sheet .btn.primary'); await p.waitForSelector('.toast');
  console.log('toast:', await p.$eval('.toast', (e) => e.textContent));
  await p.evaluate(() => import('./assets/app.js').catch(() => {})); 
  await p.waitForFunction(() => window.__added.length === 2, null, { timeout: 40000 }).catch(() => {});
  console.log('added:', JSON.stringify(await p.evaluate(() => window.__added.map((a) => [a.name, a.dir, a.source.url]))), 'polls', polls, 'selected', rdSel);
  ok('browser: the whole torrent chosen once it waited for a choice, both files queued', rdSel === 'all' && (await p.evaluate(() => window.__added.length)) === 2, rdSel);
  await p.click('.topbar-actions button[aria-label="More"]'); await p.click('.sheet .dest-row:has-text("Cloud")'); await p.waitForSelector('.cloud-box h4'); console.log('cloud:', await p.$eval('.cloud-box', (e) => e.innerText.replace(/\n+/g, ' | ').slice(0, 200)));
  console.log(errors.length ? 'errors ' + JSON.stringify(errors) : fails ? `${fails} failed` : 'all passed');
  await br.close(); web.close(); process.exit(errors.length || fails ? 1 : 0);
})();
