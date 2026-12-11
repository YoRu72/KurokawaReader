// How well a subtitle fits the video by its release (S4): the source family (Remux, Blu-ray, WEB-DL, WEBRip, HDTV, DVD,
// CAM), the group, the episode, the resolution, HDR and the cut read from both names; a confidence (exact, high,
// medium, low, incompatible) and a percent whose bands never overlap, so a weak best never looks like a well-supported
// match. The subtitle panel marks each row with it and offers «Better match». A search's results are kept 10 minutes.
// Pure (tests/submatchq.cjs).
export type SourceClass = 'remux' | 'bluray' | 'webdl' | 'webrip' | 'hdtv' | 'dvd' | 'cam';
export interface ReleaseTags { group: string | null; source: SourceClass | null; resolution: string | null; hdr: string[]; edition: string[]; season: number | null; episode: number | null; episodeEnd: number | null; proper: boolean; repack: boolean }
export type MatchConfidence = 'exact' | 'high' | 'medium' | 'low' | 'incompatible';
/** A reason a match was judged so: a key of the app's strings and its values. */
export interface MatchReason { k: 'rmEpisode' | 'rmOtherEpisode' | 'rmGroup' | 'rmSource' | 'rmSourceNear' | 'rmSourceOff' | 'rmRes' | 'rmResOff' | 'rmHdr' | 'rmEdition' | 'rmEditionOff' | 'rmCutOff' | 'rmSynced'; v?: Record<string, string | number> }

export function confidenceRank(c: MatchConfidence): number { return c === 'exact' ? 5 : c === 'high' ? 4 : c === 'medium' ? 3 : c === 'low' ? 2 : 0; }
const clampPct = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));
/** The evidence as a stable, absolute percent: exact 100, high 75–99, medium 50–74, low 20–49, incompatible 0–19. */
export function compatibilityPercent(c: MatchConfidence, score: number): number {
  const e = Math.max(0, score);
  switch (c) {
    case 'exact': return 100;
    case 'high': return clampPct(75 + (Math.min(e, 240) / 240) * 24, 75, 99);
    case 'medium': return clampPct(50 + (Math.min(e, 120) / 120) * 24, 50, 74);
    case 'low': return clampPct(20 + (Math.min(e, 100) / 100) * 29, 20, 49);
    default: return clampPct((Math.min(e, 100) / 100) * 19, 0, 19);
  }
}
const KNOWN_GROUPS = ['EVO', 'RARBG', 'YTS', 'YIFY', 'FGT', 'PSA', 'TBS', 'GALAXYRG', 'GALAXYTV', 'MEGUSTA', 'ION10', 'EZTV', 'NTB', 'FLUX', 'TEPES', 'KOGI', 'SMURF', 'RZEROX', 'D3G', 'TGX', 'SPARKS', 'AMIABLE', 'GECKOS', 'DRONES', 'CMRG', 'PAHE', 'QXR', 'TIGOLE', 'JOY', 'FRAMESTOR', 'HDMANIACS', 'WIKI', 'DON', 'EBP', 'BLURANIUM', '3L', 'BMF', 'TRUFFLE', 'SICFOI', 'PMTP', 'KINGS', 'CAKES', 'SUCCESSFULCRAB', 'ELITE', 'TOMMY', 'MZABI', 'PLAYWEB', 'XEBEC', 'SEV', 'NOSIVID', 'TVSMASH', 'MINX', 'EDITH', 'TEAMHD'];
const SOURCES: [SourceClass, RegExp][] = [
  ['remux', /\bremux\b/i], ['bluray', /\b(blu-?ray|bd-?rip|br-?rip|bd(?:25|50)|bdmv)\b/i], ['webrip', /\bweb-?rip\b/i],
  ['webdl', /\b(web-?dl|webdl|web|amzn|dsnp|hmax|atvp|nflx|pcok|itunes)\b/i], ['hdtv', /\b(hdtv|pdtv|dsr)\b/i],
  ['dvd', /\b(dvd-?rip|dvd-?r|dvd5|dvd9)\b/i], ['cam', /\b(hd-?cam|hd-?ts|telesync|telecine|screener|\bcamrip\b)\b/i],
];
const EDITIONS: [string, RegExp][] = [['extended', /\bextended\b/i], ['directors', /\b(director'?s?[. _-]?cut|dc)\b/i], ['uncut', /\buncut\b/i], ['unrated', /\bunrated\b/i], ['theatrical', /\btheatrical\b/i], ['imax', /\bimax\b/i], ['criterion', /\bcriterion\b/i], ['remastered', /\bremaster(?:ed)?\b/i], ['finalcut', /\bfinal[. _-]?cut\b/i]];
const HDR: [string, RegExp][] = [['dv', /\b(dv|dovi|dolby[. _-]?vision)\b/i], ['hdr10plus', /\b(hdr10\+|hdr10plus)\b/i], ['hdr', /\bhdr(?!10\+)\b/i], ['hlg', /\bhlg\b/i], ['sdr', /\bsdr\b/i]];
const COMPAT: Partial<Record<SourceClass, Partial<Record<SourceClass, number>>>> = { remux: { bluray: 0.85, webdl: 0.25 }, bluray: { remux: 0.85, webdl: 0.25 }, webdl: { webrip: 0.75, bluray: 0.25, remux: 0.25 }, webrip: { webdl: 0.75 } };

export function detectGroup(text: string | null | undefined): string | null {
  if (!text) return null; const up = text.toUpperCase();
  for (const g of KNOWN_GROUPS) if (new RegExp(`(^|[^A-Z0-9])${g}([^A-Z0-9]|$)`).test(up)) return g;
  const tail = /[-.]([A-Za-z0-9]{3,20})(?:\.[a-z0-9]{2,4})?\s*$/.exec(text);
  if (tail) { const c = tail[1].toUpperCase(); if (!/^(MKV|MP4|AVI|SRT|ASS|SSA|VTT|1080P|720P|2160P|X264|X265|H264|H265|HEVC|AAC|DTS|DDP5|WEB)$/.test(c)) return c; }
  return null;
}
export function detectSource(text: string | null | undefined): SourceClass | null { if (!text) return null; for (const [c, rx] of SOURCES) if (rx.test(text)) return c; return null; }
function episodeRange(s: string): { season: number; episode: number; episodeEnd: number } | null {
  const m = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]*e(\d{1,3})(?:(?:[ ._-]*-?[ ._-]*e?)(\d{1,3}))?(?:[^a-z0-9]|$)/i.exec(s) ?? /(?:^|[^a-z0-9])(\d{1,2})x(\d{1,3})(?:[ ._-]*-?[ ._-]*(\d{1,3}))?(?:[^a-z0-9]|$)/i.exec(s);
  if (!m) return null; const season = Number(m[1]); const episode = Number(m[2]); const end = m[3] ? Number(m[3]) : episode;
  return [season, episode, end].every(Number.isSafeInteger) ? { season, episode, episodeEnd: Math.max(episode, end) } : null;
}
export function parseRelease(text: string | null | undefined): ReleaseTags {
  const s = text ?? ''; const res = /\b(2160p|1080p|720p|576p|480p)\b/i.exec(s); const fourK = /\b(4k|uhd)\b/i.test(s) && !res; const ep = episodeRange(s);
  return { group: detectGroup(s), source: detectSource(s), resolution: res ? res[1].toLowerCase() : fourK ? '2160p' : null, hdr: HDR.filter(([, rx]) => rx.test(s)).map(([k]) => k), edition: EDITIONS.filter(([, rx]) => rx.test(s)).map(([k]) => k),
    season: ep?.season ?? null, episode: ep?.episode ?? null, episodeEnd: ep?.episodeEnd ?? null, proper: /\bproper\b/i.test(s), repack: /\brepack\b/i.test(s) };
}
export function sourceAffinity(want: SourceClass | null, got: SourceClass | null): number { if (!want || !got) return 0; if (want === got) return 1; return COMPAT[want]?.[got] ?? 0; }
const sourceRank = (want: SourceClass | null, got: SourceClass | null): 1 | 2 | 3 => { const a = sourceAffinity(want, got); return !want || !got ? 1 : a >= 1 ? 3 : a >= 0.75 ? 2 : 1; };
export interface Affinity { score: number; reasons: MatchReason[]; sourceRank: 1 | 2 | 3; confidence: Exclude<MatchConfidence, 'exact'> }
/** How the subtitle's name fits the stream's tags (the source family weighs more than the group's label). */
export function releaseAffinity(stream: ReleaseTags, subText: string): Affinity {
  const sub = parseRelease(subText); const reasons: MatchReason[] = []; let score = 0; let bad = false; let epOk = false; let edOk = false; const rank = sourceRank(stream.source, sub.source);
  if (stream.season != null && stream.episode != null && sub.season != null && sub.episode != null) {
    if (stream.season === sub.season && stream.episode >= sub.episode && stream.episode <= (sub.episodeEnd ?? sub.episode)) { score += 80; epOk = true; reasons.push({ k: 'rmEpisode', v: { s: stream.season, e: stream.episode } }); }
    else { score -= 300; bad = true; reasons.push({ k: 'rmOtherEpisode', v: { s: sub.season, e: sub.episode } }); }
  }
  if (stream.group && sub.group && stream.group === sub.group) { score += 120; reasons.push({ k: 'rmGroup', v: { g: sub.group } }); }
  if (stream.source && sub.source) {
    const a = sourceAffinity(stream.source, sub.source);
    if (a >= 1) { score += 45; reasons.push({ k: 'rmSource', v: { s: sub.source } }); }
    else if (a >= 0.75) { score += Math.round(45 * a); reasons.push({ k: 'rmSourceNear', v: { s: sub.source, v: stream.source } }); }
    else { score -= 30; bad = true; reasons.push({ k: 'rmSourceOff', v: { s: sub.source, v: stream.source } }); }
  } else if (stream.source && !sub.source) score += 2;
  if (stream.resolution && sub.resolution) { if (stream.resolution === sub.resolution) { score += 8; reasons.push({ k: 'rmRes', v: { r: sub.resolution } }); } else { score -= 4; reasons.push({ k: 'rmResOff', v: { r: sub.resolution, v: stream.resolution } }); } }
  if (stream.hdr.length && sub.hdr.length) { const sh = sub.hdr.filter((x) => stream.hdr.includes(x)); if (sh.length) { score += 10; reasons.push({ k: 'rmHdr', v: { h: sh.join(' ').toUpperCase() } }); } }
  const se = stream.edition.filter((e) => e !== 'remastered'); const be = sub.edition.filter((e) => e !== 'remastered');
  if (se.length && be.length) { const sh = be.filter((e) => se.includes(e)); if (sh.length) { score += 25; edOk = true; reasons.push({ k: 'rmEdition', v: { e: sh[0] } }); } else { score -= 25; bad = true; reasons.push({ k: 'rmEditionOff', v: { e: be[0] } }); } }
  else if (se.length && !be.length) score -= 10;
  else if (!se.length && be.length) { score -= 15; reasons.push({ k: 'rmCutOff', v: { e: be[0] } }); }
  if (stream.proper && sub.proper) score += 6; else if (sub.proper !== stream.proper) score -= 3;
  if (stream.repack && sub.repack) score += 4;
  const groupOk = !!stream.group && !!sub.group && stream.group === sub.group;
  const confidence = bad ? 'incompatible' : groupOk || (rank === 3 && (epOk || edOk)) ? 'high' : rank >= 2 ? 'medium' : 'low';
  return { score, reasons, sourceRank: rank, confidence };
}
/** The stream's tags: its name, the add-on's broad source badge only where the name says none. */
export function streamTags(h: { release?: string | null; source?: string | null; resolution?: string | null; season?: number | null; episode?: number | null }): ReleaseTags {
  const p = parseRelease(h.release); const r = (h.resolution ?? '').toLowerCase(); const m = /(2160|1080|720|576|480)/.exec(r); const res = !r ? null : r === '4k' || r === 'uhd' || r.includes('2160') ? '2160p' : m ? `${m[1]}p` : null;
  return { ...p, source: p.source ?? detectSource(h.source), resolution: res ?? p.resolution, season: h.season ?? p.season, episode: h.episode ?? p.episode, episodeEnd: h.episode ?? p.episodeEnd };
}

/* ---------- the panel's verdicts: one per row it can judge ---------- */
export interface MatchTrack { id: string; /** Its file name, release or label — what is read. */ text: string; external: boolean; /** Lined up to this very video (a sync to speech kept). */ synced?: boolean }
export interface Verdict { id: string; score: number; reasons: MatchReason[]; sourceRank: 1 | 2 | 3; confidence: MatchConfidence; percent?: number }
/** The external tracks ranked against the stream (the file's own need no judging): confidence, then the source family,
 *  then the score. A track with no release evidence gets no percent («—»). */
export function rankByRelease(tracks: MatchTrack[], stream: ReleaseTags | null): Verdict[] {
  return tracks.filter((x) => x.external).map((x): Verdict => {
    if (x.synced) return { id: x.id, score: 10000, reasons: [{ k: 'rmSynced' }], sourceRank: 3, confidence: 'exact', percent: 100 };
    if (!stream) return { id: x.id, score: 0, reasons: [], sourceRank: 1, confidence: 'low' };
    const a = releaseAffinity(stream, x.text); const evidence = a.reasons.length > 0;
    let pct = evidence ? compatibilityPercent(a.confidence, a.score) : undefined;
    // (A resolution that differs never reads as a high-confidence match.)
    const subRes = parseRelease(x.text).resolution; if (pct !== undefined && stream.resolution && subRes && subRes !== stream.resolution) pct = Math.min(pct, 74);
    return { id: x.id, score: a.score, reasons: a.reasons, sourceRank: a.sourceRank, confidence: a.confidence, percent: pct };
  }).sort((a, b) => confidenceRank(b.confidence) - confidenceRank(a.confidence) || b.sourceRank - a.sourceRank || b.score - a.score);
}
/** The best of the pool when it is at least «high» and scored above nothing: offered as «Better match». */
export function bestMatch(tracks: MatchTrack[], stream: ReleaseTags | null): Verdict | null { const top = rankByRelease(tracks, stream)[0]; return top && confidenceRank(top.confidence) >= 4 && top.score > 0 ? top : null; }
/** (S4) The labels a subtitle is marked with, as Harbor's classification-labels.ts: hearing impaired, forced, foreign
 *  parts only, machine-translated — in that order; «compact» (a row's tag) says «HI/SDH» and «MT». `t` the app's words. */
export type ClassKind = 'hearingImpaired' | 'forced' | 'foreignOnly' | 'machineTranslated';
export interface ClassLabel { kind: ClassKind; label: string }
type ClassWord = 'clsHI' | 'clsHIShort' | 'clsForced' | 'clsForeign' | 'clsMT' | 'clsMTShort';
export function classLabels(f: Partial<Record<ClassKind, boolean>>, t: (k: ClassWord) => string, presentation: 'full' | 'compact' = 'full'): ClassLabel[] {
  const out: ClassLabel[] = []; const c = presentation === 'compact';
  if (f.hearingImpaired) out.push({ kind: 'hearingImpaired', label: t(c ? 'clsHIShort' : 'clsHI') });
  if (f.forced) out.push({ kind: 'forced', label: t('clsForced') });
  if (f.foreignOnly) out.push({ kind: 'foreignOnly', label: t('clsForeign') });
  if (f.machineTranslated) out.push({ kind: 'machineTranslated', label: t(c ? 'clsMTShort' : 'clsMT') });
  return out;
}

/* ---------- a search's results kept 10 minutes (the same words, languages and sources) ---------- */
export const SEARCH_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; v: unknown }>();
export const searchKey = (o: { title: string; season?: number; episode?: number; langs: readonly string[]; sources: readonly string[] }): string => JSON.stringify([o.title.trim().toLowerCase(), o.season ?? null, o.episode ?? null, [...o.langs], [...o.sources].sort()]);
export function cachedSearch<T>(key: string, now = Date.now()): T | null { const e = cache.get(key); if (!e) return null; if (now - e.at >= SEARCH_TTL_MS) { cache.delete(key); return null; } return e.v as T; }
export function keepSearch<T>(key: string, v: T, now = Date.now()): void { cache.set(key, { at: now, v }); if (cache.size > 40) cache.delete(cache.keys().next().value as string); }
