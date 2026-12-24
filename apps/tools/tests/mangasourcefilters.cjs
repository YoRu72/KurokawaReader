// The Manga query in the words of twelve real extensions (tests/data/manga/sourceFilters.cjs), in plain node: what each is
// told, what it is believed to keep, and what is left to the works' facts.   node tests/mangasourcefilters.cjs
const path = require('path'), esbuild = require('esbuild'), assert = require('assert');
const SRC = path.join(__dirname, '..', 'src', 'manga'), LISTS = require('./data/manga/sourceFilters.cjs');
let pass = 0, fail = 0; const ok = (what, cond, extra) => { if (cond) { pass++; console.log(`PASS - ${what}`); } else { fail++; console.log(`FAIL - ${what}${extra === undefined ? '' : `\n       ${JSON.stringify(extra).slice(0, 900)}`}`); } };
class Mem { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });

(async () => {
  const r = await esbuild.build({ stdin: { contents: "export * from './askSource'; export * from './query'; export { conditionsOf } from './fits'; export { loadAliases, isChildWord } from './tagFind';", resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error' });
  const M = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64')); await M.loadAliases(); const typedLine = require('./helpers/askedLine.cjs').askedLine(M);
  const src = (ext) => LISTS.find((x) => x.ext === ext), NOTHING = { types: [], tags: [], groups: [], langs: [], sources: [] };
  /** Which fields changed, as «group/name=value». */
  const diff = (a, b, g = '') => b.flatMap((f, i) => (f.kind === 'group' ? diff(a[i].fields, f.fields, `${f.name}/`) : JSON.stringify(a[i].state) === JSON.stringify(f.state) ? [] : [`${g}${f.name}=${f.kind === 'select' ? f.values[f.state] : f.kind === 'sort' ? `${f.values[f.state.index]}${f.state.ascending ? ' up' : ''}` : f.state}`]));
  const ask = (ext, typed, o = {}) => {
    const s = src(ext), q = { ...typedLine(typed), ...(o.q ?? {}) }, h = M.withLeftOut(q, { ...NOTHING, ...(o.out ?? {}) }); const ratings = q.ratings.length ? q.ratings : o.adult ? ['safe', 'suggestive', 'erotica', 'explicit'] : ['safe', 'suggestive'];
    const p = M.planSource(s.fields, h, M.conditionsOf(h), ratings, { warning: s.warning, latest: true });
    return p && { asks: p.asks.map((a) => ({ how: a.how, text: a.text, set: a.filters ? diff(s.fields, a.filters) : null, raw: a.filters })), met: [...p.met].sort(), sure: [...p.sure] };
  };
  const says = (p, i, ...what) => what.every((w) => p?.asks[i]?.set?.includes(w));

  // ---- wanted tags, in ten languages
  const isekai = { 'all/mangadex': 'Genre/Isekai=1', 'lib-multisrc/madara': 'Genres/Isekai=true', 'es/ikigaimangas': 'Géneros/Isekai=true', 'ru/desu': 'Жанры/Исекай=1', 'ja/comicfuz': 'Tags=異世界', 'th/rankermanga': 'Genre=Isekai', 'id/komiku': 'Genre 1=Isekai' };
  ok('one tag is told to every source that has a word for it', Object.entries(isekai).every(([ext, w]) => { const p = ask(ext, 'tag:isekai'); return p.asks.length === 1 && says(p, 0, w) && p.met.includes('+tag:isekai'); }), Object.keys(isekai).map((e) => ask(e, 'tag:isekai')?.asks));
  ok('a source without a word for it, and nothing to search for, is not asked at all', ['ar/teamx', 'tr/mangadenizi', 'zh/manhuagui', 'ko/blacktoon'].every((e) => ask(e, 'tag:isekai') === null));
  const romance = { 'ar/arabtoons': 'التصنيفات/رومانسي=1', 'ar/teamx': 'التصنيفات=رومانسي', 'tr/mangadenizi': 'Kategori=Romantizm', 'ru/desu': 'Жанры/Романтика=1', 'zh/manhuagui': '按剧情=爱情', 'ja/comicfuz': 'Tags=恋愛', 'ko/blacktoon': 'Tag/연애/순정=1' };
  ok('romance in Arabic, Turkish, Russian, Chinese, Japanese and Korean', Object.entries(romance).every(([ext, w]) => says(ask(ext, 'tag:romance'), 0, w)), Object.keys(romance).map((e) => ask(e, 'tag:romance')?.asks[0].set));
  const two = 'tag:isekai tag:romance'; let p = ask('lib-multisrc/madara', two);
  ok('two tags: the source’s own «all of them» is chosen, and both are believed', says(p, 0, 'Genre condition=AND', 'Genres/Isekai=true', 'Genres/Romance=true') && p.met.includes('+tag:isekai') && p.met.includes('+tag:romance'), p);
  p = ask('id/komiku', two); ok('two lists of the same words take one each', says(p, 0, 'Genre 1=Isekai', 'Genre 2=Romance') && p.met.length === 2, p);
  p = ask('ru/desu', two); ok('two boxes of which nobody says how they add up are told, and believed for nothing', says(p, 0, 'Жанры/Исекай=1', 'Жанры/Романтика=1') && !p.met.length, p);
  p = ask('ja/comicfuz', two); ok('one list, two tags: one is told, the other is left to the facts', p.asks.length === 1 && p.met.join() === '+tag:isekai', p);
  p = ask('th/rankermanga', two, { q: { yesMode: 'any' } }); ok('any of two in one list: a request for each', p.asks.map((a) => a.set.join()).join(' | ') === 'Genre=Isekai | Genre=Romance' && p.met.join() === '+tags', p);
  p = ask('all/mangadex', two, { q: { yesMode: 'any' } }); ok('any of two where the source can say it itself', says(p, 0, 'Tags mode/Included tags mode=Or') && p.asks.length === 1 && p.met.includes('+tags'), p);

  // ---- left out
  p = ask('all/mangadex', '-tag:harem'); ok('left out where a box can say «not»', says(p, 0, 'Theme/Harem=2') && p.met.includes('-tag:harem'), p);
  p = ask('lib-multisrc/madara', 'tag:isekai -tag:harem'); ok('where it cannot, it is not believed: the facts have to say', !p.met.includes('-tag:harem') && !JSON.stringify(p.asks[0].set).includes('Harem'), p);
  p = ask('all/mangadex', '-manhwa'); ok('without Korean works: the other languages are ticked', says(p, 0, 'Original language/Japanese (Manga)=true', 'Original language/Chinese (Manhua)=true') && !JSON.stringify(p.asks[0].set).includes('Korean') && p.met.includes('-type:manhwa'), p);
  p = ask('id/komiku', '-manhwa'); ok('one list of kinds: a request for each that stays', p.asks.map((a) => a.set.join()).join(' | ') === 'Tipe=Manga | Tipe=Manhua' && p.met.includes('-type:manhwa'), p);
  p = ask('id/komiku', 'moon -manhwa'); ok('with words to look for that is one request, and the facts sort it', p.asks.length === 1 && p.asks[0].text === 'moon' && !p.met.includes('-type:manhwa'), p);
  p = ask('ru/desu', '', { out: { types: ['manhwa'] } }); ok('what is always left out is told as well', says(p, 0, 'Тип/Манга=true', 'Тип/Маньхуа=true') && !JSON.stringify(p.asks[0].set).includes('Манхва'), p);
  ok('and boxes that are no kinds are ticked with them, so nothing is lost', says(p, 0, 'Тип/Ваншот=true', 'Тип/Комикс=true'), p);

  // ---- kinds, places, states, readers
  p = ask('zh/manhuagui', 'type:manhwa'); ok('«Korea» under «by region» is Korean comics', says(p, 0, '按地区=韩国') && p.met.includes('+type'), p);
  p = ask('ar/teamx', 'type:manhwa,manhua'); ok('Korean or Chinese: two requests', p.asks.map((a) => a.set.join()).join(' | ') === 'النوع=مانهوا كورية | النوع=مانها صينية', p);
  p = ask('zh/manhuagui', 'type:comic'); ok('«Europe and America» is asked for comics', says(p, 0, '按地区=欧美') && p.met.includes('+type'), p); p = ask('ru/desu', 'type:comic,manga'); ok('«Комикс» beside manga', says(p, 0, 'Тип/Манга=true', 'Тип/Комикс=true'), p); p = ask('ru/desu', '-type:comic'); ok('… and without it', says(p, 0, 'Тип/Манга=true', 'Тип/Манхва=true') && !JSON.stringify(p.asks[0].set).includes('Комикс') && p.met.includes('-type:comic'), p);
  p = ask('all/mangadex', 'type:webtoon'); ok('a webtoon is asked for as the long strip', says(p, 0, 'Format/Long Strip=1') && p.met.includes('+tag:long-strip'), p); ok('a kind a source has no word for: not asked for it', ask('ar/teamx', 'type:thai') === null && ask('id/komiku', 'type:european') === null);
  // (Lists as some sources of all languages have them.)
  const box = (name) => ({ kind: 'check', name, state: false }), told = (fields, typed) => { const h = M.withLeftOut(M.parseTyped(typed).query, NOTHING); const x = M.planSource(fields, h, M.conditionsOf(h), ['safe', 'suggestive'], { warning: 'safe', latest: true }); return x && { set: x.asks.map((a) => (a.filters ? diff(fields, a.filters).join() : '')), met: [...x.met] }; };
  const from = [{ kind: 'group', name: 'Original Language', fields: ['English', 'French', 'German', 'Portuguese (Brazil)', 'Thai', 'Korean', 'Tagalog'].map(box) }], tongue = [{ kind: 'group', name: 'Language', fields: ['English', 'Thai', 'Korean'].map(box) }], land = [{ kind: 'select', name: 'Quốc gia', values: ['Tất cả', 'Trung Quốc', 'Việt Nam', 'Hàn Quốc', 'Nhật Bản', 'Mỹ'], state: 0 }];
  ok('a list of original languages: English is a comic, French and German both European, Brazilian Latin American', ['type:comic', 'type:european', 'type:latin', 'type:thai', 'type:manhwa'].map((x) => told(from, x).set[0]).join(' | ') === 'Original Language/English=true | Original Language/French=true,Original Language/German=true | Original Language/Portuguese (Brazil)=true | Original Language/Thai=true | Original Language/Korean=true', ['type:comic', 'type:european', 'type:latin', 'type:thai', 'type:manhwa'].map((x) => told(from, x)));
  ok('a list of countries, in Vietnamese', ['type:vietnamese', 'type:comic', 'type:manga', 'type:manhua'].map((x) => told(land, x)?.set[0]).join(' | ') === 'Quốc gia=Việt Nam | Quốc gia=Mỹ | Quốc gia=Nhật Bản | Quốc gia=Trung Quốc', ['type:vietnamese', 'type:comic', 'type:manga', 'type:manhua'].map((x) => told(land, x)));
  ok('a list of what works are translated into says nothing of where they are from', told(tongue, 'type:manhwa') === null && told(tongue, 'type:thai') === null, [told(tongue, 'type:manhwa')]); ok('French alone is not «European»', told([{ kind: 'select', name: 'Type', values: ['All', 'Manga', 'Manhwa', 'European'], state: 0 }], 'origin:fr') === null);
  p = ask('th/rankermanga', 'type:manhwa'); ok('a kind that is only among the genres', says(p, 0, 'Genre=Manhwa'), p);
  const done = { 'all/mangadex': 'Status/Completed=true', 'ar/arabtoons': 'الحالة/مكتمل=true', 'ar/teamx': 'الحالة=مكتمل', 'es/ikigaimangas': 'Estados/Completa=true', 'tr/mangadenizi': 'Durum=Tamamlandı', 'ru/desu': 'Статус/Завершено=true', 'zh/manhuagui': '按进度=完结', 'ko/blacktoon': 'Status=완결', 'th/rankermanga': 'Genre=การ์ตูนที่จบแล้ว', 'id/komiku': 'Status=Tamat' };
  ok('finished ones, in every one of the languages', Object.entries(done).every(([ext, w]) => { const x = ask(ext, 'status:finished'); return says(x, 0, w) && x.met.includes('status'); }), Object.keys(done).map((e) => ask(e, 'status:finished')?.asks[0].set));
  const boys = { 'all/mangadex': 'Publication demographic/Shounen=true', 'ar/teamx': 'التصنيفات=شونين', 'es/ikigaimangas': 'Géneros/Shonen=true', 'tr/mangadenizi': 'Demografi=Genç Erkek (Shounen)', 'ru/desu': 'Жанры/Сёнен=1', 'zh/manhuagui': '按受众=少年', 'ko/blacktoon': 'Tag/소년=1' };
  ok('for whom it is made', Object.entries(boys).every(([ext, w]) => says(ask(ext, 'audience:shounen'), 0, w)), Object.keys(boys).map((e) => ask(e, 'audience:shounen')?.asks[0].set));

  // ---- numbers, names, orders
  p = ask('zh/manhuagui', 'year:2020-2021'); ok('two years in one list: a request for each', p.asks.map((a) => a.set.join()).join(' | ') === '按年份=2020年 | 按年份=2021年' && p.met.includes('years'), p);
  p = ask('lib-multisrc/madara', 'year:2020'); ok('a year to type in', says(p, 0, 'Year of Released=2020') && p.met.includes('years'), p);
  p = ask('all/mangadex', 'year:1990-2020'); ok('«Created at» is no year, and a source that cannot say it is not asked', p === null, p);
  p = ask('lib-multisrc/madara', 'artist:"Inoue Mitsuru"'); ok('who drew it goes into the line for the artist', says(p, 0, 'Artist=Inoue Mitsuru') && p.asks[0].text === '' && p.met.join() === '+by:artist:inoue mitsuru', p);
  p = ask('all/mangadex', 'by:Boichi'); ok('and into the one line for makers there is', says(p, 0, 'Author=Boichi') && p.met.join() === '+by:any:boichi', p);
  p = ask('ru/desu', 'by:Boichi'); ok('without such a line the name is looked for, and only what is known to be theirs may stay', p.asks[0].text === 'Boichi' && p.sure.join() === '+by:any:boichi' && !p.met.length, p);
  p = ask('all/mangadex', '-by:Boichi'); ok('a maker who is left out is told to nobody', !JSON.stringify(p.asks).includes('Boichi'), p);
  const top = { 'all/mangadex': 'Sort=Rating', 'lib-multisrc/madara': 'Order By=Rating', 'ar/arabtoons': 'الترتيب حسب=الأعلى تقييماً', 'es/ikigaimangas': 'Ordenar por=Número de valoración', 'tr/mangadenizi': 'Sıralama=En Yüksek Puan', 'zh/manhuagui': '排序方式=评分最高', 'id/komiku': 'Order=Peringkat' };
  ok('the best rated first', Object.entries(top).every(([ext, w]) => says(ask(ext, 'sort:score'), 0, w)), Object.keys(top).map((e) => ask(e, 'sort:score')?.asks));
  p = ask('all/mangadex', 'sort:title'); ok('by title, upwards', says(p, 0, 'Sort=Alphabetic up'), p);
  ok('the newest where there is no order to choose', ask('th/rankermanga', 'sort:latest').asks[0].how === 'latest' && ask('th/rankermanga', '').asks[0].how === 'popular');

  // ---- filters that do not go with words
  p = ask('ar/teamx', 'moon tag:action status:finished'); ok('«filters are dropped when searching» (Arabic): only the words, and nothing is believed', p.asks.length === 1 && p.asks[0].text === 'moon' && !p.asks[0].set && p.met.join() === 'text', p);
  p = ask('ja/comicfuz', 'moon tag:sports'); ok('the same in English', !p.asks[0].set && p.met.join() === 'text', p);
  p = ask('ja/comicfuz', 'tag:sports'); ok('without words they are used', says(p, 0, 'Tags=スポーツ'), p);
  const note = (t) => { const s = { fields: [{ kind: 'header', name: t }, { kind: 'group', name: 'Genres', fields: [{ kind: 'check', name: 'Action', state: false }] }] }; const h = M.withLeftOut(M.parseTyped('moon tag:action').query, NOTHING); return !M.planSource(s.fields, h, M.conditionsOf(h), ['safe', 'suggestive'], { warning: 'safe', latest: false }).asks[0].filters; };
  const no = ['NOTE: Ignored if using text search!', 'NOTE: Filters are ignored if using text search.', 'Se ignora al buscar por texto', 'Os filtros são ignorados na busca por texto', "La recherche par texte ignore les filtres", 'Filter diabaikan saat mencari judul', '검색어 입력 시 필터는 무시됩니다', '輸入關鍵字搜尋時，篩選不會生效', '关键词搜索时不使用筛选', '注意：不影響按標題搜索', 'キーワード検索ではジャンルは無視されます'];
  ok('that sentence in eight languages', no.every(note), no.filter((x) => !note(x)));
  const yes = ['Note: Search and active filters are applied together', 'Genres filter may not work for all sources', 'Separate tags with commas (,)', "Press 'Reset' to attempt to show the genres"]; ok('and what only looks like it', yes.every((x) => !note(x)), yes.filter(note));

  // ---- for adults, and characters who are children
  p = ask('lib-multisrc/madara', 'tag:romance'); ok('while such works are hidden, the list says so', says(p, 0, 'Adult Content=None'), p);
  p = ask('ru/desu', 'tag:romance'); ok('or the tag is left out', says(p, 0, 'Жанры/Хентай=2'), p);
  p = ask('lib-multisrc/madara', 'rating:erotica,explicit', { adult: true }); ok('only for adults, when that is asked for', says(p, 0, 'Adult Content=Only') && p.met.includes('rating'), p);
  p = ask('all/mangadex', 'rating:erotica,explicit', { adult: true }); ok('ratings that come ticked are cleared', says(p, 0, 'Content rating/Safe=false', 'Content rating/Suggestive=false', 'Content rating/Erotica=true', 'Content rating/Pornographic=true'), p);
  const every = LISTS.flatMap((s) => ['', 'tag:romance', 'tag:school-life sort:score', 'type:manga', 'moon', 'rating:explicit'].flatMap((t) => (ask(s.ext, t, { adult: true })?.asks ?? []).map((a) => [s, a])));
  const chosen = (list) => list.flatMap((f) => (f.kind === 'group' ? chosen(f.fields) : f.kind === 'select' ? [f.values[f.state]] : f.kind === 'check' ? (f.state ? [f.name] : []) : f.kind === 'tri' ? (f.state === 1 ? [f.name] : []) : []));
  ok('a word for characters who are children is never chosen, whatever is asked', every.length > 40 && every.every(([, a]) => !a.raw || !chosen(a.raw).some(M.isChildWord)));
  ok('and left out wherever a box can say «not»', every.filter(([s]) => s.ext === 'all/mangadex').every(([, a]) => a.set?.includes('Theme/Loli=2') && a.set.includes('Theme/Shota=2')));
  const tagsLine = { fields: [{ kind: 'header', name: 'Separate tags with commas (,)' }, { kind: 'header', name: 'Prepend with dash (-) to exclude' }, { kind: 'text', name: 'Tags', state: '' }] }; const h18 = M.withLeftOut(typedLine('tag:romance -tag:harem'), NOTHING); const line = M.planSource(tagsLine.fields, h18, M.conditionsOf(h18), ['safe', 'suggestive', 'erotica', 'explicit'], { warning: 'adult', latest: false });
  ok('a line of tags to type in: commas, a dash for «not», and those two words always', line.asks[0].filters[2].state === 'romance, -harem, -lolicon, -shotacon', line.asks[0].filters[2]);
  { const text = (name) => ({ kind: 'text', name, state: '' }), sided = [...tagsLine.fields.slice(0, 2), text('Male Tags'), text('Female Tags'), { kind: 'header', name: 'Please do not put Female/Male tags here' }, text('Tags')], l = M.planSource(sided, h18, M.conditionsOf(h18, h18.query), ['safe', 'suggestive', 'erotica', 'explicit'], { warning: 'adult', latest: true }); ok('… men and women in lines of their own: those two words where they stand there, and nothing else is left out in words it may not know', l.asks[0].filters.map((f) => f.state).join('|') === '||-shota|-loli||romance' && !l.met.has('-tag:harem') && l.met.has('+tag:romance'), l.asks[0].filters); }

  // ---- names, as this source writes them (askAll.ts asks the book of names)
  const spelt = (fields, typed, spell) => { const h = M.withLeftOut(typedLine(typed), NOTHING); return M.planSource(fields, h, M.conditionsOf(h), ['safe', 'suggestive', 'erotica', 'explicit'], { warning: 'safe', latest: true }, spell); }; const field = (...names) => names.map((name) => ({ kind: 'text', name, state: '' })); const states = (a) => a.filters.map((f) => f.state).join('|');
  const swap = (_, name) => [name.split(' ').reverse().join(' '), name]; p = spelt(field('Author', 'Year'), 'by:"Ann Reed"', swap); ok('a person goes into the author’s field the way the source writes the name', p.asks.length === 1 && states(p.asks[0]) === 'Reed Ann|', p.asks);
  p = spelt(field('Author', 'Artist'), 'by:"Ann Reed"', swap); ok('an author’s field and an artist’s: two requests, for either will do', p.asks.length === 2 && p.asks.map(states).sort().join() === 'Reed Ann|,|Reed Ann', p.asks);
  p = spelt(field('Year'), 'by:"Ann Reed" tag:romance', swap); ok('no field for names: searched for as words, and what comes is not taken for theirs', p.asks[0].text === 'Reed Ann' && [...p.sure].some((x) => /reed/i.test(x)) && ![...p.met].some((x) => /reed/i.test(x)), p);

  // ---- the shape that goes back
  const same = (a, b) => a.length === b.length && a.every((f, i) => f.kind === b[i].kind && f.name === b[i].name && (f.kind !== 'group' || same(f.fields, b[i].fields)));
  ok('what is sent is the whole list in its own shape, and the list it came from is untouched', every.every(([s, a]) => !a.raw || same(s.fields, a.raw)) && (() => { try { delete require.cache[require.resolve('./data/manga/sourceFilters.cjs')]; assert.deepStrictEqual(LISTS, require('./data/manga/sourceFilters.cjs')); return true; } catch { return false; } })());
  ok('never more than three requests to a page', LISTS.every((s) => ['type:manga,manhwa,manhua tag:romance tag:action tag:fantasy tag:comedy', 'status:ongoing,finished,hiatus audience:shounen,seinen,josei', 'year:2015-2022'].every((t) => (ask(s.ext, t, { q: { yesMode: 'any' } })?.asks.length ?? 0) <= 3)));

  // ---- what comes back
  const S = { id: '9', name: 'Bay', lang: 'en', home: 'https://bay.example', warning: 'safe', version: 1 }, plan = { met: new Set(['+tag:isekai', 'status']), vocabulary: new Set(['isekai', 'romance', 'harem', 'action']) };
  let v = M.sourceVoice({ sourceId: '9', url: '/a', title: 'Moon Harbour', genres: ['Isekai', 'Romance'], status: 'Completed', author: 'Ann Reed', artist: 'Bo Lind' }, S, plan, 4);
  ok('an entry is a voice: tags, state, makers by what they did, its language, its place', v.has.join() === 'isekai,romance' && v.tells('harem') && !v.tells('sports') && v.status === 'finished' && v.writers.join() === 'Ann Reed' && v.artists.join() === 'Bo Lind' && v.readIn.join() === 'en' && v.rank === 4 && v.met.has('+tag:isekai'), v);
  v = M.sourceVoice({ sourceId: '9', url: '/b', title: 'Salt', genres: ['Action', 'Romance'] }, S, plan, 0); ok('it lists the genres and not the one that was asked for: it is not believed', !v.met.has('+tag:isekai') && v.met.has('status'), v);
  v = M.sourceVoice({ sourceId: '9', url: '/c', title: 'Salt' }, S, plan, 0); ok('it says nothing of genres: what it was told counts', v.met.has('+tag:isekai') && !v.tells, v);
  ok('signs of a Korean work: the title in Korean on a source that is not, the word webtoon, the source’s name', M.sourceVoice({ sourceId: '9', url: '/d', title: '소금 항구' }, S, plan, 0).hint === 'ko' && M.sourceVoice({ sourceId: '9', url: '/d', title: 'X', genres: ['Webtoon'] }, S, plan, 0).hint === 'ko' && M.sourceVoice({ sourceId: '9', url: '/d', title: 'X' }, { ...S, name: 'Bay Toons' }, plan, 0).hint === 'ko' && !M.sourceVoice({ sourceId: '9', url: '/d', title: '소금 항구' }, { ...S, lang: 'ko' }, plan, 0).hint);
  const ten = (t) => Array.from({ length: 10 }, (_, i) => ({ title: `${t} ${i}` }));
  { const ar = 'هجوم العمالقة', shelf = Array.from({ length: 12 }, (_, i) => ({ title: `Shelf ${i}` })); const all = (l, x, lang) => [...new Set(M.heard(l, x, undefined, lang))].join(); ok('asked in Arabic, an English source sends its whole shelf: not shown; an Arabic one, or a handful, may know the name', all(shelf, ar, 'en') === 'doubt' && all(shelf, ar, 'ar') === 'open' && all(shelf, ar, 'all') === 'open' && all(shelf.slice(0, 3), ar, 'en') === 'yes' && all(shelf, 'moon', 'ar') === 'doubt', [all(shelf, ar, 'en'), all(shelf, ar, 'ar'), all(shelf.slice(0, 3), ar, 'en')]); }
  { const at = { id: 'q', version: 1 }, l = (x) => Array.from({ length: 12 }, (_, i) => `/${x}${i}`), W = (...x) => new Set(x); M.forgetListening(); const a = [M.listens(at, W('+isekai'), l('a')), M.listens(at, W('+isekai', '-harem'), l('a')), M.listens(at, W('+isekai', '+comedy'), l('a')), M.listens(at, W('+horror'), l('b')), M.listens(at, W('+sports'), l('b')), M.listens(at, W('+romance'), l('c'))].join(); ok('a source that gives the same works for two kinds that have nothing in common does not heed its filter', a === 'true,true,true,true,false,false', a); M.forgetListening(); }
  { const at = { id: 'q', version: 1 }, l = (x) => Array.from({ length: 12 }, (_, i) => `/${x}${i}`), W = (...x) => new Set(x); M.forgetListening(); const a = [M.listens(at, W('+type'), l('a')), M.listens(at, W('+origin'), l('a')), M.listens(at, W('+audience'), l('a')), M.listens(at, W('+tag:horror'), l('b')), M.listens(at, W('+type', '+tag:sports'), l('c'))].join(); ok('… one that has manga only gives all it has for «manga» and for «from Japan», and is believed', a === 'true,true,true,true,true', a); M.forgetListening(); }
  ok('a single one is believed; in a handful what does not hold the words is open, but for another script; in a long list it waits for somebody who knows, and in another script nobody can say', M.heard([{ title: 'x' }], 'moon').join() === 'yes' && M.heard([{ title: 'Moon Harbour' }], 'moon tide').join() === 'open' && M.heard([{ title: 'Moon Harbour' }, { title: 'x' }, { title: '月の港' }], 'moon').join() === 'yes,open,yes' && M.heard([...ten('Work'), { title: 'Moon Harbour' }, { title: 'x', altTitles: ['The Moon'] }, { title: '月の港' }], 'moon').join() === [...Array(10).fill('doubt'), 'yes', 'yes', 'open'].join() && M.heard([{ title: 'x' }], 'moon', true).join() === 'doubt');
  ok('a list that has to be opened again for its genres is known as such', M.unripe([{ kind: 'text', name: 'Author', state: '' }, { kind: 'header', name: "Press 'Reset' to attempt to show the genres" }]) && M.unripe([{ kind: 'header', name: 'اضغط على «إعادة تعيين» لعرض التصنيفات' }]) && !LISTS.some((s) => M.unripe(s.fields)));
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
