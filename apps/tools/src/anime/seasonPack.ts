// A whole season fetched one release per episode, for a show nobody has packed into a batch yet (a seasonal one being
// binged): the releases found for it read into groups and lines (group + resolution + codec) with what each covers,
// one consistent line picked (or the group asked for), its holes filled from the next best line and flagged, HEVC
// asked for or preferred, any episode set by hand to another of its releases; then every pick handed to the one
// anime download entry (auto.ts `addFor`). No page here: lazy-loaded by the sheet, and loadable outside a browser.
// (Ported in part from Harbor, MIT: the season download's pending filter, limiter and per-episode queue
// (src/lib/download/season-download.ts); the scene-style group at the end of a name and its normalization, the
// source words, REPACK (harbor-core parser.rs); the smallest believable episode size (harbor-core trust.rs).)
import { parseFilename, similar, audioOf } from './anitomy';
import { codecOf, resolutionOf } from '../streams/parse';
import type { TorrentResult } from './providers';
import type { Anime } from '../anilist';

/* ---------- the show and the options ---------- */
export interface PackShow {
  /** Every name it goes by (romaji, English, synonyms; a season's own name too). */
  titles: string[];
  /** Its season (1 when not told); `offset`: the episodes before this season when counted from the first
   *  («Kusuriya no Hitorigoto - 58» is the third season's 10th with an offset of 48). */
  season?: number; offset?: number;
  /** How many episodes it has (null: not known yet) and how many have aired. */
  episodes?: number | null; aired?: number | null;
}
export interface PackOptions {
  /** A group by name (any spelling), or 'auto' / nothing for the smart pick. */
  group?: string | 'auto';
  hevc?: boolean;
  /** The vertical resolution wanted (1080…); lines of another resolution only fill holes. */
  resolution?: number;
  /** Episodes set by hand: the episode → its release's id (`PackRelease.id`). */
  perEpisode?: Record<number, string>;
  /** Groups typed in order of preference (any spelling, part of a name: «Erai» is Erai-raws): the smart pick takes the
   *  first one found, its holes from the next, then from the usual ranking. */
  prefer?: string[];
}

/* ---------- a release read ---------- */
export type Codec = 'hevc' | 'avc' | 'av1';
export type Audio = 'sub' | 'dual' | 'multi' | 'dub';
export interface PackRelease {
  /** The info hash (else the link): what `perEpisode` names. */
  id: string;
  title: string; episode: number; version: number;
  group: string; groupKey: string;
  resolution: number; codec: Codec; source: string; service?: string; audio: Audio; multiSubs: boolean;
  size: number; seeders: number; date?: number;
  /** Its line: group, resolution and codec. */
  line: string;
  raw: TorrentResult;
}
export interface PackBatch { id: string; title: string; group: string; groupKey: string; from?: number; to?: number; resolution: number; codec: Codec; size: number; seeders: number; covers: boolean; raw: TorrentResult }
export type Classified = { kind: 'episode'; rel: PackRelease } | { kind: 'batch'; batch: PackBatch } | { kind: 'other'; why: 'title' | 'season' | 'extra' | 'range' | 'tiny' | 'noEpisode' };

/* ---------- groups: (Harbor parser.rs PTT_GROUP_RX, GROUP_NORMALIZE_RX) ---------- */
// (Spelling variants only: which groups exist is read from the names, never from a list.)
const ALIAS: Record<string, string> = { ERAI: 'ERAIRAWS', ERAIRAW: 'ERAIRAWS', HORRIBLE: 'HORRIBLESUBS', SUBSPLEASERAWS: 'SUBSPLEASE', TOONSHUBS: 'TOONSHUB', ANIMETIMES: 'ANIMETIME' };
/** A group's key: upper case, letters and digits only, spelling variants joined («Erai-raws», «erai» → ERAIRAWS). */
export function groupKeyOf(name: string | undefined): string { const k = (name ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return ALIAS[k] ?? k; }
const NOT_GROUP = /^(dl|rip|web|raw|raws|mkv|mp4|aac|x264|x265|hevc|avc|av1|\d+p?)$/i;
/** The group of a release: the leading «[Group]», else a scene name's «…H.264-GROUP» at the end (the trailing
 *  «(Alt title, Multi-Subs)» notes left out first). */
export function groupOf(title: string): string | undefined {
  const lead = /^\s*\[([^\]]+)\]/.exec(title); if (lead) return lead[1].trim();
  let t = title.replace(/\.(mkv|mp4)$/i, ''); for (let i = 0; i < 4; i++) { const b = t; t = t.replace(/\s*(\([^()]*\)|\[[^[\]]*\])/g, ''); if (t === b) break; }
  const m = /\S-[ ([]*(?:\w+[ \])]+)?(\w+(?:\.\w+)?)[)\]]?$/i.exec(t.trim());
  return m && !NOT_GROUP.test(m[1]) && /[a-z]/i.test(m[1]) ? m[1] : undefined;
}

/* ---------- what a name says ---------- */
const SERVICE = /\b(CR|AMZN|NF|DSNP|HIDI|HIDIVE|ADN|BILI|B-Global|HULU|ABEMA|U-NEXT|BAHA|FUNI|VRV|IQIYI|YT)\b/;
// (Harbor parser.rs SOURCE_RX, the ones a fansub or web release carries.)
const SOURCE: [RegExp, string][] = [[/\bRemux\b/i, 'BD Remux'], [/\b(BluRay|Blu-Ray|BDRip|BRRip|BD)\b/i, 'BD'], [/\bWEB[.-]?DL\b/i, 'WEB-DL'], [/\bWEB-?Rip\b/i, 'WEBRip'], [/\bHDTV\b/i, 'HDTV'], [/\bDVDRip\b/i, 'DVD'], [/\bWEB\b/i, 'WEB']];
const REPACK = /\b(REPACK|PROPER)(\d+)?\b/i;
/** The source as shown: the streaming service and the kind («CR WEB-DL», «BD»), '' when the name says neither. */
export function sourceOf(title: string): { source: string; service?: string } {
  const service = SERVICE.exec(title)?.[1]; const kind = SOURCE.find(([re]) => re.test(title))?.[1] ?? '';
  return { source: [service, kind].filter(Boolean).join(' '), ...(service ? { service } : {}) };
}
export { audioOf };
const multiSubsOf = (title: string): boolean => /\bmulti[\s._-]?subs?\b|\bmultisubs?\b/i.test(title);
// (Harbor trust.rs anime_episode_min_size, its floor for older releases: below this a file is a stub, not an episode.)
const MIB = 1024 ** 2;
const minSize = (res: number): number => (res >= 2160 ? 150 : res >= 1080 ? 50 : res >= 720 ? 20 : 5) * MIB;

/* ---------- the show's names ---------- */
const norm = (s: string): string => s.toLowerCase().replace(/\b(season|s)\s*\d+\b|\b\d+(st|nd|rd|th)\s+season\b|\bpart\s*\d+\b|\bcour\s*\d+\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Does a title name the show (any of its names; exact, a prefix of four letters or more, or close)? */
export function titleMatches(show: PackShow, title: string): boolean {
  const t = norm(title); if (t.length < 3) return false;
  return show.titles.some((x) => { const n = norm(x); return !!n && (n === t || (t.length >= 4 && n.startsWith(t) && t.split(' ').length >= Math.min(2, n.split(' ').length)) || (n.length >= 4 && t.startsWith(n)) || similar(n, t) >= 0.62); });
}
/** The names a release goes by: the parsed title, then any «| Alt title» part and the bracketed notes («(Alt, Multi-Subs)»). */
function namesIn(title: string, parsed: string): string[] {
  const out = [parsed];
  for (const part of title.split('|').slice(1)) out.push(parseFilename(part.trim()).title);
  for (const m of title.matchAll(/\(([^()]*)\)/g)) out.push(m[1].split(',')[0]);
  return out.filter(Boolean);
}

/* ---------- one release ---------- */
const idOf = (r: TorrentResult): string => (r.hash || r.link || r.url || r.title).toLowerCase();
/** One release read for a show: an episode of this season (its number counted in this season), a batch, or neither
 *  (and why: another show, another season, an extra, a number past the season, a stub). */
export function classify(r: TorrentResult, show: PackShow): Classified {
  const p = parseFilename(r.title);
  if (!namesIn(r.title, p.title).some((n) => titleMatches(show, n))) return { kind: 'other', why: 'title' };
  if (p.extra) return { kind: 'other', why: 'extra' };
  const want = show.season ?? 1; const off = show.offset ?? 0; const count = show.episodes ?? undefined;
  const group = p.group ?? groupOf(r.title) ?? r.group ?? ''; const groupKey = groupKeyOf(group);
  const resolution = (p.resolution ? resolutionOf(p.resolution) : 0) || (r.resolution ? resolutionOf(r.resolution) : 0) || resolutionOf(r.title);
  const codec: Codec = codecOf(r.title) ?? 'avc';
  // (A season named that is not this one: another season — unless counted from the first and landing in this one.)
  if (p.season !== undefined && p.season !== want && !(p.season < want && p.episode !== undefined && off > 0 && p.episode > off)) return { kind: 'other', why: 'season' };
  if (r.type === 'batch' || p.batch || p.episodeEnd !== undefined) {
    const fix = (n?: number) => (n !== undefined && off > 0 && n > off ? n - off : n);
    let from = fix(p.episode); let to = fix(p.episodeEnd);
    // (A numbered range of the absolute count before this season's: another season's batch.)
    if (p.episodeEnd !== undefined && off > 0 && p.season === undefined && p.episodeEnd <= off) return { kind: 'other', why: 'season' };
    if (from === undefined) { from = undefined; to = undefined; }
    const upTo = show.aired ?? count; const covers = from === undefined ? true : !!upTo && from <= 1 && (to ?? 0) >= upTo;
    return { kind: 'batch', batch: { id: idOf(r), title: r.title, group, groupKey, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}), resolution, codec, size: r.size, seeders: r.seeders, covers, raw: r } };
  }
  if (p.episode === undefined || !Number.isInteger(p.episode)) return { kind: 'other', why: p.episode === undefined ? 'noEpisode' : 'extra' };
  let ep = p.episode;
  if (off > 0 && p.season === undefined) {
    // (No season in the name and the show counted from its first: only the absolute numbers past the offset are this season's.)
    if (ep <= off) return { kind: 'other', why: 'season' };
    ep -= off;
  } else if (off > 0 && p.season !== undefined && (p.season < want || (count !== undefined && ep > count && ep - off <= count))) ep -= off;   // (or «S03E49»: this season's name, the absolute number)
  if (count && ep > count) return { kind: 'other', why: 'range' };
  if (r.size > 0 && r.size < minSize(resolution)) return { kind: 'other', why: 'tiny' };
  const rep = REPACK.exec(r.title); const version = Math.max(p.version ?? 1, rep ? 1 + Number(rep[2] ?? 1) : 1);
  const { source, service } = sourceOf(r.title);
  const rel: PackRelease = { id: idOf(r), title: r.title, episode: ep, version, group, groupKey, resolution, codec, source, ...(service ? { service } : {}), audio: audioOf(r.title), multiSubs: multiSubsOf(r.title),
    size: r.size, seeders: r.seeders, ...(r.date ? { date: +new Date(r.date) } : {}), line: `${groupKey}|${resolution}|${codec}`, raw: r };
  return { kind: 'episode', rel };
}

/* ---------- groups and lines ---------- */
export interface LineInfo {
  key: string; group: string; groupKey: string; resolution: number; codec: Codec;
  covered: number[]; missing: number[]; sources: string[]; multiSubs: boolean;
  /** The median size of an episode, the fewest and the median seeders, the newest episode's date. */
  typicalSize: number; seeders: { min: number; median: number }; latest?: number;
  /** The audio and service most of its episodes come in (kept the same across the season when it can be). */
  variant: { audio: Audio; service?: string };
}
export interface GroupInfo {
  key: string; name: string; covered: number[]; missing: number[]; resolutions: number[]; codecs: Codec[]; sources: string[]; multiSubs: boolean;
  typicalSize: number; seeders: { min: number; median: number }; latest?: number; lines: LineInfo[];
}
const median = (xs: number[]): number => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const mode = <T>(xs: T[]): T | undefined => { const c = new Map<T, number>(); for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1); let best: T | undefined; let n = 0; for (const [k, v] of c) if (v > n) { best = k; n = v; } return best; };
const range = (n: number): number[] => Array.from({ length: Math.max(0, n) }, (_, i) => i + 1);

/** Within a line (or any candidates), the better of two releases for one episode: a later version (a v2, a REPACK)
 *  first, then the line's usual audio and service, then seeders, then the newer. */
function better(a: PackRelease, b: PackRelease, v?: LineInfo['variant']): number {
  const fit = (x: PackRelease) => (v ? (x.audio === v.audio ? 2 : 0) + (x.service === v.service ? 1 : 0) : 0);
  return b.version - a.version || fit(b) - fit(a) || b.seeders - a.seeders || (b.date ?? 0) - (a.date ?? 0);
}
export interface Analysis { upTo: number; byEpisode: Map<number, PackRelease[]>; lines: LineInfo[]; groups: GroupInfo[]; batches: PackBatch[]; skipped: { title: string; why: string }[] }
/** The pool read for the show: every episode's releases (a v1 dropped where its line has a later version), the lines
 *  and groups with what they cover, the batches. Episodes looked at: 1 to the aired count (else the count, else the
 *  highest found). */
export function analyze(show: PackShow, pool: TorrentResult[]): Analysis {
  const seen = new Set<string>(); const rels: PackRelease[] = []; const batches: PackBatch[] = []; const skipped: Analysis['skipped'] = [];
  for (const r of pool) {
    const id = idOf(r); if (seen.has(id)) continue; seen.add(id);
    const c = classify(r, show);
    if (c.kind === 'episode') rels.push(c.rel); else if (c.kind === 'batch') batches.push(c.batch); else skipped.push({ title: r.title, why: c.why });
  }
  const upTo = show.aired ?? show.episodes ?? Math.max(0, ...rels.map((x) => x.episode));
  const inRange = rels.filter((x) => x.episode >= 1 && x.episode <= upTo);
  // (v2 replaces v1: per line and episode only the highest version stays.)
  const top = new Map<string, number>(); for (const x of inRange) { const k = `${x.line}#${x.episode}`; top.set(k, Math.max(top.get(k) ?? 1, x.version)); }
  const kept = inRange.filter((x) => x.version === top.get(`${x.line}#${x.episode}`));
  const byLine = new Map<string, PackRelease[]>(); for (const x of kept) byLine.set(x.line, [...(byLine.get(x.line) ?? []), x]);
  const lines: LineInfo[] = [];
  for (const [key, xs] of byLine) {
    const variant = { audio: mode(xs.map((x) => x.audio)) ?? 'sub', service: mode(xs.map((x) => x.service).filter((s): s is string => !!s)) };
    const best = new Map<number, PackRelease>(); for (const x of xs) { const had = best.get(x.episode); if (!had || better(x, had, variant) < 0) best.set(x.episode, x); }
    const picks = [...best.values()]; const covered = [...best.keys()].sort((a, b) => a - b);
    const name = mode(xs.map((x) => x.group)) ?? xs[0].group;
    lines.push({ key, group: name, groupKey: xs[0].groupKey, resolution: xs[0].resolution, codec: xs[0].codec, covered, missing: range(upTo).filter((n) => !best.has(n)),
      sources: [...new Set(xs.map((x) => x.source).filter(Boolean))], multiSubs: xs.some((x) => x.multiSubs),
      typicalSize: median(picks.map((x) => x.size).filter((n) => n > 0)), seeders: { min: Math.min(...picks.map((x) => x.seeders)), median: median(picks.map((x) => x.seeders)) },
      ...(picks.some((x) => x.date) ? { latest: Math.max(...picks.map((x) => x.date ?? 0)) } : {}), variant });
  }
  const byGroup = new Map<string, LineInfo[]>(); for (const l of lines) byGroup.set(l.groupKey, [...(byGroup.get(l.groupKey) ?? []), l]);
  const groups: GroupInfo[] = [...byGroup].map(([key, ls]) => {
    const cov = new Set(ls.flatMap((l) => l.covered)); const xs = kept.filter((x) => x.groupKey === key);
    return { key, name: mode(xs.map((x) => x.group)) ?? ls[0].group, covered: [...cov].sort((a, b) => a - b), missing: range(upTo).filter((n) => !cov.has(n)),
      resolutions: [...new Set(ls.map((l) => l.resolution))].sort((a, b) => b - a), codecs: [...new Set(ls.map((l) => l.codec))], sources: [...new Set(ls.flatMap((l) => l.sources))], multiSubs: ls.some((l) => l.multiSubs),
      typicalSize: median(ls.map((l) => l.typicalSize).filter((n) => n > 0)), seeders: { min: Math.min(...ls.map((l) => l.seeders.min)), median: median(xs.map((x) => x.seeders)) },
      ...(ls.some((l) => l.latest) ? { latest: Math.max(...ls.map((l) => l.latest ?? 0)) } : {}), lines: ls };
  }).sort((a, b) => b.covered.length - a.covered.length || b.seeders.median - a.seeders.median);
  const byEpisode = new Map<number, PackRelease[]>(); for (const x of kept) byEpisode.set(x.episode, [...(byEpisode.get(x.episode) ?? []), x]);
  batches.sort((a, b) => Number(b.covers) - Number(a.covers) || b.seeders - a.seeders);
  return { upTo, byEpisode, lines, groups, batches, skipped };
}

/* ---------- the plan ---------- */
export type Flag = 'otherGroup' | 'otherLine' | 'notHevc' | 'otherResolution' | 'manual' | 'fixed' | 'otherVariant';
export interface PlanEntry { episode: number; release: PackRelease; group: string; flags: Flag[]; candidates: PackRelease[] }
export interface SeasonPlan {
  entries: PlanEntry[]; missing: number[]; totals: { size: number; count: number };
  /** The line the season comes from (null: nothing found), the order the lines were tried in. */
  primary: LineInfo | null; order: LineInfo[];
  groups: GroupInfo[]; lines: LineInfo[];
  /** A batch that holds every episode, offered instead (the best one first); all batches found. */
  batch: PackBatch | null; batches: PackBatch[];
  upTo: number; options: PackOptions;
  /** With `prefer`: which typed name the season comes from (its place, 0 first; null: none of them releases the show),
   *  and the typed names no group found matches. */
  preferred?: { index: number | null; unknown: string[] };
}
/** The groups of the pool a typed name stands for: its key (aliases joined) equal, else contained in the group's key
 *  or its name's. */
export function groupsMatching(name: string, groups: { key: string; name: string }[]): string[] {
  const k = groupKeyOf(name.trim()); if (k.length < 2) return [];
  const exact = groups.filter((g) => g.key === k); if (exact.length) return exact.map((g) => g.key);
  return groups.filter((g) => g.key.includes(k) || groupKeyOf(g.name).includes(k)).map((g) => g.key);
}
/** The lines in the order they are tried: the most episodes first, then the most seeders (median), then HEVC when
 *  asked, then the smaller. */
export function rankLines(lines: LineInfo[], o: PackOptions = {}): LineInfo[] {
  return [...lines].sort((a, b) => b.covered.length - a.covered.length || b.seeders.median - a.seeders.median || (o.hevc ? Number(b.codec === 'hevc') - Number(a.codec === 'hevc') : 0) || a.typicalSize - b.typicalSize);
}
/** The season planned: one line picked (the asked group's best, else the smart pick under the HEVC and resolution
 *  wishes), each episode from it, the holes from the next lines in turn (flagged), episodes set by hand kept. */
export function planSeason(show: PackShow, pool: TorrentResult[] | Analysis, o: PackOptions = {}): SeasonPlan {
  const an = Array.isArray(pool) ? analyze(show, pool) : pool;
  const wantRes = (l: LineInfo) => !o.resolution || l.resolution === o.resolution;
  const wantHevc = (l: LineInfo) => !o.hevc || l.codec === 'hevc';
  const manualKey = o.group && o.group !== 'auto' ? groupKeyOf(o.group) : '';
  // (Tried first: the lines that meet every wish; then those that miss the HEVC wish, then the resolution, then any.)
  const tiers = [an.lines.filter((l) => wantRes(l) && wantHevc(l)), an.lines.filter((l) => wantRes(l)), an.lines.filter((l) => wantHevc(l)), an.lines];
  const ranked = (ls: LineInfo[]) => rankLines(ls, o);
  let order: LineInfo[] = [];
  for (const t of tiers) for (const l of ranked(t)) if (!order.includes(l)) order.push(l);
  // (Typed groups first, in their order — each group's lines in the order above —, then the rest as ranked.)
  const typed = (o.prefer ?? []).map((x) => x.trim()).filter(Boolean); const typedKeys = typed.map((x) => groupsMatching(x, an.groups));
  if (typed.length && !manualKey) { const first: LineInfo[] = []; for (const ks of typedKeys) for (const l of order) if (ks.includes(l.groupKey) && !first.includes(l)) first.push(l); order = [...first, ...order.filter((l) => !first.includes(l))]; }
  if (manualKey) order = [...order.filter((l) => l.groupKey === manualKey), ...order.filter((l) => l.groupKey !== manualKey)];
  const primary = (manualKey ? order.find((l) => l.groupKey === manualKey) : order[0]) ?? null;
  const preferred = typed.length ? { index: primary && !manualKey ? (() => { const i = typedKeys.findIndex((ks) => ks.includes(primary.groupKey)); return i < 0 ? null : i; })() : null, unknown: typed.filter((_, i) => !typedKeys[i].length) } : undefined;
  const entries: PlanEntry[] = []; const missing: number[] = [];
  for (let ep = 1; ep <= an.upTo; ep++) {
    const all = an.byEpisode.get(ep) ?? [];
    if (!all.length) { missing.push(ep); continue; }
    let pick: PackRelease | undefined; let from: LineInfo | undefined;
    for (const l of order) { const xs = all.filter((x) => x.line === l.key).sort((a, b) => better(a, b, l.variant)); if (xs.length) { pick = xs[0]; from = l; break; } }
    pick ??= [...all].sort((a, b) => better(a, b))[0];
    const flags: Flag[] = [];
    const chosen = o.perEpisode?.[ep] ? all.find((x) => x.id === o.perEpisode![ep].toLowerCase()) : undefined;
    if (chosen) { pick = chosen; flags.push('manual'); }
    if (primary && pick.groupKey !== primary.groupKey) flags.push('otherGroup'); else if (primary && pick.line !== primary.key) flags.push('otherLine');
    if (o.hevc && pick.codec !== 'hevc') flags.push('notHevc');
    if (o.resolution && pick.resolution !== o.resolution) flags.push('otherResolution');
    if (pick.version > 1) flags.push('fixed');
    if (from && pick.audio !== from.variant.audio) flags.push('otherVariant');
    const line = an.lines.find((l) => l.key === pick!.line);
    const candidates = [pick, ...all.filter((x) => x !== pick).sort((a, b) => Number(b.line === pick!.line) - Number(a.line === pick!.line) || better(a, b, line?.variant))];
    entries.push({ episode: ep, release: pick, group: pick.group, flags, candidates });
  }
  const full = an.batches.filter((b) => b.covers && (!manualKey || b.groupKey === manualKey));
  return { entries, missing, totals: { size: entries.reduce((s, e) => s + (e.release.size || 0), 0), count: entries.length }, primary, order,
    groups: an.groups, lines: an.lines, batch: full[0] ?? null, batches: an.batches, upTo: an.upTo, options: o, ...(preferred ? { preferred } : {}) };
}

/* ---------- the search: the user's own sources (the anime page's torrent list path) ---------- */
export interface SourceRef { id: string; name: string }
/** One search through the sources: each source's releases, or why it failed; `none`: no torrent source installed. */
export type SourceSearch = (q: { episode: number; query?: string }) => Promise<{ answers: { source: SourceRef; results: TorrentResult[] | Error }[]; none?: boolean }>;
export interface SourceTally { id: string; name: string; results: number; failed?: string; capped?: boolean }
export interface PoolDeps {
  /** The search (every enabled source through streams/gather's `sourcesFor`, by default — no list trimming). */
  search?: SourceSearch;
  /** How many searches run at once (3), the most releases kept from one source (500). */
  concurrency?: number; cap?: number;
  /** false: only the `extra` queries (the episodes already searched). */
  episodes?: boolean;
  signal?: AbortSignal;
  /** Told after each search: how many are done of how many, and each source's count so far. */
  onProgress?: (done: number, total: number, sources: SourceTally[]) => void;
}
export interface PoolResult { pool: TorrentResult[]; sources: SourceTally[]; searches: number; none: boolean }
/** The default search: each enabled torrent source asked through the same layer as the show's torrent list. */
export function sourceSearch(a: Anime): SourceSearch {
  return async ({ episode, query }) => {
    const [P, G] = await Promise.all([import('./providers'), import('../streams/gather')]);
    const q = { ...(await P.buildQuery(a, episode)), ...(query ? { query } : {}) };
    const { sources, empty } = await G.sourcesFor({ kind: 'anime', query: q });
    const answers = await Promise.all(sources.map(async (s) => {
      try { const items = await Promise.race([s.run(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), G.SOURCE_TIMEOUT))]); return { source: { id: s.id, name: s.name }, results: items.map((x) => x.release) }; }
      catch (e) { return { source: { id: s.id, name: s.name }, results: e instanceof Error ? e : new Error(String(e)) }; }
    }));
    return { answers, none: empty === 'none' };
  };
}
/** The pool for a show: every episode searched (1 to the aired count, else the count) and the whole show once (its
 *  batches), then a query each for HEVC, the group chosen by hand and the typed groups (`extra`: words searched with
 *  the show's name, e.g. «HEVC», «Erai-raws»). Every release kept (copies across sources joined, each source named),
 *  at most `cap` from one source. */
export async function gatherPool(show: PackShow, deps: PoolDeps & { search: SourceSearch }, extra: string[] = [], have: TorrentResult[] = []): Promise<PoolResult> {
  const cap = deps.cap ?? 500; const upTo = show.aired ?? show.episodes ?? 0; const name = show.titles[0] ?? '';
  const jobs: { episode: number; query?: string }[] = [...(deps.episodes === false ? [] : [...range(upTo).map((episode) => ({ episode })), { episode: 0 }]), ...[...new Set(extra.map((x) => x.trim()).filter(Boolean))].map((x) => ({ episode: 0, query: `${x} ${name}`.trim() }))];
  const seen = new Map<string, TorrentResult>(); const tally = new Map<string, SourceTally>(); let none = false; let done = 0;
  const put = (r: TorrentResult) => { const k = idOf(r); const had = seen.get(k); if (!had) { seen.set(k, { ...r }); return true; } had.seeders = Math.max(had.seeders, r.seeders); if (r.provider && !had.provider.split(', ').includes(r.provider)) had.provider = `${had.provider}, ${r.provider}`; return false; };
  for (const r of have) put(r);
  const limit = limiter(Math.max(1, deps.concurrency ?? 3));
  await Promise.all(jobs.map((j) => limit(async () => {
    if (deps.signal?.aborted) return;
    let res: Awaited<ReturnType<SourceSearch>>; try { res = await deps.search(j); } catch { res = { answers: [] }; }
    if (res.none) none = true;
    for (const { source, results } of res.answers) {
      const t = tally.get(source.id) ?? { id: source.id, name: source.name, results: 0 }; tally.set(source.id, t);
      if (results instanceof Error) { t.failed ??= results.message || 'failed'; continue; }
      for (const r of results) { if (t.results >= cap) { t.capped = true; break; } if (put({ ...r, provider: r.provider || source.name })) t.results++; }
    }
    done++; deps.onProgress?.(done, jobs.length, [...tally.values()]);
  })));
  return { pool: [...seen.values()], sources: [...tally.values()], searches: jobs.length, none: none && !tally.size };
}

/* ---------- the show from AniList ---------- */
/** A show as the pack reads it: its names, its season and offset as the episode index keeps them, its count and
 *  the episodes aired so far. */
export async function packShowOf(a: Anime): Promise<PackShow> {
  const [{ titlesOf }, S] = await Promise.all([import('../anilist'), import('./epState')]);
  const ref = S.showRefOf(a, titlesOf(a)); const aired = a.nextAiring?.episode ? a.nextAiring.episode - 1 : null;
  return { titles: ref.titles, season: ref.season, offset: ref.offset, episodes: a.episodes ?? null, aired };
}

/* ---------- the download (Harbor season-download.ts: pending episodes, two at a time, a count back) ---------- */
export interface SeasonDownloadResult { total: number; queued: number; failed: number; skipped: number }
function limiter(max: number) {
  let active = 0; const queue: (() => void)[] = [];
  const release = () => { active -= 1; queue.shift()?.(); };
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((r) => queue.push(r));
    active += 1;
    try { return await fn(); } finally { release(); }
  };
}
export interface DownloadDeps {
  /** The download entry (auto.ts `addFor` by default). */
  add?: (a: Anime, r: TorrentResult, ep: number, eps?: number[]) => Promise<unknown>;
  /** The episodes already had or coming (the episode index by default). */
  have?: (a: Anime) => Promise<Set<number>>;
}
const deps0 = async (d: DownloadDeps): Promise<Required<DownloadDeps>> => ({
  add: d.add ?? (await import('./auto')).addFor,
  have: d.have ?? (async (a) => (await import('./epState')).haveEpisodes(a).catch(() => new Set<number>())),
});
/** Every planned episode not already had handed to the download entry, two at a time; stops when aborted. */
export async function downloadPlan(a: Anime, plan: SeasonPlan, o: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; only?: number[] } & DownloadDeps = {}): Promise<SeasonDownloadResult> {
  const d = await deps0(o); const have = await d.have(a);
  const wanted = plan.entries.filter((e) => !o.only || o.only.includes(e.episode));
  const targets = wanted.filter((e) => !have.has(e.episode));
  const result: SeasonDownloadResult = { total: targets.length, queued: 0, failed: 0, skipped: wanted.length - targets.length };
  if (!targets.length || o.signal?.aborted) return result;
  const limit = limiter(2); let settled = 0;
  await Promise.all(targets.map((e) => limit(async () => {
    if (o.signal?.aborted) return;
    try { await d.add(a, e.release.raw, e.episode); result.queued += 1; } catch { result.failed += 1; }
    settled += 1; o.onProgress?.(settled, targets.length);
  })));
  return result;
}
/** A batch taken instead: its files for the episodes not had (the entry picks them out of the torrent). */
export async function downloadBatch(a: Anime, b: PackBatch, upTo: number, o: DownloadDeps = {}): Promise<SeasonDownloadResult> {
  const d = await deps0(o); const have = await d.have(a); const eps = range(upTo).filter((n) => !have.has(n));
  if (!eps.length) return { total: 0, queued: 0, failed: 0, skipped: upTo };
  try { await d.add(a, b.raw, 0, eps); return { total: 1, queued: 1, failed: 0, skipped: upTo - eps.length }; } catch { return { total: 1, queued: 0, failed: 1, skipped: upTo - eps.length }; }
}
