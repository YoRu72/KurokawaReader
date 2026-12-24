// A stand-in of AniList's GraphQL for the profile tests (tests/aniprofile*.cjs): a local server on 127.0.0.1 that answers
// the app's queries with made-up users and titles, keeps what the app changes (follows, likes, posts, replies,
// favourites, entries) so a test can read it back, and can play a private or missing user, an ended sign-in (401) or a
// busy AniList (429). The page's requests to graphql.anilist.co are handed to it (page(): ctx.route) — nothing leaves the
// machine; every other outside address is refused.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const NOW = Math.floor(Date.now() / 1000);
// (The signed-in account's picture: a made-up 2×2 PNG, inline — no address to fetch.)
const AVATAR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNk+M/AwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==';
const TITLES = ['Harbor of Small Lights', 'Paper Lantern Express', 'The Ninth Platform', 'Salt Wind Diaries', 'Moss Garden Detectives', 'Clockwork Orchard', 'Blue Hour Radio', 'Kite Over Asagiri', 'Winter Mapmaker', 'Marble Fox Bakery', 'Glass Tide Academy', 'Lanterns at Low Tide', 'Signal from Hollow Bell', 'A Quiet Comet', 'Teacup Typhoon', 'Seven Bridges Home', 'Driftwood Orchestra', 'Copper Moth', 'Rainy Day Archive', 'Last Train to Hoshino', 'Sunflower Courier', 'Ivy Lighthouse', 'Snowglobe Detective', 'Paperback Dragons', 'Midnight Ferris Wheel', 'Ribbon Planet', 'Pebble Knight', 'Orbit Café', 'Tangerine Static', 'Velvet Lantern'];
const COLORS = ['#2e6b62', '#6b3a6e', '#2d4a74', '#4a3a78', '#356b4a', '#6b3a55', '#2f5e70', '#4d4a7a'];
const FORMATS = ['TV', 'TV', 'TV', 'MOVIE', 'OVA', 'ONA', 'TV', 'SPECIAL'];
const media = (i) => ({ id: 5000 + i, idMal: 8000 + i, type: 'ANIME', title: { userPreferred: TITLES[i % TITLES.length], romaji: TITLES[i % TITLES.length], english: TITLES[i % TITLES.length], native: null }, synonyms: [], coverImage: { large: null, medium: null, extraLarge: null, color: COLORS[i % COLORS.length] }, bannerImage: null, format: FORMATS[i % FORMATS.length], status: 'FINISHED', episodes: [12, 13, 24, 1, 2, 11, 26, 1][i % 8], duration: 24, season: 'FALL', seasonYear: 2015 + (i % 11), startDate: { year: 2026, month: 1, day: 1 }, endDate: null, genres: ['Drama'], averageScore: 70 + (i % 20), popularity: 1000 - i, isAdult: false, siteUrl: `https://anilist.co/anime/${5000 + i}`, nextAiringEpisode: null, mediaListEntry: null, description: 'A made-up show.', studios: { nodes: [] }, trailer: null, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, isFavourite: false });
// (A made-up picture, inline: a two-colour SVG — no address to fetch. The second studio's is light, to check the shade.)
const pic = (a, b) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><circle cx="470" cy="120" r="70" fill="#fff" opacity=".7"/></svg>`);
const STATUSES = ['CURRENT', 'PLANNING', 'COMPLETED', 'PAUSED', 'DROPPED', 'REPEATING'];
const USERS = {
  9001: { id: 9001, name: 'kiriko_ame', about: 'Slow watcher. Quiet science fiction, small towns and anything with trains.\nScores are strict — a 7 is a good show.\n\nThird line of the bio so that it has to fold behind Show more on a phone.', donatorTier: 1, donatorBadge: 'Donator', isFollowing: false, isFollower: false, scoreFormat: 'POINT_10_DECIMAL', count: 214, seed: 0 },
  9002: { id: 9002, name: 'tama_river', about: 'Seasonal watcher since 2014. I keep a paper diary of every finale.', donatorTier: 0, isFollowing: false, isFollower: true, scoreFormat: 'POINT_100', count: 168, seed: 3 },
  9003: { id: 9003, name: 'hoshi_note', about: '', donatorTier: 0, isFollowing: true, isFollower: true, scoreFormat: 'POINT_10', count: 97, seed: 5 },
  9004: { id: 9004, name: 'shy_owl', private: true, count: 0, seed: 0 },
  9005: { id: 9005, name: 'orbit_cat', about: 'Mecha and more mecha.', donatorTier: 0, isFollowing: true, isFollower: false, scoreFormat: 'POINT_5', count: 344, seed: 7 },
  9006: { id: 9006, name: 'رنا_تكتب', about: 'أكتب عن كل حلقة أنهيها.', donatorTier: 0, isFollowing: false, isFollower: true, scoreFormat: 'POINT_10', count: 52, seed: 9 },
};
function entriesOf(u) {
  const out = []; const n = u.id === 9001 ? 26 : 18;
  for (let k = 0; k < n; k++) {
    const i = (k + u.seed) % TITLES.length; const m = media(i); const st = STATUSES[k % 6 === 5 ? 5 : k % 5];
    const eps = m.episodes; const progress = st === 'COMPLETED' ? eps : st === 'PLANNING' ? 0 : Math.max(1, Math.min(eps - 1, (k * 3) % (eps || 12)));
    const score10 = st === 'PLANNING' ? 0 : Math.max(1, Math.min(10, [9, 8, 7.5, 8.5, 6.5, 7, 9.5, 6, 8, 5.5][i % 10] + (u.id === 9001 ? 0 : [0, 0.5, -1, 1, -0.5][k % 5])));
    out.push({ id: u.id * 100 + k, mediaId: m.id, status: st, score10, progress, repeat: k % 7 === 0 ? 1 : 0, private: false, hiddenFromStatusLists: false, notes: k === 0 ? 'The station episode again. Still the best one.' : null, updatedAt: NOW - k * 9000, startedAt: st === 'PLANNING' ? { year: null, month: null, day: null } : { year: 2026, month: 1 + (k % 11), day: 1 + (k % 27) }, completedAt: st === 'COMPLETED' ? { year: 2026, month: 2 + (k % 10), day: 3 + (k % 25) } : { year: null, month: null, day: null }, custom: k % 4 === 0 && u.id === 9001 ? ['Train shows'] : [], media: m });
  }
  return out;
}
const fmtScore = (s10, f) => (!s10 ? 0 : f === 'POINT_100' ? Math.round(s10 * 10) : f === 'POINT_10_DECIMAL' ? s10 : f === 'POINT_5' ? Math.max(1, Math.round(s10 / 2)) : f === 'POINT_3' ? (s10 >= 7.5 ? 3 : s10 >= 5 ? 2 : 1) : Math.round(s10));
const mini = (u) => ({ id: u.id, name: u.name, avatar: { medium: null } });

function makeState() {
  const S = { log: [], mutations: [], mode: 'ok', ra: 2, delay: 0, unread: 3, follows: {}, likes: {}, favs: {}, posts: [], replies: [], lists: {}, deleted: new Set(), saved: [], order: [] };
  for (const u of Object.values(USERS)) if (!u.private) S.lists[u.id] = entriesOf(u);
  S.acts = [];
  const add = (id, u, kind, i, extra) => S.acts.push({ id, user: u, kind, createdAt: NOW - (id % 1000) * 3600, likeCount: (id * 7) % 23, isLiked: id % 3 === 0, mediaI: i, ...extra });
  add(7001, 9001, 'list', 0, { status: 'watched episode', progress: '5' });
  add(7002, 9001, 'text', 0, { text: 'Finished __Clockwork Orchard__ last night. ~!The last two episodes are the best thing I have seen this year.!~ Still thinking about it.', replies: [{ id: 8801, user: 9002, text: 'Agreed, the greenhouse scene!', createdAt: NOW - 7000, likeCount: 2 }] });
  add(7003, 9001, 'list', 1, { status: 'completed', progress: null });
  add(7004, 9001, 'list', 2, { status: 'plans to watch', progress: null });
  add(7005, 9002, 'list', 3, { status: 'watched episode', progress: '7' });
  add(7006, 9003, 'text', 0, { text: 'Is anyone else watching Teacup Typhoon this season?' });
  add(7007, 9005, 'list', 4, { status: 'dropped', progress: null });
  return S;
}
const pick = (q) => q.replace(/\s+/g, ' ');
function userObj(S, u, viewer) {
  const L = S.lists[u.id] || []; const f = u.scoreFormat;
  const genres = [['Slice of Life', 62], ['Sci-Fi', 44], ['Drama', 40], ['Comedy', 33], ['Mystery', 18], ['Romance', 12], ['Adventure', 9]].map(([g, c], i) => ({ genre: g, count: c, meanScore: 78 - i * 3, minutesWatched: c * 280 }));
  return {
    id: u.id, name: u.name, about: u.about, avatar: { large: null }, bannerImage: null, siteUrl: `https://anilist.co/user/${encodeURIComponent(u.name)}`, donatorTier: u.donatorTier, donatorBadge: u.donatorBadge || 'Donator',
    isFollowing: S.follows[u.id] ?? u.isFollowing, isFollower: u.isFollower,
    mediaListOptions: { scoreFormat: f, animeList: { customLists: u.id === 9001 ? ['Train shows'] : [] } },
    statistics: { anime: { count: u.count, meanScore: 74.6, standardDeviation: 13.8, minutesWatched: 141700 + u.id, episodesWatched: 6208 - u.seed * 300, genres,
      formats: [['TV', 130], ['MOVIE', 36], ['OVA', 19], ['ONA', 17], ['SPECIAL', 9]].map(([format, count]) => ({ format, count })),
      scores: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((s, i) => ({ score: s, count: [1, 1, 2, 4, 9, 18, 40, 46, 30, 9][i] })),
      statuses: STATUSES.map((s, i) => ({ status: s, count: [8, 46, 140, 12, 9, 2][i] })),
      releaseYears: Array.from({ length: 16 }, (_, i) => ({ releaseYear: 2026 - i, count: Math.round(14 + 10 * Math.sin(i / 2)) })) } },
    favourites: {
      anime: { nodes: [0, 5, 2, 9, 4, 11, 13].map((i) => ({ ...media(i), isFavourite: true })).filter((m) => S.favs[`anime${m.id}`] !== false) },
      characters: { nodes: ['Mio Arakawa', 'Ren Tsukishiro', 'Captain Oda', 'Yuzu', 'Haru Minase', 'Tsubame'].map((n, i) => ({ id: 300 + i, name: { userPreferred: n }, image: { large: null } })).filter((c) => S.favs[`character${c.id}`] !== false) },
      staff: { nodes: [['Aki Nomura', 'Director'], ['Sae Kirishima', 'Composer'], ['Jun Hayashi', 'Character Designer'], ['Mei Onodera', 'Script']].map(([n, r], i) => ({ id: 400 + i, name: { userPreferred: n }, image: { large: null }, primaryOccupations: [r] })) },
      // (A studio's picture is its best known show's banner or cover, asked in the same query; the third has none — its name on a plain surface.)
      studios: { nodes: [{ id: 500, name: 'Studio Kawase', media: { nodes: [{ bannerImage: pic('#2d4a74', '#6b3a6e'), coverImage: { large: null, color: '#2d4a74' } }] } }, { id: 501, name: 'Blue Heron Works Animation Company of the Northern Coast', media: { nodes: [{ bannerImage: null, coverImage: { large: pic('#e8eef4', '#9fb8cc'), color: '#9fb8cc' } }] } }, { id: 502, name: 'Atelier Nine', media: { nodes: [] } }] },
    },
  };
}
function actObj(S, a) {
  const u = USERS[a.user]; const base = { id: a.id, createdAt: a.createdAt, likeCount: a.likeCount + ((S.likes[a.id] ?? a.isLiked) && !a.isLiked ? 1 : 0), replyCount: (a.replies || []).length + S.replies.filter((r) => r.activityId === a.id).length, isLiked: S.likes[a.id] ?? a.isLiked, siteUrl: `https://anilist.co/activity/${a.id}`, user: mini(u),
    replies: [...(a.replies || []).map((r) => ({ id: r.id, text: r.text, createdAt: r.createdAt, likeCount: r.likeCount, isLiked: false, user: mini(USERS[r.user]) })), ...S.replies.filter((r) => r.activityId === a.id).map((r) => ({ id: r.id, text: r.text, createdAt: NOW, likeCount: 0, isLiked: false, user: mini(USERS[9001]) }))] };
  return a.kind === 'list' ? { __typename: 'ListActivity', ...base, status: a.status, progress: a.progress, media: media(a.mediaI) } : { __typename: 'TextActivity', ...base, text: a.text };
}
function answer(S, body, auth) {
  const q = pick(body.query || ''); const v = body.variables || {}; const mut = /^\s*mutation/.test(q);
  S.log.push({ q: q.slice(0, 80), v, mut, auth: !!auth });
  if (S.mode === '401' && auth) return { status: 401, body: { errors: [{ message: 'Invalid token', status: 400 }], data: null } };
  if (S.mode === '429') return { status: 429, headers: { 'retry-after': String(S.ra) }, body: { errors: [{ message: 'Too Many Requests.', status: 429 }], data: null } };
  if (S.mode === 'down') return { down: true };
  const me = USERS[9001];
  if (mut) {
    S.mutations.push({ q: q.slice(0, 60), v });
    if (/ToggleFollow/.test(q)) { const u = USERS[v.id]; S.follows[v.id] = !(S.follows[v.id] ?? u.isFollowing); return { data: { ToggleFollow: { id: v.id, isFollowing: S.follows[v.id] } } }; }
    if (/ToggleLikeV2/.test(q)) { const a = S.acts.find((x) => x.id === v.id); S.likes[v.id] = !(S.likes[v.id] ?? a?.isLiked ?? false); return { data: { ToggleLikeV2: { __typename: 'TextActivity' } } }; }
    if (/SaveTextActivity/.test(q)) { const id = 7100 + S.posts.length; S.posts.push({ id, text: v.text }); S.acts.unshift({ id, user: 9001, kind: 'text', createdAt: NOW, likeCount: 0, isLiked: false, text: v.text }); return { data: { SaveTextActivity: { id } } }; }
    if (/SaveActivityReply/.test(q)) { const id = 8900 + S.replies.length; S.replies.push({ id, activityId: v.id, text: v.text }); return { data: { SaveActivityReply: { id } } }; }
    if (/ToggleFavourite/.test(q)) { const k = Object.keys(v).length ? (/animeId/.test(q) ? 'anime' : /characterId/.test(q) ? 'character' : /staffId/.test(q) ? 'staff' : 'studio') : ''; S.favs[`${k}${v.id}`] = S.favs[`${k}${v.id}`] === false; return { data: { ToggleFavourite: { anime: { pageInfo: { total: 1 } } } } }; }
    if (/UpdateFavouriteOrder/.test(q)) { S.order.push(v); return { data: { UpdateFavouriteOrder: { anime: { pageInfo: { total: 1 } } } } }; }
    if (/DeleteMediaListEntry/.test(q)) { S.deleted.add(v.id); S.lists[9001] = S.lists[9001].filter((e) => e.id !== v.id); return { data: { DeleteMediaListEntry: { deleted: true } } }; }
    if (/SaveMediaListEntry/.test(q)) {
      S.saved.push(v); const L = S.lists[9001]; let e = L.find((x) => x.mediaId === v.mediaId);
      if (!e) { const i = v.mediaId - 5000; e = { id: 900100 + i, mediaId: v.mediaId, status: 'PLANNING', score10: 0, progress: 0, repeat: 0, private: false, hiddenFromStatusLists: false, notes: null, updatedAt: NOW, startedAt: {}, completedAt: {}, custom: [], media: media(i) }; L.unshift(e); }
      Object.assign(e, { status: v.status ?? e.status, progress: v.progress ?? e.progress, score10: v.score !== undefined ? v.score : e.score10, updatedAt: NOW });
      for (const k of ['repeat', 'notes', 'private']) if (v[k] !== undefined) e[k] = v[k]; if (v.hidden !== undefined) e.hiddenFromStatusLists = v.hidden;
      if (v.startedAt !== undefined) e.startedAt = v.startedAt || {}; if (v.completedAt !== undefined) e.completedAt = v.completedAt || {};
      return { data: { SaveMediaListEntry: { id: e.id, status: e.status, progress: e.progress, score: e.score10, startedAt: e.startedAt, completedAt: e.completedAt } } };
    }
    return { data: {} };
  }
  if (/^query \{ Viewer \{ id name/.test(q)) return { data: { Viewer: { id: me.id, name: me.name, avatar: { medium: AVATAR }, mediaListOptions: { scoreFormat: me.scoreFormat } } } };
  if (/^query \{ Viewer \{ unreadNotificationCount \} \}$/.test(q)) return { data: { Viewer: { unreadNotificationCount: S.unread } } };
  if (/User\(name: \$name, id: \$id\)/.test(q)) {
    const u = v.id ? USERS[v.id] : Object.values(USERS).find((x) => x.name.toLowerCase() === String(v.name).toLowerCase());
    if (!u) return { status: 404, body: { errors: [{ message: 'Not Found.', status: 404 }], data: { User: null } } };
    if (u.private) return { status: 404, body: { errors: [{ message: 'Private User', status: 404 }], data: { User: null } } };
    return { data: { User: userObj(S, u) } };
  }
  if (/User\(id: \$id\) \{ isFollowing/.test(q)) { const u = USERS[v.id]; return { data: { User: { isFollowing: S.follows[v.id] ?? u.isFollowing } } }; }
  if (/Activity\(id: \$id\)/.test(q)) { const a = S.acts.find((x) => x.id === v.id); return { data: { Activity: { isLiked: S.likes[v.id] ?? a?.isLiked ?? false } } }; }
  if (/ActivityReply\(id/.test(q)) return { data: { ActivityReply: { isLiked: false } } };
  if (/\{ (Media|Character|Staff|Studio)\(id: \$id(, type: ANIME)?\) \{ isFavourite/.test(q)) { const k = /Media\(/.test(q) ? 'anime' : /Character/.test(q) ? 'character' : /Staff/.test(q) ? 'staff' : 'studio'; return { data: { X: { isFavourite: S.favs[`${k}${v.id}`] !== false } } }; }
  if (/MediaListCollection\(userId: \$id, type: ANIME\) \{ lists \{ name isCustomList/.test(q)) {
    const L = S.lists[v.id] || []; const f = v.fmt || 'POINT_10';
    const ent = (e) => ({ id: e.id, status: e.status, score: fmtScore(e.score10, f), progress: e.progress, repeat: e.repeat, private: e.private, hiddenFromStatusLists: e.hiddenFromStatusLists, notes: e.notes, updatedAt: e.updatedAt, customLists: e.custom.map((name) => ({ name, enabled: true })), startedAt: e.startedAt, completedAt: e.completedAt, media: e.media });
    const lists = STATUSES.map((s) => ({ name: s, isCustomList: false, status: s, entries: L.filter((e) => e.status === s && !e.hiddenFromStatusLists).map(ent) })).filter((l) => l.entries.length);
    const custom = [...new Set(L.flatMap((e) => e.custom))].map((name) => ({ name, isCustomList: true, status: null, entries: L.filter((e) => e.custom.includes(name)).map(ent) }));
    return { data: { MediaListCollection: { lists: [...lists, ...custom] } } };
  }
  if (/MediaListCollection/.test(q)) { const L = S.lists[9001]; return { data: { MediaListCollection: { lists: [{ entries: L.filter((e) => (v.status || ['CURRENT']).includes(e.status)).map((e) => ({ id: e.id, status: e.status, progress: e.progress, score: e.score10, startedAt: e.startedAt, completedAt: e.completedAt, media: e.media })) }] } } }; }
  if (/activities\(userId: \$id/.test(q)) {
    let A = S.acts; if (v.id) A = A.filter((a) => a.user === v.id); else if (v.following) A = A.filter((a) => [9003, 9005].includes(a.user) || (S.follows[a.user] ?? USERS[a.user].isFollowing));
    // (`actPages`: how many pages the feed has; a later page is one post naming it.)
    const page = v.page || 1; const later = page > 1 && page <= (S.actPages || 1) ? [{ id: 7900 + page, user: 9002, kind: 'text', createdAt: NOW - 9e6, likeCount: 0, isLiked: false, text: `A post of page ${page}` }] : [];
    return { data: { Page: { pageInfo: { hasNextPage: page < (S.actPages || 1) }, activities: (page === 1 ? A : later).map((a) => actObj(S, a)) } } };
  }
  if (/following\(userId: \$id/.test(q)) {
    const soc = (u) => ({ ...mini(u), isFollowing: S.follows[u.id] ?? u.isFollowing, isFollower: u.isFollower, statistics: { anime: { count: u.count } } });
    const others = Object.values(USERS).filter((u) => u.id !== v.id && !u.private);
    const fing = others.filter((u) => S.follows[u.id] ?? u.isFollowing); const fers = others.filter((u) => u.isFollower);
    return { data: { a: { pageInfo: { total: fing.length }, following: fing.map(soc) }, b: { pageInfo: { total: fers.length }, followers: fers.map(soc) } } };
  }
  if (/users\(search: \$q/.test(q)) { const s = String(v.q || '').toLowerCase(); return { data: { Page: { users: Object.values(USERS).filter((u) => u.name.toLowerCase().includes(s)).map((u) => ({ ...mini(u), isFollowing: !!u.isFollowing, isFollower: !!u.isFollower, statistics: { anime: { count: u.count } } })) } } }; }
  if (/notifications\(type_in/.test(q)) {
    const t = (h) => NOW - h * 3600; const un = S.unread; if (v.reset) S.unread = 0;
    const items = [{ id: 1, type: 'AIRING', createdAt: t(2), episode: 7, media: media(6) }, { id: 2, type: 'FOLLOWING', createdAt: t(5), user: mini(USERS[9005]) }, { id: 3, type: 'ACTIVITY_REPLY', createdAt: t(6), user: mini(USERS[9002]), activityId: 7002 },
      { id: 4, type: 'ACTIVITY_LIKE', createdAt: t(26), user: mini(USERS[9003]), activityId: 7002 }, { id: 5, type: 'ACTIVITY_MENTION', createdAt: t(72), user: mini(USERS[9006]), activityId: 7006 }, { id: 6, type: 'RELATED_MEDIA_ADDITION', createdAt: t(170), media: media(14) },
      { id: 7, type: 'RELATED_MEDIA_ADDITION', createdAt: t(200), media: { ...media(15), type: 'MANGA' } }];
    return { data: { Viewer: { unreadNotificationCount: un }, Page: { notifications: items } } };
  }
  if (/reviews\(userId: \$id/.test(q)) return { data: { Page: { reviews: [{ id: 61, summary: 'A slow, warm show about a night ferry and the people on it.', score: 85, rating: 12, ratingAmount: 14, createdAt: NOW - 86400 * 30, siteUrl: 'https://anilist.co/review/61', media: media(1) }, { id: 62, summary: 'Gorgeous, but the second half loses the thread.', score: 64, rating: 3, ratingAmount: 9, createdAt: NOW - 86400 * 90, siteUrl: 'https://anilist.co/review/62', media: media(5) }] } } };
  // (The Anime tab's own screens, for the shots behind the avatar.)
  if (/trending: Page/.test(q)) { const m = Array.from({ length: 12 }, (_, i) => media(i)); return { data: { trending: { media: m }, airing: { media: m }, season: { media: m }, top: { media: m }, movies: { media: m } } } };
  if (/Media\(id: \$id, type: ANIME\) \{ id idMal/.test(q)) return { data: { Media: media(Math.max(0, (v.id || 5000) - 5000)) } };
  if (/id_in: \$ids/.test(q)) return { data: { Page: { media: (v.ids || []).map((id) => media(id - 5000)) } } };
  if (/GenreCollection/.test(q)) return { data: { GenreCollection: ['Drama'], MediaTagCollection: [] } };
  if (/Page\(perPage: 1\)/.test(q)) { const o = {}; for (const m of q.matchAll(/(\w+): Page\(perPage: 1\)/g)) o[m[1]] = { media: [] }; return { data: o }; }
  return { data: { Page: { pageInfo: { hasNextPage: false }, media: [], airingSchedules: [] }, p1: { pageInfo: { hasNextPage: false }, airingSchedules: [] }, p2: null, p3: null } };
}
/** The stand-in server; `state` is what the app changed (and how AniList behaves: state.mode ok / 401 / 429 / down). */
function start() {
  const state = makeState();
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', async () => {
      let body = {}; try { body = JSON.parse(b || '{}'); } catch { /* none */ }
      if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
      const a = answer(state, body, req.headers.authorization);
      if (a.down) { req.socket.destroy(); return; }
      res.writeHead(a.status || 200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after, x-ratelimit-limit', 'x-ratelimit-limit': '90', ...(a.headers || {}) });
      res.end(JSON.stringify(a.body || { data: a.data }));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ state, port: srv.address().port, close: () => srv.close() })));
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
/** The built app on loopback. */
function serveDist(dist) {
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(dist, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
  return new Promise((r) => web.listen(0, '127.0.0.1', () => r({ base: `http://127.0.0.1:${web.address().port}/`, close: () => web.close() })));
}
/** A page of the app whose AniList is the stand-in. o: { lang, pc, w, linked, expired, theme } */
async function page(br, mock, base, o = {}) {
  const ctx = await br.newContext(o.pc ? { viewport: { width: o.w || 1280, height: o.h || 720 }, deviceScaleFactor: o.dsf || 1 } : { viewport: { width: o.w || 412, height: o.h || 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: o.dsf || 1 });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    if (u.host !== 'graphql.anilist.co') return r.abort('blockedbyclient').catch(() => undefined);
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } }).catch(() => undefined);
    try {
      const res = await fetch(`http://127.0.0.1:${mock.port}/`, { method: 'POST', headers: { 'content-type': 'application/json', ...(r.request().headers().authorization ? { authorization: 'Bearer x' } : {}) }, body: r.request().postData() || '{}' });
      const hs = {}; res.headers.forEach((v, k) => { hs[k] = v; }); return r.fulfill({ status: res.status, headers: hs, body: await res.text() }).catch(() => undefined);
    } catch { return r.abort('connectionreset').catch(() => undefined); }
  });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(([lang, linked, expired, theme]) => {
    if (sessionStorage.getItem('kt.test.init')) return; sessionStorage.setItem('kt.test.init', '1');
    localStorage.clear();
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime'], settingsLayout: 'list', uiMode: theme || 'dark' }));
    const u = JSON.stringify({ id: 9001, name: 'kiriko_ame', scoreFormat: 'POINT_10_DECIMAL' });
    if (linked) { localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', u); }
    if (expired) localStorage.setItem('kt.anilist.expired', u);
  }, [o.lang || 'en', o.linked !== false && !o.expired, !!o.expired, o.theme]);
  return { ctx, p };
}
module.exports = { start, serveDist, page, USERS, TITLES, NOW };
