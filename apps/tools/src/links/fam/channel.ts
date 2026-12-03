// The public-channel family: one message of a public channel through its embed page (no account; private chats stay
// out). A message has no replies there: everything is main, in the message's order.
import type { Resolver } from '../types';
import { LinkError } from '../types';
import { inTable, apiBase } from '../families';

const HOSTS = /^(t\.me|telegram\.me)$/i;

export const resolver: Resolver = {
  id: 'channel',
  match: (u) => inTable(u, HOSTS) && /^\/(?:s\/)?[A-Za-z0-9_]{4,}\/\d+/.test(u.pathname),
  async resolve(ctx) {
    const m = /^\/(?:s\/)?([A-Za-z0-9_]{4,})\/(\d+)/.exec(ctx.url.pathname); if (!m) throw new LinkError('unsupported');
    const S = await import('../../downloads/social');
    let p; try { p = await S.fromTelegram(m[1], m[2], apiBase('channel', `https://${ctx.url.hostname}`)); }
    catch (e) { const s = String((e as Error).message ?? e); throw new LinkError(/telegramDocument/.test(s) ? 'unsupported' : /HTTP 40[13]/.test(s) ? 'refused' : /HTTP 404/.test(s) ? 'notFound' : 'network', s); }
    return { link: ctx.link, family: 'channel', author: p.author, text: p.title, media: p.items.map((x, i) => ({ href: x.href, kind: x.kind, role: 'main' as const, thumb: x.thumb, name: x.name, text: x.text, n: i + 1 })) };
  },
};
