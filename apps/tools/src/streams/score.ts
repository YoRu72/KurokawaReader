// «Best stream» picking: each stream scored from what its text and the services say — cached on a debrid service
// +60 (else a direct link +25), the resolution, HDR, codec, audio, channels, seeders, a trusted release group, remux,
// proper/repack, cinema copies far down (CAM −80, telesync −60, telecine −50, screener −40), formats this player
// struggles with a little down — and put in a tier (4K Dolby Vision … SD, ROUGH for cinema copies). The pick:
// cached first, then the best that is not a cinema copy; a cam only when nothing else is there. Ported from
// Harbor's src/lib/streams/scoring/ (scoring-stream.ts, scoring-resolution.ts, scoring-audio.ts, scoring-rank.ts)
// and parser/ (source, HDR, audio, trusted groups), MIT, over our StreamItem.
import type { StreamItem } from './parse';
import { cachedBadge } from './cached';
import { releaseGroupOf } from './trust';

export type Source = 'CAM' | 'HDTS' | 'TS' | 'TC' | 'SCR' | 'REMUX' | 'BluRay' | 'WEB-DL' | 'WEBRip' | 'HDRip' | 'DVDRip' | 'HDTV' | 'Other';
export type Tier = '4K_DV' | '4K_HDR' | '4K' | '1080p_HDR' | '1080p' | '720p' | 'SD' | 'ROUGH';
export const TIER_ORDER: Tier[] = ['4K_DV', '4K_HDR', '4K', '1080p_HDR', '1080p', '720p', 'SD', 'ROUGH'];
type Hdr = 'DV+HDR10' | 'DV' | 'HDR10+' | 'HLG' | 'HDR10';
type Audio = 'TrueHD' | 'DTS-HD MA' | 'DTS' | 'DD+' | 'AC3' | 'AAC' | 'FLAC' | 'Opus' | 'Atmos' | 'Other';
type Scorable = Pick<StreamItem, 'name' | 'title' | 'description' | 'filename' | 'url' | 'infoHash' | 'resolution' | 'codec' | 'seeders' | 'cached'>;
export interface Scored<T> { s: T; score: number; tier: Tier; source: Source; reasons: [string, number][] }

const SOURCE_RX: [RegExp, Source][] = [
  [/\bHC[\s._-]?(?:HDRip|HD[\s._-]?Rip|CAM(?:Rip)?)\b/i, 'CAM'],
  [/\b(?:HD|Clean|New|HQ|TS)[\s._-]?CAM(?:Rip)?\b|\bCAM(?:Rip)?\b/i, 'CAM'],
  [/\bHD[\s._-]?TS\b|\bHDTS\b/i, 'HDTS'],
  [/\bTELESYNC\b|\bTS[\s._-]?Rip\b|\bPDVDRip\b|\bTS\b(?=[\s._-]\d{3,4}[pi]\b)|(?<=\b(?:19|20)\d{2}[\s._-])TS\b/i, 'TS'],
  [/\bTELECINE\b|\bHD[\s._-]?TC\b|\bTC\b(?=[\s._-]\d{3,4}[pi]\b)|(?<=\b(?:19|20)\d{2}[\s._-])TC\b/i, 'TC'],
  [/\bSCREENER\b|\bDVDSCR\b|\bDVDScreener\b|\bBDSCR\b|\bWEB[\s._-]?SCR\b|\bSCR\b/i, 'SCR'],
  [/\bRemux\b/i, 'REMUX'], [/\bBluRay\b|\bBDRip\b|\bBRRip\b/i, 'BluRay'], [/\bWEB[.-]?DL\b/i, 'WEB-DL'], [/\bWEBRip\b|\bWEB-Rip\b/i, 'WEBRip'],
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

/** One stream's score and tier, with the reasons (signal, points). */
export function scoreStream<T extends Scorable>(s: T): Scored<T> {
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
  return { s, score: reasons.reduce((a, [, n]) => a + n, 0), tier: tierOf(r, source, hdr), source, reasons };
}

/** The streams best first: by score, the cached ones before the rest; then the pick — the first cached one that is
 *  not a cinema copy, else the first that is not, else the first of all. */
export function rankBest<T extends Scorable>(items: T[]): { primary: T | null; all: Scored<T>[] } {
  const all = items.map(scoreStream).sort((a, b) => b.score - a.score).sort((a, b) => Number(!!cachedBadge(b.s)) - Number(!!cachedBadge(a.s)));
  const primary = all.find((x) => cachedBadge(x.s) && !isTheater(x.source)) ?? all.find((x) => !isTheater(x.source)) ?? all[0] ?? null;
  return { primary: primary?.s ?? null, all };
}
