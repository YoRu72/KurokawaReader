// AniList profiles (anime only): a user's page, list, favourites, statistics, activity, followers, reviews and the
// viewer's notifications — every request through the app's one AniList queue (anilist.ts gql), each answer kept
// (anime/listCache.ts, under «alp:…», let go when another account signs in) so a screen paints the kept copy at once.
// What the user changes — follows, likes, replies, posts, favourites and their order, a list entry deleted — is sent
// now, or kept here and sent once AniList can be reached again (as list entries are: anilist.ts saveOrQueue). A toggle
// is kept as the state wanted, read anew before it is sent, so a change is never undone by being sent twice.
import * as al from '../anilist';

export type ScoreFormat = al.ScoreFormat;
export interface Img { id: number; name: string; image?: string; color?: string; role?: string }
export interface Stats {
  count: number; episodes: number; minutes: number; mean: number; sd: number;
  genres: { genre: string; count: number; mean: number; minutes: number }[];
  formats: { format: string; count: number }[];
  scores: { score: number; count: number }[];
  statuses: { status: string; count: number }[];
  years: { year: number; count: number }[];
}
export interface Favs { anime: Img[]; characters: Img[]; staff: Img[]; studios: Img[] }
export interface PUser {
  id: number; name: string; about: string; avatar?: string; banner?: string; url: string; donator: boolean; badge?: string;
  isFollowing: boolean; isFollower: boolean; scoreFormat: ScoreFormat; customLists: string[]; stats: Stats; favs: Favs;
}
export interface PMedia { id: number; title: string; cover?: string; color?: string; episodes?: number | null; format?: string; year?: number; url: string }
export interface PEntry {
  id: number; status: al.AlStatus; score: number; progress: number; repeat: number; private: boolean; hidden: boolean; notes: string;
  updatedAt: number; started?: al.AlDate; completed?: al.AlDate; custom: string[]; media: PMedia;
}
export interface PList { name: string; custom: boolean; status?: al.AlStatus; ids: number[] }
export interface PLists { lists: PList[]; entries: Record<string, PEntry> }
export interface PMini { id: number; name: string; avatar?: string }
export interface PReply { id: number; text: string; createdAt: number; likes: number; liked: boolean; user: PMini }
export interface PActivity {
  id: number; kind: 'list' | 'text'; createdAt: number; likes: number; liked: boolean; replyCount: number; replies: PReply[]; user: PMini; url?: string;
  status?: string; progress?: string | null; media?: PMedia; text?: string;
}
export interface PSocialUser extends PMini { count: number; isFollowing: boolean; isFollower: boolean }
export interface PSocial { following: PSocialUser[]; followers: PSocialUser[]; nFollowing: number; nFollowers: number }
export interface PNotif { id: number; type: string; createdAt: number; episode?: number; media?: PMedia; user?: PMini; context?: string; activityId?: number }
export interface PNotifs { unread: number; items: PNotif[] }
export interface PReview { id: number; summary: string; score: number; rating: number; ratingAmount: number; createdAt: number; url: string; media: PMedia }

/** An error AniList gave for a user who hides the profile, or who is not there. */
export function missingKind(e: unknown): 'private' | 'missing' | null {
  const m = String((e as Error)?.message ?? '');
  if (/private/i.test(m)) return 'private';
  if (/not found|404/i.test(m) && !al.isLater(e)) return 'missing';
  return null;
}

/** The viewer's score format (POINT_10_DECIMAL when nobody is signed in). */
export const myFormat = (): ScoreFormat => al.user()?.scoreFormat ?? 'POINT_10_DECIMAL';
/** A score as the format writes it: 100 → «87», 10.0 → «8.5», 5 → «★★★★☆», 3 → a face. 0 → «—». */
export function fmtScore(s: number, f: ScoreFormat = myFormat()): string {
  if (!s) return '—';
  switch (f) {
    case 'POINT_10_DECIMAL': return s.toFixed(1);
    case 'POINT_5': return '★'.repeat(Math.round(s)) + '☆'.repeat(Math.max(0, 5 - Math.round(s)));
    case 'POINT_3': return s >= 3 ? '🙂' : s >= 2 ? '😐' : '🙁';
    default: return String(Math.round(s));
  }
}
/** The out-of part beside a score («/ 10»), none for stars and faces. */
export const outOf = (f: ScoreFormat = myFormat()): string => (f === 'POINT_5' || f === 'POINT_3' ? '' : f === 'POINT_100' ? '100' : '10');
/** A mean on AniList's 0-100 scale in the user's format. */
export const mean100 = (m: number, f: ScoreFormat = myFormat()): string => (!m ? '—' : f === 'POINT_100' ? String(Math.round(m)) : f === 'POINT_5' ? (m / 20).toFixed(1) : f === 'POINT_3' ? (m / 33.4).toFixed(1) : (m / 10).toFixed(1));

/** AniList's «about» (markdown and HTML) as plain text. */
export function plain(s?: string | null): string {
  return String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/~!|!~/g, '').replace(/~~~/g, '')
    .replace(/(img|image|youtube|webm)\d*%?\(([^)]*)\)/gi, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '').replace(/^>\s?/gm, '').replace(/(\*\*|__|~~)(\S[\s\S]*?\S|\S)\1/g, '$2')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
/** A post's text cut into plain parts and spoilers (AniList's ~! … !~). */
export function spoilerParts(s: string): { text: string; spoiler: boolean }[] {
  const out: { text: string; spoiler: boolean }[] = []; const re = /~!([\s\S]*?)!~/g; let at = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { if (m.index > at) out.push({ text: plain(s.slice(at, m.index)), spoiler: false }); out.push({ text: plain(m[1]), spoiler: true }); at = m.index + m[0].length; }
  if (at < s.length) out.push({ text: plain(s.slice(at)), spoiler: false });
  return out.filter((p) => p.text);
}

/* ---------------------------------------------------------------- reading */
type RawMedia = { id: number; title?: { userPreferred?: string; romaji?: string; english?: string }; coverImage?: { large?: string; medium?: string; color?: string }; episodes?: number | null; format?: string; seasonYear?: number; siteUrl?: string; type?: string };
const toMedia = (m: RawMedia): PMedia => ({ id: m.id, title: m.title?.userPreferred || m.title?.english || m.title?.romaji || '', cover: m.coverImage?.large ?? m.coverImage?.medium, color: al.calmTint(m.coverImage?.color), episodes: m.episodes, format: m.format, year: m.seasonYear, url: m.siteUrl ?? `https://anilist.co/anime/${m.id}` });
const MEDIA = 'id type title { userPreferred romaji english } coverImage { large medium color } episodes format seasonYear siteUrl';
const MINI = 'id name avatar { medium }';
const toMini = (u?: { id: number; name: string; avatar?: { medium?: string } } | null): PMini => ({ id: u?.id ?? 0, name: u?.name ?? '', avatar: u?.avatar?.medium });

const USER_Q = `query ($name: String, $id: Int) { User(name: $name, id: $id) { id name about(asHtml: false) avatar { large } bannerImage siteUrl donatorTier donatorBadge isFollowing isFollower
  mediaListOptions { scoreFormat animeList { customLists } }
  statistics { anime { count meanScore standardDeviation minutesWatched episodesWatched
    genres(sort: COUNT_DESC) { genre count meanScore minutesWatched } formats(sort: COUNT_DESC) { format count }
    scores(sort: MEAN_SCORE) { score count } statuses { status count } releaseYears(sort: ID_DESC) { releaseYear count } } }
  favourites { anime(perPage: 25) { nodes { ${MEDIA} } } characters(perPage: 25) { nodes { id name { userPreferred } image { large } } }
    staff(perPage: 25) { nodes { id name { userPreferred } image { large } primaryOccupations } } studios(perPage: 25) { nodes { id name media(sort: [POPULARITY_DESC], isMain: true, perPage: 1) { nodes { bannerImage coverImage { large color } } } } } } } }`;
type RawUser = { id: number; name: string; about?: string; avatar?: { large?: string }; bannerImage?: string; siteUrl?: string; donatorTier?: number; donatorBadge?: string; isFollowing?: boolean; isFollower?: boolean;
  mediaListOptions?: { scoreFormat?: ScoreFormat; animeList?: { customLists?: string[] } };
  statistics?: { anime?: { count: number; meanScore: number; standardDeviation: number; minutesWatched: number; episodesWatched: number; genres?: { genre: string; count: number; meanScore: number; minutesWatched: number }[]; formats?: { format: string; count: number }[]; scores?: { score: number; count: number }[]; statuses?: { status: string; count: number }[]; releaseYears?: { releaseYear: number; count: number }[] } };
  favourites?: { anime?: { nodes: RawMedia[] }; characters?: { nodes: { id: number; name?: { userPreferred?: string }; image?: { large?: string } }[] }; staff?: { nodes: { id: number; name?: { userPreferred?: string }; image?: { large?: string }; primaryOccupations?: string[] }[] }; studios?: { nodes: { id: number; name: string; media?: { nodes?: ({ bannerImage?: string | null; coverImage?: { large?: string; color?: string } } | null)[] } }[] } } };
function toUser(u: RawUser): PUser {
  const S = u.statistics?.anime; const F = u.favourites ?? {};
  return {
    id: u.id, name: u.name, about: u.about ?? '', avatar: u.avatar?.large, banner: u.bannerImage ?? undefined, url: u.siteUrl ?? `https://anilist.co/user/${u.name}`,
    donator: (u.donatorTier ?? 0) > 0, badge: u.donatorBadge || undefined, isFollowing: !!u.isFollowing, isFollower: !!u.isFollower,
    scoreFormat: u.mediaListOptions?.scoreFormat ?? 'POINT_10', customLists: u.mediaListOptions?.animeList?.customLists ?? [],
    stats: { count: S?.count ?? 0, episodes: S?.episodesWatched ?? 0, minutes: S?.minutesWatched ?? 0, mean: S?.meanScore ?? 0, sd: S?.standardDeviation ?? 0,
      genres: (S?.genres ?? []).map((g) => ({ genre: g.genre, count: g.count, mean: g.meanScore, minutes: g.minutesWatched })),
      formats: S?.formats ?? [], scores: S?.scores ?? [], statuses: S?.statuses ?? [], years: (S?.releaseYears ?? []).map((y) => ({ year: y.releaseYear, count: y.count })) },
    favs: {
      anime: (F.anime?.nodes ?? []).filter((m) => m && (!m.type || m.type === 'ANIME')).map((m) => { const x = toMedia(m); return { id: x.id, name: x.title, image: x.cover, color: x.color }; }),
      characters: (F.characters?.nodes ?? []).filter(Boolean).map((c) => ({ id: c.id, name: c.name?.userPreferred ?? '', image: c.image?.large })),
      staff: (F.staff?.nodes ?? []).filter(Boolean).map((c) => ({ id: c.id, name: c.name?.userPreferred ?? '', image: c.image?.large, role: c.primaryOccupations?.[0] })),
      // (A studio has no picture of its own: its best known show's banner — or cover —, as on the studio's page.)
      studios: (F.studios?.nodes ?? []).filter(Boolean).map((s) => { const m = s.media?.nodes?.[0]; return { id: s.id, name: s.name, image: m?.bannerImage || m?.coverImage?.large || undefined, color: al.calmTint(m?.coverImage?.color) }; }),
    },
  };
}
/** Whose page: a name, or empty for the viewer's own. */
export const isMe = (name?: string): boolean => { const u = al.user(); return !name || (!!u && u.name.toLowerCase() === name.toLowerCase()); };
export const userKey = (name?: string): string => `alp:u:${isMe(name) ? 'me' : name!.toLowerCase()}`;
export async function userProfile(name: string | undefined, net?: al.Net): Promise<PUser> {
  const me = isMe(name); const id = me ? al.user()?.id : undefined;
  if (me && !id) throw Object.assign(new Error('signed out'), { kind: 'auth' });
  const d = await al.gql<{ User: RawUser | null }>(USER_Q, me ? { id } : { name }, true, false, net);
  if (!d.User) throw new Error('Not Found.');
  return toUser(d.User);
}

const LIST_Q = `query ($id: Int, $fmt: ScoreFormat) { MediaListCollection(userId: $id, type: ANIME) { lists { name isCustomList status entries {
  id status score(format: $fmt) progress repeat private hiddenFromStatusLists notes updatedAt customLists(asArray: true)
  startedAt { year month day } completedAt { year month day } media { ${MEDIA} } } } } }`;
type RawEntry = { id: number; status: al.AlStatus; score: number; progress: number; repeat?: number; private?: boolean; hiddenFromStatusLists?: boolean; notes?: string | null; updatedAt?: number; customLists?: { name: string; enabled: boolean }[] | null; startedAt?: al.AlDate; completedAt?: al.AlDate; media: RawMedia };
export const listKey = (userId: number): string => `alp:l:${userId}`;
export async function userList(userId: number, net?: al.Net): Promise<PLists> {
  const d = await al.gql<{ MediaListCollection: { lists: { name: string; isCustomList: boolean; status?: al.AlStatus; entries: RawEntry[] }[] } | null }>(LIST_Q, { id: userId, fmt: myFormat() }, true, false, net);
  const entries: Record<string, PEntry> = {}; const lists: PList[] = [];
  for (const l of d.MediaListCollection?.lists ?? []) {
    if (!l) continue; const ids: number[] = [];
    for (const e of l.entries ?? []) {
      if (!e?.media || (e.media.type && e.media.type !== 'ANIME')) continue; ids.push(e.id);
      entries[e.id] ??= { id: e.id, status: e.status, score: e.score ?? 0, progress: e.progress ?? 0, repeat: e.repeat ?? 0, private: !!e.private, hidden: !!e.hiddenFromStatusLists, notes: e.notes ?? '', updatedAt: e.updatedAt ?? 0, started: e.startedAt, completed: e.completedAt, custom: (e.customLists ?? []).filter((c) => c?.enabled).map((c) => c.name), media: toMedia(e.media) };
    }
    lists.push({ name: l.name, custom: !!l.isCustomList, status: l.isCustomList ? undefined : l.status, ids });
  }
  return { lists, entries };
}

const ACT = `__typename id createdAt likeCount replyCount isLiked siteUrl user { ${MINI} }`;
const REPLIES = `replies { id text(asHtml: false) createdAt likeCount isLiked user { ${MINI} } }`;
const ACT_Q = `query ($id: Int, $page: Int, $following: Boolean) { Page(page: $page, perPage: 20) { pageInfo { hasNextPage } activities(userId: $id, isFollowing: $following, type_in: [ANIME_LIST, TEXT], sort: ID_DESC) {
  ... on ListActivity { ${ACT} status progress media { ${MEDIA} } ${REPLIES} }
  ... on TextActivity { ${ACT} text(asHtml: false) ${REPLIES} } } } }`;
type RawAct = { __typename?: string; id: number; createdAt: number; likeCount?: number; replyCount?: number; isLiked?: boolean; siteUrl?: string; user?: { id: number; name: string; avatar?: { medium?: string } }; status?: string; progress?: string | null; media?: RawMedia | null; text?: string; replies?: { id: number; text?: string; createdAt: number; likeCount?: number; isLiked?: boolean; user?: { id: number; name: string; avatar?: { medium?: string } } }[] | null };
export type Scope = 'user' | 'following' | 'global';
export const actKey = (userId: number, scope: Scope): string => `alp:a:${scope === 'user' ? userId : scope}`;
export async function activity(userId: number, scope: Scope, page = 1, net?: al.Net): Promise<{ items: PActivity[]; hasNext: boolean }> {
  const v: Record<string, unknown> = { page }; if (scope === 'user') v.id = userId; if (scope === 'following') v.following = true;
  const d = await al.gql<{ Page: { pageInfo?: { hasNextPage?: boolean }; activities: RawAct[] } }>(ACT_Q, v, true, false, net);
  const items: PActivity[] = [];
  for (const a of d.Page?.activities ?? []) {
    if (!a || !a.__typename || (a.media && a.media.type && a.media.type !== 'ANIME')) continue;
    const list = a.__typename === 'ListActivity'; if (list && !a.media) continue;
    items.push({ id: a.id, kind: list ? 'list' : 'text', createdAt: a.createdAt, likes: a.likeCount ?? 0, liked: !!a.isLiked, replyCount: a.replyCount ?? 0, user: toMini(a.user), url: a.siteUrl,
      status: a.status, progress: a.progress, media: a.media ? toMedia(a.media) : undefined, text: a.text,
      replies: (a.replies ?? []).filter(Boolean).map((r) => ({ id: r.id, text: r.text ?? '', createdAt: r.createdAt, likes: r.likeCount ?? 0, liked: !!r.isLiked, user: toMini(r.user) })) });
  }
  return { items, hasNext: !!d.Page?.pageInfo?.hasNextPage };
}

const SOC_USER = `${MINI} isFollowing isFollower statistics { anime { count } }`;
type RawSoc = { id: number; name: string; avatar?: { medium?: string }; isFollowing?: boolean; isFollower?: boolean; statistics?: { anime?: { count?: number } } };
const toSoc = (u: RawSoc): PSocialUser => ({ ...toMini(u), count: u.statistics?.anime?.count ?? 0, isFollowing: !!u.isFollowing, isFollower: !!u.isFollower });
export const socKey = (userId: number): string => `alp:s:${userId}`;
export async function social(userId: number, net?: al.Net): Promise<PSocial> {
  const d = await al.gql<{ a: { pageInfo?: { total?: number }; following: RawSoc[] }; b: { pageInfo?: { total?: number }; followers: RawSoc[] } }>(`query ($id: Int!) {
    a: Page(perPage: 50) { pageInfo { total } following(userId: $id, sort: [USERNAME]) { ${SOC_USER} } }
    b: Page(perPage: 50) { pageInfo { total } followers(userId: $id, sort: [USERNAME]) { ${SOC_USER} } } }`, { id: userId }, true, false, net);
  const following = (d.a?.following ?? []).filter(Boolean).map(toSoc); const followers = (d.b?.followers ?? []).filter(Boolean).map(toSoc);
  return { following, followers, nFollowing: d.a?.pageInfo?.total ?? following.length, nFollowers: d.b?.pageInfo?.total ?? followers.length };
}
export async function findUsers(q: string, net?: al.Net): Promise<PSocialUser[]> {
  const d = await al.gql<{ Page: { users: RawSoc[] } }>(`query ($q: String) { Page(perPage: 15) { users(search: $q, sort: [SEARCH_MATCH]) { ${SOC_USER} } } }`, { q }, true, false, net);
  return (d.Page?.users ?? []).filter(Boolean).map(toSoc);
}

const NOTIF_TYPES = 'AIRING FOLLOWING ACTIVITY_MESSAGE ACTIVITY_MENTION ACTIVITY_REPLY ACTIVITY_REPLY_SUBSCRIBED ACTIVITY_LIKE ACTIVITY_REPLY_LIKE RELATED_MEDIA_ADDITION MEDIA_DATA_CHANGE MEDIA_MERGE MEDIA_DELETION';
const N_USER = `id type createdAt context user { ${MINI} }`;
const N_ACT = `${N_USER} activityId`;
const NOTIF_Q = `query ($reset: Boolean) { Viewer { unreadNotificationCount } Page(perPage: 30) { notifications(type_in: [${NOTIF_TYPES.split(' ').join(', ')}], resetNotificationCount: $reset) {
  ... on AiringNotification { id type createdAt episode media { ${MEDIA} } }
  ... on FollowingNotification { ${N_USER} }
  ... on ActivityMessageNotification { ${N_ACT} }
  ... on ActivityMentionNotification { ${N_ACT} }
  ... on ActivityReplyNotification { ${N_ACT} }
  ... on ActivityReplySubscribedNotification { ${N_ACT} }
  ... on ActivityLikeNotification { ${N_ACT} }
  ... on ActivityReplyLikeNotification { ${N_ACT} }
  ... on RelatedMediaAdditionNotification { id type createdAt context media { ${MEDIA} } }
  ... on MediaDataChangeNotification { id type createdAt context media { ${MEDIA} } }
  ... on MediaMergeNotification { id type createdAt context media { ${MEDIA} } }
  ... on MediaDeletionNotification { id type createdAt context deletedMediaTitle } } } }`;
export const NOTIF_KEY = 'alp:n';
type RawNotif = { id: number; type: string; createdAt: number; episode?: number; context?: string; activityId?: number; media?: RawMedia | null; user?: { id: number; name: string; avatar?: { medium?: string } } | null; deletedMediaTitle?: string };
/** The viewer's notifications (anime only). `reset`: AniList marks them read (the page opened). */
export async function notifications(reset: boolean, net?: al.Net): Promise<PNotifs> {
  const d = await al.gql<{ Viewer: { unreadNotificationCount: number }; Page: { notifications: RawNotif[] } }>(NOTIF_Q, { reset }, true, false, net);
  const items = (d.Page?.notifications ?? []).filter((n) => n && n.type && !(n.media && n.media.type && n.media.type !== 'ANIME'))
    .map((n) => ({ id: n.id, type: n.type, createdAt: n.createdAt, episode: n.episode, context: n.context ?? n.deletedMediaTitle, activityId: n.activityId, media: n.media ? toMedia(n.media) : undefined, user: n.user ? toMini(n.user) : undefined }));
  const unread = d.Viewer?.unreadNotificationCount ?? 0; keepUnread(reset ? 0 : unread);
  return { unread, items };
}
const UNREAD = 'kt.al.unread';
export const keptUnread = (): number => Number(localStorage.getItem(UNREAD) ?? 0) || 0;
function keepUnread(n: number): void { try { localStorage.setItem(UNREAD, String(n)); } catch { /* full */ } window.dispatchEvent(new Event('kt-al-unread')); }
/** The unread count alone (behind every screen's request, never waiting out a pause). */
export async function unreadCount(): Promise<number> {
  const d = await al.gql<{ Viewer: { unreadNotificationCount: number } }>('query { Viewer { unreadNotificationCount } }', {}, true, false, { prio: 2, quick: true });
  const n = d.Viewer?.unreadNotificationCount ?? 0; keepUnread(n); return n;
}

export const revKey = (userId: number): string => `alp:r:${userId}`;
export async function reviews(userId: number, net?: al.Net): Promise<PReview[]> {
  const d = await al.gql<{ Page: { reviews: { id: number; summary?: string; score?: number; rating?: number; ratingAmount?: number; createdAt: number; siteUrl?: string; media: RawMedia }[] } }>(
    `query ($id: Int) { Page(perPage: 25) { reviews(userId: $id, mediaType: ANIME, sort: [ID_DESC]) { id summary score rating ratingAmount createdAt siteUrl media { ${MEDIA} } } } }`, { id: userId }, true, false, net);
  return (d.Page?.reviews ?? []).filter((r) => r?.media).map((r) => ({ id: r.id, summary: r.summary ?? '', score: r.score ?? 0, rating: r.rating ?? 0, ratingAmount: r.ratingAmount ?? 0, createdAt: r.createdAt, url: r.siteUrl ?? `https://anilist.co/review/${r.id}`, media: toMedia(r.media) }));
}

/* ---------------------------------------------------------------- comparing two lists */
export interface Compare { affinity: number | null; shared: { media: PMedia; me: number; them: number }[]; onlyThem: { media: PMedia; them: number }[]; onlyMe: { media: PMedia; me: number }[] }
/** Two lists side by side: what both have (scores, difference), what only one has; the affinity is the correlation of
 *  the scores both gave (in percent, none under five such titles). Planning entries are left out. */
export function compareLists(mine: PLists, theirs: PLists): Compare {
  const by = (l: PLists) => { const m = new Map<number, PEntry>(); for (const e of Object.values(l.entries)) if (e.status !== 'PLANNING') m.set(e.media.id, e); return m; };
  const a = by(mine), b = by(theirs);
  const shared: Compare['shared'] = []; const onlyThem: Compare['onlyThem'] = []; const onlyMe: Compare['onlyMe'] = [];
  for (const [id, e] of a) { const o = b.get(id); if (o) shared.push({ media: e.media, me: e.score, them: o.score }); else onlyMe.push({ media: e.media, me: e.score }); }
  for (const [id, e] of b) if (!a.has(id)) onlyThem.push({ media: e.media, them: e.score });
  const sc = shared.filter((x) => x.me && x.them);
  let affinity: number | null = null;
  if (sc.length >= 5) {
    const n = sc.length; const ma = sc.reduce((s, x) => s + x.me, 0) / n; const mb = sc.reduce((s, x) => s + x.them, 0) / n;
    let num = 0, da = 0, db = 0; for (const x of sc) { num += (x.me - ma) * (x.them - mb); da += (x.me - ma) ** 2; db += (x.them - mb) ** 2; }
    // (One side giving every title the same score: no correlation to speak of — said as «too few», not 0 %.)
    affinity = da && db ? Math.max(0, Math.round((num / Math.sqrt(da * db)) * 100)) : null;
  }
  const byScore = <T extends { media: PMedia }>(k: (x: T) => number) => (x: T, y: T) => k(y) - k(x) || x.media.title.localeCompare(y.media.title);
  shared.sort(byScore((x) => Math.max(x.me, x.them))); onlyThem.sort(byScore((x) => x.them)); onlyMe.sort(byScore((x) => x.me));
  return { affinity, shared, onlyThem, onlyMe };
}

/* ---------------------------------------------------------------- changes, sent now or kept */
export type Op =
  | { k: 'follow'; userId: number; on: boolean }
  | { k: 'like'; id: number; reply?: boolean; on: boolean }
  | { k: 'fav'; kind: 'anime' | 'character' | 'staff' | 'studio'; id: number; on: boolean }
  | { k: 'order'; kind: 'anime' | 'character' | 'staff' | 'studio'; ids: number[] }
  | { k: 'post'; text: string; tag: string }
  | { k: 'reply'; activityId: number; text: string; tag: string }
  | { k: 'delete'; entryId: number };
const OPS = 'kt.al.ops';
const opKey = (o: Op): string => (o.k === 'follow' ? `f${o.userId}` : o.k === 'like' ? `l${o.reply ? 'r' : ''}${o.id}` : o.k === 'fav' ? `v${o.kind}${o.id}` : o.k === 'order' ? `o${o.kind}` : o.k === 'delete' ? `d${o.entryId}` : `${o.k}${o.tag}`);
export const pendingOps = (): Op[] => { try { const v = JSON.parse(localStorage.getItem(OPS) ?? '[]') as Op[]; return Array.isArray(v) ? v : []; } catch { return []; } };
const keepOps = (v: Op[]): void => { try { localStorage.setItem(OPS, JSON.stringify(v)); } catch { /* full */ } };
function queueOp(o: Op): void {
  const k = opKey(o); const v = pendingOps().filter((x) => opKey(x) !== k);
  // (A like and an unlike of the same thing waiting together: the last one wanted is what is kept.)
  keepOps([...v, o]); opsLater();
}
const FAV_ARG: Record<string, string> = { anime: 'animeId', character: 'characterId', staff: 'staffId', studio: 'studioId' };
const FAV_READ: Record<string, string> = { anime: 'Media(id: $id, type: ANIME) { isFavourite }', character: 'Character(id: $id) { isFavourite }', staff: 'Staff(id: $id) { isFavourite }', studio: 'Studio(id: $id) { isFavourite }' };
const NOW: al.Net = { prio: 0, tries: 1 };
/** One change sent (the toggles read first: sent only when AniList is not already so). */
async function send(o: Op): Promise<unknown> {
  switch (o.k) {
    case 'follow': {
      const d = await al.gql<{ User: { isFollowing: boolean } }>('query ($id: Int) { User(id: $id) { isFollowing } }', { id: o.userId }, true, false, NOW);
      if (!!d.User?.isFollowing === o.on) return o.on;
      return (await al.gql<{ ToggleFollow: { isFollowing: boolean } }>('mutation ($id: Int) { ToggleFollow(userId: $id) { id isFollowing } }', { id: o.userId }, true, false, NOW)).ToggleFollow?.isFollowing;
    }
    case 'like': {
      const read = o.reply ? 'query ($id: Int) { ActivityReply(id: $id) { isLiked } }' : 'query ($id: Int) { Activity(id: $id) { ... on TextActivity { isLiked } ... on ListActivity { isLiked } } }';
      const d = await al.gql<Record<string, { isLiked?: boolean } | null>>(read, { id: o.id }, true, false, NOW);
      if (!!Object.values(d)[0]?.isLiked === o.on) return o.on;
      await al.gql(`mutation ($id: Int) { ToggleLikeV2(id: $id, type: ${o.reply ? 'ACTIVITY_REPLY' : 'ACTIVITY'}) { __typename } }`, { id: o.id }, true, false, NOW); return o.on;
    }
    case 'fav': {
      const d = await al.gql<Record<string, { isFavourite?: boolean } | null>>(`query ($id: Int) { ${FAV_READ[o.kind]} }`, { id: o.id }, true, false, NOW);
      if (!!Object.values(d)[0]?.isFavourite === o.on) return o.on;
      await al.gql(`mutation ($id: Int) { ToggleFavourite(${FAV_ARG[o.kind]}: $id) { anime(perPage: 1) { pageInfo { total } } } }`, { id: o.id }, true, false, NOW); return o.on;
    }
    case 'order': {
      const arg = FAV_ARG[o.kind]; const ord = arg.replace('Id', 'Order');
      return al.gql(`mutation ($ids: [Int], $order: [Int]) { UpdateFavouriteOrder(${arg}s: $ids, ${ord}: $order) { anime(perPage: 1) { pageInfo { total } } } }`, { ids: o.ids, order: o.ids.map((_, i) => i + 1) }, true, false, NOW);
    }
    case 'post': return (await al.gql<{ SaveTextActivity: { id: number } }>('mutation ($text: String) { SaveTextActivity(text: $text) { id } }', { text: o.text }, true, true, NOW)).SaveTextActivity;
    case 'reply': return (await al.gql<{ SaveActivityReply: { id: number } }>('mutation ($id: Int, $text: String) { SaveActivityReply(activityId: $id, text: $text) { id } }', { id: o.activityId, text: o.text }, true, true, NOW)).SaveActivityReply;
    case 'delete': return al.gql('mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }', { id: o.entryId }, true, false, NOW);
  }
}
/** A change made by the user: sent now, or — AniList out of reach, or the sign-in ended — kept and sent later
 *  (`sent: false`). Refused by AniList: thrown. */
export async function change(o: Op): Promise<{ sent: boolean; v?: unknown }> {
  if (!al.linked()) { queueOp(o); return { sent: false }; }
  try { const v = await send(o); return { sent: true, v }; }
  catch (e) {
    // (A post that may have reached AniList is not sent again by itself: it would show twice.)
    // (Offline, it never left the device: kept like any other change.)
    if (al.maybeSent(e) && al.faultKind(e) !== 'offline') throw e;
    if (al.isLater(e) || al.isAuth(e)) { queueOp(o); return { sent: false }; }
    throw e;
  }
}
let opsTm = 0; let flushing = false;
function opsLater(): void { if (navigator.onLine === false) return; window.clearTimeout(opsTm); opsTm = window.setTimeout(() => void flushOps(), Math.max(2000, Math.max(al.alQueue.paused(), al.alQueue.heldFor(0)) + 500)); }
/** The kept changes sent, in the order made. */
export async function flushOps(): Promise<void> {
  if (flushing || !al.linked()) return; const v = pendingOps(); if (!v.length) return;
  flushing = true; const sent = new Set<string>(); let more = false;
  try {
    for (const o of v) {
      try { await send(o); sent.add(JSON.stringify(o)); }
      catch (e) { if (al.isAuth(e)) break; if (al.isLater(e) && (!al.maybeSent(e) || al.faultKind(e) === 'offline')) more = true; else sent.add(JSON.stringify(o)); }
    }
    // (What was made while these went stays: only what was sent, or refused for good, is taken off.)
    keepOps(pendingOps().filter((x) => !sent.has(JSON.stringify(x))));
  } finally { flushing = false; }
  if (more) opsLater();
}
window.addEventListener('online', () => void flushOps());
