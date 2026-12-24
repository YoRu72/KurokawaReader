// The cover of a work in its box, the same way on every screen: the copy kept here at once, else looked for (manga/coverOf.ts)
// as soon as the box has stood on the screen a moment, and given up when it is scrolled away. The box keeps its size and
// what it shows meanwhile (a letter, a colour); the picture fades in, and a better one that comes later takes its place
// without a jump. A card shows the small copy the library keeps; only the work's own page (`full`) puts the picture itself
// over it, once that has come. Whether it may be seen as it is, is the policy's word.
import { h } from '../../ui/dom';
import { bareWork, covers, renewCovers, type CoverWork, type Got, type Subject } from '../../manga/coverOf';
import { dropCopy, keepOwn, ownCopy, picture, pictureHere, putPicture } from '../../manga/covers';
import { chosenBytes, chosenCover, onCoverChange } from '../../manga/coverSet';
import { infoOf } from '../../manga/known';
import { libraryPort } from '../../manga/library';
import { coverOf, onPolicyChange, type Place } from '../../manga/policy';
import { onRated } from '../../manga/rating';
import { keysOf } from '../../manga/works';

export interface CoverOpts { place?: Place; /** Other keys it may be kept under. */ keys?: readonly string[]; /** The reader's own choice, when it is at hand: it is looked up otherwise. */ own?: string | null; alt?: string; /** Whether it may be seen, when the list has asked already. */ how?: 'show' | 'blur' | 'none'; /** Told when nobody has one. */ none?: () => void; /** Large, on the work's own page: the small copy at once, the picture itself after it. */ full?: boolean }
interface Shown { ask: { work: CoverWork } & CoverOpts; id: string; src?: string; stop?: () => void; still?: number; /** The large one is drawn, or on its way. */ big?: { src?: string; off: AbortController }; seen: boolean; /** Just beyond the screen: after those on it. */ below?: boolean }
const MOST = 400; const pics = new Map<string, { src: string; by: Got['by'] | 'own'; mixed?: boolean }>(); const boxes = new WeakMap<HTMLElement, Shown>(); const near = new Set<HTMLElement>(); const nobody = new Map<string, number>(), asked = new Set<string>();

/* ---------- which works are the library's ---------- */
let shelf: { at: number; m: Map<string, string> } | null = null;
function libraryKey(w: CoverWork, more: readonly string[] = []): string | undefined {
  if (!shelf || Date.now() - shelf.at > 20_000) { const m = new Map<string, string>(); for (const e of libraryPort.all()) for (const k of [e.workKey, ...keysOf(e.work)]) if (!m.has(k)) m.set(k, e.workKey); shelf = { at: Date.now(), m }; }
  for (const k of [...keysOf(w), ...more]) { const x = shelf.m.get(k); if (x) return x; } return undefined;
}
if (typeof window !== 'undefined') { window.addEventListener('kt-manga-lib', () => { shelf = null; for (const el of near) { const s = boxes.get(el); if (s?.src) veil(el, s, pics.get(s.id)?.mixed); } }); window.addEventListener('online', () => { nobody.clear(); for (const el of near) begin(el); }); onPolicyChange(() => { shelf = null; nobody.clear(); asked.clear(); for (const p of pics.values()) URL.revokeObjectURL(p.src); pics.clear(); all().forEach(bare); for (const el of near) begin(el); }); window.addEventListener('kt-manga-cover-gone', (e) => { const id = String((e as CustomEvent<string>).detail), had = pics.get(id); pics.delete(id); if (had) URL.revokeObjectURL(had.src); for (const el of all(id)) { bare(el); boxes.get(el)?.ask.none?.(); } }); onCoverChange((k) => anew(libraryKey(bareWork(k, '')) ?? k)); window.addEventListener('kt-manga-cover', (e) => anew(String((e as CustomEvent<string>).detail))); }
// (Somebody has said who a work is for: its veil is lifted where it stands, or its picture goes.)
if (typeof window !== 'undefined') onRated(() => { for (const el of all()) { const s = boxes.get(el); if (s && veil(el, s, pics.get(s.id)?.mixed) && !s.src && near.has(el)) begin(el); } });
const subject = (a: Shown['ask']): Subject => { const lib = libraryKey(a.work, a.keys), key = lib ?? a.work.key; const work = lib ? { ...(libraryPort.get(lib)?.work ?? a.work), ...(a.work.cover && !libraryPort.get(lib)?.work.cover ? { cover: a.work.cover } : {}) } : a.work; return { key, work, ...(lib ? { lib: true } : {}), keys: [...new Set([a.work.key, ...(a.keys ?? [])])].filter((k) => k !== key) }; };

/* ---------- drawing ---------- */
const all = (id?: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(id === undefined ? '[data-cov]' : `[data-cov="${CSS.escape(id)}"]`)];
/** The picture goes; what stood there without one is there again. */
function bare(el: HTMLElement): void { const s = boxes.get(el); if (!s) return; s.stop?.(); s.stop = s.src = undefined; small(s); el.querySelector(':scope > img')?.remove(); el.classList.remove('in', 'blur', 'cov-blur'); }
/** How it may be seen, by what is known now of the work and of who gave the picture. False: not at all. */
function veil(el: HTMLElement, s: Shown, mixed?: boolean): boolean {
  const w = libraryPort.get(s.id)?.work ?? s.ask.work, how = s.ask.how === 'blur' ? 'blur' : coverOf({ ...w, ...(mixed ? { mixed: true } : {}), mine: true }, s.ask.place ?? 'library'), blur = how === 'blur';
  if (how === 'none') { bare(el); return false; } if (blur && !el.matches('.ml-cover, .mgs-art')) css(); el.classList.toggle('blur', blur); el.classList.toggle('cov-blur', blur && !el.matches('.ml-cover, .mgs-art')); return true;
}
/** The large picture is let go of. */
function small(s: Shown): void { const b = s.big; s.big = undefined; b?.off.abort(); if (b?.src) setTimeout(() => URL.revokeObjectURL(b.src!), 4000); }
/** The picture itself over the small copy that stands there: in the same place, once it is ready to be drawn. */
async function large(el: HTMLElement, s: Shown): Promise<void> {
  if (!s.ask.full || s.big || !s.src) return; const off = new AbortController(), big: NonNullable<Shown['big']> = (s.big = { off });
  try {
    const own = await choice(s), b = own ? await own.get() : await (await covers()).full(subject(s.ask), off.signal, { get: pictureHere, put: putPicture }); if (!b || off.signal.aborted || boxes.get(el) !== s) return;
    const src = (big.src = URL.createObjectURL(b)), i = new Image(); i.src = src; await i.decode(); const now = el.querySelector<HTMLImageElement>(':scope > img'); if (!off.signal.aborted && now && s.src && el.isConnected && veil(el, s, pics.get(s.id)?.mixed)) { now.src = src; el.dataset.full = ''; }
  } catch { /* the small one stays */ }
}
function put(el: HTMLElement, src: string, fade: boolean): void {
  const s = boxes.get(el); if (!s || !veil(el, s, pics.get(s.id)?.mixed) || s.src === src) return; s.src = src; const old = el.querySelector<HTMLImageElement>(':scope > img');
  if (s.ask.full) { small(s); delete el.dataset.full; setTimeout(() => void large(el, s), 0); }
  if (old?.classList.contains('in')) { const i = new Image(); i.src = src; const go = (): void => { if (s.src === src && el.dataset.full === undefined) old.src = src; }; void (i.decode ? i.decode().then(go, go) : go()); return; }
  old?.remove(); const i = h('img', { src, alt: s.ask.alt ?? '', draggable: 'false', decoding: 'async', class: fade ? null : 'in' }) as HTMLImageElement; if (!fade) el.classList.add('in'); else i.addEventListener('load', () => { i.classList.add('in'); el.classList.add('in'); }, { once: true });
  i.addEventListener('error', () => { i.remove(); if (s.src === src) s.src = undefined; void spoilt(s, src); }, { once: true }); el.append(i);
}
/** Bytes that are no picture any more (written while the disk was full, or half): the copy goes and the cover is fetched
 *  again, by the address it had; once, so that a picture nobody can draw is not asked for without end. */
const thrown = new Set<string>();
async function spoilt(s: Shown, src: string): Promise<void> {
  const { id } = s; if (pics.get(id)?.src !== src || thrown.has(id)) return; thrown.add(id); pics.delete(id); URL.revokeObjectURL(src);
  await dropCopy([id, ...(s.ask.keys ?? [])]); asked.delete(id); for (const el of near) { const x = boxes.get(el); if (x?.id !== id) continue; x.stop?.(); x.stop = x.src = undefined; begin(el); }
}
function hold(id: string, b: Blob, by: Got['by'] | 'own', mixed?: boolean): string {
  const had = pics.get(id); pics.delete(id); const src = URL.createObjectURL(b); pics.set(id, { src, by, mixed }); if (had) setTimeout(() => URL.revokeObjectURL(had.src), 4000);
  if (pics.size > MOST) for (const [k, p] of pics) { if (pics.size <= MOST * 0.8) break; if (k === id || [...near].some((x) => boxes.get(x)?.id === k)) continue; pics.delete(k); URL.revokeObjectURL(p.src); }
  return src;
}
const sight = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { for (const e of es) { const el = e.target as HTMLElement, s = boxes.get(el); if (!s) continue; s.seen = e.isIntersecting; s.below = e.boundingClientRect.top >= innerHeight || e.boundingClientRect.bottom <= 0; if (e.isIntersecting) { near.add(el); clearTimeout(s.still); s.still = window.setTimeout(() => begin(el), 40); } else { near.delete(el); clearTimeout(s.still); s.stop?.(); s.stop = undefined; if (!el.isConnected) { small(s); sight!.unobserve(el); } } } }, { rootMargin: '160px' }) : null;
function begin(el: HTMLElement): void {
  const s = boxes.get(el); if (!s || s.stop || !el.isConnected || (sight && !s.seen)) return; const had = pics.get(s.id); if (had) { put(el, had.src, true); if (had.by !== 'at' || asked.has(s.id)) return; } if ((nobody.get(s.id) ?? 0) > Date.now()) { s.ask.none?.(); return; }
  let off = false, stop: (() => void) | undefined; s.stop = () => { off = true; stop?.(); };
  void (async () => {
    const own = await choice(s); if (off) return;
    // (Its small copy is kept like any other cover of the library's.)
    if (own) { const key = libraryPort.get(s.id) ? s.id : undefined, b = (key && await ownCopy(key, own.from)) ?? await own.get().then((x) => (x && key ? keepOwn(key, own.from, x) : x)); if (off) return; if (b) { const src = hold(s.id, b, 'own'); draw(s.id, src); return; } }
    const C = await covers(); if (off) return; const w = C.want(subject(s.ask), (g) => { draw(s.id, hold(s.id, g.blob, g.by, g.mixed)); }, s.below ? 1 : 0); stop = w.stop; await w.done; if (off) return; asked.add(s.id); s.stop = undefined; if (!s.src && C.missing(subject(s.ask).key)) { again(s.id, C.when(subject(s.ask).key)); s.ask.none?.(); }
  })().catch(() => { s.stop = undefined; });
}
/** His own choice, taken as it is: a page he cut, a cover he picked. (One picked in the covers viewer is kept there.) */
async function choice(s: Shown): Promise<{ from: string; get: () => Promise<Blob | null> } | null> {
  const own = s.ask.own ?? (s.ask.own === null ? undefined : (await infoOf(s.id).catch(() => undefined))?.cover), mine = own || s.ask.own === null ? undefined : chosen(s); if (!own && !mine) return null;
  return { from: own ?? mine!.url, get: async () => (mine?.kept ? await chosenBytes({ key: mine.at, ids: {} }) : undefined) ?? (await picture(own ?? mine!.url).catch(() => null)) };
}
/** Nobody has one. When it was only that somebody was busy, it is asked for again by itself, if it still stands there. */
function again(id: string, when = Infinity): void {
  nobody.set(id, when); const ms = when - Date.now(); if (ms > 30 * 60_000) return;
  setTimeout(() => { if (nobody.get(id) !== when) return; nobody.delete(id); for (const el of near) if (boxes.get(el)?.id === id) begin(el); }, Math.max(1000, ms) + 50);
}
/** What he picked in the covers viewer, under whichever of its keys the work stood there. */
function chosen(s: Shown): { url: string; kept?: boolean; at: string } | undefined { const w = subject(s.ask); for (const key of new Set([w.key, ...w.keys ?? [], ...keysOf(w.work)])) { const c = chosenCover({ key, ids: {} }); if (c) return { url: c.url, kept: c.kept, at: key }; } return undefined; }
/** The same work may stand on the screen more than once. */
const draw = (id: string, src: string): void => { for (const el of near) if (boxes.get(el)?.id === id) put(el, src, true); };

/** The cover of `work` in `box`, which has its size and its look already. */
export function showCover<T extends HTMLElement>(box: T, work: CoverWork, o: CoverOpts = {}): T {
  const how = o.how ?? coverOf({ ...work, mine: true }, o.place ?? 'library'); if (how === 'none') { o.none?.(); return box; }
  const id = libraryKey(work, o.keys) ?? work.key; const s: Shown = { ask: { ...o, work }, id, seen: !sight }; boxes.set(box, s); veil(box, s); box.dataset.cov = id; const had = pics.get(id); if (had) { pics.delete(id); pics.set(id, had); put(box, had.src, false); }
  if (sight) sight.observe(box); else setTimeout(() => begin(box), 60); return box;
}
const css = (): void => { if (!document.getElementById('cov-css')) document.head.append(h('style', { id: 'cov-css' }, '.cov-blur img { filter: blur(12px); transform: scale(1.2); } .mw-art.cov-blur img { filter: blur(26px); }')); };
/** Nobody had one when it was looked for: a menu offers to look again. */
export const coverMissing = (work: CoverWork): boolean => nobody.has(libraryKey(work) ?? work.key);
/** Looked for again, or drawn anew after the reader chose another one. */
export async function coverAgain(work: CoverWork | string): Promise<void> {
  const id = typeof work === 'string' ? work : libraryKey(work) ?? work.key; await (await covers()).again(id); anew(id);
}
/** His «Refresh»: the picture the work's card names now, if that is another one than the one kept. */
export const coverRenew = (work: CoverWork, signal: AbortSignal): Promise<unknown> => renewCovers([subject({ work })], signal, 1).catch(() => undefined);
/** (What was drawn stays until the new one is there.) */
function anew(id: string): void {
  nobody.delete(id); asked.delete(id); const had = pics.get(id); pics.delete(id); if (had) setTimeout(() => URL.revokeObjectURL(had.src), 4000);
  for (const el of near) { const s = boxes.get(el); if (s?.id !== id) continue; s.stop?.(); s.stop = undefined; begin(el); }
}
/** An entry as a source lists it. */
export const sourceWork = (m: { sourceId: string; url: string; title: string; cover?: string; genres?: string[] }): CoverWork => bareWork(`src:${m.sourceId}|${m.url}`, m.title, { ...(m.cover ? { cover: m.cover } : {}), ...(m.genres ? { genres: m.genres } : {}) });
