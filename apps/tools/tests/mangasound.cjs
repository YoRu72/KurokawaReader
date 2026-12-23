// Names found by their sound in the library (src/manga/sound.ts): Arabic typing by its consonants, Korean by first
// letters, after everything that was found by its letters, and without finding half the library.
// In plain node; nothing leaves the machine.   Run: node tests/mangasound.cjs
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, entry } = F;
async function main() {
  const M = await F.load(['shelf', 'shelfSearch', 'sound', 'keep']); const S = M.shelf, { heard, soundsOf } = M.sound; M.keep.useBacking(M.keep.inMemory()); const base = { ...S.cleanShelf(null), tabs: false };
  const rowsOf = (list) => S.shelfRows({ entries: list, infos: new Map(), cats: [] }); const t = (text, lang) => ({ text, ...(lang ? { lang } : {}), kind: 'alt', from: 'al' });
  const find = (rows, q) => S.shelve(rows, base, [], { q }).tabs[0].rows.map((r) => r.title);

  /* ---- names as they are typed ---- */
  const real = [['ون بيس', 'One Piece'], ['ناروتو', 'Naruto'], ['بليتش', 'Bleach'], ['سولو ليفلينج', 'Solo Leveling'], ['تشينسو مان', 'Chainsaw Man'], ['جوجوتسو كايسن', 'Jujutsu Kaisen'], ['بيرسيرك', 'Berserk'], ['بلو لوك', 'Blue Lock'], ['فريرن', 'Frieren'], ['طوكيو غول', 'Tokyo Ghoul'], ['دراغون بول', 'Dragon Ball'], ['كيمتسو نو يايبا', 'Kimetsu no Yaiba']];
  const few = rowsOf([...real.map(([, title], i) => entry(i + 1, { title })), entry(90, { title: 'Hunter x Hunter' }), entry(91, { title: 'Attack on Titan' }), entry(92, { title: 'Kingdom' })]);
  const miss = real.filter(([q, title]) => find(few, q).join() !== title); ok('twelve names typed in Arabic find their manga, and nothing else', !miss.length, miss.map(([q]) => [q, find(few, q)]));
  ok('spelled by another hand, with marks or the Persian letters', ['وَن بِيس', 'ون پیس', 'وان بيس', 'ون بيسـ'].every((q) => find(few, q).join() === 'One Piece') && ['دراجون بول', 'دراكون بول', 'دراقون بول'].every((q) => find(few, q).join() === 'Dragon Ball'));
  ok('from four consonants on, the beginning is enough; with three the whole name; fewer say nothing', find(few, 'تشينسو').join() === 'Chainsaw Man' && !find(few, 'جوجوتسو').length && !find(few, 'هنتر').length && !find(few, 'ون').length && !find(few, 'بيس').length && heard('بيس') === null && heard('ناروتو') !== null, [find(few, 'تشينسو'), find(few, 'هنتر')]);
  ok('a name that was translated is not heard: only a stored one helps', !find(few, 'هجوم العمالقة').length && find(rowsOf([entry(1, { title: 'Attack on Titan', titles: [t('Attack on Titan'), t('هجوم العمالقة', 'ar')] })]), 'هجوم العمالقه').join() === 'Attack on Titan');

  /* ---- Korean ---- */
  const ko = rowsOf([entry(1, { title: 'One Piece', titles: [t('One Piece'), t('원피스', 'ko')] }), entry(2, { title: 'Solo Leveling', titles: [t('Solo Leveling'), t('나 혼자만 레벨업', 'ko')] }), entry(3, { title: 'Tower of God', titles: [t('Tower of God'), t('신의 탑', 'ko')] }), entry(4, { title: 'Rain', titles: [t('Rain'), t('값진 비', 'ko')] })]);
  ok('first letters find the name, from its beginning or a word’s', find(ko, 'ㅇㅍㅅ').join() === 'One Piece' && find(ko, 'ㄴㅎㅈㅁ').join() === 'Solo Leveling' && find(ko, 'ㄹㅂㅇ').join() === 'Solo Leveling' && find(ko, 'ㅅㅇ ㅌ').join() === 'Tower of God' && !find(ko, 'ㅍㅅ').length && !find(ko, 'ㅇㅍㅎ').length);
  ok('two that the keyboard joined into one sign (ㄱ and ㅈ stay, ㄴ and ㅎ make ㄶ)', find(ko, 'ㄶㅈㅁ').join() === 'Solo Leveling' && find(ko, 'ㄱㅈ').join() === 'Rain'); ok('one letter finds nothing', !find(ko, 'ㅇ').length && heard('ㅇ') === null && heard('') === null && heard('   ') === null);

  /* ---- in the search ---- */
  const both = rowsOf([entry(1, { title: 'Bara Naruto' }), entry(2, { title: 'Naruto' }), entry(3, { title: 'Zebra', titles: [t('Zebra'), t('ناروتو', 'ar')] })]);
  ok('found by its letters first, by its sound after, whatever the order', find(both, 'ناروتو').join() === 'Zebra,Naruto' && S.shelve(both, { ...base, sort: { by: 'title', desc: true } }, [], { q: 'ناروتو' }).tabs[0].rows.map((r) => r.title).join() === 'Zebra,Naruto', find(both, 'ناروتو'));
  ok('between quotes, with a minus or a field it is meant as written; Latin typing as before', !find(few, '"ون بيس"').length && find(few, '-ناروتو').length === few.length && !find(few, 'title:ناروتو').length && !find(few, 'narotto').length && find(few, 'naruto').join() === 'Naruto' && heard('one piece') === null && heard('ワンピース') === null);
  ok('a list with the switch off for adults stays without them', !find(rowsOf([entry(1, { title: 'Naruto', adult: true })]), 'ناروتو').length);

  /* ---- 1,840 works ---- */
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n; const SY = 'ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa ga gi gu go za ji zu ba bi bu be bo da do n'.split(' ');
  const word = () => { let w = ''; for (let i = 0, n = 2 + rnd(3); i < n; i++) w += SY[rnd(SY.length)]; return w[0].toUpperCase() + w.slice(1); }; const name = () => Array.from({ length: 1 + rnd(4) }, word).join(' '); const HG = () => Array.from({ length: 2 + rnd(5) }, () => String.fromCharCode(0xac00 + rnd(11172))).join('');
  const many = rowsOf([...Array.from({ length: 1840 }, (_, i) => entry(1000 + i, { title: name(), titles: [t(name()), t(name()), t(HG(), 'ko')] })), ...real.map(([, title], i) => entry(i + 1, { title })), entry(80, { title: 'Wonpis', titles: [t('Wonpis'), t('원피스', 'ko')] })]);
  const t0 = performance.now(); const got = real.map(([q, title]) => ({ q, l: find(many, q), title })); const ms = performance.now() - t0; const wide = got.map((x) => x.l.length); console.log('     hits among 1,853 works:', wide.join(' '), `· ${ms.toFixed(0)} ms for twelve searches`);
  ok('each of them is found, with a handful of others at most', got.every((x) => x.l.includes(x.title)) && Math.max(...wide) <= 6 && wide.reduce((a, b) => a + b, 0) <= 30, wide); ok('Korean: three letters, a handful', find(many, 'ㅇㅍㅅ').includes('Wonpis') && find(many, 'ㅇㅍㅅ').length <= 8, find(many, 'ㅇㅍㅅ').length); ok('without a pause', ms < 3000, ms);
  ok('nothing to compare in a name of signs or numbers', JSON.stringify(soundsOf(['!!', '20', '鬼滅の刃', 'Ai'])) === '{"bones":[],"firsts":[]}');
}
main().then(F.done).catch((e) => { console.error(e); process.exit(1); });
