// A whole season fetched one release per episode, for a show nobody has packed into a batch yet (a seasonal one being
// binged): the releases found for it read into groups and lines (group + resolution + codec) with what each covers,
// one consistent line picked (or the group asked for), its holes filled from the next best line and flagged, HEVC
// asked for or preferred, any episode set by hand to another of its releases; then every pick handed to the one
// anime download entry (auto.ts `addFor`). No page here: lazy-loaded by the sheet, and loadable outside a browser.
// (Ported in part from Harbor, MIT: the season download's pending filter, limiter and per-episode queue
// (src/lib/download/season-download.ts); the scene-style group at the end of a name and its normalization, the
// source words, REPACK (harbor-core parser.rs); the smallest believable episode size (harbor-core trust.rs); the
// seeders bonus that stops growing, the size-against-expected ratios (¼, ½, ¾) and the bonus for the group used
// before, as a list of signals with their points (harbor-core scoring.rs score_stream, size_mislabel_penalty).)
import { parseFilename, similar, audioOf, subFit, readFit } from './anitomy';
import { codecOf, resolutionOf } from '../streams/parse';
import { BLURAY_RX, isBluRay, bluRayFirst } from '../streams/bluray';
import { sameGroup } from '../releases/groups';
import { fileEpsOf, mapFile, isVideoName, type ShowRef } from './epIndex';
import type { TorrentResult } from './providers';
import type { Anime } from '../anilist';
import type { Task, TaskFile } from '../engine/types';

/* ---------- the show and the options ---------- */
export interface PackShow {
  /** Every name it goes by (romaji, English, synonyms; a season's own name too). */
  titles: string[];
  /** Its season (1 when not told); `offset`: the episodes before this season when counted from the first
   *  («Kusuriya no Hitorigoto - 58» is the third season's 10th with an offset of 48). */
  season?: number; offset?: number;
  /** How many episodes it has (null: not known yet) and how many have aired. */
  episodes?: number | null; aired?: number | null;
  /** When each episode aired (ms), when known: how soon after it a line releases. */
  airDates?: Record<number, number>;
}
export interface PackOptions {
  /** A group by name (any spelling), or 'auto' / nothing for the smart pick. */
  group?: string | 'auto';
  hevc?: boolean;
  /** The vertical resolution wanted (1080…); lines of another resolution only fill holes. */
  resolution?: number;
  /** Episodes set by hand: the episode → its release's id (`PackRelease.id`). */
  perEpisode?: Record<number, string>;
  /** The favourite groups in their order (any spelling: «Erai» is Erai-raws): the smart pick takes the
   *  first one found, its holes from the next, then from the usual ranking. */
  prefer?: string[];
  /** The reader's subtitle and audio languages (settings `subLangs`, the player's `audioLangs`). */
  subLangs?: string[]; audioLangs?: string[];
  /** Groups the reader took a season or episodes from before (keys, any spelling): a modest bonus. */
  learned?: string[];
  /** «Blu-ray first»: among the lines that meet the same wishes, the Blu-ray ones first; a Blu-ray batch first. */
  bluRay?: boolean;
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
// (Which groups exist, and which spellings are one group, is learned from the pool: never from a list of names.)
/** A group's key: upper case, letters and digits only («Erai-raws» → ERAIRAWS). */
export function groupKeyOf(name: string | undefined): string { return (name ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
const AFFIX = /(FANSUBS?|SUBS?|SUBBERS?|RAWS?|RELEASES?|RIPS?|ENCODES?|TEAM|GROUP)$/;
const AFFIXES = /^(S|FANSUBS?|SUBS?|SUBBERS?|RAWS?|RELEASES?|RIPS?|ENCODES?|TEAM|GROUP)+$/;
/** A key without its generic ending («raws», «subs», «fansub», «releases»…): ERAIRAWS → ERAI; the key itself when
 *  less than two letters would be left. */
export function groupCore(key: string): string {
  let k = key; for (let i = 0; i < 3; i++) { const m = AFFIX.exec(k); if (!m || k.length - m[0].length < 2) break; k = k.slice(0, -m[0].length); }
  return k;
}
/** Could two keys name one group? Equal once the generic endings are dropped, or one is the other plus such an
 *  ending or a plural «s» (TOONSHUB, TOONSHUBS). Two names that only share a beginning (ANIME, ANIMETIME) are not. */
export function sameGroupName(a: string, b: string): boolean {
  if (a === b) return true; const ca = groupCore(a), cb = groupCore(b); if (ca === cb) return true;
  const [x, y] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
  return x.length >= 3 && y.startsWith(x) && AFFIXES.test(y.slice(x.length));
}
/** The spellings in a pool joined into groups: two keys are one group when their names allow it (sameGroupName) and
 *  they never both release one episode in one resolution and codec as different files — two uploads of the same
 *  episode side by side are two groups. Each key → the group's key (its most used spelling). */
export function learnGroups(items: { groupKey: string; episode?: number; resolution: number; codec: string; id: string; size: number }[]): Map<string, string> {
  const count = new Map<string, number>(); const slots = new Map<string, Map<string, { id: string; size: number }[]>>();
  for (const x of items) {
    if (!x.groupKey) continue; count.set(x.groupKey, (count.get(x.groupKey) ?? 0) + 1);
    if (x.episode === undefined) continue; const k = `${x.episode}|${x.resolution}|${x.codec}`;
    const m = slots.get(x.groupKey) ?? new Map(); slots.set(x.groupKey, m); m.set(k, [...(m.get(k) ?? []), { id: x.id, size: x.size }]);
  }
  const differ = (a: { id: string; size: number }, b: { id: string; size: number }) => a.id !== b.id && (!a.size || !b.size || Math.abs(a.size - b.size) > 0.01 * Math.max(a.size, b.size));
  const clash = (a: string, b: string) => { const ma = slots.get(a), mb = slots.get(b); if (!ma || !mb) return false; for (const [k, xs] of ma) { const ys = mb.get(k); if (ys && xs.some((x) => ys.some((y) => differ(x, y)))) return true; } return false; };
  const keys = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)! || b.length - a.length || (a < b ? -1 : 1));
  const comp = new Map<string, string[]>(keys.map((k) => [k, [k]])); const head = new Map(keys.map((k) => [k, k]));
  for (const a of keys) for (const b of keys) {
    const ha = head.get(a)!, hb = head.get(b)!; if (ha === hb || !sameGroupName(a, b)) continue;
    const A = comp.get(ha)!, B = comp.get(hb)!; if (A.some((x) => B.some((y) => clash(x, y)))) continue;
    const [keep, drop] = keys.indexOf(ha) <= keys.indexOf(hb) ? [ha, hb] : [hb, ha];
    comp.set(keep, [...comp.get(keep)!, ...comp.get(drop)!]); comp.delete(drop); for (const x of comp.get(keep)!) head.set(x, keep);
  }
  return head;
}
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
const SOURCE: [RegExp, string][] = [[/\bRemux\b/i, 'BD Remux'], [BLURAY_RX, 'BD'], [/\bWEB[.-]?DL\b/i, 'WEB-DL'], [/\bWEB-?Rip\b/i, 'WEBRip'], [/\bHDTV\b/i, 'HDTV'], [/\bDVDRip\b/i, 'DVD'], [/\bWEB\b/i, 'WEB']];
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
  /** Each covered episode's release (the best of the line for it). */
  picks: PackRelease[];
}
export interface GroupInfo {
  key: string; name: string; covered: number[]; missing: number[]; resolutions: number[]; codecs: Codec[]; sources: string[]; multiSubs: boolean;
  typicalSize: number; seeders: { min: number; median: number }; latest?: number; lines: LineInfo[];
  /** Every spelling joined into it. */
  keys: string[];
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
  // (Spellings joined into groups, learned from this pool; the keys and lines rewritten to the group's.)
  const join = learnGroups([...rels, ...batches.map((b) => ({ ...b, episode: undefined }))]);
  for (const x of rels) { x.groupKey = join.get(x.groupKey) ?? x.groupKey; x.line = `${x.groupKey}|${x.resolution}|${x.codec}`; }
  for (const b of batches) b.groupKey = join.get(b.groupKey) ?? b.groupKey;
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
      ...(picks.some((x) => x.date) ? { latest: Math.max(...picks.map((x) => x.date ?? 0)) } : {}), variant, picks: picks.sort((a, b) => a.episode - b.episode) });
  }
  const byGroup = new Map<string, LineInfo[]>(); for (const l of lines) byGroup.set(l.groupKey, [...(byGroup.get(l.groupKey) ?? []), l]);
  const groups: GroupInfo[] = [...byGroup].map(([key, ls]) => {
    const cov = new Set(ls.flatMap((l) => l.covered)); const xs = kept.filter((x) => x.groupKey === key);
    return { key, name: mode(xs.map((x) => x.group)) ?? ls[0].group, covered: [...cov].sort((a, b) => a - b), missing: range(upTo).filter((n) => !cov.has(n)),
      resolutions: [...new Set(ls.map((l) => l.resolution))].sort((a, b) => b - a), codecs: [...new Set(ls.map((l) => l.codec))], sources: [...new Set(ls.flatMap((l) => l.sources))], multiSubs: ls.some((l) => l.multiSubs),
      typicalSize: median(ls.map((l) => l.typicalSize).filter((n) => n > 0)), seeders: { min: Math.min(...ls.map((l) => l.seeders.min)), median: median(xs.map((x) => x.seeders)) },
      ...(ls.some((l) => l.latest) ? { latest: Math.max(...ls.map((l) => l.latest ?? 0)) } : {}), lines: ls, keys: [...join].filter(([, v]) => v === key).map(([k]) => k) };
  }).sort((a, b) => b.covered.length - a.covered.length || b.seeders.median - a.seeders.median);
  const byEpisode = new Map<number, PackRelease[]>(); for (const x of kept) byEpisode.set(x.episode, [...(byEpisode.get(x.episode) ?? []), x]);
  batches.sort((a, b) => Number(b.covers) - Number(a.covers) || b.seeders - a.seeders);
  return { upTo, byEpisode, lines, groups, batches, skipped };
}

/** The groups of the pool a name stands for: its key equal to one of the group's spellings (or to it without a generic
 *  ending), else contained in the group's key or its name's — not with `whole`: a favourite «Nano» is not «Nanodesu». */
export function groupsMatching(name: string, groups: { key: string; name: string; keys?: string[] }[], whole = false): string[] {
  const k = groupKeyOf(name.trim());
  const exact = groups.filter((g) => (k.length > 1 && (g.key === k || g.keys?.includes(k) || groupCore(g.key) === groupCore(k))) || sameGroup(g.name, name)); if (exact.length) return exact.map((g) => g.key);
  // (A part of a name must say enough: three letters stand inside too many others'.)
  if (whole || k.length < 4) return [];
  return groups.filter((g) => g.key.includes(k) || groupKeyOf(g.name).includes(k)).map((g) => g.key);
}

/* ---------- the score: every line weighed on what it offers this season ---------- */
/** Why a line scores as it does, each part's points: coverage (0–100, the most), consistency (0–15), health (0–20),
 *  size (−10–6), source (1–6), cadence (0–8, airing shows only), languages (−5–5), uploader trust (0–3), the HEVC and
 *  resolution wishes (0–13; H.264 +5 when HEVC is not asked), the groups taken before (0 or 6). Coverage carries 15 more for the whole season. */
export interface ScoreParts { coverage: number; consistency: number; health: number; size: number; source: number; cadence: number; langs: number; trust: number; wishes: number; learned: number }
/** What the reason line says, most telling first. */
export type ScoreNote = 'all' | 'some' | 'steady' | 'uneven' | 'seeded' | 'weak' | 'dead' | 'small' | 'tiny' | 'huge' | 'bd' | 'weekly' | 'fast' | 'behind' | 'multiSubs' | 'yourSubs' | 'dual' | 'trusted' | 'learned';
export interface LineScore { total: number; parts: ScoreParts; notes: ScoreNote[] }
export interface ScoreContext {
  upTo: number; airing: boolean; airDates?: Record<number, number>;
  /** Each resolution and codec's usual episode size (the median of its lines'), by `resolution|codec`. */
  peers: Map<string, number>;
  o: PackOptions;
}
const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
// (Seeders count less and less: 50 is nearly as good as 500 — Harbor's bonus stops at 100.)
const sat = (x: number) => 1 - Math.exp(-Math.max(0, x) / 18);
// (A name that says no source is most often a web release: counted as one.)
const SOURCE_PTS: [RegExp, number, ScoreNote?][] = [[/\bBD\b/, 6, 'bd'], [/WEB-DL/, 4], [/WEBRip/, 3], [/\bWEB\b/, 3.5], [/HDTV|DVD/, 1]];
const DAY = 864e5;
/** The context lines are weighed in: the season, whether it is airing, the usual size of each resolution. */
export function scoreContext(show: PackShow, an: Pick<Analysis, 'upTo' | 'lines'>, o: PackOptions = {}): ScoreContext {
  const byRes = new Map<string, number[]>(); for (const l of an.lines) if (l.typicalSize) { const k = `${l.resolution}|${l.codec}`; byRes.set(k, [...(byRes.get(k) ?? []), l.typicalSize]); }
  const airing = show.aired != null && (show.episodes == null || show.aired < show.episodes);
  return { upTo: an.upTo, airing, ...(show.airDates ? { airDates: show.airDates } : {}), peers: new Map([...byRes].map(([r, xs]) => [r, median(xs)])), o };
}
/** Does a group (any of its spellings) stand for a key kept from before? */
const isLearned = (l: { groupKey: string }, keys: string[] | undefined, members?: string[]) => !!keys?.some((k) => sameGroupName(k, l.groupKey) || !!members?.some((m) => sameGroupName(k, m)));
/** One line's score with its breakdown (pure). */
export function scoreLine(l: LineInfo, ctx: ScoreContext, members?: string[]): LineScore {
  const { upTo, o } = ctx; const picks = l.picks; const n = picks.length || 1; const notes: ScoreNote[] = [];
  // Coverage: the share of the aired episodes it has.
  const coverage = upTo ? (100 * l.covered.length) / upTo + (l.covered.length >= upTo ? 15 : 0) : 0;
  notes.push(l.covered.length >= upTo ? 'all' : 'some');
  // Consistency: steady sizes, one service and one audio for the season.
  const sizes = picks.map((x) => x.size).filter((x) => x > 0); const mean = sizes.reduce((s, x) => s + x, 0) / (sizes.length || 1);
  const cv = sizes.length > 1 ? Math.sqrt(sizes.reduce((s, x) => s + (x - mean) ** 2, 0) / sizes.length) / mean : 0;
  const share = <T>(xs: T[]) => { const m = mode(xs); return xs.filter((x) => x === m).length / (xs.length || 1); };
  const consistency = 6 * clamp(1 - cv / 0.4) + 4 * share(picks.map((x) => x.service ?? '')) + 3 * share(picks.map((x) => x.audio)) + (l.missing.length ? 0 : 2);
  if (cv <= 0.2 && sizes.length > 1) notes.push('steady'); else if (cv > 0.5) notes.push('uneven');
  // Health: the median and the fewest seeders, both counting less past ~50.
  const hs = sat(l.seeders.median); const health = 12 * hs + 8 * sat(l.seeders.min);
  if (l.seeders.min === 0) notes.push('dead'); else if (l.seeders.median < 5) notes.push('weak'); else if (hs > 0.9) notes.push('seeded');
  // Size: among lines of its resolution and codec, the smaller wins once it is well seeded; far too small or large flagged.
  const peer = ctx.peers.get(`${l.resolution}|${l.codec}`) ?? l.typicalSize; const rel = peer && l.typicalSize ? l.typicalSize / peer : 1;
  let size = 6 * hs * clamp((1.6 - rel) / 1.1);
  if (rel < 0.25) { size = -10; notes.push('tiny'); } else if (rel > 3) { size = -4; notes.push('huge'); } else if (rel < 0.75 && hs > 0.8) notes.push('small');
  // Source: BD over WEB-DL over WEBRip over HDTV (the kind most of its episodes are).
  const kind = mode(picks.map((x) => x.source)) ?? ''; const sp = SOURCE_PTS.find(([re]) => re.test(kind)); const source = sp ? sp[1] : 3.5; if (sp?.[2]) notes.push(sp[2]);
  // Cadence (an airing show): the latest episode there, each one soon after it aired (else a week apart).
  let cadence = 0;
  if (ctx.airing) {
    const latest = l.covered.includes(upTo); if (!latest) notes.push('behind');
    let soon = 0.5;
    const delays = ctx.airDates ? picks.filter((x) => x.date && ctx.airDates![x.episode]).map((x) => (x.date! - ctx.airDates![x.episode]) / 36e5) : [];
    if (delays.length) { soon = clamp(1 - Math.max(0, median(delays)) / 72); if (soon > 0.8) notes.push('fast'); }
    else { const ds = picks.filter((x) => x.date); const gaps: number[] = []; for (let i = 1; i < ds.length; i++) if (ds[i].episode === ds[i - 1].episode + 1) gaps.push((ds[i].date! - ds[i - 1].date!) / DAY);
      if (gaps.length) { soon = gaps.filter((g) => g >= 4 && g <= 10).length / gaps.length; if (soon >= 0.75) notes.push('weekly'); } }
    cadence = (latest ? 3 : 0) + 5 * soon;
  }
  // Languages: subtitles in the reader's languages (or multi-subs), the audio the reader asks for.
  const subs = o.subLangs ?? []; const fit = picks.reduce((s, x) => s + subFit(x.title, subs), 0) / n;
  let langs = (fit - 1) * 2; if (fit > 1.5) notes.push(l.multiSubs ? 'multiSubs' : 'yourSubs'); else if (l.multiSubs) notes.push('multiSubs');
  const first = (o.audioLangs ?? [])[0]?.slice(0, 2).toLowerCase(); const au = l.variant.audio;
  if (first && first !== 'ja') { langs += au === 'dual' || au === 'multi' ? 3 : au === 'dub' ? 2 : -1; if (au !== 'sub') notes.push('dual'); }
  else if (first === 'ja') langs += au === 'dub' ? -3 : au === 'sub' ? 1 : 0;
  // Uploader trust, when the source tells it.
  const tr = picks.filter((x) => (x.raw as TorrentResult & { trusted?: boolean }).trusted).length / n; const trust = 3 * tr; if (tr >= 0.5) notes.push('trusted');
  // The wishes: HEVC (when not asked, H.264 plays everywhere), a resolution (else 1080p a little ahead).
  const wishes = (o.hevc ? (l.codec === 'hevc' ? 10 : 0) : l.codec === 'avc' ? 5 : 0) + (o.resolution ? (l.resolution === o.resolution ? 10 : 0) : l.resolution === 1080 ? 3 : l.resolution >= 720 ? 1.5 : 0);
  // Taken before (Harbor's bonus for the previous episode's group).
  const learned = isLearned(l, o.learned, members) ? 6 : 0; if (learned) notes.push('learned');
  const parts: ScoreParts = { coverage, consistency, health, size, source, cadence, langs, trust, wishes, learned };
  return { total: Object.values(parts).reduce((s, x) => s + x, 0), parts, notes };
}
/** Every line's score, by its key. */
export function scoreLines(show: PackShow, an: Analysis, o: PackOptions = {}): Map<string, LineScore> {
  const ctx = scoreContext(show, an, o); const members = new Map(an.groups.map((g) => [g.key, g.keys]));
  return new Map(an.lines.map((l) => [l.key, scoreLine(l, ctx, members.get(l.groupKey))]));
}
/** The lines best first (by score; a tie: the smaller). */
export function rankLines(lines: LineInfo[], scores: Map<string, LineScore>): LineInfo[] {
  return [...lines].sort((a, b) => (scores.get(b.key)?.total ?? 0) - (scores.get(a.key)?.total ?? 0) || a.typicalSize - b.typicalSize);
}
/** A group's score: its best line's, with that line. */
export function groupScore(g: GroupInfo, scores: Map<string, LineScore>): { score: LineScore; line: LineInfo } {
  const line = rankLines(g.lines, scores)[0]; return { score: scores.get(line.key)!, line };
}

/* ---------- the plan ---------- */
export type Flag = 'otherGroup' | 'otherLine' | 'notHevc' | 'otherResolution' | 'manual' | 'fixed' | 'otherVariant';
export interface PlanEntry { episode: number; release: PackRelease; group: string; flags: Flag[]; candidates: PackRelease[] }
/** A run of episodes from one line («1–9 from A»). */
export interface Segment { from: number; to: number; group: string; groupKey: string; line: string }
export interface SeasonPlan {
  entries: PlanEntry[]; missing: number[]; totals: { size: number; count: number };
  /** The line the season comes from (null: nothing found), the order the lines were tried in. */
  primary: LineInfo | null; order: LineInfo[];
  /** The groups best first (by score), the lines; each line's score. */
  groups: GroupInfo[]; lines: LineInfo[]; scores: Map<string, LineScore>;
  /** The runs of episodes from one line, in order (one: a single line for the season). */
  segments: Segment[];
  /** A batch that holds every episode, offered instead (the best one first); all batches found. */
  batch: PackBatch | null; batches: PackBatch[];
  /** No full batch, but one from the first episode on: it for 1–`batch.to`, the rest one by one. */
  batchPlus: { batch: PackBatch; singles: number[]; size: number } | null;
  upTo: number; options: PackOptions;
  /** With `prefer`: which typed name the season comes from (its place, 0 first; null: none of them releases the show),
   *  and the typed names no group found matches. */
  preferred?: { index: number | null; unknown: string[] };
}
/** The season planned: one line picked (the asked group's best, else the best scored under the HEVC and resolution
 *  wishes, typed groups first), each episode from it; its holes from as few other lines as can fill them —
 *  the same resolution and codec first, then the same group's other line, then any — keeping a run on one line;
 *  episodes set by hand kept. */
export function planSeason(show: PackShow, pool: TorrentResult[] | Analysis, o: PackOptions = {}): SeasonPlan {
  const an = Array.isArray(pool) ? analyze(show, pool) : pool;
  const scores = scoreLines(show, an, o);
  const wantRes = (l: LineInfo) => !o.resolution || l.resolution === o.resolution;
  const wantHevc = (l: LineInfo) => !o.hevc || l.codec === 'hevc';
  const manualKey = o.group && o.group !== 'auto' ? groupKeyOf(o.group) : '';
  const manualKeys = manualKey ? groupsMatching(manualKey, an.groups) : [];
  const isManual = (l: LineInfo) => manualKeys.includes(l.groupKey) || l.groupKey === manualKey;
  // (Tried first: the lines that meet every wish; then those that miss the HEVC wish, then the resolution, then any.)
  const tiers = [an.lines.filter((l) => wantRes(l) && wantHevc(l)), an.lines.filter((l) => wantRes(l)), an.lines.filter((l) => wantHevc(l)), an.lines];
  const wishTier = (l: LineInfo) => tiers.findIndex((t) => t.includes(l));
  let order: LineInfo[] = [];
  const disc = (l: LineInfo) => (o.bluRay && l.picks.filter((x) => isBluRay(x.title)).length * 2 > l.picks.length ? 'BD' : '');
  for (const t of tiers) for (const l of bluRayFirst(rankLines(t, scores), disc)) if (!order.includes(l)) order.push(l);
  // (The favourite groups first, in their order — each group's lines in the order above —, then the rest as ranked. A
  //  favourite's line without the quality asked for here, while others have it, that hardly anybody shares, or whose subtitles he cannot read, is no better for it.)
  const typed = (o.prefer ?? []).map((x) => x.trim()).filter(Boolean); const typedKeys = typed.map((x) => groupsMatching(x, an.groups, true));
  const best = Math.min(...an.lines.map(wishTier)); const share = [3, 1, 0].find((n) => an.lines.some((l) => l.seeders.median >= n)) ?? 0; const shared = (l: LineInfo) => l.seeders.median >= share; const need = readFit(o.subLangs ?? []); const read = (l: LineInfo) => l.picks.filter((x) => subFit(x.title, o.subLangs ?? []) >= need).length * 2 > l.picks.length; const readable = an.lines.some(read);
  const right = (l: LineInfo) => wishTier(l) === best && shared(l) && (!readable || read(l));
  if (typed.length && !manualKey) { const first: LineInfo[] = []; for (const ks of typedKeys) for (const l of order) if (ks.includes(l.groupKey) && right(l) && !first.includes(l)) first.push(l); order = [...first, ...order.filter((l) => !first.includes(l))]; }
  if (manualKey) order = [...order.filter(isManual), ...order.filter((l) => !isManual(l))];
  const primary = (manualKey ? order.find(isManual) : order[0]) ?? null;
  const preferred = typed.length ? { index: primary && !manualKey ? (() => { const i = typedKeys.findIndex((ks) => ks.includes(primary.groupKey)); return i < 0 ? null : i; })() : null, unknown: typed.filter((_, i) => !typedKeys[i].length) } : undefined;
  // (The holes: as few lines as fill them, the closest kind first — a typed group's before any.)
  const typedAt = (l: LineInfo) => { const i = typed.length && !manualKey && right(l) ? typedKeys.findIndex((ks) => ks.includes(l.groupKey)) : -1; return i < 0 ? 1e9 : i; };
  const kin = (l: LineInfo) => (!primary ? 0 : l.resolution === primary.resolution && l.codec === primary.codec ? 0 : l.groupKey === primary.groupKey ? 1 : 2);
  const left = new Set(range(an.upTo).filter((n) => an.byEpisode.has(n) && !primary?.covered.includes(n)));
  const fillers: LineInfo[] = [];
  while (left.size) {
    const cand = order.filter((l) => l !== primary && !fillers.includes(l) && l.covered.some((n) => left.has(n)));
    if (!cand.length) break;
    const holes = (l: LineInfo) => l.covered.filter((n) => left.has(n)).length;
    cand.sort((a, b) => typedAt(a) - typedAt(b) || wishTier(a) - wishTier(b) || kin(a) - kin(b) || holes(b) - holes(a) || order.indexOf(a) - order.indexOf(b));
    fillers.push(cand[0]); for (const n of cand[0].covered) left.delete(n);
  }
  const entries: PlanEntry[] = []; const missing: number[] = []; let prev: LineInfo | undefined;
  for (let ep = 1; ep <= an.upTo; ep++) {
    const all = an.byEpisode.get(ep) ?? [];
    if (!all.length) { missing.push(ep); continue; }
    const of = (l: LineInfo) => all.filter((x) => x.line === l.key).sort((a, b) => better(a, b, l.variant));
    // (The primary's; else the line the run before came from, when it has it; else the first filler that does.)
    let from = [primary, prev && prev !== primary ? prev : undefined, ...fillers].find((l): l is LineInfo => !!l && of(l).length > 0);
    from ??= order.find((l) => of(l).length > 0);
    let pick = from ? of(from)[0] : [...all].sort((a, b) => better(a, b))[0];
    prev = from;
    const flags: Flag[] = [];
    const chosen = o.perEpisode?.[ep] ? all.find((x) => x.id === o.perEpisode![ep].toLowerCase()) : undefined;
    if (chosen) { pick = chosen; flags.push('manual'); }
    if (primary && pick.groupKey !== primary.groupKey) flags.push('otherGroup'); else if (primary && pick.line !== primary.key) flags.push('otherLine');
    if (o.hevc && pick.codec !== 'hevc') flags.push('notHevc');
    if (o.resolution && pick.resolution !== o.resolution) flags.push('otherResolution');
    if (pick.version > 1) flags.push('fixed');
    if (from && pick.audio !== from.variant.audio) flags.push('otherVariant');
    const line = an.lines.find((l) => l.key === pick.line);
    const candidates = [pick, ...all.filter((x) => x !== pick).sort((a, b) => Number(b.line === pick.line) - Number(a.line === pick.line) || better(a, b, line?.variant))];
    entries.push({ episode: ep, release: pick, group: pick.group, flags, candidates });
  }
  const segments: Segment[] = [];
  for (const e of entries) { const s = segments[segments.length - 1]; if (s && s.line === e.release.line && s.to === e.episode - 1) s.to = e.episode; else segments.push({ from: e.episode, to: e.episode, group: e.group, groupKey: e.release.groupKey, line: e.release.line }); }
  const mine = (b: PackBatch) => !manualKey || manualKeys.includes(b.groupKey) || b.groupKey === manualKey;
  const full = bluRayFirst(an.batches.filter((b) => b.covers && mine(b)), (b) => (o.bluRay ? b.title : ''));
  // (A batch of 1–N with the rest out one by one: every later episode must be in the plan.)
  let batchPlus: SeasonPlan['batchPlus'] = null;
  if (!full.length) {
    const part = an.batches.filter((b) => mine(b) && (b.from ?? 0) <= 1 && b.from !== undefined && (b.to ?? 0) >= 2 && b.to! < an.upTo).sort((a, b) => b.to! - a.to! || b.seeders - a.seeders)[0];
    if (part) { const rest = entries.filter((e) => e.episode > part.to!); if (rest.length === an.upTo - part.to!) batchPlus = { batch: part, singles: rest.map((e) => e.episode), size: part.size + rest.reduce((s, e) => s + (e.release.size || 0), 0) }; }
  }
  const groups = [...an.groups].sort((a, b) => groupScore(b, scores).score.total - groupScore(a, scores).score.total || b.covered.length - a.covered.length);
  return { entries, missing, totals: { size: entries.reduce((s, e) => s + (e.release.size || 0), 0), count: entries.length }, primary, order,
    groups, lines: an.lines, scores, segments, batch: full[0] ?? null, batches: an.batches, batchPlus, upTo: an.upTo, options: o, ...(preferred ? { preferred } : {}) };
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

/* ---------- what is included: the reader's choice before anything starts ---------- */
/** A file of a pack read for the show: the episodes it holds ([]: an extra, another season's or show's file, or one
 *  whose number cannot be told). */
export interface PackFile { index: number; path: string; name: string; size: number; eps: number[]; video: boolean; sub: boolean; extra: boolean }
/** Episodes turned off (one by one, or a pack's whose files are not known yet), and files set by hand (a pack's). */
export interface PackChoice { off: Set<number>; files: Map<number, boolean> }
const SUB_FILE = /\.(ass|ssa|srt|vtt|sup|idx|sub)$/i;
const refOf = (show: PackShow): ShowRef => ({ id: 0, titles: show.titles, episodes: show.episodes ?? null, offset: show.offset ?? 0, season: show.season ?? 1 });
/** A pack's files matched to the show's episodes the way the episode index matches them (epIndex `fileEpsOf`). */
export function packFiles(files: { index: number; path: string; size: number }[], show: PackShow): PackFile[] {
  const ref = refOf(show); const fe = fileEpsOf(files, ref);
  return files.map((f) => { const name = f.path.split(/[\\/]/).pop() ?? f.path; const video = isVideoName(name);
    return { index: f.index, path: f.path, name, size: f.size, eps: fe[String(f.index)] ?? [], video, sub: SUB_FILE.test(name), extra: video && !!mapFile(f.path, ref).extra }; });
}
/** An episode is in unless it is had (or coming) or turned off. */
export const epOn = (n: number, c: PackChoice, have: Set<number>): boolean => !have.has(n) && !c.off.has(n);
/** A file every episode of which is had: shown, never taken again. */
export const fileHad = (f: PackFile, have: Set<number>): boolean => f.eps.length > 0 && f.eps.every((n) => have.has(n));
/** A video file is in when set so by hand; else when it holds an episode that is in — an extra, a file of no episode
 *  of this season and one already had start out. Subtitles are not chosen: they follow their video. */
export function fileOn(f: PackFile, c: PackChoice, have: Set<number>): boolean {
  if (!f.video || fileHad(f, have)) return false;
  return c.files.get(f.index) ?? (!f.extra && f.eps.some((n) => epOn(n, c, have)));
}
/** The files handed to the engine: the videos chosen and each one's subtitles (named after it), in index order. */
export function chosenFiles(fs: PackFile[], c: PackChoice, have: Set<number>): number[] {
  const vids = fs.filter((f) => fileOn(f, c, have)); const stems = vids.map((f) => f.name.replace(/\.[^.]+$/, '').toLowerCase());
  const subs = fs.filter((f) => f.sub && stems.some((s) => f.name.toLowerCase().startsWith(s)));
  return [...vids, ...subs].map((f) => f.index).sort((a, b) => a - b);
}
/** The episodes a pack's choice holds: its chosen files' (when read), else `from`–`to` as turned on. */
export function chosenEps(fs: PackFile[] | null | undefined, from: number, to: number, c: PackChoice, have: Set<number>): number[] {
  if (fs) return [...new Set(fs.filter((f) => fileOn(f, c, have)).flatMap((f) => f.eps))].sort((a, b) => a - b);
  return range(to).filter((n) => n >= from && epOn(n, c, have));
}
/** A choice made by episode number, applied to a pack's files read later: their priorities, the episodes' videos and
 *  subtitles 1, the rest 0 (null: no file holds those episodes — nothing is changed rather than everything left out). */
export function prioritiesForEps(files: { index: number; path: string; size: number }[], show: PackShow, eps: number[]): (0 | 1)[] | null {
  if (files.length < 2) return null;
  const want = new Set(eps); const fs = packFiles(files, show); const c: PackChoice = { off: new Set(fs.flatMap((f) => f.eps).filter((n) => !want.has(n))), files: new Map() };
  const keep = new Set(chosenFiles(fs, c, new Set())); if (!keep.size) return null;
  const n = Math.max(...files.map((f) => f.index)) + 1;
  return Array.from({ length: n }, (_, i) => (keep.has(i) ? 1 : 0));
}
/** What `holdForFiles` asks of the engine. */
export interface HoldEngine { onChange(fn: (tasks: Task[]) => void): () => void; setFiles?(id: string, priorities: (0 | 1 | 2)[]): Promise<void>; resume(id: string): Promise<void> }
/** A pack added paused because its file list could not be read first: once the engine knows the files, the choice
 *  is applied to them (`pick`) and only then is it started — so a file turned off never starts. An engine that fetches
 *  no metadata while paused is started after `wait` ms instead, and the choice applied the moment the files come.
 *  Resolves true once applied (false: given up after `giveUp` ms, the task gone from the list for good, or no files). */
export function holdForFiles(eng: HoldEngine, id: string, pick: (files: TaskFile[]) => (0 | 1 | 2)[] | null, o: { wait?: number; giveUp?: number } = {}): Promise<boolean> {
  return new Promise((res) => {
    let started = false; let busy = false; let done = false; let seen = false; let hash = '';
    const stop: { off?: () => void } = {};
    const finish = (v: boolean) => { if (done) return; done = true; clearTimeout(t1); clearTimeout(t2); stop.off?.(); res(v); };
    const start = () => { if (started) return Promise.resolve(); started = true; return eng.resume(id).catch(() => undefined); };
    const t1 = setTimeout(() => { if (!done) void start(); }, o.wait ?? 20000);
    const t2 = setTimeout(() => finish(false), o.giveUp ?? 30 * 60000);
    const hashOf = (x: Task) => (x.infoHash || /btih:([a-z0-9]+)/i.exec(x.source?.magnet ?? '')?.[1] || '').toLowerCase();
    stop.off = eng.onChange((ts) => {
      if (done || busy) return; let x = ts.find((y) => y.id === id);
      if (x) hash = hashOf(x) || hash;
      // (aria2 — the computer's engine, or a remote one —: a magnet's metadata step is followed by the real download
      // under another id, the first then left out of the list; the torrent is followed by its hash.)
      else if (hash) x = ts.find((y) => hashOf(y) === hash);
      if (!x) { if (seen) finish(false); return; } seen = true;
      // (Not yet its files: none (libtorrent before the metadata), or aria2's metadata step — one empty «[METADATA]» file.)
      if (!x.files.length || !x.files.some((f) => f.size > 0)) return;
      busy = true; const cur = x;
      void (async () => { const p = cur.files.length > 1 ? pick(cur.files) : null; if (p && eng.setFiles) await eng.setFiles(cur.id, p).catch(() => undefined);
        // (The follower may have come paused like the step before it.)
        if (cur.id !== id) { started = true; await eng.resume(cur.id).catch(() => undefined); } else await start(); finish(!!p); })();
    });
    if (done) stop.off();
  });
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
/** A pack's choice handed to the entry: its files when read; else `hold` — added paused, the episodes' files taken once known. */
export interface AddChoice { files?: number[]; hold?: boolean }
export interface DownloadDeps {
  /** The download entry (auto.ts `addFor` by default). */
  add?: (a: Anime, r: TorrentResult, ep: number, eps?: number[], o?: AddChoice) => Promise<unknown>;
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
/** A batch taken instead: its files for the episodes not had (`eps`: those chosen; `files`: the files chosen, when its
 *  list was read — else the entry picks the episodes' files out of the torrent once it knows them). */
export async function downloadBatch(a: Anime, b: PackBatch, upTo: number, o: DownloadDeps & { eps?: number[]; files?: number[] } = {}): Promise<SeasonDownloadResult> {
  const d = await deps0(o); const have = await d.have(a); const eps = (o.eps ?? range(upTo)).filter((n) => !have.has(n)); const skipped = upTo - eps.length;
  if (o.files ? !o.files.length : !eps.length) return { total: 0, queued: 0, failed: 0, skipped };
  try { await d.add(a, b.raw, 0, eps, o.files ? { files: o.files } : { hold: true }); return { total: 1, queued: 1, failed: 0, skipped }; } catch { return { total: 1, queued: 0, failed: 1, skipped }; }
}
