// The Manga section's tag catalogue (src/manga/tags.ts, tagNames.ts, tagAlias.ts) and its finder (tagFind.ts), in node:
//   · MangaDex's 77 tags with their uuids; AniList's 19 genres and 430 tags, each on one tag;
//   · five names each, no two tags of one name in a language, none that reads as another's in a second language;
//   · other sources' words in a dozen languages, however they are written, land on the right tag;
//   · the finder: by any language, 18+ tags only with the switch, near misses, a few milliseconds a search;
//   · words for characters who are children, in every language, and the words that only look like them.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (c) passes++; else fails++; };
const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * from './tags'; export * from './tagFind'; export { TAG_ALIASES } from './tagAlias';", resolveDir: path.join(SRC, 'manga'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
// As https://api.mangadex.org/manga/tag gives them: name | uuid | group.
const MD = `
Gore|b29d6a3d-1569-4e7a-8caf-7557bc92cd5d|content
Sexual Violence|97893a4c-12af-4dac-b6be-0dffb353568e|content
4-Koma|b11fda93-8f1d-4bef-b2ed-8803d3733170|format
Adaptation|f4122d1c-3b44-44d0-9936-ff7502c39ad3|format
Anthology|51d83883-4103-437c-b4b1-731cb73d786c|format
Award Winning|0a39b5a1-b235-4886-a747-1d05d216532d|format
Doujinshi|b13b2a48-c720-44a9-9c77-39c9979373fb|format
Fan Colored|7b2ce280-79ef-4c09-9b58-12b7c23a9b78|format
Full Color|f5ba408b-0e7a-484d-8d49-4e9125ac96de|format
Long Strip|3e2b8dae-350e-4ab8-a8ce-016e844b9f0d|format
Official Colored|320831a8-4026-470b-94f6-8353740e6f04|format
Oneshot|0234a31e-a729-4e28-9d6a-3f87c4966b9e|format
Self-Published|891cf039-b895-47f0-9229-bef4c96eccd4|format
Web Comic|e197df38-d0e7-43b5-9b09-2842d0c326dd|format
Action|391b0423-d847-456f-aff0-8b0cfc03066b|genre
Adventure|87cc87cd-a395-47af-b27a-93258283bbc6|genre
Boys' Love|5920b825-4181-4a17-beeb-9918b0ff7a30|genre
Comedy|4d32cc48-9f00-4cca-9b5a-a839f0764984|genre
Crime|5ca48985-9a9d-4bd8-be29-80dc0303db72|genre
Drama|b9af3a63-f058-46de-a9a0-e0c13906197a|genre
Fantasy|cdc58593-87dd-415e-bbc0-2ec27bf404cc|genre
Girls' Love|a3c67850-4684-404e-9b7f-c69850ee5da6|genre
Historical|33771934-028e-4cb3-8744-691e866a923e|genre
Horror|cdad7e68-1419-41dd-bdce-27753074a640|genre
Isekai|ace04997-f6bd-436e-b261-779182193d3d|genre
Magical Girls|81c836c9-914a-4eca-981a-560dad663e73|genre
Mecha|50880a9d-5440-4732-9afb-8f457127e836|genre
Medical|c8cbe35b-1b2b-4a3f-9c37-db84c4514856|genre
Mystery|ee968100-4191-4968-93d3-f82d72be7e46|genre
Philosophical|b1e97889-25b4-4258-b28b-cd7f4d28ea9b|genre
Psychological|3b60b75c-a2d7-4860-ab56-05f391bb889c|genre
Romance|423e2eae-a7a2-4a8b-ac03-a8351462d71d|genre
Sci-Fi|256c8bd9-4904-4360-bf4f-508a76d67183|genre
Slice of Life|e5301a23-ebd9-49dd-a0cb-2add944c7fe9|genre
Sports|69964a64-2f90-4d33-beeb-f3ed2875eb4c|genre
Superhero|7064a261-a137-4d3a-8848-2d385de3a99c|genre
Thriller|07251805-a27e-4d59-b488-f0bfbec15168|genre
Tragedy|f8f62932-27da-4fe4-8ee1-6779a8c5edba|genre
Wuxia|acc803a4-c95a-4c22-86fc-eb6b582d82a2|genre
Aliens|e64f6742-c834-471d-8d72-dd51fc02b835|theme
Animals|3de8c75d-8ee3-48ff-98ee-e20a65c86451|theme
Cooking|ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869|theme
Crossdressing|9ab53f92-3eed-4e9b-903a-917c86035ee3|theme
Delinquents|da2d50ca-3018-4cc0-ac7a-6b7d472a29ea|theme
Demons|39730448-9a5f-48a2-85b0-a70db87b1233|theme
Genderswap|2bd2e8d0-f146-434a-9b51-fc9ff2c5fe6a|theme
Ghosts|3bb26d85-09d5-4d2e-880c-c34b974339e9|theme
Gyaru|fad12b5e-68ba-460e-b933-9ae8318f5b65|theme
Harem|aafb99c1-7f60-43fa-b75f-fc9502ce29c7|theme
Incest|5bd0e105-4481-44ca-b6e7-7544da56b1a3|theme
Loli|2d1f5d56-a1e5-4d0d-a961-2193588b08ec|theme
Mafia|85daba54-a71c-4554-8a28-9901a8b0afad|theme
Magic|a1f53773-c69a-4ce5-8cab-fffcd90b1565|theme
Mahjong|cb562697-929f-4d28-9d66-6d3995bf2592|theme
Martial Arts|799c202e-7daa-44eb-9cf7-8a3c0441531e|theme
Military|ac72833b-c4e9-4878-b9db-6c8a4a99444a|theme
Monster Girls|dd1f77c5-dea9-4e2b-97ae-224af09caf99|theme
Monsters|36fd93ea-e8b8-445e-b836-358f02b3d33d|theme
Music|f42fbf9e-188a-447b-9fdc-f19dc1e4d685|theme
Ninja|489dd859-9b61-4c37-af75-5b18e88daafc|theme
Office Workers|92d6d951-ca5e-429c-ac78-451071cbf064|theme
Police|df33b754-73a3-4c54-80e6-1a74a8058539|theme
Post-Apocalyptic|9467335a-1b83-4497-9231-765337a00b96|theme
Reincarnation|0bc90acb-ccc1-44ca-a34a-b9f3a73259d0|theme
Reverse Harem|65761a2a-415e-47f3-bef2-a9dababba7a6|theme
Samurai|81183756-1453-4c81-aa9e-f6e1b63be016|theme
School Life|caaa44eb-cd40-4177-b930-79d3ef2afe87|theme
Shota|ddefd648-5140-4e5f-ba18-4eca4071d19b|theme
Supernatural|eabc5b4c-6aff-42f3-b657-3e90cbd00b75|theme
Survival|5fff9cde-849c-4d78-aab0-0d52b2ee1d25|theme
Time Travel|292e862b-2d17-4062-90a2-0356caa4ae27|theme
Traditional Games|31932a7e-5b8e-49a6-9f12-2afa39dc544c|theme
Vampires|d7d1730f-6eb0-4ba6-9437-602cac38664c|theme
Video Games|9438db5a-7e2a-4ac0-b39e-e0d95a34b8a8|theme
Villainess|d14322ac-4d6f-4e9b-afd9-629d5f4d8a41|theme
Virtual Reality|8c86611e-fab7-4986-9dec-d1a2f44acdd5|theme
Zombies|631ef465-9aba-4afb-b0fc-ea10efe274a8|theme
`.trim().split('\n').map((l) => l.split('|'));
const HOW = { genre: 'genre', theme: 'theme', format: 'format', content: 'content' };

(async () => {
  const T = await load(); const { TAGS, NAMES, tagByMd, tagName, wordKey, wordsOf, wordOf, findTags, saysChild } = T;
  const wrong = (list, f) => list.filter((x) => !f(x));

  /* the catalogue */
  const md = wrong(MD, ([name, id, group]) => { const x = tagByMd(id); return x && tagName(x.id, 'en').replace(' (Webtoon)', '') === name && x.group === HOW[group]; });
  ok('MangaDex: all 77 are there, by uuid, under their own name and in their group', MD.length === 77 && !md.length && TAGS.filter((x) => x.md).length === 77, md);
  ok('AniList: 19 genres and 430 tags, each on one tag only', new Set(TAGS.map((x) => x.genre).filter(Boolean)).size === 19 && TAGS.filter((x) => x.genre).length === 19 && TAGS.filter((x) => x.al).length === 430 && new Set(TAGS.map((x) => x.al).filter(Boolean)).size === 430, [TAGS.filter((x) => x.al).length]);
  const count = (g) => TAGS.filter((x) => x.group === g).length;
  ok('the groups: genre, theme, format, content, audience, and what only other extensions have', count('genre') === 30 && count('theme') === 38 && count('format') === 14 && count('content') === 2 && count('audience') === 5 && count('story') + count('world') + count('mood') >= 85 && count('more') > 300, ['genre', 'theme', 'format', 'content', 'audience', 'story', 'world', 'mood', 'more'].map((g) => `${g} ${count(g)}`));
  ok('ids are one of a kind and fit for a link', new Set(TAGS.map((x) => x.id)).size === TAGS.length && TAGS.every((x) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(x.id)), TAGS.filter((x) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(x.id)).map((x) => x.id));
  ok('every «more» tag has its category, every other has none', TAGS.every((x) => (x.group === 'more') === !!x.cat));
  ok('the 18+ tags: Smut, Adult, Hentai, all of «Sexual Content» but the milder MangaDex ones, not Ecchi, Gore or Sexual Violence', ['smut', 'adult', 'hentai', 'mature', 'ahegao', 'teens-love', 'milf'].every((id) => T.tagById(id)?.adult) && ['ecchi', 'gore', 'sexual-violence', 'incest', 'romance'].every((id) => T.tagById(id) && !T.tagById(id).adult) && TAGS.filter((x) => x.cat === 'Sexual Content').every((x) => x.adult), TAGS.filter((x) => x.cat === 'Sexual Content' && !x.adult).map((x) => x.id));

  /* the names */
  const bad = [...NAMES].filter(([, n]) => n.length !== 5 || n.some((s) => !s.trim()));
  ok('every tag, type, state and rating has its five names', !bad.length && TAGS.every((x) => NAMES.has(x.id)) && ['manga', 'manhwa', 'manhua', 'comic', 'european', 'latin', 'indonesian', 'thai', 'vietnamese', 'arabic', 'rest'].every((k) => NAMES.has(`type:${k}`)) && NAMES.size === new Set(NAMES.keys()).size, bad);
  for (const [i, lang] of ['en', 'ar', 'ja', 'ko', 'zh'].entries()) {
    const by = new Map(); const twice = []; for (const [id, n] of NAMES) { const k = wordKey(n[i]); if (by.has(k)) twice.push([n[i], by.get(k), id]); by.set(k, id); }
    ok(`no two share a name in ${lang}, whatever its spelling`, !twice.length, twice);
  }
  ok('the Arabic names are Arabic (but for LGBTQ+)', [...NAMES].every(([id, n]) => id === 'lgbtq' || (/[\u0621-\u064a]/.test(n[1]) && !/[A-Za-z]/.test(n[1]))), [...NAMES].filter(([, n]) => /[A-Za-z]/.test(n[1])).map((x) => x[1][1]));
  const any = new Map(); const mixed = []; for (const [id, n] of NAMES) for (const s of n) { const k = wordKey(s); if (any.has(k) && any.get(k) !== id) mixed.push([s, any.get(k), id]); any.set(k, id); }
  ok('a name in one language is never another tag in a second one', !mixed.length, mixed);

  /* the words of other sources */
  ok('before the aliases are loaded a tag\'s own names are known, in every language', wordOf('Martial Arts') === 'martial-arts' && wordOf('فنون قتالية') === 'martial-arts' && wordOf('武術') === 'martial-arts' && wordOf('Artes Marciales') === null);
  await T.loadAliases();
  const WORDS = {
    es: { 'Artes Marciales': 'martial-arts', 'Recuentos de la vida': 'slice-of-life', 'Ciencia Ficción': 'sci-fi', 'Género Bender': 'genderswap', 'Reencarnación': 'reincarnation', 'Vida Escolar': 'school-life', 'Viaje en el tiempo': 'time-travel', 'Venganza': 'revenge' },
    pt: { 'Artes Marciais': 'martial-arts', 'Ação': 'action', 'Volta no tempo': 'time-travel', 'Vingança': 'revenge', 'Ficção Científica': 'sci-fi' },
    fr: { 'Tranche de vie': 'slice-of-life', 'Surnaturel': 'supernatural', 'Horreur': 'horror', 'Triangle amoureux': 'love-triangle', 'Amitié': 'friendship' },
    it: { 'Arti Marziali': 'martial-arts', 'Azione': 'action', 'Sentimentale': 'romance', 'Soprannaturale': 'supernatural' },
    tr: { 'Dövüş Sanatları': 'martial-arts', 'Doğaüstü': 'supernatural', 'Gizem': 'mystery', 'Bilim Kurgu': 'sci-fi', 'Günlük Yaşam': 'slice-of-life', 'Tek Bölüm': 'oneshot' },
    ru: { 'Боевые искусства': 'martial-arts', 'сёнэн-ай': 'boys-love', 'Повседневность': 'slice-of-life', 'Героическое фэнтези': 'fantasy', 'махо-сёдзё': 'magical-girls', 'Ёнкома': '4-koma', 'Попаданцы': 'transmigration' },
    vi: { 'Xuyên Không': 'transmigration', 'Trọng Sinh': 'regression', 'Chuyển Sinh': 'reincarnation', 'Đam Mỹ': 'boys-love', 'Ngôn Tình': 'romance', 'Truyện Màu': 'full-color', 'Cổ Đại': 'historical', 'Tu Tiên': 'cultivation', 'Tiên Hiệp': 'xianxia' },
    id: { 'Petualangan': 'adventure', 'Balas Dendam': 'revenge', 'Sihir': 'magic' },
    th: { 'ต่างโลก': 'isekai', 'แฟนตาซี': 'fantasy', 'ชีวิตประจำวัน': 'slice-of-life', 'กีฬา': 'sports' },
    ar: { 'رومانسي': 'romance', 'الأكشن': 'action', 'إيسكاي': 'isekai', 'خارق للطبيعة': 'supernatural', 'شريحة من الحياة': 'slice-of-life', 'السفر عبر الزمن': 'time-travel', 'ون شوت': 'oneshot', 'مدرسي': 'school-life', 'مانغا': 'type:manga', 'مصاصي دماء': 'vampires' },
    ja: { 'いせかい': 'isekai', 'ロマンス': 'romance', '読切': 'oneshot', 'グルメ': 'cooking', 'オールカラー': 'full-color', 'タイムリープ': 'time-travel', '幼馴染': 'childhood-friends' },
    ko: { '흡혈귀': 'vampires', '전생': 'reincarnation', '회귀물': 'regression', '올컬러': 'full-color', '치유': 'iyashikei' },
    zh: { '轉生': 'reincarnation', '校园': 'school-life', '重生': 'regression', '修仙': 'cultivation', '耽美': 'boys-love', '戀愛': 'romance', '热血': 'action', '後宮': 'harem' },
    en: { 'Shounen Ai': 'boys-love', 'shoujo-ai': 'girls-love', 'Sci Fi': 'sci-fi', 'Boys&#039; Love': 'boys-love', 'BOYS LOVE': 'boys-love', 'Girls’ Love': 'girls-love', 'one shot': 'oneshot', 'Slice Of Life': 'slice-of-life', 'Samurais': 'samurai', 'Shoujo(G)': 'shoujo', 'Completed': 'status:finished', 'NTR': 'netorare', 'Webtoons': 'long-strip', 'Long Strip': 'long-strip', 'Comics': 'type:comic', 'BD': 'type:european', 'Other': 'type:rest' },
  };
  const all = Object.entries(WORDS).flatMap(([l, w]) => Object.entries(w).map(([a, b]) => [l, a, b])); const off = wrong(all, ([, a, b]) => wordOf(a) === b).map((x) => [...x, wordsOf(x[1])]);
  ok(`${all.length} words in ${Object.keys(WORDS).length} languages land on the right tag`, all.length >= 40 && !off.length, off);
  const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...b].sort());
  ok('a label of two words gives both («BL/百合», «SF・ファンタジー», «ラブコメ»), a double one its one («Fantasy แฟนตาซี»)', same(wordsOf('BL/百合'), ['boys-love', 'girls-love']) && same(wordsOf('SF・ファンタジー'), ['sci-fi', 'fantasy']) && same(wordsOf('ラブコメ'), ['romance', 'comedy']) && wordOf('Fantasy แฟนตาซี') === 'fantasy', [wordsOf('BL/百合'), wordsOf('SF・ファンタジー'), wordsOf('Fantasy แฟนตาซี')]);
  ok('«All» is known to be no tag; an unheard word is not known', same(wordsOf('Todos'), []) && same(wordsOf('ทั้งหมด'), []) && wordsOf('Qwertyish') === null);
  const lost = []; const twice = []; const at = new Map();
  for (const line of T.TAG_ALIASES.trim().split('\n')) { const [id, ...w] = line.split('|'); if (id !== '-') for (const p of id.split('+')) if (!NAMES.has(p)) lost.push(p); for (const s of w) { const k = wordKey(s); if (!k || any.has(k) || at.has(k)) twice.push([s, id, any.get(k) ?? at.get(k)]); at.set(k, id); } }
  ok('every alias names a tag there is, and stands once', !lost.length && !twice.length, [lost, twice]);
  const files = fs.readdirSync(path.join(SRC, 'manga')).filter((f) => f.endsWith('.ts')).filter((f) => /^import[^;]*from '\.\/tagAlias'/m.test(fs.readFileSync(path.join(SRC, 'manga', f), 'utf8')));
  ok('the aliases are only ever loaded when needed', !files.length && fs.statSync(path.join(SRC, 'manga', 'tagAlias.ts')).size < 60000, files);

  /* the finder */
  const ids = (q, lang = 'en', adult = false) => findTags(q, { lang, adult }).map((x) => x.id);
  ok('by the start of a name, the plain word first', ids('isek')[0] === 'isekai' && ids('school')[0] === 'school-life' && ids('vamp')[0] === 'vampires', [ids('isek'), ids('school')]);
  ok('in Arabic, with or without the article and the hamza', ids('الحريم', 'ar')[0] === 'harem' && ids('اكشن', 'ar')[0] === 'action' && ids('إيسيكاي', 'ar')[0] === 'isekai' && ids('سفر عبر', 'ar')[0] === 'time-travel', ids('الحريم', 'ar'));
  ok('in Japanese (kana for kanji too), Korean and Chinese (traditional too)', ids('異世', 'ja')[0] === 'isekai' && ids('いせかい', 'ja')[0] === 'isekai' && ids('무협', 'ko')[0] === 'wuxia' && ids('轉生', 'zh')[0] === 'reincarnation');
  const by = findTags('боевые иск', { lang: 'ar', adult: false })[0];
  ok('in a language that is not the reader\'s: the name in theirs, and the word it was found by', by?.id === 'martial-arts' && by.name === 'فنون قتالية' && by.by === 'боевые искусства', by);
  ok('a short name typed whole comes first, whatever language or source it is from', ids('bl', 'en', true)[0] === 'boys-love' && ids('gl', 'ar')[0] === 'girls-love' && ids('op')[0] === 'overpowered' && ids('ts')[0] === 'genderswap', [ids('bl'), ids('op'), ids('ts')]);
  ok('ordinary words are not tied to tags they are not: an uncle, office romance, pure love, a mother, all ages', ['おじさん', '아저씨', 'Old Man', '純愛', 'Mother', 'Siblings'].every((s) => wordsOf(s)?.length === 0) && JSON.stringify([wordsOf('オフィスラブ'), wordsOf('乙女向け'), wordsOf('All Ages')]) === '[["office-workers","romance"],["shoujo"],["rating:safe"]]');
  ok('types and states are found as well', ids('manhwa')[0] === 'type:manhwa' && ids('مانهوا', 'ar')[0] === 'type:manhwa' && ids('finished')[0] === 'status:finished');
  ok('a near miss finds it when nothing else does', ids('isekia')[0] === 'isekai' && ids('magical gril')[0] === 'magical-girls' && ids('romnce')[0] === 'romance', [ids('isekia'), ids('romnce')]);
  ok('a tag for adults is found only with the switch, and nothing is offered in its place', ids('hentai').length === 0 && ids('smut').length === 0 && ids('erotica').length === 0 && ids('hentai', 'en', true)[0] === 'hentai' && ids('erotica', 'en', true)[0] === 'rating:erotica', [ids('hentai'), ids('erotica')]);
  ok('a foreign word is not found by its middle, an own one is', !ids('time').includes('romance') && ids('time').includes('time-travel') && ids('travel').includes('time-travel'));
  ok('what can only be left out says so, and is there with the switch alone', findTags('loli', { lang: 'en', adult: true }).find((x) => x.id === 'loli')?.outOnly === true && !ids('loli').length && !ids('shota').length && !ids('adult cast').includes('adult-cast'), [ids('loli'), ids('adult cast')]);
  const typed = ['i', 'is', 'ise', 'ح', 'حر', 'حري', '魔', '魔法', '전', '전생', 'сё', 'сёдз', 'school li', 'dövüş', 'th', 'love tr', 'سفر', '学园', 'いせ', 'zom'];
  for (const q of typed) ids(q); const times = []; for (let n = 0; n < 5; n++) for (const q of typed) { const t = performance.now(); ids(q); times.push(performance.now() - t); }
  times.sort((a, b) => a - b); ok(`with ${TAGS.length} tags a search takes a few milliseconds at most`, times[Math.floor(times.length * 0.9)] < 12, times.slice(-5));

  /* characters who are children */
  const YES = ['loli', 'Lolicon', 'LOLI', 'ロリ', 'ロリコン', 'ろり', '萝莉', '蘿莉', '로리', '로리콘', 'لولي', 'لوليكون', 'лоли', 'лоликон', 'โลลิ', 'shota', 'Shotacon', 'Straight Shota', 'ショタ', '正太', '쇼타', 'شوتا', 'сетакон', 'toddler', 'Toddlercon', 'Oppai Loli', 'Loli/Shota', 'ロリっ子', 'ロリババア', 'ロリビッチ', 'ロリショタ', '合法ロリ', 'ロリの部屋', 'ﾛﾘ', 'ショタっ子', '거유로리', '합법로리', '로리타', 'Сёта', 'kemoshota', 'lolicom'];
  ok('named in every language, for any work', !wrong(YES, (s) => saysChild(s)).length, wrong(YES, (s) => saysChild(s)));
  const NO = ['Kids', 'School Life', 'Schoolgirl', 'カロリー', 'フロリダ', '칼로리', 'Lollipop', 'Romance', '金田正太郎', 'Shotaro', 'حلول', 'Lolita Fashion', 'テロリスト', 'ブロリー', 'プロリーグ', 'トロリー', 'ゴスロリ', 'ロリポップ', '글로리', '플로리다', '쇼타임', '쇼타로', '로리스', 'しょたい', 'кассета', 'メスガキ'];
  ok('not in words that only look like them', !wrong(NO, (s) => !saysChild(s)).length, wrong(NO, (s) => !saysChild(s)));
  const ADULT_YES = ['Kids', 'Schoolgirl', 'School Girls', 'Colegialas', 'Teen', 'Underage', '女子高生', '여고생', 'Elementary School', 'أطفال', 'JK', 'Niñas', 'школьница', 'メスガキ', 'mesugaki', '메스가키'];
  ok('on a work for adults the ordinary words count as well', !wrong(ADULT_YES, (s) => saysChild(s, true)).length, wrong(ADULT_YES, (s) => saysChild(s, true)));
  const ADULT_NO = ["Teens' Love", 'School Uniform', 'Office Lady', 'College', 'MILF', 'Girls', 'ティーンズラブ', 'معلمة'];
  ok('and the ones that do not name them do not', !wrong(ADULT_NO, (s) => !saysChild(s, true)).length, wrong(ADULT_NO, (s) => !saysChild(s, true)));
  ok('a source\'s own value is recognised for policy.ts through the aliases too', ['Lolicon', 'сетакон', 'Shota', 'โชตะ', 'Toddlercon'].every((s) => T.isChildWord(s)) && !['Romance', 'Kids', 'All'].some((s) => T.isChildWord(s)));

  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
