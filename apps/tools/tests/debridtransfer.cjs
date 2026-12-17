// Debrid cloud transfers (src/debrid/transfers.ts), with fakes only — nothing leaves this machine: a ready transfer
// whose sixth file fails once. Checked: files 1-5 queued once however often it is retried; the rest once after it
// recovers; the same failure said once, not every 12 s; the files already queued kept with the pending transfer
// (a restart does not queue them again); the transfer gone when all is queued.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const STUBS = {
  engine: `export const getEngine = () => globalThis.__eng;`,
  'downloads/probe': `export const safeDecode = (s) => s;`,
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => { Object.assign(s, JSON.parse(JSON.stringify(p))); };`,
  'debrid/index': `export const debridServices = async () => [globalThis.__svc]; export const debridMessage = (n, r) => n + ': ' + r.code; export const hashFromMagnet = () => undefined; export const orThrow = (s, r) => r.data;`,
  'ui/dom': `export const toast = (m) => globalThis.__toasts.push(m);`,
  i18n: `export const t = (k, o) => k + (o && o.error ? ' ' + o.error : ''); export const countFiles = (n) => String(n);`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const files = Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), name: `Show/E${i + 1}.mkv`, size: 1 }));
let failSix = 2; const added = [];
globalThis.__toasts = [];
globalThis.__eng = { add: async (o) => { added.push(o.name); } };
globalThis.__svc = { id: 'realdebrid', name: 'RD',
  torrent: async () => ({ ok: true, data: { id: 't1', name: 'Show', size: 12, progress: 100, status: 'ready', files } }),
  fileLink: async (_i, f) => (f.id === '6' && failSix > 0 ? (failSix--, { ok: false, code: 'rate-limited', status: 429 }) : { ok: true, data: { url: `https://dl.test/${f.id}`, name: f.name } }) };
globalThis.__settings = { downloadDir: '/dl', debridTransfers: [{ service: 'realdebrid', id: 't1', name: 'Show', added: 1 }] };
(async () => {
  const out = await esb.build({ entryPoints: [path.join(SRC, 'debrid/transfers.ts')], bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const T = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const count = (n) => added.filter((x) => x === n).length;
  await T.poll();
  ok('a failure part-way: the files before it queued once, the transfer still pending', added.length === 5 && T.pendingTransfers().length === 1, added);
  ok('the files queued kept with the transfer (a restart skips them)', JSON.stringify(T.pendingTransfers()[0].done) === JSON.stringify(['1', '2', '3', '4', '5']), T.pendingTransfers()[0]);
  await T.poll();
  ok('the same failure again: nothing queued twice, said once', added.length === 5 && globalThis.__toasts.length === 1, { added, toasts: globalThis.__toasts });
  await T.poll();
  ok('after it recovers: every file queued exactly once, the transfer done', added.length === 12 && files.every((f) => count(f.name.split('/').pop()) === 1) && T.pendingTransfers().length === 0, added);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
