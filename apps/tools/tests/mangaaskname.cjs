// How a source is asked for a person, a circle, a group, a magazine, a publisher, a parody or a character
// (src/manga/askName.ts), in node. The filter lists are made up, each after a form that real extensions have:
//   · a field for the name, in a dozen languages; a list of names; boxes; a method beside the field; «search by»; a kind
//     with a name beside it; words with a prefix that a note explains; and the fields that only look like one of these;
//   · how a name is written there: apart by commas, with capitals, turned round, in the site's own script;
//   · leaving out: a three-state box, a minus where the notes allow it, else from the answers;
//   · asking: three spellings at most, «not found» is no fault, a filter that does not listen is not believed, a plain
//     search counts only where the work is theirs, a source that cannot is not asked.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 700)); if (c) passes++; else fails++; }; const eq = (what, a, b) => ok(what, JSON.stringify(a) === JSON.stringify(b), a);
const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) };
const load = async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 }; // (engine.ts reads a setting.)
  const out = await esb.build({ stdin: { contents: "export * from './askName'; export { EngineError } from './engine';", resolveDir: path.join(SRC, 'manga'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty', '.css': 'empty', '.wasm': 'empty', '.svg': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const head = (name) => ({ kind: 'header', name }), text = (name) => ({ kind: 'text', name, state: '' }), select = (name, values, state = 0) => ({ kind: 'select', name, values, state }), check = (name, state = false) => ({ kind: 'check', name, state }), tri = (name) => ({ kind: 'tri', name, state: 0 }), group = (name, ...fields) => ({ kind: 'group', name, fields }), sort = (name, values) => ({ kind: 'sort', name, values, state: null });
/** What is set in a list after an ask, by name. */
const setIn = (was, is) => is.flatMap((f, i) => (f.kind === 'group' ? setIn(was[i].fields, f.fields) : JSON.stringify(f.state) === JSON.stringify(was[i].state) ? [] : [[f.name, f.kind === 'select' ? f.values[f.state] : f.state]]));

(async () => {
  const { waysFor, canAsk, leaveOut, fill, join, likely, askName, forgetHeard, EngineError } = await load();
  const FUJI = ['Tatsuki Fujimoto', '藤本タツキ', 'Fujimoto Tatsuki'];
  const asks = (fields, want) => waysFor(fields, { sort: 'person', plain: false, ...want }).map((w) => w.asks.map((a) => { const set = setIn(fields, fill(fields, a.puts)).map(([n, v]) => `${n}=${v}`).join(' & '); return [a.text && `«${a.text}»`, set].filter(Boolean).join(' + '); }));

  /* ---------- a field for the name ---------- */
  const madara = [text('Author'), text('Artist'), text('Year of Released'), group('Status', check('Completed'), check('OnGoing')), select('Order By', ['Relevance', 'Latest', 'A-Z', 'Rating']), group('Genres', check('Action'), check('Drama'))];
  eq('author and artist are two requests, spelling after spelling', asks(madara, { spellings: FUJI }), [['Author=Tatsuki Fujimoto', 'Artist=Tatsuki Fujimoto'], ['Author=藤本タツキ', 'Artist=藤本タツキ'], ['Author=Fujimoto Tatsuki', 'Artist=Fujimoto Tatsuki']]);
  eq('…only the artist, when only that is wanted', asks(madara, { spellings: ['Boichi'], role: 'artist' }), [['Artist=Boichi']]);
  const one = waysFor([text('Author')], { sort: 'person', role: 'artist', spellings: ['Yusuke Murata'] })[0]; ok('an artist through the author’s field: asked, and said not to be sure', one.how === 'text' && one.own && !one.sure && one.asks[0].as === 'author', one);
  for (const [label, role] of [['Autor', 'author'], ['Yazar', 'author'], ['Çizer', 'artist'], ['Автор', 'author'], ['Художник', 'artist'], ['Penulis', 'author'], ['作者', 'author'], ['作家名', 'author'], ['Lọc theo tác giả', 'author'], ['Họa sĩ', 'artist'], ['المؤلف', 'author'], ['الرسّام', 'artist'], ['작가', 'author'], ['ผู้แต่ง', 'author'], ['Author(s)', 'author'], ['Author (Case-sensitive)', 'author'], ['Artista (ej: uno, otro)', 'artist'], ['Artist or Tag', 'artist'], ['Comic Authors', 'author']]) ok(`«${label}» is a field for the ${role}`, waysFor([text(label)], { sort: 'person', role, spellings: ['A Name'], plain: false })[0]?.sure === true);
  for (const [label, s] of [['Scanlation Group', 'group'], ['Nhóm dịch', 'group'], ['汉化组（逗号分隔）', 'group'], ['Команда перекладу', 'group'], ['Magazines', 'magazine'], ['雑誌・レーベル', 'magazine'], ['Publisher', 'publisher'], ['Издатель', 'publisher'], ['Studio', 'publisher'], ['Parodies', 'parody'], ['Paródia', 'parody'], ['Characters', 'character'], ['Nhân vật', 'character'], ['Circles', 'circle']]) ok(`«${label}» is a field for a ${s}`, canAsk([text(label)], s));
  for (const label of ['ID Tác giả', 'Tag ID', 'Artist CG', 'Author order', 'Title', 'Name', 'Year', 'Uploader notes', 'Tags']) ok(`«${label}» is none`, !waysFor([text(label)], { sort: 'person', spellings: ['A Name'], plain: false }).length);
  ok('an order by author is none', !canAsk([select('Sort by', ['Title', 'Author', 'Newest']), sort('Order', ['Author', 'Title'])], 'person') && !canAsk([select('', ['Title', 'Author', 'Most viewed'])], 'person'));
  ok('«has a group or not» is no list of groups', !canAsk([select('Scanlator Group', ['Any', 'Scanlator Group', 'No Scanlator Group'])], 'group'));
  ok('a genre list that holds «Parody» is none', !canAsk([select('Genre', ['All', 'Action', 'Parody', 'School']), group('Genres', check('Parody'), check('Artist CG'))], 'parody'));
  const both = [text('Author / Artist')]; eq('one field for both is one request', asks(both, { spellings: ['ONE'] }), [['Author / Artist=ONE']]);
  const three = [text('Comic Authors'), text('Manga Authors'), text('Picture Authors')]; eq('three fields of one kind are three requests', asks(three, { spellings: ['Milk'] }), [['Comic Authors=Milk', 'Manga Authors=Milk', 'Picture Authors=Milk']]);

  /* ---------- a group: a circle, or translators ---------- */
  const reader = [text('Author'), text('Group')], gallery = [text('Artists'), text('Groups'), text('Parodies'), text('Characters')];
  ok('Group beside an author: translators', canAsk(reader, 'group')); ok('…beside parodies: a circle, never translators', !canAsk(gallery, 'group'));
  eq('…and a circle is asked for there', asks(gallery, { sort: 'circle', spellings: ['Marmalade Star'] }), [['Groups=Marmalade Star']]);
  eq('no field for circles: where the author stands', asks([text('Author')], { sort: 'circle', spellings: ['CLAMP'] }), [['Author=CLAMP']]);
  ok('Series is a parody only beside characters', canAsk([text('Series'), text('Characters')], 'parody') && !canAsk([text('Series'), text('Author')], 'parody'));

  /* ---------- lists of names ---------- */
  const list = [select('Sort', ['New', 'Old']), select('Autor', ['Todos', 'Akutami Gege', 'fujimoto  tatsuki (12)', 'Oda Eiichiro'])];
  eq('a list: the entry, however it is written there; one request, whatever the spellings', asks(list, { spellings: FUJI }), [['Autor=fujimoto  tatsuki (12)']]);
  ok('…who is not in it is not asked for', !asks(list, { spellings: ['Naoki Urasawa'] }).length);
  eq('…two in one list are told apart by their number', asks([select('Author', ['Any', 'Hayashi', 'Hayashi (II)'])], { spellings: ['Hayashi (II)'] }), [['Author=Hayashi (II)']]);
  eq('…a number that counts works, and one that is part of the name', [asks([select('Author', ['Any', 'Hayashi (2)', 'Mori (31)'])], { spellings: ['Hayashi (2)'] }), asks([select('Author', ['Any', 'Hayashi (2)', 'Mori (31)'])], { spellings: ['Mori'] })], [[['Author=Hayashi (2)']], [['Author=Mori (31)']]]);
  eq('…a name without a letter in it', asks([select('Circle', ['Any', '!?', '△○□×'])], { sort: 'circle', spellings: ['△○□×'] }), [['Circle=△○□×']]);
  const boxes = [group('Artists', tri('Ayase'), tri('Fujimoto Tatsuki')), group('Magazines', check('Weekly Leap', true), check('Monthly Wing'))];
  eq('three-state boxes', asks(boxes, { spellings: FUJI }), [['Fujimoto Tatsuki=1']]);
  eq('boxes that come checked are cleared', asks(boxes, { sort: 'magazine', spellings: ['monthly wing'] }), [['Weekly Leap=false & Monthly Wing=true']]);
  eq('a list for one, a field for the other: both', asks([select('Author', ['All', 'Tatsuki Fujimoto']), text('Artist')], { spellings: ['Tatsuki Fujimoto'] }), [['Author=Tatsuki Fujimoto', 'Artist=Tatsuki Fujimoto']]);

  /* ---------- a method, «search by», a kind with its name ---------- */
  const method = [group('Author', select('Method', ['begin', 'contain', 'end']), text('Author')), group('Artist', select('Method', ['begin', 'contain', 'end']), text('Artist'))];
  eq('a method beside the field: «contain»', asks(method, { spellings: ['Oda'], role: 'author' }), [['Method=contain & Author=Oda']]);
  eq('…as a list of its own', asks([select('Title Method', ['Begins with', 'Contains']), text('Title'), select('Author Method', ['Begins with', 'Contains']), text('Author')], { spellings: ['Oda'] }), [['Author Method=Contains & Author=Oda']]);
  eq('«search by»: the kind chosen, the name as the words', asks([select('Search in', ['Everything', 'Artists', 'Characters', 'Parodies'])], { spellings: ['Ayase'] }), [['«Ayase» + Search in=Artists']]);
  for (const [label, values, said] of [['検索対象', ['作品名', '作家名', '出版社'], '作家名'], ['검색 대상', ['제목', '작가'], '작가'], ['搜索范围', ['站内搜索', '作品', '作者', '标签'], '作者'], ['類型', ['預設', '標籤', '作者'], '作者'], ['Tìm theo', ['Tên truyện', 'Tác giả', 'Họa sĩ'], 'Tác giả'], ['Buscar por', ['Título', 'Autor', 'Compañía'], 'Autor'], ['ค้นหาตาม', ['ชื่อเรื่อง', 'ผู้แต่ง'], 'ผู้แต่ง']]) eq(`«${label}»`, asks([select(label, values)], { spellings: ['Ayase'], role: 'author' }), [[`«Ayase» + ${label}=${said}`]]);
  ok('…a list of kinds of works is none', !canAsk([select('Type', ['Pools', 'Artists'])], 'person') && !canAsk([select('Type', ['All', 'Manga', 'Artist CG'])], 'person'));
  eq('…as boxes: the others are cleared', asks([group('Tìm kiếm theo', check('Tên truyện', true), check('Tác giả', true), check('Mô tả', true))], { spellings: ['Ayase'] }), [['«Ayase» + Tên truyện=false & Mô tả=false']]);
  const pair = [select('Filter Tipe', ['Tidak Ada', 'Penulis', 'Grup', 'Genre', 'Seri', 'Karakter']), text('Nama')];
  eq('a kind, and the name beside it', [asks(pair, { spellings: ['Ayase'] }), asks(pair, { sort: 'circle', spellings: ['Marmalade'] }), asks(pair, { sort: 'parody', spellings: ['Blue Sky'] })], [[['Filter Tipe=Penulis & Nama=Ayase']], [['Filter Tipe=Grup & Nama=Marmalade']], [['Filter Tipe=Seri & Nama=Blue Sky']]]);

  /* ---------- words with a prefix ---------- */
  const howTo = [head('Search How-To:'), head('• Filter mangas by tag: group:foo.'), head('• You must double-quote a tag if it contains spaces: parody:"foo bar".'), head('• Negate a filter with "-": -language:foo.')];
  eq('a prefix that is explained, and its family', [asks(howTo, { spellings: ['Tatsuki Fujimoto'] }), asks(howTo, { sort: 'parody', spellings: ['Blue Sky'] }), asks(howTo, { sort: 'circle', spellings: ['Marmalade'] })], [[['«artist:"tatsuki fujimoto"»']], [['«parody:"blue sky"»']], [['«group:"marmalade"»']]]);
  const inLine = [head('Tags with their namespace, separated by commas; a leading - excludes one (female:glasses, -male:yaoi)'), text('Tags')];
  eq('…in the line under the note', asks(inLine, { spellings: ['Tatsuki Fujimoto'] }), [['Tags=artist:tatsuki fujimoto']]);
  ok('notes that only look like it explain nothing', !canAsk([head('NOTE: Ignored if using text search!'), head('Browse a gallery by searching for gallery:{username}'), head('See https://help.example/x'), head('Search by id with "id:" in front')], 'person'));

  /* ---------- the plain search ---------- */
  eq('no filter for it: the plain search', waysFor([text('Title')], { sort: 'person', spellings: FUJI }).map((w) => [w.how, w.own, w.asks[0].text]), [['plain', false, 'Tatsuki Fujimoto'], ['plain', false, '藤本タツキ'], ['plain', false, 'Fujimoto Tatsuki']]);
  ok('…not for a word that every other title holds', !waysFor([], { sort: 'person', spellings: ['ONE', 'Oh'] }).length);
  ok('…nor for a magazine or a group', !waysFor([], { sort: 'magazine', spellings: ['Weekly Leap'] }).length && !waysFor([], { sort: 'group', spellings: ['Some Scans'] }).length);
  ok('three spellings at most of each', waysFor(madara, { sort: 'person', spellings: ['Aaaaa', 'Bbbbb', 'Ccccc', 'Ddddd', 'aaaaa'] }).map((w) => w.how).join() === 'text,text,text,plain,plain,plain');

  /* ---------- how it is written there ---------- */
  const commas = [head('Separate tags with commas (,)'), head('Prepend with dash (-) to exclude'), text('Artists'), text('Groups'), text('Characters')];
  eq('no comma and no leading minus in a list told apart by commas', asks(commas, { spellings: ['Oda, Eiichiro', '-Kaim-'] }), [['Artists=Eiichiro Oda'], ['Artists=Kaim-']]);
  eq('…elsewhere the comma stays', asks([text('Artist')], { spellings: ['Oda, Eiichiro'] }), [['Artist=Oda, Eiichiro']]);
  eq('capitals where they count', asks([text('Author (Case-sensitive)')], { spellings: ['fujimoto tatsuki'] }), [['Author (Case-sensitive)=Fujimoto Tatsuki']]);
  eq('likely spellings: Latin, and turned round', likely(['藤本タツキ', 'Tatsuki Fujimoto', 'Fujimoto Tatsuki'], 'en').slice(0, 2), ['Tatsuki Fujimoto', 'Fujimoto Tatsuki']);
  eq('…its own script first on a Japanese site', likely(['Tatsuki Fujimoto', '藤本タツキ'], 'ja').slice(0, 3), ['藤本タツキ', 'Tatsuki Fujimoto', 'Fujimoto Tatsuki']);
  eq('…a circle is not turned round', likely(['Marmalade Star'], 'en', 'circle'), ['Marmalade Star']);

  /* ---------- leaving out ---------- */
  const out = (fields, who) => { const l = leaveOut(fields, { sort: 'person', ...who }); return l && [l.text, setIn(fields, fill(fields, l.puts))]; };
  eq('left out by its box', out(boxes, { spellings: FUJI }), ['', [['Fujimoto Tatsuki', 2]]]);
  eq('…by a minus, where the notes allow it', out(commas, { spellings: ['Ayase'] }), ['', [['Artists', '-Ayase']]]);
  eq('…in the search’s own words', out(howTo, { spellings: ['Ayase'] }), ['-artist:"ayase"', []]);
  ok('…not where the notes speak of another field, or of none', !out([head('Separate tags with commas (,)'), head("Prepend with dash (-) to exclude [ Only for 'Tags' ]"), text('Tags'), text('Artists')], { spellings: ['Ayase'] }) && !out([head('Tags — comma separated, -Tag to exclude'), text('Artist'), text('Tags')], { spellings: ['Ayase'] }) && !out(madara, { spellings: ['Ayase'] }));
  eq('one wanted and one left out share a field', join([[[2], 'Ayase']], [[[2], '-Milk']]), [[[2], 'Ayase, -Milk']]);
  const frozen = JSON.stringify(boxes); fill(boxes, [[[0, 1], 1]]); ok('the list that was given is not changed', JSON.stringify(boxes) === frozen);

  /* ---------- asking a source ---------- */
  const src = (o = {}) => ({ id: 's1', version: 1, lang: 'en', filters: true, warning: 'safe', ...o });
  const book = (title, author, more = {}) => ({ sourceId: 's1', url: `/${title}`, title, ...(author ? { author } : {}), ...more });
  /** A made-up site: `answer(text, set, page)` gives works; what it was asked is kept. */
  const site = (fields, answer, open = () => ({})) => { const said = [], opened = []; return { said, opened, engine: { filters: async () => fields, search: async (_id, q, page, f) => { const set = f ? setIn(fields, f) : []; said.push([q, set.map(([n, v]) => `${n}=${v}`).join(' & '), page].filter((x) => x !== '').join(' | ')); const r = answer(q, Object.fromEntries(set), page); if (r instanceof Error) throw r; return Array.isArray(r) ? { items: r, more: false } : r; }, details: async (_id, url) => { opened.push(url); return { sourceId: 's1', url, title: url.slice(1), ...open(url) }; } } }; };
  const titles = (p) => p.items.map((m) => m.title);

  { const s = site([text('Author')], (_q, set) => (set.Author === 'Fujimoto Tatsuki' ? [book('Fire Punch', 'Fujimoto Tatsuki'), book('Look Back', 'Fujimoto Tatsuki')] : []));
    const p = await askName(s.engine, src(), { sort: 'person', spellings: ['Tatsuki Fujimoto', '藤本タツキ'] }).next(); eq('nothing by one spelling: the next', [titles(p), p.how, p.spelling, s.said], [['Fire Punch', 'Look Back'], 'text', 'Fujimoto Tatsuki', ['Author=Tatsuki Fujimoto | 1', 'Author=Fujimoto Tatsuki | 1']]); ok('…its list says whose they are: nothing is opened', !s.opened.length); }
  { const s = site([text('Author')], () => []); const p = await askName(s.engine, src(), { sort: 'person', spellings: ['Aaaaa', 'Bbbbb', 'Ccccc', 'Ddddd'] }).next(); ok('nothing by three: it has nothing, and is not asked in other ways', p.how === 'none' && s.said.length === 3, s.said); }
  { const s = site([text('Author')], (_q, set) => (set.Author === 'Ayase' ? new EngineError('source-error', 'No author named "Ayase"') : [book('Blue', 'Ayase K')])); const p = await askName(s.engine, src(), { sort: 'person', spellings: ['Ayase', 'Ayase K'] }).next(); eq('«no author named …» is nothing found', titles(p), ['Blue']); }
  { const s = site([text('Author')], () => new EngineError('needs-page', 'the site wants to be opened once')); let kind = ''; const run = askName(s.engine, src(), { sort: 'person', spellings: ['Ayase', 'Ayase K'] }); try { await run.next(); } catch (e) { kind = e.kind; } ok('a fault of the site goes to who asked, at once', kind === 'needs-page' && s.said.length === 1, s.said); }
  forgetHeard();
  { // A field that wants an id and does not say so: the whole catalogue comes.
    const all = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((t) => book(t)), s = site([text('Author')], (q) => (q ? [book('Hers', 'Ayase Milk'), book('Not hers', 'Somebody Else')] : all), () => ({ author: 'Somebody Else' })), who = { sort: 'person', spellings: ['Ayase Milk'] };
    const p = await askName(s.engine, src(), who).next(); eq('a filter that does not listen is not believed; the plain search is asked', [titles(p), p.how], [['Hers'], 'plain']); ok('…two works are opened to see it', s.opened.filter((u) => u === '/One' || u === '/Two').length >= 2, s.opened);
    await askName(s.engine, src(), { sort: 'person', spellings: ['Boichi'] }).next(); s.said.length = 0; await askName(s.engine, src(), { sort: 'person', spellings: ['Somebody New'] }).next(); ok('…and one that gave two people the same works is left alone from then on', s.said.every((x) => !x.includes('Author=')), s.said); }
  forgetHeard();
  { // … and nobody is named anywhere, not on the works' own pages either: what it gives for nothing tells.
    const all = Array.from({ length: 12 }, (_, i) => book(`Shelf ${i}`)), deaf = site([text('Author')], (q, set) => (q ? [] : all), () => ({})), who = { sort: 'person', spellings: ['Ayase Milk'] };
    const p = await askName(deaf.engine, src(), who).next(); eq('a source that gives its whole shelf for a name: none of it is theirs', [titles(p), p.how, deaf.said.filter((x) => !/=./.test(x)).length > 0], [[], 'none', true]);
    forgetHeard(); const good = site([text('Author')], (q, set) => (set.Author ? Array.from({ length: 12 }, (_, i) => book(`Hers ${i}`)) : all), () => ({})); const g = await askName(good.engine, src(), who).next(); ok('… one that gives something else for it is believed', titles(g).length === 12 && titles(g)[0] === 'Hers 0', titles(g)); }
  forgetHeard();
  { const s = site([text('Author')], () => [book('Silent')], () => ({ author: 'Ayase Milk' })), who = { sort: 'person', spellings: ['Ayase Milk'] }; await askName(s.engine, src(), who).next(); const n = s.opened.length; await askName(s.engine, src(), who).next(); ok('a list that names nobody: one work is opened to see whose they are, each time', n === 1 && s.opened.length === 2, s.opened); }
  forgetHeard();
  { const s = site([text('Author'), text('Artist')], (_q, set, page) => ({ items: set.Author ? (page === 1 ? [book('Story', 'Ayase Milk'), book('Both', 'Ayase Milk')] : [book('Story 2', 'Ayase Milk')]) : [book('Both', 'Ayase Milk'), book('Art', 'Somebody Else', { artist: 'Ayase Milk' })], more: !!set.Author && page === 1 }));
    const run = askName(s.engine, src(), { sort: 'person', spellings: ['Ayase Milk'] }), a = await run.next(), b = await run.next(), c = await run.next(); eq('author and artist together, each work once, page after page', [titles(a), a.more, titles(b), b.more, titles(c)], [['Story', 'Both', 'Art'], true, ['Story 2'], false, []]); eq('…the request that has no more is not made again', s.said.filter((x) => x.endsWith('| 2')), ['Author=Ayase Milk | 2']); }
  { const s = site([], (q) => (q === 'Tatsuki Fujimoto' ? [book('A book about him', 'Somebody Else'), book('Look Back', 'FUJIMOTO Tatsuki'), book('Known one'), book('Opened, his'), book('Opened, not his'), book('[Circle (Tatsuki Fujimoto)] A doujinshi')] : []), (u) => ({ author: u.includes('not') ? 'X Y' : 'Tatsuki Fujimoto' }));
    const p = await askName(s.engine, src({ filters: false }), { sort: 'person', spellings: ['Tatsuki Fujimoto'] }, { known: (t) => t === 'Known one' }).next(); eq('a plain search: only what is theirs — by the list, the title or the work itself', [titles(p), p.how, p.sure], [['Look Back', 'Known one', 'Opened, his', '[Circle (Tatsuki Fujimoto)] A doujinshi'], 'plain', false]); eq('…only those are opened that say nothing', s.opened, ['/Opened, his', '/Opened, not his']); }
  { const many = Array.from({ length: 30 }, (_, i) => book(`Work ${i}`)); const s = site([], () => many, () => ({ author: 'X Y' })); const p = await askName(s.engine, src({ filters: false }), { sort: 'person', spellings: ['Ayase Milk'] }).next(); ok('…and no more than a few, when none is theirs', p.how === 'none' && s.opened.length <= 9, s.opened.length); }
  { const s = site([text('Title')], () => [book('X')]); const p = await askName(s.engine, src(), { sort: 'magazine', spellings: ['Weekly Leap'] }).next(); ok('a source that cannot is not asked', p.how === 'cannot' && !s.said.length); }
  { const s = site([select('Publisher', ['Any', 'Moon Press'])], () => [book('X')]); const p = await askName(s.engine, src(), { sort: 'publisher', spellings: ['Sun Press'] }).next(); ok('…one whose list lacks the name has nothing', p.how === 'none' && !s.said.length); }
  { const s = site([group('Publishers', check('Moon Press'), check('Sun Press'))], () => [book('X', 'Ayase'), book('Y', 'Milk')]); const p = await askName(s.engine, src(), { sort: 'publisher', spellings: ['Sun Press'] }, { without: [{ sort: 'person', spellings: ['Milk'] }] }).next(); eq('someone left out goes from the answers', [titles(p), s.said], [['X'], ['Sun Press=true | 1']]); }
  { const s = site(commas, () => [book('X', 'Ayase')]); await askName(s.engine, src({ id: 's2' }), { sort: 'circle', spellings: ['Marmalade'] }, { without: [{ sort: 'person', spellings: ['Milk'] }] }).next(); eq('…and by the source, where it can', s.said[0], 'Artists=-Milk & Groups=Marmalade | 1'); }
  { const s = site([text('Author')], () => [book('X', 'fuji-t')]); const p = await askName(s.engine, src({ id: 's3' }), { sort: 'person', spellings: ['Tatsuki Fujimoto'] }, { spellingsAt: () => ['fuji-t'], is: (n) => n.includes('fuji-t') }).next(); eq('the spelling this source uses comes first, and the book says who it is', [titles(p), s.said], [['X'], ['Author=fuji-t | 1']]); }
  { const s = site([], () => [book('[Marmalade] One (Blue Sky)'), book('Two (Red Sea)')]); const p = await askName(s.engine, src({ filters: false, warning: 'adult' }), { sort: 'parody', spellings: ['Blue Sky'] }).next(); eq('a parody by the title’s last bracket', titles(p), ['[Marmalade] One (Blue Sky)']); }
  forgetHeard();
  { // A source that looks the name up first and takes the nearest one it knows.
    const s = site([text('Author')], (_q, set) => (set.Author === 'Known Person' ? [book('K1'), book('K2')] : [book(`N ${set.Author}`), book('N2')]), (u) => ({ author: u.startsWith('/K') ? 'Known Person' : 'Nearest Body' })), ask = (name) => askName(s.engine, src(), { sort: 'person', spellings: [name] }).next();
    eq('the nearest name is somebody else, before one was known there and after, and the field is still asked', [await ask('Nobody Here'), await ask('Known Person'), await ask('Nobody There')].map((p) => [p.how, titles(p)]), [['none', []], ['text', ['K1', 'K2']], ['none', []]]); }
  forgetHeard();
  { let down = true; const s = site([text('Author')], (q) => (q ? [] : [book('X'), book('Y')]), () => { if (down) throw new EngineError('network', 'cut off'); return { author: 'Somebody Else' }; }), ask = (name) => askName(s.engine, src(), { sort: 'person', spellings: [name] }).next(); await ask('Ayase Milk'); down = false; eq('a work that could not be opened proves nothing for the next time', titles(await ask('Boichi')), []); }
  forgetHeard();
  { const s = site([text('Author')], () => ({ items: [book('X', 'Ayase')], more: true })), run = askName(s.engine, src(), { sort: 'person', spellings: ['Ayase'] }); const pages = [await run.next(), await run.next(), await run.next()]; eq('a site that gives its last page for ever comes to an end', [pages.map((p) => p.more), s.said.length], [[true, false, false], 2]); }
  forgetHeard();
  { const s = site([text('Author')], () => [book('One Punch', 'ONE'), book('Quarry', 'Stone Hill'), book('Unsaid')]); eq('a field that holds the name within another: those go that the list gives to somebody else', titles(await askName(s.engine, src(), { sort: 'person', spellings: ['ONE'] }).next()), ['One Punch', 'Unsaid']); }
  forgetHeard();
  { const s = site([text('Artist')], () => [book('One Punch', 'ONE')], () => ({ author: 'ONE' })); eq('an artist, where only the writer is named: that is no objection', titles(await askName(s.engine, src(), { sort: 'person', role: 'artist', spellings: ['Yusuke Murata'] }).next()), ['One Punch']); }
  { const s = site([text('Artists'), text('Groups'), text('Parodies')], () => [book('A Book', 'Ayase Milk')]); const p = await askName(s.engine, src(), { sort: 'circle', spellings: ['Marmalade Star'] }).next(); eq('a circle, where its artist is named: neither', [titles(p), s.opened.length], [['A Book'], 0]); }
  { const s = site([text('Author'), text('Artist')], (_q, set) => (set.Artist ? new EngineError('source-error', 'Index 0 out of bounds') : [book('X', 'Ayase')])); eq('one of its two fields breaks: the other’s works are there', titles(await askName(s.engine, src(), { sort: 'person', spellings: ['Ayase'] }).next()), ['X']); }
  { const s = site([], () => [book('a'), book('b')], () => ({ author: 'X Y' })); await askName(s.engine, src({ filters: false }), { sort: 'person', spellings: ['Tatsuki Fujimoto'] }).next(); ok('a work is opened once, whichever spelling brings it', s.said.length === 2 && s.opened.length === 2, s.opened); }
  for (const said of ['Автор не найден', 'Автора не знайдено', 'Yazar bulunamadı', 'Autor no encontrado', 'لم يتم العثور على المؤلف', '作者が見つかりません', 'Không tìm thấy tác giả']) { const s = site([text('Author')], () => new EngineError('source-error', said)); let how = 'thrown'; try { how = (await askName(s.engine, src(), { sort: 'person', spellings: ['Ayase'] }).next()).how; } catch { /* stays */ } ok(`«${said}» is nothing found`, how === 'none', how); }
  eq('a list with other long vowels; not where two sound alike', [['Horikoshi Kohei', 'X Y'], ['Horikoshi Kohei', 'Horikoshi Koohei']].map((l) => asks([select('Author', ['All', ...l])], { spellings: ['Kouhei Horikoshi'] })), [[['Author=Horikoshi Kohei']], []]);
  ok('an order in Turkish is no «search by»; «name of the author» is a field for them', !canAsk([select('Sırala', ['Yazar', 'Çizer'])], 'person') && canAsk([text('اسم المؤلف')], 'person') && canAsk([text('Nombre del autor')], 'person'));

  console.log(`${passes} ok, ${fails} failed`); if (fails) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
