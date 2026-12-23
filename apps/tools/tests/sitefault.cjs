// What add-ons, subtitle sources and font sources make of a site's answer that is not what they asked for
// (src/siteFault.ts, src/player/fontNet/checks.ts): a check of any kind said as a check, with the one address to open;
// a refusal, a country shut out, a busy site and a broken file as what they are; what a module's own requests met.
// Made-up answers (tests/data/site-answers.json); no site is asked anything.  usage: node tests/sitefault.cjs
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const ROOT = path.join(__dirname, '..');
let fails = 0; const same = (what, got, want) => { const c = JSON.stringify(got) === JSON.stringify(want); console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify({ got, want }).slice(0, 700)); if (!c) fails++; };

const WORDS = { name: 'words', setup(b) { b.onResolve({ filter: /^\.\/i18n$/ }, (a) => (/siteFault\.ts$/.test(a.importer) ? { path: 'i18n', namespace: 'words' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'words' }, () => ({ contents: "export const t = (k, v = {}) => [k, ...Object.values(v)].join(' ');", loader: 'js' })); } };

(async () => {
  process.exitCode = 1;
  const out = await esb.build({ stdin: { contents: "export * from './siteFault'; export { isChallenge } from '../../../shared/font-ts/fetcher'; import './player/fontNet/checks';", resolveDir: path.join(ROOT, 'src'), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'error', plugins: [WORDS], loader: { '.woff2': 'empty', '.ttf': 'empty', '.otf': 'empty', '.wasm': 'empty', '.zst': 'empty' } });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/data/site-answers.json'), 'utf8')).filter((a) => !a.pad); const of = (want) => all.filter((a) => a.want.startsWith(want));
  const U = 'https://files.lanternworks.example:8443/user-key/stream/one.json?k=1';

  const told = async (a) => { const e = await M.siteFault({ status: a.status, headers: a.headers ?? {}, body: a.body ?? '' }, U, 'HTTP n', a.asked ?? 'page'); return [e.code ?? '', e.site ?? '', e.message]; };
  const wrong = async (list, want) => { const w = []; for (const a of list) { const g = await told(a); if (JSON.stringify(g) !== JSON.stringify(want)) w.push([a.name, g]); } return w; };
  same(`every kind of check is said as one, in the user's language, with the site's front page and nothing of the address (${of('check').length})`, [of('check').length > 30, await wrong(of('check'), ['check', 'https://files.lanternworks.example:8443', 'mangaSiteEither \u2068files.lanternworks.example\u2069'])], [true, []]);
  const rest = all.filter((a) => !a.want.startsWith('check')); same(`everything else keeps what was said of it (${rest.length})`, [rest.length > 15, await wrong(rest, ['', '', 'HTTP n'])], [true, []]);
  same('no headers and no text: no harm', [(await M.siteFault({ status: 500 }, U, 'HTTP 500')).message, (await M.siteFault({ status: 200, body: '{' }, U, 'not JSON')).message], ['HTTP 500', 'not JSON']);

  /* a module's own requests */
  const wall = of('check').find((a) => a.status === 403 && a.body && !a.asked); const reply = (a) => new Response(a.body, { status: a.status, headers: a.headers });
  const queue = []; let w = M.watched(async () => queue.shift());
  queue.push(reply({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"a":1}' })); same('an answer as it should be: handed on, nothing noted', [await (await w.fetch(U)).json(), w.met()], [{ a: 1 }, undefined]);
  queue.push(reply(wall)); const r = await w.fetch(U); same('a check: the module still reads it whole', [r.status, (await r.text()) === wall.body], [wall.status, true]); same('… and it is noted', [w.met()?.code, w.met()?.site], ['check', 'https://files.lanternworks.example:8443']);
  w = M.watched(async () => { throw new Error('offline'); }); same('a request that fails, fails as before', await w.fetch(U).catch((e) => e.message), 'offline');
  const login = '<html><body><form><input type="password"><div class="h-captcha"></div></form>' + '<a href="/x">x</a>'.repeat(30) + '</body></html>'; w = M.watched(async () => reply({ status: 200, headers: { 'content-type': 'text/html' }, body: login })); await w.fetch(U); same('a page with a widget in its login form is no check', w.met(), undefined);

  /* fonts */
  const bad = (list, want) => list.filter((a) => M.isChallenge(a.status, a.body ?? '', a.headers, a.asked) !== want).map((a) => a.name);
  same('fonts: every kind of check pauses the source', bad(of('check'), true), []);
  same('… a country shut out, a busy site, a missing page do not', [...bad(of('country'), false), ...bad(of('limited'), false), ...bad(of('gone'), false), ...bad(of('none'), false)], []);
  same('… a bare «forbidden» may still be passed in the user\'s own window; one that says it blocks cannot', [M.isChallenge(403, ''), M.isChallenge(403, '<html><title>403 Forbidden</title></html>'), M.isChallenge(500, ''), M.isChallenge(429, 'slow down')], [true, true, false, false]);

  /* nobody keeps an expression of their own */
  const files = ['src/player/fontNet/checks.ts', 'src/player/fontNet/search.ts', 'src/subs/findSheet.ts', 'src/subs/manifestSubs.ts', 'src/subs/search.ts', 'src/streams/gather.ts', 'src/anime/providers.ts', 'src/anime/plugins.ts', 'src/tv/addonCatalog.ts', 'src/siteFault.ts'];
  same('no expression of its own beside the table', files.filter((f) => /cf-chl|cf_chl|challenge-platform|challenges\.cloudflare|just a moment|captcha/i.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))), []);
  console.log(fails ? `sitefault: ${fails} FAILED` : 'sitefault: passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
