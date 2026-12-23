// Plugin repositories: a manifest (a name, a version and a list of plugins, each a script file beside it) added by
// address; each plugin a source of streams for films, series and anime beside the other sources, kept with them in
// the same list (format «plugin»). A plugin's script is kept with its SHA-256, pinned when it is first installed:
// a later refresh that brings other bytes keeps running the pinned copy and marks the plugin for review until the
// user accepts the new one. Scripts never run here: pluginHost.ts runs each call in its own sandboxed worker.
import { db } from '../db';
import { request } from '../http';
import { getSettings, updateSettings } from '../settings';
import { nativePlatform } from '../native';
import { noteHealth, forgetHealth } from './addonHealth';
import { siteFault } from '../siteFault';
import { providers, saveProviders, logoOf, type ProviderEntry, type TorrentResult, type AnimeQuery } from './providers';
import { callPlugin } from './pluginHost';
import { SIZE_NUM, sizeNumber } from '../streams/parse';

export const PLUGIN_REFRESH_MS = 6 * 3600_000;
export const PLUGIN_CALL_MS = 60_000;
export const PLUGIN_MAX_CALLS = 10;
export const PLUGIN_BODY_CAP = 1_048_576;
export const PLUGIN_FETCH_MS = 30_000;
export const PLUGIN_SCRIPT_CAP = 5 * 1024 * 1024;

/* ---------- the manifest ---------- */
export interface PluginScraper {
  id: string; name: string; version: string; filename: string; description?: string; logo?: string; contentLanguage?: string[];
  supportedTypes: string[]; enabled: boolean; hasSettings: boolean; supportedPlatforms?: string[]; disabledPlatforms?: string[]; formats?: string[];
}
export interface PluginManifest { name: string; version: string; description?: string; author?: string; scrapers: PluginScraper[] }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const optStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const optList = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
/** A plugin repository's manifest, told by its shape: an object with a list of plugins. */
export const looksLikePluginManifest = (j: unknown): boolean => isObj(j) && Array.isArray(j.scrapers);
/** The manifest read: unknown keys ignored; an entry missing a required field, a blank name or version, or no
 *  plugins rejects it (each with its own reason); the defaults filled in. */
export function parsePluginManifest(j: unknown): PluginManifest {
  if (!looksLikePluginManifest(j)) throw new Error('not a plugin repository');
  const m = j as Record<string, unknown>;
  if (typeof m.name !== 'string' || typeof m.version !== 'string') throw new Error('the repository has no name or version');
  const scrapers = (m.scrapers as unknown[]).map((s, i): PluginScraper => {
    if (!isObj(s) || typeof s.id !== 'string' || typeof s.name !== 'string' || typeof s.version !== 'string' || typeof s.filename !== 'string') throw new Error(`plugin ${i + 1} is incomplete`);
    const types = optList(s.supportedTypes);
    return { id: s.id, name: s.name, version: s.version, filename: s.filename, description: optStr(s.description), logo: optStr(s.logo), contentLanguage: optList(s.contentLanguage),
      supportedTypes: types ?? ['movie', 'tv'], enabled: typeof s.enabled === 'boolean' ? s.enabled : true, hasSettings: s.hasSettings === true,
      supportedPlatforms: optList(s.supportedPlatforms), disabledPlatforms: optList(s.disabledPlatforms), formats: optList(s.formats) ?? optList(s.supportedFormats) };
  });
  if (!m.name.trim()) throw new Error('the repository has no name');
  if (!m.version.trim()) throw new Error('the repository has no version');
  if (!scrapers.length) throw new Error('the repository lists no plugins');
  return { name: m.name, version: m.version, description: optStr(m.description), author: optStr(m.author), scrapers };
}
/** This device's platform token, for the manifest's platform lists. */
export const platformToken = (): string => { const p = nativePlatform(); return p === 'web' ? 'web' : p; };
export function platformAllows(s: Pick<PluginScraper, 'supportedPlatforms' | 'disabledPlatforms'>, token: string): boolean {
  const t = token.toLowerCase(); const low = (l?: string[]) => (l ?? []).map((x) => x.toLowerCase());
  if (s.supportedPlatforms?.length && !low(s.supportedPlatforms).includes(t)) return false;
  return !low(s.disabledPlatforms).includes(t);
}
export const normalizePluginType = (t: string): string => { const x = t.trim().toLowerCase(); return x === 'series' || x === 'show' || x === 'other' ? 'tv' : x; };
export const pluginSupports = (types: string[] | undefined, kind: 'movie' | 'tv'): boolean => (types ?? ['movie', 'tv']).some((x) => normalizePluginType(x) === normalizePluginType(kind));

/* ---------- addresses ---------- */
/** A repository address as kept: https assumed, the fragment dropped, the path's trailing «/» trimmed and
 *  «/manifest.json» added (an address naming another .json file is kept as it is); the query string kept. */
export function normalizePluginRepoUrl(raw: string): string {
  let s = raw.trim(); if (!s) throw new Error('no address');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) { if (!/^https?:\/\//i.test(s)) s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, 'https://'); }
  else s = `https://${s}`;
  s = s.split('#')[0]; const q = s.indexOf('?'); let path = q < 0 ? s : s.slice(0, q); const query = q < 0 ? '' : s.slice(q);
  path = path.replace(/\/+$/, '');
  const last = path.slice(path.lastIndexOf('/') + 1);
  if (!/^https?:\/\/[^/]+$/i.test(path) && /\.json$/i.test(last)) return path + query;
  if (!/\/manifest\.json$/i.test(path)) path += '/manifest.json';
  return path + query;
}
/** A plugin's script: an absolute http(s) file name as it is, else beside the manifest (its folder, no query). */
export function pluginScriptUrl(manifestUrl: string, filename: string): string {
  if (/^https?:\/\//i.test(filename)) return filename;
  const base = manifestUrl.split('?')[0].replace(/\/[^/]*$/, '');
  return `${base}/${filename.replace(/^\/+/, '')}`;
}
export const pluginId = (manifestUrl: string, scraperId: string): string => `plugin:${manifestUrl.toLowerCase()}:${scraperId}`;
export const scraperIdOf = (p: ProviderEntry): string => p.id.replace(/^plugin:/, '');

/** Why a plugin may not ask this address ('' when it may): only http(s) to a public host — not this device
 *  (localhost, loopback, the app's own host), not the local network (private, link-local, shared and unique-local
 *  ranges, one-word and .local names). (A name that resolves to such an address cannot be told from here.) */
export function forbiddenUrl(u: string, ownHost = ''): string {
  let x: URL; try { x = new URL(u); } catch { return 'bad address'; }
  if (x.protocol !== 'http:' && x.protocol !== 'https:') return 'not http(s)';
  let h = x.hostname.toLowerCase().replace(/\.$/, ''); if (h.startsWith('[')) h = h.slice(1, -1);
  if (!h) return 'no host';
  if (ownHost && h === ownHost.toLowerCase().replace(/^\[|\]$/g, '')) return 'the app itself';
  if (h === 'localhost' || /\.(localhost|local|internal|intranet|lan|home\.arpa)$/.test(h)) return 'local address';
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) return privateV4(v4.slice(1).map(Number)) ? 'private address' : '';
  if (h.includes(':')) { const g = v6Groups(h); if (!g) return 'bad address'; return privateV6(g) ? 'private address' : ''; }
  if (!h.includes('.')) return 'local address';
  return '';
}
function privateV4([a, b, c]: number[]): boolean {
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
function v6Groups(h: string): number[] | null {
  let s = h.split('%')[0]; const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) { const o = dotted[1].split('.').map(Number); s = s.slice(0, -dotted[1].length) + `${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`; }
  const [l, r] = s.split('::'); if (s.split('::').length > 2) return null;
  const a = l ? l.split(':') : []; const b = r !== undefined && r ? r.split(':') : [];
  const fill = r !== undefined ? 8 - a.length - b.length : 0; if (fill < 0 || (r === undefined && a.length !== 8)) return null;
  const g = [...a, ...Array(fill).fill('0'), ...b].map((x) => parseInt(x || '0', 16));
  return g.length === 8 && g.every((x) => Number.isFinite(x) && x >= 0 && x <= 0xffff) ? g : null;
}
function privateV6(g: number[]): boolean {
  if (g.every((x) => x === 0)) return true;
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;
  if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00) return true;
  const v4 = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return privateV4(v4);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return privateV4(v4);
  return false;
}

/* ---------- calling ---------- */
/** A title as the plugins are asked for it. */
export interface PluginTitle { tmdbId?: number | string; kind: 'movie' | 'tv'; season?: number | null; episode?: number | null }
export type PluginArgs = { args: [string, string, number | undefined, number | undefined] } | { skip: string; quiet: boolean };
/** The arguments of `getStreams(tmdbId, mediaType, season, episode)`: the TMDB id as text; «series» for an
 *  episode when the plugin names that type, else «movie»/«tv»; an absent season or episode as undefined. */
export function pluginArgs(p: Pick<ProviderEntry, 'pluginTypes'>, t: PluginTitle): PluginArgs {
  if (!pluginSupports(p.pluginTypes, t.kind)) return { skip: 'type not supported', quiet: true };
  const id = t.tmdbId === undefined || t.tmdbId === null ? '' : String(t.tmdbId).replace(/^tmdb[:/]/, '').replace(/:\d+:\d+$/, '').replace(/\/.*$/, '').trim();
  if (!id) return { skip: 'no TMDB id for this title', quiet: false };
  const season = typeof t.season === 'number' ? t.season : undefined; const episode = typeof t.episode === 'number' ? t.episode : undefined;
  if (t.kind === 'tv' && episode === undefined) return { skip: 'no episode', quiet: true };
  const series = t.kind === 'tv' && season !== undefined && episode !== undefined && (p.pluginTypes ?? []).some((x) => x.trim().toLowerCase() === 'series');
  return { args: [id, series ? 'series' : t.kind, season, episode] };
}
/** An anime episode as the plugins are asked for it: the show's TMDB id, no season, the absolute episode. */
export function animePluginTitle(q: Pick<AnimeQuery, 'media' | 'tmdbId' | 'episode' | 'absoluteEpisodeNumber'>): PluginTitle {
  const isMovie = q.media.format === 'MOVIE' || (q.media.episodes === 1 && q.episode <= 1);
  return isMovie ? { tmdbId: q.tmdbId, kind: 'movie' } : { tmdbId: q.tmdbId, kind: 'tv', season: undefined, episode: q.episode > 0 ? q.absoluteEpisodeNumber ?? q.episode : undefined };
}

/* ---------- results ---------- */
export interface PluginSub { url: string; language: string; name?: string; headers?: Record<string, string> }
export interface PluginStream {
  url: string; title: string; name?: string; quality?: string; size?: string; language?: string; provider?: string; type?: string; infoHash?: string;
  seeders?: number; peers?: number; headers?: Record<string, string>; subtitles?: PluginSub[];
}
const junk = (v: string) => v.includes('[object');
const text = (v: unknown): string | undefined => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' && v.trim() && !junk(v) ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Math.trunc(Number(v)) : undefined);
class Malformed extends Error {}
function headersOf(v: unknown): Record<string, string> | undefined {
  if (v === undefined || v === null || !isObj(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) { if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') { if (!/[\r\n]/.test(k + String(x))) out[k] = String(x); } else if (x !== null && x !== undefined) throw new Malformed('headers'); }
  return Object.keys(out).length ? out : undefined;
}
/** A plugin's answer (JSON text) read the way the format reads it; null when it is not a list or cannot be read. */
export function parsePluginStreams(json: string): PluginStream[] | null {
  let raw: unknown; try { raw = JSON.parse(json); } catch { return null; }
  if (!Array.isArray(raw)) return null;
  const out: PluginStream[] = [];
  try {
    for (const it of raw) {
      if (!isObj(it)) continue;
      const u = typeof it.url === 'string' ? it.url : isObj(it.url) && typeof it.url.url === 'string' ? it.url.url : '';
      // (Only what the plugin's own fetch may reach goes to the player and the downloader: a magnet, or http(s) to a
      // public host — never a file, this device or the local network.)
      if (!u.trim() || junk(u) || (!/^magnet:/i.test(u.trim()) && forbiddenUrl(u.trim()))) continue;
      const subs = Array.isArray(it.subtitles) ? it.subtitles.filter(isObj).flatMap((s): PluginSub[] => { const su = typeof s.url === 'string' ? s.url : ''; if (!su.trim() || forbiddenUrl(su.trim())) return []; return [{ url: su, language: text(s.language) ?? 'Unknown', name: text(s.name), headers: headersOf(s.headers) }]; }) : [];
      out.push({ url: u.trim(), title: text(it.title) ?? text(it.name) ?? 'Unknown', name: text(it.name), quality: text(it.quality), size: text(it.size), language: text(it.language), provider: text(it.provider), type: text(it.type), infoHash: text(it.infoHash),
        seeders: int(it.seeders), peers: int(it.peers), headers: headersOf(it.headers), subtitles: subs.length ? subs : undefined });
    }
  } catch (e) { if (e instanceof Malformed) return null; throw e; }
  return out;
}
const UNITS: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776 };
/** «1.4 GB» as bytes (decimal units; KiB-style binary ones), 0 when it is not a size. */
const PSIZE = new RegExp(`(${SIZE_NUM})\\s*(t|g|m|k)?(i)?b\\b`, 'i');
export function parseSize(s?: string): number { const m = PSIZE.exec(s ?? ''); if (!m) return 0; const unit = `${(m[2] ?? '').toLowerCase()}${m[3] ? 'i' : ''}b`; return Math.round(sizeNumber(m[1]) * (UNITS[unit] ?? 1)); }
const resolutionOf = (s: string): string | undefined => (/\b(2160p?|4k|uhd)\b/i.test(s) ? '2160p' : /\b(\d{3,4})p\b/i.exec(s)?.[1]?.concat('p'));
/** One result as a release in the stream lists: labelled with the plugin's name; the headers it needs kept for the
 *  player (blank ones and a Range header dropped). */
export function pluginRelease(s: PluginStream, pluginName: string): TorrentResult & { languages?: string } {
  const magnet = /^magnet:/i.test(s.url);
  const hash = (s.infoHash && /^[a-f0-9]{40}$/i.test(s.infoHash) ? s.infoHash.toLowerCase() : '') || (magnet ? /btih:([a-f0-9]{40})/i.exec(s.url)?.[1]?.toLowerCase() ?? '' : '');
  const headers = s.headers ? Object.fromEntries(Object.entries(s.headers).filter(([k, v]) => k.trim() && v.trim() && k.trim().toLowerCase() !== 'range')) : {};
  const title = s.name ?? s.title;
  return { title, link: s.url, hash, size: parseSize(s.size), seeders: Math.max(0, s.seeders ?? 0), leechers: Math.max(0, s.peers ?? 0), downloads: 0, accuracy: 'high', provider: pluginName,
    resolution: resolutionOf(`${s.quality ?? ''} ${title}`), url: magnet ? undefined : s.url, ...(Object.keys(headers).length ? { headers } : {}), ...(s.language ? { languages: s.language } : {}) };
}

/* ---------- which sources are asked ---------- */
export type PluginScope = 'all' | 'addons' | 'plugins';
export const pluginScope = (): PluginScope => getSettings().pluginScope ?? 'all';
/** Whether a source is asked under the «Ask for streams from» setting. */
export const inScope = (p: Pick<ProviderEntry, 'format'>, scope: PluginScope): boolean => (scope === 'all' ? true : scope === 'plugins' ? p.format === 'plugin' : p.format !== 'plugin');
/** A plugin that may be asked: on, its repository on, not switched off by its manifest. */
export const pluginUsable = (p: ProviderEntry): boolean => p.format === 'plugin' && p.enabled && !p.repoOff && p.manifestEnabled !== false;

/* ---------- settings sheets ---------- */
export interface SettingsField { type: 'header' | 'info' | 'text' | 'select' | 'toggle'; key?: string; label: string; description?: string; placeholder?: string; isPassword?: boolean; options?: { label: string; value: string }[]; defaultValue?: string | boolean }
const FIELD_TYPES = new Set(['header', 'info', 'text', 'select', 'toggle']);
/** The layout a plugin's `onSettings()` gives: a missing type is «info», an unknown one left out; the fields that
 *  keep a value need a key. Null when the answer cannot be read. */
export function parseSettingsLayout(json: string): SettingsField[] | null {
  let raw: unknown; try { raw = JSON.parse(json); } catch { return null; }
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObj).flatMap((f): SettingsField[] => {
    const type = typeof f.type === 'string' ? f.type.toLowerCase() : 'info'; if (!FIELD_TYPES.has(type)) return [];
    const key = typeof f.key === 'string' && f.key ? f.key : undefined; if ((type === 'text' || type === 'select' || type === 'toggle') && !key) return [];
    const base: SettingsField = { type: type as SettingsField['type'], key, label: typeof f.label === 'string' ? f.label : '', description: optStr(f.description) };
    if (type === 'text') return [{ ...base, placeholder: optStr(f.placeholder), isPassword: f.isPassword === true }];
    if (type === 'select') return [{ ...base, options: Array.isArray(f.options) ? f.options.filter(isObj).map((o) => ({ label: String(o.label ?? ''), value: String(o.value ?? '') })) : [], defaultValue: f.defaultValue === undefined || f.defaultValue === null ? undefined : String(f.defaultValue) }];
    if (type === 'toggle') return [{ ...base, defaultValue: f.defaultValue === true }];
    return [base];
  });
}

/* ---------- hashes and the pinned copy ---------- */
export async function sha256Hex(s: string): Promise<string> { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join(''); }
/** What a downloaded script means for a plugin: its first copy, the pinned one again, or other bytes (to review). */
export const pinState = (old: Pick<ProviderEntry, 'sha256'> | undefined, sha: string): 'first' | 'same' | 'changed' => (!old?.sha256 ? 'first' : old.sha256 === sha ? 'same' : 'changed');

/* ---------- repositories ---------- */
export interface PluginRepo { url: string; name: string; version: string; description?: string; author?: string; enabled: boolean; lastUpdated: number; scraperCount: number; error?: string }
const RKEY = 'anime:pluginRepos';
let repoList: PluginRepo[] | null = null;
export async function pluginRepos(): Promise<PluginRepo[]> { repoList ??= (await db.getMeta<PluginRepo[]>(RKEY)) ?? []; return repoList; }
async function keepRepos(l: PluginRepo[]): Promise<void> { repoList = l; await db.setMeta(RKEY, l); }
const fileKey = (id: string) => `provider:${id}`; const pendingKey = (id: string) => `provider-pending:${id}`;

async function fetchManifest(url: string): Promise<PluginManifest> {
  const r = await request(url, { headers: { Accept: 'application/json' }, timeoutMs: PLUGIN_FETCH_MS });
  if (r.status < 200 || r.status >= 300) throw await siteFault(r, url, `HTTP ${r.status}`);
  if (!r.body.trim()) throw new Error('empty answer');
  let j: unknown; try { j = JSON.parse(r.body); } catch { throw await siteFault(r, url, 'not JSON'); }
  return parsePluginManifest(j);
}
async function fetchScript(u: string): Promise<string> {
  const r = await request(u, { timeoutMs: PLUGIN_FETCH_MS }); if (r.status < 200 || r.status >= 300) throw await siteFault(r, u, `HTTP ${r.status}`);
  if (r.body.length > PLUGIN_SCRIPT_CAP) throw new Error('too large'); return r.body;
}
/** An address pasted, read as a plugin repository when it is one (its manifest is returned), else null. */
export async function peekPluginRepo(raw: string): Promise<{ url: string; manifest: PluginManifest } | null> {
  let url: string; try { url = normalizePluginRepoUrl(raw); } catch { return null; }
  let r; try { r = await request(url, { headers: { Accept: 'application/json' }, timeoutMs: PLUGIN_FETCH_MS }); } catch { return null; }
  if (r.status < 200 || r.status >= 300) return null;
  let j: unknown; try { j = JSON.parse(r.body); } catch { return null; }
  if (!looksLikePluginManifest(j)) return null;
  return { url, manifest: parsePluginManifest(j) };
}
/** A plugin's record from its manifest entry (the user's switch kept; a manifest that turns it off wins through
 *  manifestEnabled, never by overwriting the switch — older records forced off that way are switched back on). */
function entryOf(repoUrl: string, s: PluginScraper, old?: ProviderEntry): ProviderEntry {
  return { id: pluginId(repoUrl, s.id), name: s.name, description: s.description, version: s.version, format: 'plugin', icon: s.logo ? logoOf(s.logo, repoUrl) : undefined,
    code: pluginScriptUrl(repoUrl, s.filename), repo: repoUrl, languages: s.contentLanguage, pluginTypes: s.supportedTypes.map((x) => x.toLowerCase()),
    hasSettings: s.hasSettings, manifestEnabled: s.enabled, enabled: old ? (old.manifestEnabled === false && s.enabled ? true : old.enabled) : true, ...(s.formats ? { formats: s.formats } : {}) };
}
/** A plugin's downloaded script applied: its first copy stored (trusted, once); the same bytes again change
 *  nothing; other bytes kept aside, the pinned copy still used, the plugin marked for review. */
async function applyScript(repoUrl: string, s: PluginScraper, old: ProviderEntry | undefined, code: string, repoOn: boolean): Promise<ProviderEntry> {
  const sha = await sha256Hex(code); const fresh = entryOf(repoUrl, s, old); const state = pinState(old, sha);
  if (state === 'first') { await db.putFile(fileKey(fresh.id), new Blob([code], { type: 'text/javascript' })); return { ...fresh, sha256: sha, repoOff: !repoOn }; }
  if (state === 'same') { await db.deleteFile(pendingKey(fresh.id)).catch(() => undefined); return { ...fresh, sha256: sha, repoOff: !repoOn }; }
  await db.putFile(pendingKey(fresh.id), new Blob([code], { type: 'text/javascript' }));
  const { enabled, manifestEnabled } = fresh;
  return { ...old!, enabled, manifestEnabled, repoOff: !repoOn, pending: { sha256: sha, version: s.version, entry: fresh } };
}
/** A repository added (after the user agreed): its manifest read, every plugin's script fetched and pinned. */
export async function installPluginRepo(rawUrl: string, given?: PluginManifest): Promise<ProviderEntry[]> {
  const url = normalizePluginRepoUrl(rawUrl);
  const repos = await pluginRepos(); if (repos.some((r) => r.url.toLowerCase() === url.toLowerCase())) throw new Error('already installed');
  const manifest = given ?? (await fetchManifest(url)); const token = platformToken();
  const got: ProviderEntry[] = [];
  for (const s of manifest.scrapers) {
    if (!platformAllows(s, token)) continue;
    try { got.push(await applyScript(url, s, undefined, await fetchScript(pluginScriptUrl(url, s.filename)), true)); } catch { /* that one dropped */ }
  }
  const cur = (await providers()).filter((p) => !got.some((g) => g.id === p.id));
  await saveProviders([...cur, ...got]);
  await keepRepos([...(await pluginRepos()), { url, name: manifest.name, version: manifest.version, description: manifest.description, author: manifest.author, enabled: true, lastUpdated: Date.now(), scraperCount: manifest.scrapers.length }]);
  return got;
}
const refreshing = new Map<string, Promise<number>>();
/** A repository read again: plugins added, changed (pinned, for review) or gone; a failure noted on it, the
 *  plugins kept as they were. */
export function refreshPluginRepo(url: string): Promise<number> {
  let p = refreshing.get(url);
  if (!p) { p = doRefresh(url).finally(() => refreshing.delete(url)); refreshing.set(url, p); }
  return p;
}
async function doRefresh(url: string): Promise<number> {
  const repo = (await pluginRepos()).find((r) => r.url === url); if (!repo) return 0;
  let manifest: PluginManifest;
  try { manifest = await fetchManifest(url); } catch (e) { await keepRepos((await pluginRepos()).map((r) => (r.url === url ? { ...r, error: String((e as Error).message ?? e).slice(0, 120), lastUpdated: Date.now() } : r))); return 0; }
  const cur = await providers(); const olds = cur.filter((p) => p.format === 'plugin' && p.repo === url); const token = platformToken();
  const next: ProviderEntry[] = [];
  for (const s of manifest.scrapers) {
    if (!platformAllows(s, token)) continue;
    const old = olds.find((p) => p.id === pluginId(url, s.id));
    try { next.push(await applyScript(url, s, old, await fetchScript(pluginScriptUrl(url, s.filename)), repo.enabled)); } catch { if (old) next.push(old); }
  }
  for (const o of olds) if (!next.some((n) => n.id === o.id)) { await db.deleteFile(fileKey(o.id)).catch(() => undefined); await db.deleteFile(pendingKey(o.id)).catch(() => undefined); }
  const list = (await providers()).flatMap((p) => (p.format === 'plugin' && p.repo === url ? next.filter((n) => n.id === p.id) : [p]));
  await saveProviders([...list, ...next.filter((n) => !list.some((x) => x.id === n.id))]);
  await keepRepos((await pluginRepos()).map((r) => (r.url === url ? { ...r, name: manifest.name, version: manifest.version, description: manifest.description, author: manifest.author, scraperCount: manifest.scrapers.length, lastUpdated: Date.now(), error: undefined } : r)));
  return next.length;
}
const triedShort = new Set<string>();
/** The repositories due a refresh (six hours since the last, or fewer plugins kept than the manifest lists —
 *  asked once a session for that), or all of them. */
export async function refreshDuePluginRepos(all = false): Promise<number> {
  const ps = await providers(); let n = 0;
  for (const r of await pluginRepos()) {
    const short = ps.filter((p) => p.format === 'plugin' && p.repo === r.url).length < r.scraperCount && !triedShort.has(r.url);
    if (all || r.lastUpdated <= 0 || Date.now() - r.lastUpdated >= PLUGIN_REFRESH_MS || short) { triedShort.add(r.url); n += await refreshPluginRepo(r.url).catch(() => 0); }
  }
  return n;
}
/** The script that came after the pinned one, accepted: it becomes the pinned copy. */
export async function acceptPluginUpdate(id: string): Promise<void> {
  const l = await providers(); const p = l.find((x) => x.id === id); if (!p?.pending) return;
  const b = await db.getFile(pendingKey(id)); if (!b) throw new Error('the update is gone');
  const code = await b.text(); if ((await sha256Hex(code)) !== p.pending.sha256) throw new Error('the update changed');
  await db.putFile(fileKey(id), new Blob([code], { type: 'text/javascript' })); await db.deleteFile(pendingKey(id)).catch(() => undefined);
  const { enabled, manifestEnabled, repoOff } = p;
  await saveProviders(l.map((x) => (x.id === id ? { ...x, ...p.pending!.entry, enabled, manifestEnabled, repoOff, sha256: p.pending!.sha256, pending: undefined } : x)));
}
/** A repository removed with its plugins, their scripts, settings and health. */
export async function removePluginRepo(url: string): Promise<void> {
  const l = await providers(); const gone = l.filter((p) => p.format === 'plugin' && p.repo === url);
  for (const p of gone) { await db.deleteFile(fileKey(p.id)).catch(() => undefined); await db.deleteFile(pendingKey(p.id)).catch(() => undefined); forgetHealth(p.id); }
  await saveProviders(l.filter((p) => !gone.includes(p)));
  const st = { ...getSettings().addonSettings }; let changed = false; for (const p of gone) if (st[p.id]) { delete st[p.id]; changed = true; } if (changed) updateSettings({ addonSettings: st });
  await keepRepos((await pluginRepos()).filter((r) => r.url !== url));
}
export async function setPluginRepoEnabled(url: string, on: boolean): Promise<void> {
  await keepRepos((await pluginRepos()).map((r) => (r.url === url ? { ...r, enabled: on } : r)));
  await saveProviders((await providers()).map((p) => (p.format === 'plugin' && p.repo === url ? { ...p, repoOff: !on } : p)));
}

/* ---------- running ---------- */
async function scriptOf(p: ProviderEntry): Promise<string> {
  const b = await db.getFile(fileKey(p.id)); if (!b) throw new Error('not installed');
  const code = await b.text(); if (p.sha256 && (await sha256Hex(code)) !== p.sha256) throw new Error('the kept script does not match its pin');
  return code;
}
const callBase = (p: ProviderEntry, code: string) => ({ scraperId: scraperIdOf(p), code, settings: getSettings().addonSettings[p.id] ?? {}, tmdbKey: getSettings().pluginTmdbKey?.trim() || undefined });
export type PluginRun = { results: (TorrentResult & { languages?: string })[]; error?: string; skip?: string; quiet?: boolean };
/** One plugin asked for a title: its results, or why there are none (a failure noted in its health). */
export async function runPlugin(p: ProviderEntry, t: PluginTitle): Promise<PluginRun> {
  const a = pluginArgs(p, t); if ('skip' in a) return { results: [], skip: a.skip, quiet: a.quiet };
  let code: string; try { code = await scriptOf(p); } catch (e) { const why = String((e as Error).message ?? e); noteHealth(p.id, why); return { results: [], error: why }; }
  const r = await callPlugin({ ...callBase(p, code), fn: 'getStreams', args: a.args });
  if (!r.ok) { noteHealth(p.id, r.reason); return { results: [], error: r.reason }; }
  const list = parsePluginStreams(r.json); if (!list) { noteHealth(p.id, 'malformed output'); return { results: [], error: 'malformed output' }; }
  noteHealth(p.id);
  return { results: list.map((s) => pluginRelease(s, p.name)) };
}
/** Every usable plugin asked for a film or an episode (none under «installed add-ons only»); `onSkip` told when
 *  the title cannot be asked at all (it has no TMDB id). */
export async function pluginReleases(t: PluginTitle, onSkip?: (why: string) => void): Promise<(TorrentResult & { languages?: string })[]> {
  if (pluginScope() === 'addons') return [];
  void refreshDuePluginRepos().catch(() => undefined);
  const ps = (await providers()).filter(pluginUsable); if (!ps.length) return [];
  const runs = await Promise.all(ps.map((p) => runPlugin(p, t)));
  const skip = runs.find((r) => r.skip && !r.quiet); if (skip && runs.every((r) => r.skip)) onSkip?.(skip.skip!);
  const seen = new Set<string>(); const out: (TorrentResult & { languages?: string })[] = [];
  for (const r of runs) for (const x of r.results) { const k = x.hash || x.url || x.link; if (seen.has(k)) continue; seen.add(k); out.push(x); }
  return out;
}
/** A plugin's settings layout (its `onSettings()`), or null when it cannot be had (the sheet then does not open). */
export async function pluginSettingsLayout(p: ProviderEntry): Promise<SettingsField[] | null> {
  let code: string; try { code = await scriptOf(p); } catch { return null; }
  const r = await callPlugin({ ...callBase(p, code), fn: 'onSettings', args: [] });
  return r.ok ? parseSettingsLayout(r.json) : null;
}
