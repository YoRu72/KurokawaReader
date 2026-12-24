// Films and series by where they stream, who made them, the channel they were made for, the country or the year: what
// each asks of the film and series database (tv/tmdb.ts), and the well-known studios and channels to choose from.
// Pure: the asking is done by the page (views/tvBrowseBy.ts). The studios' and channels' database ids and
// logo paths come from Harbor's brand index (MIT, © 2026 Harbor — NOTICE.md).
export type ByKind = 'service' | 'studio' | 'network' | 'country' | 'year';
export interface By { kind: ByKind; /** none: the page to choose one. */ id: string }
export type BySort = 'popular' | 'rated' | 'new';
export const BY_KINDS: ByKind[] = ['service', 'studio', 'network', 'country', 'year'];

/** «service:8», «country:JP», «studio» — the page's address. */
export function parseBy(q: string): By {
  const [kind, id = ''] = q.split(':') as [ByKind, string?]; if (!BY_KINDS.includes(kind)) return { kind: 'service', id: '' };
  const ok = kind === 'country' ? /^[A-Za-z]{2}$/.test(id) : kind === 'year' ? /^(19|20)\d{2}$/.test(id) : /^\d{1,9}$/.test(id); return { kind, id: ok ? (kind === 'country' ? id.toUpperCase() : id) : '' };
}
export const byHref = (kind: ByKind, id: string | number = ''): string => `/tv?tab=by&q=${encodeURIComponent(id === '' ? kind : `${kind}:${id}`)}`;
/** Channels make series only; the rest both. */
export const kindsOf = (kind: ByKind): ('tv' | 'movie')[] => (kind === 'network' ? ['tv'] : ['movie', 'tv']);

/** What the database is asked: the filter, the order (a list by score needs enough votes to mean something; the
 *  newest are those already out). */
export function byParams(by: By, of: 'movie' | 'tv', o: { sort: BySort; region: string; genre?: number; today?: string }): Record<string, string> {
  const date = of === 'movie' ? 'primary_release_date' : 'first_air_date'; const today = o.today ?? new Date().toISOString().slice(0, 10);
  const what: Record<ByKind, Record<string, string>> = {
    service: { with_watch_providers: by.id, watch_region: o.region, with_watch_monetization_types: 'flatrate|free|ads' }, studio: { with_companies: by.id }, network: { with_networks: by.id }, country: { with_origin_country: by.id },
    year: of === 'movie' ? { primary_release_year: by.id } : { first_air_date_year: by.id },
  };
  const wide = by.kind === 'country' || by.kind === 'year' || by.kind === 'service';
  const order: Record<BySort, Record<string, string>> = { popular: { sort_by: 'popularity.desc' }, rated: { sort_by: 'vote_average.desc', 'vote_count.gte': wide ? '300' : '60' }, new: { sort_by: `${date}.desc`, [`${date}.lte`]: today, 'vote_count.gte': wide ? '10' : '1' } };
  return { ...what[by.kind], ...order[o.sort], ...(o.genre ? { with_genres: String(o.genre) } : {}) };
}
/** The database's own genre numbers, by the names the catalogue uses (a few differ for series). */
export const BY_GENRES: Record<'movie' | 'tv', [string, number][]> = {
  movie: [['Action', 28], ['Adventure', 12], ['Animation', 16], ['Comedy', 35], ['Crime', 80], ['Documentary', 99], ['Drama', 18], ['Family', 10751], ['Fantasy', 14], ['History', 36], ['Horror', 27], ['Mystery', 9648], ['Romance', 10749], ['Sci-Fi', 878], ['Thriller', 53], ['War', 10752], ['Western', 37]],
  tv: [['Action', 10759], ['Animation', 16], ['Comedy', 35], ['Crime', 80], ['Documentary', 99], ['Drama', 18], ['Family', 10751], ['Mystery', 9648], ['Reality-TV', 10764], ['Sci-Fi', 10765], ['Talk-Show', 10767], ['War', 10768], ['Western', 37]],
};
export interface Brand { id: number; name: string; logo?: string }
const b = (xs: [number, string, string?][]): Brand[] => xs.map(([id, name, logo]) => ({ id, name, ...(logo ? { logo } : {}) }));
export const STUDIOS: Brand[] = b([[174, 'Warner Bros. Pictures', '/zhD3hhtKB5qyv7ZeL4uLpNxgMVU.png'], [33, 'Universal Pictures', '/8lvHyhjr8oUKOOy2dKXoALWKdp0.png'], [2, 'Walt Disney Pictures', '/wdrCwmRnLFJhEoH8GSfymY85KHT.png'], [4, 'Paramount Pictures', '/jay6WcMgagAklUt7i9Euwj1pzTF.png'], [5, 'Columbia Pictures', '/71BqEFAF4V3qjjMPCpLuyJFB9A.png'], [25, '20th Century Fox', '/nM2MfoMqzJQRiSynsDabOtFKetD.png'], [420, 'Marvel Studios'], [3, 'Pixar'], [41077, 'A24'], [10342, 'Studio Ghibli'],
  [21, 'Metro-Goldwyn-Mayer', '/usUnaYV6hQnlVAXP6r4HwrlLFPG.png'], [12, 'New Line Cinema', '/2ycs64eqV5rqKYHyQK0GVoKGvfX.png'], [1632, 'Lionsgate', '/cisLn1YAUuptXVBa0xjq7ST9cH0.png'], [7, 'DreamWorks Pictures', '/zcKhWbxFJ4CohZ9dLBMxmOArTVn.png'], [3172, 'Blumhouse Productions'], [559, 'TriStar Pictures', '/eC0bWHVjnjUducyA6YFoEFqnPMC.png'], [14, 'Miramax', '/m6AHu84oZQxvq7n1rsvMNJIAsMu.png'], [10163, 'Working Title Films', '/16KWBMmfPX0aJzDExDrPxSLj0Pg.png'], [288, 'BBC Film', '/aW0IpM9d4Zjj978EqgDVSxXXhTj.png'], [6705, 'Film4 Productions', '/iNB1FCwT4XjO6wkN3PnpPnwr9GX.png'],
  [694, 'StudioCanal', '/5LEHONGkZBIoWvp1ygHOF8iyi1M.png'], [9, 'Gaumont', '/nda3dTUYdDrJ6rZqBpYvY865aDv.png'], [7981, 'Pathé', '/6Yv1gIAuGkHS5Vis4UjnqHhCPWV.png'], [94, 'ARTE France Cinéma', '/huC7HqorvUThGIrENrbcHmQVUA0.png'], [882, 'TOHO', '/fRSWWjquvzcHjACbtF53utZFIll.png'], [5542, 'Toei Animation', '/ayE4LIqoAWotavo7xdvYngwqGML.png'], [3464, 'Madhouse', '/9k0nr75nwnNeT2MHerf1OXJN0hj.png'], [2883, 'Aniplex', '/rDYExnBV61jGQnkhVVrPN4Yl7O1.png'], [86418, 'Studio Dragon', '/vzzqRwqTin3iAAMw2JlrmVPNnPa.png']]);
export const NETWORKS: Brand[] = b([[49, 'HBO', '/tuomPhY2UtuPTqqFnKMVHvSb724.png'], [4, 'BBC One', '/uJjcCg3O4DMEjM0xtno9OWFciRP.png'], [174, 'AMC', '/pmvRmATOCaDykE6JrVoeYxlFHw3.png'], [88, 'FX', '/aexGjtcs42DgRtZh7zOxayiry4J.png'], [2, 'ABC', '/2uy2ZWcplrSObIyt4x0Y9rkG6qO.png'], [6, 'NBC', '/cm111bsDVlYaC1foL0itvEI4yLG.png'], [16, 'CBS', '/wju8KhOUsR5y4bH9p3Jc50hhaLO.png'], [19, 'FOX', '/1DSpHrWyOORkL9N2QHX7Adt31mQ.png'], [67, 'Showtime', '/Allse9kbjiP6ExaQrnSpIhkurEi.png'], [71, 'The CW', '/hEpcdJ4O6eitG9ADSnDXNUrlovS.png'],
  [332, 'BBC Two', '/7HVPn1p2w1nC5oRKBehXVHpss7e.png'], [9, 'ITV1', '/oz9pjTHnBUmlju8OkaTymhKbh6C.png'], [26, 'Channel 4', '/7Ai64ZDaVbGDtm7f0QSZAKohjk4.png'], [80, 'Adult Swim', '/tHZPHOLc6iF27G34cAZGPsMtMSy.png'], [56, 'Cartoon Network', '/c5OC6oVCg6QP4eqzW6XIq17CQjI.png'], [54, 'Disney Channel', '/9AxUB1RdRnm0r5ki8Thb69Jo9Ma.png'], [13, 'Nickelodeon', '/i0e7qsKhCcB6EJy0qvjhnFB2lgp.png'], [14, 'PBS', '/4Fn4eQmEmJZ9YWjiIhZ6cF1QHAi.png'], [77, 'Syfy', '/iYfrkobwDhTOFJ4AXYPSLIEeaAT.png'], [30, 'USA Network', '/g1e0H0Ka97IG5SyInMXdJkHGKiH.png'],
  [866, 'tvN', '/4iJILrndsUAvriueBVHe8u0nVqo.png'], [885, 'JTBC', '/44I4aVlasm8Blb8WPGXTkMYuZJF.png'], [97, 'MBC', '/pOSCKaZhndUFYtxHXjQOV6xJi1s.png'], [156, 'SBS', '/uHQFPvRTlpgaIFQVN8eKWEnFOll.png'], [1, 'Fuji TV', '/4x4GsmRmSLLL0RVNKsoqAVH43tz.png'], [57, 'Nippon TV', '/uxaXSoT8K0S2NE5PWsBpHUl3GGU.png'], [160, 'TBS', '/lUACMATs6jcscXIrzNCQzbvNVN5.png'], [98, 'TV Tokyo', '/jnuO8pZNEBLEq5YaOP1f5OkmG91.png'], [487, 'Las Estrellas', '/5Cc4MKZWQKDRRHVGVDvnYhSf3UR.png'], [60, 'TV Globo', '/jJJDZcp2o0YTImhmHynN8wqe26S.png']]);
/** The countries offered, the reader's own first. */
export const COUNTRIES = ['US', 'GB', 'JP', 'KR', 'FR', 'DE', 'ES', 'IT', 'SA', 'EG', 'LB', 'AE', 'KW', 'SY', 'MA', 'TR', 'IR', 'IN', 'CN', 'HK', 'TW', 'TH', 'ID', 'CA', 'AU', 'IE', 'SE', 'DK', 'NO', 'FI', 'NL', 'BE', 'PL', 'RU', 'BR', 'MX', 'AR'];
export const countriesFor = (region: string): string[] => [...new Set([...(/^[A-Z]{2}$/.test(region) ? [region] : []), ...COUNTRIES])];
/** The years, the newest first, sixty years back. */
export const yearsFrom = (now = new Date().getFullYear(), n = 60): number[] => Array.from({ length: n }, (_, i) => now - i);
