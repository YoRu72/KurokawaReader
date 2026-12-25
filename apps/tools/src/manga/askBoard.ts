// What has come in, as cards. Hundreds of sources say thousands of things, and the rules of one card per work (works.ts)
// weigh everything against everything: so only entries that share a name or a number are put before them together, and
// again only where something new was said. Entries that say the very same count as one there. Whether a card fits is
// decided with everything known of it (fits.ts), and in which order they stand; the outcome is the same whoever answered
// first. An entry with nothing but an equal title is never joined to a work: it stands under its card as «alike», since
// two cards of one name are what nobody wants to see, and the wrong chapters under a work even less.
import { getLang } from '../i18n';
import { conditionsOf, evidenceOf, judge, type Condition, type Voice } from './fits';
import { mangaPrefs } from './prefs';
import { adultOn, asksShown, isAdult, mayShow, own, shown } from './policy';
import { needsAdult, withLeftOut, type Held, type MangaQuery, type QueryPerson } from './query';
import { forAdults, olderOf } from './rated';
import { earTitle, findWords, longWords, volumeOf, withoutVolume } from './proofs';
import { nameKeys, normTitle, partOf, readTitle, shownTitle } from './titles';
import type { SourceRef, Work, WorkFacts } from './types';
import { buildWorks, keysOf, keysOfFacts, type HandLinks } from './works';

export interface Card {
  work: Work;
  /** Entries of sources with the same title and no proof that they are this work. */
  alike: SourceRef[];
  fits: 'yes' | 'unknown';
  /** What nobody could say of it (ids of its conditions). */
  open: string[];
  /** Only found by words that were asked for something else, and nobody has said yet that it holds: not shown. */
  hidden: boolean;
  match: number; near: number; places: number; adult: boolean; score?: number; year?: number; name: string;
  /** Its names, plain. */
  names?: string[];
}
const NOTHING = { types: [], tags: [], groups: [], langs: [], sources: [] };
const CUT = /^(.{8,}?)\s*(?:\.{3,}|…)\s*$/u;
const isCatalogue = (f: WorkFacts): boolean => f.from === 'al' || f.from === 'md' || f.from === 'mb';
const strength = (w: Work): number => (w.ids.al ? 3 : w.ids.md?.length || w.ids.mb ? 2 : 1);

/** Whatever two entries of one work may have in common: rather too much than too little, it is only looked at together.
 *  (Also a name by ear, long words of a name by the same people, and the catalogue whose picture it shows. Not the story: a
 *  list seldom tells it, and a line one site writes under everything can only be known as such with all its works in view.) */
function linksOf(f: WorkFacts): string[] {
  const out = new Set<string>([...keysOfFacts(f), ...(f.editionOf ?? []), ...(f.ids.mal ? [`mal:${f.ids.mal}`] : [])]); const name = (s: string | undefined): void => { const k = s ? normTitle(s) : ''; if (k) out.add(`t:${k}`); };
  const authors = [...f.authors, ...(f.authorsAlt ?? [])];
  for (const t of f.titles) { const r = readTitle(t.text, { authors }); for (const s of [t.text, r.base, r.parent, partOf(r.base)?.series, ...(r.others ?? []), ...(r.doubts ?? []).flatMap((d) => [d.name, d.or])]) name(s); }
  const bases = f.titles.map((t) => readTitle(t.text, { authors }).base), v = isCatalogue(f) ? null : volumeOf(bases, true); if (v !== null) for (const b of bases) name(withoutVolume(b, v)); // (one volume of a series, uploaded alone)
  if (f.shown?.al) out.add(`al:${f.shown.al}`); for (const id of f.shown?.md ?? []) out.add(`md:${id}`);
  // (Not by the makers' own name, which half of their books may bear: «Rumiko Takahashi's …».)
  const who = [...new Set(authors.flatMap(nameKeys))], own = new Set(authors.flatMap((a) => [...longWords(a)])); for (const t of f.titles) { const ear = earTitle(t.text); if (ear.length > 4) out.add(`e:${ear}`); for (const w of pairsOf(findWords(t.text), own)) for (const n of who) out.add(`w:${n}|${w}`); }
  return [...out];
}
/** Names that are nearly the same have four of five words in common, in any order, or their beginning: two of them that stand
 *  side by side when they are sorted, or the first two. (One word alone would put half of what a person made together.) */
function pairsOf(words: readonly string[], own: ReadonlySet<string>): string[] {
  const l = [...words].sort(), pair = (a: string, b: string): string[] => (own.has(a) && own.has(b) ? [] : [a < b ? `${a} ${b}` : `${b} ${a}`]); return [...l.slice(1).flatMap((w, i) => pair(l[i], w)), ...(words.length > 1 ? pair(words[0], words[1]) : [])];
}
/** What the rules of one card look at. Two entries of sources that are equal in it are weighed as one. */
function alikeKey(f: WorkFacts, byHand: ReadonlySet<string>): string {
  if (isCatalogue(f) || Object.values(f.ids).some((x) => (Array.isArray(x) ? x.length : x)) || f.editionOf?.length || byHand.has(f.at)) return f.at;
  return JSON.stringify([f.titles.map((t) => `${t.kind}${normTitle(t.text)}`).sort(), [...f.authors, ...(f.authorsAlt ?? [])].map((x) => x.toLowerCase()).sort(), f.year, f.format, f.origin, f.status, !!f.doujinshi, f.edition, f.shown, (f.drawn ?? []).map((x) => x.toLowerCase()).sort(), (f.contents ?? []).map(normTitle).sort(), f.firstChapter, !!f.adult, !!f.adultSite, f.rating, f.young, !!f.longStrip, f.chapters, f.volumes, f.pages, f.made, !!f.drewOnly, (f.about ?? []).map((x) => x.toLowerCase()).sort()]);
}
interface Heap { ats: Set<string>; links: string[]; cards: Card[] | null; /** Entries of a catalogue nobody has told of, which would settle something. */ ask: string[] }

export class Board {
  private voices = new Map<string, Voice>(); private kept = new Set<string>(); private heapOf = new Map<string, Heap>(); private heaps = new Set<Heap>();
  private conditions: Condition[]; private mine: Condition[]; private byHand: Set<string>; private text: string; private order: (a: Card, b: Card) => number;
  /** `asked`: the search as typed. `place`: the reader's own order of sources, the first one first. `also`: how else somebody is
   *  written. */
  constructor(held: Held, private asked: MangaQuery, private hand: HandLinks, private place: (sourceId: string) => number = () => 0, also?: (p: QueryPerson) => readonly string[]) {
    // (What is always left out never touches a work the reader added.)
    this.conditions = conditionsOf(held, asked, also); this.mine = conditionsOf(withLeftOut(asked, NOTHING), asked, also); this.byHand = new Set([...hand.same, ...hand.apart].flat()); this.text = normTitle(asked.text); this.order = orderOf(asked);
  }
  get size(): number { return this.voices.size; }
  /** What was said of a card's work, the catalogues first, then its sources in their order; and after them the entries alike,
   *  which are the card should its own sources be gone. (Of a work that sixty have the first dozen says it all.) */
  said(w: Work, alike: readonly SourceRef[] = []): WorkFacts[] { const of = (l: readonly string[]): WorkFacts[] => l.flatMap((k) => this.voices.get(k)?.facts ?? []); return [...of(keysOf(w)).sort((a, b) => Number(!!a.ref) - Number(!!b.ref)).slice(0, 12), ...of(alike.map((r) => `src:${r.sourceId}|${r.url}`)).slice(0, 4)]; }
  add(list: readonly Voice[]): void {
    for (const v of list) {
      const at = v.facts.at, had = this.kept.delete(v.facts.at) ? undefined : this.voices.get(at);
      if (had) {
        // (Told twice, by two requests to one place: whatever either was promised holds, and the better place counts.)
        const met = new Set([...(had.met ?? []), ...(v.met ?? [])]), needs = v.needs && had.needs ? new Set([...v.needs].filter((x) => had.needs!.has(x))) : undefined, rank = Math.min(had.rank, v.rank);
        if (met.size === (had.met?.size ?? 0) && rank === had.rank && (needs?.size ?? 0) === (had.needs?.size ?? 0)) continue;
        this.voices.set(at, { ...had, rank, met, needs }); this.heapOf.get(at)!.cards = null; continue;
      }
      this.voices.set(at, v); const links = linksOf(v.facts); for (const k of links.slice()) if (this.byHand.has(k)) this.hand.same.forEach(([a, b], i) => { if (a === k || b === k) links.push(`hand:${i}`); });
      const found = [...new Set(links.flatMap((k) => this.heapOf.get(k) ?? []))].sort((a, b) => b.links.length - a.links.length); const heap: Heap = found[0] ?? { ats: new Set(), links: [], cards: null, ask: [] };
      for (const o of found.slice(1)) { for (const k of o.links) this.heapOf.set(k, heap); heap.links.push(...o.links); for (const x of o.ats) heap.ats.add(x); this.heaps.delete(o); }
      for (const k of links) if (this.heapOf.get(k) !== heap) { this.heapOf.set(k, heap); heap.links.push(k); }
      heap.ats.add(at); heap.cards = null; this.heaps.add(heap);
    }
  }
  /** The reader's own works that fit by what is kept of them: they are there at once, without a network, and also when what
   *  is always left out keeps the catalogues from naming them. Whoever answers later knows more, and takes their place. */
  addMine(works: readonly Work[]): void {
    const synopses: WorkFacts['synopses'] = [];
    for (const w of works) {
      const { key, editions: _e, sourceRefs, relations: _r, adultFrom: _a, synopses: _s, adult, ...known } = w, kind = key.split(':')[0], main = w.titles.slice(0, 1), at = (r: SourceRef): string => `src:${r.sourceId}|${r.url}`;
      const facts: WorkFacts = { ...known, synopses, at: key, from: kind === 'src' ? key.slice(4).split('|')[0] : kind, ...(adult ? { adult } : {}), ...(kind === 'src' ? { ref: sourceRefs.find((r) => at(r) === key) } : {}) };
      const voice: Voice = { facts, rank: 0, has: w.tags ?? [] }; const j = judge(this.mine, { ...evidenceOf([voice]), inLibrary: true }); if (j.fits === 'no' || (j.fits === 'unknown' && this.asked.inLibrary !== 1)) continue;
      const l = [voice, ...sourceRefs.filter((r) => at(r) !== key).map((r): Voice => ({ facts: { from: r.sourceId, at: at(r), ids: w.ids, titles: main, authors: w.authors, synopses, ref: r }, rank: 0, has: [] }))].filter((v) => !this.voices.has(v.facts.at)); this.add(l); for (const v of l) this.kept.add(v.facts.at);
    }
  }
  /** Everything as it stands now, in order; what fits for certain first. */
  cards(): Card[] { return this.all().filter((c) => !c.hidden).sort((a, b) => Number(a.fits === 'unknown') - Number(b.fits === 'unknown') || this.order(a, b)); }
  /** Cards that only sources know and of which something is open that a catalogue could tell: the names to look up. */
  toLearn(asked: ReadonlySet<string>, most: number): string[] {
    const can = (id: string): boolean => !/^(?:text|readIn|library|rating)$|^[+-](?:group|mag):/.test(id); const out: string[] = [];
    for (const c of this.all().filter((x) => x.open.some(can) && strength(x.work) === 1).sort((a, b) => Number(a.hidden) - Number(b.hidden) || this.order(a, b))) { const k = normTitle(c.name); if (k && !asked.has(k) && !out.some((x) => normTitle(x) === k)) out.push(c.name); if (out.length >= most) break; }
    return out;
  }
  private all(): Card[] { const out: Card[] = []; for (const h of this.heaps) out.push(...(h.cards ??= this.put(h))); return this.whole(out); }
  /** Some sources list a long name cut off («The Lamplighter of the No…»). Such an entry stands under the card whose name goes
   *  on like it, as entries of the same title do; where cards without a name in common go on like it, nobody knows which. */
  private whole(list: Card[]): Card[] {
    const cut = new Map<Card, string>(); for (const c of list) { const t = strength(c.work) === 1 && c.work.titles.length === 1 ? CUT.exec(c.work.titles[0].text)?.[1] : undefined, k = t ? normTitle(t) : ''; if (k.length >= 12) cut.set(c, k); } if (!cut.size) return list;
    const under = new Map<Card, SourceRef[]>(), gone = new Set<Card>(); const full = (c: Card): string[] => (c.names ??= [...new Set(c.work.titles.map((t) => normTitle(readTitle(t.text).base) || normTitle(t.text)))]);
    for (const [c, k] of cut) {
      const at = list.filter((o) => !cut.has(o) && o.adult === c.adult && full(o).some((n) => n.startsWith(k))); if (!at.length || !full(at[0]).some((n) => n.startsWith(k) && at.every((o) => full(o).includes(n)))) continue;
      const to = at.sort((a, b) => strength(b.work) - strength(a.work) || (b.work.popularity ?? -1) - (a.work.popularity ?? -1) || (a.work.key < b.work.key ? -1 : 1))[0]; under.set(to, [...(under.get(to) ?? []), ...c.work.sourceRefs, ...c.alike]); gone.add(c);
    }
    return list.filter((c) => !gone.has(c)).map((c) => { const more = under.get(c); return more ? { ...c, alike: this.inPlace([...c.alike, ...more]) } : c; });
  }
  private inPlace(refs: SourceRef[]): SourceRef[] { return refs.sort((a, b) => this.place(a.sourceId) - this.place(b.sourceId) || (`${a.sourceId}|${a.url}` < `${b.sourceId}|${b.url}` ? -1 : 1)); }
  /** Entries of the catalogues that would settle whether two cards are one work (a one-shot that carries the number of its
   *  series), for cards that are there: «al:132182», «md:…»; those of the first cards first. */
  toSettle(asked: ReadonlySet<string>, most: number): string[] {
    const out = new Set<string>(), first = [...this.heaps].filter((h) => h.ask.length).map((h) => ({ h, top: h.cards?.filter((c) => !c.hidden).sort(this.order)[0] })).filter((x): x is { h: Heap; top: Card } => !!x.top).sort((a, b) => this.order(a.top, b.top));
    for (const { h } of first) for (const id of h.ask) if (!asked.has(id) && out.size < most) out.add(id); return [...out];
  }
  /** Puts together what is new for about so many milliseconds. True: nothing is left. */
  build(ms: number): boolean { const t = Date.now(); for (const h of this.heaps) if (!h.cards) { if (Date.now() - t >= ms) return false; h.cards = this.put(h); } return true; }

  private put(h: Heap): Card[] {
    // One entry for all that say the same.
    const twins = new Map<string, Voice[]>(); for (const at of h.ats) { const v = this.voices.get(at)!, k = alikeKey(v.facts, this.byHand), l = twins.get(k); if (l) l.push(v); else twins.set(k, [v]); }
    const before = (a: Voice, b: Voice): number => this.place(a.facts.from) - this.place(b.facts.from) || Number(!a.facts.cover) - Number(!b.facts.cover) || (a.facts.at < b.facts.at ? -1 : 1);
    const sets = [...twins.values()].map((l) => l.sort(before)).sort((a, b) => (a[0].facts.at < b[0].facts.at ? -1 : 1)); const { works, of, maybe, ask } = buildWorks(sets.map((l) => l[0].facts), this.hand);
    const parts = new Map<string, Voice[][]>(works.map((w) => [w.key, []])); for (const l of sets) parts.get(of.get(l[0].facts.at)!)?.push(l);
    const refsOf = (l: readonly Voice[]): SourceRef[] => l.flatMap((v) => (v.facts.ref ? [v.facts.ref] : []));

    // Cards of sources only go under the better known one of the same title that nothing speaks against.
    const best = (a: Work, b: Work): number => strength(b) - strength(a) || (b.popularity ?? -1) - (a.popularity ?? -1) || b.sourceRefs.length - a.sourceRefs.length || (a.key < b.key ? -1 : 1);
    const near = new Map<string, Set<string>>(); for (const m of maybe) for (const [a, b] of [[m.a, m.b], [m.b, m.a]]) near.set(a, (near.get(a) ?? new Set()).add(b));
    const leads = new Map<string, { w: Work; under: Work[] }>();
    for (const w of [...works].sort(best)) { const to = strength(w) > 1 ? undefined : [...leads.values()].find((x) => near.get(w.key)?.has(x.w.key)); if (to) to.under.push(w); else leads.set(w.key, { w, under: [] }); }

    const out: Card[] = [];
    for (const { w, under } of leads.values()) {
      const own = parts.get(w.key)!, rest = under.flatMap((x) => parts.get(x.key)!); const joined = own.length > 1 || own[0]?.[0].facts.authors.length > 0 || strength(w) > 1;
      const mineRefs = [...w.sourceRefs, ...(joined ? own.flatMap((l) => refsOf(l.slice(1))) : [])], alike = [...(joined ? [] : own.flatMap((l) => refsOf(l.slice(1)))), ...rest.flatMap(refsOf)];
      const c = this.card({ ...w, sourceRefs: mineRefs }, alike, [...own, ...rest].flat()); if (c) out.push(c);
    }
    h.ask = asksShown(ask, out.filter((c) => !c.hidden).map((c) => c.work)).map((a) => a.id); return out;
  }
  private inHand: { at: number; keys: ReadonlySet<string> } | null = null;
  /** (Thousands of cards are made in one go; a store of thousands of works is not looked at for each of them.) */
  private added(): ReadonlySet<string> { const t = Date.now(); if (!this.inHand || t - this.inHand.at > 300) this.inHand = { at: t, keys: own.keys() }; return this.inHand.keys; }
  private card(w: Work, alike: SourceRef[], voices: Voice[]): Card | null {
    const asked = voices.filter((v) => v.rank < Infinity); if (!asked.length) return null; // (only looked up, to know more of another)
    const keys = this.added(), mine = keys.size > 0 && keysOf(w).some((k) => keys.has(k)); const e = { ...evidenceOf(voices), inLibrary: mine }; const j = judge(mine ? this.mine : this.conditions, e); if (j.fits === 'no') return null;
    const plain: Work = strength(w) > 1 ? w : { ...w, adult: w.adult || voices.some((v) => v.facts.adult || v.facts.adultSite) };
    const words = [...new Set([...(plain.tags ?? []), ...voices.flatMap((v) => v.facts.tags ?? [])])], young = voices.reduce((y, v) => olderOf(y, v.facts.young), plain.young);
    if (!mayShow({ ...plain, tags: words, ...(young ? { young } : {}), ...(mine ? { mine: true } : {}) }, 'browse', this.asked)) return null; const there = shown([{ ...plain, mine }], 'browse', this.asked)[0]; if (!there) return null; const { mine: _m, ...work } = there;
    const refs = new Map(alike.filter((r) => !r.adult || (adultOn() && !young)).map((r) => [`${r.sourceId}|${r.url}`, r])); const places = new Map<string, number>(); for (const v of asked) places.set(v.facts.from, Math.min(places.get(v.facts.from) ?? Infinity, v.rank));
    let near = 0; for (const [from, rank] of [...places].sort((a, b) => (a[0] < b[0] ? -1 : 1))) near += (from === 'al' || from === 'md' || from === 'mb' ? 4 : 1) / (20 + rank);
    const p = mangaPrefs(); const name = shownTitle(work, { lang: getLang(), prefer: p.titles === 'preferred' ? 'lang' : p.titles });
    return { work, alike: this.inPlace([...refs.values()]), fits: j.fits, open: j.open, hidden: j.open.some((id) => asked.every((v) => v.needs?.has(id))), match: this.text ? matchOf(e.titles, this.text) : 0, near, places: places.size, adult: isAdult(work), score: e.score, year: e.year, name };
  }
}

/** How well a name is the words that were typed: it itself, its beginning, in it, otherwise. */
function matchOf(titles: readonly string[], k: string): number {
  let out = 3; for (const t of titles) { const n = normTitle(readTitle(t).base) || normTitle(t); if (n === k || normTitle(t) === k) return 0; if (n.startsWith(`${k} `) || n.startsWith(k)) out = Math.min(out, 1); else if (n.includes(k)) out = Math.min(out, 2); } return out;
}
const byNumber = (x: number | undefined, y: number | undefined, up: boolean): number => (x === undefined || y === undefined ? Number(x === undefined) - Number(y === undefined) : up ? x - y : y - x);
/** Numbers and names are compared as they are. For the rest every voice has its own order, and what stands high in many of
 *  them stands high here. A number nobody knows goes last, whichever way it runs. Of names that hold the words equally
 *  well, a work for adults comes after the others, unless such works are what is looked for. */
function orderOf(q: MangaQuery): (a: Card, b: Card) => number {
  const last = (a: Card, b: Card): number => b.near - a.near || (b.work.popularity ?? 0) - (a.work.popularity ?? 0) || b.places - a.places || (a.work.key < b.work.key ? -1 : a.work.key > b.work.key ? 1 : 0); const up = q.ascending ?? q.sort === 'title';
  if (q.sort === 'title') { const c = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); return (a, b) => (up ? 1 : -1) * c.compare(a.name, b.name) || last(a, b); }
  if (q.sort === 'score') return (a, b) => byNumber(a.score, b.score, up) || last(a, b); if (q.sort === 'year') return (a, b) => byNumber(a.year, b.year, up) || last(a, b);
  const grown = needsAdult(q) || q.ratings.some(forAdults); if (q.sort === 'match' && q.text.trim()) return (a, b) => a.match - b.match || (grown ? 0 : Number(a.adult) - Number(b.adult)) || (b.work.popularity ?? 0) - (a.work.popularity ?? 0) || b.places - a.places || last(a, b);
  return last;
}
