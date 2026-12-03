// The forum family: a post and its comments through the post's own public JSON (no account). The post's pictures
// (a gallery keeps its order), its video (a segmented stream: the Video add-on joins it) or its linked picture are
// main; pictures posted in comments are replies. A link to one comment makes that comment the main post.
import type { Resolver, LinkMedia, MediaRole } from '../types';
import { LinkError } from '../types';
import { inTable } from '../families';

const HOSTS = /^((www|old|new|np|m|i)\.)?reddit\.com$/i;
type Meta = Record<string, { e?: string; m?: string; s?: { u?: string; gif?: string; mp4?: string; x?: number; y?: number }; p?: { u: string; x?: number }[] }>;
type Post = { id: string; title?: string; body?: string; selftext?: string; author: string; permalink: string; created_utc?: number; url_overridden_by_dest?: string; is_video?: boolean; media?: { reddit_video?: { fallback_url: string; hls_url?: string; height?: number; width?: number; duration?: number } }; gallery_data?: { items: { media_id: string }[] }; media_metadata?: Meta; preview?: { images?: { source: { url: string; width?: number; height?: number }; resolutions?: { url: string; width?: number }[] }[] }; crosspost_parent_list?: Post[]; replies?: Listing | '' };
type Listing = { kind: string; data: { children: { kind: string; data: Post }[] } };

const unesc = (s: string) => s.replace(/&amp;/g, '&');
const clip = (s: string, n = 80) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const extOf = (u: string, d: string) => { try { const x = new URL(u); return (x.searchParams.get('format') ?? /\.([a-z0-9]{2,4})$/i.exec(x.pathname)?.[1] ?? d).toLowerCase(); } catch { return d; } };
const small = (l?: { u?: string; url?: string; x?: number; width?: number }[]) => { const b = [...(l ?? [])].sort((a, c) => Math.abs((a.x ?? a.width ?? 0) - 320) - Math.abs((c.x ?? c.width ?? 0) - 320))[0]; const u = b?.u ?? b?.url; return u ? unesc(u) : undefined; };
const PIC = /\.(jpe?g|png|gif|webp)(\?|$)/i;

/** One post's or comment's media, in its own order. */
function mediaOf(p0: Post, role: MediaRole, base: string): LinkMedia[] {
  let p = p0; if (p.crosspost_parent_list?.length) p = { ...p, ...p.crosspost_parent_list[0], title: p.title, id: p0.id, permalink: p0.permalink };
  const out: LinkMedia[] = []; const label = clip(p.title ?? p.body ?? '', 60); const who = `u/${p.author}`;
  const meta = (id: string, i: number) => { const m = p.media_metadata?.[id]; const u = m?.s?.mp4 ?? m?.s?.gif ?? m?.s?.u; if (!u || m?.e === 'RedditVideo') return; out.push({ href: unesc(u), kind: m?.s?.mp4 || m?.s?.gif ? 'gif' : 'image', role, thumb: small(m?.p), width: m?.s?.x, height: m?.s?.y, n: i + 1, author: who, text: label, name: `${p.id}-${i + 1}.${extOf(unesc(u), 'jpg')}` }); };
  if (p.gallery_data && p.media_metadata) p.gallery_data.items.forEach((g, i) => meta(g.media_id, i));
  else if (p.is_video && p.media?.reddit_video) { const v = p.media.reddit_video; out.push({ href: `${base}${p.permalink}`, viaVideo: true, kind: 'video', role, thumb: small(p.preview?.images?.[0]?.resolutions), width: v.width, height: v.height, duration: v.duration, author: who, text: label, name: `${p.id}.mp4` }); }
  else if (p.url_overridden_by_dest && /\.(jpe?g|png|gif|webp|mp4)(\?|$)/i.test(p.url_overridden_by_dest)) out.push({ href: p.url_overridden_by_dest, kind: /\.(gif|mp4)/i.test(p.url_overridden_by_dest) ? 'gif' : 'image', role, thumb: small(p.preview?.images?.[0]?.resolutions), author: who, text: label, name: `${p.id}.${extOf(p.url_overridden_by_dest, 'jpg')}` });
  else if (p.preview?.images?.[0] && p.title !== undefined) { const s = p.preview.images[0].source; out.push({ href: unesc(s.url), kind: 'image', role, thumb: small(p.preview.images[0].resolutions), width: s.width, height: s.height, author: who, text: label, name: `${p.id}.jpg` }); }
  else if (p.media_metadata) Object.keys(p.media_metadata).forEach((k, i) => meta(k, i));
  // (A comment's text that links a picture file.)
  if (p.body && !p.media_metadata) for (const m of p.body.matchAll(/https?:\/\/[^\s)\]]+/g)) if (PIC.test(m[0])) out.push({ href: unesc(m[0]), kind: /\.gif/i.test(m[0]) ? 'gif' : 'image', role, author: who, text: label, name: `${p.id}-${out.length + 1}.${extOf(m[0], 'jpg')}` });
  return out;
}

export const resolver: Resolver = {
  id: 'forum',
  match: (u) => (inTable(u, HOSTS) && /\/comments\/[a-z0-9]+/i.test(u.pathname)) || (u.hostname === 'redd.it' && /^\/[a-z0-9]+$/i.test(u.pathname)),
  async resolve(ctx) {
    const m = /\/comments\/([a-z0-9]+)(?:\/[^/]*\/([a-z0-9]+))?/i.exec(ctx.url.pathname) ?? (ctx.url.hostname === 'redd.it' ? [, ctx.url.pathname.slice(1), undefined] as unknown as RegExpExecArray : null);
    if (!m) throw new LinkError('unsupported'); const id = m[1]; const cid = m[2];
    const base = ctx.api('forum', 'https://www.reddit.com');
    const r = await ctx.get(`${base}/comments/${id}.json?raw_json=1&limit=200&depth=6${cid ? `&comment=${cid}` : ''}`, { json: true });
    let d: Listing[]; try { d = JSON.parse(r.body) as Listing[]; } catch { throw new LinkError('signin', 'not JSON'); }
    const post = d[0]?.data.children[0]?.data; if (!post) throw new LinkError('notFound');
    const media: LinkMedia[] = []; const comments = (d[1]?.data.children ?? []).filter((c) => c.kind === 't1').map((c) => c.data);
    const walk = (cs: Post[], fn: (c: Post) => void) => { for (const c of cs) { fn(c); const rs = c.replies && typeof c.replies === 'object' ? c.replies.data.children.filter((x) => x.kind === 't1').map((x) => x.data) : []; walk(rs, fn); } };
    if (cid) {
      // (One comment linked: it is the main post; the post above it is shown after it, as quoted; what answers it, replies.)
      const main = comments.find((c) => c.id === cid) ?? comments[0];
      if (main) { media.push(...mediaOf({ ...main, replies: '' }, 'main', base)); media.push(...mediaOf(post, 'quoted', base)); walk(main.replies && typeof main.replies === 'object' ? main.replies.data.children.filter((x) => x.kind === 't1').map((x) => x.data) : [], (c) => media.push(...mediaOf({ ...c, replies: '' }, 'reply', base))); }
      return { link: ctx.link, family: 'forum', author: main ? `u/${main.author}` : `u/${post.author}`, text: clip(main?.body ?? post.title ?? '', 140), media };
    }
    media.push(...mediaOf(post, 'main', base));
    walk(comments, (c) => media.push(...mediaOf({ ...c, replies: '' }, 'reply', base)));
    return { link: ctx.link, family: 'forum', author: `u/${post.author}`, text: clip(post.title ?? '', 140), time: post.created_utc ? new Date(post.created_utc * 1000).toISOString() : undefined, media };
  },
};
