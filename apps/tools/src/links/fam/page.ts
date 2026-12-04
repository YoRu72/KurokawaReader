// The generic page reader, for any site no family knows: the page's public metadata (sharing tags, structured data,
// the oEmbed answer it points to), its players (<video>, <source>, standard stream manifests) and its large pictures.
// Where things sit decides their role: inside the page's comments or replies (by landmark or name) → reply; else
// main, in the page's own order. A protected stream (DRM) is detected and said, never fetched.
import type { Resolver, LinkMedia, LinkPost, MediaRole } from '../types';
import { LinkError } from '../types';

/** Containers of comments and replies, by landmark or by the names pages give them. */
export const REPLY_AREA = '[id*="comment" i], [class*="comment" i], [id*="repl" i], [class*="repl" i], [itemtype*="Comment"], [id*="disqus" i], [class*="responses" i], [data-testid*="reply" i]';
const JUNK = /(sprite|favicon|icons?[-_./]|[-_/]icon|avatar|profile[-_]?(pic|image|img)|emoji|emoticon|pixel|1x1|spacer|blank\.gif|transparent\.(gif|png)|badge|logo|button|loader|spinner|placeholder|gravatar)/i;
const STREAM = /\.(m3u8|mpd)(\?|#|$)/i;
const VIDEO = /\.(mp4|webm|m4v|mov|mkv)(\?|#|$)/i;
const DRM = /\b(widevine|playready|fairplay|com\.apple\.fps|urn:uuid:edef8ba9|ContentProtection|SAMPLE-AES|EXT-X-SESSION-KEY)\b/i;

/** The role of an element by where it sits; a page's main landmark wins over a «comment» name inside it. */
export function roleOf(el: Element): MediaRole {
  const area = el.closest(REPLY_AREA); if (!area) return 'main';
  // (A page whose whole article is named «comment-…» by its theme: its <main>/<article> is still the post.)
  return area.contains(el.closest('main, article, [role="main"]') ?? document.createElement('i')) || area.matches('main, article, body, html') ? 'main' : 'reply';
}

/** Pure on a parsed page: what it holds, main first in page order, replies after. */
export function readPage(doc: Document, html: string, page: string): Omit<LinkPost, 'link' | 'family'> & { drm: boolean; oembed?: string } {
  const abs = (raw: string | null | undefined): string | undefined => { if (!raw) return undefined; try { const u = new URL(raw.replace(/\\\//g, '/').replace(/&amp;/g, '&'), page).href; return /^https?:/i.test(u) ? u : undefined; } catch { return undefined; } };
  const metaOf = (...ps: string[]) => { for (const p of ps) { const v = doc.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.getAttribute('content'); if (v) return v; } return undefined; };
  const seen = new Set<string>(); const media: LinkMedia[] = [];
  const push = (m: LinkMedia | null) => { if (!m || !m.href || seen.has(m.href)) return; seen.add(m.href); media.push(m); };
  const ogImage = abs(metaOf('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src'));
  // (1) What the page says it is about: its video, then its picture.
  for (const v of [metaOf('og:video:secure_url', 'og:video:url', 'og:video'), metaOf('twitter:player:stream')]) { const u = abs(v); if (u && (VIDEO.test(u) || STREAM.test(u))) push({ href: u, kind: 'video', role: 'main', thumb: ogImage }); }
  // (Structured data: a video's or a picture's own address.)
  for (const sc of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    let j: unknown; try { j = JSON.parse(sc.textContent ?? ''); } catch { continue; }
    const visit = (x: unknown, depth: number): void => { if (!x || typeof x !== 'object' || depth > 5) return; if (Array.isArray(x)) { x.forEach((y) => visit(y, depth + 1)); return; } const o = x as Record<string, unknown>; const ty = String(o['@type'] ?? '');
      if (/VideoObject/.test(ty)) { const u = abs(o.contentUrl as string); if (u) push({ href: u, kind: 'video', role: 'main', thumb: abs(Array.isArray(o.thumbnailUrl) ? o.thumbnailUrl[0] as string : o.thumbnailUrl as string) }); }
      if (/ImageObject/.test(ty)) { const u = abs((o.contentUrl ?? o.url) as string); if (u) push({ href: u, kind: 'image', role: 'main', width: Number(o.width) || undefined, height: Number(o.height) || undefined }); }
      for (const v of Object.values(o)) if (v && typeof v === 'object') visit(v, depth + 1); };
    visit(j, 0);
  }
  // (2) The page's players and pictures, in its own order.
  for (const el of Array.from(doc.querySelectorAll('video, video source, img, picture source[srcset]'))) {
    const role = roleOf(el);
    if (el.tagName === 'VIDEO' || el.tagName === 'SOURCE' && el.parentElement?.tagName === 'VIDEO') { const u = abs(el.getAttribute('src')); if (u) push({ href: u, kind: 'video', role, thumb: abs(el.closest('video')?.getAttribute('poster')) ?? (role === 'main' ? ogImage : undefined) }); continue; }
    // (A picture: the largest its srcset offers; small ones and the page's furniture left out. A <picture>'s own <img>
    // is its fallback: its <source> already counted.)
    if (el.tagName === 'IMG' && el.parentElement?.tagName === 'PICTURE' && el.parentElement.querySelector('source[srcset]')) continue;
    const set = (el.getAttribute('srcset') ?? el.getAttribute('data-srcset') ?? '').split(',').map((s) => s.trim().split(/\s+/)).filter((x) => x[0]).map(([u, w]) => ({ u, w: parseInt(w ?? '', 10) || 0 })).sort((a, b) => b.w - a.w);
    const src = abs(set[0]?.u ?? el.getAttribute('data-src') ?? el.getAttribute('src')); if (!src || JUNK.test(src.split('?')[0])) continue;
    const img = el.tagName === 'IMG' ? el : el.parentElement?.querySelector('img'); const w = parseInt(img?.getAttribute('width') ?? '', 10) || set[0]?.w || undefined; const hh = parseInt(img?.getAttribute('height') ?? '', 10) || undefined;
    if ((w && w < 160) || (hh && hh < 120)) continue;
    push({ href: src, kind: /\.gif(\?|$)/i.test(src) ? 'gif' : 'image', role, width: w, height: hh, thumb: abs(img?.getAttribute('src')) ?? src });
  }
  // (3) Streams named only in the page's scripts.
  for (const u0 of (html.match(/https?:(?:\\?\/){2}[^"'\s<>()\\]+(?:\\\/[^"'\s<>()\\]+)*?\.(?:m3u8|mpd)(?:\?[^"'\s<>()]*)?/gi) ?? []).slice(0, 20)) push({ href: abs(u0)!, kind: 'video', role: 'main', thumb: ogImage });
  // (The sharing picture last among the main ones when the page has none of its own: a picture-only page.)
  if (ogImage && !media.some((m) => m.role === 'main')) push({ href: ogImage, kind: 'image', role: 'main', thumb: ogImage });
  const ordered = [...media.filter((m) => m.role === 'main'), ...media.filter((m) => m.role === 'reply')];
  ordered.forEach((m, i) => { m.n = i + 1; if (STREAM.test(m.href)) m.viaVideo = undefined; });
  const oembed = abs(doc.querySelector('link[type="application/json+oembed"]')?.getAttribute('href'));
  return { author: metaOf('author', 'article:author', 'twitter:creator'), text: (metaOf('og:title', 'twitter:title') ?? doc.title ?? '').trim().slice(0, 140), media: ordered, drm: DRM.test(html), oembed };
}

export const resolver: Resolver = {
  id: 'page',
  match: () => true,
  async resolve(ctx) {
    const r = await ctx.get(ctx.link, { accept: 'text/html,application/xhtml+xml' });
    const type = r.headers['content-type'] ?? '';
    // (The link is a file itself: a picture or a video.)
    if (/^image\//i.test(type)) return { link: ctx.link, family: 'page', media: [{ href: r.url || ctx.link, kind: /gif/i.test(type) ? 'gif' : 'image', role: 'main', thumb: r.url || ctx.link }] };
    if (/^video\//i.test(type) || /mpegurl|dash\+xml/i.test(type)) return { link: ctx.link, family: 'page', media: [{ href: r.url || ctx.link, kind: 'video', role: 'main' }] };
    const doc = new DOMParser().parseFromString(r.body, 'text/html');
    const got = readPage(doc, r.body, r.url || ctx.link);
    if (got.oembed && !got.author) { const o = await ctx.get(got.oembed, { json: true }).catch(() => null); if (o) { try { const d = JSON.parse(o.body) as { author_name?: string; title?: string; type?: string; url?: string; thumbnail_url?: string }; got.author = d.author_name; got.text ||= d.title ?? ''; if (d.type === 'photo' && d.url && !got.media.some((m) => m.href === d.url)) got.media.unshift({ href: d.url, kind: 'image', role: 'main', thumb: d.thumbnail_url }); } catch { /* not JSON */ } } }
    if (!got.media.length) {
      if (got.drm) throw new LinkError('drm');
      if (doc.querySelector('input[type="password"]') || /(sign|log)\s?in to (see|view|continue)/i.test(r.body)) throw new LinkError('signin');
    }
    // (A protected stream among them: left out, and said so when nothing else is left.)
    if (got.drm) { got.media = got.media.filter((m) => !STREAM.test(m.href)); if (!got.media.length) throw new LinkError('drm'); }
    return { link: ctx.link, family: 'page', author: got.author, text: got.text, media: got.media };
  },
};
