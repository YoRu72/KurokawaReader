import { h } from '../../ui/dom';
import { bareWork, covers, lasting, renewCovers, type CoverWork, type Got, type Subject } from '../../manga/coverOf';
import { dropCopy, keepOwn, ownCopy, picture, pictureHere, putPicture } from '../../manga/covers';
import { HeldCovers, type Held } from '../../manga/coverHeld';
import { chosenBytes, chosenCover, onCoverChange } from '../../manga/coverSet';
import { keep } from '../../manga/keep';
import { infoKey, type WorkInfo } from '../../manga/known';
import { shelf } from '../../manga/library';
import { forAdults } from '../../manga/rated';
import { adultOn, coverOf, mayShow, onPolicyChange, type Place } from '../../manga/policy';
import { onRated } from '../../manga/rating';
import { isIts, itsOf, named, type Its } from '../../manga/whose';

export interface CoverOpts { place?: Place; keys?: readonly string[]; own?: string | null; alt?: string; how?: 'show' | 'blur' | 'none'; none?: () => void; full?: boolean }
interface Shown {
  ask: { work: CoverWork } & CoverOpts; x: Its; pic?: Held; at?: number; stop?: () => void; still?: number; big?: { src?: string; of?: Held['of']; off: AbortController };
  seen: boolean; below?: boolean; here?: Promise<boolean>;
  own?: ReturnType<typeof choice>; turn?: number; stale?: boolean;
}
const boxes = new WeakMap<HTMLElement, Shown>(), near = new Set<HTMLElement>(), nobody = new Map<string, { until: number; of: string }>(), asked = new Map<string, string>(), turns = new Map<string, number>(), gone = new Set<string>(); let epoch = 0;
const showing = new Map<string, Set<WeakRef<HTMLElement>>>();
const shows = (src: string, el: HTMLElement): void => { let l = showing.get(src); if (!l || l.size > 12) showing.set(src, (l = new Set([...(l ?? [])].filter((r) => r.deref())))); l.add(new WeakRef(el)); };
const held = new HeldCovers({ make: (b) => URL.createObjectURL(b), free: (src, soon) => {
  if (soon) setTimeout(() => URL.revokeObjectURL(src), 4000); else URL.revokeObjectURL(src); const l = showing.get(src); showing.delete(src);
  for (const r of l ?? []) { const el = r.deref(), s = el && boxes.get(el); if (el && s?.pic?.src === src && !near.has(el) && !soon && !s.ask.full) { const i = el.querySelector(':scope > img'); if (i) i.remove(); el.classList.remove('in'); s.pic = s.here = undefined; } }
}, near: () => new Set([...near].flatMap((el) => boxes.get(el)?.x.key ?? [])) });

const now = (s: Pick<Shown, 'ask'>): Its => itsOf(shelf(), s.ask.work, s.ask.keys), itsBy = (key: string): Its => itsOf(shelf(), bareWork(key));
const subject = ({ ask: { work, keys } }: Pick<Shown, 'ask'>): Subject => ({ key: work.key, work, keys });
const mine = (x: Its): string[] => x.keys.filter((k) => k === x.key || !shelf().cards.has(k)),
  picked = (x: Its): string | undefined => mine(x).find((k) => { const c = chosenCover({ key: k, ids: {} }); return !!c && (!c.rating || ((adultOn() || !forAdults(c.rating)) && mayShow({ ...bareWork(k), rating: c.rating, mine: true }, 'library'))); });
const current = ({ x, ask }: Shown, p: Held): boolean => p.by === 'own' || !!p.dull || ask.own === null || !picked(x);
const has = (s: Shown, any = !s.x.card): Held | undefined => held.get(any ? s.x.keys : [s.x.key], (p) => isIts(p.of, s.x) && current(s, p));
const leave = (x: Its): void => held.leave(mine(x), (p) => isIts(p.of, x));
const tag = (s: Shown): string => `${s.x.sig}¦${lasting(s.ask.work.cover)}`;
function whose(el: HTMLElement, s: Shown): boolean {
  const x = now(s), was = s.x; s.x = x; if (x.key !== was.key) { s.turn = turns.get(x.key); el.dataset.cov = x.key; }
  if (x.sig !== was.sig) { if (x.key !== was.key || !was.keys.every(x.has)) { s.stop?.(); s.stop = undefined; } s.here = s.own = undefined; if (s.pic) void fits(s, s.pic).catch(() => undefined); }
  if (s.pic && (!isIts(s.pic.of, x) || (s.big?.of && !isIts(s.big.of, x)))) bare(el); return x.sig !== was.sig;
}
if (typeof window !== 'undefined') {
  window.addEventListener('kt-manga-lib', (e) => {
    const of = (e as CustomEvent<{ store?: string } | null>).detail?.store; if (of && of !== 'kt.manga.lib' && of !== 'kt.manga.links') return;
    for (const el of near) { const s = boxes.get(el), had = s?.pic; if (s && (whose(el, s) || s.pic !== had)) { come(el); begin(el); } else if (s?.pic) veil(el, s); }
  });
  window.addEventListener('online', () => { nobody.clear(); asked.clear(); for (const el of near) begin(el); });
  onPolicyChange(() => { epoch++; nobody.clear(); asked.clear(); gone.clear(); held.clear(); all().forEach(bare); for (const el of near) { come(el); begin(el); } });
  window.addEventListener('kt-manga-cover-gone', (e) => { const x = itsBy(String((e as CustomEvent<string>).detail)), { key } = x; gone.add(key); leave(x); held.unsure(key); for (const el of all(key)) { bare(el); boxes.get(el)?.ask.none?.(); } });
  onCoverChange(anew); window.addEventListener('kt-manga-cover', (e) => anew(String((e as CustomEvent<string>).detail)));
  const rated = (l: Iterable<HTMLElement>): void => { for (const el of l) { const s = boxes.get(el); if (s && veil(el, s) && !s.pic && near.has(el)) begin(el); } }; let rest = 0;
  onRated(() => { rated([...near]); rest ||= window.setTimeout(() => { const l = all().filter((el) => !near.has(el)), step = (): void => { rated(l.splice(0, 40)); if (l.length) setTimeout(step, 0); else rest = 0; }; step(); }, 120); });
}

const all = (id?: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(id === undefined ? '[data-cov]' : `[data-cov="${CSS.escape(id)}"]`)];
function bare(el: HTMLElement): void { const s = boxes.get(el); if (!s) return; s.stop?.(); s.stop = s.pic = s.here = s.own = undefined; small(s); el.querySelector(':scope > img')?.remove(); el.classList.remove('in', 'blur', 'cov-blur'); }
function veil(el: HTMLElement, s: Shown, p = s.pic): boolean {
  const { work, how: said, place = 'library' } = s.ask, { card } = s.x, may = (w: CoverWork): boolean => mayShow({ ...w, mine: true }, place), how = !may(work) || (card && !may(card)) ? 'none' : said === 'blur' ? said : coverOf({ ...(card ?? work), ...(p?.mixed ? { mixed: true } : {}), mine: true }, place), blur = how === 'blur';
  if (how === 'none') { bare(el); return false; } if (blur && !el.matches('.ml-cover, .mgs-art')) css(); el.classList.toggle('blur', blur); el.classList.toggle('cov-blur', blur && !el.matches('.ml-cover, .mgs-art')); return true;
}
function small(s: Shown): void { const b = s.big; s.big = undefined; b?.off.abort(); if (b?.src) setTimeout(() => URL.revokeObjectURL(b.src!), 4000); }
async function large(el: HTMLElement, s: Shown): Promise<void> {
  if (!s.ask.full || s.big || !s.pic) return; const off = new AbortController(), big: NonNullable<Shown['big']> = (s.big = { off });
  try {
    const own = await choice(s), g = own ? { blob: await own.get(), of: own.of } : await (await covers()).full(subject(s), off.signal, { get: pictureHere, put: async (u, b) => { void putPicture(u, b); } }); if (!g?.blob || off.signal.aborted || boxes.get(el) !== s || !isIts(g.of, now(s))) return;
    big.of = g.of; const src = (big.src = URL.createObjectURL(g.blob)), i = new Image(); i.src = src; await i.decode(); const at = el.querySelector<HTMLImageElement>(':scope > img'); if (!off.signal.aborted && at && s.pic && el.isConnected && veil(el, s)) { at.src = src; el.dataset.full = ''; }
  } catch { }
}
const fits = async (s: Shown, p: Held): Promise<boolean> => { const { sig } = s.x; if (p.fit !== sig && !(await (await covers()).barred(subject(s)))) p.fit = sig; return p.fit === sig; };
function put(el: HTMLElement, p: Held, fade: boolean): void {
  const s = boxes.get(el), { src } = p; if (!s) return; whose(el, s); if (!isIts(p.of, s.x) || !veil(el, s, p) || s.pic?.src === src) return;
  const { key, sig } = s.x; if (p.fit !== sig) { void fits(s, p).then((ok) => { if (ok && boxes.get(el) === s && s.x.key === key && el.isConnected) put(el, p, fade); }).catch(() => undefined); return; } s.pic = p; s.at = epoch; shows(src, el); s.turn = turns.get(s.x.key); s.stale = false; const old = el.querySelector<HTMLImageElement>(':scope > img');
  if (s.ask.full) { small(s); delete el.dataset.full; setTimeout(() => void large(el, s), 0); }
  if (old?.classList.contains('in')) { const i = new Image(); i.src = src; const go = (): void => { if (s.pic === p && el.dataset.full === undefined) old.src = src; }; void (i.decode ? i.decode().then(go, go) : go()); return; }
  old?.remove(); const i = h('img', { src, alt: s.ask.alt ?? '', draggable: 'false', decoding: 'async', class: fade ? null : 'in' }) as HTMLImageElement; if (!fade) el.classList.add('in'); else i.addEventListener('load', () => { i.classList.add('in'); el.classList.add('in'); }, { once: true });
  i.addEventListener('error', () => { const at = i.getAttribute('src') ?? src; i.remove(); s.pic = undefined; void spoilt(el, s, at); }); el.append(i);
}
const thrown = new Set<string>();
async function spoilt(el: HTMLElement, s: Shown, src: string): Promise<void> {
  const { key, keys } = s.x; if (has(s)?.src !== src) { s.here = undefined; if (near.has(el)) come(el); return; } if (thrown.has(key)) return; thrown.add(key); held.drop(key);
  await dropCopy(keys); asked.delete(key); for (const el of near) { const y = boxes.get(el); if (y?.x.key !== key) continue; y.stop?.(); y.stop = y.pic = y.here = undefined; begin(el); }
}
function draw(s: Shown, key: string, b: Blob, by: Held['by'], of: Held['of'], o: { mixed?: boolean; still?: boolean; dull?: boolean; sig?: string } = {}): boolean {
  const x = now(s); if (x.key !== key || !isIts(of, x)) return false; const still = o.still || held.drawn(x.keys), p = held.put(x.keys, b, by, of); p.mixed = o.mixed; p.dull = o.dull; p.fit = o.sig; gone.delete(key); return show(s, p, !still);
}
function show(s: Shown, p: Held, fade = false): true { const { key } = now(s); for (const el of near) { const y = boxes.get(el); if (y === s || y?.x.key === key) put(el, p, fade); } return true; }
async function here(s: Shown): Promise<boolean> {
  const { key } = s.x, moved = (): boolean => now(s).key !== key, own = await (s.own ??= choice(s)); if (moved()) return false; const had = has(s); if (had) return show(s, had);
  if (own) { const b = s.x.card && (await ownCopy(key, own.from)); if (b || !s.x.card) return !!b && draw(s, key, b, 'own', own.of, { still: true, sig: own.sig }); }
  const g = await (await covers()).kept(subject(s)); if (moved()) return false; if (g && draw(s, key, g.blob, g.by, g.of, { mixed: g.mixed, still: true, dull: g.dull || !!own, sig: g.sig })) return !own; const p = has(s, true); return !!p && show(s, p) && !own;
}
const READS = 6; let reading = 0; const wanted = new Map<HTMLElement, (go: boolean) => void>();
const look = (el: HTMLElement, s: Shown): Promise<boolean> => (s.here ??= new Promise<boolean>((res) => { wanted.set(el, (go) => { if (!go) { res(false); return; } reading++; void here(s).catch(() => false).then((x) => { reading--; res(x); next(); }); }); next(); }));
function next(): void {
  while (reading < READS && wanted.size) { let pick: HTMLElement | undefined; for (const el of wanted.keys()) if (!pick || boxes.get(el)?.seen || !boxes.get(pick)?.seen) pick = el; const go = wanted.get(pick!)!; wanted.delete(pick!); go(true); }
}
const unread = (el: HTMLElement): void => { const go = wanted.get(el); if (go) { wanted.delete(el); go(false); } };
function stands(s: Shown): boolean { const n = turns.get(s.x.key); if (s.turn !== n) { s.turn = n; s.stale = true; s.here = s.own = undefined; } return !!s.pic && !s.stale && current(s, s.pic); }
const good = ({ x, pic: p }: Shown): boolean => !!p && ((p.by !== 'at' && !p.mixed && !p.dull) || asked.get(x.key) === x.sig);
function come(el: HTMLElement): void {
  const s = boxes.get(el); if (!s || !el.isConnected) return; whose(el, s); if (s.pic && (s.at !== epoch || gone.has(s.x.key))) bare(el); if (s.pic && !veil(el, s)) return;
  const there = stands(s), had = has(s); if (had) put(el, had, false); else if (!there) void look(el, s);
}
const zone = (f: (el: HTMLElement, s: Shown, e: IntersectionObserverEntry) => void, o: object): IntersectionObserver | null => (typeof IntersectionObserver !== 'function' ? null : new IntersectionObserver((es) => { for (const e of es) { const el = e.target as HTMLElement, s = boxes.get(el); if (s) f(el, s, e); } }, o));
const sight = zone((el, s, e) => {
  s.seen = e.isIntersecting; s.below = e.boundingClientRect.top >= innerHeight || e.boundingClientRect.bottom <= 0; clearTimeout(s.still);
  s.still = s.seen ? window.setTimeout(() => begin(el), 40) : window.setTimeout(() => { s.stop?.(); s.stop = undefined; }, 250);
}, { rootMargin: '160px' });
const round = zone((el, s, e) => { if (e.isIntersecting) { near.add(el); come(el); } else { near.delete(el); unread(el); if (!s.pic) s.here = undefined; if (!el.isConnected) small(s); } }, { rootMargin: '700px 160px', scrollMargin: '700px 160px' });
function begin(el: HTMLElement): void {
  const s = boxes.get(el); if (!s || !el.isConnected || (sight && !s.seen)) return; whose(el, s); if (s.stop) return; const there = stands(s), had = has(s); if (had) put(el, had, false);
  if ((had || there) && good(s)) return; const no = nobody.get(s.x.key); if (no && no.until > Date.now() && no.of === tag(s)) { if (!s.pic) s.ask.none?.(); return; }
  let off = false, stop: (() => void) | undefined; const { sig, key } = s.x; s.stop = () => { off = true; stop?.(); };
  void (async () => {
    const own = await (s.own ??= choice(s)); if (off) return; if (await look(el, s) && !s.stale && (own ? s.pic : good(s))) { s.stop = undefined; return; } if (off) return; if (sight && !s.seen) { s.stop = undefined; return; }
    if (own) { const { card } = s.x, b = await own.get().then((x) => (x && card ? keepOwn(key, own.from, x) : x)); if (off) return; if (b && draw(s, key, b, 'own', own.of, { sig: own.sig })) { s.stop = undefined; return; } }
    const C = await covers(); if (off) return; const w = C.want(subject(s), (g: Got) => { whose(el, s); if (off) { begin(el); return; } const p = g.old ? has(s) : undefined, dull = g.dull || !!own; if (p) { p.dull = dull; p.fit = g.sig; show(s, p); } else draw(s, key, g.blob, g.by, g.of, { mixed: g.mixed, still: g.old, dull, sig: g.sig }); }, s.below ? 1 : 0); stop = w.stop; await w.done; if (off) return; s.stop = undefined;
    if (!C.missing(key)) { asked.set(key, s.x.sig); return; } if (s.x.sig !== sig) { begin(el); return; } again(s, C.when(key)); if (!s.pic) s.ask.none?.();
  })().catch(() => { s.stop = undefined; });
}
async function choice(s: Shown): Promise<{ from: string; of: Held['of']; sig: string; get: () => Promise<Blob | null> } | null> {
  const { x } = s, { key, sig } = x, said = s.ask.own, on = mine(x), infos = said === undefined ? await keep().some<WorkInfo>(on.map(infoKey)).catch(() => undefined) : undefined;
  const cut = said ?? on.map((k) => infos?.get(infoKey(k))?.cover).find(Boolean), by = named(cut) ?? key, own = x.has(by) || !(x.split || x.off(by)) ? cut : undefined, at = own || said === null ? undefined : picked(x), his = at && chosenCover({ key: at, ids: {} }), from = own ?? (his ? his.url : undefined);
  const C = await covers(); if (!from || (await C.barred(subject(s))) || (own && !x.has(by) && (await C.barred({ key: by, work: bareWork(by) })))) return null; return { from, of: at || x.has(by) ? { o: at ?? by } : { ...(x.not(by) ? {} : { o: by }), on: x.keys }, sig, get: async () => (at && his && his.kept ? await chosenBytes({ key: at, ids: {} }) : undefined) ?? (await picture(from).catch(() => null)) };
}
export async function chosenHere(work: CoverWork): Promise<Blob | undefined> { const ask = { work }, x = now({ ask }), own = x.card && (await choice({ ask, x, seen: false })); return own ? ownCopy(x.key, own.from) : undefined; }
function again(s: Shown, when = Infinity): void {
  const { key } = s.x; nobody.set(key, { until: when, of: tag(s) }); const ms = when - Date.now(); if (ms > 30 * 60_000) return;
  setTimeout(() => { if (nobody.get(key)?.until !== when) return; nobody.delete(key); for (const el of near) if (boxes.get(el)?.x.key === key) begin(el); }, Math.max(1000, ms) + 50);
}
export function showCover<T extends HTMLElement>(box: T, work: CoverWork, o: CoverOpts = {}): T {
  const how = o.how ?? coverOf({ ...work, mine: true }, o.place ?? 'library'); if (how === 'none') { o.none?.(); return box; }
  const ask = { ...o, work }, x = now({ ask }), s: Shown = { ask, x, turn: turns.get(x.key), seen: !sight }; unread(box); boxes.set(box, s); box.dataset.cov = x.key; const had = has(s); if (had) { near.add(box); put(box, had, false); } else veil(box, s);
  if (sight && round) { sight.observe(box); round.observe(box); } else { near.add(box); setTimeout(() => begin(box), 60); } return box;
}
const css = (): void => { if (!document.getElementById('cov-css')) document.head.append(h('style', { id: 'cov-css' }, '.cov-blur img { filter: blur(12px); transform: scale(1.2); } .mw-art.cov-blur img { filter: blur(26px); }')); };
export const coverMissing = (work: CoverWork): boolean => nobody.has(now({ ask: { work } }).key);
export async function coverAgain(work: CoverWork | string): Promise<void> { const id = typeof work === 'string' ? itsBy(work).key : now({ ask: { work } }).key; await (await covers()).again(id); anew(id); }
export const coverRenew = (work: CoverWork, signal: AbortSignal): Promise<unknown> => renewCovers([subject({ ask: { work } })], signal, 1).catch(() => undefined);
function anew(k: string): void {
  const x = itsBy(k), id = x.key; nobody.delete(id); asked.delete(id); leave(x); turns.set(id, (turns.get(id) ?? 0) + 1);
  for (const el of near) { const s = boxes.get(el); if (s?.x.key !== id) continue; s.stop?.(); s.stop = undefined; come(el); begin(el); }
}
export const sourceWork = (m: { sourceId: string; url: string; title: string; cover?: string; genres?: string[] }): CoverWork => bareWork(`src:${m.sourceId}|${m.url}`, m.title, { ...(m.cover ? { cover: m.cover } : {}), ...(m.genres ? { genres: m.genres } : {}) });
