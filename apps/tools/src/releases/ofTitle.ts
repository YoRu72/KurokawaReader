// The group of a release, read from where a release's name has it: the leading «[Group]» («【组】»), or the «-GROUP» a scene
// name ends with. Never from anywhere else, so that a group called like an episode is not found in the episode's title.
import { parseFilename } from '../anime/anitomy';

/** (What stands in those places and is no group: a resolution, a source, a codec, a checksum, a language.) */
const NO_GROUP = /^(?:\d{3,4}[pi]|4k|uhd|bd|dvd|bd-?rip|dvd-?rip|blu-?ray|web|web-?dl|web-?rip|dl|rip|hdtv|remux|mkv|mp4|x26[45]|h\.?26[45]|hevc|avc|av1|aac|flac|opus|10-?bit|8-?bit|batch|raws?|subs?|dub(?:bed)?|dual(?:[ -]?audio)?|multi|[a-f\d]{8}|\d+|eng?|jpn?|ara?)$/i;
const read = new Map<string, string>();
export function groupOfTitle(title: string): string | undefined {
  const line = title.split('\n')[0].trim(); let g = read.get(line);
  if (g === undefined) {
    // (A site's own tag after a scene group — «…-GROUP[site.org]» — is not a part of it.)
    const name = line.replace(/\bH[. ](?=26[45]\b)/i, 'H'); g = /^【([^】]+)】/.exec(line)?.[1] ?? parseFilename(name).group ?? parseFilename(name.replace(/\.(mkv|mp4|avi)$/i, '').replace(/(?:\s*(?:\[[^[\]]*\]|\([^()]*\)))+$/, '')).group ?? ''; g = g.trim(); if (NO_GROUP.test(g)) g = '';
    if (read.size > 4000) read.clear(); read.set(line, g);
  }
  return g || undefined;
}
/** A release's groups as they are compared: the name's own, else what the source says of it. */
export function groupsOfRelease(r: { title?: string; group?: string; filename?: string }): string[] {
  const g = (r.filename && groupOfTitle(r.filename)) || (r.title && groupOfTitle(r.title)) || (r.group && !NO_GROUP.test(r.group.trim()) ? r.group.trim() : ''); return g ? [g] : [];
}
/** … of a stream: its file's name, then what its first line and its release are called. */
export function groupsOfStream(s: { filename?: string; title?: string; release?: { title?: string; group?: string } }): string[] { const g = groupsOfRelease(s); return g.length || !s.release ? g : groupsOfRelease(s.release); }
const plain = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\b(?:season|s)\s*\d+\b|\b\d+(?:st|nd|rd|th)\s+season\b|\b(?:part|cour)\s*\d+\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether a release's title is one of the show's own names: «Bleach - Sennen Kessen-hen» is not «Bleach». (The names read once for a whole list.) */
export function showNamed(names: readonly string[]): (title: string) => boolean { const all = new Set(names.map(plain)); return (title) => { const s = plain(parseFilename(title).title); return !!s && all.has(s); }; }
export const namesShow = (title: string, names: readonly string[]): boolean => showNamed(names)(title);
