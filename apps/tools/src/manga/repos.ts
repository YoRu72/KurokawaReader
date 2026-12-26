import { EngineError, type EngineRepo, type EngineRepoLook, type MangaEngine, type RepoFault } from './engine';
import { REPO_SCHEME } from './repoLink';

const FILES = ['index.pb', 'index.min.json'];
const FILE = /\/(?:index\.pb|index\.min\.json|repo\.json)$/i;
const raw = (owner: string, repo: string, ref: string, path: string): string => `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${path}`;

export function linkIn(text: string): URL | null {
  let s = text.trim(); const app = REPO_SCHEME.exec(s);
  if (app) s = new URLSearchParams(s.slice(app[0].length)).get('url') ?? '';
  const found = /https?:\/\/[^\s<>"'،]+/i.exec(s)?.[0].replace(/[.,;:!?)\]]+$/, '') ?? (/^[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/.test(s) ? `https://${s}` : '');
  if (!found) return null;
  try { const u = new URL(found.replace(/^http:/i, 'https:')); u.hash = ''; return u.username || u.password || !u.hostname.includes('.') ? null : u; } catch { return null; }
}

export function repoAddresses(text: string): string[] {
  const u = linkIn(text); if (!u) return []; const out: string[] = []; const add = (...a: string[]): void => { for (const x of a) if (!out.includes(x)) out.push(x); };
  const parts = u.pathname.split('/').filter(Boolean); const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'github.com') {
    const [owner, name, kind, ...rest] = parts; if (!owner || !name) return []; const repo = name.replace(/\.git$/i, '');
    if ((kind === 'blob' || kind === 'raw') && rest.length > 1) { const at = rest[0] === 'refs' && rest[1] === 'heads' ? rest.slice(2) : rest; add(...beside(raw(owner, repo, at[0], at.slice(1).join('/')))); return out; }
    if (kind === 'tree' && rest.length) for (const f of FILES) add(raw(owner, repo, rest[0], [...rest.slice(1), f].join('/')));
    for (const ref of ['repo', 'main', 'master']) for (const f of FILES) add(raw(owner, repo, ref, f));
    return out;
  }
  if (FILE.test(u.pathname)) return beside(u.href);
  u.search = ''; const dir = u.href.replace(/\/[^/]*\.html?$/i, '/').replace(/\/*$/, '/'); add(...FILES.map((f) => dir + f), dir + 'repo.json');
  if (host.endsWith('.github.io') && parts.length <= 1) for (const f of FILES) add(raw(host.slice(0, -'.github.io'.length), parts[0] ?? 'extensions', 'repo', f));
  return out;
}
const beside = (url: string): string[] => (/\/repo\.json$/i.test(url) ? [url, ...[...FILES].reverse().map((f) => url.replace(/repo\.json$/i, f))] : [url]);

export function repoFault(e: unknown): RepoFault {
  const x = e as Partial<EngineError>; if (x?.detail?.repo) return x.detail.repo;
  return x?.kind === 'network' || x?.kind === 'limited' || x?.kind === 'crashed' || x?.kind === 'no-engine' ? 'no-answer' : x?.kind === 'untrusted' ? 'key-changed' : 'not-a-repo';
}

export async function findRepo(engine: Pick<MangaEngine, 'lookRepo'>, text: string, signal?: AbortSignal): Promise<EngineRepoLook> {
  let told: unknown = new EngineError('gone', 'no repository at this link', { repo: 'not-a-repo' });
  for (const url of repoAddresses(text)) {
    try { return await engine.lookRepo(url, signal); }
    catch (e) { if (signal?.aborted || (e as Error)?.name === 'AbortError') throw e; const f = repoFault(e); if (f === 'no-answer') throw e; if (f !== 'not-a-repo') told = e; }
  }
  throw told;
}

export function keyText(key: string, whole = false): string {
  const g = key.replace(/[^0-9a-f]/gi, '').toUpperCase().match(/.{1,4}/g) ?? [];
  return whole || g.length < 5 ? g.join(' ') : `${g[0]} ${g[1]} … ${g[g.length - 1]}`;
}
export function repoPlace(url: string): string {
  try { const u = new URL(url); const p = u.pathname.split('/').filter(Boolean); return /(?:^|\.)githubusercontent\.com$|^github\.com$/i.test(u.hostname) && p.length > 1 ? `github.com/${p[0]}/${p[1]}` : u.hostname.replace(/^www\./, ''); } catch { return url; }
}
export const repoCounts = (r: Pick<EngineRepo, 'extensions' | 'adult' | 'only' | 'onlyAdult'>, adult: boolean): { all: number; only: number } => ({ all: Math.max(0, r.extensions - (adult ? 0 : r.adult)), only: Math.max(0, r.only - (adult ? 0 : r.onlyAdult)) });
const ALL_ADULT = new Set(['mojuru']);
export const repoHere = (r: Pick<EngineRepo, 'id' | 'builtIn' | 'extensions' | 'adult' | 'only' | 'onlyAdult'>, adult: boolean): boolean => adult || !r.builtIn || (r.extensions ? repoCounts(r, false).all > 0 : !ALL_ADULT.has(r.id));
export const lookCounts = (r: Pick<EngineRepoLook, 'extensions' | 'adult' | 'fresh' | 'freshAdult'>, adult: boolean): { all: number; fresh: number; had: number } => { const all = Math.max(0, r.extensions - (adult ? 0 : r.adult)), fresh = Math.min(all, Math.max(0, r.fresh - (adult ? 0 : r.freshAdult))); return { all, fresh, had: all - fresh }; };
