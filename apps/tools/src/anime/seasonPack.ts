// A whole season fetched one release per episode, for a show nobody has packed into a batch yet (a seasonal one being
// binged): the releases found for it read into groups and lines (group + resolution + codec) with what each covers,
// one consistent line picked (or the group asked for), its holes filled from the next best line and flagged, HEVC
// asked for or preferred, any episode set by hand to another of its releases; then every pick handed to the one
// anime download entry (auto.ts `addFor`). No page here: lazy-loaded by the sheet, and loadable outside a browser.
// (Ported in part from Harbor, MIT: the season download's pending filter, limiter and per-episode queue
// (src/lib/download/season-download.ts); the scene-style group at the end of a name and its normalization, the
// source words, REPACK (harbor-core parser.rs); the smallest believable episode size (harbor-core trust.rs).)
import { parseFilename, similar } from './anitomy';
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
export function audioOf(title: string): Audio {
  if (/\bDUAL\b/.test(title) || /\bdual[\s._-]?audio\b/i.test(title)) return 'dual';
  // (Scene names write «MULTi» for several audio tracks; «Multi-Subs» is subtitles only.)
  if (/\bMULT[iI]\b(?![\s._-]?subs?\b)/.test(title) || /\bmulti[\s._-]?audio\b/i.test(title)) return 'multi';
  if (/\b(english[\s._-]?dub|dubbed|eng[\s._-]?dub)\b/i.test(title)) return 'dub';
  return 'sub';
}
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
  if (manualKey) order = [...order.filter((l) => l.groupKey === manualKey), ...order.filter((l) => l.groupKey !== manualKey)];
  const primary = (manualKey ? order.find((l) => l.groupKey === manualKey) : order[0]) ?? null;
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
    groups: an.groups, lines: an.lines, batch: full[0] ?? null, batches: an.batches, upTo: an.upTo, options: o };
}

/* ---------- the search (Nyaa's feed: a few queries, a pause between them) ---------- */
export const NYAA = 'https://nyaa.si/';
/** A Nyaa feed address for a query: English-translated anime, no filter. (The feed has no pages: it answers the
 *  newest 75, so narrower queries — by group, by resolution — are how older episodes are reached.) */
export const nyaaRssUrl = (q: string): string => `${NYAA}?page=rss&q=${encodeURIComponent(q).replace(/%20/g, '+')}&c=1_2&f=0`;
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s: string): string => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));
const UNIT: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
/** A size as Nyaa writes it («1.9 GiB», «704.7 MiB»; KB/MB/GB too), in bytes. */
export const nyaaSize = (s: string): number => { const m = /([\d.,]+)\s*([KMGT])i?B/i.exec(s); return m ? Math.round(Number(m[1].replace(',', '.')) * UNIT[m[2].toUpperCase()]) : 0; };
/** Nyaa's feed read without a page (no DOM): each item as a release with its magnet. */
export function parseNyaaRss(xml: string): TorrentResult[] {
  const out: TorrentResult[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1]; const tag = (n: string) => { const x = new RegExp(`<${n}>([\\s\\S]*?)</${n}>`).exec(it); return x ? unent(x[1].trim()) : ''; };
    const title = tag('title'); const hash = tag('nyaa:infoHash').toLowerCase(); if (!title || !/^[a-f0-9]{40}$/.test(hash)) continue;
    const p = parseFilename(title); const date = tag('pubDate');
    out.push({ title, hash, link: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}&tr=${encodeURIComponent('http://nyaa.tracker.wf:7777/announce')}&tr=${encodeURIComponent('udp://tracker.opentrackr.org:1337/announce')}`,
      size: nyaaSize(tag('nyaa:size')), seeders: Number(tag('nyaa:seeders')) || 0, leechers: Number(tag('nyaa:leechers')) || 0, downloads: Number(tag('nyaa:downloads')) || 0, accuracy: 'medium',
      ...(date && !Number.isNaN(Date.parse(date)) ? { date: new Date(date) } : {}), ...(p.batch ? { type: 'batch' as const } : {}), provider: 'Nyaa', resolution: p.resolution, episode: p.episode, group: p.group ?? groupOf(title) });
  }
  return out;
}
export interface SearchDeps {
  /** The feed's text for an address (the app's request by default). */
  fetchText?: (url: string) => Promise<string>;
  /** The pause between two queries (2 s by default), and how it is waited. */
  delayMs?: number; sleep?: (ms: number) => Promise<void>;
  /** The most queries in all (8 by default). */
  maxQueries?: number;
  signal?: AbortSignal;
}
async function defaultFetch(url: string): Promise<string> {
  const { request } = await import('../http'); const r = await request(url, { timeoutMs: 30000 });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return r.body;
}
/** The pool for a show, from as few queries as it takes: its names (romaji, then English), «<name> HEVC» when HEVC is
 *  asked, then «<group> <name>» (with the resolution) for the groups found that still miss episodes, the asked group
 *  first; `extra` (another source's results) merged in. Copies by info hash merged (the most seeders kept). */
export async function searchPool(show: PackShow, o: PackOptions = {}, deps: SearchDeps = {}, extra: TorrentResult[] = []): Promise<{ pool: TorrentResult[]; queries: string[]; failed: string[] }> {
  const fetchText = deps.fetchText ?? defaultFetch; const wait = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const delay = deps.delayMs ?? 2000; const max = deps.maxQueries ?? 8;
  const names = [...new Set(show.titles.map((t) => t.replace(/[^\p{L}\p{N}\s'-]+/gu, ' ').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 2))].slice(0, 2);
  const res = o.resolution ? ` ${o.resolution}p` : '';
  const seen = new Map<string, TorrentResult>(); const queries: string[] = []; const failed: string[] = [];
  const add = (rs: TorrentResult[]) => { for (const r of rs) { const k = idOf(r); const had = seen.get(k); if (had) had.seeders = Math.max(had.seeders, r.seeders); else seen.set(k, { ...r }); } };
  add(extra);
  const ask = async (q: string) => {
    if (queries.includes(q) || queries.length >= max || deps.signal?.aborted) return;
    if (queries.length) await wait(delay);
    queries.push(q);
    try { add(parseNyaaRss(await fetchText(nyaaRssUrl(q)))); } catch { failed.push(q); }
  };
  const manual = o.group && o.group !== 'auto' ? o.group : '';
  if (manual && names[0]) await ask(`${manual} ${names[0]}`);
  for (const n of names) await ask(n);
  if (o.hevc && names[0]) await ask(`${names[0]} HEVC`);
  // (The groups seen that still miss episodes, the most covering first: each asked by name — under the name it
  // goes by in its own releases.)
  const an = analyze(show, [...seen.values()]);
  for (const g of an.groups) {
    if (!g.missing.length || !g.key || groupKeyOf(manual) === g.key) continue;
    const own = [...an.byEpisode.values()].flat().find((x) => x.groupKey === g.key);
    const name = own ? names.find((n) => namesIn(own.title, parseFilename(own.title).title).some((x) => norm(x) === norm(n))) ?? names[0] : names[0];
    if (name) await ask(`${g.name} ${name}${res}`);
  }
  return { pool: [...seen.values()], queries, failed };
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
