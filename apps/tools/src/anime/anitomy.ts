// Release names taken apart the anitomy way, enough for matching torrents to episodes: the group in the leading
// brackets, the resolution, the episode number (or a range for a batch), the season, the title that is left.
export interface Parsed { title: string; episode?: number; episodeEnd?: number; season?: number; resolution?: string; group?: string; batch: boolean; year?: number; terms: string[];
  /** The last season of a pack of several («Season 1,2,3», «S01-S03»); a range of years («(2023-2026)»), never episodes. */
  seasonEnd?: number; yearEnd?: number;
  /** The audio the name states: Japanese with subtitles (none said), dual, several tracks («MULTi»), an English dub. */
  audio: ReleaseAudio;
  /** (AN3) The release's version (2 for «05v2»); its checksum in brackets («[ABCD1234]»); a part of one episode
   *  («05 Part 2», «05b»); the kind of extra when the name says it is not an episode (an opening, a special…). */
  version?: number; crc?: string; part?: number; extra?: ExtraKind }
export type ReleaseAudio = 'sub' | 'dual' | 'multi' | 'dub';
/** What a file is when it is not a regular episode. */
export type ExtraKind = 'ncop' | 'nced' | 'op' | 'ed' | 'pv' | 'cm' | 'menu' | 'sp' | 'ova' | 'recap' | 'preview' | 'sample' | 'other';

const RES = /\b(2160p|1080p|720p|540p|480p|4k|\d{3,4}x(\d{3,4}))\b/i;
// (A trailing scene-style group — «…H.264-VARYG», «x265-Tsundere-Raws» — taken only after a codec, source or audio word.)
const TECH_TAIL = /(?:^|[\s.])(?:x26[45]|h\.?26[45]|hevc|avc|av1|xvid|divx|mpeg-?2|aac[\d.]*|ddp?[\d.]*|e?ac-?3|dts(?:-?hd)?|flac|opus|truehd|atmos|web-?dl|web-?rip|bluray|blu-ray|bdrip|brrip|hdtv|remux|\d{3,4}p|10-?bit|8-?bit|multi|dual|vostfr|repack|proper)$/i;
const isYearRange = (a: number, b: number) => a >= 1950 && a <= 2099 && b >= 1950 && b <= 2099 && b - a > 0 && b - a < 30;
const KEYWORDS = /\b(x264|x265|h\.?264|h\.?265|hevc|avc|aac|flac|opus|ac3|eac3|dts|10.?bit|8.?bit|hi10p?|bd|bdrip|bluray|blu-ray|web(?:-?dl|rip)?|hdtv|dvd(?:rip)?|dual.?audio|multi.?sub(?:s)?|uncensored|batch|complete|remux|repack|proper|hdr|dv|raw|english|japanese|subbed|dubbed|dub|sub|v\d)\b/gi;

export function parseFilename(name: string): Parsed {
  let s = name.replace(/\.(mkv|mp4|avi|webm|ts|torrent)$/i, '').replace(/_/g, ' ');
  // (AN3) A scene-style name — «Show.Name.S01E03.1080p.WEB-DL» — read with its dots as spaces (a decimal «11.5», a codec's «5.1» kept).
  if (!/\s/.test(s.trim()) && (s.match(/\./g) ?? []).length >= 2) s = s.replace(/\.(?!\d(?:\D|$))/g, ' ');
  const terms: string[] = [];
  let group: string | undefined;
  const g = /^\s*\[([^\]]+)\]/.exec(s); if (g) { group = g[1].trim(); s = s.slice(g[0].length); }
  let yearEnd: number | undefined;
  // (AN3) A checksum in brackets — eight hex digits — and the version («v2», «05v2», «[v2]») read before the words go.
  let crc: string | undefined; let version: number | undefined;
  { const c = /[\[(]([0-9A-F]{8})[\])]/i.exec(s); if (c && !/^\d{8}$/.test(c[1])) crc = c[1].toUpperCase(); }
  { const v = /(?:\b\d{1,4}|[\s[(])v(\d)\b/i.exec(s); if (v) version = Number(v[1]); }
  // (Harbor's REPACK: a REPACK or PROPER is a second version, «REPACK2» a third.)
  if (version === undefined) { const rp = /\b(?:REPACK|PROPER|RERIP)(\d)?\b/i.exec(s); if (rp) version = 1 + Number(rp[1] ?? 1); }
  const brackets: string[] = []; for (let i = 0; i < 4; i++) { const before = s; s = s.replace(/[\[(]([^\[\]()]*)[\])]/g, (_m, inner: string) => { brackets.push(inner); return ' '; }); if (s === before) break; } s = s.replace(/[\[\]()]/g, ' ');
  if (!group) { const tg = /-([A-Za-z0-9]\w*(?:-[A-Za-z]\w*)?)\s*$/.exec(s); if (tg && !/^\d+$/.test(tg[1]) && TECH_TAIL.test(s.slice(0, tg.index))) { group = tg[1]; s = s.slice(0, tg.index); } }
  const whole = `${s} ${brackets.join(' ')}`;
  let resolution: string | undefined;
  for (const b of [s, ...brackets]) { const m = RES.exec(b); if (m) { resolution = m[2] ? `${m[2]}p` : m[1].toLowerCase() === '4k' ? '2160p' : m[1].toLowerCase(); break; } }
  s = s.replace(RES, ' ');
  for (const b of brackets) for (const k of b.match(KEYWORDS) ?? []) terms.push(k.toLowerCase());
  // (An SxxEyy inside brackets — «(Season 1,2,3 & Fixed S03E05,S03E06)» — does not make a pack one episode.)
  const batchWord = /\b(batch|complete)\b/i.test(whole);
  // (Only the words here: a range or a season makes a batch once read as one below — «Season 2 - 01», «Zom 100 - 05» are single episodes.)
  const batch = batchWord && !/\bs\d{1,2}\s*e\d{1,4}\b/i.test(s);
  let episode: number | undefined, episodeEnd: number | undefined, season: number | undefined, seasonEnd: number | undefined, year: number | undefined; let tail = '';
  // (AN3) «05a» / «05b»: one episode in two parts — the letter read as the part, the number left for the episode.
  let abPart: number | undefined; s = s.replace(/(\s[-–]\s*\d{1,4})([ab])(?=(?:v\d)?(?:\s|$))/, (_m, n: string, l: string) => { abPart = l === 'a' ? 1 : 2; return n; });
  const yr = /\b(19[89]\d|20[0-4]\d)\b/.exec(s) ?? /\b(19[89]\d|20[0-4]\d)\b/.exec(brackets.join(' ')); if (yr) year = Number(yr[1]);
  const se = /\bS(\d{1,2})\s*E(\d{1,4}(?:\.\d)?)(?:\s*[-~]\s*E?(\d{1,4}))?\b/i.exec(s);
  if (se) { season = Number(se[1]); episode = Number(se[2]); if (se[3]) episodeEnd = Number(se[3]); s = s.slice(0, se.index); }
  else {
    const sn = /\b(?:S(\d{1,2})|Season\s*(\d{1,2})|(\d{1,2})(?:nd|rd|th)\s+Season)\b/i.exec(whole); if (sn) season = Number(sn[1] ?? sn[2] ?? sn[3]);
    const sm = /\bSeasons?\s*(\d{1,2})((?:\s*(?:[,&+]|and)\s*\d{1,2}\b)+|\s*[-~]\s*\d{1,2}\b)/i.exec(whole) ?? /\bS(\d{1,2})(\s*[-~]\s*S\d{1,2})\b/i.exec(whole);
    if (sm) { const last = Number(/(\d{1,2})\D*$/.exec(sm[2])![1]); if (last > Number(sm[1])) { season = Number(sm[1]); seasonEnd = last; } }
    for (const b of brackets) { const r = /^\s*(\d{1,4})\s*[-~]\s*(\d{1,4})\s*$/.exec(b); if (r && isYearRange(Number(r[1]), Number(r[2]))) { year = Number(r[1]); yearEnd = Number(r[2]); } else if (r) { episode = Number(r[1]); episodeEnd = Number(r[2]); } }
    // (AN3) «Season 2 - 04», «Part 2 - 03»: the season's or part's number blanked (same length) so it is never read as a range's start.
    const s0 = s; s = s.replace(/\b(?:Season\s*\d{1,2}|S\d{1,2}|\d{1,2}(?:st|nd|rd|th)\s+Season|Part\s*\d{1,2}|Cour\s*\d)\b/gi, (x) => x.replace(/\d/g, '#'));
    const dashed = /\s[-–]\s*(\d{1,4})\s*[-~]\s*(\d{1,4})\b/.exec(s); let range = dashed ?? /\b(\d{1,3})\s*[-~]\s*(\d{1,3})\b(?!p)/.exec(s);
    // (A title ending in a number — «Mob Psycho 100 - 05», «Bungou Stray Dogs 4 - 05» —: the number is the title's, « - 05» the
    // episode. A bare range counts only rising, and after a title word only unspaced («01-12»), zero-padded or named a batch.)
    if (range && !dashed && !isYearRange(Number(range[1]), Number(range[2])) && (Number(range[2]) <= Number(range[1]) || (/\s[-~]\s/.test(range[0]) && !/^0/.test(range[1]) && !batchWord && !!s.slice(0, range.index).trim()))) range = null;
    let ep = /\s[-–]\s*(?:E|EP|Episode)?\s*(\d{1,4}(?:\.\d)?)(?:v\d)?\b(?!p|x|\s*[-~]\s*\d)/i.exec(s) ?? /\b(?:E|EP|Episode)\s*(\d{1,4}(?:\.\d)?)\b/i.exec(s) ?? /\s(\d{2,4}(?:\.\d)?)(?:v\d)?\s*$/.exec(s.trim() + ' ') ?? /\s(\d{2,4})(?:v\d)?\s+(?=[\[(]|$)/.exec(s);
    // (A pack named by a number — «[Group] 86 (Eighty Six) [Batch]» —: the number is the title, not an episode.)
    const numberTitle = batchWord && !!ep && !s.slice(0, ep.index).trim();
    if (numberTitle) ep = null;
    if (episodeEnd !== undefined) { /* a range in brackets */ }
    else if (range && isYearRange(Number(range[1]), Number(range[2]))) { /* years, not episodes */ }
    else if (range && (!ep || range.index <= ep.index)) { episode = Number(range[1]); episodeEnd = Number(range[2]); s = s.slice(0, range.index); }
    else if (ep) { episode = Number(ep[1]); tail = s0.slice(ep.index + ep[0].length); s = s.slice(0, ep.index); }
    else if (!numberTitle && /^\s*\d{1,4}(?:v\d)?\s*$/.test(s)) episode = Number(/\d{1,4}/.exec(s)![0]);   // (a name that is only the number: «05.mkv»)
    s = s0.slice(0, s.length);
  }
  // (AN3) A part of one episode: «05 Part 2», «05 pt.2», «05b» — only after the episode's number, never a title's «Part 2».
  let part: number | undefined;
  if (episode !== undefined && episodeEnd === undefined) { const pm = /^\s*(?:[-–]\s*)?(?:part|pt)\.?\s*(\d)\b/i.exec(tail); if (pm) part = Number(pm[1]); }
  if (episode !== undefined && part === undefined && abPart) part = abPart;
  s = s.replace(KEYWORDS, ' ').replace(/\s[-–]\s*$/, '').replace(/\s+/g, ' ').trim();
  if (season === undefined) { const t = /\s(\d)(?:nd|rd|th)?\s*(?:season)?$/i.exec(s); if (t && Number(t[1]) <= 9 && /season/i.test(t[0])) { season = Number(t[1]); s = s.slice(0, t.index).trim(); } }
  // (A year ending a series' title — «Red River 2026 S01E23» —: kept as `year`, the title read without it; titleForms gives both.)
  if (episode !== undefined || season !== undefined) { const ty = /\s(19[5-9]\d|20\d\d)(?:\s*[/|])?$/.exec(s); if (ty && s.slice(0, ty.index).trim()) { year ??= Number(ty[1]); s = s.slice(0, ty.index).replace(/\s*[/|]\s*$/, '').trim(); } }
  // (Harbor's season pack: a season and no episode — «S1 [BDRip]», «Season 2», «Complete» — is the whole season.)
  const seasonPack = season !== undefined && episode === undefined && /(?:\bs\d{1,2}\b(?!\s*e\d)|\bseasons?\s*\d|\bcomplete\b|\d(?:st|nd|rd|th)\s+season)/i.test(whole);
  const extra = extraKind(name, episode);
  return { title: s, episode, episodeEnd, season, resolution, group, batch: batch || seasonPack || episodeEnd !== undefined, year, terms, audio: audioOf(name), ...(seasonEnd ? { seasonEnd } : {}), ...(yearEnd ? { yearEnd } : {}), ...(version ? { version } : {}), ...(crc ? { crc } : {}), ...(part ? { part } : {}), ...(extra ? { extra } : {}) };
}
/* ---------- (AN3) extras: openings and endings without credits, previews, menus, specials — never an episode ---------- */
const EXTRA_WORDS: [RegExp, ExtraKind][] = [
  [/^nc ?op\d*[a-z]?$|^creditless ?op(ening)?\d*$/i, 'ncop'], [/^nc ?ed\d*[a-z]?$|^creditless ?ed|^creditless ?ending\d*$/i, 'nced'], [/^creditless$/i, 'ncop'],
  [/^op\d{0,2}[a-z]?$|^opening\d*$/i, 'op'], [/^ed\d{0,2}[a-z]?$|^ending\d*$/i, 'ed'], [/^pv\d*$|^trailer\d*$|^teaser\d*$|^promo\d*$/i, 'pv'], [/^cm\d*$/i, 'cm'], [/^menu\d*$/i, 'menu'],
  [/^sp\d*$|^specials?\d*$|^s00e\d+$/i, 'sp'], [/^ova\d*$|^oad\d*$|^ona\d*$/i, 'ova'], [/^recap\d*$/i, 'recap'], [/^preview\d*$|^yokoku\d*$/i, 'preview'], [/^sample$/i, 'sample'],
  [/^extras?$|^bonus$|^featurettes?$|^interviews?$|^scans?$/i, 'other']];
/** The kind of extra a file is, from its name (and its folder): undefined for a regular episode. `episode` is the
 *  number the parser found — a name like «Show - 05 (Specials folder)» keeps its episode, a «Show - SP1» does not. */
export function extraKind(path: string, episode?: number): ExtraKind | undefined {
  const parts = path.split(/[\\/]/); const name = parts.pop() ?? path; const stem = name.replace(/\.[a-z0-9]{2,4}$/i, '');
  if (/\bS00\s*E\d/i.test(stem)) return 'sp';
  // (A decimal episode — «11.5» — is a special between two episodes.)
  if (episode !== undefined && !Number.isInteger(episode)) return 'sp';
  const words = stem.replace(/\[[^\]]*\]/g, ' ').split(/[\s_.\-()[\]~]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]; const w2 = i + 1 < words.length ? `${w} ${words[i + 1]}` : '';
    for (const [re, k] of EXTRA_WORDS) {
      if (!(re.test(w) || (w2 && re.test(w2)))) continue;
      // (OP and ED and SP alone are words of a title too — «One Piece OP» is rare, «Ed» a name —: counted only near the end, or with a number.)
      if ((k === 'op' || k === 'ed' || k === 'sp' || k === 'other') && !/\d/.test(w) && i < words.length - 3) continue;
      if ((k === 'op' || k === 'ed') && episode !== undefined && !/\d/.test(w)) continue;
      if (k === 'other' && episode !== undefined) continue;
      return k;
    }
  }
  // (Only the folder says so: «Extras/», «Specials/», «NCOP/» — unless the name is clearly an episode.)
  if (episode === undefined) for (const d of parts.slice(-2)) { const k = EXTRA_WORDS.find(([re]) => re.test(d.trim()))?.[1]; if (k) return k; }
  return undefined;
}
/** Does a torrent's name belong to this episode of this show (or a batch holding it)? With `season`, a release
 *  naming another season does not (one naming none still may: absolute numbering). */
export function matchesEpisode(p: Parsed, episode: number, season?: number): boolean {
  if (!seasonFits(p, season)) return false;
  if (p.episodeEnd !== undefined && p.episode !== undefined) return episode >= p.episode && episode <= p.episodeEnd;
  if (p.episode !== undefined) return p.episode === episode;
  return p.batch;
}
/** Does the release's season (or seasons, for a pack of several) take in this one? Yes when either is unknown. */
export function seasonFits(p: Parsed, season?: number): boolean {
  if (!season || p.season === undefined) return true;
  return season >= p.season && season <= (p.seasonEnd ?? p.season);
}
/** A release's title with and without the year it was named with («Red River» and «Red River 2026»). */
export const titleForms = (p: Parsed): string[] => (p.year && p.title && !p.title.includes(String(p.year)) ? [p.title, `${p.title} ${p.year}`] : [p.title]);
/** The audio a release's name states. «MULTi» (any case) is several audio tracks; «Multi-Subs» / «Multi Sub» / «Multiple Subtitle» is
 *  subtitles only and says nothing of the audio. */
export function audioOf(title: string): ReleaseAudio {
  if (/\bDUAL\b/.test(title) || /\bdual[\s._-]?audio\b/i.test(title)) return 'dual';
  if (/\bmulti\b(?![\s._-]?sub(?:s|titles?)?\b)/i.test(title) || /\bmulti[\s._-]?audio\b/i.test(title)) return 'multi';
  if (/\b(english[\s._-]?dub|dubbed|eng[\s._-]?dub)\b/i.test(title)) return 'dub';
  return 'sub';
}
/** The subtitle languages a release's name states (ISO 639-1; «multi» for multi-subs); empty when it says none —
 *  for most English fansubs the default. */
export function subLanguages(name: string): string[] {
  const n = ` ${name} `; const out = new Set<string>();
  if (/\bmulti(?:ple)?[ ._-]?sub(?:s|titles?)?\b/i.test(n)) out.add('multi');
  if (/\b(?:eng(?:lish)?[ ._-]?subs?|eng(?:lish)?[ ._-]?subbed|english)\b/i.test(n)) out.add('en');
  if (/\b(?:vostfr|subfrench|french[ ._-]?subs?|vf|vff|truefrench|french)\b/i.test(n)) out.add('fr');
  if (/\b(?:sub[ ._-]?ita|ita(?:lian)?[ ._-]?subs?|italian)\b/i.test(n)) out.add('it');
  if (/\b(?:vose|castellano|latino|spa(?:nish)?[ ._-]?subs?|espa[ñn]ol|subesp)\b/i.test(n)) out.add('es');
  if (/\b(?:pt[ ._-]?br|portugu[eê]s|legendado)\b/i.test(n)) out.add('pt');
  if (/\b(?:ger(?:man)?[ ._-]?subs?|german|deutsch|gersub)\b/i.test(n)) out.add('de');
  if (/\b(?:rus(?:sian)?[ ._-]?subs?|russian)\b|[а-яё]{3,}/i.test(n)) out.add('ru');
  if (/\b(?:ara?(?:bic)?[ ._-]?subs?|arabic)\b|[\u0600-\u06ff]{3,}/i.test(n)) out.add('ar');
  if (/简|繁|中字|字幕|\bCH[ST]\b|\bBIG5\b|\bGB\b/.test(n)) out.add('zh');
  return [...out];
}
export function similar(a: string, b: string): number {
  const n = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const x = n(a), y = n(b); if (!x || !y) return 0; if (x === y) return 1;
  const bi = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const A = bi(x), B = bi(y); let hit = 0; for (const [k, v] of A) hit += Math.min(v, B.get(k) ?? 0);
  return (2 * hit) / (x.length - 1 + y.length - 1);
}
/** More than one episode: said so, or a season's number with none of an episode («S01 1080p BluRay»). */
export const isPack = (p: Parsed): boolean => p.batch || (p.season !== undefined && p.episode === undefined && !p.extra);
/** How well a release's subtitles suit the reader: 0 only foreign languages named (VOSTFR, SUBFRENCH…), 1 English or
 *  none named (most English releases name none), 2 the reader's own non-English language or multi-subs. */
export function subFit(title: string, langs: string[]): number {
  const named = subLanguages(title); const want = langs.map((x) => x.slice(0, 2).toLowerCase()).filter((x) => x !== 'en');
  if (named.includes('multi') || named.some((x) => want.includes(x))) return want.length ? 2 : 1;
  return !named.length || named.includes('en') ? 1 : 0;
}
/** The least of that a reader of these languages can read: with English among them (or none chosen) 1, else his own. */
export const readFit = (langs: readonly string[]): number => (!langs.length || langs.some((l) => /^en/i.test(l)) ? 1 : 2);
