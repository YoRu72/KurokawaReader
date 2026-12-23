// node tests/crosscheck.cjs: faults put right in Kurokawa Tools, checked here too — an answer that never came kept as
// «no other names» for the session, a link with a bare «%». In node, with a pretend AniList.
const esbuild = require('esbuild'); const path = require('node:path');
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c || x === undefined ? '' : JSON.stringify(x)); };
const load = async (file, stubs) => {
  const plugin = { name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, (a) => a.path in stubs ? { path: a.path, namespace: 'stub' } : null); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } };
  const out = await esbuild.build({ entryPoints: [path.join(__dirname, '..', 'src', file)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [plugin] });
  const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports;
};
(async () => {
  let n = 0; globalThis.__http = async () => { n++; if (n === 1) throw new Error('offline'); if (n === 2) return { status: 429, body: '{}' }; return { status: 200, body: JSON.stringify({ data: { a: { media: [{ id: 1, title: { romaji: 'Mushoku Tensei', english: 'Jobless Reincarnation' }, synonyms: [] }] }, b: { media: [] } } }) }; };
  const A = await load('sources/altags.ts', { '../localai': 'export const localHttp = (...a) => globalThis.__http(...a);', '../db': 'export const db = {};' });
  const got = []; for (let i = 0; i < 4; i++) got.push((await A.aliasesOf('mushoku tensei')).length);
  ok('a series\' other names, asked while offline: asked again, then kept', JSON.stringify(got) === '[0,0,1,1]' && n === 3, { got, n });
  const L = await load('sources/linkopen.ts', { './repos': 'export const listRepos = async () => []; export const installedItems = async () => [];', './ext/source': 'export const sourceIdOf = () => "";' });
  let r; try { r = await L.targetOf('https://archive.org/details/100%-pure'); } catch (e) { r = String(e); }
  ok('an Archive link with a bare «%» opens', !!r?.route, r);
  console.log(bad ? `crosscheck: ${bad} FAILED` : 'crosscheck: all passed'); process.exit(bad ? 1 : 0);
})();
