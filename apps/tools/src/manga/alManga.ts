import { AL_STATUSES, alQueue, faultKind, gql, isAuth, isLater, linked, user, type AlDate, type AlStatus, type Net } from '../anilist';
import { alFacts, type AlMedia } from './facts';
import { inBites } from './hands';
import { adultOn } from './policy';
import { mangaPrefs } from './prefs';
import type { EntryWork, Work, WorkFacts } from './types';

export interface AlMangaEntry { id?: number; status: AlStatus; progress: number; volumes: number; score: number; repeat: number; startedAt?: AlDate; completedAt?: AlDate; notes?: string; private?: boolean; updatedAt?: number }
export type EntryChange = Partial<Omit<AlMangaEntry, 'id' | 'updatedAt'>>;
export interface AlMangaItem { id: number; facts: WorkFacts; entry?: AlMangaEntry | null; url: string }

const DATE = '{ year month day }';
const ENTRY = `id status progress progressVolumes score repeat notes private startedAt ${DATE} completedAt ${DATE} updatedAt`;
const CARD = `id idMal title { romaji english native userPreferred } synonyms coverImage { large extraLarge } bannerImage format status(version: 2) chapters volumes countryOfOrigin startDate { year month day } endDate { year month day } genres averageScore popularity isAdult siteUrl tags { name rank } staff(perPage: 6) { edges { role node { id name { full native alternative } } } }`;
const FULL = `${CARD} description(asHtml: false) relations { edges { relationType(version: 2) node { id type format isAdult genres title { userPreferred romaji } coverImage { large } } } }`;

type RawEntry = { id: number; status: AlStatus; progress?: number | null; progressVolumes?: number | null; score?: number | null; repeat?: number | null; notes?: string | null; private?: boolean | null; startedAt?: AlDate | null; completedAt?: AlDate | null; updatedAt?: number | null };
type Raw = AlMedia & { siteUrl?: string | null };
const dateOf = (d: AlDate | null | undefined): AlDate | undefined => (d && (d.year || d.month || d.day) ? { year: d.year ?? null, month: d.month ?? null, day: d.day ?? null } : undefined);
function entryOf(e: RawEntry | null | undefined): AlMangaEntry | null | undefined {
  if (!e) return e; if (!AL_STATUSES.includes(e.status)) return undefined;
  const out: AlMangaEntry = { id: e.id, status: e.status, progress: e.progress ?? 0, volumes: e.progressVolumes ?? 0, score: e.score ?? 0, repeat: e.repeat ?? 0 };
  const started = dateOf(e.startedAt), done = dateOf(e.completedAt); if (started) out.startedAt = started; if (done) out.completedAt = done;
  if (e.notes) out.notes = e.notes; if (e.private) out.private = true; if (e.updatedAt) out.updatedAt = e.updatedAt;
  return out;
}
const me = (): string => String(user()?.id ?? 0); export const accountNow = me;
export const trackingOn = (): boolean => linked() && mangaPrefs().tracking;
const account = (): string => (trackingOn() ? me() : '');
const refuse = (): never => { throw Object.assign(new Error('AniList: tracking is off'), { kind: 'off' }); };
const seen = new Map<number, { e: AlMangaEntry | null; at: number; who: string; n: number }>();
interface Asking { who: string; n: number }
let turn = 0; const asks = (): Asking => ({ who: account(), n: ++turn });
const heard = (id: number, e: AlMangaEntry | null | undefined, q: Asking): AlMangaEntry | null | undefined => {
  if (e === undefined || !q.who || q.who !== account()) return e; const had = seen.get(id); if (had && had.who === q.who && had.n > q.n) return had.e;
  seen.delete(id); seen.set(id, { e, at: Date.now(), ...q }); if (seen.size > 4000) seen.delete(seen.keys().next().value!); return e;
};
export function entrySeen(mediaId: number, within = 6e5): AlMangaEntry | null | undefined { const x = seen.get(mediaId); return x && x.who === account() && Date.now() - x.at < within ? x.e : undefined; }
const item = (m: Raw, facts = alFacts(m)): AlMangaItem => ({ id: m.id, facts, url: m.siteUrl ?? `https://anilist.co/manga/${m.id}` });
const told = (list: (Raw | null)[]): void => { if (list.some((m) => m?.staff?.edges?.length)) void import('./nameFeed').then((m) => { m.heardAniList(list); }).catch(() => undefined); };
const items = (list: (Raw | null)[] | null | undefined): AlMangaItem[] => (told(list ?? []), list ?? []).filter((m): m is Raw => !!m?.id && !!m.title).map((m) => item(m));

export type MangaSort = 'match' | 'trending' | 'popular' | 'score' | 'newest' | 'updated' | 'title';
const SORT: Record<MangaSort, string[]> = { match: ['SEARCH_MATCH'], trending: ['TRENDING_DESC', 'POPULARITY_DESC'], popular: ['POPULARITY_DESC'], score: ['SCORE_DESC', 'POPULARITY_DESC'], newest: ['START_DATE_DESC', 'POPULARITY_DESC'], updated: ['UPDATED_AT_DESC'], title: ['TITLE_ROMAJI'] };
const STATUS_OF: Record<NonNullable<Work['status']>, string> = { ongoing: 'RELEASING', finished: 'FINISHED', hiatus: 'HIATUS', cancelled: 'CANCELLED', upcoming: 'NOT_YET_RELEASED' };
const COUNTRY: Record<string, string> = { ja: 'JP', ko: 'KR', zh: 'CN' };
export interface MangaBrowse {
  q?: string; sort?: MangaSort; page?: number; perPage?: number;
  adult?: boolean | 'only';
  formats?: Work['format'][]; notFormats?: Work['format'][];
  origin?: string;
  status?: NonNullable<Work['status']>;
  genres?: string[]; notGenres?: string[]; tags?: string[]; notTags?: string[];
  from?: number; to?: number;
}
export interface MangaPage { items: AlMangaItem[]; more: boolean }
const formats = (f: Work['format'][] | undefined): string[] | undefined => (f?.length ? f.map((x) => (x === 'novel' ? 'NOVEL' : x === 'oneshot' ? 'ONE_SHOT' : 'MANGA')) : undefined);
const some = <T>(a: T[] | undefined): T[] | undefined => (a?.length ? a : undefined);
export async function searchManga(o: MangaBrowse, net?: Net): Promise<MangaPage> {
  const q = o.q?.trim() || undefined, adult = adultOn() ? o.adult : false; if (o.adult === 'only' && !adult) return { items: [], more: false };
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
export async function mangaById(id: number, net?: Net): Promise<AlMangaItem | null> {
  const d = await gql<{ Page: { media?: (Raw | null)[] | null } | null }>(`query ($id: Int) { Page(perPage: 1) { media(id: $id, type: MANGA) { ${FULL} } } }`, { id }, false, false, net);
  return items(d.Page?.media)[0] ?? null;
}
export async function mangaByIds(ids: readonly number[], net?: Net, by: 'al' | 'mal' = 'al'): Promise<AlMangaItem[]> {
  const want = [...new Set(ids)], out: AlMangaItem[] = [];
  for (let i = 0; i < want.length; i += 50) {
    const d = await gql<{ Page: { media?: (Raw | null)[] | null } | null }>(`query ($ids: [Int]) { Page(perPage: 50) { media(${by === 'al' ? 'id_in' : 'idMal_in'}: $ids, type: MANGA) { ${CARD} } } }`, { ids: want.slice(i, i + 50) }, false, false, net);
    out.push(...items(d.Page?.media));
  }
  return out;
}
export async function mangaByNames(names: readonly string[], net?: Net): Promise<WorkFacts[][]> {
  const l = names.slice(0, 10), card = CARD.replace('staff(perPage: 6)', 'staff(perPage: 4, sort: [RELEVANCE])').replace(' bannerImage', '').replace(' siteUrl', '');
  const d = await gql<Record<string, { media?: (Raw | null)[] | null } | null>>(`query (${l.map((_, i) => `$q${i}: String`).join(', ')}) { ${l.map((_, i) => `a${i}: Page(perPage: 4) { media(type: MANGA, search: $q${i}, sort: [SEARCH_MATCH]) { ...c } }`).join(' ')} } fragment c on Media { ${card} description(asHtml: false) }`, Object.fromEntries(l.map((x, i) => [`q${i}`, x])), false, false, net);
  return l.map((_, i) => items(d[`a${i}`]?.media).map((x) => x.facts));
}
export async function mangaRows(o: { adult?: boolean; origin?: string } = {}, net?: Net): Promise<{ trending: AlMangaItem[]; popular: AlMangaItem[]; top: AlMangaItem[]; fresh: AlMangaItem[] }> {
  const args = `type: MANGA, format_not_in: [NOVEL]${o.adult && adultOn() ? '' : ', isAdult: false'}${o.origin && COUNTRY[o.origin] ? `, countryOfOrigin: "${COUNTRY[o.origin]}"` : ''}`; const small = CARD.replace(/ staff\(.*$/, '');
  const row = (name: string, more: string): string => `${name}: Page(perPage: 20) { media(${args}, ${more}) { ${small}${name === 'trending' ? ' description(asHtml: false)' : ''} } }`;
  const d = await gql<Record<string, { media?: (Raw | null)[] | null } | null>>(`{ ${row('trending', 'sort: [TRENDING_DESC]')} ${row('popular', 'status: RELEASING, sort: [POPULARITY_DESC]')} ${row('top', 'sort: [SCORE_DESC]')} ${row('fresh', 'status: RELEASING, sort: [START_DATE_DESC], popularity_greater: 500')} }`, {}, false, false, net);
  return { trending: items(d.trending?.media), popular: items(d.popular?.media), top: items(d.top?.media), fresh: items(d.fresh?.media) };
}
export async function myManga(statuses?: AlStatus[], net?: Net): Promise<AlMangaItem[]> {
  const u = user(), mark = asks(); if (!u || !mark.who) return [];
  const d = await gql<{ MediaListCollection: { lists?: ({ entries?: (RawEntry & { media?: Raw | null } | null)[] | null } | null)[] | null } | null }>(`query ($user: Int${statuses?.length ? ', $status: [MediaListStatus]' : ''}) { MediaListCollection(userId: $user, type: MANGA${statuses?.length ? ', status_in: $status' : ''}, sort: [UPDATED_TIME_DESC]) { lists { entries { ${ENTRY} media { ${CARD} } } } } }`, { user: u.id, ...(statuses?.length ? { status: statuses } : {}) }, true, false, net);
  if (!d.MediaListCollection?.lists || mark.who !== account()) throw Object.assign(new Error('AniList: no list'), { kind: 'bad' });
  const by = new Map<number, RawEntry & { media: Raw }>();
  for (const l of d.MediaListCollection.lists) for (const e of l?.entries ?? []) if (e?.media?.id && !by.has(e.media.id)) by.set(e.media.id, e as RawEntry & { media: Raw });
  const list = [...by.values()], facts = await inBites(list, (e) => alFacts(e.media)); if (mark.who !== account()) throw Object.assign(new Error('AniList: no list'), { kind: 'bad' });
  return list.map((e, i): AlMangaItem => { const entry = heard(e.media.id, entryOf(e), mark); return { ...item(e.media, facts[i]), ...(entry !== undefined ? { entry } : {}) }; }).filter((x) => x.entry !== null).sort((a, b) => (b.entry?.updatedAt ?? 0) - (a.entry?.updatedAt ?? 0));
}
const about = new Map<number, EntryWork>(); export const entryAbout = (mediaId: number): EntryWork | undefined => about.get(mediaId);
export const aboutOf = (f: Pick<WorkFacts, 'status' | 'chapters' | 'volumes'>, title?: string): EntryWork => ({ ...(title ? { title } : {}), ...(f.status ? { status: f.status } : {}), ...(f.chapters ? { chapters: f.chapters } : {}), ...(f.volumes ? { volumes: f.volumes } : {}) });
export async function entryNow(mediaId: number, net?: Net): Promise<AlMangaEntry | null> {
  const mark = asks(); if (!mark.who) { if (linked()) refuse(); throw Object.assign(new Error('AniList: signed out'), { kind: 'auth' }); }
  const d = await gql<{ Page: { media?: (Raw & { mediaListEntry?: RawEntry | null } | null)[] | null } | null }>(`query ($id: Int) { Page(perPage: 1) { media(id: $id, type: MANGA) { id title { romaji english userPreferred } status(version: 2) chapters volumes mediaListEntry { ${ENTRY} } } } }`, { id: mediaId }, true, false, net);
  const m = d.Page?.media?.[0]; if (!m) throw Object.assign(new Error('AniList: not a manga'), { kind: 'bad', gone: true });
  if (m.title) about.set(mediaId, aboutOf(alFacts(m), (m.title as { userPreferred?: string | null }).userPreferred ?? m.title.english ?? m.title.romaji ?? undefined));
  if (m.mediaListEntry === undefined || mark.who !== account()) throw Object.assign(new Error('AniList: the entry was not told'), { later: true, kind: 'bad' });
  const e = entryOf(m.mediaListEntry); if (e === undefined) throw Object.assign(new Error('AniList: an entry not to be read'), { kind: 'bad' });
  return heard(mediaId, e, mark) as AlMangaEntry | null;
}

const whole = (n: number): number => Math.max(0, Math.floor(n));
const dateIn = (d: AlDate | undefined): AlDate | null => dateOf(d) ?? null;
const ARG: { [K in keyof Required<EntryChange>]: [name: string, type: string, value: (v: never) => unknown] } = {
  status: ['status', 'MediaListStatus', (v: AlStatus) => v], progress: ['progress', 'Int', (v: number) => whole(v)], volumes: ['progressVolumes', 'Int', (v: number) => whole(v)], score: ['score', 'Float', (v: number) => v], repeat: ['repeat', 'Int', (v: number) => whole(v)],
  startedAt: ['startedAt', 'FuzzyDateInput', (v: AlDate) => dateIn(v)], completedAt: ['completedAt', 'FuzzyDateInput', (v: AlDate) => dateIn(v)], notes: ['notes', 'String', (v: string) => v], private: ['private', 'Boolean', (v: boolean) => v],
};
export async function saveManga(mediaId: number, change: EntryChange): Promise<AlMangaEntry> {
  const used = (Object.keys(ARG) as (keyof EntryChange)[]).filter((k) => change[k] !== undefined), who = account() || refuse();
  const d = await gql<{ SaveMediaListEntry: RawEntry | null }>(`mutation ($mediaId: Int, ${used.map((k) => `$${ARG[k][0]}: ${ARG[k][1]}`).join(', ')}) { SaveMediaListEntry(mediaId: $mediaId, ${used.map((k) => `${ARG[k][0]}: $${ARG[k][0]}`).join(', ')}) { ${ENTRY} } }`,
    { mediaId, ...Object.fromEntries(used.map((k) => [ARG[k][0], (ARG[k][2] as (v: unknown) => unknown)(change[k])])) }, true, false, { prio: 0, tries: 1 });
  const e = entryOf(d.SaveMediaListEntry); if (!e) throw Object.assign(new Error('AniList: no entry'), { kind: 'bad' });
  heard(mediaId, e, { who, n: ++turn }); return e;
}
export async function removeManga(mediaId: number, entryId: number): Promise<void> {
  const who = account() || refuse(); await gql('mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }', { id: entryId }); heard(mediaId, null, { who, n: ++turn }); forget(mediaId);
}

export interface PendingChange { change: EntryChange; was: EntryChange | null; own?: (keyof EntryChange)[]; at: number; tries: number }
type Store = Record<string, Record<string, PendingChange>>;
const PENDING = 'kt.tmp.mangaAlWaits'; const TRIES = 40;
const read = (): Store => { try { const v = JSON.parse(localStorage.getItem(PENDING) ?? '{}') as Store; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
function write(s: Store): void { for (const u of Object.keys(s)) if (!Object.keys(s[u] ?? {}).length) delete s[u]; try { if (Object.keys(s).length) localStorage.setItem(PENDING, JSON.stringify(s)); else localStorage.removeItem(PENDING); } catch { } tell(); }
const tell = (detail?: { sent?: number; refused?: number }): void => { try { window.dispatchEvent(new CustomEvent('kt-manga-al', { detail })); } catch { } };
export const pendingManga = (): Record<string, PendingChange> => read()[me()] ?? {};
function forget(mediaId: number): void { const s = read(); if (s[me()]?.[mediaId]) { delete s[me()][mediaId]; write(s); } }
export function letGo(mediaId: number): () => void { const who = me(), had = read()[who]?.[mediaId]; forget(mediaId); return () => { if (!had) return; const s = read(); (s[who] ??= {})[mediaId] ??= had; write(s); flushSoon(); }; }
function keep(mediaId: number, change: EntryChange, was: EntryChange | null, o: { own?: boolean; who?: string } = {}): void {
  const s = read(), mine = (s[o.who ?? me()] ??= {}), had = mine[mediaId], own = [...(had?.own ?? []).filter((k) => !(k in change)), ...(o.own ? Object.keys(change) as (keyof EntryChange)[] : [])];
  mine[mediaId] = { change: { ...had?.change, ...change }, was: had ? (had.was && was ? { ...was, ...had.was } : had.was) : was, ...(own.length ? { own } : {}), at: Math.max(Date.now(), (had?.at ?? 0) + 1), tries: 0 }; write(s);
}
const sameDate = (a?: AlDate, b?: AlDate): boolean => (['year', 'month', 'day'] as const).every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));
export function mergeChange(now: AlMangaEntry | null, p: Pick<PendingChange, 'change' | 'was' | 'own'> & { at?: number }): EntryChange | null {
  let c = p.change; const was = p.was, his = (k: keyof EntryChange): boolean => !!p.own?.includes(k); const d = new Date(p.at ?? Date.now()), day: AlDate = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  const blind = c.status === 'COMPLETED' && !his('status') && !!was && was.status === undefined; if (blind) { const { startedAt: a, completedAt: b, ...rest } = c; if (a && b && sameDate(a, b) && !his('startedAt') && !his('completedAt')) c = rest; }
  if (!now) return c.status ? { ...(blind ? { startedAt: day, completedAt: day } : {}), ...c } : { status: 'CURRENT', ...(was && !Object.keys(was).length && !p.own?.length ? { startedAt: day } : {}), ...c };
  const again = now.status === 'REPEATING' && was?.status !== 'REPEATING' && was?.progress === undefined;
  const begun = c.status === undefined && now.status === 'PLANNING' && (c.progress ?? 0) > now.progress;
  const out: EntryChange = {}; let ahead = false;
  for (const k of ['progress', 'volumes', 'repeat'] as const) {
    const want = c[k]; if (want === undefined) continue; const from = was?.[k];
    if (his(k)) { if (whole(want) !== now[k]) out[k] = whole(want); continue; } if (again) continue;
    if (from !== undefined && want < from ? now[k] === from : want > now[k]) out[k] = whole(want); else if (now[k] > want) ahead = true;
  }
  if (c.status !== undefined && c.status !== now.status && (his('status') || (again ? false : was?.status !== undefined ? now.status === was.status : !ahead))) out.status = c.status;
  for (const k of ['score', 'notes', 'private'] as const) if (c[k] !== undefined && c[k] !== now[k] && (his(k) || (was?.[k] === undefined ? !now[k] : was[k] === now[k]))) (out as Record<string, unknown>)[k] = c[k];
  for (const k of ['startedAt', 'completedAt'] as const) if (c[k] !== undefined && !sameDate(c[k], now[k]) && (his(k) || (!again && sameDate(was?.[k], now[k])))) out[k] = c[k];
  if (blind && out.status && !now.completedAt && !c.completedAt) out.completedAt = day;
  if (begun && out.progress) { out.status = 'CURRENT'; if (!now.startedAt) out.startedAt = c.startedAt ?? day; }
  return Object.keys(out).length ? out : null;
}
export function keepManga(mediaId: number, change: EntryChange, who = me()): void { keep(mediaId, change, {}, { who }); flushSoon(); }
export async function saveMangaOrKeep(mediaId: number, change: EntryChange, was: AlMangaEntry | null | undefined): Promise<{ entry?: AlMangaEntry; sent: boolean }> {
  const who = me(), guess = (): AlMangaEntry => ({ status: 'CURRENT', progress: 0, volumes: 0, score: 0, repeat: 0, ...was, ...change });
  const before = (): EntryChange | null => (was === undefined ? {} : was && (Object.fromEntries((Object.keys(change) as (keyof EntryChange)[]).map((k) => [k, was![k]])) as EntryChange));
  const held = (): { entry?: AlMangaEntry; sent: false } => ({ ...(was === undefined ? {} : { entry: guess() }), sent: false });
  if (was === null && !change.status && entrySeen(mediaId, 60_000) !== null) was = undefined;
  if (pendingManga()[mediaId]) { keep(mediaId, change, before(), { own: was === undefined }); await flushManga(); if (read()[who]?.[mediaId]) return held(); const e = entrySeen(mediaId, 60_000) ?? (was === undefined ? undefined : guess()); return { ...(e ? { entry: e } : {}), sent: true }; }
  try {
    if (was === undefined) was = await entryNow(mediaId, { prio: 0, tries: 1 });
    return { entry: await saveManga(mediaId, was || change.status ? change : { status: 'CURRENT', ...change }), sent: true };
  } catch (e) { if (!isLater(e) && !isAuth(e)) throw e; keep(mediaId, change, before(), { own: was === undefined, who }); flushSoon(); return held(); }
}
let flushing: Promise<void> | null = null; let timer = 0;
function flushSoon(): void { if (typeof navigator !== 'undefined' && navigator.onLine === false) return; window.clearTimeout(timer); timer = window.setTimeout(() => void flushManga(), Math.max(3000, alQueue.paused() + 1000)); }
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
        if (!isLater(e)) { done({ refused: Number(id) }); continue; }
        const k = faultKind(e); if (k === 'offline' || k === 'busy' || k === 'cut' || k === 'timeout') { again = k === 'busy'; return; }
        if (k === 'server') continue; const s = read(), n = s[who]?.[id]; if (n) { if (++n.tries >= TRIES) { done({ refused: Number(id) }); continue; } write(s); }
      }
    }
  })().finally(() => { flushing = null; if (again) flushSoon(); });
  return flushing;
}
window.addEventListener('online', () => void flushManga());
window.addEventListener('kt-al-account', () => void flushManga());
