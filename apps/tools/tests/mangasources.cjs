// The Manga section's extensions, repositories and sites' own checks. First in plain node: which addresses a link leads to
// and which links are surely a repository's (src/manga/repos.ts), the list of extensions (extList.ts), and the order of
// things around a site's check (siteCheck.ts) — others first, one page for one tap, the call once more, never a loop.
// Then the pages themselves (src/views/manga/sources.ts, sitePage.ts) in the built app's shell, over the made-up engine
// (helpers/mangaFake.cjs), in English and Arabic, on a phone and on a computer. Nothing leaves the machine.
// usage: node tests/mangasources.cjs [--logic]   (--logic: only the first part)      needs: npm run build
const path = require('node:path'); const esb = require('esbuild'); const { mangaFake } = require('./helpers/mangaFake.cjs'); const ROOT = path.join(__dirname, '..');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }

async function logic() {
  globalThis.localStorage ??= new Mem(); if (!(globalThis.localStorage instanceof Mem)) Object.defineProperty(globalThis, 'localStorage', { value: new Mem(), configurable: true });
  const out = await esb.build({ stdin: { contents: `export * from './repos'; export * from './repoLink'; export * from './extList'; export * from './siteCheck'; export { EngineError } from './engine';`, resolveDir: path.join(ROOT, 'src', 'manga'), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'error' });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64')); const raw = 'https://raw.githubusercontent.com/';

  /* ---- links ---- */
  same('a list by its own address is only that address', M.repoAddresses(' https://manga.example.org/index.min.json '), ['https://manga.example.org/index.min.json']);
  same('a page on GitHub: the usual places, the branch «repo» first', M.repoAddresses('github.com/someone/shelf').slice(0, 4), [raw + 'someone/shelf/repo/index.pb', raw + 'someone/shelf/repo/index.min.json', raw + 'someone/shelf/main/index.pb', raw + 'someone/shelf/main/index.min.json']);
  same('… a branch named in it comes first', M.repoAddresses('https://github.com/a/b/tree/out')[0], raw + 'a/b/out/index.pb'); same('… a file shown there is the file itself', M.repoAddresses('https://github.com/a/b/blob/repo/index.pb'), [raw + 'a/b/repo/index.pb']); same('… also written with refs/heads', M.repoAddresses('https://github.com/a/b/raw/refs/heads/repo/index.min.json'), [raw + 'a/b/repo/index.min.json']);
  same('repo.json: itself, then the lists beside it', M.repoAddresses('https://x.example/r/repo.json'), ['https://x.example/r/repo.json', 'https://x.example/r/index.min.json', 'https://x.example/r/index.pb']);
  same('a link made to add a repository to an app', M.repoAddresses('tachiyomi://add-repo?url=https%3A%2F%2Fx.example%2Findex.min.json'), ['https://x.example/index.min.json']); same('… this app\'s own', M.repoAddresses('kurokawatools://repo?url=https://github.com/a/b')[0], raw + 'a/b/repo/index.pb');
  same('a link in the middle of what was shared; never unprotected', M.repoAddresses('Try this: http://x.example/index.pb.'), ['https://x.example/index.pb']); same('a site\'s own page: the lists beside it', M.repoAddresses('https://x.example/ext/index.html'), ['https://x.example/ext/index.pb', 'https://x.example/ext/index.min.json', 'https://x.example/ext/repo.json']);
  for (const no of ['', 'one piece', 'ftp://x.example/index.pb', 'https://user:word@x.example/index.pb', 'https://github.com/someone', 'magnet:?xt=urn:btih:abc', 'https://localhost/index.pb']) same(`no address in «${no}»`, M.repoAddresses(no), []);
  for (const [u, want] of [['https://x.example/a/index.min.json', true], ['https://x.example/index.pb', true], ['tachiyomi://add-repo?url=https://x.example/index.pb', true], ['kurokawatools://repo?url=https://github.com/a/b', true], [raw + 'a/b/repo/repo.json', true], ['https://x.example/repo.json', false], ['https://github.com/a/b', false], ['https://x.example/video.mp4', false], ['kurokawatools://addon?url=https://x.example/index.pb', false], ['tachiyomi://add-repo?url=nothing', true], ['Look: https://x.example/r/index.pb', true], ['magnet:?xt=urn:btih:abc&tr=https://x.example/index.pb', false]]) ok(`${want ? 'surely a repository' : 'left to the rest of the app'}: ${u}`, M.isRepoLink(u) === want);
  const K = '8f3a91c2' + 'b4e7'.repeat(13) + '07c1'; same('a signature short enough to compare', M.keyText(K), '8F3A 91C2 … 07C1'); ok('… and whole', M.keyText(K, true).split(' ').length === 16); same('where a repository is', [M.repoPlace(raw + 'a/b/repo/index.pb'), M.repoPlace('https://www.x.example/index.pb')], ['github.com/a/b', 'x.example']);

  /* ---- the look ---- */
  const f = mangaFake(); const tries = () => f.calls.filter((c) => c.what === 'lookRepo').map((c) => c.arg); const fault = async (link) => { try { await M.findRepo(f, link); return 'found'; } catch (e) { return M.repoFault(e); } };
  const L = await M.findRepo(f, 'https://github.com/someone/shelf'); same('a page on GitHub is found at the second place, and no further one is asked', [L.url, tries().length], [raw + 'someone/shelf/repo/index.min.json', 2]);
  same('what is wrong, in four ways', [await fault('https://page.example/x'), await fault('https://unsigned.example/index.min.json'), await fault('https://quiet.example/a/b')], ['not-a-repo', 'unsigned', 'no-answer']); f.calls.length = 0; await fault('https://quiet.example/a/b'); same('no answer at all: the other places of the same site are not asked', tries().length, 1);
  same('an engine that says only the kind', ['network', 'untrusted', 'gone', 'source-error'].map((k) => M.repoFault(new M.EngineError(k, ''))), ['no-answer', 'key-changed', 'not-a-repo', 'not-a-repo']);
  same('counted without those for adults while they are switched off', [M.lookCounts({ extensions: 12, adult: 1, fresh: 9, freshAdult: 1 }, false), M.lookCounts({ extensions: 12, adult: 1, fresh: 9, freshAdult: 1 }, true)], [{ all: 11, fresh: 8, had: 3 }, { all: 12, fresh: 9, had: 3 }]);

  /* ---- the list ---- */
  const s = (id, name, lang, pkg, x) => ({ id, name, lang, home: `https://${pkg}.example`, repo: 'r', pkg, version: 1, warning: 'safe', ownServer: false, supported: true, filters: true, prefs: false, latest: true, ...x });
  const all = M.extensionsOf([s('1', 'Kavita (1)', 'all', 'kav', { ownServer: true }), s('2', 'Kavita (2)', 'all', 'kav', { ownServer: true }), s('3', 'مانجا المرسى', 'ar', 'marsa'), s('4', 'Zed', 'en', 'zed'), s('5', 'Abacus', 'en', 'aba'), s('6', 'Webcomics', 'en', 'web'), s('7', 'Webcomics', 'pt-BR', 'web'), s('8', 'Old Scans', 'fr', 'old', { supported: false, why: 'own-solver', home: 'https://zed.example/x' }), s('9', 'Lys', 'fr', 'lys'), s('10', 'Brasa', 'pt-BR', 'bra')]);
  const by = (pkg) => all.find((e) => e.pkg === pkg); const G = (pins) => M.groupExtensions(all, { langs: ['ar', 'en'], pinned: pins }).map((g) => `${g.key}:${g.items.map((e) => e.pkg)}`);
  same('one row for an extension, whatever it holds', [all.length, by('kav').name, by('web').langs], [8, 'Kavita', ['en', 'pt']]); same('groups: pinned, own servers, my languages, several, the others, and what cannot run', G(['9', '3']), ['pinned:lys,marsa', 'own:kav', 'en:aba,zed', 'many:web', 'pt:bra', 'cannot:old']);
  const words = (l) => ({ ar: 'العربية Arabic', en: 'English', fr: 'Français French', pt: 'Português Portuguese' })[l] ?? ''; const find = (q) => M.findExtensions(all, q, words).map((e) => e.pkg);
  same('found by name, by site, by language in either tongue', [find('المرسي'), find('abac'), find('lys.exam'), find('العربيه'), find('french')], [['marsa'], ['aba'], ['lys'], ['marsa'], ['old', 'lys']]); same('every word counts', [find('web portu'), find('web french')], [['web'], []]);
  let off = M.setOn([], by('web'), false); ok('switched off: every language of it', !M.isOn(by('web'), off) && off.length === 2); off = M.setSourceOn(off, '7', true); ok('… one language back: it is on again', M.isOn(by('web'), off)); same('… switched on: all of it', M.setOn(off, by('web'), true), []);
  let pins = M.setPinned(M.setPinned(['999'], by('zed'), true), by('web'), true); same('pinned in the order they were pinned; one that is not here now stays', pins, ['999', '4', '6', '7']); same('… put in another order', M.orderPins(pins, [by('web'), by('zed')]), ['6', '7', '4', '999']); same('… taken off', M.setPinned(pins, by('web'), false), ['999', '4']);
  same('for one that cannot run: another that reads the same site', M.insteadOf(by('old'), all)?.pkg, 'zed'); ok('nothing that cannot run is ever on', !M.isOn(by('old'), []));

  /* ---- a site's own check ---- */
  const g = mangaFake(); const src = (await g.sources()).filter((x) => ['101', '105', '103'].includes(x.id)); const S = (id) => src.find((x) => x.id === id); const pages = () => g.asked('openPage');
  const call = (x) => g.popular(x.id, 1); let r = await M.firstAnswer([S('105'), S('101')], call); ok('another extension has it: it is read from there, and no page is opened', r.from?.id === '101' && !pages());
  g.calls.length = 0; r = await M.firstAnswer([S('105'), S('101')], call, await g.waiting()); same('… and the one that waits is not even asked first', g.calls.map((c) => c.sourceId), ['101']);
  r = await M.firstAnswer([S('105')], call); ok('only this one has it: said, still no page by itself', r.waiting?.length === 1 && !pages());
  const thru = (id, x) => M.through({ engine: g, sourceId: id, url: S(id).home + '/', call: () => call(S(id)), ...x }); g.calls.length = 0; let t = await thru('105'); same('tapped: one page, one more call, and it goes on', [Object.keys(t), g.calls.map((c) => c.what)], [['got'], ['openPage', 'popular']]); ok('… and that is remembered', M.passedAt('the-gatehouse.example') > 0 && !(await g.waiting()).length);
  g.set('105', { gate: 'shut', person: 'closes' }); g.calls.length = 0; t = await thru('105'); same('closed without passing: nothing is asked again', [t, g.calls.map((c) => c.what)], [{ stop: 'closed' }, ['openPage']]); g.set('105', { person: 'other' }); same('«another extension» on the page', await thru('105'), { stop: 'other' });
  g.set('105', { person: null, check: 'never' }); g.calls.length = 0; const n0 = 5e12; const now = () => n0; same('passed, and refused all the same: said once, no second page by itself', [await thru('105', { now }), pages()], [{ stop: 'refused' }, 1]); same('… a second time: left alone for a day', [await thru('105', { now }), pages()], [{ stop: 'rests' }, 2]); same('… and no page is opened then', [await thru('105', { now: () => n0 + 3600e3 }), pages()], [{ stop: 'rests' }, 2]); ok('… until the day is over', !M.restsUntil('the-gatehouse.example', n0 + 86400e3 + 1));
  M.forgetKnown('the-gatehouse.example'); g.set('105', { check: 'lists', gate: 'shut' }); g.opt.delay = 20; g.calls.length = 0; const two = await Promise.all([thru('105'), thru('105')]); g.opt.delay = 0; same('two taps at once: one page', [two.filter((x) => 'got' in x).length, pages()], [1, 1]);
  g.set('105', { gate: 'shut', lasts: 3 }); await thru('105'); await call(S('105')); await call(S('105')); const e = await call(S('105')).catch((x) => x); ok('a pass that has run out: the site simply waits again', e.kind === 'needs-page' && (await g.waiting()).length === 1);
  await thru('105').catch(() => 0); await g.forgetSite('the-gatehouse.example'); ok('«Forget this site» brings its check back', (await call(S('105')).catch((x) => x)).kind === 'needs-page');
  g.set('101', { check: 'lists' }); g.set('103', { check: 'lists', delay: 0 }); await Promise.all(['101', '103', '105'].map((id) => call(S(id)).catch(() => 0))); g.calls.length = 0; ok('three sites at once: one list, no page', (await g.waiting()).length === 3 && !pages());
  g.set('101', { fail: 'network' }); r = await M.firstAnswer([S('101'), S('105')], call); same('what failed and what waits are told apart', [r.failed.length, r.waiting.length], [1, 1]);
}
module.exports = { ok, same, count: () => fails };
(async () => {
  await logic();
  if (!process.argv.includes('--logic')) await require('./helpers/sourcesPage.cjs').walk({ ok, same });
  console.log(fails ? `mangasources: ${fails} FAILED` : 'mangasources: passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
