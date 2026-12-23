// node tests/navplaces.cjs: the phone's ways between places, their plain parts — what is inside each place
// (ui/placeTabs.ts), the bar's three to five places and a place dragged over the line (ui/navPlaces.ts), the order of
// what the search of the whole app finds (views/findRank.ts), the app's held icon (res/xml/shortcuts.xml, the manifest)
// and the names it shows in the five languages.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { buildSync } = require('esbuild');
globalThis.window ??= globalThis; // (canBrowse asks the window whose browser it could open: none here.)
const T = path.join(__dirname, '..'); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-navplaces-'));
const load = (f) => { const out = path.join(dir, path.basename(f) + '.cjs'); buildSync({ entryPoints: [path.join(T, 'src', f)], bundle: true, format: 'cjs', platform: 'node', outfile: out, logLevel: 'silent' }); return require(out); };
(async () => {
  const P = load('ui/placeTabs.ts'), N = load('ui/navPlaces.ts'), R = load('views/findRank.ts');
  const en = fs.readFileSync(path.join(T, 'src/i18n/en.ts'), 'utf8'); const icons = fs.readFileSync(path.join(T, 'src/ui/icons.ts'), 'utf8');
  const env = { addons: ['anime', 'tv', 'player', 'files', 'subtitles', 'video'], platform: 'android', anilist: true, mal: true, volumes: [{ name: 'Internal storage', path: '/storage/emulated/0' }, { name: 'Card', path: '/storage/12 & 3', removable: true }], recent: { torrents: ['a b'], subs: [] } };
  // ---- what is inside each place
  const places = N.navPlacesAll({ addons: env.addons });
  const inner = Object.fromEntries(places.map((p) => [p[0], P.innerPlaces(p[0], env)]));
  ok('every place but Subtitles (nothing looked for yet) has something inside', places.every((p) => p[0] === 'subs' || inner[p[0]].length >= 1), Object.entries(inner).map(([k, v]) => [k, v.length]));
  const all = Object.values(inner).flat();
  ok('each name is a string of the app, each icon one of its own', all.every((x) => (x.text ?? '') || new RegExp(`\\b${x.name}:`).test(en)) && all.every((x) => new RegExp(`\\b${x.icon}:`).test(icons)), all.filter((x) => (!x.text && !new RegExp(`\\b${x.name}:`).test(en)) || !new RegExp(`\\b${x.icon}:`).test(icons)));
  ok('no place twice in a menu', places.every((p) => new Set(inner[p[0]].map((x) => x.path)).size === inner[p[0]].length));
  ok('a storage\'s path is written into its address whole', inner.files[1].path === '/files?p=%2Fstorage%2F12%20%26%203');
  ok('signed out: neither the other service\'s list nor the diary', !P.innerPlaces('anime', { ...env, mal: false, anilist: false }).some((x) => /mal|diary/.test(x.key)));
  ok('a tab, a tab with words, a filter: the section\'s own; a page, a profile, a folder: not', P.isTabOf('/anime', inner.anime, '/anime') && P.isTabOf('/anime?tab=season', inner.anime, '/anime') && P.isTabOf('/anime?tab=search&q=x', inner.anime, '/anime') && !P.isTabOf('/anime/114', inner.anime, '/anime') && !P.isTabOf('/anime?tab=user', inner.anime, '/anime') && !P.isTabOf('/videos?tab=phone&folder=x', inner.videos, '/videos') && !P.isTabOf('/task/1', inner.downloads, '/'));
  ok('where the address stands', P.placeAt('/anime?tab=season', inner.anime) === 1 && P.placeAt('/?f=done', inner.downloads) === 2 && P.placeAt('/anime/114', inner.anime) === -1);
  // (A tab added to a section's page is in its held menu too; the words carried over to a section land on its search.)
  const tabs = (f) => [.../const TABS: .*/.exec(fs.readFileSync(path.join(T, 'src/views', f), 'utf8'))[0].matchAll(/\['(\w+)', (?:t\(|')/g)].map((m) => m[1]).filter((k) => k !== 'search').join();
  ok('Anime and TV held: every tab their pages have, in their order', inner.anime.map((x) => x.key).join() === tabs('anime.ts') && inner.tv.map((x) => x.key).join() === tabs('tv.ts'), [inner.anime.map((x) => x.key).join(), tabs('anime.ts'), inner.tv.map((x) => x.key).join(), tabs('tv.ts')]);
  { const m = P.innerPlaces('manga', env); const src = fs.readFileSync(path.join(T, 'src/views/manga.ts'), 'utf8'); const own = [...src.slice(src.indexOf('const TABS'), src.indexOf('\n];', src.indexOf('const TABS'))).matchAll(/\['(\w+)', '(\w+)', \(\)/g)].map((x) => `${x[1]}:${x[2]}`).join();
    ok('Manga held: every tab its page has, in their order', own.length > 40 && m.map((x) => `${x.key}:${x.name}`).join() === own && m.every((x) => x.path === `/manga/${x.key}` && new RegExp(`\\b${x.icon}:`).test(icons)), [m.map((x) => x.key).join(), own]); }
  { const f = P.innerPlaces('fonts', env); ok('Fonts held: every tab its page has, in their order', f.map((x) => x.key).join() === tabs('fonts.ts') && f.every((x) => new RegExp(`\\b${x.name}:`).test(en) && new RegExp(`\\b${x.icon}:`).test(icons)), [f.map((x) => x.key), tabs('fonts.ts')]); }
  global.location = { hash: '' }; const win = global.window; global.window = { addEventListener() {} }; const Rt = load('router.ts'); if (win) global.window = win; else delete global.window;
  const own = [.../const OWN[^\n]*= (\[\[.*\]\]);/.exec(fs.readFileSync(path.join(T, 'src/views/findAll.ts'), 'utf8'))[1].matchAll(/\['(\w+)', '([^']+)'\]/g)].map((m) => [m[1], Rt.parseRoute(`#${m[2]}moss%20garden`)]);
  ok('the words of the whole app\'s search carried over: each section\'s own search', own.length === 5 && own.every(([id, r]) => Rt.sectionOfRoute(r) === id && (id === 'manga' ? r.page === 'search' && new URLSearchParams(r.at).get('q') === 'moss garden' : r.q === 'moss garden' && (!('tab' in r) || r.tab === 'search'))), own);
  // ---- the bar
  const s = (navMain, addons = env.addons) => ({ addons, navMain }); const ids = (r) => r && [r.main.map((x) => x[0]).join(), r.menu.map((x) => x[0]).join()];
  ok('not chosen yet: four places, the rest in the menu, Settings with them', JSON.stringify(ids(N.phoneSplit(s(), places))) === '["downloads,search,anime,tv","videos,capture,files,subs,settings"]', ids(N.phoneSplit(s(), places)));
  ok('five chosen, Settings among them', ids(N.phoneSplit(s(['files', 'settings', 'anime', 'tv', 'downloads']), places))[0] === 'files,settings,anime,tv,downloads');
  ok('six kept from before: the first five', N.phoneSplit(s(['files', 'settings', 'anime', 'tv', 'downloads', 'subs']), places).main.length === 5);
  ok('one of three gone with its add-on: the next stands in', ids(N.phoneSplit(s(['tv', 'files', 'downloads']), places.filter((p) => p[0] !== 'tv')))[0] === 'files,downloads,search');
  ok('few places: all on the bar, no menu', N.phoneSplit({ addons: [] }, N.navPlacesAll({ addons: ['anime', 'files'] })) === null);
  // (Few places, arranged: his order stands, what he put in the menu stays there, what came since is on the bar.)
  { const few = N.navPlacesAll({ addons: ['anime', 'files'] }); const sp = (navMain, navOrder) => ids(N.phoneSplit({ addons: [], navMain, navOrder }, few));
    ok('five places, one dragged into the menu: it stays there', JSON.stringify(sp(['downloads', 'search', 'files', 'settings'], ['downloads', 'search', 'files', 'settings', 'anime'])) === '["downloads,search,files,settings","anime"]', sp(['downloads', 'search', 'files', 'settings'], ['downloads', 'search', 'files', 'settings', 'anime']));
    ok('five places in another order, none in the menu', JSON.stringify(sp(['settings', 'files', 'downloads', 'search', 'anime'], ['settings', 'files', 'downloads', 'search', 'anime'])) === '["settings,files,downloads,search,anime",""]');
    ok('a place that came since stands on the bar', JSON.stringify(sp(['files', 'downloads', 'settings'], ['files', 'downloads', 'settings'])) === '["files,downloads,settings,search,anime",""]');
    ok('never fewer than three on the bar', sp(['files'], few.map((x) => x[0]))[0].split(',').length === 3); }
  const mv = (b, m, k, to) => { const r = N.barMove(b.split(''), m.split(''), k, to); return `${r.bar.join('')}|${r.menu.join('')}`; };
  ok('dragged within the bar', mv('abcd', 'ef', 'd', 0) === 'dabc|ef');
  ok('dragged into the bar, and out of it', mv('abcd', 'ef', 'e', 1) === 'aebcd|f' && mv('abcd', 'ef', 'a', 5) === 'bcd|eaf', [mv('abcd', 'ef', 'e', 1), mv('abcd', 'ef', 'a', 5)]);
  ok('a sixth: the last of the bar goes to the menu', mv('abcde', 'fg', 'f', 0) === 'fabcd|eg');
  ok('never under three: the next of the menu comes over', mv('abc', 'de', 'a', 4) === 'bcd|ae' && mv('abc', 'de', 'c', 3) === 'abd|ce', [mv('abc', 'de', 'a', 4), mv('abc', 'de', 'c', 3)]);
  ok('a step up from the menu into a full bar is a step', mv('abcde', 'fg', 'f', 5) === 'abcdf|eg', mv('abcde', 'fg', 'f', 5));
  // ---- what is found
  const F = [{ label: 'Schedule', more: 'Anime' }, { label: 'My list', more: 'Anime' }, { label: 'Downloads' }, { label: 'Finished', more: 'Downloads' }, { label: 'Down at the Sea' }, { label: 'الأنمي' }, { label: 'أفلام ومسلسلات' }];
  const f = (q) => R.pickBest(q, F, 9).map((x) => x.label);
  ok('the name itself first, then what starts with it, then what it belongs to', JSON.stringify(f('downloads')) === '["Downloads","Finished"]' && f('down')[0] === 'Downloads' && f('down').includes('Down at the Sea'), [f('downloads'), f('down')]);
  ok('two words, each found in the name or the place', JSON.stringify(f('anime sched')) === '["Schedule"]', f('anime sched'));
  ok('Arabic without its hamza', f('الانمي')[0] === 'الأنمي' && f('افلام')[0] === 'أفلام ومسلسلات', [f('الانمي'), f('افلام')]);
  ok('nothing for nothing', !f('').length && !f('zzz').length);
  // ---- the app's icon held
  const res = path.join(T, 'native/android/res'); const xml = fs.readFileSync(path.join(res, 'xml/shortcuts.xml'), 'utf8'); const main = fs.readFileSync(path.join(T, 'native/android/MainActivity.java'), 'utf8');
  const go = [...xml.matchAll(/android:data="kurokawatools:\/\/go\/(\w+)"/g)].map((m) => m[1]); const taken = /matches\("\/\(([\w|]+)\)"\)/.exec(main)?.[1].split('|');
  ok('four places, each one the app takes', go.length === 4 && go.every((g) => taken?.includes(g)) && new RegExp(`\\^\\\\/\\(${taken.join('\\|')}\\)\\$`).test(fs.readFileSync(path.join(T, 'src/main.ts'), 'utf8')), { go, taken });
  ok('each with a picture and a name in the five languages', go.every((g) => fs.existsSync(path.join(res, `drawable/kt_go_${g}.xml`)) && ['', '-ar', '-ja', '-ko', '-zh'].every((l) => new RegExp(`name="kt_go_${g}">[^<]{2,}<`).test(fs.readFileSync(path.join(res, `values${l}/kt_shortcuts.xml`), 'utf8')))));
  ok('a page that crashed is not where the start goes by itself', /revived = savedInstanceState != null && !\(renderGoneAt > 0 && renderGoneCrash\);/.test(main));
  const M = await import(path.join(T, 'native/android/manifest.mjs')); const base = '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:icon="x"><activity android:name=".MainActivity"><intent-filter><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" />\n </intent-filter></activity></application></manifest>';
  const once = M.patchManifest(base); ok('named on the launcher\'s activity, once', (once.match(/android\.app\.shortcuts/g) ?? []).length === 1 && once.indexOf('android.app.shortcuts') < once.indexOf('</activity>') && (M.patchManifest(once).match(/android\.app\.shortcuts/g) ?? []).length === 1);
  fs.rmSync(dir, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
