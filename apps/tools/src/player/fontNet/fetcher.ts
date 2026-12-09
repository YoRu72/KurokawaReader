// One family from one source: its search page → the result whose name is the family → the font page → the file, all
// through the injectable `Net` (tests answer it with a local stub server). Only the font's name is sent. Every hop is
// on the source's own hosts: a redirect elsewhere is refused before it is followed. A check page («prove you are a
// person») ends the attempt at once — nothing is retried, no header changed. The file is verified: its first bytes
// (TrueType, OpenType, a collection; WOFF/WOFF2 are 'unsupported', not converted), its size, then its own name table
// must say the family asked for. A zip is opened in place (src/ipa/zip.ts: stored and deflated entries through the
// browser's DecompressionStream): only font files inside are read; a path that climbs out (`..`, absolute) rejects
// the whole archive; archives inside are never opened.
import type { Licence, SourceDef } from './source';
import { normFamily } from './normalise';

/** The network as the fetcher sees it. `location` / `url`: a redirect handed back unfollowed, or the address that
 *  answered (both are checked against the allow-list). `max`: the body read at most this far. */
export interface Net {
  text(url: string): Promise<{ status: number; body: string; url?: string; location?: string }>;
  bytes(url: string, max?: number): Promise<{ status: number; bytes: Uint8Array; url?: string; location?: string }>;
}
export type FetchResult = 'saved' | 'notFound' | 'challenge' | 'wrongFont' | 'tooBig' | 'offline' | 'failed' | 'unsupported' | 'refused' | 'skippedLicence';
export interface FetchFile { name: string; bytes: Uint8Array }
/** `url`: for a check, the source's page that showed it (the search or the font page — never a file's address). */
export interface FetchOutcome { result: FetchResult; files?: FetchFile[]; licence?: Licence; host?: string; why?: string; url?: string }
export interface FetchOpts {
  familyNames(b: Uint8Array): string[];
  /** Per file (and per archive download). */
  maxBytes: number;
  /** Another origin for the source (a test's stub server): its host joins the allow-list. */
  origin?: string;
  /** 'trial' and 'commercial' fonts left alone. */
  skipRestricted?: boolean;
}

/** A page that is a bot check, not the site's own page. */
export const isChallenge = (status: number, body: string): boolean => status === 403 || status === 429 || status === 503 || /captcha-delivery|challenge-platform|cf-chl|cf_chl|Just a moment\.\.\.|Attention Required!|Checking your browser|hcaptcha\.com\/captcha|recaptcha\/api2\/bframe|ddos-guard/i.test(body);
const tag = (b: Uint8Array): string => (b.length >= 4 ? String.fromCharCode(b[0], b[1], b[2], b[3]) : '');
/** What a file is by its first bytes. */
export function fileKind(b: Uint8Array): 'ttf' | 'otf' | 'ttc' | 'woff' | 'zip' | null {
  if (b.length < 12) return null; const t = tag(b);
  if ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || t === 'true') return 'ttf';
  if (t === 'OTTO') return 'otf'; if (t === 'ttcf') return 'ttc'; if (t === 'wOFF' || t === 'wOF2') return 'woff';
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) return 'zip';
  return null;
}
const OFFLINE = /offline|network|unreach|timeout|resolve|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|Failed to fetch/i;
const FONT_NAME = /\.(ttf|otf|ttc|otc)$/i; const WOFF_NAME = /\.woff2?$/i;
const NESTED = /\.(zip|rar|7z|tar|gz|tgz|xz|bz2|cab|z\d\d|\d{3})$/i;
const MAX_ENTRIES = 400; const MAX_FONTS = 16;

type Hop<T> = { ok: true; r: T & { status: number }; url: string } | { ok: false; out: FetchOutcome };
/** One GET, redirects followed by hand (at most 5), each hop's host checked before it is asked. */
async function get<T extends { status: number; url?: string; location?: string }>(first: string, allowed: Set<string>, ask: (u: string) => Promise<T>): Promise<Hop<T>> {
  let url = first;
  for (let hop = 0; hop < 6; hop++) {
    let host = ''; try { host = new URL(url).host.toLowerCase(); } catch { return { ok: false, out: { result: 'failed', why: 'address' } }; }
    if (!allowed.has(host)) return { ok: false, out: { result: 'refused', host, why: 'host' } };
    let r: T;
    try { r = await ask(url); } catch (e) { const m = String((e as Error)?.message ?? e); return { ok: false, out: { result: OFFLINE.test(m) ? 'offline' : 'failed', why: m.slice(0, 200) } }; }
    if (r.url) { let h2 = ''; try { h2 = new URL(r.url).host.toLowerCase(); } catch { /* none */ } if (h2 && !allowed.has(h2)) return { ok: false, out: { result: 'refused', host: h2, why: 'redirect' } }; }
    if (r.status >= 300 && r.status < 400 && r.location) { try { url = new URL(r.location, url).href; } catch { return { ok: false, out: { result: 'failed', why: 'redirect' } }; } continue; }
    return { ok: true, r, url: r.url || url };
  }
  return { ok: false, out: { result: 'failed', why: 'redirects' } };
}

/** The verified files of one download (a font, or the fonts in a zip) for `family`. */
export async function verifyDownload(bytes: Uint8Array, fileUrl: string, family: string, o: Pick<FetchOpts, 'familyNames' | 'maxBytes'>): Promise<FetchOutcome> {
  const want = normFamily(family); const matches = (b: Uint8Array) => o.familyNames(b).some((n) => normFamily(n) === want);
  if (bytes.length > o.maxBytes) return { result: 'tooBig' };
  const kind = fileKind(bytes);
  if (kind === 'woff') return { result: 'unsupported', why: 'woff' };
  if (kind === 'ttf' || kind === 'otf' || kind === 'ttc') {
    if (!matches(bytes)) return { result: 'wrongFont' };
    const base = decodeURIComponent(fileUrl.split(/[?#]/)[0].split('/').pop() ?? '').replace(/[^\w.-]+/g, '_') || 'font';
    return { result: 'saved', files: [{ name: /\.(ttf|otf|ttc|otc)$/i.test(base) ? base : `${base}.${kind}`, bytes }] };
  }
  if (kind !== 'zip') return { result: isChallenge(200, new TextDecoder().decode(bytes.subarray(0, 4096))) ? 'challenge' : 'wrongFont', why: 'notFont' };
  // (A zip: its list read, every name checked before anything is taken.)
  const Z = await import('../../ipa/zip'); const blob = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  let entries: Awaited<ReturnType<typeof Z.zipEntries>>; try { entries = await Z.zipEntries(blob); } catch { return { result: 'failed', why: 'archive' }; }
  if (entries.length > MAX_ENTRIES) return { result: 'failed', why: 'archive' };
  for (const e of entries) { const n = e.name.replace(/\\/g, '/'); if (n.startsWith('/') || /^[a-z]:/i.test(n) || n.split('/').includes('..') || n.includes('\0')) return { result: 'failed', why: 'archivePath' }; }
  const files: FetchFile[] = []; let big = false, woff = false, other = false;
  for (const e of entries) {
    if (e.name.endsWith('/') || NESTED.test(e.name)) continue;
    if (WOFF_NAME.test(e.name)) { woff = true; continue; }
    if (!FONT_NAME.test(e.name)) continue;
    if (e.usize > o.maxBytes) { big = true; continue; }
    let b: Uint8Array; try { b = await Z.zipRead(blob, e, o.maxBytes + 1); } catch { continue; }
    if (b.length > o.maxBytes) { big = true; continue; }
    const k = fileKind(b); if (k !== 'ttf' && k !== 'otf' && k !== 'ttc') continue;
    if (!matches(b)) { other = true; continue; }
    files.push({ name: (e.name.split('/').pop() ?? 'font.ttf').replace(/[^\w.-]+/g, '_'), bytes: b }); if (files.length >= MAX_FONTS) break;
  }
  if (files.length) return { result: 'saved', files };
  return { result: other ? 'wrongFont' : big ? 'tooBig' : woff ? 'unsupported' : 'notFound', why: 'archive' };
}

/** The whole walk of one source for one family. */
export async function fetchFrom(def: SourceDef, family: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
  const origin = o.origin ?? def.origin;
  const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(origin).host.toLowerCase()); } catch { return { result: 'failed' }; }
  const host = new URL(origin).host.toLowerCase();
  const text = (u: string) => net.text(u); const bytes = (u: string) => net.bytes(u, o.maxBytes + 1);
  // 1. the search page(s)
  let page: string | null = null;
  for (let n = 1; n <= Math.max(1, def.pages ?? 1) && !page; n++) {
    const s = await get(new URL(def.search(family, n), origin).href, allowed, text); if (!s.ok) return { ...s.out, host: s.out.host ?? host };
    if (isChallenge(s.r.status, s.r.body)) return { result: 'challenge', host, url: s.url };
    if (s.r.status === 404) break;
    if (s.r.status !== 200 || !/<html|<a\b/i.test(s.r.body)) return { result: 'failed', host, why: `search ${s.r.status}` };
    page = def.pickResult(s.r.body, family, s.url);
  }
  if (!page) return { result: 'notFound', host };
  // 2. the font page: its licence, its file
  const f = await get(page, allowed, text); if (!f.ok) return { ...f.out, host: f.out.host ?? host };
  if (isChallenge(f.r.status, f.r.body)) return { result: 'challenge', host, url: f.url };
  if (f.r.status !== 200) return { result: 'failed', host, why: `page ${f.r.status}` };
  const licence: Licence = def.licence?.(f.r.body) ?? 'unknown';
  if (o.skipRestricted && (licence === 'trial' || licence === 'commercial')) return { result: 'skippedLicence', licence, host };
  const file = def.pickFile(f.r.body, f.url); if (!file) return { result: 'notFound', licence, host };
  // 3. the file, verified
  const b = await get(file, allowed, bytes); if (!b.ok) return { ...b.out, licence, host: b.out.host ?? host };
  if (isChallenge(b.r.status, b.r.status === 200 ? '' : new TextDecoder().decode(b.r.bytes.subarray(0, 4096)))) return { result: 'challenge', host, url: f.url };
  if (b.r.status !== 200) return { result: 'failed', licence, host, why: `file ${b.r.status}` };
  const v = await verifyDownload(b.r.bytes, b.url, family, o);
  return { ...v, licence, host, ...(v.result === 'challenge' ? { url: f.url } : {}) };
}
