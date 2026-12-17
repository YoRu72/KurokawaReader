// Debrid services (the Debrid add-on): a magnet, a .torrent or a hoster link handed to the service, which
// fetches it in the cloud and gives back direct links — Real-Debrid, AllDebrid, Premiumize, TorBox and Debrid-Link behind one
// interface. The clients are ported from Harbor's src/lib/debrid (MIT): every call takes an AbortSignal and answers a
// typed result whose error carries a code (unauthorized, not-premium, rate-limited, network, parse, aborted, or the
// service's own). Keys live in the add-on's settings.
import { request, type HttpInit, type HttpResult } from '../http';
import { addonSettings, loadIndex } from '../addons';
import { getSettings } from '../settings';
import { t } from '../i18n';
import { pickFile, VIDEO_EXT_RE, type EpisodeHint } from './episode';
export type { EpisodeHint } from './episode';

export type DebridId = 'realdebrid' | 'alldebrid' | 'premiumize' | 'torbox' | 'debridlink';
export interface DebridFile { id: string; name: string; size: number; link?: string }
export interface DebridTorrent { id: string; name: string; hash?: string; size: number; progress: number; status: 'queued' | 'downloading' | 'ready' | 'error' | 'other'; speed?: number; seeders?: number; files: DebridFile[]; error?: string }
export interface DebridLink { url: string; name: string; size?: number }
export interface DebridAccount { user: string; premium: boolean; expires?: string }
export type DebridFail = { ok: false; code: string; status: number; raw?: unknown };
export type DebridResult<T> = { ok: true; data: T } | DebridFail;
/** Hash (lowercase) → cached. A hash missing is not cached. */
export type CacheMap = Record<string, boolean>;
export interface Debrid {
  id: DebridId; name: string;
  account(signal?: AbortSignal): Promise<DebridResult<DebridAccount>>;
  /** A magnet handed over to be fetched in full (a download: every file). */
  addMagnet(magnet: string, signal?: AbortSignal): Promise<DebridResult<string>>;
  addTorrent?(base64: string, signal?: AbortSignal): Promise<DebridResult<string>>;
  torrent(id: string, signal?: AbortSignal): Promise<DebridResult<DebridTorrent>>;
  torrents(signal?: AbortSignal): Promise<DebridResult<DebridTorrent[]>>;
  remove(id: string, signal?: AbortSignal): Promise<DebridResult<void>>;
  /** A hoster link unrestricted to a direct one. */
  unrestrict(link: string, signal?: AbortSignal): Promise<DebridResult<DebridLink>>;
  /** The direct link of one file of a torrent on the account. */
  fileLink(torrent: DebridTorrent, file: DebridFile, signal?: AbortSignal): Promise<DebridResult<DebridLink>>;
  /** Which hashes the service holds already (Real-Debrid closed this door: always empty there). */
  cacheCheck(hashes: string[], signal: AbortSignal): Promise<DebridResult<CacheMap>>;
  /** A link to play one file of a cached magnet (the index asked for, else the episode, else the largest video). */
  playableUrl(magnet: string, fileIdx: number | undefined, signal: AbortSignal, hint?: EpisodeHint): Promise<DebridResult<DebridLink>>;
  /** Have the service fetch a magnet for later, without waiting (TorBox). */
  queueCache?(magnet: string, signal: AbortSignal): Promise<DebridResult<{ id: string }>>;
  /** What is ready on the account (kept five minutes). */
  listLibrary(signal: AbortSignal): Promise<DebridResult<DebridTorrent[]>>;
}

const fail = (code: string, status = 0, raw?: unknown): DebridFail => ({ ok: false, code, status, raw });
export const magnetFromHash = (h: string): string => (h.startsWith('magnet:') ? h : `magnet:?xt=urn:btih:${h}`);
export const hashFromMagnet = (m: string): string => (m.startsWith('magnet:') ? /btih:([a-z0-9]{32,40})/i.exec(m)?.[1] ?? m : m).toLowerCase();
const form = (o: Record<string, string | string[]>): string => { const f = new URLSearchParams(); for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x); return f.toString(); };
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

/** A request that stops waiting when the signal fires; a throw is a network failure. */
async function send(url: string, init: HttpInit, signal?: AbortSignal): Promise<DebridResult<HttpResult>> {
  if (signal?.aborted) return fail('aborted');
  let off = () => {};
  const stop = signal ? new Promise<null>((res) => { const f = () => res(null); signal.addEventListener('abort', f, { once: true }); off = () => signal.removeEventListener('abort', f); }) : null;
  try { const r = await (stop ? Promise.race([request(url, init), stop]) : request(url, init)); return r ? { ok: true, data: r } : fail('aborted'); }
  catch (e) { return fail('network', 0, e); }
  finally { off(); }
}
const errText = (b: unknown): string => { const o = (b ?? {}) as { error?: unknown; detail?: unknown; message?: unknown }; const v = o.error ?? o.detail ?? o.message; return typeof v === 'string' ? v : ''; };
/** The answer sorted into a code by its HTTP status (Harbor's wrap()), the body parsed. */
function parse<T>(r: HttpResult): DebridResult<T> {
  let body: unknown; let parsed = true;
  try { body = r.body ? JSON.parse(r.body) : undefined; } catch { parsed = false; body = r.body; }
  if (r.status === 401 || r.status === 403) return fail(/subscription|premium/i.test(errText(body)) ? 'not-premium' : 'unauthorized', r.status, body);
  if (r.status === 402) return fail('not-premium', 402, body);
  if (r.status === 429) return fail('rate-limited', 429, body);
  if (r.status === 509) return fail('traffic-limit', 509, body);
  if (r.status === 503 || r.status === 504) return fail('upstream-unavailable', r.status, body);
  if (r.status === 404) return fail('gone', 404, body);
  if (r.status >= 400) return fail(errText(body) || `http-${r.status}`, r.status, body);
  if (!parsed) return fail('parse', r.status, body);
  return { ok: true, data: body as T };
}
async function call<T>(url: string, init: HttpInit, signal?: AbortSignal): Promise<DebridResult<T>> { const r = await send(url, init, signal); return r.ok ? parse<T>(r.data) : r; }
const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((res) => { const f = () => { clearTimeout(tm); res(); }; const tm = setTimeout(() => { signal?.removeEventListener('abort', f); res(); }, ms); signal?.addEventListener('abort', f, { once: true }); });
const map = <A, B>(r: DebridResult<A>, f: (a: A) => B): DebridResult<B> => (r.ok ? { ok: true, data: f(r.data) } : r);

/** Ready torrents per key, kept a while; a replaced key's list is let go (Harbor's library-cache.ts). */
function libraryCache(ttlMs: number) {
  const entries = new Map<string, { at: number; data: DebridTorrent[] }>();
  return {
    get(key: string): DebridTorrent[] | null { const e = entries.get(key); if (!e) return null; if (Date.now() - e.at >= ttlMs) { entries.delete(key); return null; } return e.data; },
    set(key: string, data: DebridTorrent[]): void { entries.delete(key); entries.set(key, { at: Date.now(), data }); while (entries.size > 4) entries.delete(entries.keys().next().value as string); },
    delete(key: string): void { entries.delete(key); },
  };
}
const LIBRARY = libraryCache(5 * 60_000);
// (The stream list's library source and its cache cross-check ask at the same moment: one request between them.)
const listing = new Map<string, Promise<DebridResult<DebridTorrent[]>>>();
// (Asked without the caller's signal, so one caller stopping does not fail the other; each stops waiting on its own.)
async function library(id: DebridId, key: string, list: () => Promise<DebridResult<DebridTorrent[]>>, signal?: AbortSignal): Promise<DebridResult<DebridTorrent[]>> {
  const k = `${id}:${key}`; const hit = LIBRARY.get(k); if (hit) return { ok: true, data: hit };
  if (signal?.aborted) return fail('aborted');
  let p = listing.get(k);
  if (!p) { p = list().then((r) => { if (!r.ok) return r; const data = r.data.filter((x) => x.status === 'ready'); LIBRARY.set(k, data); return { ok: true as const, data }; }, (e) => fail('network', 0, e)).finally(() => listing.delete(k)); listing.set(k, p); }
  if (!signal) return p;
  let off = () => {};
  const stop = new Promise<DebridFail>((res) => { const f = () => res(fail('aborted')); signal.addEventListener('abort', f, { once: true }); off = () => signal.removeEventListener('abort', f); });
  return Promise.race([p, stop]).finally(off);
}
/** Hashes checked in batches side by side; a failed batch counts as nothing cached. */
async function batched(hashes: string[], size: number, one: (b: string[]) => Promise<DebridResult<CacheMap>>): Promise<DebridResult<CacheMap>> {
  const lower = hashes.map((h) => h.toLowerCase()); const out: CacheMap = {}; const parts: string[][] = [];
  for (let i = 0; i < lower.length; i += size) parts.push(lower.slice(i, i + size));
  for (const r of await Promise.allSettled(parts.map(one))) if (r.status === 'fulfilled' && r.value.ok) Object.assign(out, r.value.data);
  return { ok: true, data: out };
}
const fileName = (u: string): string => { const n = u.split('/').pop()?.split('?')[0] ?? ''; try { return decodeURIComponent(n) || 'file'; } catch { return n || 'file'; } };

/* ---------- Real-Debrid (realdebrid.ts) ---------- */
interface RdFile { id: number; path: string; bytes: number; selected: number }
interface RdInfo { id: string; filename: string; hash: string; bytes: number; progress: number; status: string; speed?: number; seeders?: number; files?: RdFile[]; links?: string[] }
function realDebrid(key: string): Debrid {
  const B = 'https://api.real-debrid.com/rest/1.0'; const H = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  const get = <T>(p: string, s?: AbortSignal) => call<T>(`${B}${p}`, { headers: H }, s);
  const post = <T>(p: string, body: Record<string, string>, s?: AbortSignal) => call<T>(`${B}${p}`, { method: 'POST', headers: { ...H, ...FORM }, body: form(body) }, s);
  const del = (id: string, s?: AbortSignal) => call<void>(`${B}/torrents/delete/${id}`, { method: 'DELETE', headers: H }, s);
  const toTorrent = (x: RdInfo): DebridTorrent => {
    const st = x.status; const status: DebridTorrent['status'] = st === 'downloaded' ? 'ready' : st === 'waiting_files_selection' || st === 'magnet_conversion' || st === 'queued' ? 'queued' : st === 'downloading' || st === 'compressing' || st === 'uploading' ? 'downloading' : st === 'error' || st === 'virus' || st === 'dead' || st === 'magnet_error' ? 'error' : 'other';
    const files = (x.files ?? []).filter((f) => f.selected).map((f, i) => ({ id: String(f.id), name: f.path.replace(/^\//, ''), size: f.bytes, link: x.links?.[i] }));
    return { id: x.id, name: x.filename, hash: x.hash, size: x.bytes, progress: x.progress, status, speed: x.speed, seeders: x.seeders, files, error: status === 'error' ? st : undefined };
  };
  const unrestrict = async (link: string, s?: AbortSignal): Promise<DebridResult<DebridLink>> => map(await post<{ download: string; filename: string; filesize: number }>('/unrestrict/link', { link }, s), (u) => ({ url: u.download, name: u.filename, size: u.filesize }));
  const info = (id: string, s?: AbortSignal) => get<RdInfo>(`/torrents/info/${id}`, s);
  const svc: Debrid = {
    id: 'realdebrid', name: 'Real-Debrid',
    async account(s) { return map(await get<{ username: string; type: string; expiration: string }>('/user', s), (u) => ({ user: u.username, premium: u.type === 'premium', expires: u.expiration })); },
    async addMagnet(magnet, s) { return map(await post<{ id: string }>('/torrents/addMagnet', { magnet }, s), (r) => r.id); },
    async addTorrent(b64, s) { return map(await call<{ id: string }>(`${B}/torrents/addTorrent`, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/x-bittorrent' }, body: b64, bodyBase64: true }, s), (r) => r.id); },
    // (A download takes the whole torrent, as before — but only once the magnet is converted: selecting earlier is
    // refused and the torrent waits for a choice forever. The files are chosen here, when the watcher first sees it waiting.)
    async torrent(id, s) {
      const r = await info(id, s); if (!r.ok || r.data.status !== 'waiting_files_selection') return map(r, toTorrent);
      const sel = await post<void>(`/torrents/selectFiles/${id}`, { files: 'all' }, s); if (!sel.ok) return sel;
      return map(await info(id, s), toTorrent);
    },
    async torrents(s) { return map(await get<RdInfo[]>('/torrents?limit=100', s), (l) => (l ?? []).map(toTorrent)); },
    async remove(id, s) { return del(id, s); },
    unrestrict,
    async fileLink(_t, f, s) { return f.link ? unrestrict(f.link, s) : fail('no-link'); },
    async cacheCheck() { return { ok: true, data: {} }; },
    async playableUrl(magnet, fileIdx, signal, hint) {
      const add = await post<{ id: string }>('/torrents/addMagnet', { magnet: magnetFromHash(magnet) }, signal); if (!add.ok) return add;
      const id = add.data.id; const drop = async (r: DebridFail): Promise<DebridFail> => { await del(id).catch(() => undefined); return r; };
      let x: RdInfo | null = null; let selected = false; let want: RdFile | undefined;
      for (let i = 0; i < 18; i++) {
        if (signal.aborted) return drop(fail('aborted'));
        const r = await info(id, signal); if (!r.ok) return r; x = r.data; const st = x.status;
        if (st === 'magnet_error') return drop(fail('magnet-error'));
        // (Wait for the conversion: the file list exists only once the service asks which files to take. Only the file
        // to play is taken — the episode of a season pack, not the whole pack.)
        if (st === 'waiting_files_selection' && !selected) {
          const files = x.files ?? []; want = pickFile(files, (f) => f.path, (f) => f.bytes, fileIdx, hint) ?? undefined;
          const ids = want && (fileIdx != null || VIDEO_EXT_RE.test(want.path)) ? [want.id] : files.map((f) => f.id);
          if (!ids.length) return drop(fail('no-video-file'));
          const sel = await post<void>(`/torrents/selectFiles/${id}`, { files: ids.join(',') }, signal); if (!sel.ok) return sel;
          selected = true; await sleep(600, signal); continue;
        }
        if (st === 'downloaded') break;
        if (st === 'downloading' || st === 'queued') return drop(fail('not-cached', 0, { hash: hashFromMagnet(magnet), progress: x.progress }));
        if (st === 'error' || st === 'virus' || st === 'dead') return drop(fail(st));
        await sleep(600, signal);
      }
      if (!x || x.status !== 'downloaded') return drop(fail('timeout'));
      const links = x.links ?? []; if (!links.length) return fail('no-link');
      const at = want ? (x.files ?? []).filter((f) => f.selected).findIndex((f) => f.id === want!.id) : 0;
      return unrestrict(links[Math.min(Math.max(at, 0), links.length - 1)], signal);
    },
    async listLibrary(s) { return library('realdebrid', key, () => svc.torrents(), s); },
  };
  return svc;
}

/* ---------- AllDebrid (alldebrid.ts) ---------- */
interface AdLink { link: string; filename: string; size?: number }
interface AdMagnet { id: number; filename?: string; hash?: string; size?: number; status?: string; statusCode: number; downloaded?: number; downloadSpeed?: number; seeders?: number; links?: AdLink[] }
interface AdUnlock { link: string; filename: string; filesize?: number; delayed?: number }
const AD_AUTH = /^AUTH_/; const AD_PREMIUM = /PREMIUM|FREE_TRIAL/;
function allDebrid(key: string): Debrid {
  const B = 'https://api.alldebrid.com/v4'; const H = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  const url = (p: string) => `${B}${p}${p.includes('?') ? '&' : '?'}agent=KurokawaTools`;
  const ok = async <T>(p: Promise<DebridResult<{ status: string; data?: T; error?: { code?: string; message?: string } }>>): Promise<DebridResult<T>> => {
    const r = await p; if (!r.ok) return r;
    if (r.data.status === 'success') return { ok: true, data: r.data.data as T };
    const c = r.data.error?.code ?? 'ad-error';
    return fail(AD_AUTH.test(c) ? 'unauthorized' : AD_PREMIUM.test(c) ? 'not-premium' : c === 'MAGNET_INVALID_ID' ? 'gone' : c, 200, r.data.error);
  };
  const get = <T>(p: string, s?: AbortSignal) => ok<T>(call(url(p), { headers: H }, s));
  const post = <T>(p: string, body: Record<string, string | string[]>, s?: AbortSignal) => ok<T>(call(url(p), { method: 'POST', headers: { ...H, ...FORM }, body: form(body) }, s));
  const toTorrent = (m: AdMagnet): DebridTorrent => ({ id: String(m.id), name: m.filename ?? '', hash: m.hash, size: m.size ?? 0, progress: m.statusCode === 4 ? 100 : m.size ? Math.round(((m.downloaded ?? 0) / m.size) * 100) : 0, status: m.statusCode === 4 ? 'ready' : m.statusCode < 4 ? 'downloading' : 'error', speed: m.downloadSpeed, seeders: m.seeders, files: (m.links ?? []).map((l, i) => ({ id: String(i), name: l.filename, size: l.size ?? 0, link: l.link })), error: m.statusCode > 4 ? m.status : undefined });
  const unrestrict = async (link: string, s?: AbortSignal): Promise<DebridResult<DebridLink>> => {
    const u = await get<AdUnlock>(`/link/unlock?link=${encodeURIComponent(link)}`, s); if (!u.ok) return u;
    let d = u.data;
    if (d.delayed && d.delayed > 0) {
      // (A link the service still prepares: asked again every 2.5 s, three quarters of a minute at most.)
      let done = false;
      for (let i = 0; i < 18 && !done; i++) {
        if (s?.aborted) return fail('aborted'); await sleep(2500, s);
        const r = await get<AdUnlock & { status: number }>(`/link/delayed?id=${d.delayed}`, s); if (!r.ok) return r;
        if (r.data.status === 3) return fail('delayed-error');
        if (r.data.status === 2) { d = { ...d, ...r.data }; done = true; }
      }
      if (!done) return fail('timeout');
    }
    return { ok: true, data: { url: d.link, name: d.filename, size: d.filesize } };
  };
  const status = (id: string, s?: AbortSignal) => get<{ magnets: AdMagnet | AdMagnet[] }>(`/magnet/status?id=${id}`, s);
  const svc: Debrid = {
    id: 'alldebrid', name: 'AllDebrid',
    async account(s) { return map(await get<{ user: { username: string; isPremium: boolean; premiumUntil: number } }>('/user', s), (d) => ({ user: d.user.username, premium: d.user.isPremium === true, expires: d.user.premiumUntil ? new Date(d.user.premiumUntil * 1000).toISOString() : undefined })); },
    async addMagnet(magnet, s) { const d = await post<{ magnets: { id: number; error?: { code?: string } }[] }>('/magnet/upload', { 'magnets[]': magnet }, s); if (!d.ok) return d; const m = d.data.magnets?.[0]; if (!m) return fail('no-result'); return m.error ? fail(m.error.code ?? 'magnet-error', 0, m.error) : { ok: true, data: String(m.id) }; },
    async torrent(id, s) { const d = await status(id, s); if (!d.ok) return d; const m = ([] as AdMagnet[]).concat(d.data.magnets).find((x) => x && String(x.id) === id); return m ? { ok: true, data: toTorrent(m) } : fail('gone', 404); },
    async torrents(s) { return map(await get<{ magnets: AdMagnet[] }>('/magnet/status', s), (d) => (d.magnets ?? []).map(toTorrent)); },
    async remove(id, s) { return map(await get<unknown>(`/magnet/delete?id=${id}`, s), () => undefined); },
    unrestrict,
    async fileLink(_t, f, s) { return f.link ? unrestrict(f.link, s) : fail('no-link'); },
    async cacheCheck(hashes, signal) {
      // (AllDebrid retired this check; an answer it still gives is used, none means nothing known.)
      return batched(hashes, 100, async (b) => { const r = await post<{ magnets: { hash?: string; instant?: boolean }[] }>('/magnet/instant', { 'magnets[]': b }, signal); const out: CacheMap = {}; if (r.ok) for (const m of r.data.magnets ?? []) if (m.hash && m.instant === true) out[m.hash.toLowerCase()] = true; return { ok: true, data: out }; });
    },
    async playableUrl(magnet, fileIdx, signal, hint) {
      const add = await svc.addMagnet(magnetFromHash(magnet), signal); if (!add.ok) return add;
      let chosen: AdLink | null = null;
      for (let i = 0; i < 12; i++) {
        if (signal.aborted) return fail('aborted');
        const d = await status(add.data, signal); if (!d.ok) return d;
        const m = ([] as AdMagnet[]).concat(d.data.magnets).find((x) => x && String(x.id) === add.data);
        if (!m) { await sleep(1500, signal); continue; }
        if (m.statusCode === 4) { chosen = pickFile(m.links ?? [], (l) => l.filename, (l) => l.size ?? 0, fileIdx, hint); break; }
        if (m.statusCode > 4) return fail(`status-${m.statusCode}`, 0, { hash: hashFromMagnet(magnet) });
        if (i >= 3) return fail('not-cached', 0, { hash: hashFromMagnet(magnet), statusCode: m.statusCode });
        await sleep(1500, signal);
      }
      return chosen ? unrestrict(chosen.link, signal) : fail('no-link');
    },
    async listLibrary(s) { return library('alldebrid', key, () => svc.torrents(), s); },
  };
  return svc;
}

/* ---------- Premiumize (premiumize.ts) ---------- */
interface PmTransfer { id: string; name: string; status: string; progress: number; message?: string; folder_id?: string; file_id?: string; src?: string }
interface PmFile { path?: string; size?: number | string; link?: string; stream_link?: string; transcode_status?: string }
function premiumize(key: string): Debrid {
  const B = 'https://www.premiumize.me/api'; const H = { Accept: 'application/json' };
  const url = (p: string) => `${B}${p}${p.includes('?') ? '&' : '?'}apikey=${encodeURIComponent(key)}`;
  const ok = async <T>(p: Promise<DebridResult<T & { status?: string; message?: string }>>): Promise<DebridResult<T>> => {
    const r = await p; if (!r.ok) return r;
    if (r.data.status !== 'error') return r;
    const m = (r.data.message ?? '').toLowerCase();
    return fail(m.includes('not_logged_in') || m.includes('invalid api') ? 'unauthorized' : m.includes('not_premium') || m.includes('expired') ? 'not-premium' : m.includes('rate') ? 'rate-limited' : r.data.message || 'pm-error', 200, r.data);
  };
  const get = <T>(p: string, s?: AbortSignal) => ok<T>(call(url(p), { headers: H }, s));
  const post = <T>(p: string, body: Record<string, string>, s?: AbortSignal) => ok<T>(call(url(p), { method: 'POST', headers: { ...H, ...FORM }, body: form(body) }, s));
  const files = async (folderId: string | undefined, fileId: string | undefined, s?: AbortSignal): Promise<DebridResult<DebridFile[]>> => {
    if (fileId) return map(await get<{ content: { id: string; name: string; size: number; link: string } }>(`/item/details?id=${fileId}`, s), (f) => [{ id: f.content.id, name: f.content.name, size: f.content.size, link: f.content.link }]);
    if (!folderId) return { ok: true, data: [] };
    const d = await get<{ content: { id: string; name: string; type: string; size?: number; link?: string }[] }>(`/folder/list?id=${folderId}`, s); if (!d.ok) return d;
    const out: DebridFile[] = [];
    for (const c of d.data.content) { if (c.type !== 'folder') { out.push({ id: c.id, name: c.name, size: c.size ?? 0, link: c.link }); continue; } const sub = await files(c.id, undefined, s); if (!sub.ok) return sub; out.push(...sub.data.map((f) => ({ ...f, name: `${c.name}/${f.name}` }))); }
    return { ok: true, data: out };
  };
  const toTorrent = (x: PmTransfer, fs: DebridFile[] = []): DebridTorrent => ({ id: x.id, name: x.name, hash: /btih:([a-f0-9]{40})/i.exec(x.src ?? '')?.[1]?.toLowerCase(), size: 0, progress: x.status === 'finished' ? 100 : Math.round((x.progress ?? 0) * 100), status: x.status === 'finished' || x.status === 'seeding' ? 'ready' : x.status === 'error' || x.status === 'banned' || x.status === 'timeout' ? 'error' : x.status === 'waiting' || x.status === 'queued' ? 'queued' : 'downloading', files: fs, error: x.status === 'error' ? x.message : undefined });
  const transfers = (s?: AbortSignal) => get<{ transfers: PmTransfer[] }>('/transfer/list', s);
  const directdl = (src: string, s?: AbortSignal) => post<{ content?: PmFile[] }>('/transfer/directdl', { src }, s);
  const toLink = (f: PmFile): DebridLink | null => { const u = f.transcode_status === 'finished' && f.stream_link ? f.stream_link : f.link; return u ? { url: u, name: f.path?.split('/').pop() || fileName(u), size: Number(f.size ?? 0) || undefined } : null; };
  const svc: Debrid = {
    id: 'premiumize', name: 'Premiumize',
    async account(s) { return map(await get<{ customer_id: string | number; premium_until: number }>('/account/info', s), (u) => ({ user: String(u.customer_id ?? ''), premium: typeof u.premium_until === 'number' && u.premium_until * 1000 > Date.now(), expires: u.premium_until ? new Date(u.premium_until * 1000).toISOString() : undefined })); },
    async addMagnet(magnet, s) { return map(await post<{ id: string }>('/transfer/create', { src: magnet }, s), (d) => d.id); },
    async torrent(id, s) {
      const d = await transfers(s); if (!d.ok) return d; const x = d.data.transfers.find((y) => y.id === id); if (!x) return fail('gone', 404);
      if (x.status !== 'finished') return { ok: true, data: toTorrent(x) };
      return map(await files(x.folder_id, x.file_id, s), (fs) => toTorrent(x, fs));
    },
    async torrents(s) { return map(await transfers(s), (d) => d.transfers.map((x) => toTorrent(x))); },
    async remove(id, s) { return map(await post<unknown>('/transfer/delete', { id }, s), () => undefined); },
    async unrestrict(link, s) { const d = await directdl(link, s); if (!d.ok) return d; const l = d.data.content?.[0] && toLink(d.data.content[0]); return l ? { ok: true, data: l } : fail('no-link'); },
    async fileLink(_t, f) { return f.link ? { ok: true, data: { url: f.link, name: f.name.split('/').pop() || f.name, size: f.size } } : fail('no-link'); },
    async cacheCheck(hashes, signal) {
      return batched(hashes, 100, async (b) => { const r = await get<{ response?: boolean[] }>(`/cache/check?${b.map((h) => `items[]=${h}`).join('&')}`, signal); const out: CacheMap = {}; if (r.ok) b.forEach((h, i) => { if (r.data.response?.[i] === true) out[h] = true; }); return { ok: true, data: out }; });
    },
    async playableUrl(magnet, fileIdx, signal, hint) {
      const d = await directdl(magnetFromHash(magnet), signal); if (!d.ok) return d;
      const content = d.data.content ?? []; if (!content.length) return fail('not-cached', 0, { hash: hashFromMagnet(magnet) });
      const f = pickFile(content, (x) => x.path ?? '', (x) => Number(x.size ?? 0), fileIdx, hint); if (!f) return fail('no-video-file');
      const l = toLink(f); return l ? { ok: true, data: l } : fail('no-link');
    },
    async listLibrary(s) { return library('premiumize', key, () => svc.torrents(), s); },
  };
  return svc;
}

/* ---------- TorBox (torbox.ts) ---------- */
interface TbFile { id: number; name?: string; short_name?: string; size?: number }
interface TbTorrent { id: number; hash?: string; name?: string; size?: number; progress?: number; download_state?: string; download_speed?: number; seeds?: number; download_finished?: boolean; download_present?: boolean; files?: TbFile[] }
const TB_AUTH = /^(BAD_TOKEN|AUTH_ERROR|NO_AUTH)$/; const TB_PREMIUM = /PLAN|PREMIUM/;
const tbDone = (x: TbTorrent): boolean => !!(x.download_finished || x.download_present);
const tbBad = (x: TbTorrent): boolean => /^(error|stalled)|fail/i.test(x.download_state ?? '');
/** Finished or held above fetching above failed (Harbor's rankTb). */
const tbRank = (x: TbTorrent): number => (tbDone(x) ? 2 : tbBad(x) ? 0 : 1);
function torbox(key: string): Debrid {
  const B = 'https://api.torbox.app/v1/api'; const H = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  const ok = async <T>(p: Promise<DebridResult<{ success?: boolean; error?: string; detail?: string; data?: T }>>): Promise<DebridResult<T>> => {
    const r = await p;
    if (!r.ok) { const e = (r.raw as { error?: string } | undefined)?.error ?? ''; return TB_AUTH.test(e) ? fail('unauthorized', r.status, r.raw) : r; }
    if (r.data?.success !== false) return { ok: true, data: r.data?.data as T };
    const e = r.data.error ?? '';
    return fail(TB_AUTH.test(e) ? 'unauthorized' : TB_PREMIUM.test(e) ? 'not-premium' : r.data.detail || e || 'tb-error', 200, r.data);
  };
  const get = <T>(p: string, s?: AbortSignal) => ok<T>(call(`${B}${p}`, { headers: H }, s));
  const post = <T>(p: string, body: Record<string, string>, s?: AbortSignal) => ok<T>(call(`${B}${p}`, { method: 'POST', headers: { ...H, ...FORM }, body: form(body) }, s));
  const toTorrent = (x: TbTorrent): DebridTorrent => ({ id: String(x.id), name: x.name ?? '', hash: x.hash?.toLowerCase(), size: x.size ?? 0, progress: tbDone(x) ? 100 : Math.round((x.progress ?? 0) * 100), status: tbDone(x) || x.download_state === 'completed' || x.download_state === 'cached' || x.download_state === 'uploading' ? 'ready' : tbBad(x) ? 'error' : x.download_state === 'metaDL' || x.download_state === 'checking' || x.download_state === 'queued' ? 'queued' : 'downloading', speed: x.download_speed, seeders: x.seeds, files: (x.files ?? []).map((f) => ({ id: String(f.id), name: f.name ?? f.short_name ?? '', size: f.size ?? 0 })), error: tbBad(x) ? x.download_state : undefined });
  const requestdl = async (torrentId: string | number, fileId: string | number, s?: AbortSignal): Promise<DebridResult<string>> => { const d = await get<string>(`/torrents/requestdl?token=${encodeURIComponent(key)}&torrent_id=${torrentId}&file_id=${fileId}&zip_link=false`, s); return !d.ok ? d : typeof d.data === 'string' && d.data ? d : fail('no-link'); };
  const del = (id: number, s?: AbortSignal) => call<{ success?: boolean; error?: string; detail?: string; data?: unknown }>(`${B}/torrents/controltorrent`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ torrent_id: id, operation: 'delete' }) }, s);

  // The account's torrents, kept 20 s: one already there is reused (finished first), the copies removed.
  const knownIds = new Map<string, number>(); let rawCache: { at: number; data: TbTorrent[] } | null = null;
  const rawList = async (s?: AbortSignal): Promise<TbTorrent[] | null> => { if (rawCache && Date.now() - rawCache.at < 20_000) return rawCache.data; const r = await get<TbTorrent[]>('/torrents/mylist?bypass_cache=true', s); if (!r.ok) return null; rawCache = { at: Date.now(), data: r.data ?? [] }; return rawCache.data; };
  const findInAccount = async (hash: string, s?: AbortSignal): Promise<{ keep: TbTorrent; extras: TbTorrent[] } | null> => {
    const list = await rawList(s); const same = (list ?? []).filter((x) => (x.hash ?? '').toLowerCase() === hash); if (!same.length) return null;
    const sorted = same.slice().sort((a, b) => tbRank(b) - tbRank(a) || (b.progress ?? 0) - (a.progress ?? 0) || a.id - b.id);
    return { keep: sorted[0], extras: sorted.slice(1) };
  };
  const cleanup = async (extras: TbTorrent[], s?: AbortSignal): Promise<void> => {
    if (!extras.length) return;
    for (const x of extras.slice(0, 15)) { if (s?.aborted) break; await del(x.id, s).catch(() => undefined); }
    rawCache = null; LIBRARY.delete(`torbox:${key}`);
  };
  /** The torrent already on the account for this hash (copies and a failed one removed), or null. */
  const reuse = async (hash: string, s?: AbortSignal): Promise<TbTorrent | null> => {
    const found = await findInAccount(hash, s).catch(() => null); if (!found) return null;
    if (tbRank(found.keep) === 0) { void cleanup([found.keep, ...found.extras], s); return null; }
    knownIds.set(hash, found.keep.id); if (found.extras.length) void cleanup(found.extras, s);
    return found.keep;
  };
  const create = async (magnet: string, queued: boolean, s?: AbortSignal): Promise<DebridResult<number>> => {
    const add = await post<{ torrent_id?: number; queued_id?: number }>('/torrents/createtorrent', { magnet: magnetFromHash(magnet), allow_zip: 'false', as_queued: String(queued) }, s); if (!add.ok) return add;
    const id = add.data?.torrent_id ?? add.data?.queued_id; if (!id) return fail('no-id', 0, add.data);
    knownIds.set(hashFromMagnet(magnet), id); rawCache = null; LIBRARY.delete(`torbox:${key}`);
    return { ok: true, data: id };
  };
  const finish = async (id: number, fileIdx: number | undefined, hint: EpisodeHint | undefined, signal: AbortSignal, bailOnMissing: boolean): Promise<DebridResult<DebridLink>> => {
    let x: TbTorrent | null = null;
    for (let i = 0; i < 30; i++) {
      if (signal.aborted) return fail('aborted');
      const r = await get<TbTorrent | null>(`/torrents/mylist?id=${id}&bypass_cache=true`, signal); if (!r.ok) return r;
      x = r.data ?? null;
      if (!x) { if (bailOnMissing && i >= 1) return fail('missing'); await sleep(1000, signal); continue; }
      if (tbDone(x)) break;
      if (tbBad(x)) return fail(x.download_state ?? 'error');
      await sleep(1000, signal);
    }
    if (!x || !tbDone(x)) return fail('still-downloading', 0, { progress: x?.progress });
    const f = pickFile(x.files ?? [], (y) => y.short_name ?? y.name ?? '', (y) => y.size ?? 0, fileIdx, hint); if (!f) return fail('no-video-file');
    return map(await requestdl(id, f.id, signal), (url) => ({ url, name: f.short_name ?? f.name ?? fileName(url), size: f.size }));
  };
  // A hoster link: the web download is created first, then its link asked for once the service holds it.
  const unrestrict = async (link: string, s?: AbortSignal): Promise<DebridResult<DebridLink>> => {
    const c = await post<{ webdownload_id?: number; id?: number }>('/webdl/createwebdownload', { link }, s); if (!c.ok) return c;
    const wid = c.data?.webdownload_id ?? c.data?.id; if (!wid) return fail('no-id', 0, c.data);
    let x: TbTorrent | null = null;
    for (let i = 0; i < 30; i++) {
      if (s?.aborted) return fail('aborted');
      const r = await get<TbTorrent | null>(`/webdl/mylist?id=${wid}&bypass_cache=true`, s); if (!r.ok) return r;
      x = r.data ?? null; if (x && tbDone(x)) break; if (x && tbBad(x)) return fail(x.download_state ?? 'error');
      await sleep(1000, s);
    }
    if (!x || !tbDone(x)) return fail('still-downloading');
    const f = pickFile(x.files ?? [], (y) => y.short_name ?? y.name ?? '', (y) => y.size ?? 0, undefined);
    const d = await get<string>(`/webdl/requestdl?token=${encodeURIComponent(key)}&web_id=${wid}${f ? `&file_id=${f.id}` : ''}&zip_link=false`, s); if (!d.ok) return d;
    return typeof d.data === 'string' && d.data ? { ok: true, data: { url: d.data, name: f?.short_name ?? f?.name ?? x.name ?? fileName(d.data), size: f?.size } } : fail('no-link');
  };
  const svc: Debrid = {
    id: 'torbox', name: 'TorBox',
    async account(s) { return map(await get<{ customer?: string; email?: string; plan?: number; premium_expires_at?: string }>('/user/me?settings=false', s), (u) => ({ user: u?.email ?? u?.customer ?? '', premium: (u?.plan ?? 0) > 0, expires: u?.premium_expires_at })); },
    async addMagnet(magnet, s) { const have = await reuse(hashFromMagnet(magnet), s); if (have) return { ok: true, data: String(have.id) }; return map(await create(magnet, false, s), String); },
    async torrent(id, s) { const r = await get<TbTorrent | null>(`/torrents/mylist?id=${id}&bypass_cache=true`, s); return !r.ok ? r : r.data ? { ok: true, data: toTorrent(r.data) } : fail('gone', 404); },
    async torrents(s) { return map(await get<TbTorrent[]>('/torrents/mylist?bypass_cache=true', s), (l) => (l ?? []).map(toTorrent)); },
    async remove(id, s) { rawCache = null; LIBRARY.delete(`torbox:${key}`); return map(await ok<unknown>(del(Number(id), s)), () => undefined); },
    unrestrict,
    async fileLink(tr, f, s) { return map(await requestdl(tr.id, f.id, s), (url) => ({ url, name: f.name.split('/').pop() || fileName(url), size: f.size })); },
    async cacheCheck(hashes, signal) {
      return batched(hashes, 25, async (b) => {
        const q = new URLSearchParams(); for (const h of b) q.append('hash', h); q.append('format', 'object'); q.append('list_files', 'false');
        const r = await get<unknown>(`/torrents/checkcached?${q}`, signal); const out: CacheMap = {}; if (!r.ok) return { ok: true, data: out };
        const want = new Set(b); const tag = (h: string) => { if (want.has(h.toLowerCase())) out[h.toLowerCase()] = true; };
        // (A hash answered null or false is not cached.)
        if (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) for (const [k, v] of Object.entries(r.data as Record<string, unknown>)) { if (v == null || v === false) continue; tag(typeof v === 'object' ? (v as { hash?: string }).hash ?? k : k); }
        else if (Array.isArray(r.data)) for (const it of r.data) { const h = (it as { hash?: string })?.hash; if (h) tag(h); }
        return { ok: true, data: out };
      });
    },
    async playableUrl(magnet, fileIdx, signal, hint) {
      const hash = hashFromMagnet(magnet); const known = knownIds.get(hash);
      if (known != null) { const r = await finish(known, fileIdx, hint, signal, true); if (r.ok || r.code !== 'missing') return r; knownIds.delete(hash); }
      const have = await reuse(hash, signal);
      if (have) { const r = await finish(have.id, fileIdx, hint, signal, true); if (r.ok || r.code !== 'missing') return r; knownIds.delete(hash); }
      const id = await create(magnet, false, signal); if (!id.ok) return id;
      return finish(id.data, fileIdx, hint, signal, false);
    },
    async queueCache(magnet, signal) { const have = await reuse(hashFromMagnet(magnet), signal); if (have) return { ok: true, data: { id: String(have.id) } }; return map(await create(magnet, true, signal), (id) => ({ id: String(id) })); },
    async listLibrary(s) { return library('torbox', key, () => svc.torrents(), s); },
  };
  return svc;
}

/* ---------- Debrid-Link (debridlink.ts) ---------- */
interface DlFile { id: string; name: string; size: number; downloadUrl?: string }
interface DlSeedbox { id: string; name?: string; hashString?: string; totalSize?: number; status?: number; downloadPercent?: number; downloadSpeed?: number; peersConnected?: number; files?: DlFile[] }
type DlEnv<T> = { success?: boolean; value?: T; error?: string };
function debridLink(key: string): Debrid {
  const B = 'https://debrid-link.com/api/v2'; const H = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  // (The service answers {success, value}; success false with an error is a failure.)
  const val = async <T>(p: Promise<DebridResult<DlEnv<T>>>): Promise<DebridResult<T>> => { const r = await p; if (!r.ok) return r; if (r.data?.success === false) { const e = r.data.error ?? ''; return fail(/badToken|unauthorized|token/i.test(e) ? 'unauthorized' : /premium|subscription/i.test(e) ? 'not-premium' : e || 'dl-error', 200, r.data); } return { ok: true, data: r.data?.value as T }; };
  const get = <T>(p: string, s?: AbortSignal) => val<T>(call(`${B}${p}`, { headers: H }, s));
  const post = <T>(p: string, body: Record<string, string>, s?: AbortSignal) => val<T>(call(`${B}${p}`, { method: 'POST', headers: { ...H, ...FORM }, body: form(body) }, s));
  const del = (id: string, s?: AbortSignal) => call<unknown>(`${B}/seedbox/${encodeURIComponent(id)}/remove`, { method: 'DELETE', headers: H }, s).catch(() => undefined);
  const done = (x: DlSeedbox) => x.status === 6 || x.downloadPercent === 100;
  const toTorrent = (x: DlSeedbox): DebridTorrent => ({ id: x.id, name: x.name ?? '', hash: x.hashString?.toLowerCase(), size: x.totalSize ?? 0, progress: done(x) ? 100 : Math.round(x.downloadPercent ?? 0), status: done(x) ? 'ready' : x.status === 100 ? 'error' : (x.downloadPercent ?? 0) > 0 ? 'downloading' : 'queued', speed: x.downloadSpeed, seeders: x.peersConnected, files: (x.files ?? []).map((f) => ({ id: f.id, name: f.name, size: f.size, link: f.downloadUrl })), error: x.status === 100 ? 'error' : undefined });
  const one = async (id: string, s?: AbortSignal): Promise<DebridResult<DlSeedbox | null>> => map(await get<DlSeedbox[] | DlSeedbox>(`/seedbox/list?ids=${encodeURIComponent(id)}`, s), (v) => (Array.isArray(v) ? v[0] ?? null : v ?? null));
  const list = async (s?: AbortSignal): Promise<DebridResult<DlSeedbox[]>> => {
    const all: DlSeedbox[] = [];
    for (let page = 0; page < 5; page++) { const r = await get<DlSeedbox[]>(`/seedbox/list?perPage=50&page=${page}`, s); if (!r.ok) { if (!page) return r; break; } const xs = Array.isArray(r.data) ? r.data : []; all.push(...xs); if (xs.length < 50) break; }
    return { ok: true, data: all };
  };
  const svc: Debrid = {
    id: 'debridlink', name: 'Debrid-Link',
    async account(s) { return map(await get<{ username?: string; email?: string; accountType?: number; premiumLeft?: number }>('/account/infos', s), (u) => ({ user: u?.username ?? u?.email ?? '', premium: (u?.accountType ?? 0) > 0 || (u?.premiumLeft ?? 0) > 0, ...(typeof u?.premiumLeft === 'number' ? { expires: new Date(Date.now() + u.premiumLeft * 1000).toISOString() } : {}) })); },
    async addMagnet(magnet, s) { const r = await post<DlSeedbox>('/seedbox/add', { url: magnetFromHash(magnet), async: 'true' }, s); return !r.ok ? r : r.data?.id ? { ok: true, data: r.data.id } : fail('no-id', 0, r.data); },
    async torrent(id, s) { const r = await one(id, s); return !r.ok ? r : r.data ? { ok: true, data: toTorrent(r.data) } : fail('gone', 404); },
    async torrents(s) { return map(await list(s), (xs) => xs.map(toTorrent)); },
    async remove(id, s) { LIBRARY.delete(`debridlink:${key}`); const r = await call<unknown>(`${B}/seedbox/${encodeURIComponent(id)}/remove`, { method: 'DELETE', headers: H }, s); return map(r, () => undefined); },
    async unrestrict(link, s) { return map(await post<{ downloadUrl?: string; name?: string; size?: number }>('/downloader/add', { url: link }, s), (u) => ({ url: u?.downloadUrl ?? '', name: u?.name ?? fileName(u?.downloadUrl ?? link), size: u?.size })); },
    async fileLink(_tr, f) { return f.link ? { ok: true, data: { url: f.link, name: f.name.split('/').pop() || fileName(f.link), size: f.size } } : fail('no-link'); },
    async cacheCheck(hashes, signal) {
      return batched(hashes, 20, async (b) => {
        const r = await get<Record<string, unknown>>(`/seedbox/cached?url=${encodeURIComponent(b.join(','))}`, signal); const out: CacheMap = {};
        if (r.ok && r.data && typeof r.data === 'object') for (const h of b) { const e = (r.data as Record<string, unknown>)[h]; if (e && typeof e === 'object') out[h] = true; }
        return { ok: true, data: out };
      });
    },
    async playableUrl(magnet, fileIdx, signal, hint) {
      const add = await post<DlSeedbox>('/seedbox/add', { url: magnetFromHash(magnet), async: 'true' }, signal); if (!add.ok) return add;
      const id = add.data?.id; if (!id) return fail('no-id', 0, add.data);
      let info: DlSeedbox | null = add.data ?? null;
      for (let i = 0; i < 24; i++) {
        if (signal.aborted) { void del(id); return fail('aborted'); }
        const r = await one(id, signal); if (!r.ok) return r; info = r.data;
        if (!info) { await sleep(800, signal); continue; }
        if (done(info)) break;
        if (info.status === 100) { void del(id); return fail('error'); }
        await sleep(800, signal);
      }
      if (!info || !done(info)) { void del(id); return fail('not-cached', 0, { progress: info?.downloadPercent }); }
      const f = pickFile(info.files ?? [], (x) => x.name ?? '', (x) => x.size ?? 0, fileIdx, hint); if (!f) return fail('no-video-file');
      return f.downloadUrl ? { ok: true, data: { url: f.downloadUrl, name: f.name, size: f.size } } : fail('no-link');
    },
    async listLibrary(s) { return library('debridlink', key, () => svc.torrents(), s); },
  };
  return svc;
}

const MAKERS: Record<DebridId, (key: string) => Debrid> = { realdebrid: realDebrid, alldebrid: allDebrid, premiumize, torbox, debridlink: debridLink };
export const DEBRID_NAMES: Record<DebridId, string> = { realdebrid: 'Real-Debrid', alldebrid: 'AllDebrid', premiumize: 'Premiumize', torbox: 'TorBox', debridlink: 'Debrid-Link' };
/** Where each service hands out its key (Harbor's debrid tab). */
export const DEBRID_KEY_PAGES: Record<DebridId, string> = { realdebrid: 'https://real-debrid.com/apitoken', alldebrid: 'https://alldebrid.com/apikeys/', premiumize: 'https://www.premiumize.me/account', torbox: 'https://torbox.app/settings', debridlink: 'https://debrid-link.com/webapp/apikey' };
/** An account's health (Harbor's aiostatus.ts): expired when not premium or past its date, expiring within 7 days. */
export function accountHealth(a: DebridAccount, now = Date.now()): { status: 'active' | 'expiring' | 'expired'; daysLeft?: number } {
  const at = a.expires ? Date.parse(a.expires) : NaN; const daysLeft = Number.isFinite(at) ? Math.max(0, Math.floor((at - now) / 864e5)) : undefined;
  if (!a.premium || (Number.isFinite(at) && at <= now)) return { status: 'expired', ...(daysLeft !== undefined ? { daysLeft } : {}) };
  return daysLeft !== undefined && daysLeft <= 7 ? { status: 'expiring', daysLeft } : { status: 'active', ...(daysLeft !== undefined ? { daysLeft } : {}) };
}

const ERR_KEYS: Partial<Record<string, Parameters<typeof t>[0]>> = { unauthorized: 'debridErrUnauthorized', 'not-premium': 'debridErrNotPremium', 'rate-limited': 'debridErrRateLimited', network: 'debridErrNetwork', parse: 'debridErrParse', aborted: 'debridErrAborted' };
/** A failed call in words the user reads. */
export function debridMessage(service: string, r: DebridFail): string {
  const k = ERR_KEYS[r.code];
  return k ? t(k, { service }) : t('debridErrOther', { service, code: r.code });
}
/** The data of a result, or its message thrown. */
export function orThrow<T>(s: { name: string }, r: DebridResult<T>): T { if (!r.ok) throw new Error(debridMessage(s.name, r)); return r.data; }

// (One client per key: what it learnt — TorBox's torrent ids — and the links prepared with it stay its own.)
const made = new Map<string, Debrid>();
/** The services with a key, the preferred one first. */
export async function debridServices(): Promise<Debrid[]> {
  const ix = await loadIndex().catch(() => null); const e = ix?.addons.find((a) => a.id === 'debrid'); if (!e || !getSettings().addons.includes('debrid')) return [];
  const s = addonSettings(e); const out: Debrid[] = [];
  const order = ([String(s.preferred ?? ''), 'realdebrid', 'alldebrid', 'premiumize', 'torbox', 'debridlink'] as string[]).filter((x, i, a) => x && a.indexOf(x) === i) as DebridId[];
  for (const id of order) { const key = String(s[`${id}Key`] ?? '').trim(); if (!key || !MAKERS[id]) continue; const k = `${id}:${key}`; let d = made.get(k); if (!d) made.set(k, (d = MAKERS[id](key))); out.push(d); }
  return out;
}
export const debridOn = (): boolean => getSettings().addons.includes('debrid');
export async function preferredDebrid(): Promise<Debrid | null> { return (await debridServices())[0] ?? null; }
