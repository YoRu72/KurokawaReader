// New episodes, looked for once for everybody who wants to know: the alerts (tv/alerts.ts), «only with subtitles»
// (tv/readyAlerts.ts), and the downloads that come by themselves of anime (anime/auto.ts) and of series (tv/auto.ts). A show is
// asked for when an episode of it was due, and else once a day: fifty anime are one question to AniList, a series one to
// its catalogue. An episode that is out and not yet to be had is looked for often in its first two days, then more and more
// rarely. Everything it touches comes in through `Doors`, so the tests ask nobody.
import type { AlertRec } from '../tv/alerts';
import type { AlertEp } from '../tv/extras';
import type { AutoRule } from '../anime/auto';
import type { Check, Ran } from './clock';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** Asked this long after the air time; a show with nothing due this often; so many in one question; so many one by one when AniList does not answer; between two rounds, and while an anime is out and not had yet. */
export const EPS = { after: 5 * MIN, daily: DAY - 10 * MIN, page: 50, singly: 10, every: HOUR, pending: 30 * MIN } as const;
/** How long an episode that is out and could not be had yet rests until it is looked for again, by how long it has been out. */
export const restFor = (age: number): number => (age < 2 * DAY ? 25 * MIN : age < 14 * DAY ? 6 * HOUR : DAY);

/** What one answer says of a show. `last`: the newest episode that is out (`season` 0 for an anime: it has none). */
export interface Light { next: number | null; season: number; last: number; lastAt?: number; adult?: boolean; eps: AlertEp[] }
/** What is kept of it. */
interface Kept { /** last asked */ at: number; next: number | null; s: number; e: number; /** when that one came out, or was first seen */ out?: number; a?: 1; /** last looked for to download */ tried?: number }
export interface Rule { id: string; season: number; episode: number; off?: boolean }
export interface Doors {
  now(): number; profile: string; adult: boolean; signal?: AbortSignal;
  alerts(): AlertRec[]; rules(): Rule[]; follows(): Rule[];
  /** Up to fifty anime in one question. */ anime(ids: string[]): Promise<Map<string, Light>>;
  one(id: string): Promise<Light | null>; series(id: string): Promise<Light | null>;
  notices(eps: Map<string, AlertEp[]>): Promise<number>; ready(): Promise<void>;
  fetchAnime(ids: Set<string>): Promise<number>; fetchSeries(ids: Set<string>): Promise<number>;
  /** What the manager shows of a rule: looked at now, the next one then. */ noted(kind: 'a' | 's', id: string, next: number | null): void;
}

const KEY = 'kt.tmp.checks.shows'; type Book = Record<string, Kept>;
export const book = (): Book => { try { const j = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Book; return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };
const keep = (b: Book): void => { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* full */ } };

type Wanted = Pick<Doors, 'profile' | 'alerts' | 'rules' | 'follows' | 'adult'>;
/** Everything somebody wants to know about, each show once: `a:` an anime, `s:` a series. (A work for adults rests while those are off, once it is known to be one.) */
function wanted(d: Wanted, b: Book): string[] {
  const out = new Set<string>(); for (const a of d.alerts()) out.add(`${a.kind === 'anime' ? 'a' : 's'}:${a.id}`); for (const r of d.rules()) if (!r.off) out.add(`a:${r.id}`); for (const r of d.follows()) if (!r.off) out.add(`s:${r.id}`);
  return [...out].filter((k) => d.adult || !b[`${d.profile}/${k}`]?.a);
}
export const dueNow = (k: Kept | undefined, now: number): boolean => !k || k.at > now || now - k.at >= EPS.daily || (k.next !== null && k.next + EPS.after <= now && k.at < k.next + EPS.after);
const behind = (r: Rule, k: Kept | undefined): boolean => !!k && !r.off && (k.s > r.season || (k.s === r.season && k.e >= r.episode)) && k.e > 0;
const hungry = (r: Rule, k: Kept | undefined, now: number): boolean => behind(r, k) && now - (k!.tried ?? 0) >= restFor(now - (k!.out ?? k!.at));

/** Between two rounds: nothing while nobody wants anything. */
export function everyOf(d: Wanted, now: number): number { const b = book(); if (!wanted(d, b).length) return 0; return d.rules().some((r) => { const k = b[`${d.profile}/a:${r.id}`]; return behind(r, k) && now - (k!.out ?? k!.at) < 2 * DAY; }) ? EPS.pending : EPS.every; }
/** The first thing that comes after `since`: an episode, or a show nobody has asked about yet. */
export function soonestOf(d: Wanted, since: number): number | null {
  const b = book(); let at: number | null = null;
  for (const w of wanted(d, b)) { const k = b[`${d.profile}/${w}`]; const t = !k ? since : k.next !== null ? k.next + EPS.after : null; if (t !== null && t >= since && (at === null || t < at)) at = t; } return at;
}

/** One round. `all`: asked for by hand. */
export async function look(d: Doors, all = false): Promise<Ran> {
  const now = d.now(), b = book(), pre = `${d.profile}/`; const names = wanted(d, b), mine = new Set(names.map((k) => pre + k)); const got = new Map<string, Light>(); let failed = 0, why: string | undefined;
  for (const k of Object.keys(b)) if (k.startsWith(pre) && !mine.has(k) && !b[k].a) delete b[k];
  const due = names.filter((k) => all || dueNow(b[pre + k], now)).sort((x, y) => (b[pre + x]?.at ?? 0) - (b[pre + y]?.at ?? 0));
  const take = (k: string, l: Light): void => {
    const had = b[pre + k], newer = !had || l.season > had.s || (l.season === had.s && l.last > had.e);
    // (An air time that has passed while the site still calls it the next one: asked again in half an hour, not tomorrow.)
    b[pre + k] = { at: now, next: l.next !== null && l.next + EPS.after <= now ? now + 30 * MIN - EPS.after : l.next, s: l.season, e: l.last, out: newer ? l.lastAt ?? now : had.out, ...(l.adult ? { a: 1 as const } : {}), ...(had?.tried && !newer ? { tried: had.tried } : {}) };
    if (!l.adult || d.adult) got.set(k, l);
  };
  const stopped = (): boolean => !!d.signal?.aborted; const cut = (): Ran => { keep(b); return { ended: 'cut' }; };
  // ---- the shows
  const anime = due.filter((k) => k.startsWith('a:')).map((k) => k.slice(2));
  for (let i = 0; i < anime.length; i += EPS.page) {
    if (stopped()) return cut(); const ids = anime.slice(i, i + EPS.page);
    try { const m = await d.anime(ids); for (const id of ids) { const l = m.get(id); if (l) take(`a:${id}`, l); } }
    catch (e) { // (AniList is away: one after another by the way that has a stand-in, the longest waiting first, the rest next time.)
      if (stopped()) return cut(); why = String((e as { kind?: string }).kind ?? 'source');
      for (const id of anime.slice(i, i + EPS.singly)) { if (stopped()) return cut(); const l = await d.one(id).catch(() => null); if (l) take(`a:${id}`, l); else failed++; } if (anime.length > i + EPS.singly) failed++; break;
    }
  }
  for (const k of due) if (k.startsWith('s:')) { if (stopped()) return cut(); const l = await d.series(k.slice(2)).catch(() => null); if (l) take(k, l); else { failed++; why ??= 'source'; } }
  keep(b);
  // ---- who wants to know
  let found = 0; if (got.size) found += await d.notices(new Map([...got].map(([k, l]) => [k, l.eps])));
  if (stopped()) return cut(); await d.ready().catch(() => undefined);
  const fetch = async (kind: 'a' | 's', rules: Rule[], go: (ids: Set<string>) => Promise<number>): Promise<void> => {
    const ids = new Set<string>(); for (const r of rules) { const k = b[`${pre}${kind}:${r.id}`]; if (!k || (k.a && !d.adult)) continue; if (all ? behind(r, k) : hungry(r, k, now)) { ids.add(r.id); k.tried = now; } else if (got.has(`${kind}:${r.id}`)) d.noted(kind, r.id, k.next); }
    if (ids.size && !stopped()) { keep(b); found += await go(ids); }
  };
  await fetch('a', d.rules(), d.fetchAnime); await fetch('s', d.follows(), d.fetchSeries);
  if (stopped()) return cut(); return failed && !got.size ? { ended: 'failed', why: why ?? 'source', found } : { ended: 'ok', found, ...(failed ? { why } : {}) };
}

/* ---------- the real doors ---------- */
/** Fifty shows and what aired of them lately, in one question. */
const MANY = 'query ($ids: [Int], $from: Int, $now: Int) { shows: Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id status episodes isAdult nextAiringEpisode { airingAt episode } } } aired: Page(perPage: 50) { airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $now, sort: TIME_DESC) { mediaId episode airingAt } } }';
type Air = { airingAt: number; episode: number };
export interface ManyAnswer { shows: { media: { id: number; status?: string; episodes?: number | null; isAdult?: boolean; nextAiringEpisode?: Air | null }[] } | null; aired: { airingSchedules: (Air & { mediaId: number })[] } | null }
/** An anime's episodes that are out: known up to the one before the next; without a next, all of a finished show. One with no
 *  date among the last days' is old (`at` 0: no news), except in a show that had none out before (all put out at once), and
 *  the last one where the dates given may not reach so far. */
export function animeLight(m: { status?: string; episodes?: number | null; isAdult?: boolean; next?: Air | null }, aired: Air[], undated: 'old' | 'all new' | 'last new' = 'old'): Light {
  const last = Math.min(5000, m.next ? m.next.episode - 1 : m.status === 'FINISHED' ? m.episodes ?? 0 : Math.max(0, ...aired.map((x) => x.episode))); const when = new Map(aired.map((x) => [x.episode, x.airingAt * 1000]));
  return { next: m.next ? m.next.airingAt * 1000 : null, season: 0, last, lastAt: when.get(last), ...(m.isAdult ? { adult: true } : {}), eps: Array.from({ length: last }, (_, i) => ({ key: `1:${i + 1}`, label: `E${i + 1}`, ...(when.has(i + 1) ? { at: when.get(i + 1) } : (undated === 'all new' && !aired.length) || (undated === 'last new' && i + 1 === last) ? {} : { at: 0 }) })) };
}
export function lightsOf(a: ManyAnswer, before: (id: number) => boolean): Map<string, Light> {
  const by = new Map<number, Air[]>(); for (const x of a.aired?.airingSchedules ?? []) if (x) by.set(x.mediaId, [...(by.get(x.mediaId) ?? []), x]);
  return new Map((a.shows?.media ?? []).filter(Boolean).map((m) => [String(m.id), animeLight({ ...m, next: m.nextAiringEpisode }, by.get(m.id) ?? [], before(m.id) ? 'all new' : 'old')]));
}
async function wantedNow(): Promise<Wanted> {
  const [{ getSettings }, P, A, L, AS] = await Promise.all([import('../settings'), import('../library/profiles'), import('../tv/alerts'), import('../tv/library'), import('../downloads/autoState')]); const on = (x: string): boolean => getSettings().addons.includes(x);
  return { profile: P.activeId(), adult: !!getSettings().animeAdult, alerts: A.alerts, rules: () => (on('anime') ? ((getSettings().animeAuto ?? []) as AutoRule[]).map((r) => ({ id: String(r.anilistId), season: 0, episode: r.next, off: !r.enabled || AS.limitReached(r) })) : []), follows: () => (on('tv') ? L.follows().map((f) => ({ id: f.id, season: f.season, episode: f.episode, off: !f.enabled || AS.limitReached(f, f.season) })) : []) };
}
async function doors(w: Wanted, signal: AbortSignal): Promise<Doors> {
  const [al, T, X, Au, TA] = await Promise.all([import('../anilist'), import('../tv/alerts'), import('../tv/extras'), import('../anime/auto'), import('../tv/auto')]);
  return {
    ...w, signal, now: () => Date.now(),
    async anime(ids) { const now = Math.floor(Date.now() / 1000), b = book(); return lightsOf(await al.gql<ManyAnswer>(MANY, { ids: ids.map(Number), from: now - 8 * 86400, now }, false, false, { signal, prio: 2 }), (id) => b[`${w.profile}/a:${id}`]?.e === 0); },
    async one(id) { const x = await al.media(Number(id), { signal, prio: 2 }), now = Date.now() / 1000; return animeLight({ status: x.status, episodes: x.episodes, isAdult: x.isAdult, next: x.nextAiring }, (x.schedule ?? []).filter((s) => s.airingAt <= now), 'last new'); },
    async series(id) { const m = await T.seriesOf(id); if (!m) return null; const { aired } = await import('../tv/cinemeta'), AS = await import('../downloads/autoState'); const eps = X.airedKeys(m.videos, (v) => aired(v)), top = eps[eps.length - 1]; const [s, e] = top ? top.key.split(':').map(Number) : [0, 0]; return { next: AS.nextUnaired((m.videos ?? []).filter((v) => v.season > 0).map((v) => v.released)), season: s, last: e, lastAt: top?.at, eps }; },
    notices: (eps) => T.checkAlerts(async (a) => eps.get(`${a.kind === 'anime' ? 'a' : 's'}:${a.id}`) ?? null), ready: T.checkReady,
    fetchAnime: (ids) => Au.checkRules(true, ids), fetchSeries: (ids) => TA.checkFollows(true, ids),
    noted: (kind, id, next) => (kind === 'a' ? Au.noteRule(Number(id), next) : TA.noteFollow(id, next)),
  };
}
/** The check the clock is given. What people want is read again each time it is asked for. */
export async function episodes(): Promise<Check> {
  const w = await wantedNow(); const { getSettings } = await import('../settings'); const live = (): Wanted => ({ ...w, adult: !!getSettings().animeAdult });
  return { id: 'episodes', own: true, every: () => everyOf(live(), Date.now()), soonest: (since) => soonestOf(live(), since), run: async ({ by, signal }) => look(await doors(live(), signal), by === 'tap') };
}
