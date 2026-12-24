// Every volume's covers of a work, in every language the catalogues have, and the pictures themselves. A picture is
// fetched through the app's own request and shown from its bytes, never as a link: MangaDex answers a link from
// elsewhere with a placeholder, and the catalogues should not learn what is looked at from a page's address.
import type { Net } from '../anilist';
import { makeQueue, requeue, type Queue } from '../anime/rateQueue';
import { db, openMeta } from '../db';
import { header, request } from '../http';
import { lowOf } from './coverLook';
import { mdCover } from './facts';
import { langMatch, langTag, UNKNOWN } from './lang';
import { mbImages, type MbImage } from './mangabaka';
import { mdCovers, type MdCover } from './mangadex';
import type { MoreCover } from './moreTie';
import { moreCovers } from './moreVoices';
import { adultOn, isNever, never } from './policy';
import type { Rated } from './rated';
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
  await Promise.all([md.length ? ask(0, 'md', mdCovers(md, o.net).then((l) => fromMd(l, w))) : null, w.ids.mb ? ask(1, 'mb', mbImages(w.ids.mb, o.net).then(fromMb)) : null]);
  if (o.net?.signal?.aborted) return { covers: now(), failed }; o.onPart?.(now(), true);
  await ask(2, 'more', moreCovers(w, new Set(mergeCovers(...got).filter((c) => c.kind === 'front' && c.volume !== null && !!w.origin && langMatch(c.lang, w.origin) > 0).map((c) => c.volume!)), o.net).then(fromMore));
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
const PRE = 'mgp:', INDEX = 'mgp:index', LIB = 'mgl:', CAP = 'kt.tmp.mangaPictures'; const MB = 1024 * 1024;
/** How much room they may take (MB), as the reader chose. */
export const PICTURE_CAPS = [60, 120, 250, 500] as const;
export function picturesMax(): number { let n = 0; try { n = Number(localStorage.getItem(CAP)); } catch { /* no storage */ } return ((PICTURE_CAPS as readonly number[]).includes(n) ? n : 120) * MB; }
export async function setPicturesMax(mb: number): Promise<void> { try { localStorage.setItem(CAP, String(mb)); } catch { /* full */ } trim(await indexNow()); saveIndex(); }
type Index = Record<string, [at: number, bytes: number]>;
let index: Promise<Index> | null = null; let saving = 0;
const indexNow = (): Promise<Index> => (index ??= db.getMeta<Index>(INDEX).catch(() => undefined).then((x) => (x && typeof x === 'object' ? x : {})));
const saveIndex = (): void => { clearTimeout(saving); saving = setTimeout(() => void indexNow().then((x) => db.setMeta(INDEX, x)).catch(() => undefined), 800) as unknown as number; };
async function note(url: string, bytes: number): Promise<void> {
  const x = await indexNow(); x[url] = [Date.now(), bytes]; trim(x, url); saveIndex();
}
function trim(x: Index, but?: string): void {
  const max = picturesMax(); let sum = 0; for (const k in x) sum += x[k][1];
  if (sum > max) for (const [k, [, n]] of Object.entries(x).sort((a, b) => a[1][0] - b[1][0])) { if (sum <= max * 0.85 || k === but) break; delete x[k]; sum -= n; void db.deleteMeta(PRE + k).catch(() => undefined); }
}
/** A picture's bytes: kept ones at once, else fetched. */
export async function picture(url: string, net?: Net): Promise<Blob> {
  if (url.startsWith(PAGE)) { const b = await keptCover(url); if (b) return b; throw new Error('gone'); }
  const had = await db.getMeta<Blob>(PRE + url).catch(() => undefined); if (had instanceof Blob && had.size) { void note(url, had.size); return had; }
  const b = await fetchPicture(url, net); void db.setMeta(PRE + url, b).then(() => note(url, b.size)).catch(() => undefined); return b;
}
/** … when it is here already; and one that came another way (through its extension), put to them. */
export async function pictureHere(url: string): Promise<Blob | undefined> { const had = await db.getMeta<Blob>(PRE + url).catch(() => undefined); if (!(had instanceof Blob) || !had.size) return undefined; void note(url, had.size); return had; }
export async function putPicture(url: string, b: Blob): Promise<void> { await db.setMeta(PRE + url, b).then(() => note(url, b.size)).catch(() => undefined); }
export async function picturesSize(): Promise<{ n: number; bytes: number }> { const x = Object.values(await indexNow()); return { n: x.length, bytes: x.reduce((s, e) => s + e[1], 0) }; }
export async function clearPictures(): Promise<void> { const x = await indexNow(); await Promise.all(Object.keys(x).map((k) => db.deleteMeta(PRE + k).catch(() => undefined))); index = Promise.resolve({}); await db.setMeta(INDEX, {}).catch(() => undefined); }

/** At a quiet moment: the account made to agree with the pictures that are really here, and those nobody looked at for a
 *  season let go. How many went. */
export async function settlePictures(days = 90): Promise<number> {
  const x = await indexNow(), d = await openMeta(); const keys = await new Promise<string[]>((res, rej) => { const q = d.transaction('meta', 'readonly').objectStore('meta').getAllKeys(IDBKeyRange.bound(PRE, `${PRE}\uffff`)); q.onsuccess = () => res(q.result.map(String).filter((k) => k !== INDEX)); q.onerror = () => rej(q.error); });
  const here = new Set(keys.map((k) => k.slice(PRE.length))), now = Date.now(); let n = 0; for (const k in x) if (!here.has(k)) delete x[k];
  for (const k of here) if (!x[k]) { const b = await db.getMeta<Blob>(PRE + k).catch(() => undefined); if (b instanceof Blob) x[k] = [now - 30 * 864e5, b.size]; else { n++; await db.deleteMeta(PRE + k).catch(() => undefined); } }
  for (const [k, [at]] of Object.entries(x)) if (at > now + 864e5) x[k][0] = now; else if (now - at > days * 864e5) { delete x[k]; n++; await db.deleteMeta(PRE + k).catch(() => undefined); }
  const was = Object.keys(x).length; trim(x); saveIndex(); return n + was - Object.keys(x).length;
}
/** The small cover of a work that was only read or looked at: in that same account, let go with the oldest. */
const LOOSE = 's:';
export async function looseCover(key: string): Promise<Blob | undefined> { const b = await db.getMeta<Blob>(PRE + LOOSE + key).catch(() => undefined); if (!(b instanceof Blob) || !b.size) return undefined; void note(LOOSE + key, b.size); return b; }
export async function keepLoose(key: string, b: Blob): Promise<void> { await db.setMeta(PRE + LOOSE + key, b); await note(LOOSE + key, b.size); }
export async function dropLoose(key: string): Promise<void> { const x = await indexNow(); delete x[LOOSE + key]; await db.deleteMeta(PRE + LOOSE + key).catch(() => undefined); }

/** A cover the library keeps for good, so that it shows offline and long after a source's address has run out: a small one,
 *  and never a sheet that only says there is none. */
export async function keepCover(key: string, url: string, net?: Net): Promise<void> {
  const b = await (/^https?:\/\/127\.0\.0\.1[:/]/.test(url) ? fetchPicture(url, net) : picture(url, net));
  if (typeof createImageBitmap === 'undefined') { await db.setMeta(LIB + key, b); return; } const { look, small } = await lowOf(b); if (look.fault) throw new Error('no cover'); await db.setMeta(LIB + key, small);
}
export async function keptCover(key: string): Promise<Blob | undefined> { const b = await db.getMeta<Blob>(LIB + key).catch(() => undefined); return b instanceof Blob ? b : undefined; }
/** (Another profile's library may still have the work under its old key: then it stays there as well.) */
export async function moveCover(from: string, to: string): Promise<void> { const b = await keptCover(from); if (!b) return; const stays = (await import('./tidy')).oursNow()(`mgc:${from}`); await db.setMeta(LIB + to, b); if (!stays) await db.deleteMeta(LIB + from); const n = await db.getMeta<unknown>(`${LIB}note:${from}`).catch(() => undefined); if (n) { await db.setMeta(`${LIB}note:${to}`, n); if (!stays) await db.deleteMeta(`${LIB}note:${from}`); } }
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
export const dropCover = (key: string): Promise<void> => Promise.all([db.deleteMeta(LIB + key), db.deleteMeta(`${LIB}note:${key}`), db.deleteMeta(LIB + OWN + key)]).then(() => undefined, () => undefined);

/** An address the page can show, shared by all who ask for the same picture and given back by `release`. */
const shown = new Map<string, { src: string; users: number; timer: number }>();
export async function pictureSrc(url: string, net?: Net): Promise<{ src: string; release: () => void }> {
  const blob = shown.has(url) ? null : await picture(url, net); let e = shown.get(url);
  if (!e) shown.set(url, (e = { src: URL.createObjectURL(blob ?? await picture(url, net)), users: 0, timer: 0 }));
  const mine = e; mine.users++; clearTimeout(mine.timer); let done = false;
  // (Let go a little later: a list scrolled back shows it again at once.)
  return { src: mine.src, release: () => { if (done) return; done = true; if (--mine.users > 0) return; mine.timer = setTimeout(() => { if (mine.users > 0) return; URL.revokeObjectURL(mine.src); if (shown.get(url) === mine) shown.delete(url); }, 30_000) as unknown as number; } };
}
