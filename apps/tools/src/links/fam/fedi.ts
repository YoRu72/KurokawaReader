// The federated family: a post on any server of the federated network, known by the shape of its address (no table:
// there are thousands of servers), read through that server's public API (no account) with the replies under it.
// The author's own replies that continue the post, in order, are main (a thread); everyone else's are replies; a
// boosted post's media are the post's own; a quoted post's (where the server gives one) are quoted.
import type { Resolver, LinkMedia, MediaRole } from '../types';
import { LinkError } from '../types';

type Att = { type: 'image' | 'video' | 'gifv' | 'audio' | 'unknown'; url: string; preview_url?: string; remote_url?: string; meta?: { original?: { width?: number; height?: number; duration?: number } } };
type Status = { id: string; account: { acct: string; id: string }; content?: string; created_at?: string; in_reply_to_id?: string | null; media_attachments?: Att[]; reblog?: Status | null; quote?: { quoted_status?: Status } | Status | null };

const PATH = /^\/(?:@[\w.-]+(?:@[\w.-]+)?|users\/[\w.-]+\/statuses|notice|objects)\/(\d{6,25})\/?$/;
const strip = (html: string) => html.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

export const resolver: Resolver = {
  id: 'fedi',
  match: (u) => PATH.test(u.pathname),
  async resolve(ctx) {
    const id = PATH.exec(ctx.url.pathname)?.[1]; if (!id) throw new LinkError('unsupported');
    const api = `${ctx.api('fedi', ctx.url.origin)}/api/v1/statuses/${id}`;
    const r = await ctx.get(api, { json: true }); let s0: Status; try { s0 = JSON.parse(r.body) as Status; } catch { throw new LinkError('unsupported', 'not JSON'); }
    if (!s0?.account) throw new LinkError('unsupported');
    const main = s0.reblog ?? s0; const me = main.account.id; const media: LinkMedia[] = [];
    const add = (s: Status, role: MediaRole) => (s.media_attachments ?? []).forEach((a, i) => {
      if (a.type === 'audio' || a.type === 'unknown') return; const o = a.meta?.original ?? {};
      media.push({ href: a.url || a.remote_url || '', kind: a.type === 'image' ? 'image' : a.type === 'gifv' ? 'gif' : 'video', role, thumb: a.preview_url, width: o.width, height: o.height, duration: o.duration, n: i + 1, author: `@${s.account.acct}`, text: strip(s.content ?? '').slice(0, 60), name: `${s.account.acct.replace(/@.*/, '')}-${s.id}-${i + 1}.${(/\.([a-z0-9]{2,4})(\?|$)/i.exec(a.url)?.[1] ?? (a.type === 'image' ? 'jpg' : 'mp4'))}` });
    });
    add(main, 'main');
    const q = main.quote ? ('quoted_status' in main.quote ? main.quote.quoted_status : main.quote as Status) : null; if (q) add(q, 'quoted');
    // (Replies: the server's context of the post; ones it refuses are left out, the post itself still listed.)
    const c = await ctx.get(`${api}/context`, { json: true }).catch(() => null);
    if (c) { let ds: Status[] = []; try { ds = (JSON.parse(c.body) as { descendants?: Status[] }).descendants ?? []; } catch { /* none */ }
      const chain = new Set<string>([main.id]); for (const d of ds) if (d.account.id === me && d.in_reply_to_id && chain.has(d.in_reply_to_id)) chain.add(d.id);
      for (const d of ds) if (chain.has(d.id)) add(d, 'main');
      for (const d of ds) if (!chain.has(d.id)) add(d, 'reply'); }
    return { link: ctx.link, family: 'fedi', author: `@${main.account.acct}`, text: strip(main.content ?? '').slice(0, 140), time: main.created_at, media };
  },
};
