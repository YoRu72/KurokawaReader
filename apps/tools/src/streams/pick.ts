// Picking a stream by itself: the settings (off by default — «I choose»), which streams may be picked (the scope,
// the add-ons or plugins ticked, only what can be played here), the first one or the first whose text matches a
// pattern (checked off the page, within a time budget), the release group of the last episode preferred, the last
// link reused for a while, and the next stream to try when the picked one does not start (never one before it).
import { getSettings } from '../settings';
import { matchTexts } from './regexMatch';
import { playbackId, type StreamItem } from './parse';
import { untrusted } from './trust';
import { placeOf } from '../releases/favourites';
import type { Place } from '../releases/groups';
import { groupsOfStream } from '../releases/ofTitle';
import { rankBest, bluRayPick, favouredFirst, scoreStream, streamText, type ScoreOpts } from './score';
import { bluRayFirst } from './bluray';
import { byMode, type StreamMode } from './mode';
import { isDead } from './dead';

/** I choose; the first stream; the first matching a pattern; the best by score (./score.ts: cached first, never a cam by choice). */
export type PickMode = 'MANUAL' | 'FIRST_STREAM' | 'REGEX_MATCH' | 'BEST';
export type PickScope = 'ALL_SOURCES' | 'INSTALLED_ADDONS_ONLY' | 'ENABLED_PLUGINS_ONLY';
export const UNLIMITED = 2147483647;
export const TIMEOUT_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 30, UNLIMITED];
export const CACHE_HOURS = [1, 2, 3, 6, 12, 24, 48, 72, 168];
/** With no limit on the wait, the list is shown after this long all the same. */
export const HARD_TIMEOUT_MS = 60_000;
export interface PickPrefs {
  streamAutoPlayMode: PickMode; streamAutoPlaySource: PickScope;
  streamAutoPlaySelectedAddons: string[]; streamAutoPlaySelectedPlugins: string[];
  streamAutoPlayRegex: string; streamAutoPlayTimeoutSeconds: number;
  streamAutoPlayNextEpisodeEnabled: boolean; streamAutoPlayNextEpisodeFallbackEnabled: boolean;
  streamAutoPlayPreferBingeGroup: boolean; streamAutoPlayReuseBingeGroup: boolean;
  streamAutoPlayFallbackOnFailure: boolean; streamAutoPlayFallbackMaxSources: number; streamAutoPlayFallbackStartupTimeoutSeconds: number;
  streamReuseLastLinkEnabled: boolean; streamReuseLastLinkCacheHours: number;
  preloadNextEpisodeSources: boolean;
  /** A torrent cached on a debrid service played from the service, not peer to peer. */
  streamDebridCached: boolean;
  /** Which kind of stream: both, direct and debrid only, peer to peer only (./mode.ts). */
  streamMode: StreamMode;
  /** Best by score: the sources higher in the user's order first (./score.ts rankBest's byOrder). */
  streamFollowOrder: boolean;
  /** The connection's speed (Mbps) the best pick keeps within; 0 none. */
  streamBandwidthMbps: number;
}
export const BANDWIDTH_STEPS = [0, 5, 10, 25, 50, 100, 300, 1000];
export const PICK_DEFAULT: PickPrefs = {
  streamAutoPlayMode: 'MANUAL', streamAutoPlaySource: 'ALL_SOURCES', streamAutoPlaySelectedAddons: [], streamAutoPlaySelectedPlugins: [],
  streamAutoPlayRegex: '', streamAutoPlayTimeoutSeconds: 3, streamAutoPlayNextEpisodeEnabled: false, streamAutoPlayNextEpisodeFallbackEnabled: true,
  streamAutoPlayPreferBingeGroup: true, streamAutoPlayReuseBingeGroup: false,
  streamAutoPlayFallbackOnFailure: false, streamAutoPlayFallbackMaxSources: 3, streamAutoPlayFallbackStartupTimeoutSeconds: 15,
  streamReuseLastLinkEnabled: false, streamReuseLastLinkCacheHours: 24, preloadNextEpisodeSources: false, streamDebridCached: true,
  streamMode: 'both', streamFollowOrder: false, streamBandwidthMbps: 0,
};
const nearest = (v: number, steps: number[]) => steps.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), steps[0]);
/** Stored settings brought into their allowed values (a wait snapped to the nearest step). */
export function normalizePick(p: Partial<PickPrefs> | undefined): PickPrefs {
  const x = { ...PICK_DEFAULT, ...(p ?? {}) }; const b = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const n = Number(x.streamAutoPlayTimeoutSeconds);
  return {
    streamAutoPlayMode: (['MANUAL', 'FIRST_STREAM', 'REGEX_MATCH', 'BEST'] as const).includes(x.streamAutoPlayMode) ? x.streamAutoPlayMode : 'MANUAL',
    streamAutoPlaySource: (['ALL_SOURCES', 'INSTALLED_ADDONS_ONLY', 'ENABLED_PLUGINS_ONLY'] as const).includes(x.streamAutoPlaySource) ? x.streamAutoPlaySource : 'ALL_SOURCES',
    streamAutoPlaySelectedAddons: Array.isArray(x.streamAutoPlaySelectedAddons) ? x.streamAutoPlaySelectedAddons.filter((v) => typeof v === 'string') : [],
    streamAutoPlaySelectedPlugins: Array.isArray(x.streamAutoPlaySelectedPlugins) ? x.streamAutoPlaySelectedPlugins.filter((v) => typeof v === 'string') : [],
    streamAutoPlayRegex: typeof x.streamAutoPlayRegex === 'string' ? x.streamAutoPlayRegex : '',
    streamAutoPlayTimeoutSeconds: Number.isFinite(n) ? (n >= UNLIMITED ? UNLIMITED : nearest(n, TIMEOUT_STEPS)) : 3,
    streamAutoPlayNextEpisodeEnabled: b(x.streamAutoPlayNextEpisodeEnabled, false), streamAutoPlayNextEpisodeFallbackEnabled: b(x.streamAutoPlayNextEpisodeFallbackEnabled, true),
    streamAutoPlayPreferBingeGroup: b(x.streamAutoPlayPreferBingeGroup, true), streamAutoPlayReuseBingeGroup: b(x.streamAutoPlayReuseBingeGroup, false),
    streamAutoPlayFallbackOnFailure: b(x.streamAutoPlayFallbackOnFailure, false),
    streamAutoPlayFallbackMaxSources: Math.max(1, Math.min(10, Math.round(Number(x.streamAutoPlayFallbackMaxSources) || 3))),
    streamAutoPlayFallbackStartupTimeoutSeconds: Math.max(5, Math.min(45, Math.round((Number(x.streamAutoPlayFallbackStartupTimeoutSeconds) || 15) / 5) * 5)),
    streamReuseLastLinkEnabled: b(x.streamReuseLastLinkEnabled, false),
    streamReuseLastLinkCacheHours: Math.max(1, Math.min(168, Math.round(Number(x.streamReuseLastLinkCacheHours) || 24))),
    preloadNextEpisodeSources: b(x.preloadNextEpisodeSources, false), streamDebridCached: b(x.streamDebridCached, true),
    streamMode: x.streamMode === 'addons' || x.streamMode === 'p2p' ? x.streamMode : 'both', streamFollowOrder: b(x.streamFollowOrder, false),
    streamBandwidthMbps: BANDWIDTH_STEPS.includes(Number(x.streamBandwidthMbps)) ? Number(x.streamBandwidthMbps) : 0,
  };
}
export const pickPrefs = (): PickPrefs => normalizePick(getSettings().streamPick);
/** «Blu-ray first» (Settings → Streaming; the anime settings show the same switch). */
export const bluRayFirstSetting = (): boolean => { try { return !!getSettings().bluRayFirst; } catch { return false; } };

/* ---------- the pattern ---------- */
export const REGEX_MAX = 300;
/** Patterns offered to start from (case-insensitive, over the source's name, the stream's name, label, description
 *  and address). `label` is shown as it is unless `key` names a translated label. */
export const REGEX_PRESETS: { id: string; label: string; key?: string; pattern: string }[] = [
  { id: '2160', label: '2160p / 4K', pattern: '\\b(2160p|4k|uhd)\\b' },
  { id: '1080', label: '1080p', pattern: '\\b1080p\\b' },
  { id: '720', label: '720p', pattern: '\\b720p\\b' },
  { id: 'best', label: '4K or 1080p', pattern: '\\b(2160p|4k|1080p)\\b' },
  { id: 'hevc', label: 'HEVC', pattern: '\\b(hevc|x265|h\\.?265)\\b' },
  { id: 'avc', label: 'H.264', pattern: '\\b(avc|x264|h\\.?264)\\b' },
  { id: 'remux', label: 'Remux', pattern: '\\bremux\\b' },
  { id: 'web', label: 'WEB', pattern: '\\bweb-?(dl|rip)?\\b' },
  { id: 'hdr', label: 'HDR', pattern: '\\b(hdr|hdr10|dv|dolby ?vision)\\b' },
  { id: 'dual', label: 'Dual audio', key: 'streamPresetDual', pattern: '\\b(dual|multi)[ ._-]?audio\\b' },
  { id: 'cached', label: 'Cached links', key: 'streamPresetCached', pattern: '\\[[a-z]{2,3}\\+\\]' },
  { id: 'nocam', label: 'No camera copies', key: 'streamPresetNoCam', pattern: '^(?!.*\\b(cam|camrip|hdcam|ts|telesync|hdts|tc|scr|screener)\\b).+' },
];
/** Why a pattern cannot be used ('' when it can): empty or without a letter or digit, too long, not valid, or
 *  built so that one text could take it very long (a repeated group that itself repeats). */
export function regexProblem(pattern: string): '' | 'empty' | 'long' | 'invalid' | 'complex' {
  const p = pattern.trim(); if (!p || !/[\p{L}\p{N}]/u.test(p)) return 'empty';
  if (p.length > REGEX_MAX) return 'long';
  try { new RegExp(p, 'i'); } catch { return 'invalid'; }
  return nestedRepeat(p) ? 'complex' : '';
}
export const regexConfigured = (pattern: string): boolean => regexProblem(pattern) === '';
/** A group with a repeat inside that is repeated itself — «(a+)+», «(x*)*», «(a|b+){2,}» —, or a back-reference. */
function nestedRepeat(p: string): boolean {
  const stack: boolean[] = []; let inClass = false;
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\') { if (/[1-9k]/.test(p[i + 1] ?? '') && !inClass) return true; i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c === '(') { stack.push(false); continue; }
    if (c === ')') { const had = stack.pop() ?? false; const nx = p[i + 1] ?? ''; if (had && (nx === '+' || nx === '*' || nx === '{')) return true; if (had && stack.length) stack[stack.length - 1] = true; if ((nx === '+' || nx === '*' || nx === '{') && stack.length) stack[stack.length - 1] = true; continue; }
    if ((c === '+' || c === '*' || c === '{') && stack.length) stack[stack.length - 1] = true;
  }
  return false;
}
/** Words a pattern's negative look-aheads leave out — «(?!.*\b(cam|ts)\b)» → cam, ts — checked again as whole words. */
export function exclusionWords(pattern: string): string[] {
  const out: string[] = []; const re = /\(\?!/g; let m: RegExpExecArray | null;
  while ((m = re.exec(pattern))) {
    let depth = 1; let i = m.index + 3; for (; i < pattern.length && depth; i++) { if (pattern[i] === '\\') { i++; continue; } if (pattern[i] === '(') depth++; else if (pattern[i] === ')') depth--; }
    const inner = pattern.slice(m.index + 3, i - 1).replace(/\\[bBdDsSwW]/g, ' ').replace(/[.*+?^${}()[\]\\]/g, ' ');
    for (const w of inner.split('|')) { const x = w.trim(); if (/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(x)) out.push(x.toLowerCase()); }
  }
  return [...new Set(out)];
}
/** The text a pattern is matched against: source, name, label, description, address. */
export const searchText = (s: StreamItem): string => [s.sourceName, s.name, s.release?.title, s.title, s.description, s.url].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 4000);

/* ---------- which streams may be picked ---------- */
/** Whether a stream can be started here without the user: a direct address, or a torrent when this device streams
 *  torrents. Outside addresses, video ids, NZBs and client-resolved links are never picked by themselves. */
export const isPlayable = (s: StreamItem, env: { torrents: boolean }): boolean => (!!s.url && /^https?:/i.test(s.url)) || (!!s.infoHash && env.torrents && !s.url);
const inPickScope = (s: StreamItem, scope: PickScope) => (scope === 'ALL_SOURCES' ? true : scope === 'ENABLED_PLUGINS_ONLY' ? s.sourceKind === 'plugin' : s.sourceKind !== 'plugin');
const ticked = (s: StreamItem, p: PickPrefs) => (s.sourceKind === 'plugin' ? !p.streamAutoPlaySelectedPlugins.length || p.streamAutoPlaySelectedPlugins.includes(s.sourceName) : !p.streamAutoPlaySelectedAddons.length || p.streamAutoPlaySelectedAddons.includes(s.sourceName));
/** Whether picking by itself is on at all: the last link reused, or the release group reused and preferred, or a
 *  mode other than «I choose» (a pattern only once one is set). */
export function isEffectivelyEnabled(p: PickPrefs): boolean {
  if (p.streamReuseLastLinkEnabled) return true;
  if (p.streamAutoPlayReuseBingeGroup && p.streamAutoPlayPreferBingeGroup) return true;
  return p.streamAutoPlayMode === 'FIRST_STREAM' || p.streamAutoPlayMode === 'BEST' || (p.streamAutoPlayMode === 'REGEX_MATCH' && regexConfigured(p.streamAutoPlayRegex));
}
/** For the next episode, played on from the last: «I choose» with next-episode playing or the release group on
 *  becomes «the first stream», from every source, with no other filter. */
export function effectivePrefs(p: PickPrefs, nextEpisode: boolean): PickPrefs {
  if (!nextEpisode || p.streamAutoPlayMode !== 'MANUAL' || !(p.streamAutoPlayNextEpisodeEnabled || p.streamAutoPlayPreferBingeGroup)) return p;
  return { ...p, streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlaySource: 'ALL_SOURCES', streamAutoPlaySelectedAddons: [], streamAutoPlaySelectedPlugins: [], streamAutoPlayRegex: '' };
}

/* ---------- the release group of the last episode ---------- */
export interface BingeRecord { group: string; filename?: string; infoHash?: string; at: number }
const BINGE = 'kt.stream.binge';
const readJson = <T>(k: string): T => { try { return (JSON.parse(localStorage.getItem(k) ?? '{}') ?? {}) as T; } catch { return {} as T; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
export const bingeOf = (parentId: string): BingeRecord | undefined => readJson<Record<string, BingeRecord>>(BINGE)[parentId];
/** Kept when a stream plays: its release group, file name and hash (one with no group is forgotten). */
export function saveBinge(parentId: string, s: Pick<StreamItem, 'bingeGroup' | 'filename' | 'infoHash'>): void {
  const all = readJson<Record<string, BingeRecord>>(BINGE);
  if (!s.bingeGroup?.trim()) delete all[parentId];
  else all[parentId] = { group: s.bingeGroup, ...(s.filename?.trim() ? { filename: s.filename } : {}), ...(s.infoHash?.trim() ? { infoHash: s.infoHash.toLowerCase() } : {}), at: Date.now() };
  const keys = Object.keys(all); if (keys.length > 300) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 300)) delete all[k];
  writeJson(BINGE, all);
}
/** A file name of one episode made the next one's: its season and episode numbers replaced (S01E02, 1x02), widths kept. */
export function nextFilename(name: string, season: number, episode: number): string {
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return name.replace(/([Ss])(\d{1,3})([ ._-]?[Ee])(\d{1,4})/, (_m, s, a: string, e, b: string) => `${s}${pad(season, a.length)}${e}${pad(episode, b.length)}`)
    .replace(/\b(\d{1,2})x(\d{2,3})\b/, (_m, a: string, b: string) => `${pad(season, a.length)}x${pad(episode, b.length)}`);
}
const normName = (s: string) => s.toLowerCase().replace(/[\s._-]+/g, ' ').trim();

/* ---------- the pick ---------- */
export interface PickCtx {
  prefs: PickPrefs; torrents: boolean;
  /** The last episode's release group (used only when it is preferred and reused), and the episode asked. */
  binge?: BingeRecord; season?: number; episode?: number;
  /** Played on from the previous episode (the next-episode rules). */
  nextEpisode?: boolean;
  /** Already tried (playback ids), and the last one tried: only streams after it are considered. */
  tried?: Set<string>; after?: string;
  /** The show's own names (a trailer word in them is not taken for a trailer). */
  titles?: string[];
  /** Whether a direct link is a stub (./preflight.ts): asked of each stream before failing over to it. */
  stub?: (s: StreamItem) => Promise<boolean>;
  /** What the best pick knows of the title and the user (its kind, date, length; the audio languages). */
  score?: ScoreOpts;
  /** «Blu-ray first» (the setting by default): a Blu-ray stream picked when one may be, the others after. */
  bluRay?: boolean;
  /** Where a release's groups stand among those he starred (his list by default). */
  favourites?: Place;
}
export interface PickResult { pick: StreamItem | null; ready: StreamItem[]; why?: 'manual' | 'none' | 'invalid' | 'slow'; binge?: boolean }
/** Picks made out of the streams' order (the last episode's release group, wherever it is): failing over from one
 *  looks at every stream not tried, not only those after it. */
const outOfOrder = new WeakSet<StreamItem>();
/** The stream to start among those gathered so far, by the settings; `pick` null when none may be (the list then). */
export async function pickStream(items: StreamItem[], ctx: PickCtx, match = matchTexts): Promise<PickResult> {
  const p = effectivePrefs(ctx.prefs, !!ctx.nextEpisode);
  // («Blu-ray first»: the Blu-ray streams moved ahead of the others, each side in the order the mode gives.)
  const bd = ctx.bluRay ?? bluRayFirstSetting(); const disc = <T extends StreamItem>(xs: T[]) => (bd ? bluRayFirst(xs, streamText) : xs);
  // (… and before that his favourite groups' ahead, where they are as right as the others — so what comes after the failed one says nothing of what was tried.)
  const place = ctx.favourites ?? placeOf('anime'), favs = (xs: StreamItem[]): StreamItem[] => favouredFirst(xs.map((s) => scoreStream(s, ctx.score)), place, ctx.score)?.map((x) => x.s) ?? xs, starred = items.some((s) => place(groupsOfStream(s)) < Infinity);
  let pool = items;
  // (Best by score: the order is the score's, so only what was tried is left out, not what comes before it. Otherwise
  // «after» the failed one in the order it was picked in: Blu-ray first, the Blu-ray streams ahead.)
  if (ctx.after && p.streamAutoPlayMode !== 'BEST' && !(starred && ctx.tried?.has(ctx.after))) { pool = disc(pool); const i = pool.findIndex((s) => playbackId(s) === ctx.after); if (i >= 0) pool = pool.slice(i + 1); }
  if (ctx.tried?.size) pool = pool.filter((s) => !ctx.tried!.has(playbackId(s)));
  // (A banner, a program or archive, a trailer, a fake group or a file under 5 MiB is never picked: ./trust.ts; nor
  // one that lately did not play: ./dead.ts. The kind of stream asked for — ./mode.ts — among what is left.)
  const cands = byMode(pool.filter((s) => inPickScope(s, p.streamAutoPlaySource) && ticked(s, p) && isPlayable(s, ctx) && !untrusted(s, ctx.titles) && !isDead(s)), p.streamMode);
  // (The last episode's release group: its file name made this episode's, then its hash, then the group alone.)
  let bingeHit: StreamItem | null = null;
  const b = p.streamAutoPlayPreferBingeGroup && p.streamAutoPlayReuseBingeGroup ? ctx.binge : undefined;
  if (b?.group) {
    const same = cands.filter((s) => s.bingeGroup === b.group);
    const want = b.filename && ctx.season !== undefined && ctx.episode !== undefined ? normName(nextFilename(b.filename, ctx.season, ctx.episode)) : '';
    bingeHit = (want ? same.find((s) => s.filename && normName(s.filename) === want) : undefined) ?? (b.infoHash ? same.find((s) => s.infoHash === b.infoHash) : undefined) ?? same[0] ?? null;
  }
  const bingeOnly = (p.streamAutoPlayMode === 'MANUAL' && !!b?.group) || (!!ctx.nextEpisode && p.streamAutoPlayPreferBingeGroup && (!p.streamAutoPlayNextEpisodeEnabled || !p.streamAutoPlayNextEpisodeFallbackEnabled));
  if (bingeHit) { outOfOrder.add(bingeHit); return { pick: bingeHit, ready: [bingeHit], binge: true }; }
  if (bingeOnly) return { pick: null, ready: [], why: 'none', binge: true };
  if (p.streamAutoPlayMode === 'MANUAL') return { pick: null, ready: [], why: 'manual' };
  if (p.streamAutoPlayMode === 'BEST') { const r = rankBest(cands, { ...ctx.score, bandwidth: p.streamBandwidthMbps, byOrder: p.streamFollowOrder, favourites: place }); const top = bd ? bluRayPick(r) : r.primary; const ready = top ? [top, ...disc(r.all.map((x) => x.s).filter((x) => x !== top))] : []; return { pick: top, ready, ...(ready.length ? {} : { why: 'none' as const }) }; }
  if (p.streamAutoPlayMode === 'FIRST_STREAM') { const xs = disc(favs(cands)); return { pick: xs[0] ?? null, ready: xs, ...(xs.length ? {} : { why: 'none' as const }) }; }
  if (!regexConfigured(p.streamAutoPlayRegex)) return { pick: null, ready: [], why: 'invalid' };
  let hits: boolean[];
  try { hits = await match(p.streamAutoPlayRegex.trim(), cands.map(searchText)); }
  catch (e) { return { pick: null, ready: [], why: String((e as Error)?.message) === 'slow' ? 'slow' : 'invalid' }; }
  const words = exclusionWords(p.streamAutoPlayRegex);
  const wordRe = words.length ? new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'iu') : null;
  const ready = disc(favs(cands.filter((s, i) => hits[i] && !(wordRe && wordRe.test(searchText(s))))));
  return { pick: ready[0] ?? null, ready, ...(ready.length ? {} : { why: 'none' as const }) };
}

/* ---------- the last link ---------- */
export interface LastLink { at: number; url?: string; infoHash?: string; fileIdx?: number; nzb?: string; headers?: Record<string, string>; source: string; item: StreamItem }
const LAST = 'kt.stream.lastLink';
/** «type|parent|s<season>|e<episode>|video id», or «type|video id» without a parent or numbers. */
export function lastLinkKey(type: string, videoId: string, parentId?: string, season?: number, episode?: number): string {
  const ty = type.toLowerCase(); return parentId && season !== undefined && episode !== undefined ? `${ty}|${parentId}|s${season}|e${episode}|${videoId}` : `${ty}|${videoId}`;
}
/** The link kept for this episode while it is young enough and has something to play; a stale one is dropped. */
export function lastLink(key: string, hours: number, now = Date.now()): LastLink | null {
  const all = readJson<Record<string, LastLink>>(LAST); const e = all[key]; if (!e) return null;
  if (now - e.at <= hours * 3600e3 && (e.url || e.infoHash || e.nzb)) return e;
  delete all[key]; writeJson(LAST, all); return null;
}
export function saveLastLink(key: string, s: StreamItem): void {
  const all = readJson<Record<string, LastLink>>(LAST);
  all[key] = { at: Date.now(), ...(s.url ? { url: s.url } : {}), ...(s.infoHash ? { infoHash: s.infoHash } : {}), ...(s.fileIdx !== undefined ? { fileIdx: s.fileIdx } : {}), ...(s.nzbUrl ? { nzb: s.nzbUrl } : {}), ...(s.headers ? { headers: s.headers } : {}), source: s.sourceName, item: s };
  const keys = Object.keys(all); if (keys.length > 200) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 200)) delete all[k];
  writeJson(LAST, all);
}
export function dropLastLink(key: string): void { const all = readJson<Record<string, LastLink>>(LAST); if (key in all) { delete all[key]; writeJson(LAST, all); } }
/** The last link kept for an episode whatever its age (to mark it in the list). */
export const lastLinkAny = (key: string): LastLink | undefined => readJson<Record<string, LastLink>>(LAST)[key];

/* ---------- the next stream when one does not start ---------- */
/** Whether failing over is on: the setting, a mode other than «I choose», and the app's own player. */
export const fallbackActive = (p: PickPrefs, external: boolean): boolean => p.streamAutoPlayFallbackOnFailure && p.streamAutoPlayMode !== 'MANUAL' && !external;
/** A failover's budget and what it already tried. */
export class FallbackRun {
  readonly tried = new Set<string>(); used = 0; cancelled = false; last = '';
  constructor(readonly max: number) {}
  /** One stream tried (the first pick included, which uses no attempt). */
  mark(s: StreamItem, attempt: boolean): void { const id = playbackId(s); this.tried.add(id); this.last = id; if (attempt) this.used++; }
  get left(): number { return this.cancelled ? 0 : Math.max(0, this.max - this.used); }
  /** The same hash from the same source is the same release: left out too. */
  excludes(items: StreamItem[], failed: StreamItem): void { if (failed.infoHash) for (const s of items) if (s.sourceId === failed.sourceId && s.infoHash === failed.infoHash) this.tried.add(playbackId(s)); }
}
/** The next stream to try after `failed`: the pick among those after it that were not tried, waiting (every half a
 *  second, thirty times at most) while sources are still answering and there is none yet. A stub (ctx.stub) is
 *  passed over without using an attempt. */
export async function nextCandidate(run: FallbackRun, failed: StreamItem, ctx: Omit<PickCtx, 'tried' | 'after'>, items: () => StreamItem[], loading: () => boolean, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<StreamItem | null> {
  if (run.left <= 0) return null;
  for (let poll = 0; ; poll++) {
    if (run.cancelled) return null;
    const all = items(); run.excludes(all, failed);
    const r = await pickStream(all, { ...ctx, nextEpisode: false, binge: undefined, tried: run.tried, after: run.used === 0 && outOfOrder.has(failed) ? undefined : run.last });
    if (r.pick && ctx.stub && (await ctx.stub(r.pick))) { run.tried.add(playbackId(r.pick)); run.last = playbackId(r.pick); continue; }
    if (r.pick && (!failed.url || r.pick.url !== failed.url)) return r.pick;
    if (r.pick) { run.tried.add(playbackId(r.pick)); continue; }
    if (!loading() || poll >= 30) return null;
    await wait(500);
  }
}
