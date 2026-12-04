// The microblog family: a post read through two open read services (no account). They give the post and the post it
// quotes; replies are not offered without a sign-in, so none are listed.
import type { Resolver, LinkMedia } from '../types';
import { LinkError } from '../types';
import { inTable, apiBase } from '../families';

const HOSTS = /^((mobile\.)?(x|twitter)\.com|(fx|vx|fixup|fixv)?twitter\.com|fixupx\.com|fixvx\.com|twittpr\.com|xcancel\.com|nitter\.[a-z.]+)$/i;

export const resolver: Resolver = {
  id: 'micro',
  match: (u) => inTable(u, HOSTS) && /\/status(es)?\/\d{5,25}/.test(u.pathname),
  async resolve(ctx) {
    const id = /\/status(?:es)?\/(\d{5,25})/.exec(ctx.url.pathname)?.[1]; if (!id) throw new LinkError('unsupported');
    const S = await import('../../downloads/social');
    let p; try { p = await S.fromX(id, ctx.link, { fx: apiBase('micro', 'https://api.fxtwitter.com'), vx: apiBase('micro2', 'https://api.vxtwitter.com') }); }
    catch (e) { const k = (e as { kind?: string }).kind; throw new LinkError(k === 'private' || k === 'sensitive' ? 'signin' : k === 'notFound' ? 'notFound' : 'network', String((e as Error).message ?? e)); }
    const media: LinkMedia[] = p.items.map((x) => ({ href: x.href, kind: x.kind, role: x.from === 'quote' ? 'quoted' : 'main', thumb: x.thumb, width: x.width, height: x.height, duration: x.duration, variants: x.variants, viaVideo: x.viaVideo, name: x.name, text: x.text }));
    return { link: ctx.link, family: 'micro', author: p.author, text: p.title, media };
  },
};
