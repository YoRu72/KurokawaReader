// Every cover of one manga, whoever has it, as one set: MangaDex and MangaBaka know volumes and languages, AniList and the
// extensions show one picture each. A picture that two of them have is shown once. No screen here: views/manga/covers.ts
// draws it. What was answered is kept for a week, each asker's part on its own, so one that failed is asked again alone.
import { db } from '../db';
import type { EngineSource, MangaEngine } from './engine';
import { langTag, UNKNOWN } from './lang';
import { mbImages, mbOf } from './mangabaka';
import { mdCovers, type MdCover } from './mangadex';
import type { EditionId, Lang, Work } from './types';

export type CoverKind = 'volume' | 'back' | 'chapter' | 'other';
export type CoverRating = 'safe' | 'suggestive' | 'erotica' | 'explicit';
/** One picture as one of the askers gives it. `small` fills a card, `big` a screen, `full` is what is saved. */
export interface RawCover {
  /** 'md', 'mb', 'al', 'work' (the picture the work already shows), or a source's id. */
  from: string;
  /** Who that is, where a reader has to be told (an extension's name). */
  by?: string;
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
  /** Taken for the same picture only because it stands in the same place: to be checked once both can be seen. */
  guessed?: boolean;
}
export interface CoverSet { covers: Cover[]; kinds: { kind: CoverKind; n: number }[] }

/* ---------- the same picture? ---------- */
/** How many of the 64 bits differ. Measured on 1,800 pairs of real covers: the same picture 0–4, another edition's in the
 *  same place 14 and more; two volumes of one series can come as near as 0, so only covers of one place are compared
 *  this freely. */
export function hashFar(a: string, b: string): number {
  let n = 0; for (let i = 0; i < 16; i++) { let x = (parseInt(a[i] ?? '0', 16) ^ parseInt(b[i] ?? '0', 16)) & 15; while (x) { n += x & 1; x >>= 1; } }
  return n;
}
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

/* ---------- one set ---------- */
const KINDS: CoverKind[] = ['volume', 'back', 'chapter', 'other'];
/** An address without the size asked for: the same for every size of one picture. */
const picture = (u: string): string => (/(?:^|\.)mangabaka\.(?:dev|org)$/.test(hostOf(u)) ? u.slice(u.lastIndexOf('/') + 1) : u.replace(/\.(?:256|512)\.jpg$/, ''));
const hostOf = (u: string): string => { try { return new URL(u).hostname; } catch { return ''; } };
/** A picture's number: its address without the size; an extension's (its address is the engine's, new every session) by the
 *  extension it came from. */
const idOf = (r: RawCover): string => (/^(?:md|mb|al|work)$/.test(r.from) ? picture(r.full) : `src:${r.from}:${r.edition ?? ''}`);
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
}
export function coverSet(raws: readonly RawCover[], o: SetOpts = {}): CoverSet {
  const have = new Set(raws.map((r) => r.lang)); const out: Cover[] = []; const at = new Map<string, Cover[]>(); const loose: RawCover[] = [];
  const join = (c: Cover, r: RawCover, guessed: boolean): void => {
    if (!c.all.includes(r.from)) c.all.push(r.from);
    const id = idOf(r); if (!c.ids.includes(id)) c.ids.push(id);
    // (MangaDex says no size and no hash, MangaBaka both, and has a sharper copy for the screen.)
    if (!guessed && r.from === 'mb') c.big = r.big; c.hash ??= r.hash; if (!c.w && r.w) { c.w = r.w; c.h = r.h; } c.rating ??= r.rating; c.note ??= r.note; if (guessed) c.guessed = true;
  };
  const add = (r: RawCover): void => {
    const key = place(r); const id = idOf(r); const c: Cover = { ...r, all: [r.from], id, ids: [id] }; out.push(c); const l = at.get(key); if (l) l.push(c); else at.set(key, [c]);
  };
  for (const r0 of toVolumes(raws)) {
    if (r0.rating && o.allow && !o.allow(r0.rating)) continue;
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
  // (Those that show one picture and say nothing of it: AniList's, an extension's. Usually it is the first volume's.)
  for (const r of loose) {
    const pic = picture(r.full); let c = out.find((x) => picture(x.full) === pic); let far = ANYWHERE + 1;
    if (!c && r.hash) for (const x of out) if (x.hash) { const d = hashFar(x.hash, r.hash); if (d < far) { far = d; c = x; } }
    if (c) join(c, r, false); else add(r);
  }
  const rank = langRank(out, o.langs ?? []);
  out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || cmp(volumeOrder(a.volume), volumeOrder(b.volume)) || (a.volume ?? '').localeCompare(b.volume ?? '') || rank(a.lang) - rank(b.lang) || a.lang.localeCompare(b.lang));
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
/** The languages of `covers`, each with how many it has, in the order the choices stand in; the unnamed one is left out. */
export function languages(covers: readonly Cover[], first: readonly Lang[]): { lang: Lang; n: number }[] {
  const n = new Map<Lang, number>(); for (const c of covers) if (c.lang !== UNKNOWN) n.set(c.lang, (n.get(c.lang) ?? 0) + 1);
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
interface Saved { v: number; parts: Record<string, Part> }
/** Every key a work may have been known by: it gets a better one when another catalogue answers. */
const keysOf = (w: Pick<Work, 'key' | 'ids'>): string[] => [...new Set([w.key, ...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.md ?? []).map((m) => `md:${m}`), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : [])])];
const dbKey = (k: string): string => `mcv:${k}`;
async function readSaved(w: Work): Promise<Saved> {
  for (const k of keysOf(w)) { const s = await db.getMeta<Saved>(dbKey(k)).catch(() => undefined); if (s?.v === V) return s; }
  return { v: V, parts: {} };
}

export interface CoverAsk { set: CoverSet; busy: boolean; /** Who could not be reached: 'md', 'mb', 'al', or 'src' for an extension. */ failed: string[] }
export interface LoadOpts extends SetOpts {
  signal?: AbortSignal;
  /** Ask again even what is still fresh. */
  again?: boolean;
  /** The engine when it is running; null leaves the extensions out. */
  engine?: () => Promise<MangaEngine | null> | MangaEngine | null;
  /** The extensions that may be asked (not the ones for adults, while such things are hidden). */
  sources?: (all: EngineSource[]) => EngineSource[];
  now?: number;
}
/** What the extensions answered this session: their addresses belong to the engine's session and die with it. */
const fromSources = new Map<string, RawCover[]>();
export interface CoverLoad {
  /** Settled when everybody has answered or failed. */
  done: Promise<void>;
  /** The looks of a picture, learnt once it was drawn: two that were taken for one may part, or two become one. */
  learn(c: Cover, hash: string): void;
}
export function loadCovers(w: Work, on: (a: CoverAsk) => void, o: LoadOpts = {}): CoverLoad {
  const now = o.now ?? Date.now(); const parts = new Map<string, RawCover[]>(); const failed = new Set<string>(); let open = 1; let saved: Saved = { v: V, parts: {} }; const seen = new Map<string, string>();
  const live = (): boolean => !o.signal?.aborted;
  const ORDER = ['work', 'md', 'mb', 'al'];
  const raws = (): RawCover[] => [...parts.entries()].sort(([a], [b]) => rank(a) - rank(b)).flatMap(([, r]) => r).map((r) => (r.hash || !seen.has(r.full) ? r : { ...r, hash: seen.get(r.full)! }));
  const rank = (k: string): number => { const i = ORDER.indexOf(k); return i === 0 ? 99 : i < 0 ? 50 : i; };
  const tell = (): void => { if (live()) on({ set: coverSet(raws(), o), busy: open > 0, failed: [...failed] }); };
  const keep = (): void => { void db.setMeta(dbKey(w.key), saved).catch(() => undefined); };
  const part = async (key: string, ask: () => Promise<RawCover[]>): Promise<void> => {
    const old = saved.parts[key]; if (old) parts.set(key, old.raws);
    if (old && !o.again && now - old.at < WEEK) return;
    open++; try { const got = await ask(); if (!live()) return; parts.set(key, got); saved.parts[key] = { at: now, raws: got }; failed.delete(key); keep(); } catch { if (live()) failed.add(key); } finally { open--; tell(); }
  };
  const sources = async (): Promise<void> => {
    if (!w.sourceRefs.length || !o.engine) return; open++;
    try {
      const eng = await o.engine(); if (!eng || !live()) return;
      // (Without the list nobody can tell which are for adults: then none is asked.)
      let all: EngineSource[]; try { all = await eng.sources(); } catch { failed.add('src'); return; }
      const names = new Map((o.sources?.(all) ?? all).map((s) => [s.id, s.name] as const)); const line = w.sourceRefs.filter((r) => names.has(r.sourceId));
      const one = async (): Promise<void> => {
        for (let r = line.shift(); r && live(); r = line.shift()) {
          const key = `${r.sourceId}|${r.url}`; let got = o.again ? undefined : fromSources.get(key);
          if (!got) { try { const m = await eng.details(r.sourceId, r.url, o.signal); got = m.cover ? [{ from: r.sourceId, by: names.get(r.sourceId) ?? r.title, kind: 'other', lang: UNKNOWN, small: m.cover, big: m.cover, full: m.cover, ...(r.edition !== 'main' ? { edition: r.edition } : {}) }] : []; fromSources.set(key, got); } catch { if (live()) failed.add('src'); continue; } }
          if (got.length) { parts.set(`src:${key}`, got); tell(); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, line.length) }, one));
    } finally { open--; tell(); }
  };
  const done = (async () => {
    // (Something to look at from the first moment: the cover the work already shows.)
    if (w.cover) parts.set('work', [{ from: 'work', kind: 'other', lang: UNKNOWN, small: w.cover, big: w.cover, full: w.cover }]);
    saved = await readSaved(w); if (!live()) return;
    const net = { signal: o.signal }; const md = [...new Set([...(w.ids.md ?? []), ...w.editions.flatMap((e) => (e.md ? [e.md] : []))])];
    const jobs = [
      ...(md.length ? [part('md', async () => fromMangaDex(await mdCovers(md, net), w.editions))] : []),
      ...(w.ids.mb || w.ids.al ? [part('mb', async () => { const id = w.ids.mb ?? (await mbOf(w, net))?.ids.mb; return id ? fromMangaBaka(await mbImages(id, net)) : []; })] : []),
      ...(w.ids.al ? [part('al', () => anilistCover(w.ids.al!))] : []), sources(),
    ];
    open--; tell(); await Promise.all(jobs); tell();
  })();
  let soon = 0; let news = false;
  return { done, learn: (c, hash) => {
    if (seen.has(c.full)) return; seen.set(c.full, hash);
    // (Kept with the answer, so the next visit begins with what was learnt. Told together: a screen full of covers learns
    // a dozen at once.)
    for (const p of Object.values(saved.parts)) for (const r of p.raws) if (r.full === c.full && !r.hash) { r.hash = hash; news = true; }
    if (!soon) soon = setTimeout(() => { soon = 0; if (news) keep(); news = false; tell(); }, 300) as unknown as number;
  } };
}
async function anilistCover(id: number): Promise<RawCover[]> {
  const { gql } = await import('../anilist');
  const d = await gql<{ Media: { coverImage?: { large?: string | null; extraLarge?: string | null } | null; bannerImage?: string | null } | null }>('query ($id: Int) { Media(id: $id, type: MANGA) { coverImage { large extraLarge } bannerImage } }', { id }, false);
  const c = d.Media?.coverImage; const big = c?.extraLarge ?? c?.large; const b = d.Media?.bannerImage;
  return [...(big ? [{ from: 'al', by: 'AniList', kind: 'other' as const, lang: UNKNOWN, small: c?.large ?? big, big, full: big }] : []), ...(b ? [{ from: 'al', by: 'AniList', kind: 'other' as const, lang: UNKNOWN, small: b, big: b, full: b }] : [])];
}

/* ---------- the cover chosen for a work ---------- */
/** What was chosen, small enough to be read before a card is drawn. `kept`: its bytes are in the app's own store, because
 *  its address is the engine's and does not outlive the session. */
export interface ChosenCover { id: string; url: string; full: string; volume?: string; lang?: Lang; kept?: boolean }
const CHOSEN = 'kt.manga.covers'; const told = new Set<(key: string) => void>(); const urls = new Map<string, string>();
const readAll = (): Record<string, ChosenCover> => { try { return JSON.parse(localStorage.getItem(CHOSEN) ?? '{}') as Record<string, ChosenCover>; } catch { return {}; } };
/** The cover the reader chose for `w`; undefined: none, the work's own is shown. */
export function chosenCover(w: Pick<Work, 'key' | 'ids'>): ChosenCover | undefined { const all = readAll(); for (const k of keysOf(w)) if (all[k]) return all[k]; return undefined; }
/** Its address for a card: the chosen one, else the work's own. (An address of the web: fetched the way every poster is.) */
export async function coverUrlOf(w: Pick<Work, 'key' | 'ids' | 'cover'>): Promise<string | undefined> {
  const c = chosenCover(w); if (!c) return w.cover; if (!c.kept) return c.url;
  const had = urls.get(c.id); if (had) return had;
  const b = await db.getFile(`mcover:${w.key}`).catch(() => undefined); if (!b) return w.cover;
  const u = URL.createObjectURL(b); urls.set(c.id, u); return u;
}
/** Chooses `c` for the work (null: its own again). `bytes`: the picture itself, for one whose address will not last. */
export async function chooseCover(w: Pick<Work, 'key' | 'ids'>, c: ChosenCover | null, bytes?: Blob): Promise<void> {
  if (c && bytes) { await db.putFile(`mcover:${w.key}`, bytes); urls.delete(c.id); }
  const all = readAll(); for (const k of keysOf(w)) delete all[k];
  if (c) all[w.key] = { ...c, ...(bytes ? { kept: true } : {}) };
  localStorage.setItem(CHOSEN, JSON.stringify(all)); for (const f of told) f(w.key);
}
/** The kept picture of the chosen cover, for one that is taken back. */
export const chosenBytes = (w: Pick<Work, 'key'>): Promise<Blob | undefined> => db.getFile(`mcover:${w.key}`).catch(() => undefined);
/** Told with the work's key when its chosen cover changes; returns how to stop. */
export function onCoverChange(f: (key: string) => void): () => void { told.add(f); return () => { told.delete(f); }; }
