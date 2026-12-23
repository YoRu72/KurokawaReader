// The Manga section's works (src/manga/titles.ts, facts.ts, works.ts, lang.ts), pure, on real answers of the catalogues
// (tests/data/manga): one card per work whoever answers first, the coloured printing inside it, parts of a series, a
// pilot, a novel and fans' works apart; a source's entry joined only with proof; the user's own joins and splits; whether
// a work is for adults, learnt from everyone who speaks of it; titles, authors and languages compared.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga'); const DATA = path.join(__dirname, 'data', 'manga');
const data = (n) => JSON.parse(fs.readFileSync(path.join(DATA, n), 'utf8'));
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './titles'; export * from './facts'; export * from './works'; export { shown } from './policy'; export { setMangaPrefs } from './prefs'; export * from './lang';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error' });
  const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const shown = (works, to = {}) => { M.setMangaPrefs({ adult: false, doujinshi: false, ...to }); return M.shown(works); };

  /* ---- titles ---- */
  const eq = (a, b) => M.normTitle(a) === M.normTitle(b);
  ok('one name however it is written', eq('Shōnen no Abisu', 'Shounen no Abisu') && eq('Spy & Family', 'SPY and FAMILY!') && eq('Pokémon', 'Pokemon') && eq('ＯＮＥ　ＰＩＥＣＥ', 'One Piece') && eq('Part II', 'part 2'));
  ok('Arabic: hamza, ya, ta marbuta, vowel marks, tatweel, digits', eq('أنا الأقوى', 'انا الاقوي') && eq('رَجُل المِنشار', 'رجل المنشار') && eq('مغامرة ٣', 'مغامره 3') && eq('هجـــوم', 'هجوم'));
  ok('every script is kept: two different names are never both empty', !eq('チェンソーマン', 'ワンピース') && !eq('나 혼자만 레벨업', '신의 탑') && !eq('×××', '!?') && M.normTitle('がき') !== M.normTitle('かき'));
  const E = (s) => { const r = M.readTitle(s); return [r.base, r.edition ?? r.format ?? null]; };
  same('marks of an edition are read off, a title that is one is left alone', ['Chainsaw Man (Official Colored)', 'Steel Ball Run Color-ban', 'Bleach – Digital Coloured Comics', 'チェンソーマン カラー版', 'رجل المنشار (ملونة)', 'Naruto (Fan Colored)', 'Solo Leveling (Book Version)', '20th Century Boys Kanzenban', 'Overlord (Light Novel)', 'Naruto [One-shot]', 'Solo Leveling (Comic)', 'Color', 'My Color Life', 'Living Color', 'フルカラー版', 'Mob (Reigen)'].map(E),
    [['Chainsaw Man', 'colour'], ['Steel Ball Run', 'colour'], ['Bleach', 'colour'], ['チェンソーマン', 'colour'], ['رجل المنشار', 'colour'], ['Naruto', 'fan-colour'], ['Solo Leveling', 'other'], ['20th Century Boys', 'other'], ['Overlord', 'novel'], ['Naruto', 'oneshot'], ['Solo Leveling', null], ['Color', null], ['My Color Life', null], ['Living Color', null], ['フルカラー版', null], ['Mob (Reigen)', null]]);
  same('which part a title names', ['JoJo: Part 7 - Steel Ball Run', 'JoJo Dai-9-bu: The JOJOLands', 'ジョジョの奇妙な冒険 第9部 ザ・ジョジョランズ', 'مغامرة جوجو الجزء الثالث', 'JoJo Part II', 'Apartment 3', 'Partner'].map((s) => M.partOf(s)?.n ?? null), [7, 9, 9, 3, 2, null, null]);
  const who = (a, b) => { const x = M.splitNames(a), y = M.splitNames(b); return M.sameAuthors([...x.names, ...x.alt], [...y.names, ...y.alt]); };
  same('authors: turned round, romanised another way, two scripts, nearly alike, others, nobody', [['Hirohiko Araki', 'ARAKI Hirohiko'], ['Tsugumi Ooba', 'Ohba Tsugumi'], ['Chugong (추공)', '추공'], ['藤本,タツキ', '藤本タツキ'], ['Jang Sung-Rak (장성락)', 'Seong-Rak Jang'], ['藤本タツキ', 'Tatsuki Fujimoto'], ['Tatsuki Fujimoto', 'Eiichiro Oda'], ['Updating', 'Eiichiro Oda']].map(([a, b]) => who(a, b)), ['same', 'same', 'same', 'same', 'unknown', 'unknown', 'other', 'unknown']);
  same('languages as one tag', ['es-la', 'pt-br', 'zh-hk', 'zh', 'ja-ro', 'EN', 'all', ''].map(M.langTag), ['es-419', 'pt-BR', 'zh-Hant', 'zh', 'ja-Latn', 'en', 'und', 'und']);
  same('which language is near which', [['es', 'es-419'], ['pt-BR', 'pt-BR'], ['ja', 'ja-Latn'], ['en', 'ar'], ['und', 'und']].map(([a, b]) => M.langMatch(a, b)), [1, 2, 0, 0, 0]);
  same('what a text is written in, whatever its site says', [M.guessLang('تغيرت حياة دنجي إلى الأبد', 'en'), M.guessLang('Denji is a boy who lives with the devil that is his dog', 'ar'), M.guessLang('Um jovem que vive com o seu cachorro e uma dívida que não acaba', 'pt-br'), M.guessLang('나 혼자만', 'en'), M.guessLang('Solo', 'ar')], ['ar', 'en', 'pt-BR', 'ko', 'und']);

  /* ---- the worked cases, on real answers ---- */
  const md = data('md-manga.json'), al = data('al-manga.json'), mb = data('mb.json');
  const factsOf = (k) => [...(al[k]?.data.Page.media ?? []).map(M.alFacts), ...md[k].data.map(M.mdFacts), ...(k === 'solo' ? mb.search.data : k === 'csm' ? [mb.series.data] : k === 'jojo' ? mb.source.data.series : []).map(M.mbFacts)];
  const W = (facts, hand) => M.buildWorks(facts, hand); const get = (o, k) => o.works.find((w) => w.key === k); const eds = (w) => w && w.editions.map((e) => `${e.id}${e.md ? ':' + e.md.slice(0, 8) : ''}`).join(' ');
  const jojo = W(factsOf('jojo'));
  same('(1) Part 7 and its «Color-ban»: one card, two editions, one key', [eds(get(jojo, 'al:31706')), get(jojo, 'al:31706').ids.mal, get(jojo, 'al:31706').ids.mb, get(jojo, 'al:31706').year], ['main:b30dfee3 colour:1044287a', 1706, 604, 2004]);
  same('… where only the coloured one names the AniList work (Parts 1, 2, 6), or only the plain one (3, 4, 5), or by MAL (9)', ['al:31517', 'al:31630', 'al:33009', 'al:30872', 'al:33006', 'al:33008', 'al:138072'].map((k) => eds(get(jojo, k))),
    ['main:5a547d1d colour:2dfeb1aa', 'main:61079efc colour:3148976a', 'main:ea57752d colour:72d1ae71 fan-colour:a30bb9f2', 'main:0d545e62 colour:51f7d9fc', 'main:5ed1f8fc colour:b7af9467', 'main:2725e983 colour:fd917921', 'main:ab8cbb82 fan-colour:0f351d48 colour:334019e1']);
  ok('the nine parts are works of their own, and the novel that has the series\' bare name is none of them', ['al:31517', 'al:31630', 'al:30872', 'al:33006', 'al:33008', 'al:33009', 'al:31706', 'al:55515', 'al:138072'].every((k) => get(jojo, k)) && get(jojo, 'al:88339').format === 'novel' && !get(jojo, 'al:88339').ids.md);
  const csm = W(factsOf('csm'));
  same('(2) (3) the official and the fans\' colours are editions of 105778', eds(get(csm, 'al:105778')), 'main:a77742b1 fan-colour:ad238a4f colour:e896c48c');
  ok('(6) the novel «Buddy Stories» is its own work, tied to it by a relation', get(csm, 'al:138829').format === 'novel' && get(csm, 'al:105778').relations.some((r) => r.key === 'al:138829') || get(csm, 'al:138829').relations.some((r) => r.key === 'al:105778'), get(csm, 'al:105778').relations);
  ok('(5) a fan\'s work stays apart, marked, and is not shown unless asked for', csm.works.some((w) => w.key.startsWith('md:268f5da0') && w.doujinshi) && !shown(csm.works, { adult: true }).some((w) => w.doujinshi) && shown(csm.works, { adult: true, doujinshi: true }).some((w) => w.doujinshi));
  same('(4) «Academy» and «Omake» are not «One Piece»', W(factsOf('op')).works.map((w) => w.key), ['al:30013', 'al:110715', 'al:44414']);
  const solo = W(factsOf('solo'));
  same('a comic, its book printing, its sequel, its one-shot and its novel', [eds(get(solo, 'al:105398')), eds(get(solo, 'al:179445')), solo.works.filter((w) => w.key.startsWith('md:c3ea5ce6')).length, get(solo, 'mb:85266').format, get(solo, 'mb:85267').format], ['main:32d76d19 other:d6c1f26b', 'main:ade0306c', 1, 'novel', 'novel']);
  const naruto = W(factsOf('naruto'));
  same('the series and its pilot of the same name', [eds(get(naruto, 'al:30011')), get(naruto, 'al:36444').format, get(naruto, 'al:36444').ids.md ?? null], ['main:6b1eb93e', 'oneshot', null]);
  for (const k of Object.keys(md)) {
    const f = factsOf(k); const sig = (o) => o.works.map((w) => `${w.key}=${[...(w.ids.md ?? [])].sort().join()}${w.ids.mb ?? ''}${w.titles.map((t) => t.text).join()}`).sort().join('|'); const a = sig(W(f));
    let seed = 7; const mix = [...f].map((x) => [seed = (seed * 48271) % 2147483647, x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
    ok(`the same cards whoever answers first (${k}, ${f.length} entries)`, sig(W([...f].reverse())) === a && sig(W(mix)) === a);
  }
  ok('keys are never used twice', [jojo, csm, solo, naruto].every((o) => new Set(o.works.map((w) => w.key)).size === o.works.length && new Set(o.works.flatMap((w) => M.keysOf(w))).size === o.works.flatMap((w) => M.keysOf(w)).length));

  /* ---- entries of sources ---- */
  const src = { id: '11', lang: 'en', warning: 'safe', home: 'https://a.example' }, ar = { id: '22', lang: 'ar', warning: 'safe', home: 'https://b.example' };
  const S = (o, s = src, x) => M.sourceFacts({ sourceId: s.id, url: '/m/1', ...o }, s, x); const base = factsOf('csm'); const at = (o, f) => o.of.get(f.at);
  let f = S({ title: 'Chainsaw Man' }); let o = W([...base, f]);
  ok('an equal title alone: its own card, offered as «maybe the same», with what to ask for', at(o, f) === f.at && o.maybe.length === 1 && o.maybe[0].a === 'al:105778' && o.maybe[0].b === f.at && o.maybe[0].ask.join() === f.at, o.maybe);
  f = S({ title: 'Chainsaw Man', author: 'Tatsuki Fujimoto' }, src, { full: true }); o = W([...base, f]);
  ok('… with the author, from its own page: joined', at(o, f) === 'al:105778' && get(o, 'al:105778').sourceRefs[0].linkedBy === 'title' && !o.maybe.length);
  f = S({ title: 'Chainsaw Man', author: 'Someone Else' }); ok('… with another author: never, and not even offered', at(W([...base, f]), f) === f.at && !W([...base, f]).maybe.length);
  f = S({ title: 'Chainsaw Man', altTitles: ['チェンソーマン'] }); ok('… two equal titles in two scripts: joined', at(W([...base, f]), f) === 'al:105778');
  f = S({ title: 'Chainsaw Man' }, src, { firstChapter: 'Dog & Chainsaw' }); ok('… the first chapter\'s name equal to another entry\'s that is joined: joined', at(W([...base, S({ title: 'Chainsaw Man', url: '/x', author: 'Fujimoto Tatsuki' }, ar, { firstChapter: 'Dog and Chainsaw' }), f]), f) === 'al:105778');
  f = S({ title: 'Chainsaw Man (Colored)', author: 'Fujimoto Tatsuki' }); o = W([...base, f]);
  ok('a coloured entry joins as that edition, never as the plain one', at(o, f) === 'al:105778' && get(o, 'al:105778').sourceRefs[0].edition === 'colour');
  f = S({ title: 'رجل المنشار', author: 'Tatsuki Fujimoto' }, ar); const withArabic = base.map((x) => (x.at === 'al:105778' ? { ...x, titles: [...x.titles, { text: 'رَجُل المِنشار', lang: 'ar', kind: 'alt', from: 'al' }] } : x));
  ok('(7) only an Arabic title: joined through the catalogues\' other names, else a card of its own', at(W([...withArabic, f]), f) === 'al:105778' && at(W([...base.map((x) => ({ ...x, titles: x.titles.filter((t) => !/منشار/.test(t.text)) })), f]), f) === f.at);
  f = S({ title: 'Naruto', author: 'Masashi Kishimoto' }); const g = S({ title: 'Naruto [Oneshot]', author: 'Masashi Kishimoto', url: '/p' }); o = W([...factsOf('naruto'), f, g]);
  same('a series and its pilot both fit: the series, unless the entry says one-shot', [at(o, f), at(o, g)], ['al:30011', 'al:36444']);
  f = S({ title: 'JoJo no Kimyou na Bouken', author: 'Hirohiko Araki' }); o = W([...factsOf('jojo'), f]);
  ok('the bare name of the series joins none of its parts', at(o, f) === f.at, at(o, f));
  f = S({ title: 'Solo Leveling (Novel)', author: 'Chugong' }); ok('a novel\'s entry joins the novel, not the comic', at(W([...factsOf('solo'), f]), f) === 'mb:85266', at(W([...factsOf('solo'), f]), f));
  f = S({ title: 'Anything', url: '/manga/a77742b1-befd-49a4-bff5-1ad4e6b0ef7b/x' }, { ...src, home: 'https://mangadex.org' }); o = W([...base, f]);
  ok('an entry that carries the catalogue\'s id is joined by it', at(o, f) === 'al:105778' && get(o, 'al:105778').sourceRefs[0].linkedBy === 'id');
  const wrong = { ...M.mdFacts(md.csm.data.find((x) => x.id.startsWith('268f5da0'))) }; wrong.ids = { ...wrong.ids, al: 105778 }; o = W([...base.filter((x) => x.at !== wrong.at), wrong]);
  ok('a catalogue that ties a fan\'s work to the series\' id is not believed, and the key stays the series\'', at(o, wrong) === wrong.at && get(o, 'al:105778') && !get(o, wrong.at).ids.al);
  const x1 = S({ title: 'New Thing', author: 'A B' }), x2 = S({ title: 'New thing!', author: 'B, A', url: '/z' }, ar); o = W([x1, x2]);
  ok('works no catalogue knows: two sources of one are one card', o.works.length === 1 && o.works[0].sourceRefs.length === 2 && at(o, x2) === at(o, x1) && o.works[0].key.startsWith('src:'));

  /* ---- by hand ---- */
  f = S({ title: 'Something Else Entirely', author: 'Nobody Known' }); o = W([...base, f], { same: [[f.at, 'al:105778']], apart: [] });
  ok('«this is the same as…»', at(o, f) === 'al:105778' && get(o, 'al:105778').sourceRefs[0].linkedBy === 'user');
  f = S({ title: 'Chainsaw Man', author: 'Tatsuki Fujimoto' }); o = W([...base, f], { same: [], apart: [['al:105778', f.at]] });
  ok('«not the same»: split, also from an equal id', at(o, f) === f.at && !o.maybe.length && (() => { const c = M.mdFacts(md.csm.data[0]); const r = W([...base], { same: [], apart: [[c.at, 'al:105778']] }); return r.of.get(c.at) === c.at && !r.works.find((w) => w.key === c.at).ids.al; })());

  /* ---- for adults? ---- */
  const adult = (facts) => { const w = W(facts).works[0]; return [w.adult, (w.adultFrom ?? []).join()]; }; const T = { title: 'Thing', author: 'A B' }; const alM = (isAdult) => M.alFacts({ id: 5, title: { romaji: 'Thing' }, format: 'MANGA', isAdult, staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'A B' } } }] } }); const mdM = (contentRating) => M.mdFacts({ id: 'u', attributes: { title: { en: 'Thing' }, contentRating }, relationships: [{ id: 'a', type: 'author', attributes: { name: 'A B' } }] });
  same('AniList says so', adult([alM(true)]), [true, 'al']); same('MangaDex says so, AniList does not', adult([alM(false), mdM('pornographic')]), [true, 'md']); same('«erotica» is for adults, «suggestive» is not', [adult([mdM('erotica')])[0], adult([mdM('suggestive')])[0]], [true, false]);
  same('the source\'s own warning, where no catalogue knows the work', adult([S(T, { ...src, warning: 'adult' })]), [true, '11']); same('its genres, in any language, on a mixed source', [adult([S({ ...T, genres: ['Action', 'Adult'] }, { ...src, warning: 'mixed' })])[0], adult([S({ ...T, genres: ['للكبار'] }, ar)])[0], adult([S({ ...T, genres: ['Ecchi', 'Mature'] }, { ...src, warning: 'mixed' })])[0]], [true, true, false]);
  same('a work every catalogue calls clean is not hidden because a site for adults also has it', adult([alM(false), S(T, { ...src, warning: 'adult' })]), [false, '']);
  const mixed = W([alM(false), S(T, { ...src, warning: 'adult' }), S(T, ar)]).works; same('… that site\'s entry is not offered while such things are hidden', [shown(mixed)[0].sourceRefs.map((r) => r.sourceId).join(), shown(mixed, { adult: true })[0].sourceRefs.length], ['22', 2]);
  ok('18+ is hidden by default, with a switch', shown(naruto.works).every((w) => !w.adult) && shown(naruto.works, { adult: true, doujinshi: true }).length === naruto.works.length && naruto.works.filter((w) => w.adult).map((w) => w.adultFrom.join()).join() === 'al,md');
  same('the flag goes when the entry that raised it is split off', (() => { const a = S({ ...T, genres: ['Hentai'] }); return [W([alM(false), a]).works[0].adult, W([alM(false), a], { same: [], apart: [[a.at, 'al:5']] }).works.map((w) => w.adult)]; })(), [true, [false, true]]);

  /* ---- the card ---- */
  const c = get(csm, 'al:105778');
  ok('the card: AniList first, then the catalogues; other names without the marks of a copy', c.titles[0].from === 'al' && c.titles.some((t) => t.lang === 'ja' && t.text === 'チェンソーマン') && !c.titles.some((t) => /colored/i.test(t.text)) && c.authors.join() === 'Tatsuki Fujimoto' && c.synopses.some((s) => s.lang === 'en' && s.from === 'al') && new Set(c.synopses.map((s) => s.lang)).size > 2 && c.status === 'finished' && c.origin === 'ja' && !c.longStrip && get(solo, 'al:105398').longStrip);
  same('the title shown: the reader\'s language, else English; or as preferred', [M.shownTitle(c, { lang: 'ja' }), M.shownTitle(get(solo, 'al:105398'), { lang: 'fr' }), M.shownTitle(get(solo, 'al:105398'), { prefer: 'romaji' }), M.shownTitle(get(solo, 'al:105398'), { prefer: 'native', origin: 'ko' })], ['チェンソーマン', 'Solo Leveling', 'Na Honjaman Level Up', '나 혼자만 레벨업']);
  // (AniList gives «Chainsaw Man» as the romaji and as the English name; MangaBaka knows another English one beside it.)
  const same1 = M.buildWorks([al.csm.data.Page.media.map(M.alFacts).find((f) => f.ids.al === 105778), M.mbFacts({ id: 1, title: 'Chainsaw Man', romanized_title: 'Chainsaw Man', native_title: 'チェンソーマン', type: 'manga', source: { anilist: { id: 105778 } }, titles: [{ language: 'en', traits: [], title: 'Chainsaw Man: Public Safety Saga' }] })]).works;
  same('one name in two languages is the name in both: a side name does not come before it', [same1.length, M.shownTitle(same1[0], { lang: 'en' }), M.shownTitle(same1[0], { prefer: 'romaji' }), M.shownTitle({ titles: [{ text: 'One Punch-Man', lang: 'ja-Latn', also: ['ja'], kind: 'main', from: 'al' }, { text: 'ワンパンマン', lang: 'ja', kind: 'main', from: 'al' }] }, { lang: 'ja' })], [1, 'Chainsaw Man', 'Chainsaw Man', 'ワンパンマン']);
  const pool = new M.WorkPool(); const before = pool.add(...md.csm.data.map(M.mdFacts)).works().map((w) => w.key); pool.add(...al.csm.data.Page.media.map(M.alFacts));
  ok('a pool: a better key when AniList answers, the work still found by the old one', before.includes('al:105778') && pool.get(`md:${md.csm.data[0].id}`)?.key === 'al:105778' && pool.factsOf('al:105778').length === 4, [before, pool.factsOf('al:105778').length]);

  // A search over twenty sources is hundreds of entries: weighed once each, not again after every join (it took fourteen
  // seconds then, a third of one now; the limit is wide for a busy machine).
  const many = []; for (let s = 0; s < 20; s++) for (let i = 0; i < 20; i++) { const n = (i * 3 + s) % 60; many.push(M.sourceFacts({ sourceId: String(100 + s), url: `/m/${n}`, title: `Work Number ${n} of the Harbor`, altTitles: n % 2 ? [`作品${n}番`] : [], author: `Author N${n}` }, { id: String(100 + s), lang: 'en', warning: 'safe', home: 'https://a.example' }, { full: true })); }
  const t0 = performance.now(), big = M.buildWorks(many).works.length, took = performance.now() - t0; ok('twenty sources at once: sixty works, and no long wait', big === 60 && took < 4000, { big, took });

  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
