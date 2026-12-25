// Every volume's covers of a work, in every language the catalogues have, and the pictures themselves. A picture is
// fetched through the app's own request and shown from its bytes, never as a link: MangaDex answers a link from
// elsewhere with a placeholder, and the catalogues should not learn what is looked at from a page's address.
import type { Net } from '../anilist';
import { makeQueue, requeue, type Queue } from '../anime/rateQueue';
import { db, openMeta } from '../db';
import { header, request } from '../http';
import { touched } from '../storage/keys';
import { lowOf } from './coverLook';
import { mdCover } from './facts';
import { langMatch, langTag, UNKNOWN } from './lang';
import { mbImages, type MbImage } from './mangabaka';
import { mdCovers, type MdCover } from './mangadex';
import type { MoreCover } from './moreTie';
import { moreCovers } from './moreVoices';
import { adultOn, isNever, never } from './policy';
import { quietFor } from './private';
import type { Rated } from './rated';
import { shares } from './room';
import type { EditionId, Lang, Work } from './types';

export interface Cover {
  /** The volume as written ('1', '20.5'); null: of the work as a whole. */
  volume: string | null;
  lang: Lang; edition: EditionId;
  kind: 'front' | 'back' | 'chapter' | 'season' | 'banner' | 'other';
  from: string;
  /** About 250 and 500 px wide, and as it was put up. */
  small: string; large: string; full: string;
  width?: number; height?: number;
  note?: string; adult?: boolean; hash?: string;
}
/** '01' and '1.0' are volume 1; «none» is no volume. */
export function volumeOf(raw: string | null | undefined): string | null { const s = (raw ?? '').trim(); if (!s || /^(?:none|null|n\/a|-)$/i.test(s)) return null; return /^\d+(?:\.\d+)?$/.test(s) ? String(Number(s)) : s; }

export function fromMd(list: readonly MdCover[], w: Pick<Work, 'editions'>): Cover[] {
  return list.map((c) => ({ volume: volumeOf(c.volume), lang: langTag(c.lang), edition: w.editions.find((e) => e.md === c.manga)?.id ?? 'main', kind: 'front', from: 'md', small: mdCover(c.manga, c.file, 256), large: mdCover(c.manga, c.file, 512), full: mdCover(c.manga, c.file, 'full'), ...(c.note ? { note: c.note } : {}) }));
}
const KIND: Record<string, Cover['kind']> = { volume: 'front', volume_back: 'back', chapter: 'chapter', season: 'season', banner: 'banner', other: 'other' };
export function fromMb(list: readonly MbImage[]): Cover[] {
  return list.flatMap((x) => {
    const kind = KIND[x.type ?? ''], raw = x.image?.raw, full = raw?.url ?? x.image?.x350?.x1; if (!kind || !full) return [];
    return [{ volume: volumeOf(x.index), lang: langTag(x.language), edition: 'main' as const, kind, from: 'mb', small: x.image?.x250?.x1 ?? full, large: x.image?.x350?.x1 ?? full, full, ...(raw?.width && raw.height ? { width: raw.width, height: raw.height } : {}), ...(x.note ? { note: x.note } : {}), ...(x.content_rating === 'erotica' || x.content_rating === 'pornographic' ? { adult: true } : {}), ...(x.hashes?.sha256 ? { hash: x.hashes.sha256 } : {}) }];
  });
}
export const fromMore = (list: readonly MoreCover[]): Cover[] => list.map((c) => ({ volume: c.volume, lang: c.lang, edition: 'main', kind: 'front', from: c.from, small: c.small, large: c.big, full: c.full, ...(c.adult ? { adult: true } : {}) }));
const RANK: Record<Cover['kind'], number> = { front: 0, back: 1, other: 2, season: 3, chapter: 4, banner: 5 }; const EDITIONS: EditionId[] = ['main', 'colour', 'fan-colour', 'other'];
/** One list out of several: where two of them have the same volume, language, edition and side, the first one's stand
 *  (two of its own are two printings, and stay); the same picture is never there twice. In order of volume, then language. */
export function mergeCovers(...lists: (readonly Cover[])[]): Cover[] {
  const owner = new Map<string, number>(), seen = new Set<string>(), out: Cover[] = []; const slot = (c: Cover): string => `${c.edition}|${c.volume ?? ''}|${c.lang}|${c.kind}`;
  lists.forEach((l, i) => { for (const c of l) { const k = slot(c), o = owner.get(k); if (o !== undefined && o !== i) continue; const id = c.hash ?? c.full; if (seen.has(id) || seen.has(c.full)) continue; seen.add(id); seen.add(c.full); owner.set(k, i); out.push(c); } });
  const n = (c: Cover): number => (c.volume === null ? 1e9 : Number.isFinite(Number(c.volume)) ? Number(c.volume) : 1e8);
  return out.map((c, i) => ({ c, i })).sort((a, b) => EDITIONS.indexOf(a.c.edition) - EDITIONS.indexOf(b.c.edition) || (RANK[a.c.kind] > 1 ? 1 : 0) - (RANK[b.c.kind] > 1 ? 1 : 0) || n(a.c) - n(b.c) || (a.c.lang < b.c.lang ? -1 : a.c.lang > b.c.lang ? 1 : 0) || RANK[a.c.kind] - RANK[b.c.kind] || a.i - b.i).map((x) => x.c);
}
/** The languages there are covers in, the most complete first; what somebody forgot to say comes last. */
export function coverLangs(list: readonly Cover[], edition?: EditionId): { lang: Lang; volumes: number }[] {
  const m = new Map<Lang, Set<string>>(); for (const c of list) if (c.kind === 'front' && c.volume !== null && (!edition || c.edition === edition)) (m.get(c.lang) ?? m.set(c.lang, new Set()).get(c.lang)!).add(c.volume);
  return [...m].map(([lang, v]) => ({ lang, volumes: v.size })).sort((a, b) => (a.lang === UNKNOWN ? 1 : 0) - (b.lang === UNKNOWN ? 1 : 0) || b.volumes - a.volumes || (a.lang < b.lang ? -1 : 1));
}
/** A volume's cover: in the first of these languages that has one, else in the original's, else any. */
export function coverFor(list: readonly Cover[], volume: string | null, o: { langs?: readonly Lang[]; origin?: Lang; edition?: EditionId } = {}): Cover | undefined {
  const v = volumeOf(volume), all = list.filter((c) => c.kind === 'front' && c.volume === v), here = all.filter((c) => c.edition === (o.edition ?? 'main')), from = here.length ? here : all;
  for (const l of [...(o.langs ?? []), ...(o.origin ? [o.origin] : [])]) for (const near of [2, 1]) { const hit = from.find((c) => langMatch(c.lang, l) === near); if (hit) return hit; }
  return from[0];
}
const nth = (v: string): number => (Number.isNaN(Number(v)) ? 1e6 : Number(v));
/** The volumes there are pictures of, in order. (A picture of one chapter carries the chapter's number, not a volume's.) */
export const volumesIn = (list: readonly Pick<Cover, 'volume' | 'kind'>[]): string[] => [...new Set(list.filter((c) => c.kind !== 'chapter').map((c) => c.volume).filter((v): v is string => !!v))].sort((a, b) => nth(a) - nth(b));
export interface CoversOut { covers: Cover[]; /** Catalogues that could not be asked: there may be more. */ failed: string[] }
/** Every cover the catalogues have of a work. `onPart`: told as soon as one of them has answered; `both`: MangaDex and
 *  MangaBaka have, and only the databases of moreVoices.ts may still add volumes that neither of them has. */
export async function coversOf(w: Work & Rated, o: { net?: Net; onPart?: (c: Cover[], both: boolean) => void } = {}): Promise<CoversOut> {
  if (isNever(w)) return { covers: [], failed: [] };
  const md = [...new Set([...w.editions.map((e) => e.md), ...(w.ids.md ?? [])])].filter((x): x is string => !!x); const failed: string[] = []; const got: Cover[][] = [[], [], []];
  const now = (): Cover[] => { const l = mergeCovers(...got).filter((c) => !c.adult || (adultOn() && !never({ ...w, adult: true }))); if (l.length || !w.cover) return l; return [{ volume: null, lang: w.origin ? langTag(w.origin) : UNKNOWN, edition: 'main', kind: 'front', from: 'work', small: w.cover, large: w.cover, full: w.cover }]; };
  const ask = async (i: number, from: string, f: Promise<Cover[]>): Promise<void> => { try { got[i] = await f; if (got[i].length && i < 2 && !o.net?.signal?.aborted) o.onPart?.(now(), false); } catch (e) { if ((e as { kind?: string })?.kind === 'cancelled') throw e; failed.push(from); } };
  // (The list of a work read in private is not written down.)
  const net: Net = { ...o.net, quiet: quietFor(w, o.net) };
  await Promise.all([md.length ? ask(0, 'md', mdCovers(md, net).then((l) => fromMd(l, w))) : null, w.ids.mb ? ask(1, 'mb', mbImages(w.ids.mb, net).then(fromMb)) : null]);
  if (o.net?.signal?.aborted) return { covers: now(), failed }; o.onPart?.(now(), true);
  await ask(2, 'more', moreCovers(w, new Set(mergeCovers(...got).filter((c) => c.kind === 'front' && c.volume !== null && !!w.origin && langMatch(c.lang, w.origin) > 0).map((c) => c.volume!)), net).then(fromMore));
  return { covers: now(), failed };
}

/* ---------- the pictures ---------- */
const queues = new Map<string, Queue>();
const queueFor = (host: string): Queue => { let q = queues.get(host); if (!q) queues.set(host, (q = makeQueue({ name: host, perMin: 300, burst: 12, concurrency: 5, maxTries: 3 }))); return q; };
/** What the bytes are; undefined: no picture (a page saying no, a placeholder of another kind). */
export function pictureType(b: Uint8Array): string | undefined {
  const at = (i: number, ...x: number[]): boolean => x.every((v, k) => b[i + k] === v);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'; if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png'; if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif'; if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(4, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69)) return 'image/avif'; return at(0, 0x42, 0x4d) ? 'image/bmp' : undefined;
}
const bytesOf = (b64: string): Uint8Array<ArrayBuffer> => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
/** `agent`: the web view's own name, for a site's picture. `net.quick`: asked once, and not waited for as long. A failure that
 *  was an answer has its `status`. */
export async function fetchPicture(url: string, net: Net = {}, agent = 'KurokawaTools/1.0'): Promise<Blob> {
  const q = queueFor(new URL(url).host); let tries = net.quick ? 1 : 0;
  return q.run<Blob>(`pic:${url}`, async () => {
    let r: Awaited<ReturnType<typeof request>>;
    try { r = await request(url, { binary: true, headers: { Accept: 'image/*', 'User-Agent': agent }, timeoutMs: net.quick ? 12_000 : 25_000, maxBytes: 24 * 1024 * 1024 }); } catch (e) { if (tries++ < 1) throw requeue(e as Error); throw e; }
    if (r.status === 429) { q.pause(Math.min(120_000, (Number(header(r, 'retry-after')) || 20) * 1000)); throw requeue(Object.assign(new Error('busy'), { status: 429 })); }
    if (r.status >= 500 && tries++ < 1) throw requeue(Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }));
    if (r.status !== 200 || r.truncated) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    const b = bytesOf(r.body), type = pictureType(b); if (!type) throw Object.assign(new Error('not a picture'), { status: 200 }); return new Blob([b], { type });
  }, { signal: net.signal, prio: net.prio ?? 1, quick: net.quick });
}
// (Kept apart from the answers (`mg:`), with an account of their own in bytes: a wall of covers would push everything
// else out of a store that counts entries. The library's covers, under `mgl:`, are not in that account: they stay.)
const PRE = 'mgp:', INDEX = 'mgp:index', LIB = 'mgl:', LOOSE = 's:';
type Index = Record<string, [at: number, bytes: number]>;
let index: Promise<Index> | null = null; let saving = 0;
const indexNow = (): Promise<Index> => (index ??= db.getMeta<Index>(INDEX).catch(() => undefined).then((x) => (x && typeof x === 'object' ? x : {})));
// (Not put off by the next one: a wall that keeps coming would have none of it written down.)
const saveIndex = (): void => { if (saving) return; saving = setTimeout(() => { saving = 0; void indexNow().then((x) => db.setMeta(INDEX, x)).catch(() => undefined); }, 800) as unknown as number; };
/** (Looked at again: worth writing down once in a few hours, not for each row that is scrolled past.) */
const OFTEN = 4 * 36e5;
async function note(url: string, bytes: number, again = false): Promise<void> {
  const x = await indexNow(), had = x[url]; if (again && had?.[1] === bytes && Math.abs(Date.now() - had[0]) < OFTEN) return; x[url] = [Date.now(), bytes]; if (!again) await drop(trim(x, url)); saveIndex();
}
/** Whatever changes what is kept waits for its turn: a picture still being written is not counted, taken for lost or cleared
 *  half-way by another. */
let turn: Promise<unknown> = Promise.resolve(); const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const p = turn.then(f, f); turn = p.catch(() => undefined); return p; };
/** Many at once, a breath after each lot: one by one, whoever wants to read a cover would wait for all of them. */
async function drop(keys: readonly string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 200) { if (i) await new Promise((r) => { setTimeout(r, 0); }); await db.deleteMetas(keys.slice(i, i + 200).map((k) => PRE + k)).catch(() => undefined); }
}
/** Small covers and large pictures each within their own share (room.ts): a few large ones would push out a whole wall.
 *  Which have to go: out of the account already, and to be deleted. */
function trim(x: Index, but?: string): string[] {
  const all = Object.entries(x), of = shares(), out: string[] = [];
  for (const small of [true, false]) {
    const mine = all.filter(([k]) => k.startsWith(LOOSE) === small), max = small ? of.small : of.large; let sum = mine.reduce((s, [, [, n]]) => s + n, 0); if (sum <= max) continue;
    for (const [k, [, n]] of mine.sort((a, b) => a[1][0] - b[1][0])) { if (sum <= max * 0.85 || k === but) break; delete x[k]; sum -= n; out.push(k); }
  }
  return out;
}
/** (Room first, then the picture: there is never more than their share.) */
const put = (key: string, b: Blob): Promise<void> => inTurn(async () => { await note(key, b.size); try { await db.setMeta(PRE + key, b); } catch (e) { delete (await indexNow())[key]; throw e; } });
/** A picture's bytes: kept ones at once, else fetched. */
export async function picture(url: string, net?: Net): Promise<Blob> {
  if (url.startsWith(PAGE)) { const b = await keptCover(url); if (b) return b; throw new Error('gone'); }
  const had = await db.getMeta<Blob>(PRE + url).catch(() => undefined); if (had instanceof Blob && had.size) { void note(url, had.size, true); return had; }
  const b = await fetchPicture(url, net); void put(url, b).catch(() => undefined); return b;
}
/** … for once, to be saved or shared: a kept one, else fetched and not kept. */
export const pictureOnce = async (url: string, net?: Net): Promise<Blob> => (url.startsWith(PAGE) ? picture(url, net) : (await pictureHere(url)) ?? fetchPicture(url, net));
/** … when it is here already; and one that came another way (through its extension), put to them. */
export async function pictureHere(url: string): Promise<Blob | undefined> { const had = await db.getMeta<Blob>(PRE + url).catch(() => undefined); if (!(had instanceof Blob) || !had.size) return undefined; void note(url, had.size, true); return had; }
export async function putPicture(url: string, b: Blob): Promise<void> { await put(url, b).catch(() => undefined); }
/** The pictures that are really here, by their key in the account. */
const keysHere = async (): Promise<string[]> => (await db.metaKeys(PRE)).filter((k) => k !== INDEX).map((k) => k.slice(PRE.length));
/** The account made to agree with them (the app was closed before it was written, the browser took some): only what it does
 *  not know is read. How many were no pictures, and went. */
async function agree(): Promise<number> {
  const x = await indexNow(), here = new Set(await keysHere()), then = Date.now() - 30 * 864e5; let n = 0, news = false; for (const k in x) if (!here.has(k)) { delete x[k]; news = true; }
  for (const k of here) if (!x[k]) { news = true; const b = await db.getMeta<Blob>(PRE + k).catch(() => undefined); if (b instanceof Blob) x[k] ??= [then, b.size]; /* (One looked at meanwhile has its day.) */ else { n++; await db.deleteMeta(PRE + k).catch(() => undefined); } } if (news) saveIndex(); return n;
}
export async function picturesSize(): Promise<{ n: number; bytes: number }> { await inTurn(agree).catch(() => 0); const x = Object.values(await indexNow()); return { n: x.length, bytes: x.reduce((s, e) => s + e[1], 0) }; }
export const clearPictures = (): Promise<void> => inTurn(async () => { const all = new Set([...await keysHere().catch(() => []), ...Object.keys(await indexNow())]); index = Promise.resolve({}); await drop([...all]); await db.setMeta(INDEX, {}).catch(() => undefined); });

/** At a quiet moment, and when there is less room than before: the account agrees, those nobody looked at for a season go, and
 *  the rest is within its shares. How many went. */
export const settlePictures = (days = 90): Promise<number> => inTurn(async () => {
  const n = await agree(), x = await indexNow(), now = Date.now(), gone: string[] = [];
  for (const [k, [at]] of Object.entries(x)) if (at > now + 864e5) x[k][0] = now; else if (now - at > days * 864e5) { delete x[k]; gone.push(k); }
  gone.push(...trim(x)); await drop(gone); saveIndex(); return n + gone.length;
});
/** The small cover of a work that was only read or looked at: in that same account, with a share of their own. */
export async function looseCover(key: string): Promise<Blob | undefined> { const b = await db.getMeta<Blob>(PRE + LOOSE + key).catch(() => undefined); if (!(b instanceof Blob) || !b.size) return undefined; void note(LOOSE + key, b.size, true); return b; }
export const keepLoose = (key: string, b: Blob): Promise<void> => put(LOOSE + key, b);
export const dropLoose = (key: string): Promise<void> => inTurn(async () => { const x = await indexNow(); delete x[LOOSE + key]; await db.deleteMeta(PRE + LOOSE + key).catch(() => undefined); });

/** A cover the library keeps for good, so that it shows offline and long after a source's address has run out: a small one,
 *  and never a sheet that only says there is none. */
export async function keepCover(key: string, url: string, net?: Net): Promise<void> {
  const b = await (/^https?:\/\/127\.0\.0\.1[:/]/.test(url) ? fetchPicture(url, net) : picture(url, net));
  if (typeof createImageBitmap === 'undefined') { await db.setMeta(LIB + key, b); return; } const { look, small } = await lowOf(b); if (look.fault) throw new Error('no cover'); await db.setMeta(LIB + key, small);
}
/** What is here of a cover under each of these keys: the copy, whether it is one of a work outside the library, and what was
 *  written down with it. `notes`: of these only that. Read in one go. */
export interface Copy { key: string; b?: Blob; loose?: boolean; note?: unknown }
const NOTE = `${LIB}note:`;
export async function copiesOf(keys: readonly string[], notes: readonly string[] = []): Promise<Copy[]> {
  const at = [...keys.flatMap((k) => [NOTE + k, LIB + k, PRE + LOOSE + k]), ...notes.map((k) => NOTE + k)];
  const got = await openMeta().then((d) => new Promise<unknown[]>((res, rej) => { const t = d.transaction('meta', 'readonly'), s = t.objectStore('meta'), qs = at.map((k) => s.get(k)); t.oncomplete = () => res(qs.map((q) => q.result as unknown)); t.onerror = () => rej(t.error); })).catch(() => Promise.all(at.map((k) => db.getMeta<unknown>(k).catch(() => undefined))));
  const pic = (x: unknown): Blob | undefined => (x instanceof Blob && x.size ? x : undefined);
  return [...keys.map((key, i): Copy => { const b = pic(got[i * 3 + 1]), loose = b ? undefined : pic(got[i * 3 + 2]); if (loose) void note(LOOSE + key, loose.size, true); return { key, b: b ?? loose, ...(loose ? { loose: true } : {}), note: got[i * 3] }; }), ...notes.map((key, i): Copy => ({ key, note: got[keys.length * 3 + i] }))];
}
/** That a work is for adults (coverOf.ts `Note.a`, `x`) stays, whatever else is written later: no other place says it. */
interface Marks { a?: number; x?: number }
const marksOf = (...l: unknown[]): Marks => Object.fromEntries((['a', 'x'] as const).map((k) => [k, Math.max(0, ...l.map((n) => (n as Marks | undefined)?.[k] ?? 0))]).filter(([, n]) => n));
/** (Read and written in one go: what is written at the same time is not lost.) */
const change = (key: string, ops: (had: object | undefined, kept: boolean) => [string, unknown][]): Promise<void> => openMeta().then((d) => new Promise<void>((res, rej) => { const t = d.transaction('meta', 'readwrite'), s = t.objectStore('meta'), had = s.get(NOTE + key), kept = s.count(LIB + key); kept.onsuccess = () => { for (const [k, v] of ops(had.result as object | undefined, kept.result > 0)) if (v === undefined) s.delete(k); else s.put(v, k); }; t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); }))
  .catch(async () => { for (const [k, v] of ops(await db.getMeta<object>(NOTE + key), !!(await db.getMeta(LIB + key)))) await (v === undefined ? db.deleteMeta(k) : db.setMeta(k, v)); }).then(() => { touched.add(NOTE + key); touched.add(LIB + key); });
/** A cover's copy and what is written down of it: one is never there with the other's word, and a key has one copy only. `b` null:
 *  there is none (any more). `loose`: of a work outside the library (where one is here for good, it stays so). */
export async function keepNote(key: string, n: object, b: Blob | null, loose = false): Promise<void> {
  const lib = LIB + key, out = PRE + LOOSE + key; let at = ''; await change(key, (had, kept) => { at = !b ? '' : loose && !kept ? out : lib; return [[NOTE + key, { ...n, ...marksOf(had, n) }], ...[lib, out].map((k): [string, unknown] => [k, k === at ? b : undefined])]; });
  if (at === out) return note(LOOSE + key, b!.size); const x = await indexNow(); if (x[LOOSE + key]) { delete x[LOOSE + key]; saveIndex(); }
}
/** … only what is written down, the copy stays. */
export const editNote = (key: string, f: (n: object) => object): Promise<void> => change(key, (had) => { const n = f(had ?? { at: Date.now() }); return [[NOTE + key, { ...n, ...marksOf(had, n) }]]; });
/** Those of these keys of which it was learnt that they are for adults (1) or never shown (2). */
export const marked = async (keys: readonly string[]): Promise<[string, number][]> => (await copiesOf([], keys)).map((c): [string, number] => { const m = marksOf(c.note); return [c.key, Math.max(m.a ?? 0, m.x ?? 0)]; }).filter(([, n]) => n);
/** (A card's own key is another one now, or it was made two: what was said of the one key is said of the other too. `open`: only what
 *  nobody wrote down which entry said.) False: nothing was. */
export async function carryMarks(from: readonly string[], to: readonly string[], open = false): Promise<boolean> {
  const l = (await copiesOf([], from)).map((c) => c.note), m = marksOf(...(open ? l.map((n) => ({ x: (n as Marks | undefined)?.x })) : l)); if (!m.a && !m.x) return false; for (const k of to) await editNote(k, (n) => ({ ...n, ...marksOf(n, m) })); return true;
}
export async function keptCover(key: string): Promise<Blob | undefined> { const b = await db.getMeta<Blob>(LIB + key).catch(() => undefined); return b instanceof Blob ? b : undefined; }
/** The small copy of the cover the reader chose himself, beside the one the work would have: drawn at once, offline too, and
 *  made anew when he chooses another (`from`: which one it is of). */
const OWN = 'own:'; interface OwnCopy { from: string; b: Blob }
export async function ownCopy(key: string, from: string): Promise<Blob | undefined> { const x = await db.getMeta<OwnCopy>(LIB + OWN + key).catch(() => undefined); return x?.from === from && x.b instanceof Blob ? x.b : undefined; }
export async function keepOwn(key: string, from: string, b: Blob): Promise<Blob> { const small = typeof createImageBitmap === 'undefined' ? b : await lowOf(b).then((x) => x.small, () => b); await db.setMeta(LIB + OWN + key, { from, b: small } satisfies OwnCopy).catch(() => undefined); return small; }
/** A page the reader chose for a work's cover: kept with the library's covers; the answer is its address (known.ts
 *  setCover, pictureSrc). */
const PAGE = 'page:';
export async function keepPage(work: string, b: Blob, now = Date.now()): Promise<string> { const key = `${PAGE}${work}:${now}`; await db.setMeta(LIB + key, b); return key; }
/** Only the copies: which picture it was stays written down. */
export const dropCopy = (keys: readonly string[]): Promise<void> => Promise.all(keys.flatMap((k) => [db.deleteMeta(LIB + k), db.deleteMeta(LIB + OWN + k), dropLoose(k)])).then(() => undefined, () => undefined);
export const dropCover = async (key: string): Promise<void> => { const m = marksOf(await db.getMeta(NOTE + key).catch(() => undefined)); await Promise.all([db.deleteMeta(LIB + key), db.deleteMeta(LIB + OWN + key), m.a || m.x ? db.setMeta(NOTE + key, { at: Date.now(), ...m }) : db.deleteMeta(NOTE + key)]).catch(() => undefined); };

/** An address the page can show, shared by all who ask for the same picture and given back by `release`. */
const shown = new Map<string, { src: string; users: number; timer: number }>();
export async function pictureSrc(url: string, net?: Net): Promise<{ src: string; release: () => void }> {
  const blob = shown.has(url) ? null : await picture(url, net); let e = shown.get(url);
  if (!e) shown.set(url, (e = { src: URL.createObjectURL(blob ?? await picture(url, net)), users: 0, timer: 0 }));
  const mine = e; mine.users++; clearTimeout(mine.timer); let done = false;
  // (Let go a little later: a list scrolled back shows it again at once.)
  return { src: mine.src, release: () => { if (done) return; done = true; if (--mine.users > 0) return; mine.timer = setTimeout(() => { if (mine.users > 0) return; URL.revokeObjectURL(mine.src); if (shown.get(url) === mine) shown.delete(url); }, 30_000) as unknown as number; } };
}
