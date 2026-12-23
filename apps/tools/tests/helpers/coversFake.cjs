// MangaDex's and MangaBaka's lists of covers as they answered on 2026-12-23 (tests/fixtures/mangacovers.json: numbers,
// languages, sizes and hashes only — no picture), put back into the shape of their answers. The pictures are drawn by the
// tests themselves.
const fs = require('node:fs'); const path = require('node:path');
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'mangacovers.json'), 'utf8'));
const mdRows = (k) => DATA[k].mdCovers.map(([volume, lang, file]) => ({ manga: DATA[k].md, file, volume, lang }));
const mbImage = ([id, index, type, language, note, content_rating, dhash, width, height]) => {
  const at = (s, n) => `https://cdn.mangabaka.dev/imgproxy/plain/x${s}@${n}/mb${id}`; const size = (s) => ({ x1: at(s, 1), x2: at(s, 2), x3: at(s, 3) });
  return { id, index, type, language, note, content_rating, hashes: dhash ? { dhash } : null, image: { raw: { url: `https://images.mangabaka.dev/mb${id}`, width, height }, x150: size(150), x250: size(250), x350: size(350) } };
};
const mbRows = (k) => DATA[k].mbImages.map(mbImage);
const work = (k, more = {}) => ({ key: `al:${DATA[k].al}`, ids: { al: DATA[k].al, mb: DATA[k].mb, md: [DATA[k].md] }, titles: [{ text: DATA[k].title, lang: 'en', kind: 'main', from: 'al' }], authors: [], format: 'manga', origin: DATA[k].origin, synopses: [], cover: `https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/${k}.jpg`, adult: false, editions: [], sourceRefs: [], ...more });
/** What the two catalogues answer to an address, as { status, body }; null: not theirs. */
function answer(url) {
  const u = new URL(url); const of = (f) => Object.keys(DATA).find(f);
  if (u.hostname === 'api.mangadex.org' && u.pathname === '/cover') {
    const id = u.searchParams.get('manga[]'); const k = of((x) => DATA[x].md === id); const at = Number(u.searchParams.get('offset') ?? 0); const all = k ? mdRows(k) : [];
    return { status: 200, body: JSON.stringify({ result: 'ok', total: all.length, limit: 100, offset: at, data: all.slice(at, at + 100).map((r) => ({ id: r.file, type: 'cover_art', attributes: { volume: r.volume, fileName: r.file, locale: r.lang, description: '' }, relationships: [{ id: r.manga, type: 'manga' }] })) }) };
  }
  const m = u.hostname === 'api.mangabaka.org' ? /^\/v1\/series\/(\d+)\/images$/.exec(u.pathname) : null;
  if (m) { const k = of((x) => DATA[x].mb === Number(m[1])); const page = Number(u.searchParams.get('page') ?? 1); const all = k ? mbRows(k) : []; return { status: 200, body: JSON.stringify({ status: 200, pagination: { count: all.length, page, limit: 50, next: page * 50 < all.length ? `/v1/series/${m[1]}/images?limit=50&page=${page + 1}` : null }, data: all.slice((page - 1) * 50, page * 50) }) }; }
  const s = u.hostname === 'api.mangabaka.org' ? /^\/v1\/source\/anilist\/(\d+)$/.exec(u.pathname) : null;
  if (s) { const k = of((x) => DATA[x].al === Number(s[1])); return k ? { status: 200, body: JSON.stringify({ status: 200, data: { series: [{ id: DATA[k].mb, state: 'active', title: DATA[k].title }] } }) } : { status: 404, body: '{}' }; }
  // The other catalogues know nothing of these works: an answer too, not a fault.
  if (/(^|\.)kitsu\.(io|app)$/.test(u.hostname)) return { status: 200, body: '{"data":[]}' };
  return null;
}
module.exports = { DATA, mdRows, mbRows, work, answer };
