// One card per work, out of what every catalogue and source says of it. Two entries are one work when the user said so,
// when they carry the same id, or when a title is equal and something else says it too (an author, the year and country,
// the first chapter's name, a second title in another script). A title alone never joins: a series and its pilot, a novel
// and its comic, the parts of a long series often share one, and a wrong join mixes two works' chapters and sends wrong
// progress. What stays apart for want of proof is offered as «maybe the same», with what would have to be asked for.
// The coloured printing of a work is an edition inside it; parts and seasons that are works of their own stay apart.
// The outcome depends on what is said, never on who answered first.
import { langTag } from './lang';
import { normTitle, partOf, readTitle, sameAuthors } from './titles';
import type { Edition, SourceRef, Synopsis, Work, WorkFacts, WorkRelation, WorkTitle } from './types';

/** What the user joined or split by hand: pairs of keys (a work's, or a source entry's «src:…»). */
export interface HandLinks { same: [string, string][]; apart: [string, string][] }
export interface Maybe { /** Keys of the two works. */ a: string; b: string; /** Entries whose own page has not been asked for yet and may bring the proof (their facts' `at`). */ ask: string[] }
export interface WorksOut { /** In the order they first turned up. */ works: Work[]; /** Every key and address → its work's key. */ of: Map<string, string>; maybe: Maybe[] }

/** Every key one entry is known by. */
export const keysOfFacts = (f: Pick<WorkFacts, 'at' | 'ids'>): string[] => [...new Set([f.at, ...(f.ids.al ? [`al:${f.ids.al}`] : []), ...(f.ids.md ?? []).map((m) => `md:${m}`), ...(f.ids.mb ? [`mb:${f.ids.mb}`] : [])])];
/** Every key a work is known by, the best first: what was kept under any of them is this work's. */
export const keysOf = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): string[] => [...new Set([w.key, ...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.md ?? []).map((m) => `md:${m}`), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : []), ...w.sourceRefs.map((r) => `src:${r.sourceId}|${r.url}`)])];

/* ---------- a group of entries taken for one work ---------- */
const RANK = (f: WorkFacts): number => (f.from === 'al' ? 0 : f.from === 'md' ? 1 : f.from === 'mb' ? 2 : 3);
interface Entry { f: WorkFacts; i: number; keys: Set<string>; names: Map<string, string>; parts: Set<number>; series: Set<string>; authors: string[] }
/** (Never changed once made: two groups joined are a new one. So what is worked out of a group is kept with it.) */
interface Group { es: Entry[]; byHand: boolean; kept?: Map<unknown, unknown> }
const once = <T>(g: Group, what: unknown, make: () => T): T => { const m = (g.kept ??= new Map()); if (!m.has(what)) m.set(what, make()); return m.get(what) as T; };

const SCRIPT = (s: string): string => (/\p{Script=Latin}/u.test(s) ? 'latin' : /\p{Script=Arabic}/u.test(s) ? 'arabic' : /\p{Script=Hangul}/u.test(s) ? 'hangul' : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 'cjk' : /\p{Script=Cyrillic}/u.test(s) ? 'cyrillic' : 'other');
function entry(f: WorkFacts, i: number): Entry {
  const names = new Map<string, string>(), parts = new Set<number>(), series = new Set<string>();
  for (const t of f.titles) { const { base } = readTitle(t.text); const k = normTitle(base); if (k && !names.has(k)) names.set(k, base); const p = partOf(base); if (p) { parts.add(p.n); if (p.series) series.add(p.series); } }
  // («Chainsaw Man» with «Chainsaw Man Part 2» among its other names is the whole of it, not its second part.)
  if (f.titles.some((t) => t.kind === 'main' && series.has(normTitle(readTitle(t.text).base)))) { series.clear(); parts.clear(); }
  return { f, i, keys: new Set(keysOfFacts(f)), names, parts, series, authors: [...f.authors, ...(f.authorsAlt ?? [])] };
}
const all = <T>(g: Group, of: (e: Entry) => Iterable<T>): Set<T> => once(g, of, () => { const s = new Set<T>(); for (const e of g.es) for (const x of of(e)) s.add(x); return s; });
const NAMES = (e: Entry): Iterable<string> => e.names.keys(), PARTS = (e: Entry): Set<number> => e.parts, SERIES = (e: Entry): Set<string> => e.series, AL = (e: Entry): number[] => (e.f.ids.al ? [e.f.ids.al] : []);
const FIRST = (e: Entry): string[] => (e.f.firstChapter ? [normTitle(e.f.firstChapter)] : []), MU = (e: Entry): string[] => (e.f.ids.mu ? [e.f.ids.mu] : []), KT = (e: Entry): string[] => (e.f.ids.kt ? [e.f.ids.kt] : []);
const FORMAT = (f: WorkFacts): WorkFacts['format'] => f.format, ORIGIN = (f: WorkFacts): string | undefined => f.origin, YEAR = (f: WorkFacts): number | undefined => f.year;
const meet = <T>(a: Set<T>, b: Set<T>): boolean => { for (const x of a) if (b.has(x)) return true; return false; };
/** (A source of comics says so when an entry is a novel: silence means a comic.) */
const novel = (g: Group): boolean | null => once(g, 'novel', () => { const s = new Set(g.es.filter((e) => e.f.format || RANK(e.f) === 3).map((e) => e.f.format === 'novel')); return s.size === 1 ? [...s][0] : null; });
const one = <T>(g: Group, of: (f: WorkFacts) => T | undefined): T | undefined => once(g, of, () => { for (const e of [...g.es].sort((a, b) => Number(!!a.f.edition) - Number(!!b.f.edition) || RANK(a.f) - RANK(b.f) || (a.f.at < b.f.at ? -1 : 1))) { const v = of(e.f); if (v !== undefined) return v; } return undefined; });
const WHO = (e: Entry): string[] => e.authors;
const authorsOf = (a: Group, b: Group): 'same' | 'other' | 'unknown' => sameAuthors([...all(a, WHO)], [...all(b, WHO)]);
const strength = (g: Group): number => once(g, 'strength', () => (g.es.some((e) => e.f.ids.al) ? 3 : g.es.some((e) => RANK(e.f) < 3 || e.f.ids.md) ? 2 : 1));

/** What keeps two groups apart even when an id says they are one (catalogues do link a part, or a fan's work, to its
 *  whole series): different parts, a novel and a comic, two AniList works, other people with no name in common. */
function blocked(a: Group, b: Group): boolean {
  const pa = all(a, PARTS), pb = all(b, PARTS); if (pa.size && pb.size && !meet(pa, pb)) return true;
  const na = novel(a), nb = novel(b); if (na !== null && nb !== null && na !== nb) return true;
  const ia = all(a, AL), ib = all(b, AL); if (ia.size && ib.size && !meet(ia, ib)) return true;
  return !meet(all(a, NAMES), all(b, NAMES)) && authorsOf(a, b) === 'other';
}
/** With an equal title: is it the same work? 'no' something speaks against it, 'maybe' nothing proves it. */
function weigh(a: Group, b: Group): 'yes' | 'maybe' | 'no' | null {
  const series = new Set([...all(a, SERIES), ...all(b, SERIES)]); const nb = all(b, NAMES);
  // (The bare name of a series is not the name of its seventh part.)
  const shared = [...all(a, NAMES)].filter((k) => nb.has(k) && !series.has(k)); if (!shared.length) return null;
  if (blocked(a, b)) return 'no';
  const who = authorsOf(a, b); if (who === 'other') return 'no';
  const doujin = (g: Group): boolean => g.es.some((e) => e.f.doujinshi); if (doujin(a) !== doujin(b) && who !== 'same') return 'no';
  const fa = one(a, FORMAT), fb = one(b, FORMAT); if (fa && fb && fa !== fb) return 'no';
  const oa = one(a, ORIGIN), ob = one(b, ORIGIN); if (oa && ob && oa !== ob && (who !== 'same' || Math.min(strength(a), strength(b)) > 1)) return 'no';
  const edition = [a, b].some((g) => g.es.every((e) => e.f.edition)); const ya = one(a, YEAR), yb = one(b, YEAR); if (!edition && ya && yb && Math.abs(ya - yb) > 2) return 'no';
  if (who === 'same') return 'yes';
  if (ya && yb && Math.abs(ya - yb) <= 1 && oa && oa === ob) return 'yes';
  if (meet(all(a, FIRST), all(b, FIRST))) return 'yes';
  if (new Set(shared.map(SCRIPT)).size > 1) return 'yes';
  // (The same entry in another database: not enough alone, enough beside an equal title.)
  for (const k of [MU, KT]) if (meet(all(a, k), all(b, k))) return 'yes';
  return 'maybe';
}

/* ---------- the works ---------- */
export function buildWorks(facts: readonly WorkFacts[], hand: HandLinks = { same: [], apart: [] }): WorksOut {
  // One entry said twice: the fuller answer, else the newer.
  const last = new Map<string, { f: WorkFacts; i: number }>();
  facts.forEach((f, i) => { const had = last.get(f.at); if (!had) last.set(f.at, { f, i }); else if (!had.f.full || f.full) last.set(f.at, { f: { ...f, ...(f.firstChapter || !had.f.firstChapter ? {} : { firstChapter: had.f.firstChapter }) }, i: had.i }); });
  const apart = hand.apart.map(([a, b]) => [a, b] as const);
  // (An entry split from the work its own id names loses that id: the id was the mistake.)
  const es = [...last.values()].map(({ f, i }) => {
    const ids = { ...f.ids }; for (const [a, b] of apart) for (const [x, y] of [[a, b], [b, a]]) if (x === f.at) { if (y === `al:${ids.al}`) { delete ids.al; delete ids.mal; } if (y === `mb:${ids.mb}` && f.from !== 'mb') delete ids.mb; if (f.from !== 'md' && ids.md?.some((m) => y === `md:${m}`)) delete ids.md; }
    return entry({ ...f, ids }, i);
  }).sort((a, b) => RANK(a.f) - RANK(b.f) || (a.f.at < b.f.at ? -1 : 1));

  const group = new Map<Entry, Group>(es.map((e) => [e, { es: [e], byHand: false }]));
  const split = (a: Group, b: Group): boolean => apart.some(([x, y]) => (a.es.some((e) => e.keys.has(x)) && b.es.some((e) => e.keys.has(y))) || (a.es.some((e) => e.keys.has(y)) && b.es.some((e) => e.keys.has(x))));
  const unite = (x: Entry, y: Entry, force = false): boolean => {
    const a = group.get(x)!, b = group.get(y)!; if (a === b) return true; if (split(a, b) || (!force && blocked(a, b))) return false;
    const g: Group = { es: [...a.es, ...b.es], byHand: force || a.byHand || b.byHand }; for (const e of g.es) group.set(e, g); return true;
  };
  const byKey = (k: string): Entry[] => es.filter((e) => e.keys.has(k));
  const joinAll = (keyOf: (e: Entry) => (string | undefined)[]): void => { const seen = new Map<string, Entry[]>(); for (const e of es) for (const k of keyOf(e)) if (k) { const l = seen.get(k); if (l) l.push(e); else seen.set(k, [e]); } for (const l of seen.values()) for (let i = 1; i < l.length; i++) for (let j = 0; j < i; j++) if (unite(l[j], l[i])) break; };

  for (const [a, b] of hand.same) { const x = byKey(a), y = byKey(b); for (const e of x) for (const o of y) unite(e, o, true); }
  joinAll((e) => [e.f.ids.al ? `al:${e.f.ids.al}` : undefined]);
  joinAll((e) => (e.f.ids.md ?? []));
  joinAll((e) => [e.f.ids.mb ? String(e.f.ids.mb) : undefined]);
  joinAll((e) => [e.f.ids.mal ? `${e.f.format === 'novel' ? 'n' : 'm'}${e.f.ids.mal}` : undefined]);
  // A coloured printing and its black and white one, as the catalogue ties them.
  for (const e of es) for (const k of e.f.editionOf ?? []) { const o = es.find((x) => x.f.at === k); if (o && !!o.f.doujinshi === !!e.f.doujinshi) unite(e, o); }

  // Equal titles with proof. Who fits two works that are not one another fits neither for certain.
  const pos = new Map(es.map((e, i) => [e, i])); const order = (a: Group, b: Group): number => strength(b) - strength(a) || pos.get(a.es[0])! - pos.get(b.es[0])!;
  const live = new Set(group.values()); const index = new Map<string, Set<Group>>(); const list = (g: Group): void => { for (const k of all(g, NAMES)) { const l = index.get(k); if (l) l.add(g); else index.set(k, new Set([g])); } }; for (const g of live) list(g);
  const near = (g: Group): Set<Group> => { const out = new Set<Group>(); for (const k of all(g, NAMES)) for (const h of index.get(k)!) if (h !== g) out.add(h); return out; };
  const said = new Map<Group, Map<Group, ReturnType<typeof weigh>>>(); const sayings = (g: Group): Map<Group, ReturnType<typeof weigh>> => { let m = said.get(g); if (!m) said.set(g, (m = new Map())); return m; };
  const verdict = (g: Group, h: Group): ReturnType<typeof weigh> => { const had = sayings(g).get(h); if (had !== undefined) return had; const v = split(g, h) ? 'no' : weigh(g, h); sayings(g).set(h, v); sayings(h).set(g, v); return v; };
  // (Against itself? Then the story that ran on, not its pilot, unless the entry says it is a one-shot.)
  const clash = (xs: Group[]): boolean => xs.some((a, i) => xs.slice(i + 1).some((b) => blocked(a, b) || verdict(a, b) === 'no'));
  const fits = (g: Group): { with?: Group; torn?: Group[] } => {
    let hs = [...near(g)].filter((h) => verdict(g, h) === 'yes' && strength(h) >= strength(g));
    if (clash(hs) && one(g, FORMAT) !== 'oneshot') hs = hs.filter((h) => one(h, FORMAT) !== 'oneshot');
    return clash(hs) ? { torn: hs } : { with: hs.sort(order)[0] };
  };
  // (The best known first, one join at a time, each weighed again with all that is known of both. Only what stands near a
  // join is looked at anew: a search over twenty sources brings hundreds of entries.)
  const found = new Map<Group, ReturnType<typeof fits>>(); const fit = (g: Group): ReturnType<typeof fits> => { let f = found.get(g); if (!f) found.set(g, (f = fits(g))); return f; };
  for (let again = true; again;) {
    again = false;
    for (const g of [...live].sort(order)) {
      const h = fit(g).with; if (!h) continue; const touched = new Set([...near(g), ...near(h)]); if (!unite(g.es[0], h.es[0])) continue; const both = group.get(g.es[0])!;
      for (const x of [g, h]) { live.delete(x); found.delete(x); said.delete(x); for (const k of all(x, NAMES)) index.get(k)!.delete(x); } live.add(both); list(both); for (const x of [...touched, ...near(both)]) { found.delete(x); said.get(x)?.delete(g); said.get(x)?.delete(h); } again = true; break;
    }
  }
  const maybe = new Map<string, [Entry, Entry]>(); const note = (a: Group, b: Group): void => { const [x, y] = [a.es[0], b.es[0]].sort((p, q) => pos.get(p)! - pos.get(q)!); maybe.set(`${x.f.at}¦${y.f.at}`, [x, y]); };
  for (const g of [...live].sort((a, b) => pos.get(a.es[0])! - pos.get(b.es[0])!)) { for (const h of near(g)) if (verdict(g, h) === 'maybe') note(g, h); for (const h of fit(g).torn ?? []) note(g, h); }

  /* ---- the cards ---- */
  const groups = [...new Set(group.values())]; const owner = new Map<number, Group>();
  // (Two groups that both name one AniList work: the entry of AniList itself keeps it, else the strongest.)
  for (const g of groups) for (const e of g.es) if (e.f.ids.al && (!owner.has(e.f.ids.al) || e.f.from === 'al')) owner.set(e.f.ids.al, g);
  const of = new Map<string, string>(); const cards = groups.map((g) => ({ g, w: card(g, (al) => owner.get(al) === g), at: Math.min(...g.es.map((e) => e.i)) })).sort((a, b) => a.at - b.at);
  for (const { g, w } of cards) for (const k of [...g.es.map((e) => e.f.at), ...keysOf(w)]) if (!of.has(k)) of.set(k, w.key);
  for (const { w } of cards) if (w.relations) { w.relations = w.relations.map((r) => (of.has(r.key) ? { ...r, key: of.get(r.key)! } : r)).filter((r) => r.key !== w.key); if (!w.relations.length) delete w.relations; }
  const cardOf = new Map(cards.map((c) => [c.g, c.w])); const pairs = [...maybe.values()].map(([x, y]) => [group.get(x)!, group.get(y)!] as const).filter(([a, b]) => a !== b);
  const ask = (g: Group): string[] => g.es.filter((e) => !e.f.full).map((e) => e.f.at);
  return { works: cards.map((c) => c.w), of, maybe: pairs.map(([a, b]) => ({ a: cardOf.get(a)!.key, b: cardOf.get(b)!.key, ask: [...ask(a), ...ask(b)] })) };
}

function card(g: Group, owns: (al: number) => boolean): Work {
  // What is said of the plain printing first, then AniList, MangaDex, MangaBaka, the sources.
  const es = [...g.es].sort((a, b) => Number(!!a.f.edition) - Number(!!b.f.edition) || RANK(a.f) - RANK(b.f) || (a.f.at < b.f.at ? -1 : 1)); const first = <T>(of: (f: WorkFacts) => T | undefined): T | undefined => { for (const e of es) { const v = of(e.f); if (v !== undefined && (!Array.isArray(v) || v.length)) return v; } return undefined; };
  const al = [...new Set(es.map((e) => e.f.ids.al).filter((x): x is number => !!x && owns(x)))][0]; const md = [...new Set(es.filter((e) => e.f.from === 'md').concat(es.filter((e) => e.f.from !== 'md')).flatMap((e) => e.f.ids.md ?? []))]; const mb = first((f) => f.ids.mb);
  const ids: Work['ids'] = { ...(al ? { al } : {}), ...(first((f) => f.ids.mal) && (al || !es.some((e) => e.f.ids.al)) ? { mal: first((f) => f.ids.mal) } : {}), ...(md.length ? { md } : {}), ...(mb ? { mb } : {}), ...(first((f) => f.ids.mu) ? { mu: first((f) => f.ids.mu) } : {}), ...(first((f) => f.ids.kt) ? { kt: first((f) => f.ids.kt) } : {}) };
  const key = al ? `al:${al}` : md.length ? `md:${md[0]}` : mb ? `mb:${mb}` : es[0].f.at;

  const titles: WorkTitle[] = []; const seen = new Set<string>();
  // (A copy's own mark, «(Official Colored)», is not another name of the work.)
  for (const kind of ['main', 'alt'] as const) for (const e of es) for (const t of e.f.titles) if (t.kind === kind) { const text = e.f.edition || RANK(e.f) === 3 ? readTitle(t.text).base : t.text; const k = `${text.toLowerCase()}`; if (seen.has(k)) continue; seen.add(k); titles.push({ ...t, text, kind: RANK(e.f) === RANK(es[0].f) && !e.f.edition ? t.kind : 'alt' }); }
  const synopses: Synopsis[] = []; for (const e of es) for (const s of e.f.synopses) if (!synopses.some((x) => langTag(x.lang) === langTag(s.lang) && (x.text === s.text || x.from === s.from))) synopses.push(s);
  const relations: WorkRelation[] = []; for (const e of es) for (const r of e.f.relations ?? []) if (!relations.some((x) => x.key === r.key) && !e.keys.has(r.key)) relations.push(r);

  // For adults when anyone who speaks of this very work says so. A site that is for adults as a whole speaks of the work
  // only where no catalogue does: its entry (SourceRef.adult) is hidden either way.
  const said = es.filter((e) => e.f.adult === true).map((e) => e.f.from), denied = es.some((e) => RANK(e.f) < 3 && e.f.adult === false); const sites = es.filter((e) => e.f.adultSite).map((e) => e.f.from);
  const adultFrom = [...new Set(denied ? said : [...said, ...sites])];

  const editions: Edition[] = [{ id: 'main', ...(es.find((e) => e.f.from === 'md' && !e.f.edition) ? { md: es.find((e) => e.f.from === 'md' && !e.f.edition)!.f.ids.md![0] } : {}) }];
  for (const e of es) if (e.f.edition && e.f.edition !== 'main') { const own = e.f.from === 'md' ? e.f.ids.md?.[0] : undefined; const had = editions.find((x) => x.id === e.f.edition && (!own || !x.md || x.md === own)); if (had) { if (own && !had.md) had.md = own; } else editions.push({ id: e.f.edition, ...(own ? { md: own } : {}), ...(e.f.editionLabel ? { label: e.f.editionLabel } : {}) }); }
  const sourceRefs: SourceRef[] = es.filter((e) => e.f.ref).map((e) => ({ ...e.f.ref!, linkedBy: g.byHand && e.f.ref!.linkedBy !== 'id' ? 'user' : e.f.ref!.linkedBy }));
  const get = <K extends keyof WorkFacts>(k: K): Partial<Record<K, NonNullable<WorkFacts[K]>>> => { const v = first((f) => f[k]); return (v === undefined ? {} : { [k]: v }) as Partial<Record<K, NonNullable<WorkFacts[K]>>>; };
  return {
    key, ids, titles, authors: first((f) => (f.authors.length ? f.authors : undefined)) ?? [], ...get('year'), format: first((f) => f.format) ?? 'manga', ...get('origin'), ...get('status'), ...get('genres'), synopses, ...get('cover'), ...get('banner'),
    adult: adultFrom.length > 0, ...(adultFrom.length ? { adultFrom } : {}), ...(es.some((e) => e.f.doujinshi) ? { doujinshi: true } : {}), ...(es.some((e) => e.f.longStrip) && !es.some((e) => e.f.origin === 'ja' && RANK(e.f) < 3) ? { longStrip: true } : {}),
    ...(relations.length ? { relations } : {}), ...get('score'), ...get('popularity'), editions, sourceRefs, ...(es.some((e) => e.f.resetsPerVolume) ? { resetsPerVolume: true } : {}), ...get('chapters'), ...get('volumes'),
  };
}

/** What may be shown: 18+ only when switched on, fans' own works only when asked for, and no source for adults on the
 *  card of a work that is not. */
export function shown(works: readonly Work[], o: { adult?: boolean; doujinshi?: boolean } = {}): Work[] {
  return works.filter((w) => (o.adult || !w.adult) && (o.doujinshi || !w.doujinshi)).map((w) => (o.adult || !w.sourceRefs.some((r) => r.adult) ? w : { ...w, sourceRefs: w.sourceRefs.filter((r) => !r.adult) }));
}

/** The works of one screen while the answers come in: facts are added as each catalogue and source answers. */
export class WorkPool {
  private facts: WorkFacts[] = []; private made: WorksOut | null = null;
  constructor(private hand: HandLinks = { same: [], apart: [] }) {}
  add(...facts: WorkFacts[]): this { if (facts.length) { this.facts.push(...facts); this.made = null; } return this; }
  link(hand: HandLinks): this { this.hand = hand; this.made = null; return this; }
  out(): WorksOut { return (this.made ??= buildWorks(this.facts, this.hand)); }
  works(): Work[] { return this.out().works; }
  get(key: string): Work | undefined { const k = this.out().of.get(key); return this.out().works.find((w) => w.key === k); }
  /** The facts behind one work: to keep looking at it alone, and to take another answer into account. */
  factsOf(key: string): WorkFacts[] { const { of } = this.out(); const k = of.get(key); return k ? this.facts.filter((f) => of.get(f.at) === k) : []; }
}
