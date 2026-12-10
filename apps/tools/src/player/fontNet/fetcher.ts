// One family from one source: its search page → the result whose name is the family → the font page → the file, all
// through the injectable `Net` (tests answer it with a local stub server). Only the font's name is sent. Every hop is
// on the source's own hosts: a redirect elsewhere is refused before it is followed. A check page («prove you are a
// person») ends the attempt at once — nothing is retried, no header changed. The file is verified: its first bytes
// (TrueType, OpenType, a collection; WOFF/WOFF2 are 'unsupported', not converted), its size, then its own name table
// must say the family asked for. A zip is opened in place (src/ipa/zip.ts: stored and deflated entries through the
// browser's DecompressionStream): only font files inside are read; a path that climbs out (`..`, absolute) rejects
// the whole archive; archives inside are never opened.
import type { CatalogueSourceDef, IndexSourceDef, Licence, PageSourceDef, SourceDef } from './source';
import { isBlocked, normFamily } from './normalise';
import { asFamily, faceStyle, libassNames } from '../fontSet';

/** The network as the fetcher sees it. `location` / `url`: a redirect handed back unfollowed, or the address that
 *  answered (both are checked against the allow-list). `max`: the body read at most this far. */
export interface Net {
  text(url: string): Promise<{ status: number; body: string; url?: string; location?: string }>;
  bytes(url: string, max?: number): Promise<{ status: number; bytes: Uint8Array; url?: string; location?: string }>;
}
export type FetchResult = 'saved' | 'notFound' | 'challenge' | 'wrongFont' | 'tooBig' | 'offline' | 'failed' | 'unsupported' | 'refused' | 'skippedLicence';
export interface FetchFile { name: string; bytes: Uint8Array }
/** `url`: for a check, the source's page that showed it (the search or the font page — never a file's address);
 *  `file`: for a check met at the file, the file's own address (the computer's check window may be sent there by the
 *  user's «yes»). */
export interface FetchOutcome { result: FetchResult; files?: FetchFile[]; licence?: Licence; host?: string; why?: string; url?: string; file?: string }
export interface FetchOpts {
  familyNames(b: Uint8Array): string[];
  /** Per file (and per archive download). */
  maxBytes: number;
  /** Another origin for the source (a test's stub server): its host joins the allow-list. */
  origin?: string;
  /** 'trial' and 'commercial' fonts left alone. */
  skipRestricted?: boolean;
  /** (Catalogues) The subsets the subtitle's text needs ('latin' always added); unset: not known. */
  subsets?: string[];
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
  const v = await verifyRaw(bytes, fileUrl, family, o);
  return v.files ? { ...v, files: forLibass(v.files, family) } : v;
}
/** One download's verified files as libass will find them: those whose own names (family, full, PostScript — what it
 *  matches a face by) include the name asked, as they are (one per weight and slant); the others left out. When none does — «Foo Thin» for «Foo»
 *  — copies renamed to that name with their weight and slant kept (fontSet.ts), one per weight and slant (the plainest
 *  name first), so two faces never claim one place. */
export function forLibass(files: FetchFile[], family: string): FetchFile[] {
  const want = family.trim().toLowerCase(); const named = files.map((f) => ({ f, names: libassNames(f.bytes) }));
  const exact = named.filter((x) => x.names.some((n) => n.toLowerCase() === want));
  // (Those as they are, one per weight and slant: an archive holding each face twice — OpenType and TrueType — gives it once.)
  if (exact.length) { const seen = new Set<string>(); return exact.map((x) => x.f).filter((f) => { const st = faceStyle(f.bytes); const k = `${st.weight}/${st.italic}`; if (seen.has(k)) return false; seen.add(k); return true; }); }
  const out: FetchFile[] = []; const taken = new Set<string>();
  for (const { f } of named.sort((a, b) => (a.names[0]?.length ?? 999) - (b.names[0]?.length ?? 999))) {
    const k = fileKind(f.bytes); if (k !== 'ttf' && k !== 'otf') { out.push(f); continue; }
    const st = faceStyle(f.bytes); const key = `${st.weight}/${st.italic}`; if (taken.has(key)) continue;
    const b = asFamily(f.bytes, family.trim()); if (!b) continue; taken.add(key); out.push({ name: f.name, bytes: b });
  }
  return out;
}
async function verifyRaw(bytes: Uint8Array, fileUrl: string, family: string, o: Pick<FetchOpts, 'familyNames' | 'maxBytes'>): Promise<FetchOutcome> {
  const want = normFamily(family); if (isBlocked(family)) return { result: 'notFound' };
  const matches = (b: Uint8Array) => { const ns = o.familyNames(b); return ns.some((n) => normFamily(n) === want) && !ns.some(isBlocked); };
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
  if (isBlocked(family)) return { result: 'notFound' };
  return def.kind === 'catalogue' ? fetchCatalogue(def, family, net, o) : def.kind === 'index' ? fetchIndex(def, family, net, o) : fetchPages(def, family, net, o);
}
async function fetchPages(def: PageSourceDef, family: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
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
  if (isChallenge(b.r.status, b.r.status === 200 ? '' : new TextDecoder().decode(b.r.bytes.subarray(0, 4096)))) return { result: 'challenge', host, url: f.url, file };
  if (b.r.status !== 200) return { result: 'failed', licence, host, why: `file ${b.r.status}` };
  const v = await verifyDownload(b.r.bytes, b.url, family, o);
  return { ...v, licence, host, ...(v.result === 'challenge' ? { url: f.url, file } : {}) };
}

/* ---------- an open catalogue (JSON index) ---------- */
/** At most this many files, and this many bytes, from a catalogue for one family. */
export const CAT_FILES = 12; export const CAT_BYTES = 40 << 20;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const json = (body: string): unknown => { try { return JSON.parse(body); } catch { return undefined; } };
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []);

/** The files to take from an entry's `variants` (weight → style → subset → url → format): weights 400 and 700 when
 *  there (else the one nearest 400), styles normal and italic when there, the subsets needed (else the entry's default
 *  one) with latin — TrueType addresses only, in that order. */
export function pickCatalogueFiles(entry: unknown, need?: string[]): { weight: number; style: string; subset: string; url: string }[] {
  if (!isObj(entry) || !isObj(entry.variants)) return [];
  const v = entry.variants;
  const weights = Object.keys(v).map(Number).filter((w) => Number.isFinite(w) && isObj(v[String(w)]));
  if (!weights.length) return [];
  let ws = [400, 700].filter((w) => weights.includes(w));
  if (!ws.length) ws = [[...weights].sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400) || a - b)[0]];
  const def = typeof entry.defSubset === 'string' ? entry.defSubset : '';
  const want = [...new Set([...(need?.length ? need : def ? [def] : []), 'latin'])];
  const out: { weight: number; style: string; subset: string; url: string }[] = [];
  for (const w of ws) {
    const byStyle = v[String(w)] as Obj;
    for (const style of ['normal', 'italic']) {
      const bySub = byStyle[style]; if (!isObj(bySub)) continue;
      let subs = want.filter((s) => isObj(bySub[s]));
      // (None of the subsets needed: the entry's default one, so the family is still there.)
      if (!subs.length && def && isObj(bySub[def])) subs = [def];
      for (const sub of subs) { const u = (bySub[sub] as Obj).url; const ttf = isObj(u) ? u.ttf : undefined; if (typeof ttf === 'string' && ttf) out.push({ weight: w, style, subset: sub, url: ttf }); }
    }
  }
  return out;
}

/** One family from a catalogue: its list (an exact family only, once normalised), its entry, then its TrueType files,
 *  each on the source's own hosts and verified as every download is. Tolerant: a field missing or of another shape is
 *  «not found», never a throw. A busy or refusing answer ends the attempt (no check page: it is an index, not a site). */
async function fetchCatalogue(def: CatalogueSourceDef, family: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
  const origin = o.origin ?? def.origin;
  const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(origin).host.toLowerCase()); } catch { return { result: 'failed' }; }
  const host = new URL(origin).host.toLowerCase(); const want = normFamily(family); if (!want) return { result: 'notFound', host };
  const text = (u: string) => net.text(u);
  // 1. the list
  const l = await get(new URL(def.list(family), origin).href, allowed, text); if (!l.ok) return { ...l.out, host: l.out.host ?? host };
  if (l.r.status === 404) return { result: 'notFound', host };
  if (l.r.status !== 200) return { result: 'failed', host, why: `list ${l.r.status}` };
  const list = json(l.r.body); if (!Array.isArray(list)) return { result: 'notFound', host, why: 'list' };
  const hit = list.find((x): x is Obj => isObj(x) && typeof x.family === 'string' && typeof x.id === 'string' && !!x.id && normFamily(x.family) === want);
  if (!hit) return { result: 'notFound', host };
  const licence = def.licenceOf(hit.type);
  if (o.skipRestricted && (licence === 'trial' || licence === 'commercial')) return { result: 'skippedLicence', licence, host };
  // 2. the entry
  const e = await get(new URL(def.one(hit.id as string), origin).href, allowed, text); if (!e.ok) return { ...e.out, licence, host: e.out.host ?? host };
  if (e.r.status === 404) return { result: 'notFound', licence, host };
  if (e.r.status !== 200) return { result: 'failed', licence, host, why: `entry ${e.r.status}` };
  const entry = json(e.r.body); if (!isObj(entry) || (typeof entry.family === 'string' && normFamily(entry.family) !== want)) return { result: 'notFound', licence, host, why: 'entry' };
  const picks = pickCatalogueFiles(entry, o.subsets ? [...strs(o.subsets)] : undefined);
  if (!picks.length) return { result: 'notFound', licence, host, why: 'files' };
  // 3. the files: each verified; at the cap (files or bytes) the walk stops with what was verified
  const files: FetchFile[] = []; let bytesIn = 0; const seen = new Set<FetchResult>();
  for (const p of picks) {
    if (files.length >= CAT_FILES) break;
    const room = Math.min(o.maxBytes, CAT_BYTES - bytesIn); if (room <= 0) break;
    const b = await get(p.url, allowed, (u: string) => net.bytes(u, room + 1));
    if (!b.ok) { if (b.out.result === 'offline') return { ...b.out, licence, host }; seen.add(b.out.result); continue; }
    if (b.r.status !== 200) { seen.add('failed'); continue; }
    if (b.r.bytes.length > room) { if (room < o.maxBytes) break; seen.add('tooBig'); continue; }
    if (fileKind(b.r.bytes) !== 'ttf' && fileKind(b.r.bytes) !== 'otf') { seen.add(fileKind(b.r.bytes) === 'woff' ? 'unsupported' : 'wrongFont'); continue; }
    const v = await verifyDownload(b.r.bytes, b.url, family, o);
    if (v.result !== 'saved' || !v.files?.length) { seen.add(v.result); continue; }
    const id = String(hit.id).replace(/[^\w.-]+/g, '_');
    files.push({ name: `${id}-${p.subset.replace(/[^\w-]+/g, '_')}-${p.weight}-${p.style}.ttf`, bytes: v.files[0].bytes }); bytesIn += b.r.bytes.length;
  }
  if (files.length) return { result: 'saved', files, licence, host };
  const order: FetchResult[] = ['refused', 'wrongFont', 'tooBig', 'unsupported', 'failed'];
  return { result: order.find((r) => seen.has(r)) ?? 'notFound', licence, host };
}

/* ---------- a site's own index, step by step ---------- */
const WEIGHT_WORD = /thin|hairline|light|black|heavy|ultra|extra/i;
/** A variable font whose default face is far from a regular weight (a Thin or a Black default): libass draws that
 *  default face only, so a plain line would come out hairline or heavy — left for the next source. */
function farDefault(b: Uint8Array): boolean {
  if (b.length < 12) return false; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const n = dv.getUint16(4); let fvar = false, w = 400;
  for (let i = 0; i < n && 12 + i * 16 + 16 <= b.length; i++) { const r = 12 + i * 16; const tag = String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]); if (tag === 'fvar') fvar = true; if (tag === 'OS/2') { const o = dv.getUint32(r + 8); if (o + 6 <= b.length) w = dv.getUint16(o + 4); } }
  return fvar && (w < 300 || w > 700);
}
/** One family from an index source: its steps (each answer read by the definition: another address, the files, or
 *  nothing), then each file — a font or an archive, whole — on the source's own hosts, verified as every download is.
 *  At most CAT_FILES fonts and CAT_BYTES in all. A refusing or busy answer ends the attempt (no check page is opened
 *  for an index); a field of another shape is the definition's «nothing», never a throw. */
async function fetchIndex(def: IndexSourceDef, family: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
  const origin = o.origin ?? def.origin;
  const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(origin).host.toLowerCase()); } catch { return { result: 'failed' }; }
  const host = new URL(origin).host.toLowerCase(); if (!normFamily(family)) return { result: 'notFound', host };
  const text = (u: string) => net.text(u);
  // 1. the steps
  const at = def.first(family); if (at === null) return { result: 'notFound', host };
  let url = ''; try { url = new URL(at, origin).href; } catch { return { result: 'failed', host, why: 'address' }; }
  let pick: { files: string[]; licence: Licence } | null = null;
  for (let n = 0; n < Math.max(1, def.steps ?? 3) && !pick; n++) {
    const a = await get(url, allowed, text); if (!a.ok) return { ...a.out, host: a.out.host ?? host };
    if (a.r.status !== 200 && a.r.status !== 404) return { result: 'failed', host, why: `index ${a.r.status}` };
    let s: ReturnType<IndexSourceDef['step']>; try { s = def.step({ status: a.r.status, body: a.r.body }, family, n, a.url); } catch { s = null; }
    if (!s) return { result: 'notFound', host };
    try {
      if ('next' in s) { url = new URL(s.next, a.url).href; continue; }
      pick = { files: s.files.map((f) => new URL(f, a.url).href), licence: s.licence };
    } catch { return { result: 'notFound', host, why: 'address' }; }
  }
  if (!pick?.files.length) return { result: 'notFound', host };
  const licence = pick.licence;
  if (o.skipRestricted && (licence === 'trial' || licence === 'commercial')) return { result: 'skippedLicence', licence, host };
  // 2. the files: each verified; at the cap (files or bytes) the walk stops with what was verified
  const files: FetchFile[] = []; let bytesIn = 0; const seen = new Set<FetchResult>(); const names = new Set<string>();
  for (const f of [...new Set(pick.files)]) {
    if (files.length >= CAT_FILES) break;
    const room = Math.min(o.maxBytes, CAT_BYTES - bytesIn); if (room <= 0) break;
    const b = await get(f, allowed, (u: string) => net.bytes(u, room + 1));
    if (!b.ok) { if (b.out.result === 'offline') return { ...b.out, licence, host }; seen.add(b.out.result); continue; }
    if (b.r.status !== 200) { seen.add('failed'); continue; }
    if (b.r.bytes.length > room) { if (room < o.maxBytes) break; seen.add('tooBig'); continue; }
    const v = await verifyDownload(b.r.bytes, b.url, family, o);
    if (v.result !== 'saved' || !v.files?.length) { seen.add(v.result); continue; }
    const keep = WEIGHT_WORD.test(family) ? v.files : v.files.filter((x) => !farDefault(x.bytes)); if (!keep.length) { seen.add('wrongFont'); continue; }
    for (const x of keep) { if (files.length >= CAT_FILES) break; let nm = x.name; for (let i = 2; names.has(nm.toLowerCase()); i++) nm = x.name.replace(/(\.\w+)?$/, `-${i}$1`); names.add(nm.toLowerCase()); files.push({ name: nm, bytes: x.bytes }); }
    bytesIn += b.r.bytes.length;
  }
  if (files.length) return { result: 'saved', files, licence, host };
  const order: FetchResult[] = ['refused', 'wrongFont', 'tooBig', 'unsupported', 'failed'];
  return { result: order.find((r) => seen.has(r)) ?? 'notFound', licence, host };
}
