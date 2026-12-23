// One family from one source: its search page → the result whose name is the family → the font page → the file, all
// through the injectable `Net` (tests answer it with a local stub server). Only the font's name is sent. Every hop is
// on the source's own hosts: a redirect elsewhere is refused before it is followed. A check page («prove you are a
// person») ends the attempt at once — nothing is retried, no header changed. The file is verified: its first bytes
// (TrueType, OpenType, a collection; a web font — WOFF, WOFF2 — turned back into the plain file it was made from,
// webfont.ts), its size, then its own name table
// must say the family asked for. A zip is opened in place (zip.ts: stored and deflated entries through the
// browser's DecompressionStream): only font files inside are read; a path that climbs out (`..`, absolute) rejects
// the whole archive; archives inside are never opened.
import type { CatalogueSourceDef, IndexSourceDef, IndexStep, PageSourceDef, SourceDef } from './source';
import { isBlocked, normFamily, weightOf } from './normalise';
import { aliasesOf, namesOf } from './aliases';
import { askNames, isMatch, letterWeight, matchScore, STRONG, WEAK } from './match';
import { asFamily, faceStyle, libassNames } from './fontSet';

/** The network as the fetcher sees it. `location` / `url`: a redirect handed back unfollowed, or the address that
 *  answered (both are checked against the allow-list). `max`: the body read at most this far. */
export interface Net {
  text(url: string): Promise<{ status: number; body: string; url?: string; location?: string; headers?: Record<string, string> }>;
  bytes(url: string, max?: number, part?: Part): Promise<{ status: number; bytes: Uint8Array; url?: string; location?: string; headers?: Record<string, string>; /** The whole file's size, when the answer says it. */ total?: number }>;
}
/** One piece of a file (its first and last byte), asked for only when the whole one broke off (steady.ts). */
export interface Part { from: number; to: number }
export type FetchResult = 'saved' | 'notFound' | 'challenge' | 'wrongFont' | 'tooBig' | 'offline' | 'failed' | 'unsupported' | 'refused';
export interface FetchFile { name: string; bytes: Uint8Array }
/** `url`: for a check, the source's page that showed it (the search or the font page — never a file's address);
 *  `file`: for a check met at the file, the file's own address (the computer's check window may be sent there by the
 *  user's «yes»). */
export interface FetchOutcome { result: FetchResult; files?: FetchFile[]; host?: string; why?: string; url?: string; file?: string;
  /** Fonts of `others` found in the same archive: kept for those families too. */
  extra?: { family: string; files: FetchFile[] }[] }
export interface FetchOpts {
  familyNames(b: Uint8Array): string[];
  /** Per file (and per archive download). */
  maxBytes: number;
  /** Other names the same family goes by (aliases.ts): a file named so is the font asked too. */
  also?: string[];
  /** Another origin for the source (a test's stub server): its host joins the allow-list. */
  origin?: string;
  /** (Catalogues) The subsets the subtitle's text needs ('latin' always added); unset: not known. */
  subsets?: string[];
  /** The other families the same subtitle still misses: an archive holding them too gives them at once. */
  others?: () => string[];
  /** Files the user refused for this family («not this one»): passed over as another font is. */
  refuse?: ((b: Uint8Array) => boolean) | null;
}
type VerifyOpts = Pick<FetchOpts, 'familyNames' | 'maxBytes' | 'subsets' | 'others' | 'also' | 'refuse'>;

/** An app's own reading of an answer (a table of the checks there are), in place of the words below. */
export type Judge = (a: { status: number; body: string; headers?: Record<string, string>; asked: 'page' | 'data' | 'picture' }) => boolean;
let judge: Judge | null = null;
export const setJudge = (j: Judge | null): void => { judge = j; };
/** A page that is a bot check, not the site's own page. (A plain 429 or 503 is a busy site, not a check: the user would
 *  open it and find nothing to pass.) */
export function isChallenge(status: number, body: string, headers?: Record<string, string>, asked: 'page' | 'data' | 'picture' = 'page'): boolean {
  if (judge) return judge({ status, body, headers, asked });
  return status === 403 || ((status === 429 || status === 503) && /challenges\.cloudflare\.com|captcha/i.test(body)) || /captcha-delivery|challenge-platform\/(?!scripts\/jsd\/)|cf-chl|cf_chl|Just a moment\.\.\.|Attention Required!|Checking your browser|hcaptcha\.com\/captcha|recaptcha\/api2\/bframe|ddos-guard/i.test(body);
}
/** As much of a file's bytes as tells whether it is a page. */
const PEEK = 65536;
/** `%XX` decoded where it can be; a bare «%» left as it is (decodeURIComponent throws on «100%.ttf»). */
const safeDecode = (s: string): string => { try { return decodeURIComponent(s); } catch { return s.replace(/(%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } }); } };
const tag = (b: Uint8Array): string => (b.length >= 4 ? String.fromCharCode(b[0], b[1], b[2], b[3]) : '');
/** What a file is by its first bytes. */
export function fileKind(b: Uint8Array): 'ttf' | 'otf' | 'ttc' | 'woff' | 'zip' | null {
  if (b.length < 12) return null; const t = tag(b);
  if ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || t === 'true') return 'ttf';
  if (t === 'OTTO') return 'otf'; if (t === 'ttcf') return 'ttc'; if (t === 'wOFF' || t === 'wOF2') return 'woff';
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) return 'zip';
  return null;
}
export const OFFLINE = /offline|network|unreach|timeout|resolve|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|Failed to fetch/i;
const FONT_NAME = /\.(ttf|otf|ttc|otc)$/i; const WOFF_NAME = /\.woff2?$/i;
const NESTED = /\.(zip|rar|7z|tar|gz|tgz|xz|bz2|cab|z\d\d|\d{3})$/i;
/** An Arabic font of the nineties (oldArabic.ts) is no larger than this. */
const OLD_MAX = 4 << 20;
const MAX_ENTRIES = 4000; const MAX_FONTS = 16;
/** Unpacked bytes read from one archive at most. */
const MAX_UNPACKED = 512 << 20;

export type Hop<T> = { ok: true; r: T & { status: number }; url: string } | { ok: false; out: FetchOutcome };
/** One GET, redirects followed by hand (at most 5), each hop's host checked before it is asked. */
export async function get<T extends { status: number; url?: string; location?: string }>(first: string, allowed: Set<string>, ask: (u: string) => Promise<T>): Promise<Hop<T>> {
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
export async function verifyDownload(bytes: Uint8Array, fileUrl: string, family: string, o: VerifyOpts): Promise<FetchOutcome> {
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
  // (A weight named in the family asked: only the face nearest it, upright and italic — the heavier on a tie.)
  const w = weightOf(family) ?? letterWeight(family); let pool = named;
  if (w) { const by = (it: boolean) => { const c = named.filter((x) => faceStyle(x.f.bytes).italic === it).sort((a, b) => Math.abs(faceStyle(a.f.bytes).weight - w) - Math.abs(faceStyle(b.f.bytes).weight - w) || faceStyle(b.f.bytes).weight - faceStyle(a.f.bytes).weight); return c.slice(0, 1); }; pool = [...by(false), ...by(true)]; }
  for (const { f } of pool.sort((a, b) => (a.names[0]?.length ?? 999) - (b.names[0]?.length ?? 999))) {
    const k = fileKind(f.bytes); if (k !== 'ttf' && k !== 'otf') { out.push(f); continue; }
    const st = faceStyle(f.bytes); const key = `${st.weight}/${st.italic}`; if (taken.has(key)) continue;
    const b = asFamily(f.bytes, family.trim()); if (!b) continue; taken.add(key); out.push({ name: f.name, bytes: b });
  }
  return out;
}
/** How far a file is the family asked, by its own names (match.ts): 0 when it is another. A name only alike — another
 *  spelling, no foundry mark — counts only when the file has the letters of the subtitle's own script. */
function gradeOf(b: Uint8Array, family: string, o: VerifyOpts): number {
  const ns = o.familyNames(b); if (ns.some(isBlocked)) return 0; const s = Math.max(0, ...ns.flatMap((n) => [family, ...(o.also ?? [])].map((x) => matchScore(x, n))));
  if (s >= WEAK && o.refuse?.(b)) return 0; if (s >= STRONG) return s;
  return s >= WEAK && (o.subsets ?? []).some((x) => NEEDS[x]) && covers(b, o.subsets) ? s : 0;
}
async function verifyRaw(bytes: Uint8Array, fileUrl: string, family: string, o: VerifyOpts): Promise<FetchOutcome> {
  if (isBlocked(family)) return { result: 'notFound' };
  if (bytes.length > o.maxBytes) return { result: 'tooBig' };
  let kind = fileKind(bytes);
  if (kind === 'woff') { const plain = await (await import('./webfont')).toSfnt(bytes, o.maxBytes); if (!plain) return { result: 'unsupported', why: 'woff' }; bytes = plain; kind = fileKind(plain); fileUrl = fileUrl.replace(/\.woff2?(?=$|[?#])/i, `.${kind ?? 'ttf'}`); }
  const readable = async (b: Uint8Array): Promise<Uint8Array> => (b.length < OLD_MAX ? (await import('./oldArabic')).withArabicMap(b) ?? b : b);
  if (kind === 'ttf' || kind === 'otf' || kind === 'ttc') {
    bytes = await readable(bytes); if (!gradeOf(bytes, family, o)) return { result: 'wrongFont' };
    const base = safeDecode(fileUrl.split(/[?#]/)[0].split('/').pop() ?? '').replace(/[^\w.-]+/g, '_') || 'font';
    return { result: 'saved', files: [{ name: /\.(ttf|otf|ttc|otc)$/i.test(base) ? base : `${base}.${kind}`, bytes }] };
  }
  if (kind !== 'zip') return { result: isChallenge(200, new TextDecoder().decode(bytes.subarray(0, PEEK)), undefined, 'picture') ? 'challenge' : 'wrongFont', why: 'notFont' };
  // (A zip: its list read, every name checked before anything is taken.)
  const Z = await import('./zip'); const blob = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  let entries: Awaited<ReturnType<typeof Z.zipEntries>>; try { entries = await Z.zipEntries(blob); } catch { return { result: 'failed', why: 'archive' }; }
  if (entries.length > MAX_ENTRIES) return { result: 'failed', why: 'archive' };
  for (const e of entries) { const n = e.name.replace(/\\/g, '/'); if (n.startsWith('/') || /^[a-z]:/i.test(n) || n.split('/').includes('..') || n.includes('\0')) return { result: 'failed', why: 'archivePath' }; }
  const files: FetchFile[] = []; let big = false, woff = false, other = false; let top = 0; let unpacked = 0;
  const more = new Map<string, FetchFile[]>(); const others = (o.others?.() ?? []).filter((x) => !isBlocked(x) && normFamily(x) !== normFamily(family));
  // (Its web copies are opened only when it holds no plain font: most archives have both, and the plain ones are the same.)
  const plain = entries.some((e) => FONT_NAME.test(e.name) && !e.name.endsWith('/'));
  for (const e of entries) {
    if (e.name.endsWith('/') || NESTED.test(e.name)) continue;
    const web = WOFF_NAME.test(e.name); if (web) { woff = true; if (plain) continue; } else if (!FONT_NAME.test(e.name)) continue;
    if (e.usize > o.maxBytes) { big = true; continue; }
    if (unpacked > MAX_UNPACKED) break;
    let b: Uint8Array; try { b = await Z.zipRead(blob, e, o.maxBytes + 1); } catch { continue; } unpacked += b.length;
    if (web) { const p = await (await import('./webfont')).toSfnt(b, o.maxBytes); if (!p) continue; b = p; }
    if (b.length > o.maxBytes) { big = true; continue; }
    const k = fileKind(b); if (k !== 'ttf' && k !== 'otf' && k !== 'ttc') continue;
    b = await readable(b);
    const file = { name: (e.name.split('/').pop() ?? 'font.ttf').replace(/\.woff2?$/i, `.${k}`).replace(/[^\w.-]+/g, '_'), bytes: b }; const g = gradeOf(b, family, o);
    if (!g) { other = true; for (const x of others) if (matchScore(x, o.familyNames(b)[0] ?? '') >= STRONG) more.set(x, [...(more.get(x) ?? []), file]); continue; }
    // (Several families alike in one archive: the nearest name's faces only.)
    if (g < top - 0.001) continue; if (g > top + 0.001) { files.length = 0; top = g; }
    if (files.length < MAX_FONTS) files.push(file);
  }
  const extra = [...more].map(([x, fs]) => ({ family: x, files: forLibass(fs.slice(0, MAX_FONTS), x) })).filter((x) => x.files.length);
  if (files.length) return { result: 'saved', files, ...(extra.length ? { extra } : {}) };
  return { ...(extra.length ? { extra } : {}), result: other ? 'wrongFont' : big ? 'tooBig' : woff ? 'unsupported' : 'notFound', why: 'archive' };
}

/** The whole walk of one source for one family. */
export async function fetchFrom(def: SourceDef, family: string, net: Net, o: FetchOpts, alias = true): Promise<FetchOutcome> {
  if (isBlocked(family)) return { result: 'notFound' };
  if (alias) o = { ...o, also: [family, ...namesOf(family)] };
  const walk = (q: string) => (def.kind === 'catalogue' ? fetchCatalogue(def, family, q, net, o) : def.kind === 'index' ? fetchIndex(def, family, q, net, o) : fetchPages(def, family, q, net, o));
  // (The name as it is, then its family alone — «Roboto Medium» → «Roboto» —, then, for a name with a foundry's mark,
  // a cut or a spelling of its own, those left out — match.ts askNames —; the face of the weight asked is kept either
  // way: forLibass.)
  let r2: FetchOutcome = { result: 'notFound' };
  for (const q of askNames(family)) { r2 = await walk(q); if (r2.result !== 'notFound' || r2.extra) break; }
  if (r2.result !== 'notFound' || !alias) return r2;
  // (Another name the same family goes by — a localised name, a renamed release: asked by it and verified as it, the
  // faces then named as the subtitle asks for them.)
  for (const alt of aliasesOf(family)) {
    if (isBlocked(alt)) continue;
    const a = await fetchFrom(def, alt, net, o, false).catch((): FetchOutcome => ({ result: 'failed' }));
    if (a.result === 'saved' && a.files?.length) { const files = forLibass(a.files, family.trim()); if (files.length) return { ...a, files }; }
    if (a.result !== 'notFound') return a.result === 'saved' ? { ...a, result: 'wrongFont' } : a;
  }
  return r2;
}
async function fetchPages(def: PageSourceDef, family: string, query: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
  const origin = o.origin ?? def.origin;
  const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(origin).host.toLowerCase()); } catch { return { result: 'failed' }; }
  const host = new URL(origin).host.toLowerCase();
  const text = (u: string) => net.text(u); const bytes = (u: string) => net.bytes(u, o.maxBytes + 1);
  // 1. the search page(s)
  let page: string | null = null;
  for (let n = 1; n <= Math.max(1, def.pages ?? 1) && !page; n++) {
    const s = await get(new URL(def.search(query, n), origin).href, allowed, text); if (!s.ok) return { ...s.out, host: s.out.host ?? host };
    if (isChallenge(s.r.status, s.r.body, s.r.headers)) return { result: 'challenge', host, url: s.url };
    if (s.r.status === 404) break;
    if (s.r.status !== 200 || !/<html|<a\b/i.test(s.r.body)) return { result: 'failed', host, why: `search ${s.r.status}` };
    page = def.pickResult(s.r.body, family, s.url);
  }
  if (!page) return { result: 'notFound', host };
  // 2. the font page: its file
  const f = await get(page, allowed, text); if (!f.ok) return { ...f.out, host: f.out.host ?? host };
  if (isChallenge(f.r.status, f.r.body, f.r.headers)) return { result: 'challenge', host, url: f.url };
  if (f.r.status !== 200) return { result: 'failed', host, why: `page ${f.r.status}` };
  const file = def.pickFile(f.r.body, f.url); if (!file) return { result: 'notFound', host };
  // 3. the file, verified
  const b = await get(file, allowed, bytes); if (!b.ok) return { ...b.out, host: b.out.host ?? host };
  if (isChallenge(b.r.status, b.r.status === 200 ? '' : new TextDecoder().decode(b.r.bytes.subarray(0, PEEK)), b.r.headers, 'picture')) return { result: 'challenge', host, url: f.url, file };
  if (b.r.status !== 200) return { result: 'failed', host, why: `file ${b.r.status}` };
  let v = await verifyDownload(b.r.bytes, b.url, family, o);
  if (v.result === 'saved' && v.files) { const ok = v.files.filter((x) => covers(x.bytes, o.subsets)); v = ok.length ? { ...v, files: ok } : { result: 'wrongFont', why: 'script', files: v.files }; }
  return { ...v, host, ...(v.result === 'challenge' ? { url: f.url, file } : {}) };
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
 *  one) with latin, in that order — the TrueType address, else the web copy's (webfont.ts opens it). */
export function pickCatalogueFiles(entry: unknown, need?: string[], prefer?: number | null): { weight: number; style: string; subset: string; url: string }[] {
  if (!isObj(entry) || !isObj(entry.variants)) return [];
  const v = entry.variants;
  const weights = Object.keys(v).map(Number).filter((w) => Number.isFinite(w) && isObj(v[String(w)]));
  if (!weights.length) return [];
  // (A weight named in the family asked — «Foo Medium» — its nearest face alone.)
  let ws = prefer ? [[...weights].sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer) || a - b)[0]] : [400, 700].filter((w) => weights.includes(w));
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
      for (const sub of subs) { const u = (bySub[sub] as Obj).url; const at = isObj(u) ? [u.ttf, u.woff2, u.woff].find((x): x is string => typeof x === 'string' && !!x) : undefined; if (at) out.push({ weight: w, style, subset: sub, url: at }); }
    }
  }
  return out;
}

/** One family from a catalogue: its list (an exact family only, once normalised), its entry, then its TrueType files,
 *  each on the source's own hosts and verified as every download is. Tolerant: a field missing or of another shape is
 *  «not found», never a throw. A busy or refusing answer ends the attempt (no check page: it is an index, not a site). */
async function fetchCatalogue(def: CatalogueSourceDef, family: string, query: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
  const origin = o.origin ?? def.origin;
  const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(origin).host.toLowerCase()); } catch { return { result: 'failed' }; }
  const host = new URL(origin).host.toLowerCase(); if (!normFamily(query)) return { result: 'notFound', host };
  const text = (u: string) => net.text(u);
  // 1. the list
  const l = await get(new URL(def.list(query), origin).href, allowed, text); if (!l.ok) return { ...l.out, host: l.out.host ?? host };
  if (l.r.status === 404) return { result: 'notFound', host };
  if (l.r.status !== 200) return { result: 'failed', host, why: `list ${l.r.status}` };
  const list = json(l.r.body); if (!Array.isArray(list)) return { result: 'notFound', host, why: 'list' };
  const hit = list.find((x): x is Obj => isObj(x) && typeof x.family === 'string' && typeof x.id === 'string' && !!x.id && isMatch(query, x.family));
  if (!hit) return { result: 'notFound', host };
  // 2. the entry
  const e = await get(new URL(def.one(hit.id as string), origin).href, allowed, text); if (!e.ok) return { ...e.out, host: e.out.host ?? host };
  if (e.r.status === 404) return { result: 'notFound', host };
  if (e.r.status !== 200) return { result: 'failed', host, why: `entry ${e.r.status}` };
  const entry = json(e.r.body); if (!isObj(entry) || (typeof entry.family === 'string' && !isMatch(query, entry.family))) return { result: 'notFound', host, why: 'entry' };
  const picks = pickCatalogueFiles(entry, o.subsets ? [...strs(o.subsets)] : undefined, weightOf(family));
  if (!picks.length) return { result: 'notFound', host, why: 'files' };
  // 3. the files: each verified; at the cap (files or bytes) the walk stops with what was verified
  const files: FetchFile[] = []; let bytesIn = 0; const seen = new Set<FetchResult>();
  for (const p of picks) {
    if (files.length >= CAT_FILES) break;
    const room = Math.min(o.maxBytes, CAT_BYTES - bytesIn); if (room <= 0) break;
    const b = await get(p.url, allowed, (u: string) => net.bytes(u, room + 1));
    if (!b.ok) { if (b.out.result === 'offline') return { ...b.out, host }; seen.add(b.out.result); continue; }
    if (b.r.status !== 200) { seen.add('failed'); continue; }
    if (b.r.bytes.length > room) { if (room < o.maxBytes) break; seen.add('tooBig'); continue; }
    if (!['ttf', 'otf', 'woff'].includes(fileKind(b.r.bytes) ?? '')) { seen.add('wrongFont'); continue; }
    const v = await verifyDownload(b.r.bytes, b.url, family, o);
    if (v.result !== 'saved' || !v.files?.length) { seen.add(v.result); continue; }
    const id = String(hit.id).replace(/[^\w.-]+/g, '_');
    files.push({ name: `${id}-${p.subset.replace(/[^\w-]+/g, '_')}-${p.weight}-${p.style}.ttf`, bytes: v.files[0].bytes }); bytesIn += b.r.bytes.length;
  }
  if (files.length) return { result: 'saved', files, host };
  const order: FetchResult[] = ['refused', 'wrongFont', 'tooBig', 'unsupported', 'failed'];
  return { result: order.find((r) => seen.has(r)) ?? 'notFound', host };
}

/* ---------- the letters a file has ---------- */
/** Letters each script must have (a few common ones), for the subsets subsetsFor() names; Latin is not checked (an
 *  Arabic-only face is a right answer for an Arabic line). */
const NEEDS: Record<string, number[]> = {
  arabic: [0x627, 0x628, 0x62a, 0x644, 0x645, 0x64a], japanese: [0x3042, 0x30a2, 0x65e5], korean: [0xac00, 0xd55c],
  'chinese-simplified': [0x4e00, 0x4e2d], cyrillic: [0x410, 0x430], greek: [0x391, 0x3b1], hebrew: [0x5d0, 0x5e9], thai: [0xe01, 0xe32],
};
/** The code points a font maps (its Unicode cmap subtable, format 4 or 12); null when it has none readable. */
export function cmapHas(b: Uint8Array): ((cp: number) => boolean) | null {
  if (b.length < 12) return null; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const n = dv.getUint16(4); let cm = -1;
  for (let i = 0; i < n && 12 + i * 16 + 16 <= b.length; i++) { const r = 12 + i * 16; if (String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]) === 'cmap') cm = dv.getUint32(r + 8); }
  if (cm < 0 || cm + 4 > b.length) return null;
  let best = -1, fmtBest = 0;
  for (let i = 0, k = dv.getUint16(cm + 2); i < k && cm + 4 + i * 8 + 8 <= b.length; i++) {
    const r = cm + 4 + i * 8; const pid = dv.getUint16(r), eid = dv.getUint16(r + 2), off = cm + dv.getUint32(r + 4); if (off + 2 > b.length) continue;
    if (!(pid === 0 || (pid === 3 && (eid === 1 || eid === 10)))) continue; const f = dv.getUint16(off);
    if ((f === 12 && fmtBest !== 12) || (f === 4 && !fmtBest)) { best = off; fmtBest = f; }
  }
  if (best < 0) return null;
  try {
    if (fmtBest === 12) { const groups = dv.getUint32(best + 12); const g: [number, number][] = []; for (let i = 0; i < groups && best + 16 + i * 12 + 12 <= b.length; i++) g.push([dv.getUint32(best + 16 + i * 12), dv.getUint32(best + 20 + i * 12)]); return (cp) => g.some(([a, z]) => cp >= a && cp <= z); }
    const segs = dv.getUint16(best + 6) / 2; const ends = best + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ros = deltas + segs * 2;
    return (cp) => {
      if (cp > 0xffff) return false;
      for (let i = 0; i < segs; i++) {
        if (dv.getUint16(ends + i * 2) < cp) continue; const st = dv.getUint16(starts + i * 2); if (st > cp) return false;
        const ro = dv.getUint16(ros + i * 2); if (!ro) return ((cp + dv.getInt16(deltas + i * 2)) & 0xffff) !== 0;
        const at = ros + i * 2 + ro + (cp - st) * 2; return at + 2 <= b.length && dv.getUint16(at) !== 0;
      }
      return false;
    };
  } catch { return null; }
}
/** Whether a font has the letters of every script the subtitle needs (unknown needs, a collection or an unreadable
 *  map: yes). A face that only shares the name asked — a Latin display face for an Arabic line — is not taken. */
export function covers(b: Uint8Array, subsets?: string[]): boolean {
  const need = (subsets ?? []).filter((x) => NEEDS[x]); if (!need.length) return true;
  const k = fileKind(b); if (k !== 'ttf' && k !== 'otf') return true; const has = cmapHas(b); if (!has) return true;
  return need.every((x) => NEEDS[x].every(has));
}
/** Whether a font maps any basic Latin letter (a face whose map holds none — a symbol-encoded one — draws no line's
 *  letters at all; unknown: yes). */
export function hasLatin(b: Uint8Array): boolean { const has = cmapHas(b); if (!has) return true; for (let c = 0x41; c <= 0x7a; c++) if ((c <= 0x5a || c >= 0x61) && has(c)) return true; return false; }
/** Whether a font is variable (one file for every weight: libass draws its default face only, a bold one synthesised). */
export function isVariable(b: Uint8Array): boolean {
  if (b.length < 12) return false; const n = (b[4] << 8) | b[5];
  for (let i = 0; i < n && 12 + i * 16 + 4 <= b.length; i++) { const r = 12 + i * 16; if (String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]) === 'fvar') return true; }
  return false;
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
async function fetchIndex(def: IndexSourceDef, family: string, query: string, net: Net, o: FetchOpts): Promise<FetchOutcome> {
  const origin = o.origin ?? def.origin;
  const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(origin).host.toLowerCase()); } catch { return { result: 'failed' }; }
  const host = new URL(origin).host.toLowerCase(); if (!normFamily(family)) return { result: 'notFound', host };
  const text = (u: string) => net.text(u);
  // 1. the steps
  let pick: { files: string[] } | null = null;
  const direct = def.direct?.(query) ?? null;
  if (direct) { try { pick = { files: direct.files.map((f) => new URL(f, origin).href) }; } catch { return { result: 'failed', host, why: 'address' }; } }
  const at = pick ? '' : def.first(query); if (at === null) return { result: 'notFound', host };
  let url = ''; if (!pick) try { url = new URL(at, origin).href; } catch { return { result: 'failed', host, why: 'address' }; }
  for (let n = 0; n < Math.max(1, def.steps ?? 3) && !pick; n++) {
    const a = await get(url, allowed, text); if (!a.ok) return { ...a.out, host: a.out.host ?? host };
    // (A plain «no such name» — 400, 404, 410 — is the definition's to read; a busy or refusing answer ends the attempt.)
    if (a.r.status !== 200 && a.r.status !== 400 && a.r.status !== 404 && a.r.status !== 410) return { result: 'failed', host, why: `index ${a.r.status}` };
    let s: ReturnType<IndexSourceDef['step']>; try { s = def.step({ status: a.r.status, body: a.r.body }, query, n, a.url, family); } catch { s = null; }
    if (!s) return { result: 'notFound', host };
    try {
      if ('next' in s) { url = new URL(s.next, a.url).href; continue; }
      pick = { files: s.files.map((f) => new URL(f, a.url).href) };
    } catch { return { result: 'notFound', host, why: 'address' }; }
  }
  if (!pick?.files.length) return { result: 'notFound', host };
  // 2. the files: each verified; at the cap (files or bytes) the walk stops with what was verified
  const files: FetchFile[] = []; let bytesIn = 0; const seen = new Set<FetchResult>(); const names = new Set<string>(); const lacking: FetchFile[] = []; const extra: NonNullable<FetchOutcome['extra']> = []; const withMore = () => (extra.length ? { extra } : {});
  for (const f of [...new Set(pick.files)]) {
    if (files.length >= CAT_FILES) break;
    const room = Math.min(o.maxBytes, CAT_BYTES - bytesIn); if (room <= 0) break;
    const b = await get(f, allowed, (u: string) => net.bytes(u, room + 1));
    if (!b.ok) { if (b.out.result === 'offline') return { ...b.out, host }; seen.add(b.out.result); continue; }
    // (A file guessed by its name that is not there: the family is not here — not the source failing.)
    if (b.r.status === 404 || b.r.status === 410) continue;
    if (b.r.status !== 200) { seen.add('failed'); continue; }
    if (b.r.bytes.length > room) { if (room < o.maxBytes) break; seen.add('tooBig'); continue; }
    const v = await verifyDownload(b.r.bytes, b.url, family, o); if (v.extra) extra.push(...v.extra);
    if (v.result !== 'saved' || !v.files?.length) { seen.add(v.result); continue; }
    const named = WEIGHT_WORD.test(family) ? v.files : v.files.filter((x) => !farDefault(x.bytes));
    const keep = named.filter((x) => covers(x.bytes, o.subsets)); if (!keep.length) { for (const x of named) if (lacking.length < CAT_FILES) lacking.push(x); seen.add('wrongFont'); continue; }
    for (const x of keep) { if (files.length >= CAT_FILES) break; let nm = x.name; for (let i = 2; names.has(nm.toLowerCase()); i++) nm = x.name.replace(/(\.\w+)?$/, `-${i}$1`); names.add(nm.toLowerCase()); files.push({ name: nm, bytes: x.bytes }); }
    bytesIn += b.r.bytes.length;
  }
  if (files.length) return { result: 'saved', files, host, ...withMore() };
  // (Faces of the name without the letters needed: told apart, so the engine keeps them only when no source has better.)
  if (lacking.length) return { result: 'wrongFont', why: 'script', files: lacking, host, ...withMore() };
  const order: FetchResult[] = ['refused', 'wrongFont', 'tooBig', 'unsupported', 'failed'];
  return { result: order.find((r) => seen.has(r)) ?? 'notFound', host, ...withMore() };
}

/* ---------- the settings' test of one source ---------- */
export type ProbeResult = 'found' | 'ok' | 'challenge' | 'failed' | 'offline' | 'refused';
/** A source asked for one family's first answers only (its search or index — never a font file in full): 'found' when
 *  it lists the family, 'ok' when it answers without it, else why not. Only the family's name is sent. */
export async function probe(def: SourceDef, family: string, net: Net, origin?: string): Promise<ProbeResult> {
  const org = origin ?? def.origin; const allowed = new Set(def.hosts.map((h) => h.toLowerCase())); try { allowed.add(new URL(org).host.toLowerCase()); } catch { return 'failed'; }
  const text = (u: string) => net.text(u);
  const ask = async (u: string): Promise<{ ok: false; r: ProbeResult } | { ok: true; status: number; body: string; url: string }> => {
    const a = await get(u, allowed, text); if (!a.ok) return { ok: false, r: a.out.result === 'offline' ? 'offline' : a.out.result === 'refused' ? 'refused' : 'failed' };
    if (isChallenge(a.r.status, a.r.body, a.r.headers, def.kind === 'catalogue' ? 'data' : 'page')) return { ok: false, r: 'challenge' };
    return { ok: true, status: a.r.status, body: a.r.body, url: a.url };
  };
  try {
    if (def.kind === 'catalogue') { const a = await ask(new URL(def.list(family), org).href); if (!a.ok) return a.r; const j = json(a.body); return Array.isArray(j) && j.some((x) => isObj(x) && typeof x.family === 'string' && isMatch(family, x.family)) ? 'found' : a.status < 500 ? 'ok' : 'failed'; }
    if (def.kind === 'index') {
      const direct = def.direct?.(family);
      if (direct?.files.length) { const u = new URL(direct.files[0], org).href; const b = await get(u, allowed, (x: string) => net.bytes(x, 16)); if (!b.ok) return b.out.result === 'offline' ? 'offline' : b.out.result === 'refused' ? 'refused' : 'failed'; return b.r.status === 200 ? 'found' : b.r.status === 404 ? 'ok' : 'failed'; }
      const at = def.first(family); if (at === null) return 'ok';
      let url = new URL(at, org).href;
      for (let n = 0; n < Math.max(1, def.steps ?? 3); n++) {
        const a = await ask(url); if (!a.ok) return a.r; if (a.status !== 200 && a.status !== 404) return a.status >= 500 ? 'failed' : 'ok';
        let s: IndexStep = null; try { s = def.step({ status: a.status, body: a.body }, family, n, a.url, family); } catch { s = null; }
        if (!s) return 'ok'; if ('files' in s) return 'found'; url = new URL(s.next, a.url).href;
      }
      return 'ok';
    }
    const a = await ask(new URL(def.search(family, 1), org).href); if (!a.ok) return a.r;
    if (a.status !== 200 && a.status !== 404) return 'failed';
    return a.status === 200 && def.pickResult(a.body, family, a.url) ? 'found' : 'ok';
  } catch { return 'failed'; }
}
