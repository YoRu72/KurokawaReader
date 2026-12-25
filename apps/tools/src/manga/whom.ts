// Whom to ask, in which order, and when it is enough: one rule for all who ask extensions of their own accord — the page of
// a work, a search, somebody's page, the covers. The lists hold thousands, and each that is not on the device is fetched,
// checked and loaded before it says a word, whether anybody still waits for it or not. So:
//   · What is in a language the reader does not read is asked by his tap alone.
//   · First come those known to have it, then those he pinned, then those seen to carry a group he starred (carriers.ts), then
//     those he uses, then those on the device that are well, then the likeliest.
//   · With nothing found a page goes on through all of his languages. With something it goes so far, and then as slowly as
//     what nobody waits for; with enough it is slow at once and ends there (pace.ts `enough`, `quietly`). The rest waits
//     for one tap.
//   · What nobody waits for fetches nothing, but for a few a day where the line costs nothing.
//   · The section is left: nothing more begins, what runs is called off, and it goes on from there when he is back.
// Nothing here asks. (How many at once the phone bears is asks.ts's to say, who is ill sourceHealth.ts's.)
import { appAway, device, onStrain, strained, type Need } from './asks';
import { carries } from './carriers';
import { conn } from './conn';
import type { EngineChapter, EngineSource } from './engine';
import { langMatch, langTag, UNKNOWN } from './lang';
import { libraryPort } from './library';
import { numbers, type Numbers } from './pace';
import { mangaPrefs, readingLangs } from './prefs';
import type { MangaQuery } from './query';
import { chance, didWell, wasHere } from './sourceHealth';
import type { Lang, LibraryEntry } from './types';

type Src = Pick<EngineSource, 'id' | 'lang' | 'version'> & Partial<Pick<EngineSource, 'pkg' | 'home' | 'ownServer' | 'known'>> & { here?: boolean };
/** The how-manieth of his languages it is in. One that does not say, or has them all, comes after the first; Infinity: none
 *  of them. */
export function langAt(s: Pick<EngineSource, 'lang'>, langs: readonly Lang[] = readingLangs()): number { const l = langTag(s.lang); if (l === UNKNOWN || s.lang === 'all') return 1.5; const i = langs.findIndex((x) => langMatch(l, x) > 0); return i < 0 ? Infinity : i + 1; }
/** Whether one is asked of its own accord for this search: true; false: only by his tap, for it is in a language he does not
 *  read; null: not at all. */
export function turnOf(q: Pick<MangaQuery, 'sources' | 'readIn'>): (s: Pick<EngineSource, 'id' | 'lang' | 'supported' | 'ownServer'>) => boolean | null {
  const p = mangaPrefs(), chosen = Array.isArray(q.sources) ? q.sources : null, mine = new Set(chosen ?? p.sources), only = !!chosen || q.sources === 'pinned', langs = q.readIn.length ? q.readIn : readingLangs(p);
  return (s) => (!s.supported || (only ? !mine.has(s.id) : p.off.includes(s.id) || (s.ownServer && !mine.has(s.id))) ? null : mine.has(s.id) || langAt(s, langs) < Infinity);
}
/** Its file is on the device. (The engine says `known` of one that was asked before; no engine says `here` yet, so it is no field of engine.ts.) */
export const here = (s: Src): boolean => s.here ?? (!!s.known || wasHere(s));

/** How many works of the library stand at each: those he uses. */
let uses: { of: readonly LibraryEntry[]; n: Map<string, number> } | null = null;
function used(): Map<string, number> { const of = libraryPort.all(); if (uses?.of !== of) { const n = new Map<string, number>(); for (const e of of) for (const id of new Set(e.work.sourceRefs.map((r) => r.sourceId))) n.set(id, (n.get(id) ?? 0) + 1); uses = { of, n }; } return uses.n; }
/** In the order they are worth asking. `first`: chosen for this very thing; `has`: known to have it; `pinned`: his own order.
 *  (Of those nobody knows anything about, two in the first of his languages and then one in each other: a work may have got
 *  further in his second.) */
export function inOrder<S extends Src & { name?: string }>(list: readonly S[], o: { langs?: readonly Lang[]; first?: readonly string[]; pinned?: readonly string[]; has?: (s: S) => boolean } = {}): S[] {
  const langs = o.langs ?? readingLangs(), nth = (l: readonly string[] = []): ((s: S) => number) => { const m = new Map(l.map((id, i) => [id, i])); return (s) => m.get(s.id) ?? Infinity; }, first = nth(o.first), pins = nth(o.pinned ?? mangaPrefs().sources), use = used(), loved = carries(), now = Date.now();
  const rank = new Map(list.map((s, i) => [s, [first(s), o.has?.(s) ? 0 : 1, pins(s), loved(s.id) ? 0 : 1, -(use.get(s.id) ?? 0), didWell(s, now) ? 0 : 1, here(s) ? 0 : 1, 0, -Math.round(chance(s) * 5), i]]));
  const by = (a: S, b: S): number => { const x = rank.get(a)!, y = rank.get(b)!; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };
  const met = new Map<string, number>(); for (const s of [...list].sort(by)) { const r = rank.get(s)!, l = langAt(s, langs), k = `${r.slice(0, 7).join()}|${l}`, n = met.get(k) ?? 0; met.set(k, n + 1); r[7] = l === Infinity ? l : (l === 1 ? Math.floor(n / 2) : n) + l / 100; } return [...list].sort(by);
}

/* ---------- what nobody waits for ---------- */
const SPENT = 'kt.tmp.manga.ahead'; const today = (): string => new Date().toDateString();
const spent = (): number => { try { const x = JSON.parse(localStorage.getItem(SPENT) ?? 'null') as { d: string; n: number } | null; return x?.d === today() ? x.n : 0; } catch { return 0; } };
const spend = (): void => { try { localStorage.setItem(SPENT, JSON.stringify({ d: today(), n: spent() + 1 })); } catch { /* full */ } };
/** The section stands open. (Where there is no address at all, in a test, it does.) */
export const inSection = (): boolean => typeof location === 'undefined' || /^#\/manga(?:[/?]|$)/.test(location.hash);
/** The app's own work may go on: he is in the section. (Fetching for it, only while the phone is neither hot nor saving its battery.) */
export const mayWork = (): boolean => inSection() && !appAway();
const left = (n: Numbers): number => (mayWork() && !strained() ? Math.max(0, Math.min(n.ahead.most, n.day.fill) - spent()) : 0), mayFetch = (n: Numbers): boolean => left(n) > 0;
/** For what nobody waits for: whether this one may be asked now; and that it is (`taken`), for what the day has left. */
export const mayTake = (s: Src): boolean => mayWork() && (here(s) || mayFetch(numbers(device(), conn())));
export const taken = (s: Src): void => { if (!here(s)) spend(); };

/* ---------- one round of asking ---------- */
/** 0: nothing worth having yet · 1: something · 2: enough. */
export type Got = 0 | 1 | 2;
export interface Stand { /** Being asked, and at most. */ out: number; most: number; /** Asked by now, those among them. */ asked: number; got: Got; need: Need; /** He tapped these: they are asked whatever holds else. */ tapped?: ReadonlySet<string>; /** Known to have it: asked even when there is enough, for what is new there. */ sure?: (id: string) => boolean; /** Only a card wants it: so many at most are fetched for it. */ cap?: number }
const live = new Set<Round>(); let wired = false;
function wire(): void {
  if (wired) return; wired = true; const look = (): void => { for (const r of [...live]) r.look(); };
  // (A page is put away, or given back, in the same turn as the address changes; who is told first is not said.)
  if (typeof window !== 'undefined') for (const k of ['hashchange', 'kt:returned']) window.addEventListener?.(k, () => { look(); setTimeout(look, 0); }); onStrain(look);
}
/** So long after its page was left whoever opens next may take a round up (the reader, from the work's page). */
const GRACE = 1500;
export class Round {
  /** He said «ask the rest». */ all = false; private fetched = 0; private from = 0; private found: number | undefined; private still = false; private left = false; private timer: ReturnType<typeof setTimeout> | undefined; private readonly bound = inSection();
  /** `there`: the page it is for is on the screen. `hold`: what runs is called off, nothing begins till `go`. */
  constructor(private o: { hold: () => void; go: () => void; there?: () => boolean }) { live.add(this); wire(); this.still = !this.inPlace(); }
  private inPlace(): boolean { return !this.left && (!this.bound || inSection()) && !appAway() && (this.o.there?.() ?? true); }
  /** (App or page out of sight for a moment: what was asked may still answer. The section left: it is of no use to anybody.) */
  look(): void { const still = !this.inPlace(), was = this.still; this.still = still; if (this.bound && !inSection()) this.o.hold(); else if (was && !still) this.o.go(); }
  get stands(): boolean { return this.still; }
  /** So many are asked at the page's own pace, with so much found. (Found late, a few more are, so that it does not stand alone.) */
  private pace(got: Got, n: Numbers): number { const more = n.enough.title.waves * n.wave.size; return this.all || !got ? Infinity : Math.max(this.from + (n.quietly?.to ?? (got > 1 ? 0 : more)), got > 1 ? 0 : (this.found ?? 0) + more); }
  /** … and in all, as far as can be told: there may be more of them on the device. */
  limit(got: Got): number { const n = numbers(device(), conn()); return this.pace(got, n) + (got === 1 && n.quietly ? left(n) : 0); }
  /** Who of `line` is next, and who waits for it. `wait`: nobody just now. `over`: nobody more by itself. */
  next<S extends Src>(line: readonly S[], a: Stand): { s: S; need: Need } | 'wait' | 'over' {
    if (!line.length) return 'over'; if ((this.still = !this.inPlace())) return 'wait'; const his = a.tapped?.size ? line.find((s) => a.tapped!.has(s.id)) : undefined; if (his || this.all) return a.out < a.most ? { s: his ?? line[0], need: a.need } : 'wait';
    if (a.got) this.found ??= a.asked; const n = numbers(device(), conn()), over = a.asked >= this.pace(a.got, n), on = over && a.got === 1 && !!n.quietly, slow = a.got > 1 || on, need: Need = slow ? 2 : a.need; if (over && !on) { line = line.filter((s) => a.sure?.(s.id)); if (!line.length) return 'over'; } const at = slow ? Math.min(a.most, n.quietly?.at ?? 0) : a.most; if (a.out >= at) return at ? 'wait' : 'over'; // (On a line that counts nothing is asked quietly: it ends there.)
    const any = need > 1 ? mayFetch(n) : this.fetched < Math.min(n.fetch, a.cap ?? Infinity), s = any ? line[0] : line.find(here); return s ? { s, need } : 'over';
  }
  /** It is asked now. */
  begins(s: Src, need: Need): void { if (here(s)) return; this.fetched++; if (need > 1 && !this.all) spend(); }
  /** He came to the end of what there is and wants more: as far again. */
  further(asked: number): void { this.from = asked; this.found = undefined; }
  /** Its page was left, and here is somebody who goes on with it. */
  leave(): void { clearTimeout(this.timer); this.timer = setTimeout(() => { this.left = true; this.look(); }, GRACE); }
  /** Somebody goes on with it. `there`: his page, where it is another than the one it was begun for (that one is gone for good). */
  back(there?: () => boolean): void { if (there) this.o = { ...this.o, there }; clearTimeout(this.timer); this.left = false; this.still = !this.inPlace(); }
  end(): void { clearTimeout(this.timer); live.delete(this); }
}

/* ---------- enough chapters ---------- */
/** The extensions whose list of a work is a whole one: nine tenths of all there is in that language (`first`: in the first of
 *  his). `short`: even those end well before the work does (`to`), so they may be its beginning only. `anew`: its numbers
 *  begin anew with each volume and say nothing of how far a list goes. */
export function wholeLists(lists: readonly { sourceId: string; lang?: Lang; part?: number; chapters: readonly EngineChapter[] }[], langs: readonly Lang[], o: { to?: number; anew?: boolean } = {}): { lists: { id: string; first: boolean }[]; short: boolean } {
  const by = new Map<number, Map<string, Set<string>>>(), top = new Map<number, number>();
  for (const s of lists) for (const c of s.chapters) {
    if ((c.access ?? 'open') !== 'open') continue; const l = langTag(c.lang ?? s.lang ?? UNKNOWN), i = l === UNKNOWN ? langs.length : langs.findIndex((x) => langMatch(l, x) > 0); if (i < 0) continue; const n = s.part ?? (c.number !== undefined && c.number >= 0 ? Math.floor(c.number) : undefined);
    const at = by.get(i) ?? by.set(i, new Map()).get(i)!; (at.get(s.sourceId) ?? at.set(s.sourceId, new Set()).get(s.sourceId)!).add(`${s.part ? c.number ?? c.name : ''}|${o.anew ? c.volume ?? '' : ''}|${n ?? c.name}`); if (n !== undefined) top.set(i, Math.max(top.get(i) ?? 0, n));
  }
  const out = new Map<string, boolean>(); let far = 0;
  for (const [i, at] of by) { const all = new Set([...at.values()].flatMap((x) => [...x])).size, best = Math.max(...[...at.values()].map((x) => x.size), o.anew ? 0 : Math.min(top.get(i) ?? 0, all)); far = Math.max(far, top.get(i) ?? 0, all); for (const [id, x] of at) if (x.size >= best * 0.9) out.set(id, out.get(id) || i === 0); }
  return { lists: [...out].map(([id, first]) => ({ id, first })), short: !o.anew && far < (o.to ?? 0) * 0.9 };
}
