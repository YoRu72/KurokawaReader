// The plugin request proxy (src/anime/pluginHost.ts) and the request layer under it (src/http.ts), with fakes only —
// nothing leaves this machine. Checked: every request goes down with redirects off and the size cap; a redirect is
// followed here, one hop at a time (five at most), each hop's host checked again (loopback, private, link-local,
// shared, unique-local, IPv4-mapped, .local, one-word names, the app's own host — the forbidden one never asked);
// `redirect: 'manual'` hands the 3xx back; 303 (and a POST's 301/302) go on as GET without the body; credentials stay
// on their host; a layer that followed anyway is checked where it ended; an answer past the cap comes back cut and
// marked. Then the web's fetch layer: it reads only up to the cap (the rest never pulled) and refuses a redirect it
// cannot read rather than follow it.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const build = async (entry, stubs) => {
  const plugin = { name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return stubs[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
  } };
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [plugin], logLevel: 'error' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
globalThis.window = globalThis; globalThis.location = { hostname: 'app.example.test', hash: '' };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };

(async () => {
  // ---------- the proxy, over a fake request layer ----------
  const asked = []; let answer = () => ({ status: 404, url: '', headers: {}, body: '' });
  globalThis.__net = async (u, i) => { asked.push({ u, i }); return answer(u, i); };
  const H = await build(`export * from './anime/pluginHost'; export { PLUGIN_BODY_CAP } from './anime/plugins';`, {
    http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const addonFetch = () => async () => { throw new Error('no'); };`,
    'anime/pluginRuntime': `export const runtimeSource = () => '';`,
    db: `export const db = {};`, settings: `export const getSettings = () => ({ addonSettings: {} }); export const updateSettings = () => {}; export const onSettingsChange = () => () => {};`,
    native: `export const nativePlatform = () => 'android'; export const ktPlugin = () => null; export const listen = () => {}; export const openExternal = () => {};`,
    anilist: `export const idsOf = () => ({}); export const titlesOf = () => []; export const episodeArt = async () => new Map();`, 'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = async (s) => s;`,
  });
  const B64 = (s) => Buffer.from(s).toString('base64');
  const chain = (hops, last = { status: 200, body: B64('done') }) => (u) => { const i = hops.findIndex((x) => x.from === u); if (i >= 0) return { status: hops[i].status ?? 302, url: u, headers: { location: hops[i].to }, body: '' }; return { status: last.status, url: u, headers: { 'content-type': 'text/plain' }, body: last.body }; };

  answer = chain([{ from: 'https://a.example.test/x', to: '/y' }, { from: 'https://a.example.test/y', to: 'https://b.example.test/z' }]);
  let r = await H.pluginFetch({ url: 'https://a.example.test/x', method: 'GET', headers: { 'X-One': '1' } });
  ok('redirects followed here, one hop at a time, to the end', r.status === 200 && r.url === 'https://b.example.test/z' && asked.map((x) => x.u).join(' ') === 'https://a.example.test/x https://a.example.test/y https://b.example.test/z', asked.map((x) => x.u));
  ok('every hop asked with redirects off, the size cap, a time limit and none of the app\'s cookies', asked.every((x) => x.i.noRedirect === true && x.i.maxBytes === H.PLUGIN_BODY_CAP && x.i.timeoutMs > 0 && x.i.binary === true && x.i.isolated === true), asked.map((x) => x.i));
  ok('the plugin\'s own header carried on each hop', asked.every((x) => x.i.headers['X-One'] === '1'));

  const bad = ['http://127.0.0.1/a', 'http://localhost/a', 'http://10.1.2.3/a', 'http://192.168.0.5/a', 'http://172.20.0.1/a', 'http://169.254.169.254/latest', 'http://100.64.0.1/a', 'http://[::1]/a', 'http://[fd00::1]/a', 'http://[fe80::1]/a', 'http://[::ffff:127.0.0.1]/a', 'http://[::ffff:7f00:1]/a', 'http://printer.local/a', 'http://intranet/a', 'https://app.example.test/a', 'ftp://files.example.test/a', 'file:///etc/passwd'];
  const blocked = [];
  for (const to of bad) {
    asked.length = 0; answer = chain([{ from: 'https://pub.example.test/r', to }]);
    const x = await H.pluginFetch({ url: 'https://pub.example.test/r', method: 'GET', headers: {} });
    if (x.status === 0 && /^blocked/.test(x.statusText) && asked.length === 1) blocked.push(to);
  }
  ok('a redirect to this device, the local network, the app itself or not http(s): refused at that hop, never asked', blocked.length === bad.length, bad.filter((b) => !blocked.includes(b)));
  asked.length = 0; answer = chain([{ from: 'https://pub.example.test/r', to: 'https://pub.example.test/r2' }, { from: 'https://pub.example.test/r2', to: 'http://10.0.0.9/deep' }]);
  r = await H.pluginFetch({ url: 'https://pub.example.test/r', method: 'GET', headers: {} });
  ok('a forbidden host two hops down is refused too', r.status === 0 && /private/.test(r.statusText) && asked.length === 2 && !asked.some((x) => x.u.includes('10.0.0.9')), r);

  asked.length = 0; answer = (u) => ({ status: 302, url: u, headers: { location: `${u}x` }, body: '' });
  r = await H.pluginFetch({ url: 'https://loop.example.test/', method: 'GET', headers: {} });
  ok('at most five redirects followed', r.status === 0 && /too many redirects/.test(r.statusText) && asked.length === 6, [r.statusText, asked.length]);

  asked.length = 0; answer = chain([{ from: 'https://m.example.test/a', to: 'http://10.0.0.1/secret' }]);
  r = await H.pluginFetch({ url: 'https://m.example.test/a', method: 'GET', headers: {}, redirect: 'manual' });
  ok('redirect: manual — the 3xx handed back with its Location, nothing followed', r.status === 302 && r.headers.location === 'http://10.0.0.1/secret' && asked.length === 1, r);

  asked.length = 0; answer = chain([{ from: 'https://p.example.test/form', to: '/after', status: 303 }]);
  r = await H.pluginFetch({ url: 'https://p.example.test/form', method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'a=1' });
  ok('303 after a POST: on as GET without the body', r.status === 200 && asked[1].i.method === 'GET' && asked[1].i.body === undefined && !asked[1].i.headers['Content-Type'], asked.map((x) => [x.i.method, x.i.body]));
  asked.length = 0; answer = chain([{ from: 'https://p.example.test/put', to: '/moved', status: 307 }]);
  await H.pluginFetch({ url: 'https://p.example.test/put', method: 'PUT', headers: {}, body: 'x' });
  ok('307 keeps the method and the body', asked[1].i.method === 'PUT' && asked[1].i.body === 'x');

  asked.length = 0; answer = chain([{ from: 'https://c.example.test/a', to: 'https://other.example.test/b' }]);
  await H.pluginFetch({ url: 'https://c.example.test/a', method: 'GET', headers: { Authorization: 'Bearer t', Cookie: 'k=v', 'X-Keep': '1' } });
  ok('credentials not carried to another host (other headers are)', asked[0].i.headers.Authorization === 'Bearer t' && !asked[1].i.headers.Authorization && !asked[1].i.headers.Cookie && asked[1].i.headers['X-Keep'] === '1', asked[1].i.headers);

  asked.length = 0; answer = () => ({ status: 200, url: 'http://192.168.1.1/admin', headers: {}, body: B64('x') });
  r = await H.pluginFetch({ url: 'https://old.example.test/', method: 'GET', headers: {} });
  ok('a layer that followed by itself (an older shell): where it ended checked as the last line', r.status === 0 && /private/.test(r.statusText), r);

  answer = (u) => ({ status: 200, url: u, headers: {}, body: B64('a'.repeat(1000)), truncated: true });
  r = await H.pluginFetch({ url: 'https://big.example.test/', method: 'GET', headers: {} });
  ok('an answer the layer cut at the cap: marked truncated', r.status === 200 && r.truncated === true);
  const huge = 'b'.repeat(H.PLUGIN_BODY_CAP + 5000);
  answer = (u) => ({ status: 200, url: u, headers: {}, body: B64(huge) });
  r = await H.pluginFetch({ url: 'https://big.example.test/', method: 'GET', headers: {} });
  ok('a longer body from a layer that ignored the cap: cut to the cap', r.truncated === true && Buffer.from(r.body, 'base64').length <= H.PLUGIN_BODY_CAP + 2, Buffer.from(r.body, 'base64').length);
  ok('a forbidden first address is never asked', await (async () => { asked.length = 0; const x = await H.pluginFetch({ url: 'http://127.0.0.1:9/', method: 'GET', headers: {} }); return x.status === 0 && asked.length === 0; })());

  // ---------- the web's fetch layer ----------
  let pulled = 0; let lastInit = null; const enc = new TextEncoder();
  globalThis.fetch = async (u, init) => {
    lastInit = init;
    if (String(u).includes('redir')) return { type: 'opaqueredirect', status: 0, url: '', redirected: false, headers: new Map(), body: null };
    const stream = new ReadableStream({ pull(c) { pulled++; if (pulled > 50) { c.close(); return; } c.enqueue(enc.encode('x'.repeat(1000))); } });
    return { type: 'basic', status: 200, url: String(u), redirected: false, headers: new Map([['content-type', 'text/plain']]), body: stream, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const W = await build(`export * from './http';`, { native: `export const ktPlugin = () => null;` });
  const got = await W.request('https://web.example.test/big', { maxBytes: 2500, noRedirect: true });
  ok('web: read only up to the cap, the rest never pulled, marked truncated', got.body.length === 2500 && got.truncated === true && pulled <= 4, [got.body.length, pulled]);
  ok('web: redirects not followed by the browser', lastInit.redirect === 'manual');
  let threw = ''; try { await W.request('https://web.example.test/redir', { noRedirect: true }); } catch (e) { threw = e.message; }
  ok('web: a redirect the browser hides is refused, not followed', threw === W.REDIRECT_HIDDEN, threw);
  const plain = await W.request('https://web.example.test/plain'); ok('web: without the options the request is as before (redirects followed)', lastInit.redirect === 'follow' && plain.status === 200);

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
