// node tests/subautochoose.cjs — «Find subtitles automatically» choosing what to apply (src/subs/auto.ts choose, on
// results ranked by search.ts rankForEpisode), with the settings and downloads stubbed (nothing leaves the process):
// a film or a file with no episode number gets its best first-language result applied (the score has no episode part
// then, nor has the floor); a language not on the user's list is not; an episode still needs this episode's result.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
globalThis.addEventListener = () => {};
const store = {}; global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
// (auto.ts and search.ts reach the settings, the add-ons, the network and the download sheet: stubbed for them alone.)
const STUBS = {
  settings: 'export const getSettings = () => globalThis.__settings;',
  findSheet: 'export const fetchResult = async (r) => [{ name: r.title, bytes: new TextEncoder().encode("1\\n00:00:01,000 --> 00:00:02,000\\nx\\n") }];',
  addons: 'export const loadIndex = async () => []; export const installed = () => []; export const moduleUrl = () => ""; export const addonSettings = () => ({});',
  http: 'export const addonFetch = fetch;', native: 'export const nativePlatform = () => "web";', prefs: 'export const getPrefs = () => ({});', lookup: 'export {};', why: 'export {};', liveUpdates: 'export {};', fileHash: 'export {};', exactFile: 'export {};',
};
const stub = { name: 'stub', setup(b) { b.onResolve({ filter: /^\.\.?\/(?:.*\/)?(settings|findSheet|addons|http|native|prefs|lookup|why|liveUpdates|fileHash|exactFile)$/ }, (a) => (/[\\/]subs[\\/](auto|search)\.ts$/.test(a.importer) ? { path: a.path.split('/').pop(), namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'ts' })); } };
const build = () => esb.build({ stdin: { contents: "export { choose } from './subs/auto'; export { rankForEpisode } from './subs/search';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [stub] });
let A;
globalThis.__settings = { subLangs: ['ar', 'en'], subAutoOnly: true };
const res = (title, language, extra = {}) => ({ title, language, site: 's', addon: 'a', ...extra });
const run = async (rs, episode) => { const langs = ['ar', 'en']; const cands = await A.rankForEpisode(rs, { langs, episode }); return A.choose(cands, { languages: langs }, { title: 'Movie', episode, stop: () => false }, langs); };
(async () => {
  const o = await build(); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); A = m.exports;
  let r = await run([res('Movie.2020.ar.srt', 'ar')], undefined);
  ok('a film: the first-language result applied', r?.r.title === 'Movie.2020.ar.srt', r && r.r);
  r = await run([res('Movie.2020.en.srt', 'en'), res('Movie.2020.fr.srt', 'fr')], undefined);
  ok('a film: the second language when the first has none', r?.r.title === 'Movie.2020.en.srt', r && r.r);
  r = await run([res('Movie.2020.fr.srt', 'fr')], undefined);
  ok('a film: a language not on the list is not applied', r === undefined, r && r.r);
  r = await run([res('Movie.2020.ar.srt', 'ar', { partial: true })], undefined);
  ok('a film: a partial result is not applied', r === undefined);
  r = await run([res('Show - 03.ar.srt', 'ar')], 4);
  ok('an episode: another episode\'s result is not applied', r === undefined, r && r.r);
  r = await run([res('Show - 04.ar.srt', 'ar')], 4);
  ok('an episode: this episode\'s result applied', r?.r.title === 'Show - 04.ar.srt');
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
