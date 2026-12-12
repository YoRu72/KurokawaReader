// Whether a stream is cached on a debrid service: what the services answered in the gathering (`StreamItem.cached`),
// else the add-on's own markers in its text ([RD+], ⚡, «RD download»…). The markers are ported from Harbor's
// src/lib/streams/cached.ts (MIT).
import type { DebridId } from '../debrid';

type Texts = { name?: string | null; title?: string | null; description?: string | null };
const TAGS = 'realdebrid|real-debrid|torbox|alldebrid|all-debrid|premiumize|debridlink|debrid-link|easydebrid|offcloud|rd|ad|pm|dl|tb|trb|oc|ed|pio|hl|putio';
export const UNCACHED_MARKER_RX = /\b(?:rd|ad|pm|dl|tb|oc)\s*download\b|\buncached\b|[⬇⏳⌛⏬🔽📥☁]/iu;
export const CACHED_MARKER_RX = /[⚡✅]/u;
export const DEBRID_TAG_RX = new RegExp(`\\[(?:${TAGS})(?:\\+|⚡|✅|⬇|⏳|\\]|\\s)`, 'iu');
/** A service's tag marked cached: «[RD+]», «[TB⚡]». */
const CACHED_TAG_RX = new RegExp(`\\[(${TAGS})(?:\\+|⚡|✅)`, 'iu');
const text = (s: Texts): string => `${s.name ?? ''} ${s.title ?? ''} ${s.description ?? ''}`;

export const hasUncachedMarker = (s: Texts): boolean => UNCACHED_MARKER_RX.test(text(s));
export const hasDebridMarker = (s: Texts): boolean => { const x = text(s); return DEBRID_TAG_RX.test(x) || UNCACHED_MARKER_RX.test(x) || CACHED_MARKER_RX.test(x); };
/** The add-on says it is cached (a service tag with «+», ⚡ or ✅), and nothing in it says not. */
export const markerCached = (s: Texts): boolean => { const x = text(s); return !UNCACHED_MARKER_RX.test(x) && (CACHED_TAG_RX.test(x) || CACHED_MARKER_RX.test(x)); };

export const DEBRID_SHORT: Record<DebridId, string> = { realdebrid: 'RD', alldebrid: 'AD', premiumize: 'PM', torbox: 'TB', debridlink: 'DL' };
const SHORT_OF: Record<string, string> = { realdebrid: 'RD', 'real-debrid': 'RD', alldebrid: 'AD', 'all-debrid': 'AD', premiumize: 'PM', torbox: 'TB', trb: 'TB', debridlink: 'DL', 'debrid-link': 'DL', easydebrid: 'ED', offcloud: 'OC', putio: 'PIO' };

/** The services that answered «cached» for this stream, in the services' order. */
export const cachedOn = (s: { cached?: Partial<Record<DebridId, boolean>> }): DebridId[] => (Object.keys(DEBRID_SHORT) as DebridId[]).filter((id) => s.cached?.[id] === true);
/** What a stream's badge shows: the short labels of the services that hold it (checked), else the one its marker
 *  names (RD, TB…; '' when the marker names none); null when not cached. */
export function cachedBadge(s: Texts & { cached?: Partial<Record<DebridId, boolean>> }): { short: string[]; checked: boolean } | null {
  const on = cachedOn(s); if (on.length) return { short: on.map((id) => DEBRID_SHORT[id]), checked: true };
  if (!markerCached(s)) return null;
  const tag = CACHED_TAG_RX.exec(text(s))?.[1]?.toLowerCase();
  return { short: tag ? [SHORT_OF[tag] ?? tag.toUpperCase()] : [], checked: false };
}
/** The stream service's own rule: a direct link it gave (only with a debrid key) unless it says «download», or a
 *  cached marker. */
export const releaseCached = (s: Texts & { url?: string | null }): boolean => (!!s.url && !hasUncachedMarker(s)) || markerCached(s);
