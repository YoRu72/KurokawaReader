// A work about to be added that the library may already have: the same number in a catalogue is the same work; the same
// name by nobody else, or a name inside the other by the same author, is asked about once; the answer is kept with the
// works joined and split by hand (library.ts linkWorks, splitWorks) and handed in here.
// A one-shot and the later series of its name are two works, and a fan's own story is never the one it is based on.
import { fold } from '../util/arNorm';
import { higher, olderOf } from './rated';
import { normTitle, partOf, readTitle, sameAuthors } from './titles';
import type { LibraryEntry, SourceRef, Work } from './types';
import { keysOf, type HandLinks } from './works';

export interface Twin { entry: LibraryEntry; /** `same`: a catalogue says so. `likely`: the reader is asked. */ sure: 'same' | 'likely' }
const said = (l: readonly [string, string][], a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => l.some(([x, y]) => (a.has(x) && b.has(y)) || (a.has(y) && b.has(x)));

const spaced = (s: string): string => fold(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).join(' ');
/** A person's name whichever half stands first. */
interface Name { whole: string; words: string }
const authorsOf = (w: Pick<Work, 'authors'>): string[] => w.authors.map((a) => spaced(a).split(' ').sort().join(' ')).filter((a) => a.length > 2);
/** The library made ready to be asked: once for any number of works (an import, a page of results). */
export class TwinFinder {
  private byId = new Map<string, LibraryEntry>(); private byTitle = new Map<string, LibraryEntry[]>(); private byAuthor = new Map<string, LibraryEntry[]>(); private names = new Map<string, Name[]>();
  constructor(entries: readonly LibraryEntry[], private hand: HandLinks = { same: [], apart: [] }) { for (const e of entries) this.add(e); }
  add(e: LibraryEntry): void {
    const push = (m: Map<string, LibraryEntry[]>, k: string): void => { const l = m.get(k); if (!l) m.set(k, [e]); else if (!l.includes(e)) l.push(e); };
    this.byId.set(e.workKey, e); for (const k of keysOf(e.work)) this.byId.set(k, e); const names = this.titles(e.work); this.names.set(e.workKey, names); for (const t of names) push(this.byTitle, t.whole); for (const a of authorsOf(e.work)) push(this.byAuthor, a);
  }
  /** Names as they are compared; very short ones say too little. */
  private titles(w: Pick<Work, 'titles'>): Name[] { const out = new Map<string, Name>(); for (const t of w.titles) { const base = readTitle(t.text).base || t.text; const whole = normTitle(base); if (whole.length > 1 && !out.has(whole)) out.set(whole, { whole, words: spaced(base) }); } return [...out.values()]; }
  /** The same work in the library, as a catalogue or an earlier answer says. */
  same(w: Work): LibraryEntry | undefined { for (const k of keysOf(w)) { const e = this.byId.get(k); if (e) return e; } const mine = new Set(keysOf(w)); for (const [a, b] of this.hand.same) { const other = mine.has(a) ? b : mine.has(b) ? a : null; const e = other && this.byId.get(other); if (e) return e; } return undefined; }
  find(w: Work): Twin[] {
    const sure = this.same(w); if (sure) return [{ entry: sure, sure: 'same' }];
    const names = this.titles(w), mine = new Set(keysOf(w)); const out = new Map<string, LibraryEntry>();
    const may = (e: LibraryEntry): boolean => !out.has(e.workKey) && e.work.format === w.format && !e.work.doujinshi === !w.doujinshi && !this.differ(e.work, w) && !said(this.hand.apart, mine, new Set([e.workKey, ...keysOf(e.work)]));
    for (const t of names) for (const e of this.byTitle.get(t.whole) ?? []) if (may(e) && sameAuthors(e.work.authors, w.authors) !== 'other') out.set(e.workKey, e);
    for (const a of authorsOf(w)) for (const e of this.byAuthor.get(a) ?? []) if (may(e) && (this.names.get(e.workKey) ?? []).some((x) => names.some((y) => inside(x.words, y.words)))) out.set(e.workKey, e);
    return [...out.values()].slice(0, 5).map((entry) => ({ entry, sure: 'likely' }));
  }
  /** Two numbers in the same catalogue: two works. */
  private differ(a: Work, b: Work): boolean { return (!!a.ids.al && !!b.ids.al && a.ids.al !== b.ids.al) || (!!a.ids.mb && !!b.ids.mb && a.ids.mb !== b.ids.mb); }
}
/** One name whole at the other's beginning («Vinland Saga» and «Vinland Saga: Official»); a part's number at the end says
 *  it is another work. */
function inside(a: string, b: string): boolean { const [s, l] = a.length <= b.length ? [a, b] : [b, a]; return s.length >= 4 && l.startsWith(`${s} `) && !partOf(l) && !/^(?:\d+|[ivx]+)(?: |$)/.test(l.slice(s.length + 1)); }

/** What cards of one work say together of who it is for: the stricter word of each. (A word nobody says is there as unset, so
 *  that it takes an older one away.) */
export function agesOf(ws: readonly Work[]): Pick<Work, 'adult' | 'adultFrom' | 'rating' | 'tags' | 'young'> {
  const from = [...new Set(ws.flatMap((w) => w.adultFrom ?? []))], tags = [...new Set(ws.flatMap((w) => w.tags ?? []))];
  return { adult: ws.some((w) => w.adult), adultFrom: from.length ? from : undefined, rating: ws.reduce<Work['rating']>((r, w) => higher(r, w.rating), undefined), tags: tags.length ? tags : undefined, young: ws.reduce<Work['young']>((y, w) => olderOf(y, w.young), undefined) };
}

/** The work with the other one's places and names added: added to the library, it takes the other's place there, and what
 *  was read and chosen stays. Whatever either says of who it is for (policy.ts) is said of the one card. */
export function joined(a: Work, b: Work): Work {
  const refs = new Map<string, SourceRef>(); for (const r of [...a.sourceRefs, ...b.sourceRefs]) { const k = `${r.sourceId}|${r.url}`, had = refs.get(k); if (!had) refs.set(k, r); else if (r.adult && !had.adult) refs.set(k, { ...had, adult: true }); }
  const seen = new Set(a.titles.map((t) => t.text)); const langs = new Set(a.synopses.map((s) => s.lang)); const md = [...new Set([...(a.ids.md ?? []), ...(b.ids.md ?? [])])];
  return { ...a, ids: { ...b.ids, ...a.ids, ...(md.length ? { md } : {}) }, titles: [...a.titles, ...b.titles.filter((t) => !seen.has(t.text)).map((t) => ({ ...t, kind: 'alt' as const }))], authors: a.authors.length ? a.authors : b.authors, synopses: [...a.synopses, ...b.synopses.filter((s) => !langs.has(s.lang))], ...(a.genres?.length || !b.genres ? {} : { genres: b.genres }), ...(a.cover || !b.cover ? {} : { cover: b.cover }), ...agesOf([a, b]), sourceRefs: [...refs.values()] };
}
