// Where skip segments come from — each a provider with one question: «what parts has this episode?» —, asked in
// priority order and merged (segments.ts): the file's own chapters; a timestamp service at the address the user
// entered in Settings → Player → Skipping (EMPTY by default: then no service is asked at all), keyed by the anime's
// list id, the episode and the file's length; and our own audio fingerprint (a slot that piece P11 fills; it finds
// nothing yet). Answers are kept per title and episode for the session; a changed address forgets them.
import { merge, type Segment, type SegSource, type SegKind } from './segments';
import { chapterSegments, type Chapter } from './chapterKinds';

export interface SegQuery {
  /** The title and episode the answer is kept under. */ key: string;
  /** The anime's list id (AniList), its episode. */ listId?: number; episode?: number;
  duration: number; film: boolean; chapters: Chapter[];
  /** A local file (for the fingerprint). */ path?: string;
  /** The title's IMDb id (tt…) and season, for the TV and film services (skipServices.ts). */ imdbId?: string; season?: number;
}
export interface SegmentProvider { id: SegSource; find(q: SegQuery): Promise<Segment[]> }
export interface Fetcher { (url: string, o: { timeoutMs: number; headers?: Record<string, string> }): Promise<{ status: number; body: string }> }

export const LOOKUP_TIMEOUT_MS = 4000;

export const chaptersProvider: SegmentProvider = { id: 'chapters', find: async (q) => chapterSegments(q.chapters, q.duration) };

/** A service's type names → our kinds. */
export function kindOfType(type: string): { kind: SegKind; of?: 'intro' | 'outro' } | null {
  const x = String(type || '').toLowerCase().replace(/[_\s]+/g, '-');
  if (['op', 'intro', 'opening', 'new-intro'].includes(x)) return { kind: 'intro' };
  if (['ed', 'outro', 'ending', 'credits', 'new-credits', 'end-credits'].includes(x)) return { kind: 'outro' };
  if (['mixed-op', 'mixed-intro'].includes(x)) return { kind: 'mixed', of: 'intro' };
  if (['mixed-ed', 'mixed-credits', 'mixed-outro'].includes(x)) return { kind: 'mixed', of: 'outro' };
  if (x === 'recap') return { kind: 'recap' };
  if (['preview', 'next', 'next-preview'].includes(x)) return { kind: 'preview' };
  if (['post', 'post-credits', 'postcredits'].includes(x)) return { kind: 'post' };
  return null;
}
/** The address asked: the base with {list} {anilist} {mal} {episode} {duration} filled, or base/list/episode?duration=. */
export function lookupUrl(base: string, v: { listId: number; mal?: number; episode: number; duration: number }): string | null {
  const b = (base || '').trim(); if (!/^https?:\/\/[^\s]+$/i.test(b)) return null;
  const d = String(Math.round(v.duration));
  if (/\{(list|anilist|mal|episode|duration)\}/.test(b)) {
    if (/\{mal\}/.test(b) && !v.mal) return null;
    return b.replace(/\{(list|anilist)\}/g, String(v.listId)).replace(/\{mal\}/g, String(v.mal ?? '')).replace(/\{episode\}/g, String(v.episode)).replace(/\{duration\}/g, d);
  }
  return `${b.replace(/\/+$/, '')}/${v.listId}/${v.episode}?duration=${d}`;
}
/** An answer read: our shape ({ segments: [{ kind, start, end, confidence? }], duration? }) or the common one
 *  ({ found, results: [{ skipType, interval: { startTime, endTime }, episodeLength }] }). */
export function parseAnswer(body: string): Segment[] {
  let j: unknown; try { j = JSON.parse(body); } catch { return []; }
  const o = j as { found?: boolean; duration?: number; segments?: unknown[]; results?: unknown[] };
  const out: Segment[] = [];
  const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
  if (Array.isArray(o?.segments)) {
    for (const s of o.segments as { kind?: string; type?: string; start?: unknown; end?: unknown; confidence?: unknown; duration?: unknown }[]) {
      const k = kindOfType(s?.kind ?? s?.type ?? ''); if (!k) continue;
      const m = num(s.duration ?? o.duration); const c = num(s.confidence);
      out.push({ ...k, start: num(s.start), end: num(s.end), source: 'timestamps', confidence: Number.isFinite(c) ? c : Number.isFinite(m) ? 0.8 : 0.6, ...(Number.isFinite(m) ? { measuredOn: m } : {}) });
    }
  } else if (o?.found !== false && Array.isArray(o?.results)) {
    for (const r of o.results as { skipType?: string; interval?: { startTime?: unknown; endTime?: unknown }; episodeLength?: unknown }[]) {
      const k = kindOfType(r?.skipType ?? ''); if (!k || !r.interval) continue;
      const m = num(r.episodeLength);
      out.push({ ...k, start: num(r.interval.startTime), end: num(r.interval.endTime), source: 'timestamps', confidence: Number.isFinite(m) && m > 0 ? 0.8 : 0.6, ...(Number.isFinite(m) && m > 0 ? { measuredOn: m } : {}) });
    }
  }
  return out.filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start && s.start >= 0);
}

/** The timestamp service: asked only when an address is set, the title has a list id and an episode, and the
 *  device is online; 4 s at most; any failure is «nothing». */
export function timestampsProvider(o: { base: () => string; fetch: Fetcher; malOf?: (listId: number) => Promise<number | undefined>; online?: () => boolean }): SegmentProvider {
  return {
    id: 'timestamps',
    async find(q) {
      const base = o.base().trim(); if (!base || !q.listId || !q.episode) return [];
      if (o.online && !o.online()) return noAnswer();
      const mal = /\{mal\}/.test(base) && o.malOf ? await o.malOf(q.listId).catch(() => undefined) : undefined;
      const url = lookupUrl(base, { listId: q.listId, mal, episode: q.episode, duration: q.duration }); if (!url) return [];
      try { const r = await o.fetch(url, { timeoutMs: LOOKUP_TIMEOUT_MS }); return r.status === 200 ? parseAnswer(r.body) : r.status === 404 ? [] : noAnswer(); } catch { return noAnswer(); }
    },
  };
}

/** Our own audio fingerprint's slot (P11): nothing until it is filled. */
let fingerprint: SegmentProvider = { id: 'fingerprint', find: async () => [] };
export function setFingerprintProvider(p: SegmentProvider): void { fingerprint = p; clearSegmentCache(); }
export const fingerprintProvider = (): SegmentProvider => fingerprint;

/** A provider that could not ask (offline, timed out, failed, resting after a failure): «nothing» for now, not
 *  «nothing there» — the merged answer is then not kept, so the next time it is asked again. */
const unanswered = new WeakSet<Segment[]>();
export function noAnswer(): Segment[] { const a: Segment[] = []; unanswered.add(a); return a; }

const cache = new Map<string, Promise<Segment[]>>();
export function clearSegmentCache(): void { cache.clear(); }
/** Every provider asked (side by side), the answers merged; kept per title, episode, length and address. */
export function findSegments(q: SegQuery, providers: SegmentProvider[], salt = ''): Promise<Segment[]> {
  const k = `${q.key}|${Math.round(q.duration)}|${salt}`;
  const hit = cache.get(k); if (hit) return hit;
  const p = Promise.all(providers.map((pr) => pr.find(q).catch(() => noAnswer()))).then((lists) => {
    if (lists.some((l) => unanswered.has(l)) && cache.get(k) === p) cache.delete(k);
    return merge(lists, q.duration, q.film);
  });
  cache.set(k, p);
  return p;
}
