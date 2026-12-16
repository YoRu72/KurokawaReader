// Streams never picked by themselves (they stay in the list, for the user to choose): an add-on's banner or status
// card posing as a stream, a file with a program's or an archive's extension, a trailer or an extra, a known fake
// release group, a file under 5 MiB. Ported from the size- and name-only part of Harbor's src/lib/streams/trust.ts
// (MIT); its title, year and cinema-window rules need a parsed release we do not keep.
import type { StreamItem } from './parse';

type Trusted = Pick<StreamItem, 'name' | 'title' | 'description' | 'filename' | 'url' | 'infoHash' | 'ytId' | 'externalUrl' | 'nzbUrl' | 'size' | 'videoSize' | 'loose'>;
const FILENAME_BLACKLIST = ['.exe', '.zip', '.rar', '.lnk', '.scr', '.bat', '.iso', '.img'];
const TRAILER_RX = /(?<![A-Za-z0-9])(?:trailer|teaser|tlr|trl|tra(?:iler)?|sneak[\s.\-_]?peek|preview|behind[\s.\-_]?the[\s.\-_]?scenes|featurette|making[\s.\-_]?of|deleted[\s.\-_]?scene|bloopers?|gag[\s.\-_]?reel|extras?|promo)(?![A-Za-z0-9])/i;
const PLACEHOLDER_BANNER_RX = /(?:🚫|⚠️?|❗|ℹ️?)\s*(?:no\s+streams?\s+(?:found|available)|streams?\s+filtered|streams?\s+blocked|filtered)/iu;
const STATUS_LINE_RX = /\b(?:expires?\s+in|days?\s+left|premium\s+(?:active|expir(?:ed|ing))|api\s+limit|quota\s+used)\b/i;
export const TINY_STUB_FLOOR = 5 * 1024 ** 2;
// (Uploaders that only post fakes; matched on the release group only, never on free text, so a title with «rude» stays.)
const FAKE_GROUP_TOKENS = new Set(['LAMA', 'DJT', 'TELLY', 'RUDE', 'TELESYNC', 'TELESYNCH', 'DRAGONMONEY']);
const FAKE_STUDIO_RX = /(?:^|[^a-z0-9])(?:dragon[\s._-]?money|telesynch)(?:$|[^a-z0-9])/i;

/** The release group a scene name ends with («Show.S01E02.1080p.WEB-GROUP.mkv» → GROUP). */
export const releaseGroupOf = (name: string): string => (/-([A-Za-z0-9]{2,20})(?:\.[A-Za-z0-9]{2,4})?\s*$/.exec(name.trim())?.[1] ?? '').toUpperCase();
// (A title such as «Extras» or «Extra Ordinary» holds a trailer word: the title's own words blanked first.)
function withoutTitleWords(haystack: string, titles: string[]): string {
  let out = haystack;
  for (const title of titles) for (const word of title.toLowerCase().match(/[a-z0-9]+/g) ?? []) if (TRAILER_RX.test(word)) out = out.replace(new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`, 'g'), ' ');
  return out;
}

/** Why a stream is not picked by itself, or null when it may be. `titles`: the show's own names. */
export function untrusted(s: Trusted, titles: string[] = []): string | null {
  if (!s.url && !s.infoHash && !s.ytId && !s.externalUrl && !s.nzbUrl) return 'no-playable-source';
  if (s.loose) return 'not-sure-of-title';
  const tnd = `${s.title ?? ''} ${s.name ?? ''} ${s.description ?? ''}`;
  if (PLACEHOLDER_BANNER_RX.test(tnd)) return 'addon-placeholder-banner';
  if (!s.infoHash && !/\.(mkv|mp4|m4v|avi|webm|mov|ts)(?:\?|$)/i.test(s.url ?? '') && STATUS_LINE_RX.test(tnd) && !s.videoSize && !s.filename) return 'addon-status-card';
  const filename = (s.filename ?? '').toLowerCase();
  for (const ext of FILENAME_BLACKLIST) if (filename.endsWith(ext)) return `suspicious-extension:${ext}`;
  const haystack = `${filename} ${s.title ?? ''} ${s.name ?? ''}`.toLowerCase();
  if (TRAILER_RX.test(withoutTitleWords(haystack, titles))) return 'trailer-or-extra';
  const group = releaseGroupOf(s.filename || (s.title ?? '').split('\n')[0] || '');
  if ((group && FAKE_GROUP_TOKENS.has(group)) || FAKE_STUDIO_RX.test(haystack)) return 'known-fake-group';
  const size = s.videoSize || s.size;
  if (size > 0 && size < TINY_STUB_FLOOR) return 'size-stub';
  return null;
}
