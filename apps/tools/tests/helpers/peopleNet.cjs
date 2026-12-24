// The three catalogues for tests about people: what they answered about five real people, cut to a few facts
// (tests/data/manga-people.json), and nothing for anybody else. `answer(url, body)`: the JSON for one request.
const D = require('../data/manga-people.json'); const PER = 10;
const plain = (s) => String(s ?? '').normalize('NFKC').toLowerCase().trim();
const find = (o, name) => o[Object.keys(o).find((k) => plain(k) === plain(name))] ?? [];
/** `extra`: works to add to somebody's list there, `{ [staff id]: [edge…] }`. */
function peopleNet(extra = {}) {
  const asked = [], down = new Set(); const media = (n) => ({ ...n, coverImage: { large: `https://s4.anilist.co/made/${n.id}.png`, extraLarge: `https://s4.anilist.co/made/${n.id}.png` }, bannerImage: n.popularity > 40000 ? `https://s4.anilist.co/banner/${n.id}.png` : null, tags: n.tags ?? [], externalLinks: [] });
  const edges = (id) => [...(extra[id] ?? []), ...(D.al.staff[id]?.edges ?? [])].map((e) => ({ staffRole: e.staffRole, node: media(e.node) }));
  const gql = (query, v) => {
    if (/Staff\(id/.test(query)) { const s = D.al.staff[v.id], all = edges(v.id), at = ((v.page ?? 1) - 1) * PER; return { Staff: s ? { id: s.id, name: s.name, favourites: s.favourites, staffMedia: { pageInfo: { hasNextPage: at + PER < all.length }, edges: all.slice(at, at + PER) } } : null }; }
    if (/staff\(search/.test(query)) return Object.fromEntries([...query.matchAll(/(?:(\w+): )?Page\([^)]*\) ?\{ ?staff\(search: ?\$(\w+)/g)].map(([, p, s]) => [p ?? 'Page', { staff: find(D.al.search, v[s]) }]));
    const all = Object.keys(D.al.staff).flatMap((id) => edges(id).map((e) => e.node)), one = all.find((n) => n.id === v.id), full = one ? { ...one, staff: { edges: Object.entries(D.al.staff).flatMap(([, s]) => s.edges.filter((e) => e.node.id === v.id).map((e) => ({ role: e.staffRole, node: { id: s.id, name: s.name, favourites: s.favourites } }))) } } : null; if (/Media\(id/.test(query)) return { Media: full }; if (/media\(id: ?\$id\b/.test(query)) return { Page: { media: full ? [full] : [] } };
    return Object.fromEntries([...query.matchAll(/\b(\w+): ?Page\b/g)].map(([, p]) => [p, { media: [], pageInfo: { hasNextPage: false } }]).concat([['Page', { media: [], pageInfo: { hasNextPage: false } }]]));
  };
  const answer = (href, body) => {
    const u = new URL(href), host = u.host; if (down.has(host)) return null;
    if (host === 'graphql.anilist.co') { const b = typeof body === 'string' ? JSON.parse(body) : body; if (/^\s*mutation/.test(b.query)) throw new Error('a change was sent'); asked.push({ al: b.query, v: b.variables ?? {} }); return { data: gql(b.query, b.variables ?? {}) }; }
    if (host === 'api.mangadex.org') { asked.push({ md: u.pathname, q: Object.fromEntries(u.searchParams) }); const l = u.pathname === '/author' ? find(D.md.author, u.searchParams.get('name')) : u.pathname === '/manga' ? D.md.works[u.searchParams.get('authorOrArtist')] ?? [] : []; const at = Number(u.searchParams.get('offset') ?? 0); return { result: 'ok', response: 'collection', data: l.slice(at), limit: 50, offset: at, total: l.length }; }
    if (host === 'api.mangabaka.org' || host === 'api.mangabaka.dev') { asked.push({ mb: u.pathname, q: Object.fromEntries(u.searchParams) }); const l = Number(u.searchParams.get('page') ?? 1) > 1 ? [] : find(D.mb.staff, u.searchParams.get('staff')); return { status: 200, data: l, pagination: { count: l.length, next: null } }; }
    return undefined;
  };
  return { answer, asked, down };
}
/** A work as AniList lists it under somebody. */
const edge = (id, title, x = {}, staffRole = 'Story & Art') => ({ staffRole, node: { id, title: { romaji: title, english: title }, format: 'MANGA', status: 'FINISHED', isAdult: false, popularity: 10, countryOfOrigin: 'JP', synonyms: [], genres: [], ...x } });
module.exports = { peopleNet, edge, data: D };
