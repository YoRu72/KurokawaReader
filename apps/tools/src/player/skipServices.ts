// The TV and film skip-time services, asked beside the anime one (segSources.ts timestampsProvider) for a title opened
// by its IMDb id: each a provider of its own (a voter of its own in segConsensus.ts), so a show or a film gets its
// intro, recap and credits even with no anime list id. Asked only when the switch in Settings → Player → Skipping is on
// (on by default), online, 4 s at most each; a failure is «nothing», and a service that errs is left alone 10 minutes.
// One of them takes a key of the viewer's own (optional: it answers without one too); none is kept in the code.
import type { Segment, SegKind } from './segments';
import { LOOKUP_TIMEOUT_MS, noAnswer, type Fetcher, type SegmentProvider, type SegQuery } from './segSources';

export type ServiceId = 'skipdb' | 'theintrodb' | 'introdb-app';
/** Their order (after the anime service): the first that has a kind supplies it, unless outvoted. */
export const SERVICES: ServiceId[] = ['skipdb', 'theintrodb', 'introdb-app'];
export const SERVICE_BASES: Record<ServiceId, string> = {
  skipdb: 'https://api.skipdb.tv/api/segments',
  theintrodb: 'https://api.theintrodb.org/v4/media',
  'introdb-app': 'https://api.introdb.app/segments',
};
export const COOL_MS = 10 * 60 * 1000;
/** A service's answer it is itself unsure of (under this) is left out. */
export const MIN_CONFIDENCE = 0.35;

const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const seg = (service: ServiceId, kind: SegKind, startMs: number, endMs: number, confidence = 0.8): Segment | null =>
  // (A start before the file's — a length-fit shift undone at an opening — is the file's start, not a reason to drop it.)
  Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs && endMs > 0 ? { kind, start: Math.max(0, startMs) / 1000, end: endMs / 1000, source: 'timestamps', service, confidence } : null;
const keep = (l: (Segment | null)[]): Segment[] => (l.filter(Boolean) as Segment[]).sort((a, b) => a.start - b.start);

type Raw = { start_ms?: unknown; end_ms?: unknown; match?: unknown; confidence?: unknown; adjusted?: unknown; offset_ms?: unknown } | null | undefined;
/** One answer as parts: { segments: { intro, recap, outro, preview } } in ms; a part matched «out-of-range» or under
 *  0.35 sure left out; a part the service moved to fit this file's length (adjusted, offset_ms) put back where it was —
 *  a length mismatch is usually at the file's end, not its start. */
export function readSkipDb(body: string): Segment[] {
  let j: { segments?: Record<string, Raw> } | null; try { j = JSON.parse(body); } catch { return []; }
  const s = j?.segments; if (!s || typeof s !== 'object') return [];
  const one = (r: Raw, kind: SegKind): Segment | null => {
    if (!r || r.match === 'out-of-range') return null;
    const c = num(r.confidence); if (Number.isFinite(c) && c < MIN_CONFIDENCE) return null;
    const shift = r.adjusted === true && Number.isFinite(num(r.offset_ms)) ? num(r.offset_ms) : 0;
    return seg('skipdb', kind, num(r.start_ms) - shift, num(r.end_ms) - shift, Number.isFinite(c) ? Math.min(1, c) : 0.8);
  };
  return keep([one(s.intro, 'intro'), one(s.recap, 'recap'), one(s.outro, 'outro'), one(s.preview, 'preview')]);
}
/** { intro: [{ start_ms, end_ms }], recap, credits, preview }: an open start is the file's start, an open end its end. */
export function readTheIntroDb(body: string, duration: number): Segment[] {
  let j: Record<string, unknown> | null; try { j = JSON.parse(body); } catch { return []; }
  if (!j || typeof j !== 'object') return [];
  const out: (Segment | null)[] = [];
  for (const [field, kind] of [['intro', 'intro'], ['recap', 'recap'], ['credits', 'outro'], ['preview', 'preview']] as [string, SegKind][]) {
    const spans = j[field]; if (!Array.isArray(spans)) continue;
    for (const x of spans as Raw[]) {
      if (!x) continue;
      const a = x.start_ms == null ? 0 : num(x.start_ms); const b = x.end_ms == null ? (duration > 0 ? Math.round(duration * 1000) : NaN) : num(x.end_ms);
      out.push(seg('theintrodb', kind, a, b));
    }
  }
  return keep(out);
}
/** { intro: { start_ms, end_ms }, recap, outro }. */
export function readIntroDbApp(body: string): Segment[] {
  let j: Record<string, Raw> | null; try { j = JSON.parse(body); } catch { return []; }
  if (!j || typeof j !== 'object') return [];
  return keep((([['intro', 'intro'], ['recap', 'recap'], ['outro', 'outro']]) as [string, SegKind][]).map(([f, k]) => (j?.[f] ? seg('introdb-app', k, num(j[f]?.start_ms), num(j[f]?.end_ms)) : null)));
}

/** The address asked, or null when the title is not one this service knows: an IMDb id; a series episode with its
 *  season and number (a film: neither; the last service has episodes only). */
export function serviceUrl(id: ServiceId, q: Pick<SegQuery, 'imdbId' | 'season' | 'episode' | 'film' | 'duration'>, base = SERVICE_BASES[id]): string | null {
  const tt = (q.imdbId ?? '').trim(); if (!/^tt\d+$/.test(tt)) return null;
  const ep = !q.film && q.season != null && q.episode != null && q.season >= 0 && q.episode > 0 ? { season: q.season, episode: q.episode } : null;
  if (!q.film && !ep) return null;
  if (id === 'introdb-app' && !ep) return null;
  const p = new URLSearchParams(); p.set('imdb_id', tt);
  if (ep) { p.set('season', String(ep.season)); p.set('episode', String(ep.episode)); }
  if (id === 'skipdb' && q.duration > 0) p.set('duration', String(Math.round(q.duration)));
  return `${base}?${p.toString()}`;
}

const cooling = new Map<string, number>();
export function clearServiceCooling(): void { cooling.clear(); }

/** The three services as providers. `key`: the viewer's own key for the one that takes one ('' — none). */
export function serviceProviders(o: { fetch: Fetcher; online?: () => boolean; key?: () => string; bases?: Partial<Record<ServiceId, string>>; now?: () => number }): SegmentProvider[] {
  const now = o.now ?? (() => Date.now());
  return SERVICES.map((id) => ({
    id: 'timestamps' as const,
    async find(q: SegQuery): Promise<Segment[]> {
      const url = serviceUrl(id, q, o.bases?.[id]); if (!url) return [];
      if (o.online && !o.online()) return noAnswer();
      const key = id === 'theintrodb' ? (o.key?.() ?? '').trim() : '';
      const coolKey = `${id}|${key}`; if ((cooling.get(coolKey) ?? 0) > now()) return noAnswer();
      try {
        const r = await o.fetch(url, { timeoutMs: LOOKUP_TIMEOUT_MS, ...(key ? { headers: { 'X-API-Key': key } } : {}) });
        if (r.status !== 200) { if (r.status === 404) return []; cooling.set(coolKey, now() + COOL_MS); return noAnswer(); }
        return id === 'skipdb' ? readSkipDb(r.body) : id === 'theintrodb' ? readTheIntroDb(r.body, q.duration) : readIntroDbApp(r.body);
      } catch { return noAnswer(); }
    },
  }));
}
