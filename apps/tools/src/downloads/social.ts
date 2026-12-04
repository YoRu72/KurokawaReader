// A post's media from its link, at full quality, without opening the site: X (Twitter) through FxTwitter's open
// API (VxTwitter's when it fails) — any of x.com, twitter.com, fxtwitter, fixupx, vxtwitter, nitter links —, Bluesky
// through its public API, Reddit through the post's JSON. Photos come in their original size, videos as the
// best MP4 there is. (A Bluesky video is a stream: it goes to the Video add-on, which can join it.)
import { request } from '../http';

/** One quality of a video: its MP4, and what is known of it. */
export interface SocialVariant { href: string; width?: number; height?: number; bitrate?: number }
/** `from: 'quote'`: the media of the post this one quotes, kept apart. `variants`: every MP4 of a video, best first
 *  (`href` is the first). `width`/`height`/`duration` (seconds): of the item as chosen, when the site says. */
export interface SocialItem { href: string; text: string; name?: string; thumb?: string; kind: 'image' | 'video' | 'gif'; viaVideo?: boolean; from?: 'quote'; variants?: SocialVariant[]; width?: number; height?: number; duration?: number }
export interface SocialPost { site: 'x' | 'bluesky' | 'reddit' | 'telegram'; title: string; author?: string; items: SocialItem[] }

const X_HOSTS = /(^|\.)(x|twitter|fxtwitter|fixupx|vxtwitter|fixvx|twittpr|nitter\.[a-z.]+|xcancel|d\.fxtwitter)\.com$|^nitter\.[a-z.]+$|^(mobile\.)?twitter\.com$/i;
/** Which site a link is a post of (null: none of these). */
export function socialOf(u: string): { site: SocialPost['site']; id: string; user?: string } | null {
  let url: URL; try { url = new URL(u.trim()); } catch { return null; }
  const host = url.hostname.replace(/^www\./, '');
  const tg = /^\/(?:s\/)?([A-Za-z0-9_]{4,})\/(\d+)/.exec(url.pathname); if (tg && (host === 't.me' || host === 'telegram.me')) return { site: 'telegram', id: tg[2], user: tg[1] };
  const x = /\/status(?:es)?\/(\d{5,25})/.exec(url.pathname);
  if (x && (X_HOSTS.test(host) || /nitter/.test(host))) return { site: 'x', id: x[1], user: url.pathname.split('/')[1] };
  const b = /^\/profile\/([^/]+)\/post\/([a-z0-9]+)/i.exec(url.pathname);
  if (b && /(^|\.)bsky\.app$/.test(host)) return { site: 'bluesky', id: b[2], user: b[1] };
  const r = /\/comments\/([a-z0-9]+)/i.exec(url.pathname);
  if (/(^|\.)reddit\.com$/.test(host) && r) return { site: 'reddit', id: r[1] };
  if (host === 'redd.it' && /^\/[a-z0-9]+$/i.test(url.pathname)) return { site: 'reddit', id: url.pathname.slice(1) };
  return null;
}

const json = async <T>(u: string): Promise<T> => { const r = await request(u, { headers: { Accept: 'application/json' } }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return JSON.parse(r.body) as T; };
const extOf = (u: string, d: string) => { const x = new URL(u); return (x.searchParams.get('format') ?? /\.([a-z0-9]{2,4})$/i.exec(x.pathname)?.[1] ?? d).toLowerCase(); };
const clip = (s: string, n = 80) => s.replace(/\s+/g, ' ').trim().slice(0, n);

/* ---------- X ---------- */
type FxMedia = { type: 'photo' | 'video' | 'gif'; url: string; thumbnail_url?: string; width?: number; height?: number; duration?: number; formats?: { url: string; container?: string; bitrate?: number }[]; variants?: { url: string; content_type?: string; bitrate?: number }[] };
type FxTweet = { id: string; text: string; author: { screen_name: string; name?: string }; media?: { all?: FxMedia[] }; quote?: FxTweet };
/** An address that names a file of media (by its extension), not a page or a stream's playlist. */
const MEDIA_EXT = /\.(mp4|m4v|mov|webm|gif|jpe?g|png|webp)(\?|#|$)/i;
const isMp4 = (u: string): boolean => /\.mp4(\?|#|$)/i.test(u);
/** Every MP4 of a video or GIF (its formats and variants, once each), best first: the largest picture (read from the
 *  address's «/1280x720/» when not given), then the highest bitrate; its own address only when that is an MP4 itself —
 *  never a stream's playlist (.m3u8) or a page, which go to the Video add-on instead (empty). */
export const mp4Variants = (m: FxMedia): SocialVariant[] => {
  const raw = [...(m.formats ?? []).filter((f) => f.container === 'mp4' || isMp4(f.url)), ...(m.variants ?? []).filter((v) => v.content_type === 'video/mp4' || (!v.content_type && isMp4(v.url)))] as { url: string; bitrate?: number; width?: number; height?: number }[];
  if (!raw.length && isMp4(m.url)) raw.push({ url: m.url, width: m.width, height: m.height });
  const seen = new Set<string>(); const out: SocialVariant[] = [];
  for (const v of raw) { if (seen.has(v.url)) continue; seen.add(v.url); const wh = /\/(\d{2,5})x(\d{2,5})\//.exec(v.url); out.push({ href: v.url, width: v.width ?? (wh ? +wh[1] : undefined), height: v.height ?? (wh ? +wh[2] : undefined), bitrate: v.bitrate || undefined }); }
  const px = (v: SocialVariant) => (v.width ?? 0) * (v.height ?? 0);
  return out.sort((a, b) => px(b) - px(a) || (b.bitrate ?? 0) - (a.bitrate ?? 0));
};
/** The best MP4 of a video or GIF (see mp4Variants), or null. */
export const bestMp4 = (m: FxMedia): string | null => mp4Variants(m)[0]?.href ?? null;
/** A photo at its original size: «…/media/ID.jpg?name=orig» (or ?format=jpg&name=orig). */
export const origPhoto = (u: string): string => { try { const x = new URL(u); if (x.hostname !== 'pbs.twimg.com') return u; const f = x.searchParams.get('format'); x.search = ''; return f ? `${x.href}?format=${f}&name=orig` : `${x.href}?name=orig`; } catch { return u; } };
/** A photo small, for a tile: «…?name=small» (the address itself off that photo host). */
export const smallPhoto = (u: string): string => { try { const x = new URL(u); if (x.hostname !== 'pbs.twimg.com') return u; const f = x.searchParams.get('format') ?? /\.(\w+)$/.exec(x.pathname)?.[1]; x.search = ''; x.pathname = x.pathname.replace(/\.\w+$/, ''); return `${x.href}?format=${f ?? 'jpg'}&name=small`; } catch { return u; } };
/** A GIF of X is an MP4 without sound: named so («…-gif.mp4»), apart from a video of the same post. */
const xName = (who: string, id: string, n: number, kind: 'image' | 'video' | 'gif', ext: string): string => `${who}-${id}-${n}${kind === 'gif' ? '-gif' : ''}.${ext}`;
function xItems(tw: FxTweet, out: SocialItem[], link: string, depth = 0): void {
  const who = tw.author?.screen_name ?? 'x'; const from = depth ? 'quote' as const : undefined;
  (tw.media?.all ?? []).forEach((m, i) => {
    const n = i + 1;
    if (m.type === 'photo') { const href = origPhoto(m.url); out.push({ href, kind: 'image', thumb: smallPhoto(m.url), from, width: m.width, height: m.height, text: `${clip(tw.text, 60) || who} · ${n}`, name: xName(who, tw.id, n, 'image', extOf(m.url, 'jpg')) }); return; }
    // (A GIF is its MP4 too, without sound.)
    const kind = m.type === 'gif' ? 'gif' : 'video'; const vs = mp4Variants(m); const best = vs[0]; const ht = best?.height ?? m.height;
    // (No MP4 of it — a stream only —: the post itself, for the Video add-on to join.)
    out.push({ href: best?.href ?? link, viaVideo: !best || undefined, kind, thumb: m.thumbnail_url, from, variants: vs.length ? vs : undefined, width: best?.width ?? m.width, height: ht, duration: m.duration, text: `${clip(tw.text, 60) || who} · ${n}${ht ? ` · ${ht}p` : ''}`, name: xName(who, tw.id, n, kind, 'mp4') });
  });
  // (The quoted post's media: after the post's own, marked as the quoted post's.)
  if (tw.quote && depth < 1) xItems(tw.quote, out, `https://x.com/${tw.quote.author?.screen_name ?? 'i'}/status/${tw.quote.id}`, depth + 1);
}
/** Why a post could not be read: not there, private or removed, behind a sign-in (sensitive), or the services down. */
export type ReaderFail = 'notFound' | 'private' | 'sensitive' | 'down';
export class ReaderError extends Error { constructor(public kind: ReaderFail, msg: string) { super(msg); } }
/** Each reader's budget, and the head start the first one has before the second is asked too. */
export const READER_BUDGET = 7000; export const READER_HEAD_START = 1200;
const failOf = (status: number, msg = ''): ReaderFail => (/sensitive|age|nsfw|adult/i.test(msg) ? 'sensitive' : status === 401 || status === 403 || /private|protected|suspended/i.test(msg) ? 'private' : status === 404 || /not.?found|deleted|unavailable|doesn.?t exist/i.test(msg) ? 'notFound' : 'down');
async function fxReader(id: string, link: string, base = 'https://api.fxtwitter.com'): Promise<SocialPost> {
  let r; try { r = await request(`${base}/status/${id}`, { headers: { Accept: 'application/json' }, timeoutMs: READER_BUDGET }); } catch (e) { throw new ReaderError('down', String((e as Error).message ?? e)); }
  let d: { code?: number; message?: string; tweet?: FxTweet } = {}; try { d = JSON.parse(r.body) as typeof d; } catch { /* not JSON */ }
  if (r.status !== 200 || !d.tweet) throw new ReaderError(failOf(d.code ?? r.status, d.message), d.message ?? `HTTP ${r.status}`);
  const items: SocialItem[] = []; xItems(d.tweet, items, link);
  return { site: 'x', title: clip(d.tweet.text, 140), author: `@${d.tweet.author.screen_name}`, items };
}
type VxMedia = { type: 'image' | 'video' | 'gif'; url: string; thumbnail_url?: string };
async function vxReader(id: string, link: string, base = 'https://api.vxtwitter.com'): Promise<SocialPost> {
  let r; try { r = await request(`${base}/i/status/${id}`, { headers: { Accept: 'application/json' }, timeoutMs: READER_BUDGET }); } catch (e) { throw new ReaderError('down', String((e as Error).message ?? e)); }
  let v: { text?: string; user_screen_name?: string; tweetID?: string; media_extended?: VxMedia[]; error?: string; message?: string } = {}; try { v = JSON.parse(r.body) as typeof v; } catch { /* not JSON */ }
  if (r.status !== 200 || !v.user_screen_name) throw new ReaderError(failOf(r.status, v.error ?? v.message), v.error ?? v.message ?? `HTTP ${r.status}`);
  const who = v.user_screen_name; const text = v.text ?? '';
  // (Only what is media by its address: a photo at its original size; a video or GIF as its MP4, or — a stream or a
  // page — the post for the Video add-on. Anything else the service lists is left out.)
  const items: SocialItem[] = [];
  (v.media_extended ?? []).forEach((m, i) => {
    const n = i + 1; const kind = m.type === 'image' ? 'image' : m.type === 'gif' ? 'gif' : 'video';
    if (kind === 'image') { if (!MEDIA_EXT.test(m.url) && !/pbs\.twimg\.com\/media\//.test(m.url)) return; items.push({ href: origPhoto(m.url), kind, thumb: smallPhoto(m.thumbnail_url ?? m.url), text: `${clip(text, 60) || who} · ${n}`, name: xName(who, id, n, kind, extOf(m.url, 'jpg')) }); return; }
    const mp4 = isMp4(m.url);
    items.push({ href: mp4 ? m.url : link, viaVideo: !mp4 || undefined, kind, thumb: m.thumbnail_url, text: `${clip(text, 60) || who} · ${n}`, name: xName(who, id, n, kind, 'mp4') });
  });
  return { site: 'x', title: clip(text, 140), author: `@${who}`, items };
}
/** X's post through two open services raced: FxTwitter first, VxTwitter after a head start (or at once when FxTwitter
 *  has already failed); the first good answer wins. Each has its own budget, so the whole stays bounded. When both
 *  fail, the more telling reason is kept (a post not there or private beats a service that was down). */
export async function fromX(id: string, link: string, bases: { fx?: string; vx?: string } = {}): Promise<SocialPost> {
  return new Promise<SocialPost>((resolve, reject) => {
    const fails: ReaderError[] = []; let started = 1; let settled = false;
    const failed = (e: unknown) => { fails.push(e instanceof ReaderError ? e : new ReaderError('down', String((e as Error)?.message ?? e))); if (fails.length === 1 && started === 1) startVx(); if (fails.length === started && !settled) { settled = true; const rank: ReaderFail[] = ['private', 'sensitive', 'notFound', 'down']; reject(fails.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind))[0]); } };
    const won = (p: SocialPost) => { if (!settled) { settled = true; clearTimeout(tm); resolve(p); } };
    let vx = false; const startVx = () => { if (vx) return; vx = true; started = 2; clearTimeout(tm); vxReader(id, link, bases.vx).then(won, failed); };
    const tm = setTimeout(startVx, READER_HEAD_START);
    fxReader(id, link, bases.fx).then(won, failed);
  });
}
/** A short link (t.co) followed once by the app's own requests: the address it leads to, or null. */
export const SHORT_HOSTS = /^(t\.co|www\.t\.co)$/i;
export const isShortLink = (u: string): boolean => { try { const x = new URL(u); return SHORT_HOSTS.test(x.hostname) && x.pathname.length > 1; } catch { return false; } };
export async function resolveShort(u: string): Promise<string | null> {
  if (!isShortLink(u)) return null;
  try { const r = await request(u, { method: 'HEAD', timeoutMs: 6000 }); const to = r.url && r.url !== u ? r.url : null; return to && /^https?:\/\//i.test(to) ? to : null; } catch { return null; }
}

/* ---------- Bluesky ---------- */
type BskyEmbed = { $type: string; images?: { fullsize: string; thumb: string; alt?: string }[]; playlist?: string; thumbnail?: string; media?: BskyEmbed; record?: { embeds?: BskyEmbed[]; record?: { embeds?: BskyEmbed[] } } };
async function fromBluesky(user: string, id: string, link: string): Promise<SocialPost> {
  const d = await json<{ thread?: { post?: { author: { handle: string }; record?: { text?: string }; embed?: BskyEmbed } } }>(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(`at://${user}/app.bsky.feed.post/${id}`)}&depth=0&parentHeight=0`);
  const p = d.thread?.post; if (!p) throw new Error('not found');
  const text = p.record?.text ?? ''; const who = p.author.handle; const items: SocialItem[] = [];
  const add = (e?: BskyEmbed, from?: 'quote') => {
    if (!e) return; const tag = from ? '-quote' : '';
    if (e.images) e.images.forEach((im, i) => items.push({ href: im.fullsize, kind: 'image', thumb: im.thumb, from, text: clip(im.alt || text, 60) || `${who} · ${i + 1}`, name: `${who}-${id}${tag}-${i + 1}.${/@(\w+)$/.exec(im.fullsize)?.[1] ?? 'jpg'}` }));
    if (e.playlist && !from) items.push({ href: link, kind: 'video', thumb: e.thumbnail, text: clip(text, 60) || who, name: `${who}-${id}.mp4`, viaVideo: true });
    if (e.media) add(e.media, from);
    // (A quoted post's media — its photos; its video is the quoted post's own link, not this one — kept apart.)
    if (!from) for (const q of e.record?.record?.embeds ?? e.record?.embeds ?? []) add(q, 'quote');
  };
  add(p.embed);
  return { site: 'bluesky', title: clip(text, 140), author: `@${who}`, items };
}

/* ---------- Reddit ---------- */
type RedditPost = { title: string; author: string; url_overridden_by_dest?: string; post_hint?: string; is_video?: boolean; media?: { reddit_video?: { fallback_url: string; hls_url?: string } }; gallery_data?: { items: { media_id: string }[] }; media_metadata?: Record<string, { m?: string; s?: { u?: string; gif?: string; mp4?: string }; p?: { u: string; x?: number }[] }>; preview?: { images?: { source: { url: string }; resolutions?: { url: string; width?: number }[] }[] }; crosspost_parent_list?: RedditPost[]; permalink: string };
const unesc = (s: string) => s.replace(/&amp;/g, '&');
/** A small preview for a tile: the one nearest 320 px wide of those the post lists (none: undefined). */
const rSmall = (l?: { u?: string; url?: string; x?: number; width?: number }[]): string | undefined => { const best = [...(l ?? [])].sort((a, b) => Math.abs((a.x ?? a.width ?? 0) - 320) - Math.abs((b.x ?? b.width ?? 0) - 320))[0]; const u = best?.u ?? best?.url; return u ? unesc(u) : undefined; };
async function fromReddit(id: string): Promise<SocialPost> {
  const d = await json<{ data: { children: { data: RedditPost }[] } }[]>(`https://www.reddit.com/comments/${id}.json?raw_json=1&limit=1`);
  let p = d[0]?.data.children[0]?.data; if (!p) throw new Error('not found');
  if (p.crosspost_parent_list?.length) p = { ...p, ...p.crosspost_parent_list[0], title: p.title };
  const items: SocialItem[] = []; const t = clip(p.title, 60);
  if (p.gallery_data && p.media_metadata) p.gallery_data.items.forEach((g, i) => { const m = p!.media_metadata![g.media_id]; const u = m?.s?.mp4 ?? m?.s?.gif ?? m?.s?.u; if (u) items.push({ href: unesc(u), kind: m?.s?.mp4 || m?.s?.gif ? 'gif' : 'image', thumb: rSmall(m?.p), text: `${t} · ${i + 1}`, name: `${id}-${i + 1}.${extOf(unesc(u), 'jpg')}` }); });
  else if (p.is_video && p.media?.reddit_video) items.push({ href: `https://www.reddit.com${p.permalink}`, kind: 'video', thumb: rSmall(p.preview?.images?.[0]?.resolutions), text: t, name: `${id}.mp4`, viaVideo: true });
  else if (p.url_overridden_by_dest && /\.(jpe?g|png|gif|webp|mp4)(\?|$)/i.test(p.url_overridden_by_dest)) items.push({ href: p.url_overridden_by_dest, kind: /\.(gif|mp4)/i.test(p.url_overridden_by_dest) ? 'gif' : 'image', thumb: rSmall(p.preview?.images?.[0]?.resolutions), text: t });
  else if (p.preview?.images?.[0]) items.push({ href: unesc(p.preview.images[0].source.url), kind: 'image', thumb: rSmall(p.preview.images[0].resolutions), text: t, name: `${id}.jpg` });
  return { site: 'reddit', title: clip(p.title, 140), author: `u/${p.author}`, items };
}

/* ---------- Telegram: a public channel's post through its embed page (no account; private chats stay out) ---------- */
const attr = (html: string, re: RegExp): string[] => { const out: string[] = []; for (const m of html.matchAll(re)) out.push(m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"')); return out; };
export async function fromTelegram(channel: string, id: string, base = 'https://t.me'): Promise<SocialPost> {
  const r = await request(`${base}/${channel}/${id}?embed=1&mode=tme`, { headers: { Accept: 'text/html' } }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const html = r.body; const items: SocialItem[] = [];
  const text = clip((/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' '), 140);
  attr(html, /class="tgme_widget_message_photo_wrap[^"]*"[^>]*style="[^"]*background-image:url\('([^']+)'\)/g).forEach((u, i) => items.push({ href: u, kind: 'image', text: text || `${channel} · ${i + 1}`, name: `${channel}-${id}-${i + 1}.jpg` }));
  attr(html, /<video[^>]+src="([^"]+)"/g).forEach((u, i) => items.push({ href: u, kind: /tgme_widget_message_video_player.*?round/.test(html) ? 'video' : 'video', text: text || channel, name: `${channel}-${id}${i ? `-${i + 1}` : ''}.mp4`, thumb: attr(html, /class="tgme_widget_message_video_thumb"[^>]*style="[^"]*background-image:url\('([^']+)'\)/g)[i] }));
  if (!items.length && /tgme_widget_message_document/.test(html)) throw new Error('telegramDocument');
  return { site: 'telegram', title: text || `${channel}/${id}`, author: `@${channel}`, items };
}
/** A public channel's recent posts (its t.me/s page): every photo and video of them, oldest first, for archiving. */
export async function telegramChannel(channel: string, pages = 3): Promise<SocialItem[]> {
  const out: SocialItem[] = []; let before = '';
  for (let p = 0; p < pages; p++) {
    const r = await request(`https://t.me/s/${channel}${before ? `?before=${before}` : ''}`, { headers: { Accept: 'text/html' } }); if (r.status !== 200) break;
    const html = r.body; const posts = html.split(/<div class="tgme_widget_message_wrap/).slice(1); if (!posts.length) break;
    const ids: number[] = [];
    for (const post of posts) { const id = /data-post="[^"]+\/(\d+)"/.exec(post)?.[1] ?? ''; if (id) ids.push(Number(id)); const text = clip((/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(post)?.[1] ?? '').replace(/<[^>]+>/g, ' '), 60);
      attr(post, /class="tgme_widget_message_photo_wrap[^"]*"[^>]*style="[^"]*background-image:url\('([^']+)'\)/g).forEach((u, i) => out.push({ href: u, kind: 'image', text: text || `${channel} · ${id}`, name: `${channel}-${id}-${i + 1}.jpg` }));
      attr(post, /<video[^>]+src="([^"]+)"/g).forEach((u, i) => out.push({ href: u, kind: 'video', text: text || `${channel} · ${id}`, name: `${channel}-${id}${i ? `-${i + 1}` : ''}.mp4` })); }
    const min = Math.min(...ids); if (!isFinite(min) || min <= 1) break; before = String(min);
  }
  const seen = new Set<string>(); return out.filter((x) => !seen.has(x.href) && seen.add(x.href)).reverse();
}
/* ---------- archives of a profile: Bluesky (public API) and Reddit (a user's posts or a subreddit, JSON) ---------- */
export function feedOf(u: string): { site: 'bluesky' | 'reddit' | 'telegram'; name: string } | null {
  let url: URL; try { url = new URL(u.trim()); } catch { return null; } const host = url.hostname.replace(/^www\./, '');
  const b = /^\/profile\/([^/]+)\/?$/.exec(url.pathname); if (b && /(^|\.)bsky\.app$/.test(host)) return { site: 'bluesky', name: b[1] };
  const rr = /^\/(?:u|user|r)\/([^/]+)\/?$/.exec(url.pathname); if (rr && /(^|\.)reddit\.com$/.test(host)) return { site: 'reddit', name: url.pathname.slice(1).replace(/\/$/, '') };
  const tg = /^\/(?:s\/)?([A-Za-z0-9_]{4,})\/?$/.exec(url.pathname); if (tg && (host === 't.me' || host === 'telegram.me')) return { site: 'telegram', name: tg[1] };
  return null;
}
/** A profile's media, newest first (as much as a few pages give). */
export async function socialFeed(link: string, max = 200): Promise<{ title: string; items: SocialItem[] }> {
  const f = feedOf(link); if (!f) return { title: '', items: [] };
  if (f.site === 'telegram') return { title: `@${f.name}`, items: (await telegramChannel(f.name, 4)).slice(-max) };
  if (f.site === 'bluesky') {
    const items: SocialItem[] = []; let cursor = '';
    for (let p = 0; p < 4 && items.length < max; p++) {
      const d = await json<{ feed: { post: { uri: string; author: { handle: string }; record?: { text?: string }; embed?: BskyEmbed } }[]; cursor?: string }>(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(f.name)}&limit=50&filter=posts_with_media${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      for (const { post } of d.feed) { const id = post.uri.split('/').pop() ?? ''; const link2 = `https://bsky.app/profile/${post.author.handle}/post/${id}`; const text = post.record?.text ?? ''; const add = (e?: BskyEmbed) => { if (!e) return; e.images?.forEach((im, i) => items.push({ href: im.fullsize, kind: 'image', thumb: im.thumb, text: clip(im.alt || text, 60), name: `${post.author.handle}-${id}-${i + 1}.${/@(\w+)$/.exec(im.fullsize)?.[1] ?? 'jpg'}` })); if (e.playlist) items.push({ href: link2, kind: 'video', thumb: e.thumbnail, text: clip(text, 60), name: `${post.author.handle}-${id}.mp4`, viaVideo: true }); if (e.media) add(e.media); }; add(post.embed); }
      if (!d.cursor) break; cursor = d.cursor;
    }
    return { title: `@${f.name}`, items: items.slice(0, max) };
  }
  const items: SocialItem[] = []; let after = '';
  for (let p = 0; p < 4 && items.length < max; p++) {
    const d = await json<{ data: { children: { data: RedditPost & { id: string; permalink: string } }[]; after?: string } }>(`https://www.reddit.com/${f.name}${/^r\//.test(f.name) ? '' : '/submitted'}.json?raw_json=1&limit=100${after ? `&after=${after}` : ''}`);
    for (const { data: p0 } of d.data.children) { const sub = await fromRedditData(p0).catch(() => null); if (sub) items.push(...sub.items); }
    if (!d.data.after) break; after = d.data.after;
  }
  return { title: f.name, items: items.slice(0, max) };
}
async function fromRedditData(p: RedditPost & { id: string; permalink: string }): Promise<SocialPost> {
  const id = p.id; if (p.crosspost_parent_list?.length) p = { ...p, ...p.crosspost_parent_list[0], title: p.title, id, permalink: p.permalink };
  const items: SocialItem[] = []; const t = clip(p.title, 60);
  if (p.gallery_data && p.media_metadata) p.gallery_data.items.forEach((g, i) => { const m = p.media_metadata![g.media_id]; const u = m?.s?.mp4 ?? m?.s?.gif ?? m?.s?.u; if (u) items.push({ href: unesc(u), kind: m?.s?.mp4 || m?.s?.gif ? 'gif' : 'image', thumb: rSmall(m?.p), text: `${t} · ${i + 1}`, name: `${id}-${i + 1}.${extOf(unesc(u), 'jpg')}` }); });
  else if (p.is_video && p.media?.reddit_video) items.push({ href: `https://www.reddit.com${p.permalink}`, kind: 'video', thumb: rSmall(p.preview?.images?.[0]?.resolutions), text: t, name: `${id}.mp4`, viaVideo: true });
  else if (p.url_overridden_by_dest && /\.(jpe?g|png|gif|webp|mp4)(\?|$)/i.test(p.url_overridden_by_dest)) items.push({ href: p.url_overridden_by_dest, kind: /\.(gif|mp4)/i.test(p.url_overridden_by_dest) ? 'gif' : 'image', thumb: rSmall(p.preview?.images?.[0]?.resolutions), text: t });
  else if (p.preview?.images?.[0]) items.push({ href: unesc(p.preview.images[0].source.url), kind: 'image', thumb: rSmall(p.preview.images[0].resolutions), text: t, name: `${id}.jpg` });
  return { site: 'reddit', title: clip(p.title, 140), author: `u/${p.author}`, items };
}

/** A post's media (throws with the site's answer when it cannot be read). */
export async function socialPost(link: string): Promise<SocialPost | null> {
  const s = socialOf(link); if (!s) return null;
  if (s.site === 'telegram') return fromTelegram(s.user!, s.id);
  if (s.site === 'x') return fromX(s.id, link);
  if (s.site === 'bluesky') return fromBluesky(s.user!, s.id, link);
  return fromReddit(s.id);
}
