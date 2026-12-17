// What the stream list keeps of each source's answer, the same for every kind of source: the order (as given, by
// quality, by size), the lowest quality, how many at most (in all, and of each quality), a size range, and codecs
// left out. Applied to each source's group as it arrives (src/streams/gather.ts).
import type { StreamItem } from './parse';

export interface ChoicePrefs {
  sort: 'default' | 'quality' | 'size';
  /** The lowest resolution kept (0: any). A stream whose resolution is not known is kept. */
  minQuality: number;
  /** At most this many per source (0: no limit), and of each resolution (0: no limit). */
  maxResults: number; perResolution: number;
  /** Size range in GB (0: open); a stream whose size is not known is kept. */
  sizeMinGb: number; sizeMaxGb: number;
  codecsOut: ('hevc' | 'avc' | 'av1')[];
  /** How long an add-on is waited for (seconds); a slow add-on gets 22 s at least, any other 8 (./gather.ts). */
  timeoutSec: number;
}
export const CHOICE_DEFAULT: ChoicePrefs = { sort: 'default', minQuality: 0, maxResults: 0, perResolution: 0, sizeMinGb: 0, sizeMaxGb: 0, codecsOut: [], timeoutSec: 35 };
export const TIMEOUT_SEC_STEPS = [8, 15, 20, 30, 35, 45, 60, 90, 120];
// (Harbor's addons.ts: the add-ons known to be slow get 22 s at least, any other 8; the setting is the floor above.)
const SLOW_ADDON_RX = /mediafusion|comet|torrentio|knightcrawler|aiostreams|jackettio|torbox/i;
/** How long an add-on is waited for (ms): the setting, but never under 22 s for a known slow one or 8 s for any. */
export const addonTimeoutMs = (p: { name: string; id: string; code: string }, ceilSec: number): number => Math.max(SLOW_ADDON_RX.test(`${p.name} ${p.id} ${p.code}`) ? 22_000 : 8_000, ceilSec * 1000);
export const QUALITY_STEPS = [0, 360, 480, 720, 1080, 1440, 2160];
export const RESULT_STEPS = [0, 5, 10, 20, 50, 100];
export const PER_RES_STEPS = [0, 1, 2, 3, 5, 10];

export function normalizeChoice(p: Partial<ChoicePrefs> | undefined): ChoicePrefs {
  const x = { ...CHOICE_DEFAULT, ...(p ?? {}) };
  const num = (v: unknown, d: number, max: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(max, n) : d; };
  return { sort: x.sort === 'quality' || x.sort === 'size' ? x.sort : 'default', minQuality: QUALITY_STEPS.includes(Number(x.minQuality)) ? Number(x.minQuality) : 0,
    maxResults: Math.round(num(x.maxResults, 0, 1000)), perResolution: Math.round(num(x.perResolution, 0, 1000)), sizeMinGb: num(x.sizeMinGb, 0, 1e5), sizeMaxGb: num(x.sizeMaxGb, 0, 1e5),
    codecsOut: Array.isArray(x.codecsOut) ? x.codecsOut.filter((c) => c === 'hevc' || c === 'avc' || c === 'av1') : [],
    timeoutSec: TIMEOUT_SEC_STEPS.includes(Number(x.timeoutSec)) ? Number(x.timeoutSec) : 35 };
}
/** One source's streams as the list keeps them. */
export function applyChoice(items: StreamItem[], prefs: ChoicePrefs): StreamItem[] {
  const GB = 1024 ** 3; const lo = prefs.sizeMinGb * GB; const hi = prefs.sizeMaxGb * GB;
  let out = items.filter((s) => (!prefs.minQuality || !s.resolution || s.resolution >= prefs.minQuality)
    && (!s.size || ((!lo || s.size >= lo) && (!hi || s.size <= hi)))
    && (!s.codec || !prefs.codecsOut.includes(s.codec)));
  // (A stable sort: equals keep the source's own order.)
  if (prefs.sort === 'quality') out = out.map((s, i) => [s, i] as const).sort((a, b) => b[0].resolution - a[0].resolution || b[0].size - a[0].size || a[1] - b[1]).map((x) => x[0]);
  else if (prefs.sort === 'size') out = out.map((s, i) => [s, i] as const).sort((a, b) => b[0].size - a[0].size || a[1] - b[1]).map((x) => x[0]);
  if (prefs.perResolution) { const n = new Map<number, number>(); out = out.filter((s) => { const c = (n.get(s.resolution) ?? 0) + 1; n.set(s.resolution, c); return c <= prefs.perResolution; }); }
  if (prefs.maxResults) out = out.slice(0, prefs.maxResults);
  return out;
}
