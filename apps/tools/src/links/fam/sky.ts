// The open-network family: a post's thread through the network's public read API (no account). The post linked is the
// main one; the author's own replies that continue it, in order, are main too (a thread); the post it quotes is
// quoted; everyone else's replies are replies. Pictures come at full size; a video is a standard segmented stream.
import type { Resolver, LinkMedia, MediaRole } from '../types';
import { LinkError } from '../types';
import { inTable } from '../families';

const HOSTS = /^(bsky\.app|staging\.bsky\.app|main\.bsky\.dev)$/i;
type Img = { fullsize: string; thumb: string; alt?: string; aspectRatio?: { width: number; height: number } };
type Embed = { $type?: string; images?: Img[]; playlist?: string; thumbnail?: string; aspectRatio?: { width: number; height: number }; media?: Embed; record?: Rec & { record?: Rec } };
type Rec = { author?: { handle: string; did?: string }; value?: { text?: string }; embeds?: Embed[]; uri?: string };
type Post = { uri: string; author: { handle: string; did: string }; record?: { text?: string; createdAt?: string }; embed?: Embed };
type Node = { post?: Post; replies?: Node[]; $type?: string };

const clip = (s: string, n = 80) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const idOf = (uri: string) => uri.split('/').pop() ?? '';

export const resolver: Resolver = {
  id: 'sky',
  match: (u) => inTable(u, HOSTS) && /^\/profile\/[^/]+\/post\/[a-z0-9]+/i.test(u.pathname),
  async resolve(ctx) {
    const m = /^\/profile\/([^/]+)\/post\/([a-z0-9]+)/i.exec(ctx.url.pathname); if (!m) throw new LinkError('unsupported');
    const api = ctx.api('sky', 'https://public.api.bsky.app');
    const r = await ctx.get(`${api}/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(`at://${m[1]}/app.bsky.feed.post/${m[2]}`)}&depth=6&parentHeight=0`, { json: true });
    let d: { thread?: Node; error?: string } = {}; try { d = JSON.parse(r.body) as typeof d; } catch { throw new LinkError('network', 'not JSON'); }
    const root = d.thread; if (!root?.post) throw new LinkError(/blocked|auth/i.test(d.error ?? '') ? 'signin' : 'notFound', d.error ?? '');
    const me = root.post.author; const media: LinkMedia[] = [];
    const add = (e: Embed | undefined, role: MediaRole, who: string, pid: string, text: string, tag = '') => {
      if (!e) return;
      e.images?.forEach((im, i) => media.push({ href: im.fullsize, kind: 'image', role, thumb: im.thumb, width: im.aspectRatio?.width, height: im.aspectRatio?.height, n: i + 1, author: `@${who}`, text: clip(im.alt || text, 60) || `${who} · ${i + 1}`, name: `${who}-${pid}${tag}-${i + 1}.${/@(\w+)$/.exec(im.fullsize)?.[1] ?? 'jpg'}` }));
      if (e.playlist) media.push({ href: e.playlist, kind: 'video', role, thumb: e.thumbnail, width: e.aspectRatio?.width, height: e.aspectRatio?.height, author: `@${who}`, text: clip(text, 60) || who, name: `${who}-${pid}${tag}.mp4` });
      if (e.media) add(e.media, role, who, pid, text, tag);
      // (A quoted post: its own media, marked; never deeper than one quote.)
      if (role !== 'quoted') { const q = e.record?.record ?? e.record; if (q?.author && q.embeds) for (const qe of q.embeds) add(qe, 'quoted', q.author.handle, idOf(q.uri ?? ''), q.value?.text ?? '', '-quote'); }
    };
    const own = (n: Node, role: MediaRole) => { const p = n.post!; add(p.embed, role, p.author.handle, idOf(p.uri), p.record?.text ?? ''); };
    own(root, 'main');
    // (The author's own chain under the post: the first reply of theirs at each step, in order — still the main post.)
    const chain = new Set<Node>(); let at: Node | undefined = root;
    while (at) { const next: Node | undefined = (at.replies ?? []).filter((x) => x.post?.author.did === me.did).sort((a, b) => (a.post!.record?.createdAt ?? '').localeCompare(b.post!.record?.createdAt ?? ''))[0]; if (!next) break; chain.add(next); own(next, 'main'); at = next; }
    // (Everyone else's replies, and replies to replies, in the thread's order.)
    const walk = (n: Node, depth: number) => { for (const c of n.replies ?? []) { if (!c.post) continue; if (!chain.has(c)) own(c, 'reply'); if (depth < 5) walk(c, depth + 1); } };
    walk(root, 0);
    return { link: ctx.link, family: 'sky', author: `@${me.handle}`, text: clip(root.post.record?.text ?? '', 140), time: root.post.record?.createdAt, media };
  },
};
