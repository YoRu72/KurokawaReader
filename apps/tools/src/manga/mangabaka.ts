// MangaBaka: a catalogue that knows the ids the others use for the same work, and has covers in many languages. Only an
// extra: closed or failing, everything goes on without it. Its published limits: 30 searches a minute and 180 of anything
// else, five at once; kept well under here, since they count for everybody behind one address.
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf, type Params } from './catalogue';
import { mbFacts, mbShort, type MbMatch, type MbSeries } from './facts';
import { verdictOf } from './keptRule';
import { isNever } from './policy';
import { quietFor } from './private';
import { normTitle, readTitle } from './titles';
import type { Work, WorkFacts } from './types';

// (Three at once: one place is always kept from what nobody waits for, and one alone behind it was slower than the minute allows.)
const queue = queueOf('MangaBaka', 120, 5, 3); const searching = queueOf('MangaBaka search', 24, 4, 1);
const mb = makeCatalogue('MangaBaka', 'https://api.mangabaka.org/v1', queue), newer = makeCatalogue('MangaBaka match', 'https://api.mangabaka.org/v2', queue);
/** A search of its own making, in the searches' queue (askMangaBaka.ts). */
export const mbFind = (params: Params, net?: Net): Promise<{ data?: MbSeries[] | null; pagination?: { count?: number; next?: string | null } | null } | null> => mb.get('/series/search', params, net, searching);
export const mbClosed = (): number => mb.closed();
const live = <T extends Pick<MbSeries, 'id' | 'state' | 'merged_with'>>(s: T | null | undefined): s is T => !!s?.id && s.state !== 'deleted' && s.state !== 'merged' && !s.merged_with;

export async function mbSearch(title: string, net?: Net, limit = 10): Promise<WorkFacts[]> {
  const q = title.trim(); if (!q) return [];
  const r = await mb.get<{ data?: MbSeries[] | null }>('/series/search', [['q', q], ['limit', limit]], net, searching); return (r?.data ?? []).filter(live).map(mbFacts);
}
/* ---------- «which work is this?» ---------- */
// (Its newer question, for one name at a time but four times as often as a search. They call it unfinished: an answer that
// is not what it was in December 2026 is no fault of anybody's, and for a day the others are asked as if there were no such question.
// One name it will not take says nothing of the others: three in a row do.)
const ODD = 'kt.tmp.mbMatch', DAY = 864e5; let odd: number | undefined, bad = 0;
const strange = (): null => { bad = 0; odd = Date.now() + DAY; try { localStorage.setItem(ODD, String(odd)); } catch { /* full: for this run then */ } return null; };
/** Whether that question may be asked now. */
export function mbMatches(): boolean { if (odd === undefined) try { odd = Number(localStorage.getItem(ODD)) || 0; } catch { odd = 0; /* no storage */ } const left = odd! - Date.now(); return !(left > 0 && left <= DAY) && !newer.closed(); }
/** The name as it is asked for: what is written behind it — «[Official]», «(Color)» — is of the entry, not of the work, and with it nothing is found. */
export const askedAs = (name: string): string => readTitle(name).base.trim() || name.trim();
/** The entries that may be meant by a name, whoever they are for: names, makers, years and the numbers of others, but neither
 *  tags nor a cover (`brief`). Null: nobody can say in this way now. `k`: the names of the work, folded; of ten entries that
 *  come most are only called something like it, and those are not read any further. */
export async function mbMatch(name: string, net?: Net, k?: ReadonlySet<string>): Promise<WorkFacts[] | null> {
  const q = askedAs(name); if (!q) return []; if (!mbMatches()) return null; let r: { data?: unknown } | null;
  try { r = await newer.get<{ data?: unknown }>('/series/match', [['q', q]], net); } catch (e) { if ((e as { kind?: string }).kind === 'bad') return ++bad > 2 ? strange() : null; throw e; }
  if (!r || !Array.isArray(r.data)) return strange(); bad = 0; const l = r.data as (MbMatch | null)[], dead = (s: MbMatch | null): boolean => typeof s?.id === 'number' && !live(s), names = (s: MbMatch | null): string[] => (typeof s?.id === 'number' && Array.isArray(s.titles) ? s.titles.flatMap((t) => (typeof t?.title === 'string' ? [t.title] : [])) : []);
  if (l.length && !l.some((s) => dead(s) || names(s).length)) return strange();
  const mine = (s: MbMatch): boolean => !k || names(s).some((t) => k.has(normTitle(t)) || (/[([（【]/.test(t) && k.has(normTitle(readTitle(t).base)))); return l.filter(live).filter(mine).map(mbShort).filter((f): f is WorkFacts => !!f);
}

/** Of one that is never shown it is written down that it is one, and nothing else (keptRule.ts). `as`: the number it was asked
 *  for by, which finds it again. */
interface Held extends MbSeries { verdict?: WorkFacts } const facts = (s: Held): WorkFacts => s.verdict ?? mbFacts(s);
const mayStay = (s: Held, as: WorkFacts['ids'] = {}): Held => { if (s.verdict) return s; const f = mbFacts(s); return isNever(f) ? { id: s.id, state: s.state, merged_with: s.merged_with, verdict: verdictOf({ ...f, ids: { ...f.ids, ...as } }) } : trim(s); };
/** (What is read of an entry: a tenth of its fifty thousand letters.) */
const READ = ['id', 'state', 'merged_with', 'title', 'native_title', 'romanized_title', 'titles', 'authors', 'artists', 'description', 'year', 'status', 'type', 'original_language', 'content_rating', 'total_chapters', 'final_volume', 'genres', 'published', 'publishers'] as const satisfies readonly (keyof MbSeries)[];
const trim = (s: MbSeries): MbSeries => ({ ...(Object.fromEntries(READ.map((k) => [k, s[k]])) as Pick<MbSeries, typeof READ[number]>), cover: s.cover && { raw: { url: s.cover.raw?.url }, x350: { x1: s.cover.x350?.x1 } }, source: s.source && Object.fromEntries(Object.entries(s.source).map(([k, v]) => [k, v && { id: v.id }])), tags: [...new Set([...(s.tags ?? []), ...(s.tags_v2 ?? []).map((t) => t?.name)].filter((t): t is string => !!t))] });
const KEPT = 7, nameless = (s: Held | null): boolean => live(s) && !facts(s).titles.length && !s.verdict;
/** `later`: an old answer will do, and what comes behind it is told (catalogue.ts kept). */
export async function mbById(id: number, net?: Net, later?: (f: WorkFacts) => void, hops = 3): Promise<WorkFacts | null> {
  const s = await kept<Held | null>(`mb:${id}`, KEPT, async () => (await mb.get<{ data?: MbSeries }>(`/series/${id}`, [], net))?.data ?? null, { keep: (x) => x && mayStay(x), empty: nameless, quiet: net?.quiet, later: later && ((x) => { if (live(x)) later(facts(x)); }) }); if (!s) return null;
  // (Two entries of one work were joined: the one that is left.)
  if (s.merged_with && hops > 0) return mbById(s.merged_with, net, later, hops - 1);
  return live(s) ? facts(s) : null;
}
/** The numbers of others it knows a work by, and what it calls them. */
export const MB_SITES = [['al', 'anilist'], ['mal', 'my-anime-list'], ['mu', 'manga-updates'], ['kt', 'kitsu']] as const;
/** What it has of a work, by any id known of it. Null: it does not know them. */
export async function mbOf(w: Pick<Work, 'ids'>, net?: Net, later?: (f: WorkFacts) => void): Promise<WorkFacts | null> {
  if (w.ids.mb) return mbById(w.ids.mb, net, later);
  for (const [k, site] of MB_SITES) {
    const id = w.ids[k]; if (!id) continue;
    const list = await kept<Held[]>(`mb:${site}:${id}`, KEPT, async () => (await mb.get<{ data?: { series?: MbSeries[] | null } }>(`/source/${site}/${encodeURIComponent(id)}`, [], net))?.data?.series ?? [], { keep: (l) => l.map((x) => mayStay(x, { [k]: id })), empty: (l) => l.every((x) => nameless(x)), holds: (l) => k === 'al' || !l.some((x) => x.verdict), quiet: quietFor(w, net), later: later && ((l) => { const x = l.find(live); if (x) later(facts(x)); }) });
    const s = list.find(live); if (s) return facts(s); const moved = list.find((x) => x.merged_with)?.merged_with; if (moved) return mbById(moved, net, later);
  }
  return null;
}

export interface MbImage { id: number; index?: string | null; type?: string | null; language?: string | null; note?: string | null; content_rating?: string | null; hashes?: { sha256?: string | null } | null; image?: { raw?: { url?: string | null; width?: number | null; height?: number | null } | null; x250?: { x1?: string | null } | null; x350?: { x1?: string | null } | null } | null }
// (One Piece has 1,073 pictures: 22 pages.)
const PAGES = 40;
/** Every picture it has of a series, all the pages of the list. */
export async function mbImages(id: number, net?: Net): Promise<MbImage[]> {
  return kept(`mb:img:${id}`, 7, async () => {
    const out: MbImage[] = [];
    for (let page = 1; page <= PAGES; page++) { const r = await mb.get<{ data?: MbImage[] | null; pagination?: { next?: string | null } | null }>(`/series/${id}/images`, [['limit', 50], ['page', page]], net); out.push(...(r?.data ?? [])); if (!r?.data?.length || !r.pagination?.next) break; }
    return out;
  }, { quiet: net?.quiet });
}
