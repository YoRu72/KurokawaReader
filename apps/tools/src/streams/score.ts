// «Best stream» picking: each stream scored from what its text and the services say — cached on a debrid service
// +60 (else a direct link +25), the resolution, HDR, codec, audio, channels, seeders, a trusted release group, remux,
// proper/repack, cinema copies far down (CAM −80, telesync −60, telecine −50, screener −40), formats this player
// struggles with a little down — and put in a tier (4K Dolby Vision … SD, ROUGH for cinema copies). The pick:
// cached first, then the best that is not a cinema copy; a cam only when nothing else is there. Ported from
// Harbor's src/lib/streams/scoring/ (scoring-stream.ts, scoring-resolution.ts, scoring-audio.ts, scoring-rank.ts)
// and parser/ (source, HDR, audio, trusted groups), MIT, over our StreamItem. With what is known of the title (its
// release date, length, kind) and the user (audio languages, the bandwidth, the sources' order), also Harbor's
// language points, the size and bitrate sanity checks, the fresh-release adjustment against the other streams, and
// the add-ons' trust and order points (scoring-size.ts, -bitrate.ts, -recency.ts, -corpus.ts, -addons.ts).
import type { StreamItem } from './parse';
import { cachedBadge } from './cached';
import { favouritesFirst, rightest, type Place } from '../releases/groups';
import { groupsOfStream } from '../releases/ofTitle';
import { releaseGroupOf } from './trust';
import { audioLangsOf } from './langs';
import { BLURAY_RX, isBluRay } from './bluray';

export type Source = 'CAM' | 'HDTS' | 'TS' | 'TC' | 'SCR' | 'REMUX' | 'BluRay' | 'WEB-DL' | 'WEBRip' | 'HDRip' | 'DVDRip' | 'HDTV' | 'Other';
export type Tier = '4K_DV' | '4K_HDR' | '4K' | '1080p_HDR' | '1080p' | '720p' | 'SD' | 'ROUGH';
export const TIER_ORDER: Tier[] = ['4K_DV', '4K_HDR', '4K', '1080p_HDR', '1080p', '720p', 'SD', 'ROUGH'];
export type Hdr = 'DV+HDR10' | 'DV' | 'HDR10+' | 'HLG' | 'HDR10';
export type Audio = 'TrueHD' | 'DTS-HD MA' | 'DTS' | 'DD+' | 'AC3' | 'AAC' | 'FLAC' | 'Opus' | 'Atmos' | 'Other';
type Scorable = Pick<StreamItem, 'name' | 'title' | 'description' | 'filename' | 'url' | 'infoHash' | 'resolution' | 'codec' | 'seeders' | 'cached'> & Partial<Pick<StreamItem, 'size' | 'sourceId' | 'sourceName'>>;
export interface Scored<T> { s: T; score: number; tier: Tier; source: Source; reasons: [string, number][]; hdr: Hdr | null; audio: Audio; langs: string[] }
/** What is known beside the stream: the user's audio languages (two-letter codes), the bandwidth (Mbps, 0 none),
 *  the title's kind, release date (ISO) and length (minutes); the stream's source's place in the user's order (0
 *  first). */
export interface ScoreOpts { langs?: string[]; bandwidth?: number; kind?: 'movie' | 'series'; released?: string; runtime?: number; priority?: number; now?: number;
  /** For the favourite groups only (favouredFirst): the resolution chosen in Settings, and what one of theirs must be to
   *  go ahead at all — this very episode, say (./favoured.ts). */ want?: number; right?: (s: object) => boolean }
/** The other streams of the list as Harbor's corpus: how many can really be had, and how many are cinema copies. */
export interface Corpus { tracked: number; theater: number; webish: number }

const SOURCE_RX: [RegExp, Source][] = [
  [/\bHC[\s._-]?(?:HDRip|HD[\s._-]?Rip|CAM(?:Rip)?)\b/i, 'CAM'],
  [/\b(?:HD|Clean|New|HQ|TS)[\s._-]?CAM(?:Rip)?\b|\bCAM(?:Rip)?\b/i, 'CAM'],
  [/\bHD[\s._-]?TS\b|\bHDTS\b/i, 'HDTS'],
  [/\bTELESYNC\b|\bTS[\s._-]?Rip\b|\bPDVDRip\b|\bTS\b(?=[\s._-]\d{3,4}[pi]\b)|(?<=\b(?:19|20)\d{2}[\s._-])TS\b/i, 'TS'],
  [/\bTELECINE\b|\bHD[\s._-]?TC\b|\bTC\b(?=[\s._-]\d{3,4}[pi]\b)|(?<=\b(?:19|20)\d{2}[\s._-])TC\b/i, 'TC'],
  [/\bSCREENER\b|\bDVDSCR\b|\bDVDScreener\b|\bBDSCR\b|\bWEB[\s._-]?SCR\b|\bSCR\b/i, 'SCR'],
  [/\b(?:BD[\s._-]?)?Remux\b/i, 'REMUX'], [BLURAY_RX, 'BluRay'], [/\bWEB[.-]?DL\b/i, 'WEB-DL'], [/\bWEBRip\b|\bWEB-Rip\b/i, 'WEBRip'],
  [/\bHDRip\b/i, 'HDRip'], [/\bDVDRip\b/i, 'DVDRip'], [/\bHDTV\b/i, 'HDTV'], [/\bWEB\b/i, 'WEB-DL'],
];
const HDR_RX: [RegExp, Hdr][] = [
  [/\bDV[+\-\s.]?HDR10\+?\b|\bDoVi[+\-\s.]?HDR10\+?\b|\bDolby[.\s]?Vision[+\-\s.]?HDR10\+?\b/i, 'DV+HDR10'],
  [/\bDV\b|\bDoVi\b|\bDolby[.\s]?Vision\b/i, 'DV'], [/\bHDR10\+(?!\w)/i, 'HDR10+'], [/\bHLG\b/i, 'HLG'], [/\bHDR10?\b|\bHDR\b/i, 'HDR10'],
];
const AUDIO_RX: [RegExp, Audio][] = [
  [/\bTrueHD\b/i, 'TrueHD'], [/\bDTS-HD\.?MA\b|\bDTS\.?HD\.?MA\b/i, 'DTS-HD MA'], [/\bDTS\b/i, 'DTS'], [/\bDDP?5?\.?1\+?(?!\w)|\bE-?AC3\b|\bDD\+(?!\w)/i, 'DD+'],
  [/\bAC3\b/i, 'AC3'], [/\bAAC\b/i, 'AAC'], [/\bFLAC\b/i, 'FLAC'], [/\bOpus\b/i, 'Opus'], [/\bAtmos\b/i, 'Atmos'],
];
const CHANNELS: Record<string, number> = { '7.1': 8, '6.1': 7, '5.1': 6, '2.1': 3, '2.0': 2 };
const TRUSTED_GROUPS = new Set(['FRDS', 'FRAMESTOR', 'FORM', 'EVO', 'RARBG', 'ETHEL', 'FLUX', 'QXR', 'MEGUSTA', 'ION10', 'PSA', 'AMIABLE', 'GALAXYRG', 'WEBDV', 'RZEROX', 'SIC', 'TGX', 'NTB', 'NTG', 'TEPES', 'GECKOS', 'SUCCESSFULCRAB',
  'SUBSPLEASE', 'ERAI', 'ERAIRAWS', 'JUDAS', 'ASW', 'EMBER', 'ANE', 'CLEO', 'BEATRICERAWS', 'AKIHITO', 'VODES', 'NANDESUKA', 'SMOL', 'TENRAISENSEI', 'GST', 'ANIMEKAIZOKU', 'REINFORCE', 'RAWS', 'OZR', 'PURGATORY', 'SHK', 'KOTUWA', 'KIRION', 'COMMIE', 'DAMEDESUYO', 'MTBB', 'GJM', 'SOFCJ']);
const first = <T>(rx: [RegExp, T][], text: string): T | null => { for (const [re, v] of rx) if (re.test(text)) return v; return null; };
const textOf = (s: Scorable): string => [s.filename, s.name, s.title, s.description].filter(Boolean).join(' ');
/** A stream's own words (file name, name, label, description): what its source and «Blu-ray» are read from. */
export const streamText = textOf;
/** The release's group: a scene name's «-GROUP», else an anime release's leading «[Group]». */
const groupOf = (s: Scorable): string => releaseGroupOf(s.filename || (s.title ?? '').split('\n')[0] || '') || (/^\s*\[([^\]]{2,24})\]/.exec(s.filename || s.title || '')?.[1] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const sourceOf = (text: string): Source => first(SOURCE_RX, text) ?? 'Other';
const isTheater = (x: Source) => x === 'CAM' || x === 'TS' || x === 'HDTS' || x === 'TC';
export function tierOf(resolution: number, source: Source, hdr: Hdr | null): Tier {
  if (isTheater(source) || source === 'SCR') return 'ROUGH';
  if (resolution >= 2160) return hdr === 'DV' || hdr === 'DV+HDR10' ? '4K_DV' : hdr ? '4K_HDR' : '4K';
  if (resolution >= 1080) return hdr ? '1080p_HDR' : '1080p';
  return resolution >= 720 ? '720p' : 'SD';
}

const isLossy = (g: string) => g === 'YTS' || g === 'YIFY' || g === 'YTSAG';
/** The resolution as Harbor names it ('' unknown). */
const resName = (r: number): string => (r >= 2160 ? '4K' : r >= 1080 ? '1080p' : r >= 720 ? '720p' : r >= 480 ? '480p' : r > 0 ? 'SD' : '');
/** The least a release of this resolution and length should weigh (bytes): 4K 60, 1080p 18, 720p 8, 480p 3, SD 2 MB a minute. */
export function expectedMinBytes(resolution: number, runtimeMin: number | undefined): number | null {
  const rate = ({ '4K': 60, '1080p': 18, '720p': 8, '480p': 3, SD: 2 } as Record<string, number>)[resName(resolution)];
  return rate && runtimeMin && runtimeMin > 0 ? rate * runtimeMin * 1024 * 1024 : null;
}
/** The minutes a «2h 15min», «135 min» or «45» length says; undefined when none. */
export function runtimeMinutes(v: string | number | undefined): number | undefined {
  if (typeof v === 'number') return v > 0 ? v : undefined; if (!v) return undefined;
  const hm = /(\d+)\s*h(?:\D*?(\d+))?/i.exec(v); if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  const m = /(\d+)/.exec(v); return m ? Number(m[1]) || undefined : undefined;
}
const daysSince = (iso: string | undefined, now: number): number | null => { if (!iso) return null; const t = Date.parse(iso); return Number.isNaN(t) ? null : (now - t) / 86_400_000; };
/** Harbor's corpus: the streams that can really be had (cached, a direct link, or 30 seeders or more), and of
 *  those the cinema copies and the web or disc releases. */
export function corpusOf(items: Scorable[]): Corpus {
  const tracked = items.filter((s) => !!cachedBadge(s) || !!s.url || (s.seeders ?? 0) >= 30); const src = tracked.map((s) => sourceOf(textOf(s)));
  return { tracked: tracked.length, theater: src.filter(isTheater).length, webish: src.filter((x) => x === 'WEB-DL' || x === 'WEBRip' || x === 'BluRay').length };
}

/** What a stream's text says beyond its resolution: HDR, audio, the kind of release, the audio languages. */
export function traitsOf(s: Scorable): { hdr: Hdr | null; audio: Audio; source: Source; langs: string[] } {
  const text = textOf(s); return { hdr: first(HDR_RX, text), audio: first(AUDIO_RX, text) ?? 'Other', source: sourceOf(text), langs: audioLangsOf(text) };
}
export const isCinemaCopy = (x: Source): boolean => isTheater(x) || x === 'SCR';
/** One stream's score and tier, with the reasons (signal, points). */
export function scoreStream<T extends Scorable>(s: T, o: ScoreOpts = {}, corpus?: Corpus): Scored<T> {
  const text = textOf(s); const reasons: [string, number][] = []; const add = (why: string, n: number) => { if (n) reasons.push([why, n]); };
  const cached = !!cachedBadge(s);
  if (cached) add('cached', 60); else if (s.url) add('direct url', 25);
  const r = s.resolution; add(`${r || 'SD'}`, r >= 2160 ? 25 : r >= 1080 ? 20 : r >= 720 ? 8 : r >= 480 ? 2 : 0);
  const hdr = first(HDR_RX, text); if (hdr) add(hdr, hdr === 'DV+HDR10' || hdr === 'DV' ? 6 : 5);
  if (s.codec === 'hevc' || s.codec === 'av1') add(s.codec.toUpperCase(), 1);
  const audio = first(AUDIO_RX, text) ?? 'Other';
  add(audio, audio === 'Atmos' ? 3 : audio === 'TrueHD' || audio === 'DTS-HD MA' ? 2 : audio === 'DD+' ? 1 : 0);
  const ch = CHANNELS[/\b(7\.1|5\.1|6\.1|2\.1|2\.0)\b/.exec(text)?.[1] ?? ''] ?? 2; if (ch >= 6) add(`${ch}.0 channels`, 2);
  if (!cached && s.seeders != null) {
    const seed = Math.min(Math.floor(s.seeders / 10), 10);
    if (seed > 0) add(`seeders=${s.seeders}`, seed); else if (!s.url && s.infoHash && s.seeders === 0) add('zero-seeders-stale-meta', -20);
  }
  if (s.infoHash && s.seeders === 0 && !cached) add('zero-seeders-soft', -8);
  const group = groupOf(s); if (TRUSTED_GROUPS.has(group)) add(`group:${group}`, 2);
  const source = sourceOf(text); if (source === 'REMUX') add('REMUX', 3);
  add(source, source === 'CAM' ? -80 : source === 'TS' || source === 'HDTS' ? -60 : source === 'TC' ? -50 : source === 'SCR' ? -40 : 0);
  const repack = Number(/\bREPACK(\d)?\b/i.exec(text)?.[1] ?? (/\bREPACK\b/i.test(text) ? 1 : 0)); if (/\bPROPER\b/i.test(text) || repack) add('PROPER/REPACK', Math.min(2, repack || 1));
  if (s.url && !cached) add('prelinked-url', 4);
  // (What a browser's player struggles with: DTS and TrueHD audio, AVI/WMV, AV1.)
  const container = /\.(mkv|avi|wmv|mp4)(?:\?|$)/i.exec(s.filename || s.url || '')?.[1]?.toLowerCase();
  let play = 0; if (audio === 'DTS' || audio === 'DTS-HD MA') play -= 6; if (audio === 'TrueHD') play -= 4; if (container === 'mkv' && (audio === 'DTS' || audio === 'TrueHD')) play -= 3; if (container === 'avi' || container === 'wmv') play -= 8; if (s.codec === 'av1') play -= 2;
  add('player-unfriendly', play);
  // (The audio languages against the user's: +12 a match, +4 several, −14 another, −3 not said.)
  const langs = audioLangsOf(text);
  if (o.langs?.length) {
    if (!langs.length) add('language-unknown', -3);
    else if (langs.some((l) => o.langs!.includes(l))) add('preferred-language', 12);
    else if (langs.includes('multi')) add('multi-language', 4); else add('language-mismatch', -14);
  }
  // (Harbor's trusted add-ons, and the user's order of sources: 12, 8, 4 for the first three.)
  const an = s.sourceName ?? ''; add('addon-trust', /mediafusion|comet/i.test(an) ? 8 : /easynews|torrentio/i.test(an) ? 4 : 0);
  if (o.priority != null) add(`addon-priority-${o.priority}`, Math.max(0, 12 - o.priority * 4));
  const theater = isTheater(source); const size = s.size ?? 0; const rn = resName(r); const now = o.now ?? Date.now();
  // (A bitrate the connection cannot carry: the size over the length against the bandwidth set.)
  const bw = o.bandwidth ?? 0;
  if (bw > 0) {
    const need = size && o.runtime ? (size * 8) / (o.runtime * 60) / 1e6 : 0;
    if (need > bw * 1.1) add('bitrate-exceeds-budget', (need > bw * 1.5 ? -120 : -45) + (cached ? 10 : 0));
    else if (need > bw * 0.8) add('bitrate-tight', -12);
    else if (rn === '4K' && bw < 25) add('low-bandwidth-4k', cached ? -30 : -60);
    else if (rn === '1080p' && bw < 8) add('low-bandwidth-1080p', cached ? -20 : -45);
  }
  // (Smaller than its resolution and length allow — a mislabelled file —, unless a cinema copy or a known small encoder.)
  const min = expectedMinBytes(r, o.runtime);
  if (size > 0 && min && size < min && !theater && !isLossy(group)) { const q = size / min; add('size-mismatch', q < 0.25 ? -120 : q < 0.5 ? -60 : q < 0.75 ? -20 : 0); }
  // (Harbor's «title says 1080p, file name says cam» check is not needed: the source is read from all the text, so a
  // cam named anywhere already makes it a cinema copy.)
  const days = o.kind === 'series' ? null : daysSince(o.released, now);
  if (days != null && days < 90 && size > 0 && !theater) {
    // (A film out less than 90 days: a «4K» under 6 GB, a 1080p under 1.5 GB, a 720p under 0.6 GB is not what it says;
    // under 250 MB, or under 500 MB (five a minute of its length), it is no film at all.)
    const gb = size / 1024 ** 3; add('undersized-new-release', rn === '4K' && gb < 6 ? -250 : rn === '1080p' && gb < 1.5 ? -200 : rn === '720p' && gb < 0.6 ? -80 : 0);
    const mb = size / 1024 ** 2; add('new-release-tiny', mb < 250 ? -250 : mb < Math.max(500, (o.runtime ?? 0) * 5) ? -200 : 0);
  }
  if (days != null && days < 150) add('fresh-release', freshAdjust(source, rn, days, !!min && size >= min, corpus));
  return { s, score: reasons.reduce((a, [, n]) => a + n, 0), tier: tierOf(r, source, hdr), source, reasons, hdr, audio, langs };
}
/** A film still in cinemas (Harbor's freshTheatricalAdjust): when the others are mostly cinema copies, a «web» or
 *  «disc» release is a fake and the cinema copy is what there is; else a very new disc release is doubted a little. */
function freshAdjust(source: Source, rn: string, days: number, sized: boolean, c?: Corpus): number {
  const theater = isTheater(source); const disc = source === 'BluRay' || source === 'REMUX';
  const high = source === 'WEB-DL' || source === 'WEBRip' || disc || rn === '1080p' || rn === '4K';
  const dominated = !!c && c.tracked >= 4 && c.theater / c.tracked >= 0.4 && c.theater > c.webish;
  if (!dominated && days >= 30) return 0;
  if (theater) return dominated ? (source === 'CAM' ? 95 : source === 'TS' || source === 'HDTS' ? 75 : 65) : days < 14 ? 25 : 0;
  if (!high) return 0;
  if (dominated) return disc ? -200 : days < 0 ? -160 : days < 14 ? -90 : -45;
  if (disc && days < 14) return -55;
  if (days < 0 && !sized) return -35;
  return -10;
}

/** The streams best first: by score, the cached ones before the rest; then the pick — the first cached one that is
 *  not a cinema copy, else the first that is not, else the first of all — and the best of each tier. `byOrder`
 *  (the user asked for their order of sources, the order the items come in): each source's place scores, and the
 *  sources higher in it come first, the pick moved up to a better-placed one (cached when it was), as Harbor's
 *  priority does — only when the user set one, so an add-on's install order alone never weighs. `favourites`: the
 *  groups he starred, ahead of all where they are as right as the rest (favouredFirst). */
export function rankBest<T extends Scorable>(items: T[], o: ScoreOpts & { byOrder?: boolean; favourites?: Place } = {}): { primary: T | null; all: Scored<T>[]; byTier: Partial<Record<Tier, T>> } {
  const order = new Map<string, number>(); for (const s of items) { const k = s.sourceId ?? s.sourceName ?? ''; if (!order.has(k)) order.set(k, order.size); }
  const pri = (s: Scorable) => order.get(s.sourceId ?? s.sourceName ?? '') ?? 0;
  const corpus = corpusOf(items); const many = !!o.byOrder && order.size > 1;
  let all = items.map((s) => scoreStream(s, { ...o, ...(many ? { priority: pri(s) } : {}) }, corpus)).sort((a, b) => b.score - a.score).sort((a, b) => Number(!!cachedBadge(b.s)) - Number(!!cachedBadge(a.s)));
  let primary = all.find((x) => cachedBadge(x.s) && !isTheater(x.source)) ?? all.find((x) => !isTheater(x.source)) ?? all[0] ?? null;
  if (many) {
    all = [...all].sort((a, b) => pri(a.s) - pri(b.s));
    if (primary) { const need = !!cachedBadge(primary.s); primary = all.find((x) => pri(x.s) < pri(primary!.s) && !isTheater(x.source) && (!need || cachedBadge(x.s))) ?? primary; }
  }
  const ahead = o.favourites && favouredFirst(all, o.favourites, o); if (ahead) { all = ahead; primary = all[0]; }
  const byTier: Partial<Record<Tier, T>> = {};
  for (const x of all) if (!byTier[x.tier] && cachedBadge(x.s)) byTier[x.tier] = x.s;
  for (const x of all) if (!byTier[x.tier]) byTier[x.tier] = x.s;
  return { primary: primary?.s ?? null, all, byTier };
}
/** What says against a stream whoever made it: another language, more than the line can carry, a file far too small so soon
 *  after the release, nobody to have it from. (A small file alone does not: that may be what the group is liked for.) */
const AGAINST = new Set(['language-mismatch', 'bitrate-exceeds-budget', 'low-bandwidth-4k', 'low-bandwidth-1080p', 'undersized-new-release', 'new-release-tiny', 'zero-seeders-stale-meta', 'zero-seeders-soft']);
/** Scored streams, best first, with the favourite groups' ahead: never one `right` says no to, a cinema copy, one that must
 *  be fetched first while others are ready on a service, one that one or two people share while others are safer, one with
 *  something against it that others do not have, or a lower resolution than the first of what is left has — or than the one
 *  chosen in Settings (`want`), where that is less. Null when there is no such favourite. */
export function favouredFirst<T extends Scorable>(all: Scored<T>[], place: Place, o: Pick<ScoreOpts, 'want' | 'right'> = {}): Scored<T>[] | null {
  const at = new Map<Scored<T>, number>(); for (const x of all) { const n = place(groupsOfStream(x.s)); if (n < Infinity && (o.right?.(x.s) ?? true)) at.set(x, n); } if (!at.size) return null;
  const left = [...rightest(o.right ? all.filter((x) => o.right!(x.s)) : all, (x) => !isTheater(x.source) && x.source !== 'SCR', (x) => !!cachedBadge(x.s), (x) => !!x.s.url || !!cachedBadge(x.s) || (x.s.seeders ?? 3) >= 3, (x) => !x.reasons.some(([r]) => AGAINST.has(r)))];
  const least = Math.min(left[0]?.s.resolution ?? 0, o.want || Infinity), right = new Set(left.filter((x) => (x.s.resolution ?? 0) >= least)); return ![...right].some((x) => at.has(x)) ? null : favouritesFirst(all, (x) => at.get(x) ?? Infinity, (x) => right.has(x));
}
/** «Blu-ray first» over a ranking: the first Blu-ray release in its order (so cached first, the user's source order
 *  kept) that is not a cinema copy; the ranking's own pick when there is none. */
export function bluRayPick<T extends Scorable>(r: { primary: T | null; all: Scored<T>[] }): T | null {
  return r.all.find((x) => !isTheater(x.source) && x.source !== 'SCR' && isBluRay(textOf(x.s)))?.s ?? r.primary;
}
