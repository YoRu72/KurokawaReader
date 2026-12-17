// (S20) A noisy release file name reduced to what people choose a subtitle by — «BluRay · 1080p · HEVC · FLUX» —:
// the source, the resolution, HDR, the codecs, the cut and the group. The full name stays the row's tooltip and in its
// details. Pure (tests/subsearchx.cjs).
import { parseRelease } from './releaseMatch';

const TECH: [string, RegExp][] = [
  ['AV1', /\bav1\b/i], ['HEVC', /\b(hevc|x265|h[ .-]?265)\b/i], ['x264', /\bx264\b/i], ['H.264', /\bh[ .-]?264\b/i],
  ['TrueHD', /\btruehd\b/i], ['Atmos', /\batmos\b/i], ['DTS-HD MA', /\bdts-hd[ .-]?ma\b/i], ['DTS', /\bdts\b(?!-hd)/i],
  ['DDP', /\bddp?\d(?:[ .-]?\d)?\b/i], ['AAC', /\baac\b/i], ['FLAC', /\bflac\b/i],
];
const SOURCE: Record<string, string> = { bluray: 'BluRay', webdl: 'WEB-DL', webrip: 'WEBRip', hdtv: 'HDTV', dvd: 'DVD', cam: 'CAM' };
const EDITION: Record<string, string> = { directors: "Director's Cut", finalcut: 'Final Cut', extended: 'Extended', uncut: 'Uncut', unrated: 'Unrated', theatrical: 'Theatrical', imax: 'IMAX', criterion: 'Criterion', remastered: 'Remastered' };

/** The parts of the short label, in order (none when the name says nothing of its release). */
export function releaseParts(release: string | null | undefined): string[] {
  const raw = (release ?? '').trim(); if (!raw) return [];
  const tags = parseRelease(raw);
  const src = tags.source === 'remux' ? (/\b(blu-?ray|bd-?rip|br-?rip|bd(?:25|50)|bdmv)\b/i.test(raw) ? 'BluRay REMUX' : 'REMUX') : tags.source ? SOURCE[tags.source] : undefined;
  // (The group only beside other evidence: alone, a name's last word is too often not one.)
  const parts = [src, tags.resolution ?? undefined, ...tags.hdr.map((x) => (x === 'dv' ? 'Dolby Vision' : x === 'hdr10plus' ? 'HDR10+' : x.toUpperCase())), ...TECH.filter(([, rx]) => rx.test(raw)).map(([l]) => l), ...tags.edition.map((e) => EDITION[e] ?? e)];
  const some = parts.some(Boolean);
  // (…and never a subtitle's own mark read as one: «.sdh.srt», «.eng.srt», «.forced.srt».)
  if (some && tags.group && !/^(SDH|HI|CC|FORCED|FULL|SIGNS|ENG|ARA|JPN|JAP|FRE|FRA|GER|DEU|SPA|ESP|ITA|POR|RUS|CHI|CHS|CHT|KOR|DUT|POL|TUR)$/.test(tags.group)) parts.push(tags.group);
  return parts.filter((p, i, all): p is string => !!p && all.indexOf(p) === i);
}
/** «BluRay · 1080p · HEVC · FLUX», or undefined when the name carries no release words. */
export function releaseLabel(release: string | null | undefined): string | undefined { const p = releaseParts(release); return p.length ? p.join(' · ') : undefined; }
