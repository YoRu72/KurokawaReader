// AniList for manga: search and browsing, a work's details — asked without the account, like by anybody —, and, for the
// manga he tracks by hand, his entry of it read and written. That is off until he turns it on in Manga's settings: until
// then nothing here reads or writes his list, also while he is signed in for Anime.
// The account, the requests and their one queue are the anime side's (anilist.ts); everything kept is this file's own. A
// manga change never enters the anime queue of unsent changes — it asks for shows, finds none and would drop the change —
// and a manga's ids never reach what learns the shows' ids.
import { AL_STATUSES, alQueue, faultKind, gql, isAuth, isLater, linked, user, type AlDate, type AlStatus, type Net } from '../anilist';
import { alFacts, type AlMedia } from './facts';
import { inBites } from './hands';
import { adultOn } from './policy';
import { mangaPrefs } from './prefs';
import type { EntryWork, Work, WorkFacts } from './types';

/** The user's entry of a manga on his list. */
export interface AlMangaEntry { id?: number; status: AlStatus; /** Chapters read, whole ones. */ progress: number; volumes: number; score: number; repeat: number; startedAt?: AlDate; completedAt?: AlDate; notes?: string; private?: boolean; /** Seconds. */ updatedAt?: number }
/** What is changed of an entry; only what is given is written. */
export type EntryChange = Partial<Omit<AlMangaEntry, 'id' | 'updatedAt'>>;
export interface AlMangaItem { id: number; facts: WorkFacts; /** Only of his list (myManga): whatever else is asked, his entry is not. */ entry?: AlMangaEntry | null; url: string }

/* ---------- reading ---------- */
const DATE = '{ year month day }';
const ENTRY = `id status progress progressVolumes score repeat notes private startedAt ${DATE} completedAt ${DATE} updatedAt`;
const CARD = `id idMal title { romaji english native userPreferred } synonyms coverImage { large extraLarge } bannerImage format status(version: 2) chapters volumes countryOfOrigin startDate { year month day } endDate { year month day } genres averageScore popularity isAdult siteUrl tags { name rank } staff(perPage: 6) { edges { role node { id name { full native alternative } } } }`;
const FULL = `${CARD} description(asHtml: false) relations { edges { relationType(version: 2) node { id type format isAdult genres title { userPreferred romaji } coverImage { large } } } }`;

type RawEntry = { id: number; status: AlStatus; progress?: number | null; progressVolumes?: number | null; score?: number | null; repeat?: number | null; notes?: string | null; private?: boolean | null; startedAt?: AlDate | null; completedAt?: AlDate | null; updatedAt?: number | null };
type Raw = AlMedia & { siteUrl?: string | null };
const dateOf = (d: AlDate | null | undefined): AlDate | undefined => (d && (d.year || d.month || d.day) ? { year: d.year ?? null, month: d.month ?? null, day: d.day ?? null } : undefined);
/** Null: AniList said that there is none. Undefined: not told, or not to be read — never the same thing: what is written over
 *  an entry that nobody has seen takes its state, its score and its dates away. */
function entryOf(e: RawEntry | null | undefined): AlMangaEntry | null | undefined {
  if (!e) return e; if (!AL_STATUSES.includes(e.status)) return undefined;
  const out: AlMangaEntry = { id: e.id, status: e.status, progress: e.progress ?? 0, volumes: e.progressVolumes ?? 0, score: e.score ?? 0, repeat: e.repeat ?? 0 };
  const started = dateOf(e.startedAt), done = dateOf(e.completedAt); if (started) out.startedAt = started; if (done) out.completedAt = done;
  if (e.notes) out.notes = e.notes; if (e.private) out.private = true; if (e.updatedAt) out.updatedAt = e.updatedAt;
  return out;
}
const me = (): string => String(user()?.id ?? 0); export const accountNow = me;
/** Does this section use the account at all? That somebody is signed in is not enough. */
export const trackingOn = (): boolean => linked() && mangaPrefs().tracking;
/** Whose list an answer tells of: asked before the question goes out, and compared when the answer is here. */
const account = (): string => (trackingOn() ? me() : '');
const refuse = (): never => { throw Object.assign(new Error('AniList: tracking is off'), { kind: 'off' }); };
/** His entries as they were last read, until the app closes: a page has one at once that another screen just asked for. */
const seen = new Map<number, { e: AlMangaEntry | null; at: number; who: string; n: number }>();
/** Whose list is asked about, and which question in turn it is. */
interface Asking { who: string; n: number }
let turn = 0; const asks = (): Asking => ({ who: account(), n: ++turn });
/** What an answer says of an entry is written down, and what is known of it then is given back: an answer that comes after a
 *  later one, or after something was saved since it was asked for, is the older word. (What was saved has its turn when
 *  AniList has said so.) */
const heard = (id: number, e: AlMangaEntry | null | undefined, q: Asking): AlMangaEntry | null | undefined => {
  if (e === undefined || !q.who || q.who !== account()) return e; const had = seen.get(id); if (had && had.who === q.who && had.n > q.n) return had.e;
  seen.delete(id); seen.set(id, { e, at: Date.now(), ...q }); if (seen.size > 4000) seen.delete(seen.keys().next().value!); return e;
};
/** His entry as it was read less than `within` ms ago; null: he has none; undefined: not known. */
export function entrySeen(mediaId: number, within = 6e5): AlMangaEntry | null | undefined { const x = seen.get(mediaId); return x && x.who === account() && Date.now() - x.at < within ? x.e : undefined; }
const item = (m: Raw, facts = alFacts(m)): AlMangaItem => ({ id: m.id, facts, url: m.siteUrl ?? `https://anilist.co/manga/${m.id}` });
/** Its people, by their numbers and other names, for the book of names. */
const told = (list: (Raw | null)[]): void => { if (list.some((m) => m?.staff?.edges?.length)) void import('./nameFeed').then((m) => { m.heardAniList(list); }).catch(() => undefined); };
const items = (list: (Raw | null)[] | null | undefined): AlMangaItem[] => (told(list ?? []), list ?? []).filter((m): m is Raw => !!m?.id && !!m.title).map((m) => item(m));

export type MangaSort = 'match' | 'trending' | 'popular' | 'score' | 'newest' | 'updated' | 'title';
const SORT: Record<MangaSort, string[]> = { match: ['SEARCH_MATCH'], trending: ['TRENDING_DESC', 'POPULARITY_DESC'], popular: ['POPULARITY_DESC'], score: ['SCORE_DESC', 'POPULARITY_DESC'], newest: ['START_DATE_DESC', 'POPULARITY_DESC'], updated: ['UPDATED_AT_DESC'], title: ['TITLE_ROMAJI'] };
const STATUS_OF: Record<NonNullable<Work['status']>, string> = { ongoing: 'RELEASING', finished: 'FINISHED', hiatus: 'HIATUS', cancelled: 'CANCELLED', upcoming: 'NOT_YET_RELEASED' };
const COUNTRY: Record<string, string> = { ja: 'JP', ko: 'KR', zh: 'CN' };
export interface MangaBrowse {
  q?: string; sort?: MangaSort; page?: number; perPage?: number;
  /** Works for adults: left out unless `true`; `'only'` for nothing else. (Never asked for while they are switched off.) */
  adult?: boolean | 'only';
  formats?: Work['format'][]; notFormats?: Work['format'][];
  /** Where it was first published ('ja', 'ko', 'zh'): only one can be asked for. */
  origin?: string;
  status?: NonNullable<Work['status']>;
  genres?: string[]; notGenres?: string[]; tags?: string[]; notTags?: string[];
  /** First published between these years, both included. */
  from?: number; to?: number;
}
export interface MangaPage { items: AlMangaItem[]; more: boolean }
const formats = (f: Work['format'][] | undefined): string[] | undefined => (f?.length ? f.map((x) => (x === 'novel' ? 'NOVEL' : x === 'oneshot' ? 'ONE_SHOT' : 'MANGA')) : undefined);
const some = <T>(a: T[] | undefined): T[] | undefined => (a?.length ? a : undefined);
/** Manga by name and by what they are. */
export async function searchManga(o: MangaBrowse, net?: Net): Promise<MangaPage> {
  const q = o.q?.trim() || undefined, adult = adultOn() ? o.adult : false; if (o.adult === 'only' && !adult) return { items: [], more: false };
  // (A filter that is not set is left out of the query altogether: AniList reads an empty one as «equal to nothing».)
  const v: [string, string, string, unknown][] = [
    ['search', 'String', 'search', q], ['isAdult', 'Boolean', 'adult', adult === 'only' ? true : adult ? undefined : false], ['format_in', '[MediaFormat]', 'formats', formats(o.formats)], ['format_not_in', '[MediaFormat]', 'noFormats', formats(o.notFormats)],
    ['countryOfOrigin', 'CountryCode', 'origin', o.origin ? COUNTRY[o.origin] : undefined], ['status', 'MediaStatus', 'status', o.status ? STATUS_OF[o.status] : undefined], ['genre_in', '[String]', 'genres', some(o.genres)], ['genre_not_in', '[String]', 'noGenres', some(o.notGenres)],
    ['tag_in', '[String]', 'tags', some(o.tags)], ['tag_not_in', '[String]', 'noTags', some(o.notTags)], ['startDate_greater', 'FuzzyDateInt', 'from', o.from ? o.from * 10000 - 1 : undefined], ['startDate_lesser', 'FuzzyDateInt', 'to', o.to ? (o.to + 1) * 10000 : undefined],
    ['sort', '[MediaSort]', 'sort', SORT[o.sort && (o.sort !== 'match' || q) ? o.sort : q ? 'match' : 'trending']],
  ];
  const used = v.filter((x) => x[3] !== undefined);
  const d = await gql<{ Page: { pageInfo?: { hasNextPage?: boolean } | null; media?: (Raw | null)[] | null } | null }>(`query ($page: Int, $perPage: Int, ${used.map(([, t, n]) => `$${n}: ${t}`).join(', ')}) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } media(type: MANGA, ${used.map(([a, , n]) => `${a}: $${n}`).join(', ')}) { ${CARD} description(asHtml: false) } } }`,
    { page: o.page ?? 1, perPage: Math.min(50, o.perPage ?? 20), ...Object.fromEntries(used.map(([, , n, x]) => [n, x])) }, false, false, net);
  return { items: items(d.Page?.media), more: !!d.Page?.pageInfo?.hasNextPage };
}
/** One work in full, with what it is tied to. Null: AniList has no manga of that id. */
export async function mangaById(id: number, net?: Net): Promise<AlMangaItem | null> {
  const d = await gql<{ Page: { media?: (Raw | null)[] | null } | null }>(`query ($id: Int) { Page(perPage: 1) { media(id: $id, type: MANGA) { ${FULL} } } }`, { id }, false, false, net);
  return items(d.Page?.media)[0] ?? null;
}
/** Several works at once, by AniList's id or by MyAnimeList's, fifty in a request. */
export async function mangaByIds(ids: readonly number[], net?: Net, by: 'al' | 'mal' = 'al'): Promise<AlMangaItem[]> {
  const want = [...new Set(ids)], out: AlMangaItem[] = [];
  for (let i = 0; i < want.length; i += 50) {
    const d = await gql<{ Page: { media?: (Raw | null)[] | null } | null }>(`query ($ids: [Int]) { Page(perPage: 50) { media(${by === 'al' ? 'id_in' : 'idMal_in'}: $ids, type: MANGA) { ${CARD} } } }`, { ids: want.slice(i, i + 50) }, false, false, net);
    out.push(...items(d.Page?.media));
  }
  return out;
}
/** Many names looked for in one question, ten at most: for each, the first few of that name. Every rating is asked for: what
 *  is only for adults has to be known as that. (Not for a screen: fill.ts compares them with a work of the library.) */
export async function mangaByNames(names: readonly string[], net?: Net): Promise<WorkFacts[][]> {
  const l = names.slice(0, 10), card = CARD.replace('staff(perPage: 6)', 'staff(perPage: 4, sort: [RELEVANCE])').replace(' bannerImage', '').replace(' siteUrl', '');
  const d = await gql<Record<string, { media?: (Raw | null)[] | null } | null>>(`query (${l.map((_, i) => `$q${i}: String`).join(', ')}) { ${l.map((_, i) => `a${i}: Page(perPage: 4) { media(type: MANGA, search: $q${i}, sort: [SEARCH_MATCH]) { ...c } }`).join(' ')} } fragment c on Media { ${card} description(asHtml: false) }`, Object.fromEntries(l.map((x, i) => [`q${i}`, x])), false, false, net);
  return l.map((_, i) => items(d[`a${i}`]?.media).map((x) => x.facts));
}
/** The front page's rows in one request. */
export async function mangaRows(o: { adult?: boolean; origin?: string } = {}, net?: Net): Promise<{ trending: AlMangaItem[]; popular: AlMangaItem[]; top: AlMangaItem[]; fresh: AlMangaItem[] }> {
  const args = `type: MANGA, format_not_in: [NOVEL]${o.adult && adultOn() ? '' : ', isAdult: false'}${o.origin && COUNTRY[o.origin] ? `, countryOfOrigin: "${COUNTRY[o.origin]}"` : ''}`; const small = CARD.replace(/ staff\(.*$/, '');
  const row = (name: string, more: string): string => `${name}: Page(perPage: 20) { media(${args}, ${more}) { ${small}${name === 'trending' ? ' description(asHtml: false)' : ''} } }`; // (The first ones are shown large, with their synopsis.)
  const d = await gql<Record<string, { media?: (Raw | null)[] | null } | null>>(`{ ${row('trending', 'sort: [TRENDING_DESC]')} ${row('popular', 'status: RELEASING, sort: [POPULARITY_DESC]')} ${row('top', 'sort: [SCORE_DESC]')} ${row('fresh', 'status: RELEASING, sort: [START_DATE_DESC], popularity_greater: 500')} }`, {}, false, false, net);
  return { trending: items(d.trending?.media), popular: items(d.popular?.media), top: items(d.top?.media), fresh: items(d.fresh?.media) };
}
/** His manga list — all of it, or some states of it —, the latest changed first. (Read when he asks for it, and by nothing else.) */
export async function myManga(statuses?: AlStatus[], net?: Net): Promise<AlMangaItem[]> {
  const u = user(), mark = asks(); if (!u || !mark.who) return [];
  const d = await gql<{ MediaListCollection: { lists?: ({ entries?: (RawEntry & { media?: Raw | null } | null)[] | null } | null)[] | null } | null }>(`query ($user: Int${statuses?.length ? ', $status: [MediaListStatus]' : ''}) { MediaListCollection(userId: $user, type: MANGA${statuses?.length ? ', status_in: $status' : ''}, sort: [UPDATED_TIME_DESC]) { lists { entries { ${ENTRY} media { ${CARD} } } } } }`, { user: u.id, ...(statuses?.length ? { status: statuses } : {}) }, true, false, net);
  // (No list in the answer is not an empty list: what is taken for one would take every work off it here.)
  if (!d.MediaListCollection?.lists || mark.who !== account()) throw Object.assign(new Error('AniList: no list'), { kind: 'bad' });
  const by = new Map<number, RawEntry & { media: Raw }>(); // (A work in a list of his own making comes a second time.)
  for (const l of d.MediaListCollection.lists) for (const e of l?.entries ?? []) if (e?.media?.id && !by.has(e.media.id)) by.set(e.media.id, e as RawEntry & { media: Raw });
  // (Well over a thousand works read in one go held a slow phone for seconds. What he changed meanwhile is the newer word: heard().)
  const list = [...by.values()], facts = await inBites(list, (e) => alFacts(e.media)); if (mark.who !== account()) throw Object.assign(new Error('AniList: no list'), { kind: 'bad' });
  // (Taken off while the list was on its way.)
  return list.map((e, i): AlMangaItem => { const entry = heard(e.media.id, entryOf(e), mark); return { ...item(e.media, facts[i]), ...(entry !== undefined ? { entry } : {}) }; }).filter((x) => x.entry !== null).sort((a, b) => (b.entry?.updatedAt ?? 0) - (a.entry?.updatedAt ?? 0));
}
/** The works of the entries asked about, as they are now (entryNow): how long an entry can get is its own work's to say. */
const about = new Map<number, EntryWork>(); export const entryAbout = (mediaId: number): EntryWork | undefined => about.get(mediaId);
export const aboutOf = (f: Pick<WorkFacts, 'status' | 'chapters' | 'volumes'>, title?: string): EntryWork => ({ ...(title ? { title } : {}), ...(f.status ? { status: f.status } : {}), ...(f.chapters ? { chapters: f.chapters } : {}), ...(f.volumes ? { volumes: f.volumes } : {}) });
/** His entry as AniList has it now; null when the work is not on his list. Fails when that was not told. */
export async function entryNow(mediaId: number, net?: Net): Promise<AlMangaEntry | null> {
  const mark = asks(); if (!mark.who) { if (linked()) refuse(); throw Object.assign(new Error('AniList: signed out'), { kind: 'auth' }); }
  const d = await gql<{ Page: { media?: (Raw & { mediaListEntry?: RawEntry | null } | null)[] | null } | null }>(`query ($id: Int) { Page(perPage: 1) { media(id: $id, type: MANGA) { id title { romaji english userPreferred } status(version: 2) chapters volumes mediaListEntry { ${ENTRY} } } } }`, { id: mediaId }, true, false, net);
  const m = d.Page?.media?.[0]; if (!m) throw Object.assign(new Error('AniList: not a manga'), { kind: 'bad', gone: true });
  if (m.title) about.set(mediaId, aboutOf(alFacts(m), (m.title as { userPreferred?: string | null }).userPreferred ?? m.title.english ?? m.title.romaji ?? undefined));
  // (Signed out, or somebody else, while it was asked: that says nothing of his list.)
  if (m.mediaListEntry === undefined || mark.who !== account()) throw Object.assign(new Error('AniList: the entry was not told'), { later: true, kind: 'bad' });
  const e = entryOf(m.mediaListEntry); if (e === undefined) throw Object.assign(new Error('AniList: an entry not to be read'), { kind: 'bad' });
  return heard(mediaId, e, mark) as AlMangaEntry | null;
}

/* ---------- writing ---------- */
const whole = (n: number): number => Math.max(0, Math.floor(n));
const dateIn = (d: AlDate | undefined): AlDate | null => dateOf(d) ?? null;
const ARG: { [K in keyof Required<EntryChange>]: [name: string, type: string, value: (v: never) => unknown] } = {
  status: ['status', 'MediaListStatus', (v: AlStatus) => v], progress: ['progress', 'Int', (v: number) => whole(v)], volumes: ['progressVolumes', 'Int', (v: number) => whole(v)], score: ['score', 'Float', (v: number) => v], repeat: ['repeat', 'Int', (v: number) => whole(v)],
  startedAt: ['startedAt', 'FuzzyDateInput', (v: AlDate) => dateIn(v)], completedAt: ['completedAt', 'FuzzyDateInput', (v: AlDate) => dateIn(v)], notes: ['notes', 'String', (v: string) => v], private: ['private', 'Boolean', (v: boolean) => v],
};
/** The change written now: only the fields given, whatever else the entry holds is left as it is. */
export async function saveManga(mediaId: number, change: EntryChange): Promise<AlMangaEntry> {
  const used = (Object.keys(ARG) as (keyof EntryChange)[]).filter((k) => change[k] !== undefined), who = account() || refuse();
  const d = await gql<{ SaveMediaListEntry: RawEntry | null }>(`mutation ($mediaId: Int, ${used.map((k) => `$${ARG[k][0]}: ${ARG[k][1]}`).join(', ')}) { SaveMediaListEntry(mediaId: $mediaId, ${used.map((k) => `${ARG[k][0]}: $${ARG[k][0]}`).join(', ')}) { ${ENTRY} } }`,
    { mediaId, ...Object.fromEntries(used.map((k) => [ARG[k][0], (ARG[k][2] as (v: unknown) => unknown)(change[k])])) }, true, false, { prio: 0, tries: 1 });
  const e = entryOf(d.SaveMediaListEntry); if (!e) throw Object.assign(new Error('AniList: no entry'), { kind: 'bad' });
  heard(mediaId, e, { who, n: ++turn }); return e;
}
/** Taken off his list. */
export async function removeManga(mediaId: number, entryId: number): Promise<void> {
  const who = account() || refuse(); await gql('mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }', { id: entryId }); heard(mediaId, null, { who, n: ++turn }); forget(mediaId);
}

/* ---------- changes that could not be sent: kept, and sent when AniList answers ---------- */
/** What was changed and what stood there before (`null`: he had no entry; a field that is missing: not known), of one
 *  account. `own`: fields he set by his own hand while nobody knew what stood there: they are written as he said. */
export interface PendingChange { change: EntryChange; was: EntryChange | null; own?: (keyof EntryChange)[]; at: number; tries: number }
type Store = Record<string, Record<string, PendingChange>>;
// (Of this device, like the other trackers' unsent changes: never in a backup.)
const PENDING = 'kt.tmp.mangaAlWaits'; const TRIES = 40;
const read = (): Store => { try { const v = JSON.parse(localStorage.getItem(PENDING) ?? '{}') as Store; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
function write(s: Store): void { for (const u of Object.keys(s)) if (!Object.keys(s[u] ?? {}).length) delete s[u]; try { if (Object.keys(s).length) localStorage.setItem(PENDING, JSON.stringify(s)); else localStorage.removeItem(PENDING); } catch { /* full: it is worked out again from what is marked read */ } tell(); }
const tell = (detail?: { sent?: number; refused?: number }): void => { try { window.dispatchEvent(new CustomEvent('kt-manga-al', { detail })); } catch { /* no page */ } };
/** The changes of the account signed in that AniList has not had yet, by its id of the work. */
export const pendingManga = (): Record<string, PendingChange> => read()[me()] ?? {};
function forget(mediaId: number): void { const s = read(); if (s[me()]?.[mediaId]) { delete s[me()][mediaId]; write(s); } }
/** What waits for an entry he tracks no longer is not sent any more. Answers how to have it wait again. */
export function letGo(mediaId: number): () => void { const who = me(), had = read()[who]?.[mediaId]; forget(mediaId); return () => { if (!had) return; const s = read(); (s[who] ??= {})[mediaId] ??= had; write(s); flushSoon(); }; }
function keep(mediaId: number, change: EntryChange, was: EntryChange | null, o: { own?: boolean; /** Whose: a sign-in that ended while it was sent is no longer there to ask. */ who?: string } = {}): void {
  const s = read(), mine = (s[o.who ?? me()] ??= {}), had = mine[mediaId], own = [...(had?.own ?? []).filter((k) => !(k in change)), ...(o.own ? Object.keys(change) as (keyof EntryChange)[] : [])];
  // (Changed twice before it could be sent: the last word, over what stood before the first.)
  mine[mediaId] = { change: { ...had?.change, ...change }, was: had ? (had.was && was ? { ...was, ...had.was } : had.was) : was, ...(own.length ? { own } : {}), at: Math.max(Date.now(), (had?.at ?? 0) + 1), tries: 0 }; write(s);
}
const sameDate = (a?: AlDate, b?: AlDate): boolean => (['year', 'month', 'day'] as const).every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));
/** What is still to be written of a kept change, over the entry as AniList has it now. What was read elsewhere since is
 *  never undone: chapters and volumes only go up — down only when he lowered them himself and nobody changed them since —,
 *  and any other field changed there in the meantime stays as it is there. Null: nothing is left to write. */
export function mergeChange(now: AlMangaEntry | null, p: Pick<PendingChange, 'change' | 'was' | 'own'> & { at?: number }): EntryChange | null {
  let c = p.change; const was = p.was, his = (k: keyof EntryChange): boolean => !!p.own?.includes(k); const d = new Date(p.at ?? Date.now()), day: AlDate = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  // (Read to its end while nobody knew what stands there: on what day it was begun and ended is only said where there is
  // nothing. An older version of the app kept that day for both.)
  const blind = c.status === 'COMPLETED' && !his('status') && !!was && was.status === undefined; if (blind) { const { startedAt: a, completedAt: b, ...rest } = c; if (a && b && sameDate(a, b) && !his('startedAt') && !his('completedAt')) c = rest; }
  if (!now) return c.status ? { ...(blind ? { startedAt: day, completedAt: day } : {}), ...c } : { status: 'CURRENT', ...(was && !Object.keys(was).length && !p.own?.length ? { startedAt: day } : {}), ...c };
  // (He is reading it again there, and that was not known here: how far he got is that reading's own count.)
  const again = now.status === 'REPEATING' && was?.status !== 'REPEATING' && was?.progress === undefined;
  // (Read, while it was only planned.)
  const begun = c.status === undefined && now.status === 'PLANNING' && (c.progress ?? 0) > now.progress;
  const out: EntryChange = {}; let ahead = false;
  for (const k of ['progress', 'volumes', 'repeat'] as const) {
    const want = c[k]; if (want === undefined) continue; const from = was?.[k];
    if (his(k)) { if (whole(want) !== now[k]) out[k] = whole(want); continue; } if (again) continue;
    if (from !== undefined && want < from ? now[k] === from : want > now[k]) out[k] = whole(want); else if (now[k] > want) ahead = true;
  }
  // (Further on than he is here, on another device: the state and the dates written there are the newer ones.)
  if (c.status !== undefined && c.status !== now.status && (his('status') || (again ? false : was?.status !== undefined ? now.status === was.status : !ahead))) out.status = c.status;
  for (const k of ['score', 'notes', 'private'] as const) if (c[k] !== undefined && c[k] !== now[k] && (his(k) || (was?.[k] === undefined ? !now[k] : was[k] === now[k]))) (out as Record<string, unknown>)[k] = c[k];
  for (const k of ['startedAt', 'completedAt'] as const) if (c[k] !== undefined && !sameDate(c[k], now[k]) && (his(k) || (!again && sameDate(was?.[k], now[k])))) out[k] = c[k];
  if (blind && out.status && !now.completedAt && !c.completedAt) out.completedAt = day;
  if (begun && out.progress) { out.status = 'CURRENT'; if (!now.startedAt) out.startedAt = c.startedAt ?? day; }
  return Object.keys(out).length ? out : null;
}
/** A change kept without trying: what stands on AniList is not known now, and is read before it is written over. `who`: the
 *  account it is told for (accountNow, before AniList is asked: a sign-in that ended with that question is gone by now). */
export function keepManga(mediaId: number, change: EntryChange, who = me()): void { keep(mediaId, change, {}, { who }); flushSoon(); }
/** The change written, or kept to be sent as soon as AniList can be reached. `was`: the entry he saw when he made it; null:
 *  none; undefined: not known. What is not known is asked first, and where nobody answers only what he changed is kept:
 *  a state is given to a new entry alone. `entry` is missing in the answer as long as it is not known. */
export async function saveMangaOrKeep(mediaId: number, change: EntryChange, was: AlMangaEntry | null | undefined): Promise<{ entry?: AlMangaEntry; sent: boolean }> {
  const who = me(), guess = (): AlMangaEntry => ({ status: 'CURRENT', progress: 0, volumes: 0, score: 0, repeat: 0, ...was, ...change });
  const before = (): EntryChange | null => (was === undefined ? {} : was && (Object.fromEntries((Object.keys(change) as (keyof EntryChange)[]).map((k) => [k, was![k]])) as EntryChange));
  const held = (): { entry?: AlMangaEntry; sent: false } => ({ ...(was === undefined ? {} : { entry: guess() }), sent: false });
  // (That he has none was read a while ago: he may have put it on his list elsewhere since.)
  if (was === null && !change.status && entrySeen(mediaId, 60_000) !== null) was = undefined;
  // (An older change still waits: this one is laid over it and both go together, each over what it was made on.)
  if (pendingManga()[mediaId]) { keep(mediaId, change, before(), { own: was === undefined }); await flushManga(); /* (Also when the sign-in ended with it.) */ if (read()[who]?.[mediaId]) return held(); const e = entrySeen(mediaId, 60_000) ?? (was === undefined ? undefined : guess()); return { ...(e ? { entry: e } : {}), sent: true }; }
  try {
    if (was === undefined) was = await entryNow(mediaId, { prio: 0, tries: 1 });
    return { entry: await saveManga(mediaId, was || change.status ? change : { status: 'CURRENT', ...change }), sent: true };
  } catch (e) { if (!isLater(e) && !isAuth(e)) throw e; keep(mediaId, change, before(), { own: was === undefined, who }); flushSoon(); return held(); }
}
let flushing: Promise<void> | null = null; let timer = 0;
/** (A change kept because AniList held its answers goes by itself once it lets go.) */
function flushSoon(): void { if (typeof navigator !== 'undefined' && navigator.onLine === false) return; window.clearTimeout(timer); timer = window.setTimeout(() => void flushManga(), Math.max(3000, alQueue.paused() + 1000)); }
/** Sends what waits: each entry is read anew and only what is still true of the change is written. */
export function flushManga(): Promise<void> {
  if (flushing) return flushing; if (!trackingOn() || !Object.keys(pendingManga()).length) return Promise.resolve();
  const who = me(); let again = false;
  flushing = (async () => {
    for (const id of Object.keys(pendingManga())) {
      const p = read()[who]?.[id]; if (!p) continue; if (me() !== who || !trackingOn()) return;
      const done = (o?: { sent?: number; refused?: number }): void => { const s = read(), n = s[who]?.[id]; if (n && n.at === p.at) { delete s[who][id]; write(s); } else if (n) again = true; if (o) tell(o); };
      try { const rest = mergeChange(await entryNow(Number(id), { prio: 2 }), p); if (rest) await saveManga(Number(id), rest); done({ sent: Number(id) }); }
      catch (e) {
        if (isAuth(e) || !trackingOn()) return;
        // (Refused for good — the work is gone there, the change makes no sense to it —: let go, and said.)
        if (!isLater(e)) { done({ refused: Number(id) }); continue; }
        const k = faultKind(e); if (k === 'offline' || k === 'busy' || k === 'cut' || k === 'timeout') { again = k === 'busy'; return; }
        // (That AniList is away says nothing against this change. Answers that do are counted, and it is said when they were too many.)
        if (k === 'server') continue; const s = read(), n = s[who]?.[id]; if (n) { if (++n.tries >= TRIES) { done({ refused: Number(id) }); continue; } write(s); }
      }
    }
  })().finally(() => { flushing = null; if (again) flushSoon(); });
  return flushing;
}
window.addEventListener('online', () => void flushManga());
window.addEventListener('kt-al-account', () => void flushManga());
