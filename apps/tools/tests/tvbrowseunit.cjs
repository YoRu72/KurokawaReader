// Browsing by a service, a studio, a channel, a country or a year (src/tv/browseBy.ts), without a screen: the address
// read and written, what each asks the film and series database for, and what a title's own answer gives the page's
// «Production» card (src/tv/tmdb.ts toTitle, services). Nothing real is asked.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const eq = (what, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); const ok = a === b; console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : `\n     got  ${a}\n     want ${b}`); if (!ok) fails++; };
const STUBS = { http: `export const request = async (u) => globalThis.__net(u);`, settings: `export const getSettings = () => ({ pluginTmdbKey: 'k', tmdbRegion: 'GB' });`, i18n: `export const getLang = () => 'en';` };
const plugin = { name: 'stubs', setup(b) { b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\/index$/, ''); return STUBS[rel] ? { path: rel, namespace: 'stub' } : undefined; }); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' })); } };
const load = async (entry) => { const out = await esb.build({ entryPoints: [path.join(SRC, entry)], bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [plugin], logLevel: 'error' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
(async () => {
  const B = await load('tv/browseBy.ts');
  eq('addresses read', ['service:8', 'country:jp', 'studio', 'year:2021', 'year:99', 'bad:1', 'network:x'].map((q) => Object.values(B.parseBy(q)).join(':')), ['service:8', 'country:JP', 'studio:', 'year:2021', 'year:', 'service:', 'network:']);
  eq('and written', [B.byHref('service', 8), B.byHref('studio')], ['/tv?tab=by&q=service%3A8', '/tv?tab=by&q=studio']);
  const o = { sort: 'popular', region: 'GB', today: '2026-12-01' };
  eq('a service in a region', B.byParams({ kind: 'service', id: '8' }, 'movie', o), { with_watch_providers: '8', watch_region: 'GB', with_watch_monetization_types: 'flatrate|free|ads', sort_by: 'popularity.desc' });
  eq('a studio, a genre', B.byParams({ kind: 'studio', id: '33' }, 'movie', { ...o, genre: 28 }), { with_companies: '33', sort_by: 'popularity.desc', with_genres: '28' });
  eq('a year for series goes by the first air date', B.byParams({ kind: 'year', id: '2020' }, 'tv', o), { first_air_date_year: '2020', sort_by: 'popularity.desc' });
  eq('the newest: only those out', B.byParams({ kind: 'country', id: 'JP' }, 'tv', { ...o, sort: 'new' }), { with_origin_country: 'JP', sort_by: 'first_air_date.desc', 'first_air_date.lte': '2026-12-01', 'vote_count.gte': '10' });
  eq('by score: enough votes', B.byParams({ kind: 'network', id: '49' }, 'tv', { ...o, sort: 'rated' })['vote_count.gte'], '60');
  eq('a channel has series only', [B.kindsOf('network'), B.kindsOf('studio')], [['tv'], ['movie', 'tv']]);
  eq('the reader’s country first, once', [B.countriesFor('JP')[0], B.countriesFor('JP').filter((x) => x === 'JP').length, B.countriesFor('IS')[0]], ['JP', 1, 'IS']);
  eq('no brand twice', [new Set(B.STUDIOS.map((x) => x.id)).size === B.STUDIOS.length, new Set(B.NETWORKS.map((x) => x.id)).size === B.NETWORKS.length], [true, true]);
  const T = await load('tv/tmdb.ts');
  const tt = T.toTitle('tv', { id: 1, name: 'x', networks: [{ id: 49, name: 'Channel A', logo_path: '/a.png' }], production_companies: [{ id: 7, name: 'Studio B', logo_path: null }], origin_country: ['JP'] });
  eq('who made it', [tt.networks, tt.studios, tt.countries], [[{ id: 49, name: 'Channel A', logo: 'https://image.tmdb.org/t/p/w154/a.png' }], [{ id: 7, name: 'Studio B' }], ['JP']]);
  eq('a film: its production countries', T.toTitle('movie', { id: 1, title: 'x', production_countries: [{ iso_3166_1: 'FR' }] }).countries, ['FR']);
  globalThis.__net = (u) => ({ status: 200, body: JSON.stringify({ results: /\/movie\?/.test(u) ? [{ provider_id: 2, provider_name: 'B', display_priorities: { GB: 5 } }, { provider_id: 1, provider_name: 'A', display_priorities: { GB: 9 } }] : [{ provider_id: 1, provider_name: 'A', display_priorities: { GB: 1 } }, { provider_id: 3, provider_name: 'C', display_priorities: { US: 0 } }] }) });
  eq('a region’s services, films’ and series’ together, in its order', (await T.services('GB')).map((x) => x.name), ['A', 'B', 'C']);
  console.log(fails ? `${fails} failed` : 'all good'); process.exit(fails ? 1 : 0);
})();
