// What proves that entries of several sources are one work beside an equal title, and what speaks against it
// (src/manga/proofs.ts, and works.ts with it), pure. Every name, person and text here is invented, in the shapes real
// extensions write them.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
/** Rows that must hold one by one: only what does not is said. */
const table = (what, rows) => { const bad = rows.filter(([, got, want]) => JSON.stringify(got) !== JSON.stringify(want)); ok(`${what} (${rows.length})`, !bad.length, bad); };
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './titles'; export * from './facts'; export * from './works'; export * from './proofs';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error' });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  /* ---- what extensions write below the story ---- */
  const TALE = 'A lamplighter who has never left the harbour finds a letter addressed to the lighthouse itself, and decides to row out at night to deliver it, though nobody has lived there for thirty years.';
  const names = (t) => M.readAside(t).names; const tail = (t) => names(`${TALE}\n\n${t}`);
  table('other names, however an extension lists them', [
    ['one line', tail('Alternative Names: Lamplighter of the Bay / 灯台の人 / 등대지기'), ['Lamplighter of the Bay', '灯台の人', '등대지기']],
    ['bold, with bullets', tail('**Alternative Names:**\n- Lamplighter of the Bay\n- 灯台の人\n\n**Links:**\n- [AniList](https://anilist.co/manga/900001)'), ['Lamplighter of the Bay', '灯台の人']],
    ['two scripts in one bullet', tail('Associated Name(s):\n• 灯台の人, Lamplighter of the Bay').includes('Lamplighter of the Bay'), true],
    ['a comma inside a name', tail('Alternative Titles:\n- I Lit the Lamp, and Nobody Came'), ['I Lit the Lamp, and Nobody Came']],
    ['Arabic', tail(':مسميّات أخرى ᗏ\n•Lamplighter of the Bay •\n•灯台の人 •'), ['Lamplighter of the Bay', '灯台の人']],
    ['whole titles, line by line', names('Full English and Japanese titles:\n[Some Circle (Kitano)] Tomoshibi no Yoru | Night of the Lamp [English]\n[サークル (北野)] 灯火の夜\n\nPages: 24'), ['[Some Circle (Kitano)] Tomoshibi no Yoru | Night of the Lamp [English]', '[サークル (北野)] 灯火の夜']],
    ['no list: none', names(`${TALE}\nPages: 24\nStatus: finished`), []],
  ]);
  const a = M.readAside(`${TALE}\n\n**Links:** [AniList](https://anilist.co/manga/900001) | [MangaUpdates](https://www.mangaupdates.com/series/ab12cd3)\n\nFinal chapter: Vol.4 Ch.32`);
  same('links to the catalogues, the last chapter, and the story alone', [a.ids, a.chapters, a.volumes, a.story], [{ al: 900001, mu: 'ab12cd3' }, 32, 4, TALE]);
  same('two links to one catalogue name neither', M.readAside('See [AniList](https://anilist.co/manga/900001) and [AniList](https://anilist.co/manga/900002)').ids, {});
  same('a picture tells whose entry it was taken from', [M.idsInCover('https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx900001-abc.jpg'), M.idsInCover('https://a.test/x.jpg')], [{ al: 900001 }, {}]);
  const BOOK = `Four stories.\n\nStories:\n1: The Glass Ferry (Garasu no Watashibune, 硝子の渡し舟)\nA ferryman sells his reflection.\n\n2: Salt / Salz (Shio, 塩)\n\n3: The Ninth Umbrella`;
  same('the pieces of a book, and its text without them', [M.readAside(BOOK).contents.includes('Garasu no Watashibune'), M.readAside(BOOK).contents.includes('塩'), M.readAside(BOOK).contents.length, M.taleOf(BOOK)], [true, true, 8, 'Four stories.']);
  ok('a list of links to other works is no story', M.taleOf('To follow the order of the posts, read them so:\n• [Ch. 1](https://a.test/1)\n• Ch. 2: this entry\n\nA story.') === 'A story.', M.taleOf('To follow the order of the posts, read them so:\n• [Ch. 1](https://a.test/1)\n• Ch. 2: this entry\n\nA story.'));

  /* ---- the same story ---- */
  const print = (t) => M.printOf(t); const NEAR = TALE.replace('thirty years', '30 years').replace(/’|'/g, ''), ELSE = 'Two sisters inherit a bakery that only opens when it rains, and the first customer of the storm asks for the bread their grandmother swore she would never bake again in her life.';
  ok('one text copied and touched up: nearly all of it; another text: nothing; a line: too little to say', M.sameText(print(TALE), print(NEAR)) > 0.7 && M.sameText(print(TALE), print(ELSE)) === 0 && print('No description available.').size === 0);
  ok('what a source writes under every entry is not theirs', M.ownWords(Array.from({ length: 6 }, (_, i) => ({ from: 's', print: print(`You can change how many posts are loaded at once in the settings of this extension, and filter them there by their date as well ${i}`) }))).every((p) => p.size === 0));

  /* ---- names ---- */
  table('a name by ear', [['Kouhii no Jikan', 'Koohii no Jikan'], ['Ore wo Miro', 'Ore o Miro'], ['Isekai Geemu no Aru Hi', 'Isekai Game no Aru Hi'], ['The Lamp Road Raw', 'Lamp Road'], ['Tomoshibi+', 'Tomoshibi Plus'], ['Shujinkou ha Nemuru', 'Shujinkou wa Nemuru']].map(([x, y]) => [`${x} ~ ${y}`, M.earTitle(x) === M.earTitle(y), true]));
  table('a name that can hardly be two works\'', [['I Lit the Lamp and Nobody Came', true], ['Tomoshibi Harbour', true], ['Kagedoramaru', true], ['Kakurenbo', false], ['Himitsu', false], ['Home', false], ['Love Song', false], ['灯台の人が渡る夜の海', true], ['隠れんぼ', false]].map(([t, w]) => [t, M.telling(t), w]));
  table('marks that set a part, a version or a side of a work apart', [
    [['Lamp Road'], ['Lamp Road 2'], true], [['Lamp Road Zenpen'], ['Lamp Road Kouhen'], true], [['Lamp Road Part 2'], ['Lamp Road II'], false], [['Lamp Road'], ['Lamp Road: Tokubetsu-hen'], true], [['Lamp Road'], ['Lamp Road (Remake)'], true], [['Lamp Road'], ['Lamp Road - After Story'], true],
    [['Station No. 8'], ['Station 8-gou'], false], [['After the Rain Stops'], ['After the Rain Stops'], false], [['Lamp Road'], ['Lamp Road +'], true],
  ].map(([x, y, w]) => [`${x} ~ ${y}`, M.marksDiffer(x, y), w]));
  ok('two parts by their numbers', M.otherPart(['Lamp Diary 2'], ['Lamp Diary 4']) && M.otherPart(['Lamp Diary'], ['Lamp Diary 4']) && !M.otherPart(['Lamp Diary 4'], ['Lamp Diary 4']) && !M.otherPart(['Lamp Diary'], ['Lamp Diary']));
  ok('nearly the same words; three letters tell two apart', M.sameWords('The Lamp Road of the Quiet Harbour', 'Quiet Harbour: The Lamp Road').part === 1 && M.sameWords('Kitano Harbour Cat Diary', 'Kitano Harbour Dog Diary').part < 0.8);

  /* ---- who made it ---- */
  const key = M.nameKeys, people = (x, y) => M.makersOf(x, y, key);
  table('one person by two customs of writing', [['Kitano Shouko', 'Kitano Shoko'], ['きたの', 'Kitano'], ['Tarouji', 'Tarouji Uta'], ['Mori Aoi', 'Aoi Mori'], ['Van Kao', 'Ban Kao'], ['Park Jeong-hoon', 'Park Jung Hun']].map(([x, y]) => [`${x} ~ ${y}`, M.soundAlike(x, y) || people([x], [y]).shared > 0, true]));
  table('… and two', [['Mori Aoi', 'Mori Akane'], ['Kitano Haru', 'Minami Haru'], ['Sato', 'Kato']].map(([x, y]) => [`${x} ~ ${y}`, M.soundAlike(x, y), false]));
  const p = people(['Kitano Haru', 'Mori Aoi'], ['MORI Aoi']); same('one of two: the shorter list whole in the longer', [p.shared, p.whole, p.split], [1, true, false]); ok('houses and sites made nothing', ['Toptoon', 'Lezhin Comics', 'kakao webtoon', 'Pixiv Fanbox', 'Various'].every(M.isHouse) && !['Kitano', 'Kakao Friend'].some(M.isHouse));

  /* ---- works ---- */
  let n = 0; const S = (from, title, x = {}) => M.sourceFacts({ sourceId: from, url: `/${++n}`, title, ...x }, { id: from, lang: 'en', warning: 'safe', home: `https://${from}.test` }, { full: true, ...(x.held ? { held: x.held } : {}) });
  const W = (l) => { const o = M.buildWorks(l); return { ...o, one: (...f) => new Set(f.map((x) => o.of.get(x.at))).size === 1, asked: (x, y) => o.maybe.some((m) => [m.a, m.b].sort().join() === [o.of.get(x.at), o.of.get(y.at)].sort().join()) }; };
  /** 'one', 'asked' or 'two': the same whoever comes first. */
  const say = (x, y, ...more) => { const r = [[x, y, ...more], [...more, y, x]].map((l) => { const o = W(l); return o.one(x, y) ? 'one' : o.asked(x, y) ? 'asked' : 'two'; }); return r[0] === r[1] ? r[0] : r.join('/'); };
  const d = (text, ...lists) => ({ description: [text, ...lists].join('\n\n') });
  table('joined', [
    ['nobody named, a long name', say(S('a', 'I Lit the Lamp and Nobody Came'), S('b', 'I Lit the Lamp and Nobody Came', { author: 'Kitano Haru' })), 'one'],
    ['nobody named, a short name, one story', say(S('a', 'Harbour', d(TALE)), S('b', 'Harbour', { author: 'Kitano Haru', ...d(NEAR) })), 'one'],
    ['nobody named, a short name, as many chapters', say(S('a', 'Harbour', { held: 96 }), S('b', 'Harbour', { author: 'Kitano Haru', held: 101 })), 'one'],
    ['two languages, one person, one story', say(S('a', 'Toudai no Hito', { author: 'Kitano Haru', ...d(TALE) }), S('b', 'The Keeper Who Rows', { author: 'KITANO Haru', ...d(NEAR) })), 'one'],
    ['the other name is in the text', say(S('a', 'The Keeper Who Rows', { author: 'Kitano Haru' }), S('b', 'Toudai no Hito', { author: 'Kitano Haru', ...d('', 'Alternative Names: The Keeper Who Rows / 灯台の人') })), 'one'],
    ['a link in the text', say(S('a', 'The Keeper Who Rows', d('', '**Links:** [AniList](https://anilist.co/manga/900001)')), S('b', 'Toudai no Hito', d('', '**Links:** [AniList](https://anilist.co/manga/900001)'))), 'one'],
    ['who made it in two scripts, one name', say(S('a', 'Toudai no Hito', { author: 'にこたろ', ...d(TALE) }), S('b', 'Toudai no Hito', { author: 'Nikotaro', ...d(TALE) })), 'one'],
    ['the house instead of the artist', say(S('a', 'The Keeper Who Rows Alone', { author: 'Toptoon' }), S('b', 'The Keeper Who Rows Alone', { author: 'Kitano Haru' })), 'one'],
    ['the name by ear', say(S('a', 'Toudai Geemu no Aru Hibi', { author: 'Kitano Haru' }), S('b', 'Toudai Game no Aru Hibi', { author: 'Kitano Haru' })), 'one'],
    ['a fans\' work with its series before it', say(S('a', 'Lantern Knight - Nagai Yoru no Hon (Doujinshi)', { author: 'Yoru no Mise (Circle), Kitano Haru' }), S('b', '[Yoru no Mise (Kitano Haru)] Nagai Yoru no Hon (Lantern Knight) [English]')), 'one'],
    ['a bracket that was not closed', say(S('a', '[Yoru no Mise (Kitano Haru) Nagai Yoru 8 ~Ame no Hen~ [Digital]'), S('b', '[Yoru no Mise (Kitano Haru)] Nagai Yoru 8 ~Ame no Hen~ [English]')), 'one'],
  ]);
  table('asked, never joined', [
    ['nobody named, a short name', say(S('a', 'Harbour'), S('b', 'Harbour', { author: 'Kitano Haru' })), 'asked'], ['… a word like any other', say(S('a', 'Kakurenbo'), S('b', 'Kakurenbo', { author: 'Kitano Haru' })), 'asked'],
    ['one writer and one name, drawn by two', say(S('a', 'The Keeper Who Rows Alone', { author: 'Kitano Haru', artist: 'Mori Aoi' }), S('b', 'The Keeper Who Rows Alone', { author: 'Kitano Haru', artist: 'Minami Yuu' })), 'asked'],
    ['one story under two names in one source', say(S('a', 'Uchuu no Lamp', { author: 'Kitano Haru', ...d(TALE) }), S('a', 'Sensei no Lamp', { author: 'Kitano Haru', ...d(TALE) })), 'asked'],
  ]);
  table('two works', [
    ['one name, two people', say(S('a', 'I Lit the Lamp and Nobody Came', { author: 'Mori Aoi' }), S('b', 'I Lit the Lamp and Nobody Came', { author: 'Kitano Haru' })), 'two'],
    ['a sequel with the first one\'s text', say(S('a', 'The Keeper Who Rows', { author: 'Kitano Haru', ...d(TALE) }), S('b', 'The Keeper Who Rows 2', { author: 'Kitano Haru', ...d(TALE) })), 'two'],
    ['the parts of a diary', say(S('a', 'Kitano Lamp Harbour Diary 2', { author: 'Kitano Haru' }), S('b', 'Kitano Lamp Harbour Diary 4', { author: 'Kitano Haru' })), 'two'],
    ['a story and the book that tells of it', say(S('a', 'Salt', { author: 'Kitano Haru', ...d('A ferryman sells his reflection.') }), S('b', 'Collected Harbour Stories', { author: 'Kitano Haru', ...d(BOOK) })), 'two'],
    ['a cat\'s diary and a dog\'s', say(S('a', 'Kitano\'s Harbour Cat Diary', { author: 'Kitano Haru' }), S('b', 'Kitano\'s Harbour Dog Diary', { author: 'Kitano Haru' })) !== 'one', true],
    ['one artist among the forty of a book', say(S('a', 'Harbour', { author: 'Kitano Haru' }), S('b', 'Harbour', { author: 'A Bee, C Dee, E Eff, G Aitch, I Jay, Kitano Haru, K Ell' })) !== 'one', true],
  ]);
  // A name that goes on, a side of it, a second season in any language: the makers and even the text may be the same.
  const by = { author: 'Kitano Haru', ...d(TALE) }, with2 = { author: 'Kitano Haru', artist: 'Mori Aoi' };
  table('a work and the one that follows it or stands beside it, with one text and one author', [
    ...['Lantern Knight Second Season', 'Lantern Knight Segunda Temporada', 'Lantern Knight Final Season', 'Lantern Knight 4-koma', 'Lantern Knight Anthology Comic'].map((t) => [t, say(S('a', t, by), S('b', 'Lantern Knight', by)), 'two']), ['重制版', say(S('a', '灯塔骑士 重制版', by), S('b', '灯塔骑士', by)), 'two'],
    ...['Lantern Knight Next Generation', 'Lantern Knight Z'].map((t) => [t, say(S('a', t, by), S('b', 'Lantern Knight', by)), 'asked']), ['two sides', say(S('a', 'Lamp Harbour Romance Diary Boys Side', with2), S('b', 'Lamp Harbour Romance Diary Girls Side', with2)), 'asked'], ['… behind a stroke', say(S('a', 'Lamp Harbour Romance - Boys Side', by), S('b', 'Lamp Harbour Romance - Girls Side', by)), 'asked'],
    ['but a mark of the copy is none', say(S('a', 'Lantern Knight Raw', by), S('b', 'Lantern Knight', by)), 'one'], ['nor a line of many words', say(S('a', 'Lantern Knight Who Lit the Whole Harbour', by), S('b', 'Lantern Knight', by)), 'one'],
  ]);
  // Whose picture or link a page shows is not always whose work it is.
  const al = (id, t, x = {}) => M.alFacts({ id, title: { romaji: t }, format: x.f ?? 'MANGA', status: 'FINISHED', isAdult: false, genres: [], tags: [], staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'Kitano Haru' } } }] } }), pic = { cover: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx900001-abc.jpg' }, link = d(TALE, '[AniList](https://anilist.co/manga/900001)'), its = al(900001, 'Lantern Knight');
  table('a picture and a link of another entry', [
    ['its own picture', say(S('a', 'Lantern Knight', pic), its), 'one'], ['the picture of a work it does not name', say(S('a', 'Moonlit Harbour', pic), its), 'two'], ['a second part with the first one\'s picture', say(S('a', 'Lantern Knight 2', { ...pic, author: 'Kitano Haru' }), its), 'two'],
    ['a side story that links to the series', say(S('a', 'Lantern Knight Gaiden', link), its), 'two'], ['… with the series\' own page there, and no catalogue', say(S('a', 'Lantern Knight Gaiden', link), S('b', 'Lantern Knight', link)), 'two'], ['a comic with the link of its novel', say(S('a', 'Lantern Knight', { ...link, author: 'Kitano Haru' }), al(900001, 'Lantern Knight', { f: 'NOVEL' })), 'asked'],
  ]);
  ok('the picture\'s entry is asked for while nobody has told of it', W([S('a', 'Moonlit Harbour', pic)]).ask.some((x) => x.id === 'al:900001'));
  const grown = M.sourceFacts({ sourceId: 'g', url: '/g', title: 'I Lit the Lamp and Nobody Came' }, { id: 'g', lang: 'en', warning: 'adult', home: 'https://g.test' }); ok('a page for adults that names nobody is asked about, beside a work that is for everybody', say(grown, al(900002, 'I Lit the Lamp and Nobody Came')) === 'asked');
  table('how long it is, where a source has all of it', [
    ['one chapter and done, beside sixty', say(S('a', 'Harbour', { author: 'Kitano Haru', status: 'completed', held: 1 }), S('b', 'Harbour', { author: 'Kitano Haru', held: 60 })), 'asked'],
    ['… a whole book as one upload is that book', say(S('a', '[Yoru no Mise (Kitano Haru)] Nagai Yoru no Hon [English]', { status: 'completed', held: 1 }), S('b', 'Nagai Yoru no Hon', { author: 'Kitano Haru', held: 5 })), 'one'],
  ]);
  { const only = (firstChapter) => M.sourceFacts({ sourceId: 'a', url: `/${++n}`, title: 'Harbour', author: 'Kitano Haru' }, { id: 'a', lang: 'en', warning: 'safe', home: 'https://a.test' }, { full: true, held: 1, firstChapter }).format; same('a page whose only chapter is «Oneshot» is one', [only('Oneshot') === 'oneshot', only('Chapter 1') === 'oneshot'], [true, false]); }

  /* ---- fans' works, issues and versions beside the work itself ---- */
  const PAGE = (o) => ['Full English and Japanese titles:', ...(o.whole ?? []), o.pages ? `Pages: ${o.pages}` : '', o.cat ? `Categories: ${o.cat}` : '', o.of ? `Parodies: ${o.of}` : '', o.cast ? `Characters: ${o.cast}` : ''].filter(Boolean).join('\n'); const K = 'Kitano Haru', ORIG = { author: K, genres: ['Drama'], ...d(TALE) };
  const AGAIN = 'When a letter for the lighthouse washes up, the harbour\'s lamplighter takes a boat for the first time in his life. Nobody has lived out there in thirty years, yet each night a lantern answers him, and he rows to deliver it.', LONG = 'Sera and Tobias never meant to share the observatory, but after a blizzard traps both of them on the mountain they begin cataloguing vanished comets together, quarrelling about telescopes, coffee, marriage, inheritance and whether anybody down in the valley still remembers their names.';
  table('a fans\' work is never its original', [
    ['the original\'s own name, by a circle', say(S('a', 'Lantern Knight', ORIG), S('b', '[Yoru no Mise (Mori Aoi)] Lantern Knight [English]', { description: PAGE({ of: 'lantern knight', cat: 'doujinshi' }) })), 'two'],
    ['… nobody named, only whose people they are', say(S('a', 'Lantern Knight', { author: K }), S('b', 'Lantern Knight', { description: PAGE({ of: 'lantern knight', cast: 'akari' }) })), 'two'],
    ['… and marked by its category alone', say(S('a', 'Lantern Knight', { author: K }), S('b', 'Lantern Knight', { description: PAGE({ cat: 'doujinshi', pages: 24 }) })), 'two'],
    ['two of one circle and one original', say(S('a', '[Yoru no Mise (Mori Aoi)] Akari to Yoru (Lantern Knight)'), S('b', '[Yoru no Mise (Mori Aoi)] Akari to Asa (Lantern Knight)')) !== 'one', true],
    ['two issues', say(S('a', '[Yoru no Mise (Mori Aoi)] Akari to Yoru 1 (Lantern Knight)'), S('b', '[Yoru no Mise (Mori Aoi)] Akari to Yoru 2 (Lantern Knight)')), 'two'],
    ['the series made after its author\'s doujinshi', say(S('a', 'Umi no Hito', { author: K, genres: ['Doujinshi'] }), S('b', 'Umi no Hito', { author: K, ...d(`Adapted from the doujinshi series of the same name. ${TALE}`) })), 'two'],
    ['… said by the tags', say(S('a', 'Umi no Hito', { author: K, genres: ['Doujinshi'] }), S('b', 'Umi no Hito', { author: K, genres: ['Manga', 'Based on a Doujinshi'] })), 'two'], ['… and a book signed by the circle, not marked', say(S('a', '[Yoru no Mise (Kitano Haru)] Umi no Hito'), S('b', 'Umi no Hito', { author: K, genres: ['Manga', 'Based on a Doujinshi'] })), 'asked'],
    ['… said by the doujinshi, and a page that says nothing', say(S('a', 'Umi no Hito', { author: K, genres: ['Doujinshi'], ...d(`${TALE} The original doujinshi was later adapted into a series.`) }), S('b', 'Umi no Hito', { author: K })), 'asked'],
  ]);
  table('one fans\' work, listed twice', [
    ['whose people it draws, before the name', say(S('a', '[Yoru no Mise (Mori Aoi)] Lantern Knight Akari - Nagai Yoru no Hon', { description: PAGE({ of: 'lantern knight', cast: 'akari', cat: 'doujinshi' }) }), S('b', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon (Lantern Knight) [English]')), 'one'],
    ['something more in one of them', say(S('a', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon + Omake'), S('b', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon [English]')), 'one'],
    ['two long names, and who uploaded it in the artist\'s place', say(S('a', 'I Lit the Lamp and Nobody Came', { author: 'Lamp Uploads', genres: ['Doujinshi'], ...d('', 'Alternative Names: Akari wo Tomoshite mo Dare mo Konai Yoru') }), S('b', 'I Lit the Lamp and Nobody Came', { author: K, genres: ['Doujinshi'], ...d('', 'Alternative Names: Akari wo Tomoshite mo Dare mo Konai Yoru') })), 'one'],
    ['a title that is its name in two languages', say(S('a', '[Yoru no Mise (Mori Aoi)] Akari no Heya - The Room of Lamps', { description: PAGE({ whole: ['[Yoru no Mise (Mori Aoi)] Akari no Heya - The Room of Lamps', '[夜の店 (森葵)] あかりの部屋'], cat: 'doujinshi' }) }), S('b', '[Yoru no Mise (Mori Aoi)] Akari no Heya | The Room of Lamps [English]', { description: PAGE({ whole: ['[Yoru no Mise (Mori Aoi)] Akari no Heya | The Room of Lamps [English]', '[夜の店 (森葵)] あかりの部屋 [英訳]'], cat: 'doujinshi' }) })), 'one'],
    ['twice as many pages: a longer version, or another book', say(S('a', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon', { description: PAGE({ cat: 'doujinshi', pages: 14 }) }), S('b', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon', { description: PAGE({ cat: 'doujinshi', pages: 38 }) })), 'asked'],
    ['… and a cover more is nothing', say(S('a', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon', { description: PAGE({ cat: 'doujinshi', pages: 36 }) }), S('b', '[Yoru no Mise (Mori Aoi)] Nagai Yoru no Hon', { description: PAGE({ cat: 'doujinshi', pages: 38 }) })), 'one'],
  ]);
  table('volumes, people and stories written another way', [
    ['one volume uploaded alone', say(S('a', 'Toudai no Hito 07巻', { author: K }), S('b', 'Toudai no Hito', { author: K })), 'one'], ['… «Vol. 9» in the category for volumes', say(S('a', 'Toudai no Hito Vol. 9', { author: K, genres: ['Tankoubon'] }), S('b', 'Toudai no Hito', { author: K })), 'one'],
    ['… a number alone is a sequel', say(S('a', 'Toudai no Hito 7', { author: K }), S('b', 'Toudai no Hito', { author: K })), 'two'], ['… and a doujinshi\'s number another book', say(S('a', '[Yoru no Mise (Mori Aoi)] Toudai no Hito Vol. 2', { genres: ['Doujinshi'] }), S('b', '[Yoru no Mise (Mori Aoi)] Toudai no Hito', { genres: ['Doujinshi'] })) !== 'one', true],
    ['two letters changed round in who made it', say(S('a', 'The Keeper Who Rows Alone', { author: 'Kitnao' }), S('b', 'The Keeper Who Rows Alone', { author: 'Kitano' })), 'one'],
    ['the artist read another way, half of the name the same', say(S('a', 'The Keeper Who Rows Alone', { author: K, artist: 'Minami Yuuko' }), S('b', 'The Keeper Who Rows Alone', { author: K, artist: 'Minami Sora' })), 'one'],
    ['a short name, nobody named, the story in other words', say(S('a', 'Harbour', d(TALE)), S('b', 'Harbour', { author: K, ...d(AGAIN) })), 'one'], ['… and another story', say(S('a', 'The Room Above the Sea', d(`${TALE} ${AGAIN}`)), S('b', 'The Room Above the Sea', { author: K, ...d(LONG) })), 'asked'],
    ['other people, one name and one story: asked', say(S('a', 'The Keeper Who Rows Alone', { author: 'Mori Aoi', ...d(TALE) }), S('b', 'The Keeper Who Rows Alone', { author: K, ...d(AGAIN) })), 'asked'], ['… one name and another story: two', say(S('a', 'The Keeper Who Rows Alone', { author: 'Mori Aoi', ...d(TALE) }), S('b', 'The Keeper Who Rows Alone', { author: K, ...d(LONG) })), 'two'],
  ]);
  const T = (t) => [M.taleWords(t)]; same('stories in other words and other letters', [M.sameStory(T(TALE), T(AGAIN)), M.sameStory(T(TALE), T(ELSE)), M.sameStory(T('A summer in which Kitamori rows out and Hanazaki waits for the lamp to be lit again on the far shore of the bay.'), T('في هذا الصيف يبحر كيتاموري وحده وتنتظر هانازاكي أن يضاء المصباح من جديد')), M.sameStory(T('No story yet.'), T(TALE))], ['same', null, 'same', null]);
  { const fan = S('b', '[Yoru no Mise (Mori Aoi)] Lantern Knight'), orig = S('a', 'Lantern Knight', { author: K }), short = S('c', 'Lantern Knight (Oneshot)', { author: 'Minami Yuu' }), col = S('d', 'Lantern Knight (Colored)', { author: 'Sora Ume' }); const line = (...l) => { const o = W(l); const t = M.tellApart(o.works, { name: () => 'Lantern Knight', say: { fan: 'Fan work', oneshot: 'One-shot', coloured: 'Coloured' } }); return l.map((f) => t.get(o.of.get(f.at)) ?? null); };
    fan.doujinshi = true; same('cards of one name say what tells them apart', [line(orig, fan), line(orig, short), line(orig, col)], [[null, 'Fan work'], [null, 'One-shot'], [null, 'Coloured']]); }

  // The arcs of a series, each an entry, and the series' own, which lists them all.
  const arc = (from, line, ...alt) => S(from, `Lantern Knight 3 - ${line}`, { author: 'Harbour House', ...(alt.length ? d('', `Alternative Names:\n${alt.map((x) => `- ${x}`).join('\n')}`) : {}) }); const arcs = [arc('a', 'Red Tide', 'Lantern Knight 3rd', 'ランタン3rd - 赤潮編'), arc('a', 'White Sail', 'Lantern Knight 3rd'), arc('a', 'Moon Ferry'), arc('b', 'Summer Bells', 'Lantern Knight 3rd')];
  const main = S('a', 'Lantern Knight 3rd', { author: 'Harbour House', ...d('', 'Alternative Names:\n- Lantern Knight 3: Red Tide\n- ランタン3rd\n- ランタン3rd - 赤潮編') }); let o = W([...arcs, main]); same('the arcs of a series and the series: each its own, nothing asked', [o.works.length, o.maybe.length], [5, 0]);
  const again = arc('c', 'White Sail'); o = W([...arcs, main, again]); ok('… and one of them in two sources is one', o.works.length === 5 && o.one(arcs[1], again));
  // The book that lists a one-shot, and the one-shot's page elsewhere.
  o = W([S('a', 'Harbour Hotel', { author: 'Kitano Haru', ...d('', 'Alternative Names:\n- Harbour Hotel: Since 2079\n- The Last Guest of the Lamp') }), S('b', 'Harbour Hotel: Since 2079', { author: 'Kitano Haru', genres: ['Oneshot'] }), S('c', 'Harbour Hotel', { author: 'Kitano Haru' })]); ok('a list among the names joins at most the one it is said of', o.works.length <= 2);

  /* ---- how long it takes: a library ---- (goal: 2 s and 60 ms; the bounds leave room for a busy machine) */
  const pick = (l, i) => l[i % l.length]; const nouns = 'harbour lantern ferry umbrella bakery orchard signal violin compass garden ribbon thunder pebble window anchor'.split(' '), verbs = 'who rows|that never opens|of the ninth night|without a door|behind the rain|that sings twice'.split('|');
  const library = (size) => Array.from({ length: size }, (_, i) => { const w = Math.floor(i / 1.1), t = `The ${pick(nouns, w)} ${pick(verbs, w >> 2)} and the ${pick(nouns, w * 7 + 3)} ${w}`; return S(`s${i % 30}`, i % 3 ? t : `${t} (Official)`, { author: i % 4 ? `Name${w} Family${w % 40}` : undefined, genres: ['Drama'], ...d(`${t} is where it begins. ${TALE.split(' ').map((x, k) => ((k + w) % 3 ? x : pick(nouns, k * w + w))).join(' ')}`, `Alternative Names:\n- ${t} again\n- 物語 ${w}`) }); });
  const cpu = (f) => { const c = process.cpuUsage(); f(); const e = process.cpuUsage(c); return (e.user + e.system) / 1000; };
  const big = library(2000); let got; const t2000 = cpu(() => { got = M.buildWorks(big); }); let t200 = Infinity; for (let i = 0; i < 8; i++) { const l = library(200); t200 = Math.min(t200, cpu(() => M.buildWorks(l))); }
  ok(`2,000 entries: ${t2000.toFixed(0)} ms, ${got.works.length} works; 200: ${t200.toFixed(0)} ms`, t2000 < 4000 && t200 < 120, [t2000, t200]);
  // One work in four hundred sources, each with its own list of names, spelling of the author and copy of the text.
  let seed = 7; const any = (l) => l[(seed = (seed * 1103515245 + 12345) & 0x7fffffff) % l.length], KNOWN = ['The Keeper Who Rows', 'Toudai no Hito to Nagai Yoru', '灯台の人', '등대지기', 'El que rema'];
  const wide = Array.from({ length: 400 }, (_, i) => S(`w${i}`, any(['Toudai no Hito to Nagai Yoru', 'The Keeper Who Rows', 'The Keeper Who Rows [English]']), { author: any(['Kitano Haru', 'KITANO Haru', 'Haru Kitano', 'Mori Aoi, Kitano Haru', undefined]), ...d(any([TALE, NEAR]), `Alternative Names:\n${KNOWN.filter(() => any([0, 1, 1])).map((x) => `- ${x}`).join('\n')}`) })); let one; const t400 = cpu(() => { one = M.buildWorks(wide); });
  ok(`one work in 400 sources: ${t400.toFixed(0)} ms, ${one.works.length} card`, one.works.length === 1 && t400 < 3000, [one.works.length, t400]);
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
