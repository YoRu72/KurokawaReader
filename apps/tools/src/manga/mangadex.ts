import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf, type Params } from './catalogue';
import type { Outline } from './chapters';
import { mdFacts, type MdManga } from './facts';
import { factsKept, isVerdict, verdictOf } from './keptRule';
import { isNever } from './policy';
import { quietFor } from './private';
import type { Work, WorkFacts } from './types';

export const mdQueue = queueOf('MangaDex', 200, 4, 3);
const md = makeCatalogue('MangaDex', 'https://api.mangadex.org', mdQueue);
export const mdGet = md.get;
export const mdClosed = (): number => md.closed();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RATED: Params = ['safe', 'suggestive', 'erotica', 'pornographic'].map((r) => ['contentRating[]', r] as const);
const WITH: Params = ['author', 'artist', 'cover_art', 'manga'].map((i) => ['includes[]', i] as const);
interface List<T> { data?: T[] | null; total?: number; limit?: number; offset?: number }
const whole = (m: Partial<MdManga> | null | undefined): m is MdManga => !!m?.id && !!m.attributes?.title;
const heard = (l: (Partial<MdManga> | null | undefined)[]): MdManga[] => { const ok = l.filter(whole); if (ok.length) void import('./nameFeed').then((m) => { m.heardMangaDex(ok); }).catch(() => undefined); return ok; };

export async function mdSearch(title: string, net?: Net, limit = 15): Promise<WorkFacts[]> {
  const q = title.trim(); if (!q) return [];
  const r = await md.get<List<MdManga>>('/manga', [['title', q], ['limit', limit], ['order[relevance]', 'desc'], ...WITH, ...RATED], net); return heard(r?.data ?? []).map(mdFacts);
}
interface Held extends Partial<MdManga> { verdict?: WorkFacts } const read = (m: Held | null): WorkFacts | null => m?.verdict ?? (whole(m) ? mdFacts(m) : null), said = (m: Held | null): WorkFacts | null => { heard([m]); return read(m); };
export async function mdById(id: string, net?: Net, later?: (f: WorkFacts) => void): Promise<WorkFacts | null> {
  if (!UUID.test(id)) return null;
  return said(await kept<Held | null>(`md:${id}`, 7, async () => (await md.get<{ data?: MdManga }>(`/manga/${id}`, WITH, net))?.data ?? null, { keep: (x) => { const f = read(x); return f && !x?.verdict && isNever(f) ? { id, verdict: verdictOf(f) } : x; }, empty: (x) => !!x && !x.verdict && !read(x)?.titles.length, quiet: net?.quiet, later: later && ((x) => { const f = said(x); if (f) later(f); }) }));
}
export async function mdByIds(ids: readonly string[], net?: Net): Promise<WorkFacts[]> {
  const want = [...new Set(ids)].filter((x) => UUID.test(x)), out: WorkFacts[] = [];
  for (let i = 0; i < want.length; i += 100) { const part = want.slice(i, i + 100); const r = await md.get<List<MdManga>>('/manga', [...part.map((x) => ['ids[]', x] as const), ['limit', 100], ...WITH, ...RATED], net); out.push(...heard(r?.data ?? []).map(mdFacts)); }
  return out;
}
export async function mdLast(ids: readonly string[], net?: Net): Promise<Map<string, string>> {
  const want = [...new Set(ids)].filter((x) => UUID.test(x)).slice(0, 100); if (!want.length) return new Map();
  const r = await md.get<List<{ id?: string; attributes?: { latestUploadedChapter?: string | null } | null }>>('/manga', [...want.map((x) => ['ids[]', x] as const), ['limit', 100], ...RATED], net);
  if (!r?.data) throw new Error('no answer'); return new Map(r.data.flatMap((m) => (m?.id ? [[m.id, m.attributes?.latestUploadedChapter ?? '']] as [string, string][] : [])));
}
const barred = new Map<string, { at: number; l: WorkFacts[] }>(), RUN = 6 * 3_600_000;
async function named(n: string, net?: Net): Promise<WorkFacts[]> {
  const k = n.toLowerCase(), had = barred.get(k); if (had && Date.now() - had.at < RUN) return had.l; const l = await mdSearch(n, net);
  barred.delete(k); if (l.some(isNever)) { barred.set(k, { at: Date.now(), l }); if (barred.size > 60) barred.delete(barred.keys().next().value!); } return l;
}
export async function mdOf(w: Pick<Work, 'titles' | 'ids'>, net?: Net, later?: (...f: WorkFacts[]) => void): Promise<WorkFacts[]> {
  if (w.ids.md?.length) return (await Promise.all(w.ids.md.map((id) => mdById(id, net, later)))).filter((x): x is WorkFacts => !!x);
  const main = w.titles.filter((t) => t.kind === 'main'), names = [...new Set([main.find((t) => t.lang?.endsWith('-Latn')), main.find((t) => t.lang === 'en'), ...main, ...w.titles].map((t) => t?.text).filter((x): x is string => !!x))].slice(0, 3); const seen = new Map<string, WorkFacts>();
  for (const n of names) {
    const got = await kept(`md:q:${n.toLowerCase()}`, 3, () => named(n, net), { keep: (l) => l.map(factsKept), holds: (l) => !l.some(isVerdict), quiet: quietFor(w, net), later: later && ((l) => later(...l)) }); for (const f of got) seen.set(f.at, f);
    if (got.some((f) => (w.ids.al && f.ids.al === w.ids.al) || (w.ids.mal && f.ids.mal === w.ids.mal))) break;
  }
  return [...seen.values()];
}

interface Aggregate { volumes?: Record<string, { volume?: string; chapters?: Record<string, { chapter?: string }> | { chapter?: string }[] }> | [] }
const by = (a: string, b: string): number => (Number(a) || 0) - (Number(b) || 0) || (a < b ? -1 : a > b ? 1 : 0);
export function outlineOf(a: Aggregate | null): Outline {
  return Object.entries(a?.volumes ?? {}).map(([k, v]) => ({ volume: v.volume ?? k, chapters: Object.values(v.chapters ?? {}).map((c) => c.chapter ?? 'none').sort(by) })).sort((x, y) => (x.volume === 'none' ? 1 : 0) - (y.volume === 'none' ? 1 : 0) || by(x.volume, y.volume));
}
export async function mdOutline(w: Pick<Work, 'ids' | 'editions'>, net?: Net): Promise<Outline> {
  const ids = [...new Set([w.editions.find((e) => e.id === 'main')?.md, ...w.editions.map((e) => e.md), ...(w.ids.md ?? [])])].filter((x): x is string => !!x); let first: Outline = [];
  for (const id of ids.slice(0, 3)) {
    const o = outlineOf(await kept(`md:agg:${id}`, 1, () => md.get<Aggregate>(`/manga/${id}/aggregate`, [], net), { quiet: quietFor(w, net) })); if (o.some((v) => v.volume !== 'none')) return o; if (!first.length) first = o;
  }
  return first;
}

export interface MdCover { id: string; manga: string; volume: string | null; file: string; lang: string; note?: string }
interface RawCover { id: string; attributes?: { volume?: string | null; fileName?: string; locale?: string | null; description?: string | null } | null; relationships?: { id: string; type: string }[] | null }
const MOST = 2000;
export async function mdCovers(ids: readonly string[], net?: Net): Promise<MdCover[]> {
  const want = ids.filter((x) => UUID.test(x)).sort(); if (!want.length) return [];
  return kept(`md:cov:${want.join(',')}`, 3, async () => {
    const out: MdCover[] = [];
    for (let offset = 0; offset < MOST; offset += 100) {
      const r = await md.get<List<RawCover>>('/cover', [...want.map((x) => ['manga[]', x] as const), ['limit', 100], ['offset', offset], ['order[volume]', 'asc']], net); const got = r?.data ?? [];
      for (const c of got) { const a = c.attributes, manga = c.relationships?.find((x) => x.type === 'manga')?.id; if (a?.fileName && manga) out.push({ id: c.id, manga, volume: a.volume ?? null, file: a.fileName, lang: a.locale ?? '', ...(a.description?.trim() ? { note: a.description.replace(/\s*\r?\n\s*/g, ' · ').trim() } : {}) }); }
      if (!got.length || offset + 100 >= (r?.total ?? 0)) break;
    }
    return out;
  }, { quiet: net?.quiet });
}
