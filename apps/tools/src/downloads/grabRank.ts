// The grabber's order: what a page is about first — its player, the video and picture its sharing tags name, the
// large pictures of its article —; ads, trackers, avatars, icons and tiny pictures last, and put away (below LOW)
// behind «Show everything». Pure: no page, no network.

/** What the ranking reads of a link. `role`: where the page put it (its own player, its sharing tags, its article). */
export interface Rankable { href: string; text?: string; kind?: string; w?: number; h?: number; role?: 'player' | 'og' | 'article'; from?: 'quote' | 'reply' }

/** Below this a link is put away behind «Show everything». */
export const LOW = -20;
const AD_HOST = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|google-analytics\.com|googletagmanager\.com|adservice\.google\.[a-z.]+|amazon-adsystem\.com|adnxs\.com|adsrvr\.org|taboola\.com|outbrain\.com|criteo\.(com|net)|scorecardresearch\.com|quantserve\.com|moatads\.com|pubmatic\.com|rubiconproject\.com|openx\.net|casalemedia\.com|bidswitch\.net|smartadserver\.com|yieldmo\.com|hotjar\.com|chartbeat\.(com|net)|mathtag\.com|adform\.net|teads\.tv|ads\.[a-z0-9-]+\.[a-z.]+)$/i;
const AD_PATH = /\/(ads?|adserver|adframe|banners?|sponsor(ed)?|track(ing|er)?|pixel|beacon|analytics|collect)(\/|\.|\?|$)/i;
const JUNK = /(sprite|favicon|icons?[-_./]|[-_/]icon|avatar|profile[-_]?(pic|image|img)|emoji|emoticon|smiley|\bpixel\b|\b1x1\b|spacer|blank\.gif|transparent\.(gif|png)|badge|logo|button|loader|spinner|placeholder|gravatar)/i;
const VIDEO = /\.(m3u8|mpd|mp4|mkv|webm|m4v|mov)(\?|#|$)/i;
const AUDIO = /\.(mp3|m4a|flac|ogg|opus|aac|wav)(\?|#|$)/i;
const IMAGE = /\.(jpe?g|png|gif|webp|avif|bmp|heic)(\?|#|$)/i;
const FILE = /\.(zip|7z|rar|tar|gz|apk|pdf|epub|exe|msi|dmg|iso|torrent)(\?|#|$)/i;

/** A link's score: higher is more the page's own content. */
export function grabScore(l: Rankable): number {
  let host = '', path = l.href;
  try { const u = new URL(l.href); host = u.hostname; path = u.pathname + u.search; } catch { /* a magnet, or not an address */ }
  if (AD_HOST.test(host) || AD_PATH.test(path)) return -120;
  let s = 0;
  if (l.role === 'player') s += 100; else if (l.role === 'og') s += 80; else if (l.role === 'article') s += 40;
  const k = l.kind ?? '';
  if (k === 'video' || VIDEO.test(path)) s += 50;
  else if (k === 'music' || AUDIO.test(path)) s += 30;
  else if (k === 'mega' || k === 'gdrive' || k === 'torrents' || /^magnet:/i.test(l.href) || FILE.test(path)) s += 25;
  else if (k === 'images' || IMAGE.test(path)) s += 10;
  if (/\.(ico|cur)(\?|#|$)/i.test(path)) s -= 100;
  else if (/\.svg(\?|#|$)/i.test(path)) s -= 30;
  if (JUNK.test(path.split('?')[0])) s -= 80;
  const big = Math.max(l.w ?? 0, l.h ?? 0), small = Math.min(l.w || Infinity, l.h || Infinity);
  if (small < 96) s -= 100; else if (big >= 400) s += 30;
  if (l.from === 'quote') s -= 5;
  return s;
}

/** The links best first (a stable order among equals), split into the main ones and the ones put away. When nothing
 *  is main, everything is (a page of small things still shows them). */
export function rankLinks<T extends Rankable>(ls: T[]): { main: T[]; rest: T[] } {
  // (The main post's or page's own first, a quoted post's next, replies and comments last — whatever their score.)
  const grp = (l: Rankable) => (l.from === 'reply' ? 2 : l.from === 'quote' ? 1 : 0);
  const sc = ls.map((l, i) => ({ l, i, s: grabScore(l) })).sort((a, b) => grp(a.l) - grp(b.l) || b.s - a.s || a.i - b.i);
  const main = sc.filter((x) => x.s >= LOW).map((x) => x.l); const rest = sc.filter((x) => x.s < LOW).map((x) => x.l);
  return main.length ? { main, rest } : { main: rest, rest: [] };
}
