// The cover of a work in its box, the same way on every screen: the copy kept here before the box comes into sight, and
// still (a cover seen once does not come in again); else it is looked for (manga/coverOf.ts) as soon as the box has stood on
// the screen a moment, and no longer when it is scrolled away. The box keeps its size and what it shows meanwhile (a letter,
// a colour); a new picture fades in, and a better one that comes later takes its place without a jump. A card shows the small
// copy the library keeps; only the work's own page (`full`) puts the picture itself over it, once that has come. Whose a picture
// is, is looked up each time it is drawn, and for all that stand there whenever the library changes (manga/whose.ts); whether it
// may be seen as it is, is the policy's word.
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

export interface CoverOpts { place?: Place; /** Other keys it may be kept under. */ keys?: readonly string[]; /** The reader's own choice, when it is at hand: it is looked up otherwise. */ own?: string | null; alt?: string; /** Whether it may be seen, when the list has asked already. */ how?: 'show' | 'blur' | 'none'; /** Told when nobody has one. */ none?: () => void; /** Large, on the work's own page: the small copy at once, the picture itself after it. */ full?: boolean }
interface Shown {
  ask: { work: CoverWork } & CoverOpts; /** The card it stands on, and the entries that were its own when it was last looked at. */ x: Its; /** What is drawn (known also when it is held no more). */ pic?: Held; /** `epoch` when it was drawn. */ at?: number; stop?: () => void; still?: number; /** The large one is drawn, or on its way. */ big?: { src?: string; of?: Held['of']; off: AbortController };
  /** On the screen: only then somebody is asked for it. */ seen: boolean; /** Just beyond the screen: after those on it. */ below?: boolean; /** What is on the device was looked for (true: it is drawn). */ here?: Promise<boolean>;
  own?: ReturnType<typeof choice>; /** `turns` when it was drawn; another was chosen since: what is drawn stays till that one is there. */ turn?: number; stale?: boolean;
}
const boxes = new WeakMap<HTMLElement, Shown>(), /** On the screen or not far from it. */ near = new Set<HTMLElement>(), /** Nobody has one, till then; and what was known of it when they were asked. */ nobody = new Map<string, { until: number; of: string }>(), /** … and it has one, only no good one. */ asked = new Map<string, string>(), turns = new Map<string, number>(), /** Learnt, while its cover was looked for, that it may not be seen. */ gone = new Set<string>(); /** How often what may be seen was changed: a page put aside has what was drawn before. */ let epoch = 0;
/** Whose picture is whose: a list keeps the cards that are out of sight, and they would keep every picture that was ever seen. */
const showing = new Map<string, Set<WeakRef<HTMLElement>>>();
const shows = (src: string, el: HTMLElement): void => { let l = showing.get(src); if (!l || l.size > 12) showing.set(src, (l = new Set([...(l ?? [])].filter((r) => r.deref())))); l.add(new WeakRef(el)); };
const held = new HeldCovers({ make: (b) => URL.createObjectURL(b), free: (src, soon) => {
  if (soon) setTimeout(() => URL.revokeObjectURL(src), 4000); else URL.revokeObjectURL(src); const l = showing.get(src); showing.delete(src);
  for (const r of l ?? []) { const el = r.deref(), s = el && boxes.get(el); if (el && s?.pic?.src === src && !near.has(el) && !soon && !s.ask.full) { const i = el.querySelector(':scope > img'); if (i) i.remove(); el.classList.remove('in'); s.pic = s.here = undefined; } }
}, near: () => new Set([...near].flatMap((el) => boxes.get(el)?.x.key ?? [])) });

/* ---------- whose is whose ---------- */
/** Which entries are its own now, and the card it stands on. (Pages and lists hold works as they were when they were drawn.) */
const now = (s: Pick<Shown, 'ask'>): Its => itsOf(shelf(), s.ask.work, s.ask.keys), itsBy = (key: string): Its => itsOf(shelf(), bareWork(key));
const subject = ({ ask: { work, keys } }: Pick<Shown, 'ask'>): Subject => ({ key: work.key, work, keys });
/** Its keys, without those that are another card's own. (An entry may stand on two cards: what he chose for the other one, and what is held under that one's own key, is that one's.) */
const mine = (x: Its): string[] => x.keys.filter((k) => k === x.key || !shelf().cards.has(k)), /** (One that is for adults counts for nothing while he may not see such: the work's own stands there.) */
  picked = (x: Its): string | undefined => mine(x).find((k) => { const c = chosenCover({ key: k, ids: {} }); return !!c && (!c.rating || ((adultOn() || !forAdults(c.rating)) && mayShow({ ...bareWork(k), rating: c.rating, mine: true }, 'library'))); });
/** Of its pictures the one to be drawn now: where he picked one in the covers viewer — for an entry, maybe, that came to it only since —,
 *  that one, or what stands there till it has come. */
const current = ({ x, ask }: Shown, p: Held): boolean => p.by === 'own' || !!p.dull || ask.own === null || !picked(x);
/** The picture held for it. (`any`: also one that came for another entry of its. A card has its own on the device: that is looked at before.) */
const has = (s: Shown, any = !s.x.card): Held | undefined => held.get(any ? s.x.keys : [s.x.key], (p) => isIts(p.of, s.x) && current(s, p));
/** What is held is not to be drawn for it again. */
const leave = (x: Its): void => held.leave(mine(x), (p) => isIts(p.of, x));
const tag = (s: Shown): string => `${s.x.sig}¦${lasting(s.ask.work.cover)}`;
/** … worked out anew. What stands there stays, unless it is another work's. True: it has other entries than before. */
function whose(el: HTMLElement, s: Shown): boolean {
  const x = now(s), was = s.x; s.x = x; if (x.key !== was.key) { s.turn = turns.get(x.key); el.dataset.cov = x.key; }
  if (x.sig !== was.sig) { /* (Asked for another card, or for more entries than are its own now: that is not for it any more.) */ if (x.key !== was.key || !was.keys.every(x.has)) { s.stop?.(); s.stop = undefined; } s.here = s.own = undefined; /* (It may have got one of which it is known that it is for adults.) */ if (s.pic) void fits(s, s.pic).catch(() => undefined); }
  if (s.pic && (!isIts(s.pic.of, x) || (s.big?.of && !isIts(s.big.of, x)))) bare(el); return x.sig !== was.sig;
}
if (typeof window !== 'undefined') {
  window.addEventListener('kt-manga-lib', (e) => {
    const of = (e as CustomEvent<{ store?: string } | null>).detail?.store; if (of && of !== 'kt.manga.lib' && of !== 'kt.manga.links') return;
    for (const el of near) { const s = boxes.get(el), had = s?.pic; if (s && (whose(el, s) || s.pic !== had)) { come(el); begin(el); } else if (s?.pic) veil(el, s); }
  });
  window.addEventListener('online', () => { nobody.clear(); asked.clear(); for (const el of near) begin(el); });
  onPolicyChange(() => { epoch++; nobody.clear(); asked.clear(); gone.clear(); held.clear(); all().forEach(bare); for (const el of near) { come(el); begin(el); } });
  // (From that work, and no other that has one of its entries, or the picture, too.)
  window.addEventListener('kt-manga-cover-gone', (e) => { const x = itsBy(String((e as CustomEvent<string>).detail)), { key } = x; gone.add(key); leave(x); held.unsure(key); for (const el of all(key)) { bare(el); boxes.get(el)?.ask.none?.(); } });
  onCoverChange(anew); window.addEventListener('kt-manga-cover', (e) => anew(String((e as CustomEvent<string>).detail)));
  // (Somebody has said who a work is for: its veil is lifted where it stands, or its picture goes. What is in sight at once, the rest in small pieces.)
  const rated = (l: Iterable<HTMLElement>): void => { for (const el of l) { const s = boxes.get(el); if (s && veil(el, s) && !s.pic && near.has(el)) begin(el); } }; let rest = 0;
  onRated(() => { rated([...near]); rest ||= window.setTimeout(() => { const l = all().filter((el) => !near.has(el)), step = (): void => { rated(l.splice(0, 40)); if (l.length) setTimeout(step, 0); else rest = 0; }; step(); }, 120); });
}

/* ---------- drawing ---------- */
const all = (id?: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(id === undefined ? '[data-cov]' : `[data-cov="${CSS.escape(id)}"]`)];
/** The picture goes; what stood there without one is there again. */
function bare(el: HTMLElement): void { const s = boxes.get(el); if (!s) return; s.stop?.(); s.stop = s.pic = s.here = s.own = undefined; small(s); el.querySelector(':scope > img')?.remove(); el.classList.remove('in', 'blur', 'cov-blur'); }
/** How it may be seen, by what is known now of the work and of who gave the picture. False: not at all. (Its card counts also
 *  while that may not be seen itself; and so does what the list says of it.) */
function veil(el: HTMLElement, s: Shown, p = s.pic): boolean {
  const { work, how: said, place = 'library' } = s.ask, { card } = s.x, may = (w: CoverWork): boolean => mayShow({ ...w, mine: true }, place), how = !may(work) || (card && !may(card)) ? 'none' : said === 'blur' ? said : coverOf({ ...(card ?? work), ...(p?.mixed ? { mixed: true } : {}), mine: true }, place), blur = how === 'blur';
  if (how === 'none') { bare(el); return false; } if (blur && !el.matches('.ml-cover, .mgs-art')) css(); el.classList.toggle('blur', blur); el.classList.toggle('cov-blur', blur && !el.matches('.ml-cover, .mgs-art')); return true;
}
/** The large picture is let go of. */
function small(s: Shown): void { const b = s.big; s.big = undefined; b?.off.abort(); if (b?.src) setTimeout(() => URL.revokeObjectURL(b.src!), 4000); }
/** The picture itself over the small copy that stands there: in the same place, once it is ready to be drawn. */
async function large(el: HTMLElement, s: Shown): Promise<void> {
  if (!s.ask.full || s.big || !s.pic) return; const off = new AbortController(), big: NonNullable<Shown['big']> = (s.big = { off });
  try {
    const own = await choice(s), g = own ? { blob: await own.get(), of: own.of } : await (await covers()).full(subject(s), off.signal, { get: pictureHere, put: async (u, b) => { void putPicture(u, b); /* (Shown now: keeping it may have to wait till others are cleared away.) */ } }); if (!g?.blob || off.signal.aborted || boxes.get(el) !== s || !isIts(g.of, now(s))) return;
    big.of = g.of; const src = (big.src = URL.createObjectURL(g.blob)), i = new Image(); i.src = src; await i.decode(); const at = el.querySelector<HTMLImageElement>(':scope > img'); if (!off.signal.aborted && at && s.pic && el.isConnected && veil(el, s)) { at.src = src; el.dataset.full = ''; }
  } catch { /* the small one stays */ }
}
/** (Of an entry the work has got since, somebody may have said that it is for adults: with other entries than those it was asked for,
 *  a picture that is in hand is drawn only once that was looked up.) */
const fits = async (s: Shown, p: Held): Promise<boolean> => { const { sig } = s.x; if (p.fit !== sig && !(await (await covers()).barred(subject(s)))) p.fit = sig; return p.fit === sig; };
function put(el: HTMLElement, p: Held, fade: boolean): void {
  const s = boxes.get(el), { src } = p; if (!s) return; whose(el, s); if (!isIts(p.of, s.x) || !veil(el, s, p) || s.pic?.src === src) return;
  const { key, sig } = s.x; if (p.fit !== sig) { void fits(s, p).then((ok) => { if (ok && boxes.get(el) === s && s.x.key === key && el.isConnected) put(el, p, fade); }).catch(() => undefined); return; } s.pic = p; s.at = epoch; shows(src, el); s.turn = turns.get(s.x.key); s.stale = false; const old = el.querySelector<HTMLImageElement>(':scope > img');
  if (s.ask.full) { small(s); delete el.dataset.full; setTimeout(() => void large(el, s), 0); }
  if (old?.classList.contains('in')) { const i = new Image(); i.src = src; const go = (): void => { if (s.pic === p && el.dataset.full === undefined) old.src = src; }; void (i.decode ? i.decode().then(go, go) : go()); return; }
  old?.remove(); const i = h('img', { src, alt: s.ask.alt ?? '', draggable: 'false', decoding: 'async', class: fade ? null : 'in' }) as HTMLImageElement; if (!fade) el.classList.add('in'); else i.addEventListener('load', () => { i.classList.add('in'); el.classList.add('in'); }, { once: true });
  i.addEventListener('error', () => { const at = i.getAttribute('src') ?? src; i.remove(); s.pic = undefined; void spoilt(el, s, at); }); el.append(i);
}
/** Bytes that are no picture any more (written while the disk was full, or half): the copy goes and the cover is fetched
 *  again, by the address it had; once, so that a picture nobody can draw is not asked for without end. */
const thrown = new Set<string>();
async function spoilt(el: HTMLElement, s: Shown, src: string): Promise<void> {
  const { key, keys } = s.x; if (has(s)?.src !== src) { s.here = undefined; if (near.has(el)) come(el); return; } if (thrown.has(key)) return; thrown.add(key); held.drop(key);
  await dropCopy(keys); asked.delete(key); for (const el of near) { const y = boxes.get(el); if (y?.x.key !== key) continue; y.stop?.(); y.stop = y.pic = y.here = undefined; begin(el); }
}
/** Held, and drawn wherever this work stands on the screen. `key`: the card it was looked up for. False: it stands on another one by now
 *  (which has its own), or whoever gave it is no entry of its any more. */
function draw(s: Shown, key: string, b: Blob, by: Held['by'], of: Held['of'], o: { mixed?: boolean; still?: boolean; dull?: boolean; sig?: string } = {}): boolean {
  const x = now(s); if (x.key !== key || !isIts(of, x)) return false; const still = o.still || held.drawn(x.keys), p = held.put(x.keys, b, by, of); p.mixed = o.mixed; p.dull = o.dull; p.fit = o.sig; gone.delete(key); return show(s, p, !still);
}
function show(s: Shown, p: Held, fade = false): true { const { key } = now(s); for (const el of near) { const y = boxes.get(el); if (y === s || y?.x.key === key) put(el, p, fade); } return true; }
/** What is on this device of it, drawn before it comes into sight; nobody is asked. True: a cover stands there. */
async function here(s: Shown): Promise<boolean> {
  const { key } = s.x, moved = (): boolean => now(s).key !== key, own = await (s.own ??= choice(s)); if (moved()) return false; const had = has(s); if (had) return show(s, had);
  if (own) { const b = s.x.card && (await ownCopy(key, own.from)); if (b || !s.x.card) return !!b && draw(s, key, b, 'own', own.of, { still: true, sig: own.sig }); }
  // (The one he chose is not on the device yet: the one that is stands there till it has come.)
  const g = await (await covers()).kept(subject(s)); if (moved()) return false; if (g && draw(s, key, g.blob, g.by, g.of, { mixed: g.mixed, still: true, dull: g.dull || !!own, sig: g.sig })) return !own; const p = has(s, true); return !!p && show(s, p) && !own;
}
/** … a few at a time: what is on the screen first, then what came near last; a row that has been thrown past is not read at all. */
const READS = 6; let reading = 0; const wanted = new Map<HTMLElement, (go: boolean) => void>();
const look = (el: HTMLElement, s: Shown): Promise<boolean> => (s.here ??= new Promise<boolean>((res) => { wanted.set(el, (go) => { if (!go) { res(false); return; } reading++; void here(s).catch(() => false).then((x) => { reading--; res(x); next(); }); }); next(); }));
function next(): void {
  while (reading < READS && wanted.size) { let pick: HTMLElement | undefined; for (const el of wanted.keys()) if (!pick || boxes.get(el)?.seen || !boxes.get(pick)?.seen) pick = el; const go = wanted.get(pick!)!; wanted.delete(pick!); go(true); }
}
const unread = (el: HTMLElement): void => { const go = wanted.get(el); if (go) { wanted.delete(el); go(false); } };
/** The cover of now stands there. */
function stands(s: Shown): boolean { const n = turns.get(s.x.key); if (s.turn !== n) { s.turn = n; s.stale = true; s.here = s.own = undefined; } return !!s.pic && !s.stale && current(s, s.pic); }
/** … and nobody needs to be asked for a better one: it is not only the address some site gave, nor narrower than the cards are. */
const good = ({ x, pic: p }: Shown): boolean => !!p && ((p.by !== 'at' && !p.mixed && !p.dull) || asked.get(x.key) === x.sig);
/** Near the screen, for the first time or again: its page was put aside meanwhile, and something may have been learnt. */
function come(el: HTMLElement): void {
  const s = boxes.get(el); if (!s || !el.isConnected) return; whose(el, s); if (s.pic && (s.at !== epoch || gone.has(s.x.key))) bare(el); if (s.pic && !veil(el, s)) return;
  const there = stands(s), had = has(s); if (had) put(el, had, false); else if (!there) void look(el, s);
}
const zone = (f: (el: HTMLElement, s: Shown, e: IntersectionObserverEntry) => void, o: object): IntersectionObserver | null => (typeof IntersectionObserver !== 'function' ? null : new IntersectionObserver((es) => { for (const e of es) { const el = e.target as HTMLElement, s = boxes.get(el); if (s) f(el, s, e); } }, o));
// (A list is thrown past: somebody is asked for a row only once it stays. One that goes may be drawn anew in the same place, when more is known of the work: what was begun for it is not given up at once.)
const sight = zone((el, s, e) => {
  s.seen = e.isIntersecting; s.below = e.boundingClientRect.top >= innerHeight || e.boundingClientRect.bottom <= 0; clearTimeout(s.still);
  s.still = s.seen ? window.setTimeout(() => begin(el), 40) : window.setTimeout(() => { s.stop?.(); s.stop = undefined; }, 250);
}, { rootMargin: '160px' });
// (What the device has is drawn before it comes into sight: `scrollMargin` counts in a list that scrolls in its page; without it, as it does.)
const round = zone((el, s, e) => { if (e.isIntersecting) { near.add(el); come(el); } else { near.delete(el); unread(el); if (!s.pic) s.here = undefined; if (!el.isConnected) small(s); } }, { rootMargin: '700px 160px', scrollMargin: '700px 160px' });
function begin(el: HTMLElement): void {
  const s = boxes.get(el); if (!s || !el.isConnected || (sight && !s.seen)) return; whose(el, s); if (s.stop) return; const there = stands(s), had = has(s); if (had) put(el, had, false);
  if ((had || there) && good(s)) return; const no = nobody.get(s.x.key); if (no && no.until > Date.now() && no.of === tag(s)) { if (!s.pic) s.ask.none?.(); return; }
  let off = false, stop: (() => void) | undefined; const { sig, key } = s.x; s.stop = () => { off = true; stop?.(); };
  void (async () => {
    const own = await (s.own ??= choice(s)); if (off) return; if (await look(el, s) && !s.stale && (own ? s.pic : good(s))) { s.stop = undefined; return; } if (off) return; if (sight && !s.seen) { s.stop = undefined; return; }
    // (Its small copy is kept like any other cover of the library's.)
    if (own) { const { card } = s.x, b = await own.get().then((x) => (x && card ? keepOwn(key, own.from, x) : x)); if (off) return; if (b && draw(s, key, b, 'own', own.of, { sig: own.sig })) { s.stop = undefined; return; } }
    const C = await covers(); if (off) return; const w = C.want(subject(s), (g: Got) => { whose(el, s); if (off) { begin(el); return; } const p = g.old ? has(s) : undefined, dull = g.dull || !!own; if (p) { p.dull = dull; p.fit = g.sig; show(s, p); } else draw(s, key, g.blob, g.by, g.of, { mixed: g.mixed, still: g.old, dull, sig: g.sig }); }, s.below ? 1 : 0); stop = w.stop; await w.done; if (off) return; s.stop = undefined;
    // (There is none, or only one that is lent to it: looked for again when somebody may have one. At once, if it has got another entry meanwhile.)
    if (!C.missing(key)) { asked.set(key, s.x.sig); return; } if (s.x.sig !== sig) { begin(el); return; } again(s, C.when(key)); if (!s.pic) s.ask.none?.();
  })().catch(() => { s.stop = undefined; });
}
/** His own choice, taken as it is: a page he cut, a cover he picked. (Each is kept under the key its card had then, or under that of an
 *  entry that has come to the card since: any of them will do. A page names the work it was cut from: it came along with an entry of that
 *  one, and is not drawn here when that work has a card of its own, when it may not be seen now, or when something was taken off the card
 *  and that work is not among its entries: nobody can say then that it is still this one's.) */
async function choice(s: Shown): Promise<{ from: string; /** The key he chose it for. */ of: Held['of']; sig: string; get: () => Promise<Blob | null> } | null> {
  const { x } = s, { key, sig } = x, said = s.ask.own, on = mine(x), infos = said === undefined ? await keep().some<WorkInfo>(on.map(infoKey)).catch(() => undefined) : undefined;
  const cut = said ?? on.map((k) => infos?.get(infoKey(k))?.cover).find(Boolean), by = named(cut) ?? key, own = x.has(by) || !(x.split || x.off(by)) ? cut : undefined, at = own || said === null ? undefined : picked(x), his = at && chosenCover({ key: at, ids: {} }), from = own ?? (his ? his.url : undefined);
  // (Of a work that may not be seen, not that one either; nor a page of one that it is told of, though its entry has left the card.)
  const C = await covers(); if (!from || (await C.barred(subject(s))) || (own && !x.has(by) && (await C.barred({ key: by, work: bareWork(by) })))) return null; return { from, of: at || x.has(by) ? { o: at ?? by } : { ...(x.not(by) ? {} : { o: by }), on: x.keys }, sig, get: async () => (at && his && his.kept ? await chosenBytes({ key: at, ids: {} }) : undefined) ?? (await picture(from).catch(() => null)) };
}
/** The small copy here of the one he chose for a work of his library, for a place that draws its covers itself (aheadList.ts). */
export async function chosenHere(work: CoverWork): Promise<Blob | undefined> { const ask = { work }, x = now({ ask }), own = x.card && (await choice({ ask, x, seen: false })); return own ? ownCopy(x.key, own.from) : undefined; }
/** Nobody has one. When it was only that somebody was busy, it is asked for again by itself, if it still stands there. */
function again(s: Shown, when = Infinity): void {
  const { key } = s.x; nobody.set(key, { until: when, of: tag(s) }); const ms = when - Date.now(); if (ms > 30 * 60_000) return;
  setTimeout(() => { if (nobody.get(key)?.until !== when) return; nobody.delete(key); for (const el of near) if (boxes.get(el)?.x.key === key) begin(el); }, Math.max(1000, ms) + 50);
}
/** The cover of `work` in `box`, which has its size and its look already. */
export function showCover<T extends HTMLElement>(box: T, work: CoverWork, o: CoverOpts = {}): T {
  const how = o.how ?? coverOf({ ...work, mine: true }, o.place ?? 'library'); if (how === 'none') { o.none?.(); return box; }
  const ask = { ...o, work }, x = now({ ask }), s: Shown = { ask, x, turn: turns.get(x.key), seen: !sight }; unread(box); boxes.set(box, s); box.dataset.cov = x.key; const had = has(s); /* (Drawn at once, it is told at once too of what changes: the observer has not seen it yet.) */ if (had) { near.add(box); put(box, had, false); } else veil(box, s);
  if (sight && round) { sight.observe(box); round.observe(box); } else { near.add(box); setTimeout(() => begin(box), 60); } return box;
}
const css = (): void => { if (!document.getElementById('cov-css')) document.head.append(h('style', { id: 'cov-css' }, '.cov-blur img { filter: blur(12px); transform: scale(1.2); } .mw-art.cov-blur img { filter: blur(26px); }')); };
/** Nobody had one when it was looked for: a menu offers to look again. */
export const coverMissing = (work: CoverWork): boolean => nobody.has(now({ ask: { work } }).key);
/** Looked for again, or drawn anew after the reader chose another one. */
export async function coverAgain(work: CoverWork | string): Promise<void> { const id = typeof work === 'string' ? itsBy(work).key : now({ ask: { work } }).key; await (await covers()).again(id); anew(id); }
/** His «Refresh»: the picture the work's card names now, if that is another one than the one kept. */
export const coverRenew = (work: CoverWork, signal: AbortSignal): Promise<unknown> => renewCovers([subject({ ask: { work } })], signal, 1).catch(() => undefined);
/** (What was drawn stays until the new one is there.) */
function anew(k: string): void {
  const x = itsBy(k), id = x.key; nobody.delete(id); asked.delete(id); leave(x); turns.set(id, (turns.get(id) ?? 0) + 1);
  for (const el of near) { const s = boxes.get(el); if (s?.x.key !== id) continue; s.stop?.(); s.stop = undefined; come(el); begin(el); }
}
/** An entry as a source lists it. */
export const sourceWork = (m: { sourceId: string; url: string; title: string; cover?: string; genres?: string[] }): CoverWork => bareWork(`src:${m.sourceId}|${m.url}`, m.title, { ...(m.cover ? { cover: m.cover } : {}), ...(m.genres ? { genres: m.genres } : {}) });
