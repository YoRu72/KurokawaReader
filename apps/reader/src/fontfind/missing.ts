// The open book's missing fonts, one by one, and what is done about each: a font of the reader's own that matches the
// name is put in as the book opens (no request made); the others are looked for when asked — or by themselves, when that
// is on —, drawn on the open page at once, and kept only when the reader says so. What was decided for a name is
// remembered for every book that asks for it. Pictures alone (comics) have no fonts and are not looked at.
import { db } from '../db';
import { facesSync, fontsSync, listFonts, onFontsChange, wearFont, type CustomFont } from '../fonts';
import { getSettings } from '../settings';
import { matchScore, STRONG } from '../../../../shared/font-ts/match';
import { normFamily, subsetsFor } from '../../../../shared/font-ts/normalise';
import type { Tried, TryResult } from '../../../../shared/font-ts/tryout';
import { looksByItself, noteWorn, openBook, setLackCount, type OpenBook } from './open';

/** One font a book asks for and does not hold. `locked`: it is in the book, in a file only another reader opens.
 *  `asIs`: left as the file draws it (a PDF's Arabic: pdffonts.ts). */
export interface Lack { key: string; name: string; sample: string; locked?: boolean; asIs?: boolean }
export type LackState = { s: 'idle' | 'left' | 'standin' } | { s: 'here'; font: CustomFont; byName: boolean } | { s: 'looking'; percent?: number; stop: AbortController }
  | { s: 'found'; font: Tried } | { s: 'check'; host: string; label: string } | { s: 'no'; why: Exclude<TryResult['state'], 'ready' | 'check' | 'stopped'> };
interface Look { book: OpenBook; lacks: Lack[]; state: Map<string, LackState> }
let look: Look | null = null; let coming: Promise<Look | null> | null = null; const subs = new Set<() => void>(); const tell = (): void => { for (const f of subs) f(); };
/** The name a font found, not kept yet, is drawn by on the open page (the shelf of tried fonts may have let it go). */
export const foundCss = (l: Lack): string => (look?.book.kind === 'pdf' ? `PF-${l.key}` : l.name);
export const onLacks = (fn: () => void): (() => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
export const lacks = (): Lack[] => look?.lacks ?? [];
export const stateOf = (l: Lack): LackState => look?.state.get(l.key) ?? { s: 'idle' };
const ARABIC = /[\u0600-\u06ff]/;

/* ---------- what was decided for a name ---------- */
export const CHOICES_KEY = 'kr.fontChoices';
type Choice = { font: string } | { left: true };
const choices = (): Record<string, Choice> => { try { const j: unknown = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, Choice>) : {}; } catch { return {}; } };
function choose(key: string, c: Choice | null): void { const all = choices(); delete all[key]; if (c) all[key] = c; const l = Object.entries(all).slice(-400); try { localStorage.setItem(CHOICES_KEY, JSON.stringify(Object.fromEntries(l))); } catch { /* full */ } }

/** A font of the reader's own for a name: the one chosen for it, else one that is it by its names. */
function mineFor(l: Lack): { font: CustomFont; byName: boolean } | null {
  const c = choices()[l.key]; const list = fontsSync().filter((f) => !f.damaged); if (c && 'font' in c) { const f = list.find((x) => x.id === c.font); if (f) return { font: f, byName: false }; }
  const best = list.map((f) => ({ f, s: Math.max(...[...(f.names ?? []), f.name].map((n) => (normFamily(n) === l.key ? 1 : matchScore(l.name, n)))) })).sort((a, b) => b.s - a.s)[0]; return best && best.s >= STRONG ? { font: best.f, byName: true } : null;
}

/** Arabic letters under a name nobody has: the app's own page font draws them, whatever became of the search. */
const needsStandIn = (k: Look, l: Lack): boolean => k.book.kind === 'text' && (ARABIC.test(l.sample) || ARABIC.test(l.name));

/* ---------- drawn on the page ---------- */
/** A kept font's faces, for the page to draw a name with. */
async function facesOf(id: string): Promise<import('./bookfonts').Face[]> {
  const out: import('./bookfonts').Face[] = []; for (const f of facesSync(id)) { if (f.damaged) continue; const b = await db.getFile(`font:${f.id}`); if (b) out.push({ data: await b.arrayBuffer(), weight: f.weights ? `${f.weights[0]} ${f.weights[1]}` : f.weight ? String(f.weight) : undefined, italic: f.italic }); } return out;
}
const triedFaces = (x: Tried): import('./bookfonts').Face[] => x.files.map((f) => ({ data: f.bytes.slice().buffer as ArrayBuffer, weight: f.facts.weights ? `${f.facts.weights[0]} ${f.facts.weights[1]}` : String(f.facts.weight), italic: f.facts.italic }));
/** Whether the book's own look is drawn at all (without it, its styles' fonts are not asked for). */
export const ownLook = (): boolean => openBook()?.kind === 'pdf' || getSettings().publisherStyles;
async function draw(k: Look): Promise<void> {
  if (k !== look || openBook() !== k.book) return; noteWorn();
  if (k.book.kind === 'pdf') {
    const by = new Map<string, string | null>();
    for (const l of k.lacks) { const st = stateOf(l); let css: string | null = null; if (l.asIs) css = null; else if (st.s === 'here') { await wearFont(st.font.id); css = st.font.family; } else if (st.s === 'found') { css = `PF-${l.key}`; if (on.get(css) !== st.font.id) { on.set(css, st.font.id); await (await import('./bookfonts')).wearAs(css, triedFaces(st.font)); } } by.set(l.key, css); }
    if (![...by.values()].some(Boolean) && !drew) return; drew = true; const P = await import('./pdffonts'); if (k === look && k.book.viewer) await P.putIn(k.book.viewer, by, k.lacks.some((l) => l.asIs)); return;
  }
  const B = await import('./bookfonts');
  for (const l of k.lacks) {
    const st = stateOf(l); const mark = st.s === 'here' ? st.font.id : st.s === 'found' ? st.font.id : st.s === 'left' ? 'left' : needsStandIn(k, l) ? 'standin' : ''; if (on.get(l.name) === mark || (st.s === 'looking' && on.has(l.name))) continue; on.set(l.name, mark);
    if (st.s === 'here') await B.wearAs(l.name, await facesOf(st.font.id)); else if (st.s === 'found') await B.wearAs(l.name, triedFaces(st.font));
    else if (mark === 'standin') await B.standIn(l.name); else B.takeOff(l.name);
  }
}
const on = new Map<string, string>(); let drew = false;

/** How many are still to be had, said on the tab and in the reading options. */
const recount = (k: Look): void => setLackCount(k.lacks.filter((x) => !x.asIs && !['here', 'left', 'found'].includes(k.state.get(x.key)?.s ?? 'idle')).length);

/* ---------- looked at ---------- */
/** The open book's missing fonts, looked at once, with those the reader has put in. */
export function lookAtBook(again = false): Promise<Look | null> {
  const b = openBook(); if (!b) return Promise.resolve(null); if (look?.book === b && !again) return Promise.resolve(look); if (coming && !again) return coming;
  const p: Promise<Look | null> = (async () => {
    await listFonts(); const list = b.kind === 'pdf' ? await (await import('./pdffonts')).lacksOf(b.viewer!) : await (await import('./bookfonts')).lacksOf(b);
    if (openBook() !== b) return null; const k: Look = { book: b, lacks: list, state: new Map(again && look ? look.state : []) }; look = k;
    for (const l of list) if (!k.state.has(l.key) || k.state.get(l.key)!.s === 'idle') settle(k, l); recount(k); await draw(k).catch(() => undefined); tell(); return k;
  })().finally(() => { if (coming === p) coming = null; });
  coming = p; return p;
}
/** What a name is drawn with when nothing is looked for. */
function settle(k: Look, l: Lack): void {
  const c = choices()[l.key]; if (c && 'left' in c) { k.state.set(l.key, { s: 'left' }); return; } if (l.asIs) return; const m = mineFor(l); if (m) k.state.set(l.key, { s: 'here', ...m }); else if (needsStandIn(k, l)) k.state.set(l.key, { s: 'standin' }); else k.state.set(l.key, { s: 'idle' });
}
/** The reader's own work at opening: known fonts put in; the others looked for when that is on. */
export async function atOpening(): Promise<void> { const k = await lookAtBook(); if (k && looksByItself()) { const { metered } = await import('./engine'); if (!metered()) await findAll(true); } }
const set = (k: Look, l: Lack, s: LackState): void => { k.state.set(l.key, s); if (k === look) { recount(k); tell(); } };

/** The reader's own fonts changed while the book is open: a file added for a name that a site would not give by itself is
 *  put in at once, one taken off lets its name go. (Many, one after another: looked through once, after the last.) */
let news = 0;
onFontsChange(() => { if (!look) return; window.clearTimeout(news); news = window.setTimeout(() => { const k = look; if (!k) return; const have = new Set(fontsSync().map((f) => f.id)); let any = false;
  for (const l of k.lacks) { const st = stateOf(l); if (l.asIs || (st.s === 'here' ? have.has(st.font.id) : !['idle', 'standin', 'no', 'check'].includes(st.s))) continue; const m = mineFor(l); if (m) k.state.set(l.key, { s: 'here', ...m }); else if (st.s === 'here') settle(k, l); else continue; any = true; }
  if (any) { recount(k); tell(); void draw(k).catch(() => undefined); } }, 300); });

/* ---------- looked for ---------- */
export const wanted = (): Lack[] => lacks().filter((l) => !l.asIs && ['idle', 'standin', 'no', 'check'].includes(stateOf(l).s));
export async function findOne(l: Lack, quiet = false): Promise<void> {
  const k = look; if (!k || l.asIs) return; const now = stateOf(l); if (now.s === 'looking') return; const stop = new AbortController(); const me: LackState = { s: 'looking', stop }; set(k, l, me);
  const E = await import('./engine'); if (now.s === 'check') (await E.engine()).q.resume(now.host);
  const r = await E.lookFor(l.name, { signal: stop.signal, subsets: l.sample ? subsetsFor(l.sample) : undefined, on: (n) => { if (k.state.get(l.key) === me) { me.percent = n ?? undefined; if (k === look) tell(); } } }).catch(() => ({ state: 'failed' as const }));
  if (k !== look || k.state.get(l.key) !== me) return;
  if (r.state === 'ready') { const T = await import('../../../../shared/font-ts/tryout'); if (await T.wearTried(r.font.id)) set(k, l, { s: 'found', font: r.font }); else set(k, l, { s: 'no', why: 'broken' }); }
  else if (r.state === 'here') { const f = fontsSync().find((x) => x.id === r.id); if (f) set(k, l, { s: 'here', font: f, byName: true }); else set(k, l, { s: 'no', why: 'notFound' }); }
  else if (r.state === 'check') set(k, l, { s: 'check', host: r.host, label: r.label }); else if (r.state === 'stopped') { settle(k, l); set(k, l, stateOf(l)); } else set(k, l, { s: 'no', why: r.state });
  await draw(k).catch(() => undefined);
  // (Found by itself: kept at once, as asked by that switch, so it is not fetched at every opening.)
  if (quiet && stateOf(l).s === 'found') await keepOne(l);
}
/** All that are missing, two at a time. */
export async function findAll(quiet = false): Promise<void> { const q = wanted(); await Promise.all([0, 1].map(async () => { for (let l = q.shift(); l; l = q.shift()) await findOne(l, quiet); })); }
export async function keepOne(l: Lack): Promise<boolean> {
  const k = look; const st = stateOf(l); if (!k || st.s !== 'found') return false; const r = await (await import('./keep')).keepTried(st.font); if (r.state === 'broken') return false;
  choose(l.key, { font: r.font.id }); await wearFont(r.font.id); set(k, l, { s: 'here', font: r.font, byName: true }); await draw(k); return true;
}
/** A font of the reader's own for this name, in every book that asks for it (`null`: found out anew). */
export async function useFor(l: Lack, font: CustomFont | null): Promise<void> { const k = look; if (!k) return; choose(l.key, font ? { font: font.id } : null); if (font) set(k, l, { s: 'here', font, byName: false }); else { settle(k, l); set(k, l, stateOf(l)); } await draw(k); }
export async function leaveIt(l: Lack): Promise<void> { const k = look; if (!k) return; const st = stateOf(l); if (st.s === 'looking') st.stop.abort(); choose(l.key, { left: true }); set(k, l, { s: 'left' }); await draw(k); }
/** The page made anew (the book's own look turned on, a chapter fetched): what the names are drawn with stands; those
 *  now drawn are looked at again. */
export async function pageChanged(): Promise<void> { if (look && look.book === openBook()) await lookAtBook(true); }
/** Another page of a PDF drawn: the fonts put in are put in there too. */
let later = 0; export function pageDrawn(): void { if (!drew) return; window.clearTimeout(later); later = window.setTimeout(() => { if (look) void draw(look); }, 400); }
/** The book closed: what was put in for it alone let go. */
export function closed(): void { const k = look; look = null; coming = null; on.clear(); drew = false; for (const s of k?.state.values() ?? []) if (s.s === 'looking') s.stop.abort(); void import('./bookfonts').then((m) => { if (!look) m.takeOff(); }); tell(); }
