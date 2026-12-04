// The video-site family: long and short videos, reels and picture posts of the big video sites. What a link shows
// (title, author, picture) comes from the site's public oEmbed answer where it publishes one, else from the page's
// sharing tags; the video itself only through the Video add-on (the media-resolver), which reads the site's player and
// lists its qualities. Without the add-on the post is still listed, marked as needing it. A picture post is read from
// its public embed page (all its pictures when that page lists them; else the first, from the sharing tags).
import type { Resolver, LinkMedia, LinkPost } from '../types';
import { LinkError } from '../types';
import { inTable } from '../families';

const HOSTS = /^(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|dailymotion\.com|twitch\.tv|clips\.twitch\.tv|instagram\.com|facebook\.com|fb\.watch|threads\.net|threads\.com|streamable\.com|bilibili\.com|nicovideo\.jp|rumble\.com|odysee\.com|soundcloud\.com|pinterest\.com|kick\.com)$/i;
/** Sites that publish an oEmbed answer anyone may read. */
const OEMBED: [RegExp, string][] = [
  [/^youtube\.com$/i, 'https://www.youtube.com/oembed?format=json&url='],
  [/^vimeo\.com$/i, 'https://vimeo.com/api/oembed.json?url='],
  [/^tiktok\.com$/i, 'https://www.tiktok.com/oembed?url='],
  [/^dailymotion\.com$/i, 'https://www.dailymotion.com/services/oembed?format=json&url='],
  [/^soundcloud\.com$/i, 'https://soundcloud.com/oembed?format=json&url='],
  [/^streamable\.com$/i, 'https://api.streamable.com/oembed.json?url='],
];
/** A picture post's address on the sites whose embed page lists its pictures. */
const PICTURE_POST = /^\/(?:[\w.]+\/)?p\/([\w-]+)/;

type OE = { title?: string; author_name?: string; thumbnail_url?: string; thumbnail_width?: number; thumbnail_height?: number; type?: string; url?: string };
const attr = (html: string, re: RegExp): string[] => [...html.matchAll(re)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
const meta = (html: string, prop: string): string | undefined => new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i').exec(html)?.[1]?.replace(/&amp;/g, '&') ?? new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i').exec(html)?.[1]?.replace(/&amp;/g, '&');
const host = (u: URL) => u.hostname.toLowerCase().replace(/^(www|m)\./, '');

export const resolver: Resolver = {
  id: 'video',
  match: (u) => inTable(u, HOSTS),
  async resolve(ctx) {
    const h = host(ctx.url); const post: LinkPost = { link: ctx.link, family: 'video', media: [] };
    // (1) What the link shows, from the site's own public answer.
    const oe = OEMBED.find(([re]) => re.test(h)) ?? (ctx.api('video', '') ? [/./, ''] as [RegExp, string] : undefined);
    if (oe) { const hooked = ctx.api('video', ''); const r = await ctx.get(`${hooked ? `${hooked}/oembed?format=json&url=` : oe[1]}${encodeURIComponent(ctx.link)}`, { json: true }).catch((e) => { if (e instanceof LinkError && e.kind !== 'network') throw e; return null; });
      if (r) { try { const d = JSON.parse(r.body) as OE; post.author = d.author_name; post.text = d.title; if (d.type === 'photo' && d.url) post.media.push({ href: d.url, kind: 'image', role: 'main', thumb: d.thumbnail_url }); else post.media.push({ href: ctx.link, kind: 'video', role: 'main', viaVideo: true, thumb: d.thumbnail_url, text: d.title }); } catch { /* not JSON: the page below */ } } }
    // (2) A picture post: its public embed page.
    const pp = PICTURE_POST.exec(ctx.url.pathname);
    if (!post.media.length && pp) {
      const r = await ctx.get(`${ctx.url.origin}/p/${pp[1]}/embed/captioned/`);
      const html = r.body;
      if (/login|accounts\/login/i.test(r.url) && !/EmbeddedMedia/.test(html)) throw new LinkError('signin');
      const pics = [...new Set([...attr(html, /class="EmbeddedMediaImage"[^>]*src="([^"]+)"/g), ...attr(html, /"display_url":"([^"]+)"/g).map((x) => x.replace(/\\u0026/g, '&').replace(/\\\//g, '/'))])];
      post.author = attr(html, /class="UsernameText"[^>]*>([^<]+)</g)[0] ?? post.author;
      pics.forEach((u, i) => post.media.push({ href: u, kind: 'image', role: 'main', thumb: u, n: i + 1, name: `${pp[1]}-${i + 1}.jpg` }));
      if (/"is_video":true|class="[^"]*EmbedVideo/.test(html)) post.media.push({ href: ctx.link, kind: 'video', role: 'main', viaVideo: true });
    }
    // (3) Else the page's sharing tags.
    if (!post.media.length) {
      const r = await ctx.get(ctx.link); const html = r.body;
      if (/<input[^>]+type=["']password/i.test(html) && !meta(html, 'og:image')) throw new LinkError('signin');
      post.text ??= meta(html, 'og:title'); const img = meta(html, 'og:image'); const vid = meta(html, 'og:video') ?? meta(html, 'og:video:url');
      if (vid || /video/i.test(meta(html, 'og:type') ?? '')) post.media.push({ href: ctx.link, kind: 'video', role: 'main', viaVideo: true, thumb: img });
      else if (img) post.media.push({ href: img, kind: 'image', role: 'main', thumb: img });
    }
    // (4) A video: its qualities from the Video add-on, when it is here.
    const vids = post.media.filter((m) => m.viaVideo);
    if (vids.length) {
      const Y = await import('../../video/ytdlp');
      if (!Y.videoEnabled()) post.needsAddon = true;
      else for (const m of vids) await fill(m, Y);
    }
    return post;
  },
};

/** A video's qualities (best first), its length and its picture, read by the Video add-on; a protected stream said so. */
async function fill(m: LinkMedia, Y: typeof import('../../video/ytdlp')): Promise<void> {
  let info; try { info = await Y.pageInfo(m.href); } catch (e) { const s = String((e as Error).message ?? e); if (/DRM|protected/i.test(s)) throw new LinkError('drm', s); if (/sign.?in|log.?in|cookies|private|age/i.test(s)) throw new LinkError('signin', s); throw new LinkError('network', s); }
  if (info.kind !== 'video') return;
  m.duration = info.duration; m.thumb ??= info.thumbnail; m.text ??= info.title;
  const cs = [...info.choices].filter((c) => c.kind === 'video').sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
  if (cs.length) { m.variants = cs.map((c) => ({ href: m.href, id: c.id, height: c.height, label: c.label })); m.height = cs[0].height; m.size = cs[0].size; }
}
