// Several files of one film or one episode, the best first: the picture (resolution, HDR), an untouched disc copy,
// what it was made from, then the size. The order follows Harbor's versions.ts (MIT, © 2026 Harbor — NOTICE.md), read
// with this app's own stream words (streams/score.ts). Pure.
import { traitsOf, tierOf, TIER_ORDER, type Hdr, type Source } from '../streams/score';

export interface Versioned { name: string; path: string; size: number }
export interface Facts { resolution: number; label: string; hdr: Hdr | null; source: Source; cut?: 'extended' | 'directors' | 'theatrical' | 'unrated' | 'remastered' | 'imax' }
const SOURCE_RANK: Partial<Record<Source, number>> = { REMUX: 6, BluRay: 5, 'WEB-DL': 4, WEBRip: 3, HDRip: 2, DVDRip: 2, HDTV: 1 };
const CUTS: [RegExp, NonNullable<Facts['cut']>][] = [[/\bextended\b/i, 'extended'], [/\bdirector'?s[ ._-]cut\b/i, 'directors'], [/\bunrated\b/i, 'unrated'], [/\btheatrical\b/i, 'theatrical'], [/\bremaster(?:ed)?\b/i, 'remastered'], [/\bimax\b/i, 'imax']];
export function factsOf(f: Versioned): Facts {
  // (The folder's words too: «Film (1999) 2160p Remux/film.mkv».)
  const parent = f.path.split(/[\\/]/).slice(-2, -1)[0] ?? ''; const text = `${f.name} ${/\d{3,4}p|remux|bluray|web-?dl/i.test(f.name) ? '' : parent}`;
  const m = /\b(4320|2160|1440|1080|720|576|540|480|360)[pi]\b/i.exec(text); const resolution = m ? Number(m[1]) : /\b(?:4k|uhd)\b/i.test(text) ? 2160 : 0;
  const tr = traitsOf({ title: text } as Parameters<typeof traitsOf>[0]); const cut = CUTS.find(([re]) => re.test(text))?.[1];
  return { resolution, label: resolution >= 2160 ? '4K' : resolution ? `${resolution}p` : '', hdr: tr.hdr, source: tr.source, ...(cut ? { cut } : {}) };
}
function rank(f: Versioned): number[] { const x = factsOf(f); return [x.resolution ? TIER_ORDER.length - TIER_ORDER.indexOf(tierOf(x.resolution, x.source, x.hdr)) : 0, SOURCE_RANK[x.source] ?? 0, f.size]; }
export function sortVersions<T extends Versioned>(fs: T[]): T[] {
  return fs.map((f) => ({ f, r: rank(f) })).sort((a, b) => { for (let i = 0; i < a.r.length; i++) if (a.r[i] !== b.r[i]) return b.r[i] - a.r[i]; return a.f.name.localeCompare(b.f.name, undefined, { numeric: true }); }).map((x) => x.f);
}
