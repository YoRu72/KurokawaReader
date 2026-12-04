// A link read into its post: normalised, a share link followed once, its family found, read through one paced request
// per host (a pause between two requests to the same host), a few links at once, the answer kept a few minutes, all
// of it stopped when the sheet closes. A clear refusal (401, 403, 429) stops the link at once and is reported.
import { request } from '../http';
import type { LinkPost, ResolveCtx } from './types';
import { LinkError } from './types';
import { normalizeLink, isShareLink } from './normalize';
import { familyOf, apiBase, hookedFamily } from './families';
import { orderByRole } from './order';

export const CACHE_MS = 5 * 60_000;
export const HOST_GAP_MS = 400;
export const PARALLEL = 3;
const TIMEOUT = 15_000;

const cache = new Map<string, { at: number; post: LinkPost }>();
export const forgetLinks = (): void => cache.clear();

/** A stop for everything one sheet started. */
export class Canceller { private off = false; private fns = new Set<() => void>(); get cancelled(): boolean { return this.off; } cancel(): void { this.off = true; for (const f of this.fns) f(); this.fns.clear(); } onCancel(f: () => void): () => void { this.fns.add(f); return () => this.fns.delete(f); } }

/* ---- one request at a time per host, a pause between two ---- */
const lanes = new Map<string, Promise<void>>();
function paced<T>(host: string, run: () => Promise<T>): Promise<T> {
  const before = lanes.get(host) ?? Promise.resolve();
  const mine = before.then(run);
  lanes.set(host, mine.then(() => new Promise<void>((r) => setTimeout(r, HOST_GAP_MS)), () => new Promise<void>((r) => setTimeout(r, HOST_GAP_MS))));
  return mine;
}
const hostOf = (u: string) => { try { return new URL(u).host.toLowerCase(); } catch { return ''; } };

/** The request a resolver uses: paced, cancellable, a refusal turned into a plain reason. */
export function ctxGet(c: Canceller) {
  return async (u: string, o: { accept?: string; json?: boolean } = {}) => {
    if (c.cancelled) throw new LinkError('network', 'cancelled');
    const r = await paced(hostOf(u), async () => { if (c.cancelled) throw new LinkError('network', 'cancelled'); try { return await request(u, { headers: { Accept: o.json ? 'application/json' : o.accept ?? '*/*' }, timeoutMs: TIMEOUT }); } catch (e) { throw new LinkError('network', String((e as Error).message ?? e)); } });
    if (c.cancelled) throw new LinkError('network', 'cancelled');
    if (r.status === 401) throw new LinkError('signin', `HTTP 401 ${u}`);
    if (r.status === 403 || r.status === 429) throw new LinkError('refused', `HTTP ${r.status} ${u}`);
    if (r.status === 404 || r.status === 410) throw new LinkError('notFound', `HTTP ${r.status} ${u}`);
    if (r.status >= 400) throw new LinkError('network', `HTTP ${r.status} ${u}`);
    const headers: Record<string, string> = {}; for (const [k, v] of Object.entries(r.headers ?? {})) headers[k.toLowerCase()] = v;
    return { status: r.status, url: r.url || u, body: r.body, headers };
  };
}

/** A short or share link followed once: where it leads (the link itself when it leads nowhere readable). */
async function follow(link: string, c: Canceller): Promise<string> {
  const share = isShareLink(link) || hookedFamily(new URL(link)) === 'share'; if (!share) return link;
  try { if (c.cancelled) return link; const r = await paced(hostOf(link), () => request(link, { headers: { Accept: 'text/html' }, timeoutMs: TIMEOUT }));
    if (r.status === 403 || r.status === 429) throw new LinkError('refused', `HTTP ${r.status} ${link}`);
    const to = r.url && r.url !== link ? normalizeLink(r.url) : null; if (to) return to;
    // (A share page that names its post instead of redirecting.)
    const m = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(r.body) ?? /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i.exec(r.body);
    return (m && normalizeLink(m[1])) || link;
  } catch (e) { if (e instanceof LinkError && (e.kind === 'refused' || e.kind === 'signin')) throw e; return link; }
}

/** One link read: its post, the media in the order the lists show them. Throws a LinkError. */
export async function resolveLink(raw: string, c = new Canceller()): Promise<LinkPost> {
  const n = normalizeLink(raw); if (!n) throw new LinkError('unsupported', raw);
  const hit = cache.get(n); if (hit && Date.now() - hit.at < CACHE_MS) return hit.post;
  const link = await follow(n, c);
  const hit2 = cache.get(link); if (hit2 && Date.now() - hit2.at < CACHE_MS) return hit2.post;
  const url = new URL(link); const fam = await familyOf(url);
  const ctx: ResolveCtx = { url, link, get: ctxGet(c), api: apiBase, cancelled: () => c.cancelled };
  let post: LinkPost;
  try { post = await fam.resolve(ctx); }
  catch (e) {
    // (A family that could not read it — the address only looked like its kind — hands it to the generic page reader;
    // a refusal or a sign-in wall is final.)
    const k = e instanceof LinkError ? e.kind : 'network';
    if (fam.id === 'page' || k === 'refused' || k === 'signin' || k === 'drm' || c.cancelled || (fam.id !== 'fedi' && k !== 'unsupported')) throw e instanceof LinkError ? e : new LinkError('network', String((e as Error)?.message ?? e));
    const { resolver } = await import('./fam/page'); post = await resolver.resolve(ctx);
  }
  if (c.cancelled) throw new LinkError('network', 'cancelled');
  post.media = orderByRole(post.media.filter((m) => m.href));
  if (!post.media.length) throw new LinkError('empty');
  post.link = link;
  cache.set(n, { at: Date.now(), post }); if (link !== n) cache.set(link, { at: Date.now(), post });
  if (cache.size > 60) for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
  return post;
}

/** Several links read, a few at a time; each told as it arrives (`done` with its post or its error). */
export async function resolveMany(links: string[], c: Canceller, done: (link: string, r: { post?: LinkPost; error?: LinkError }) => void, limit = PARALLEL): Promise<void> {
  let i = 0;
  const worker = async () => { while (i < links.length && !c.cancelled) { const l = links[i++]; try { const post = await resolveLink(l, c); if (!c.cancelled) done(l, { post }); } catch (e) { if (!c.cancelled) done(l, { error: e instanceof LinkError ? e : new LinkError('network', String((e as Error)?.message ?? e)) }); } } };
  await Promise.all(Array.from({ length: Math.min(limit, links.length) }, worker));
}

/** The failure's words key (all five languages hold them). */
export const failKey = (k: LinkError['kind']): string => ({ signin: 'lkFailSignin', empty: 'lkFailEmpty', refused: 'lkFailRefused', unsupported: 'lkFailUnsupported', notFound: 'lkFailNotFound', network: 'lkFailNetwork', drm: 'lkFailDrm', needsAddon: 'lkNeedsVideo' } as const)[k];

/** Does a link family (not the generic page reader) read this link as a post? */
export async function readsAsPost(raw: string): Promise<boolean> {
  const n = normalizeLink(raw); if (!n) return false; const u = new URL(n);
  if (isShareLink(n)) return false;
  const f = await familyOf(u); return ['micro', 'sky', 'forum', 'channel', 'fedi'].includes(f.id);
}

/** A share or short link followed once (the Add sheet's field shows where it leads); null when it leads nowhere new. */
export async function followShare(raw: string): Promise<string | null> {
  const n = normalizeLink(raw); if (!n) return null; try { const to = await follow(n, new Canceller()); return to !== n ? to : null; } catch { return null; }
}
