// A made-up work in parts for tests/mangapartspage.cjs: how AniList tells of it, two extensions that have some of the
// parts each, a third with two of them in Spanish, and a fourth with one that does not say who made it. `N`: other names
// for a picture run.
const { mk, png, answer } = require('./browsePage.cjs');
const NAMES = {
  title: 'A Forester Meets the Birch Folk', native: '森番と白樺の民との長い一年', by: 'Mori Aoi',
  parts: [['A Forester Meets the Birch Folk in the Lantern Wood', 'Shirakaba no Mori no Akari', '白樺の森の灯り', 'C99'], ['A Quiet Year After the Flood', 'Kouzui no Ato no Shizuka na Ichinen', '洪水の後の静かな一年', 'C100'], ['Two Roofs Under One Snow', 'Hitotsu no Yuki no Shita', '一つの雪の下', 'C101'],
    ['The Long Way Back Through the Market Town', 'Ichiba no Machi kara no Nagai Kaerimichi to Sono Tochuu no Hanashi', '市場の町からの長い帰り道', 'C102'], ['A Fire Kept Alight in the Old Mill', 'Furui Suisha no Naka no Hi', '古い水車の中の火', 'C103'], ['Haru no Ichiba', '', '番外編 春の市場', 'C104']],
};
/** `N`: the names; `adult`: rated so; `asks`: the last part is only at the extension that does not say who made it. */
function made(N = NAMES, { adult = false, pages = 6, group = 'Harbor Scans', asks = false } = {}) {
  const description = `A forester and his neighbours, one winter after the other.\n\n${N.parts.map(([en, ro, ja, out], i) => `${i + 1}. ${en}${ro ? ` / ${ro}` : ''} (${ja}); ${out}`).join('\n')}`;
  const work = mk(40, { id: 140, idMal: 7040, title: { romaji: N.title, english: N.title, native: N.native, userPreferred: N.title }, description, chapters: N.parts.length, status: 'FINISHED', startDate: { year: 2021 }, countryOfOrigin: 'JP', isAdult: adult, genres: ['Drama', 'Slice of Life'], bannerImage: null, coverImage: { large: 'https://s4.anilist.co/made/40.png', extraLarge: 'https://s4.anilist.co/made/40.png' }, staff: { edges: [{ role: 'Story & Art', node: { name: { full: N.by, native: null, alternative: [] } } }] } });
  const one = (id, i, lang = 'en', o = {}) => ({ url: `/${id}/p${i + 1}`, title: N.parts[i][0], author: N.by, lists: { [lang]: [[1, 1]] }, word: 'Chapter ', groups: { [lang]: group }, pages: { [lang]: { 1: pages } }, ...o }); const rated = { warning: adult ? 'adult' : 'safe' };
  const sources = [
    { id: 'alpha', name: 'Paper Harbor', lang: 'en', ...rated, works: [0, 1, 2].map((i) => one('alpha', i)) }, { id: 'beta', name: 'Slow Tide', lang: 'en', ...rated, works: (asks ? [2, 3, 4] : [2, 3, 4, 5]).map((i) => one('beta', i)) },
    { id: 'gamma', name: 'Marea', lang: 'es', ...rated, works: [one('gamma', 0, 'es'), one('gamma', 1, 'es')] }, { id: 'delta', name: 'Quiet Shelf', lang: 'en', ...rated, works: [one('delta', asks ? 5 : 4, 'en', { author: undefined })] },
  ];
  /** What AniList answers: this work when it is asked for, the made-up others elsewhere. */
  const al = (q, v) => { const id = v.id ?? v.ids?.[0]; if (id === 140 && /Media\s*\(/.test(q)) return { Media: work, Page: { media: [work], pageInfo: { hasNextPage: false } } }; try { const a = answer(q, v); for (const x of Object.values(a)) if (x?.media && id === 140) x.media = [work]; return a; } catch { return {}; } };
  return { work, sources, al, key: 'al:140' };
}
/** The list brought up under the bar: only the rows near the screen are drawn. */
async function listUp(p) { for (let i = 0; i < 3; i++) { await p.evaluate(() => { const l = document.querySelector('.mw-list'); let s = l.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; s ??= document.scrollingElement; s.scrollTop += l.getBoundingClientRect().top - s.getBoundingClientRect().top - 130; }); await p.waitForTimeout(350); } }
/** The app opens on the work's own page. */
async function openWork(p, base, key) { await p.goto(`${base}#/manga/work/${encodeURIComponent(key)}`); await p.waitForSelector('.mw-part-row').catch(async (e) => { const s = await p.evaluate(() => `${location.hash} ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 700)}`); if (process.env.KT_SHOTS) await p.screenshot({ path: `${process.env.KT_SHOTS}/failed.png` }); throw new Error(`no row of a part: ${s}; ${p.errs.join(' | ')}`, { cause: e }); }); await p.waitForFunction(() => !document.querySelector('.mw-view .spinner'), null, { timeout: 15000 }).catch(() => undefined); await listUp(p); }
module.exports = { NAMES, made, openWork, listUp, png };
