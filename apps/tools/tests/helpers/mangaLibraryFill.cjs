// A library to look at, for the manga library's test and pictures: well-known manga (mangaKnown.cjs), how far each is read,
// four categories, a work kept twice, one that is only likely the same, one for adults (an invented name, nothing of it).
const KNOWN = require('./mangaKnown.cjs'); const DAY = 864e5;
const titlesOf = ([, , en, romaji, native, , origin]) => [{ text: en, lang: 'en', kind: 'main', from: 'al' }, ...(romaji !== en ? [{ text: romaji, lang: `${origin}-Latn`, kind: 'alt', from: 'al' }] : []), { text: native, lang: origin, kind: 'alt', from: 'al' }];
const work = (r, refs, o = {}) => ({ key: `al:${r[0]}`, ids: { al: r[0], mal: r[1] }, titles: titlesOf(r), authors: r[5], year: r[9], format: r[8] === 1 ? 'oneshot' : 'manga', origin: r[6], status: r[7], genres: r[11], tags: r[11].map((g) => g.toLowerCase().replace(/ /g, '-')), synopses: [], adult: false, score: r[10], editions: [{ id: 'main' }], chapters: r[7] === 'finished' ? r[8] : undefined, longStrip: r[6] === 'ko' || undefined, sourceRefs: refs.map((id) => ({ sourceId: id, url: `/m/${r[0]}`, title: r[2], edition: 'main', linkedBy: 'id' })), ...o });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
/** `cover(row)`: the address of a work's cover. `many`: that many works in all, the well-known names again with a number. */
function fill(o = {}) {
  const now = o.now ?? Date.now(); const cover = o.cover ?? (() => undefined); const works = []; const read = (n) => Array.from({ length: n }, (_, i) => `n:${i + 1}`);
  const list = [...KNOWN]; for (let i = KNOWN.length; i < (o.many ?? 0); i++) { const r = KNOWN[i % KNOWN.length].slice(); const x = Math.floor(i / KNOWN.length) + 1; r[0] = 900000 + i; r[1] = undefined; r[2] = `${r[2]} ${x}`; r[3] = r[2]; r[4] = `${r[4]} ${x}`; list.push(r); }
  list.forEach((r, i) => {
    const total = r[8]; const part = [0.98, 1, 0.61, 0.97, 0, 0.93, 0.4, 0.88, 0.99, 0.2, 0.96, 0.75][i % 12]; const n = Math.floor(total * part), refs = i % 7 === 3 ? ['901'] : i % 5 === 4 ? ['102'] : i % 3 === 0 ? ['101', '103'] : ['101']; const lang = refs[0] === '102' ? 'ar' : 'en';
    works.push({ change: { key: `al:${r[0]}`, work: work(r, refs, { cover: cover(r) }), addedAt: now - i * 3 * DAY, lang, read: read(n), ...(n && n < total ? { last: { key: `n:${n + 1}`, releaseId: `${refs[0]}|/c/${n + 1}`, page: 6, pages: 18, at: now - i * 5 * 36e5 } } : {}) }, cats: o.many ? [i % 4] : [...(n > 0 && n < total && i % 4 !== 3 ? [0] : []), ...(n === total ? [2] : []), ...(n === 0 ? [1] : []), ...(r[11].includes('Action') && i % 3 === 0 ? [3] : [])], chapters: o.many ? Math.min(total, 12) : total, lang, newestAt: now - (r[7] === 'ongoing' ? 2 + (i % 9) : 400 + i) * DAY, ...(i === 0 ? { info: { note: 'Read the Wano arc again before the last part.' } } : {}) });
  });
  if (o.doubles) {
    // (The same work under a source's own address: its romaji name, its author; and one only the name is like.)
    const twin = (i, src) => { const r = KNOWN[i]; return { key: `src:${src}|/x/${slug(r[3])}`, ids: { al: r[0] }, titles: [{ text: r[3], kind: 'main', from: src }], authors: r[5], format: 'manga', origin: r[6], synopses: [], adult: false, editions: [{ id: 'main' }], cover: cover(r), sourceRefs: [{ sourceId: src, url: `/x/${slug(r[3])}`, title: r[3], edition: 'main', linkedBy: 'title' }] }; };
    for (const [i, src, n] of [[1, '901', 12], [7, '102', 3], [13, '901', 0]]) { const t = twin(i, src); works.push({ change: { key: t.key, work: t, addedAt: now - 300 * DAY, read: read(n) }, cats: [], chapters: 20 }); }
  }
  if (o.adult) works.push({ change: { key: 'src:107|/n/closing', work: { key: 'src:107|/n/closing', ids: {}, titles: [{ text: 'After Closing', kind: 'main', from: '107' }], authors: ['Anon'], format: 'manga', synopses: [], adult: true, adultFrom: ['107'], rating: 'explicit', editions: [{ id: 'main' }], sourceRefs: [{ sourceId: '107', url: '/n/closing', title: 'After Closing', edition: 'main', linkedBy: 'id', adult: true }] }, addedAt: now }, cats: [], chapters: 1 });
  return { cats: o.cats ?? ['Reading', 'Later', 'Finished', 'Friday evenings'], works };
}
/** The same works on the made-up engine's shelves: the first sources have fewer chapters, 106 has more. A string to be
 *  run in the page after `inject()`. */
const shelves = (cover) => `{ const e = window.__ktMangaEngine, K = ${JSON.stringify(KNOWN)}, C = ${JSON.stringify(Object.fromEntries(KNOWN.map((r) => [r[0], cover ? cover(r) : undefined])))}, day = 864e5, cache = {};
  const put = (id, r, url, more, title) => { const w = { url, title: title || r[2], author: r[5][0], altTitles: [r[2], r[3], r[4]], genres: r[11], status: r[7] === 'ongoing' ? 'Ongoing' : 'Completed', cover: C[r[0]] }; Object.defineProperty(w, 'list', { enumerable: true, get() { const k = id + url; return cache[k] || (cache[k] = Array.from({ length: Math.max(1, r[8] + more) }, (_, i) => { const n = Math.max(1, r[8] + more) - i; return { url: url + '/' + n, name: 'Chapter ' + n, number: n, scanlator: 'Harbor Scans', at: Date.now() - (i + 1) * 7 * day, pages: 18 }; })); } }); e.WORKS[id].push(w); };
  K.forEach((r, i) => { put('101', r, '/m/' + r[0], i % 9 === 0 ? 2 : 0); if (i % 3 === 0) put('103', r, '/m/' + r[0], 0); if (i % 5 === 4) put('102', r, '/m/' + r[0], 1); if (i % 8 !== 6) put('106', r, '/r/' + r[0], i % 4 === 0 ? 3 : -1, i % 6 === 5 ? r[3] : r[2]); }); }`;
module.exports = { fill, shelves, KNOWN };
