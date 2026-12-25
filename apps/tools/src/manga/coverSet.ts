// Every cover of one manga, whoever has it, as one set: MangaDex and MangaBaka know volumes and languages, AniList and the
// other catalogues (coverCatalogues.ts) show one picture each, and so does every entry of every extension (coverSources.ts).
// None of them is needed. A picture that two of them have is shown once, the best copy of it. No screen here:
// views/manga/covers.ts draws it. What was answered is kept for a week, each asker's part on its own, so one that failed is
// asked again alone.
import { db } from '../db';
import type { Feed } from './chapterFeed';
import type { Progress, SourceMemory } from './coverSources';
import type { EngineSource, MangaEngine } from './engine';
import { langMatch, langTag, UNKNOWN } from './lang';
import { mbImages, mbOf } from './mangabaka';
import { mdCovers, type MdCover } from './mangadex';
import type { MoreCover } from './moreTie';
import { moreCovers } from './moreVoices';
import { workPrivate } from './private';
import type { EditionId, Lang, Work } from './types';

export type CoverKind = 'volume' | 'back' | 'chapter' | 'other';
export type CoverRating = 'safe' | 'suggestive' | 'erotica' | 'explicit';
/** One picture as one of the askers gives it. `small` fills a card, `big` a screen, `full` is what is saved. */
export interface RawCover {
  /** 'md', 'mb', 'al', 'mu', 'kt', 'mal', 'work' (the picture the work already shows), 'kept' (the chosen one, when nobody
   *  gives it any more), or a source's id, or a database's of moreVoices.ts. */
  from: string;
  /** Who that is, where a reader has to be told (an extension's name). */
  by?: string;
  /** The extension's own address of the entry it is the picture of: one work may have several in the same place. */
  ref?: string;
  /** Its number, where the address does not say it (`idOf`). */
  id?: string;
  /** Which chapter or part of the work the entry is, when it is only one. */
  part?: number;
  /** Much wider than high: a banner. */
  wide?: boolean;
  /** Found while the page was open, in this order: it stands after those that were there. */
  late?: number;
  kind: CoverKind;
  volume?: string;
  lang: Lang;
  small: string;
  big: string;
  full: string;
  /** A 64-bit difference hash, 16 hex digits: nearly the same number for the same picture at any size. */
  hash?: string;
  w?: number;
  h?: number;
  rating?: CoverRating;
  /** What its asker says of it («3-in-1 omnibus»). */
  note?: string;
  edition?: EditionId;
}
export interface Cover extends RawCover {
  /** Which picture it is: the same from one visit to the next. */
  id: string;
  /** Its number at everybody who has it: what was chosen from one of them is found again when only another one answers. */
  ids: string[];
  /** Everybody who has this picture. */
  all: string[];
  /** Its copies as they were given, the shown one among them. */
  copies: RawCover[];
  /** The languages the entries with this picture are in, when nobody says more of it; the first one is `lang`. */
  langs?: Lang[];
  /** The chapters or parts it stands for: only when every one of its copies is of a part. */
  parts?: number[];
  /** Taken for the same picture only because it stands in the same place: to be checked once both can be seen. */
  guessed?: boolean;
}
export interface CoverSet { covers: Cover[]; kinds: { kind: CoverKind; n: number }[] }

/* ---------- the same picture? ---------- */
/** How many of the 64 bits differ. Measured on 1,800 pairs of real covers: the same picture 0–4, another edition's in the
 *  same place 14 and more; two volumes of one series can come as near as 0, so only covers of one place are compared
 *  this freely. */
export function hashFar(a: string, b: string): number { const [x0, x1] = halves(a), [y0, y1] = halves(b); return bits(x0 ^ y0) + bits(x1 ^ y1); }
/** (A long series has two thousand covers, and every extension's is held against all of them at each answer.) */
const read = new Map<string, readonly [number, number]>();
function halves(h: string): readonly [number, number] { let v = read.get(h); if (!v) { if (read.size > 20_000) read.clear(); read.set(h, (v = [parseInt(h.slice(0, 8), 16) | 0, parseInt(h.slice(8, 16), 16) | 0])); } return v; }
function bits(x: number): number { let v = x - ((x >>> 1) & 0x55555555); v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; }
const SAME_PLACE = 10; const ANYWHERE = 2;
/** The difference hash of a picture's pixels (RGBA), made the way MangaBaka makes its own — grey, down to 9 × 8 by the
 *  Lanczos filter of the Pillow library —, because a plain average ends 5 to 14 bits away from it. */
export function hashPixels(rgba: ArrayLike<number>, w: number, h: number): string {
  const grey = new Float32Array(w * h); for (let i = 0; i < grey.length; i++) grey[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000 | 0;
  const cols = squeeze(w, 9), rows = squeeze(h, 8); const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  const mid = new Float32Array(9 * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 9; x++) { const c = cols[x]; let v = 0; for (let k = 0; k < c.by.length; k++) v += grey[y * w + c.from + k] * c.by[k]; mid[y * 9 + x] = byte(v); }
  let out = ''; let nib = 0; let k = 0;
  for (let y = 0; y < 8; y++) {
    const r = rows[y]; const line = Array.from({ length: 9 }, (_, x) => { let v = 0; for (let i = 0; i < r.by.length; i++) v += mid[(r.from + i) * 9 + x] * r.by[i]; return byte(v); });
    for (let x = 0; x < 8; x++) { nib = nib * 2 + (line[x + 1] > line[x] ? 1 : 0); if (++k % 4 === 0) { out += nib.toString(16); nib = 0; } }
  }
  return out;
}
/** What each of `to` cells takes from `from` pixels: Lanczos with three lobes, stretched to the scale. */
function squeeze(from: number, to: number): { from: number; by: number[] }[] {
  const scale = from / to, fs = Math.max(1, scale), reach = 3 * fs; const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  return Array.from({ length: to }, (_, i) => {
    const mid = (i + 0.5) * scale; const a = Math.max(0, Math.floor(mid - reach + 0.5)), b = Math.min(from, Math.floor(mid + reach + 0.5)); const by: number[] = [];
    for (let x = a; x < b; x++) { const d = (x - mid + 0.5) / fs; by.push(Math.abs(d) < 3 ? sinc(d) * sinc(d / 3) : 0); }
    const sum = by.reduce((p, c) => p + c, 0); return { from: a, by: by.map((v) => v / sum) };
  });
}

/* ---------- what each asker calls things ---------- */
type Sizes = { x1?: string | null; x2?: string | null; x3?: string | null } | null;
/** What is used of MangaBaka's answer: more than its own shape names (the hash of the looks, the sharper sizes). */
export interface MbRow { index?: string | null; type?: string | null; language?: string | null; note?: string | null; content_rating?: string | null; hashes?: { dhash?: string | null; sha256?: string | null } | null; image?: { raw?: { url?: string | null; width?: number | null; height?: number | null } | null; x150?: Sizes; x250?: Sizes; x350?: Sizes } | null }
/** '01' → '1', '1.50' → '1.5'; what is no number stays as it is written. */
export const volumeKey = (v: string | number | null | undefined): string | undefined => { const s = String(v ?? '').trim(); if (!s || /^(?:none|null|n\/a)$/i.test(s)) return undefined; return /^\d+(?:\.\d+)?$/.test(s) ? String(Number(s)) : s; };
const RATING: Record<string, CoverRating> = { safe: 'safe', suggestive: 'suggestive', erotica: 'erotica', pornographic: 'explicit', explicit: 'explicit' };
export function fromMangaDex(rows: readonly Omit<MdCover, 'id'>[], editions: Work['editions'] = []): RawCover[] {
  return rows.map((r) => {
    const at = `https://uploads.mangadex.org/covers/${r.manga}/${r.file}`; const ed = editions.find((e) => e.md === r.manga)?.id; const vol = volumeKey(r.volume);
    return { from: 'md', kind: vol === undefined ? 'other' : 'volume', ...(vol !== undefined ? { volume: vol } : {}), lang: langTag(r.lang), small: `${at}.256.jpg`, big: `${at}.512.jpg`, full: at, ...(r.note ? { note: r.note } : {}), ...(ed && ed !== 'main' ? { edition: ed } : {}) };
  });
}
export function fromMangaBaka(rows: readonly MbRow[]): RawCover[] {
  return rows.flatMap((r): RawCover[] => {
    const i = r.image; if (!i) return []; const type = r.type ?? ''; const small = i.x150?.x3 ?? i.x250?.x2 ?? i.x350?.x1 ?? i.raw?.url; const big = i.x350?.x3 ?? i.raw?.url; if (!small || !big) return [];
    const kind: CoverKind = type === 'volume' ? 'volume' : /back/.test(type) ? 'back' : type === 'chapter' ? 'chapter' : 'other';
    const vol = kind === 'other' ? undefined : volumeKey(r.index); const hash = r.hashes?.dhash;
    return [{ from: 'mb', kind: kind !== 'other' && vol === undefined ? 'other' : kind, ...(vol !== undefined ? { volume: vol } : {}), lang: langTag(r.language), small, big, full: i.raw?.url ?? big,
      ...(hash && /^[0-9a-f]{16}$/.test(hash) ? { hash } : {}), ...(i.raw?.width && i.raw.height ? { w: i.raw.width, h: i.raw.height } : {}), ...(r.content_rating && RATING[r.content_rating] ? { rating: RATING[r.content_rating] } : {}), ...(r.note ? { note: r.note } : {}) }];
  });
}

export const fromMore = (rows: readonly MoreCover[]): RawCover[] => rows.map((r) => ({ from: r.from, by: r.by, id: r.full, kind: 'volume', volume: r.volume, lang: langTag(r.lang), small: r.small, big: r.big, full: r.full, ...(r.adult ? { rating: 'erotica' as const } : {}) }));

/* ---------- one set ---------- */
/** The stricter of what two askers say of one picture. */
const STRICT: CoverRating[] = ['safe', 'suggestive', 'erotica', 'explicit'];
const stricter = (a: CoverRating | undefined, b: CoverRating | undefined): CoverRating | undefined => (!a || (b && STRICT.indexOf(b) > STRICT.indexOf(a)) ? b : a);
const KINDS: CoverKind[] = ['volume', 'back', 'chapter', 'other'];
/** The picture's own address behind one the engine signed for this session (Pictures.kt), and whose it is. */
export function unsigned(url: string): { source: string; url: string } | null {
  const m = SIGNED.exec(url); if (!m) return null;
  try { const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[2].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))) as { url?: unknown }; return typeof j.url === 'string' ? { source: m[1], url: j.url } : null; } catch { return null; }
}
const SIGNED = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/i\/c\/(-?\d+)\/\d+\/([\w-]+)\/[\w-]+$/;
/** An address without the size asked for: the same for every size of one picture, also where an extension shows a
 *  catalogue's. (AniList has its sizes in folders.) */
const picture = (raw: string): string => { const u = unsigned(raw)?.url ?? raw, h = hostOf(u); return /(?:^|\.)mangabaka\.(?:dev|org)$/.test(h) ? u.slice(u.lastIndexOf('/') + 1) : /(?:^|\.)anilist\.co$/.test(h) ? u.replace(/\/(?:small|medium|large)\/([^/]+)$/, '/$1') : u.replace(/\.(?:256|512)\.jpg$/, ''); };
const hostOf = (u: string): string => /^https?:\/\/([^/:?#]+)/i.exec(u)?.[1].toLowerCase() ?? '';
/** A picture's number: its address without the size; an extension's (its address is the engine's, new every session) by the
 *  extension and the entry it came from. */
const CATALOGUE = /^(?:md|mb|al|mu|kt|mal|work|kept)$/;
const idOf = (r: RawCover): string => r.id ?? (CATALOGUE.test(r.from) ? picture(r.full) : `src:${r.from}:${r.edition ?? ''}:${r.ref ?? ''}`);
/** How good a copy is: upright before wide, then the larger one. Where nobody has told or measured it, what is usual there. */
const USUAL: Record<string, [number, number]> = { md: [1000, 1500], mb: [900, 1350], al: [460, 650], kt: [550, 780], mal: [420, 600], mu: [250, 360], work: [230, 330], kept: [1, 1] };
const worth = (r: RawCover): number => { const [w, h] = r.w && r.h ? [r.w, r.h] : USUAL[r.from] ?? [300, 420]; return (r.wide || w > h * 1.1 ? 0 : 1e9) + w * h; };

const place = (c: Pick<RawCover, 'kind' | 'volume' | 'lang' | 'edition'>): string => `${c.kind}|${c.volume ?? ''}|${c.lang}|${c.edition ?? ''}`;
/** A volume's number for the order; one without a number («Extra») after them all. */
export const volumeOrder = (v: string | undefined): number => { const n = v === undefined ? NaN : Number(v); return Number.isFinite(n) ? n : Infinity; };
/** «pt» and «zh» without a country are the ones nearly every such edition is in, when that one is there by its full name. */
const FOLD: Record<string, Lang> = { pt: 'pt-BR', zh: 'zh-Hans' };

/** Volume covers put under the number of the volume's first chapter (MangaBaka's Arabic ones: 1, 9, 18, 28…) go to their
 *  volume. Told by their looks: the same drawing in other languages is 4–15 bits away and the next volume 6 or more
 *  further; a picture that is on no volume is 16 and more from all of them. */
function toVolumes(raws: readonly RawCover[]): readonly RawCover[] {
  if (!raws.some((r) => r.kind === 'chapter' && r.hash)) return raws; const vols = raws.filter((r) => r.kind === 'volume' && r.hash);
  return raws.map((r) => {
    if (r.kind !== 'chapter' || !r.hash) return r; const near = new Map<string, number>();
    for (const v of vols) { const d = hashFar(v.hash!, r.hash); if (d < (near.get(v.volume!) ?? 65)) near.set(v.volume!, d); }
    const [a, b] = [...near].sort((x, y) => x[1] - y[1]); return a && a[1] <= 15 && (!b || b[1] - a[1] >= 6) ? { ...r, kind: 'volume' as const, volume: a[0] } : r;
  });
}

export interface SetOpts {
  /** The languages in the order they are to stand in; those not named come after, the ones with the most covers first. */
  langs?: readonly Lang[];
  /** Whether a picture rated so may be shown at all. */
  allow?: (r: CoverRating) => boolean;
  /** The catalogues speak of one volume, or of none: two pictures nearly alike are one drawing then. */
  single?: boolean;
  /** The cover the reader chose: it stays in the list when nobody who answers has it. */
  chosen?: RawCover & { id: string };
}
/** «One volume» as the catalogues say it. */
export const oneVolume = (w: Pick<Work, 'volumes' | 'format'>): boolean => w.volumes === 1 || w.format === 'oneshot';
export function coverSet(raws: readonly RawCover[], o: SetOpts = {}): CoverSet {
  const have = new Set(raws.map((r) => r.lang)); let out: Cover[] = []; const at = new Map<string, Cover[]>(); const loose: RawCover[] = [];
  const join = (c: Cover, r: RawCover, guessed: boolean): void => {
    if (!c.all.includes(r.from)) c.all.push(r.from); c.copies.push(r);
    const id = idOf(r); if (!c.ids.includes(id)) c.ids.push(id);
    // (MangaDex says no size and no hash, MangaBaka both, and has a sharper copy for the screen.)
    if (!guessed && r.from === 'mb') c.big = r.big; c.hash ??= r.hash; if (!c.w && r.w) { c.w = r.w; c.h = r.h; } const hard = stricter(c.rating, r.rating); if (hard) c.rating = hard; c.note ??= r.note; if (guessed) c.guessed = true;
  };
  const add = (r: RawCover): Cover => {
    const key = place(r); const id = idOf(r); const c: Cover = { ...r, all: [r.from], copies: [r], id, ids: [id] }; out.push(c); const l = at.get(key); if (l) l.push(c); else at.set(key, [c]); return c;
  };
  for (const r0 of toVolumes(raws)) {
    const r = FOLD[r0.lang] && have.has(FOLD[r0.lang]) ? { ...r0, lang: FOLD[r0.lang] } : r0;
    if (r.volume === undefined && !['md', 'mb'].includes(r.from)) { loose.push(r); continue; }
    const there = at.get(place(r)) ?? [];
    if (there.some((c) => c.full === r.full)) continue;
    const same = r.hash ? there.find((c) => c.hash && hashFar(c.hash, r.hash!) <= SAME_PLACE) : undefined;
    if (same) { join(same, r, false); continue; }
    // (One of them cannot say what its picture looks like yet: the same place is taken for the same picture, once per asker.)
    const guess = there.find((c) => (!c.hash || !r.hash) && !c.all.includes(r.from)); if (guess) { join(guess, r, true); continue; }
    add(r);
  }
  // (Those that show one picture and say nothing of it: AniList's, an extension's. Usually it is the first volume's. A work
  // of one volume has one drawing in ten sizes and crops, so there they are compared as freely as covers of one place. With
  // more volumes the next one can look as near, and so can the next chapter: there only what is hardly different is one.)
  const free = o.single && !raws.some((r) => r.volume !== undefined) ? SAME_PLACE : ANYWHERE; const pics = new Map<string, Cover>(), named = new Map<string, Cover>(); for (const c of out) { for (const r of c.copies) pics.set(picture(r.full), c); for (const i of c.ids) if (!named.has(i)) named.set(i, c); }
  const seen: [number, number, Cover][] = []; const saw = (c: Cover, r: RawCover): void => { if (r.hash) seen.push([...halves(r.hash), c]); }; for (const c of out) for (const r of c.copies) saw(c, r);
  const like = (r: RawCover): Cover | undefined => {
    let best: Cover | undefined; let far = 65; if (!r.hash) return undefined; const [p, q] = halves(r.hash);
    for (const [x, y, c] of seen) { const d = bits(x ^ p) + bits(y ^ q); if (d < far && d <= (c.parts && r.part !== undefined && !c.parts.includes(r.part) ? ANYWHERE : free)) { far = d; best = c; } } return best;
  };
  const mine = new Set<Cover>();
  const put = (r: RawCover): void => {
    const pic = picture(r.full), id = idOf(r); let c = named.get(id) ?? pics.get(pic) ?? like(r);
    if (!c) { c = add(r); named.set(id, c); saw(c, r); mine.add(c); if (r.lang !== UNKNOWN) c.langs = [r.lang]; if (r.part !== undefined) c.parts = [r.part]; pics.set(pic, c); return; }
    join(c, r, false); pics.set(pic, c); named.set(id, c); saw(c, r); if (!mine.has(c)) return;
    // (All of them only show it: the best copy is drawn, what the entries say of themselves is gathered.)
    if (r.lang !== UNKNOWN && !c.langs?.includes(r.lang)) { c.langs = [...(c.langs ?? []), r.lang]; c.lang = c.langs[0]; }
    if (c.parts && r.part !== undefined) { if (!c.parts.includes(r.part)) c.parts = [...c.parts, r.part].sort((x, y) => x - y); } else if (r.from !== 'kept') delete c.parts;
    if (r.late === undefined) delete c.late;
    const top = c.copies.reduce((x, y) => (worth(y) > worth(x) ? y : x)); for (const k of ['from', 'by', 'ref', 'small', 'big', 'full', 'w', 'h', 'wide', 'edition', 'note'] as const) if (top[k] === undefined) delete c[k]; else (c as unknown as Record<string, unknown>)[k] = top[k];
  };
  for (const r of loose) put(r);
  const x = o.chosen; if (x && !out.some((c) => c.ids.includes(x.id))) { const c = x.volume === undefined ? null : out.find((y) => y.kind === x.kind && y.volume === x.volume && y.lang === x.lang && y.hash && x.hash && hashFar(y.hash, x.hash) <= SAME_PLACE) ?? add(x); if (!c) put(x); else if (c.id !== x.id) join(c, x, false); }
  // (Left out only now: a picture that one asker calls unfit is so for the others too, who say nothing of it.)
  if (o.allow) out = out.filter((c) => !c.rating || o.allow!(c.rating));
  const rank = langRank(out, o.langs ?? []);
  // (Without a volume: the catalogues' own picture of the work first, then by language, part and extension; a banner last.)
  const first = (c: Cover): number => (c.volume !== undefined ? 1 : c.wide || (c.w && c.h && c.w > c.h * 1.1) ? 3 : !mine.has(c) ? 1 : c.all.some((f) => CATALOGUE.test(f) && f !== 'kept') ? 0 : 1);
  out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || cmp(volumeOrder(a.volume), volumeOrder(b.volume)) || (a.volume ?? '').localeCompare(b.volume ?? '') || first(a) - first(b) || (a.late ?? 0) - (b.late ?? 0) || rank(a.lang) - rank(b.lang) || a.lang.localeCompare(b.lang)
    || (mine.has(a) && mine.has(b) ? (a.parts?.[0] ?? 0) - (b.parts?.[0] ?? 0) || (a.by ?? '').localeCompare(b.by ?? '') : 0));
  return { covers: out, kinds: KINDS.map((kind) => ({ kind, n: out.filter((c) => c.kind === kind).length })).filter((k) => k.n) };
}
const cmp = (a: number, b: number): number => (a === b ? 0 : a < b ? -1 : 1);
function langRank(list: readonly Cover[], first: readonly Lang[]): (l: Lang) => number {
  const n = new Map<Lang, number>(); for (const c of list) n.set(c.lang, (n.get(c.lang) ?? 0) + 1);
  const rest = [...n.keys()].sort((a, b) => (a === UNKNOWN ? 1 : 0) - (b === UNKNOWN ? 1 : 0) || n.get(b)! - n.get(a)! || a.localeCompare(b));
  const order = [...orderOf(rest, first)]; return (l) => { const i = order.indexOf(l); return i < 0 ? order.length : i; };
}
/** `have` with the wanted ones first: exactly, then the same language elsewhere ('es' brings 'es-419' after it). */
function orderOf(have: readonly Lang[], first: readonly Lang[]): Set<Lang> {
  const out = new Set<Lang>(); const base = (l: Lang): string => l.split('-')[0];
  for (const f of first) { const tag = langTag(f); if (have.includes(tag)) out.add(tag); for (const l of have) if (base(l) === base(tag) && tag !== UNKNOWN) out.add(l); }
  for (const l of have) out.add(l); return out;
}
/** The languages a cover is there for. */
export const langsOf = (c: Pick<Cover, 'lang' | 'langs'>): readonly Lang[] => (c.langs?.length ? c.langs : [c.lang]);
/** The languages of `covers`, each with how many it has, in the order the choices stand in; the unnamed one is left out. */
export function languages(covers: readonly Cover[], first: readonly Lang[]): { lang: Lang; n: number }[] {
  const n = new Map<Lang, number>(); for (const c of covers) for (const l of langsOf(c)) if (l !== UNKNOWN) n.set(l, (n.get(l) ?? 0) + 1);
  const rest = [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || a.localeCompare(b));
  return [...orderOf(rest, first)].map((lang) => ({ lang, n: n.get(lang)! }));
}
/** The covers in the parts a list is drawn in: one for each volume (chapter), and one for what has none. */
export function byVolume(covers: readonly Cover[]): { volume?: string; covers: Cover[] }[] {
  const out: { volume?: string; covers: Cover[] }[] = [];
  for (const c of covers) { const l = out[out.length - 1]; if (l && l.volume === c.volume) l.covers.push(c); else out.push({ ...(c.volume !== undefined ? { volume: c.volume } : {}), covers: [c] }); }
  return out;
}

/* ---------- asking everybody ---------- */
const WEEK = 7 * 86400e3; const V = 1;
interface Part { at: number; raws: RawCover[] }
interface Saved { v: number; parts: Record<string, Part>; /** What the extensions have (coverSources.ts). */ src?: SourceMemory }
/** Every key a work may have been known by: it gets a better one when another catalogue answers. */
const keysOf = (w: Pick<Work, 'key' | 'ids'>): string[] => [...new Set([w.key, ...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.md ?? []).map((m) => `md:${m}`), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : [])])];
const dbKey = (k: string): string => `mcv:${k}`;
async function readSaved(w: Work): Promise<Saved> {
  for (const k of keysOf(w)) { const s = await db.getMeta<Saved>(dbKey(k)).catch(() => undefined); if (s?.v === V) return s; }
  return { v: V, parts: {} };
}

export interface CoverAsk {
  set: CoverSet; busy: boolean; /** Who could not be reached: a catalogue's short name, or 'src' for an extension. */ failed: string[];
  /** The extensions still being asked by the work's names; unset when there are none to ask. */ more?: Progress;
}
export interface LoadOpts extends Omit<SetOpts, 'single' | 'chosen'> {
  signal?: AbortSignal;
  /** Ask again even what is still fresh. */
  again?: boolean;
  /** The reader asks for what failed: an extension that rests is asked too. */
  tap?: boolean;
  /** The engine when it is running; null leaves the extensions out. */
  engine?: () => Promise<MangaEngine | null> | MangaEngine | null;
  /** The extensions that may be asked (not the ones for adults, while such things are hidden). */
  sources?: (all: EngineSource[]) => EngineSource[];
  /** How many of them at once. */
  atOnce?: number;
  /** What the work's own page knows by now of the extensions that have it. */
  feed?: () => Feed | null;
  now?: number;
}
export interface CoverLoad {
  /** Settled when all who were known to have it have answered or failed. */
  done: Promise<void>;
  /** … and the other extensions too. */
  all: Promise<void>;
  /** Also the extensions in the languages the reader does not read. */
  rest(): void;
  /** The looks of a picture, learnt once it was drawn, and its size: two that were taken for one may part, or two become one. */
  learn(c: Cover, hash: string, w?: number, h?: number): void;
}
export function loadCovers(w: Work, on: (a: CoverAsk) => void, o: LoadOpts = {}): CoverLoad {
  const now = o.now ?? Date.now(); const parts = new Map<string, RawCover[]>(); const failed = new Set<string>(); let open = 1; let saved: Saved = { v: V, parts: {} }; const seen = new Map<string, { hash: string; w?: number; h?: number }>(); let more: Progress | undefined, late = 0, chosen: SetOpts['chosen'], src: ReturnType<typeof import('./coverSources').askSources> | undefined;
  const stop = o.signal ?? new AbortController().signal; const live = (): boolean => !stop.aborted; const single = oneVolume(w);
  const ORDER = ['work', 'md', 'mb', 'al', 'kt', 'mu', 'mal', 'more']; const rank = (k: string): number => { const i = ORDER.indexOf(k); return i === 0 ? 99 : i < 0 ? 50 : i; };
  const looks = (r: RawCover): RawCover => { const x = seen.get(r.full); return !x || r.hash ? r : { ...r, hash: x.hash, ...(x.w && !r.w ? { w: x.w, h: x.h } : {}) }; };
  const raws = (): RawCover[] => [...parts.entries()].sort(([a], [b]) => rank(a) - rank(b) || (rank(a) === 50 ? (a < b ? -1 : 1) : 0)).flatMap(([, r]) => r).map(looks);
  let later: ReturnType<typeof setTimeout> | undefined; const tell = (): void => { clearTimeout(later); later = undefined; if (live()) on({ set: coverSet(raws(), { ...o, single, chosen: chosen && (looks(chosen) as typeof chosen) }), busy: open > 0, failed: [...failed], ...(more ? { more } : {}) }); };
  // (A dozen extensions answer in one moment: drawn together. Those found by name come for a minute: a few times a second.)
  const soonTell = (): void => { later ??= setTimeout(tell, open > 0 ? 60 : 300); };
  /** (Nobody is asked any more: what waits to be told is told.) */
  const last = (): void => { if (later) tell(); };
  let writing: ReturnType<typeof setTimeout> | undefined; const keep = (): void => { clearTimeout(writing); writing = undefined; void db.setMeta(dbKey(w.key), saved).catch(() => undefined); };
  const part = async (key: string, ask: () => Promise<RawCover[]>): Promise<void> => {
    const old = saved.parts[key]; if (old) parts.set(key, old.raws);
    if (old && !o.again && now - old.at < WEEK) return;
    open++; try { const got = await ask(); if (!live()) return; parts.set(key, got); saved.parts[key] = { at: now, raws: got }; failed.delete(key); keep(); } catch { if (live()) failed.add(key); } finally { open--; tell(); }
  };
  /** The extensions. Their first answers hold `done` back, the search among the others does not. */
  const sources = async (): Promise<void> => {
    if (!o.engine) return; open++; let ended = false; let free: () => void = () => undefined; const first = new Promise<void>((r) => { free = r; }); const settle = (): void => { if (!ended) { ended = true; open--; tell(); free(); } };
    try {
      const eng = await o.engine(); if (!eng || !live()) return; const S = await import('./coverSources'); if (!live()) return;
      if (w.cover) { const x = unsigned(w.cover); if (x) void S.showable(eng, x.source, x.url, stop).then((u) => { if (u) { parts.set('work', own(u)); soonTell(); } }); }
      src = S.askSources({
        work: w, engine: eng, memory: (saved.src ??= S.newMemory()), signal: stop, now, tap: o.tap, again: o.again, atOnce: o.atOnce, only: o.sources, feed: o.feed,
        got: (key, r, after) => { parts.set(`src:${key}`, [after ? { ...r, late: ++late } : r]); soonTell(); }, failed: () => { failed.add('src'); }, kept: () => { writing ??= setTimeout(keep, 400); }, on: (p) => { more = p.of || p.rest ? p : undefined; soonTell(); }, settled: settle,
      });
      const flush = (): void => { if (writing) keep(); }; stop.addEventListener('abort', flush, { once: true }); others = src.done.catch(() => { failed.add('src'); }).then(() => { flush(); settle(); last(); }); await first;
    } catch { if (live()) failed.add('src'); } finally { settle(); }
  };
  const own = (u: string): RawCover[] => [{ from: 'work', kind: 'other', lang: UNKNOWN, small: u, big: u, full: u }];
  let others: Promise<void> = Promise.resolve();
  const done = (async () => {
    // (Something to look at from the first moment: the cover the work already shows. One the engine signed on another day
    // is signed anew first.)
    if (w.cover && !SIGNED.test(w.cover)) parts.set('work', own(w.cover));
    saved = await readSaved(w); chosen = await chosenRaw(w); if (!live()) return;
    const net = { signal: o.signal, quiet: () => workPrivate(w) }; const md = [...new Set([...(w.ids.md ?? []), ...w.editions.flatMap((e) => (e.md ? [e.md] : []))])]; const { coverAskers } = await import('./coverCatalogues'); if (!live()) return;
    const jobs = [
      ...(md.length ? [part('md', async () => fromMangaDex(await mdCovers(md, net), w.editions))] : []),
      ...(w.ids.mb || w.ids.al ? [part('mb', async () => { const id = w.ids.mb ?? (await mbOf(w, net))?.ids.mb; return id ? fromMangaBaka(await mbImages(id, net)) : []; })] : []),
      ...(w.ids.al ? [part('al', () => anilistCover(w.ids.al!))] : []), ...coverAskers(w).map(([key, ask]) => part(key, () => ask(net))), sources(),
    ];
    open--; tell(); await Promise.all(jobs);
    // (Then the volumes that neither has in the language it was made in. What the databases say is kept by themselves, not
    // here: one may be switched off tomorrow. That one is away is nothing to tell, they only add.)
    const has = new Set([...(parts.get('md') ?? []), ...(parts.get('mb') ?? [])].filter((r) => r.kind === 'volume' && !!r.volume && !!w.origin && langMatch(r.lang, w.origin) > 0).map((r) => r.volume!)); if (live()) { open++; const got = await moreCovers(w, has, net).catch(() => []); open--; if (got.length) parts.set('more', fromMore(got)); } tell();
  })();
  let soon = 0; let news = false;
  return { done, all: done.then(() => others), rest: () => { void src?.rest().then(last); }, learn: (c, hash, wide, high) => {
    if (seen.has(c.full)) return; seen.set(c.full, { hash, ...(wide && high && !CATALOGUE.test(c.from) ? { w: wide, h: high } : {}) });
    // (Kept with the answer, so the next visit begins with what was learnt. Told together: a screen full of covers learns
    // a dozen at once.)
    for (const p of Object.values(saved.parts)) for (const r of p.raws) if (r.full === c.full && !r.hash) { r.hash = hash; news = true; }
    const k = c.ref !== undefined ? saved.src?.had[`${c.from}|${c.ref}`] : undefined; if (k && !k.hash) { Object.assign(k, seen.get(c.full)); news = true; }
    if (!soon) soon = setTimeout(() => { soon = 0; if (news) keep(); news = false; tell(); }, 300) as unknown as number;
  } };
}
async function anilistCover(id: number): Promise<RawCover[]> {
  const { gql } = await import('../anilist');
  const d = await gql<{ Media: { coverImage?: { large?: string | null; extraLarge?: string | null } | null; bannerImage?: string | null } | null }>('query ($id: Int) { Media(id: $id, type: MANGA) { coverImage { large extraLarge } bannerImage } }', { id }, false);
  const c = d.Media?.coverImage; const big = c?.extraLarge ?? c?.large; const b = d.Media?.bannerImage;
  return [...(big ? [{ from: 'al', by: 'AniList', kind: 'other' as const, lang: UNKNOWN, small: c?.large ?? big, big, full: big }] : []), ...(b ? [{ from: 'al', by: 'AniList', kind: 'other' as const, lang: UNKNOWN, small: b, big: b, full: b, wide: true }] : [])];
}

/* ---------- the cover chosen for a work ---------- */
/** What was chosen, small enough to be read before a card is drawn. `kept`: its bytes are in the app's own store, because
 *  its address is the engine's and does not outlive the session. The rest is what the list says of it, for the day on which
 *  nobody who answers has it. */
export interface ChosenCover extends Partial<Pick<RawCover, 'from' | 'by' | 'kind' | 'part' | 'hash' | 'rating' | 'w' | 'h' | 'edition' | 'wide'>> { id: string; url: string; full: string; volume?: string; lang?: Lang; kept?: boolean }
export function chosenOf(c: Cover): ChosenCover {
  const x: ChosenCover = { id: c.id, url: c.big, full: c.full, from: c.from, by: c.by, kind: c.kind, part: c.parts?.length === 1 ? c.parts[0] : undefined, hash: c.hash, rating: c.rating, w: c.w, h: c.h, edition: c.edition, wide: c.wide, volume: c.volume, lang: c.lang === UNKNOWN ? undefined : c.lang };
  for (const k of Object.keys(x) as (keyof ChosenCover)[]) if (x[k] === undefined) delete x[k]; return x;
}
/** The chosen one as one more answer. Null: none, or its picture is lost. */
async function chosenRaw(w: Pick<Work, 'key' | 'ids' | 'cover'>): Promise<(RawCover & { id: string }) | undefined> {
  const x = chosenCover(w); if (!x) return undefined; if (x.kept && !(await keptOf(w))) return undefined; const u = x.kept ? (await coverUrlOf(w))! : x.url; const { id, url: _u, full, kept, from, volume, lang, ...more } = x;
  return { ...more, id, from: from && CATALOGUE.test(from) ? from : 'kept', kind: x.kind ?? (volume !== undefined ? 'volume' : 'other'), ...(volume !== undefined ? { volume } : {}), lang: lang ?? UNKNOWN, small: u, big: u, full: kept ? u : full };
}
const CHOSEN = 'kt.manga.covers'; const told = new Set<(key: string) => void>(); const urls = new Map<string, string>();
/** (Asked for every card of a page: read anew only when it has changed.) */
let rawAll = '{}', readAs: Readonly<Record<string, ChosenCover>> = {};
const readAll = (): Readonly<Record<string, ChosenCover>> => { const raw = localStorage.getItem(CHOSEN) ?? '{}'; if (raw !== rawAll) { rawAll = raw; try { readAs = (JSON.parse(raw) ?? {}) as Record<string, ChosenCover>; } catch { readAs = {}; } } return readAs; };
const fileKey = (k: string): string => `mcover:${k}`;
/** Its bytes, under whichever key the work had when it was chosen. */
async function keptOf(w: Pick<Work, 'key' | 'ids'>): Promise<Blob | undefined> { const all = readAll(); const k = keysOf(w).find((x) => all[x]); return k === undefined ? undefined : db.getFile(fileKey(k)).catch(() => undefined); }
/** The cover the reader chose for `w`; undefined: none, the work's own is shown. */
export function chosenCover(w: Pick<Work, 'key' | 'ids'>): ChosenCover | undefined { const all = readAll(); for (const k of keysOf(w)) if (all[k]) return all[k]; return undefined; }
/** Its address for a card: the chosen one, else the work's own. (An address of the web: fetched the way every poster is.) */
export async function coverUrlOf(w: Pick<Work, 'key' | 'ids' | 'cover'>): Promise<string | undefined> {
  const c = chosenCover(w); if (!c) return w.cover; if (!c.kept) return c.url;
  const k = `${w.key}|${c.id}`; const had = urls.get(k); if (had) return had;
  const b = await keptOf(w); if (!b) return w.cover;
  const u = urls.get(k) ?? URL.createObjectURL(b); urls.set(k, u); return u;
}
/** Chooses `c` for the work (null: its own again). `bytes`: the picture itself, for one whose address will not last. */
export async function chooseCover(w: Pick<Work, 'key' | 'ids'>, c: ChosenCover | null, bytes?: Blob): Promise<void> {
  if (c && bytes) { await db.putFile(fileKey(w.key), bytes); urls.delete(`${w.key}|${c.id}`); }
  const all = { ...readAll() }; for (const k of keysOf(w)) delete all[k];
  if (c) all[w.key] = { ...c, ...(bytes ? { kept: true } : {}) };
  localStorage.setItem(CHOSEN, JSON.stringify(all)); for (const f of told) f(w.key);
}
/** The kept picture of the chosen cover, for one that is taken back. */
export const chosenBytes = (w: Pick<Work, 'key' | 'ids'>): Promise<Blob | undefined> => keptOf(w);
/** Told with the work's key when its chosen cover changes; returns how to stop. */
export function onCoverChange(f: (key: string) => void): () => void { told.add(f); return () => { told.delete(f); }; }
