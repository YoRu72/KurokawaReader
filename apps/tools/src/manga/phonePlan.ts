// New chapters looked for by the phone itself while the app is closed (native/android/KtChapterRound.java). Here is what it
// is given for that — each work with the source that watches it, the day it is due and how its list stood —, and what it
// brings back: a line for every answer, taken over by the check of the library as if it had asked itself (updates.ts
// `take`). So a site is asked once, by whoever comes first, and the page has next to nothing to do.
import { bellOf } from './bell';
import type { EngineChapter, EngineSource } from './engine';
import type { Ids, Sig } from './latest';
import { inParts } from './partPlace';
import { speaksFor } from './samePlace';
import type { Lang } from './types';
import { lens, meant, OURS, skipOf, type UpdatePrefs, type Why } from './updates';
import { DAY, entriesOf, groundOf, groupOf, HOW, watchers, type Asking, type Candidate } from './watch';

/** How a work is told of by the phone: its notice, its page. */
export interface Told { id: string; title: string; open: string; pic?: string }
/** One work. `at`: when it was asked for there last, `h` the mark of its list then, `n` how many chapters it had; `next` and
 *  `every`: the day the next one is expected, and how many days lie between two; `shown`: only if a list shows that it moved;
 *  `mute`: looked at, but told by the page; `late`: from then on another source is asked too; `loud`: more may come until then. */
interface PhoneWork extends Partial<Told> { id: string; key: string; src: string; url?: string; urls?: string[]; /** Who stands in: source, address, asked when, the mark of its list then. */ alt?: [string, string, number, string?][]; at?: number; n?: number; fails?: number; h?: string; top?: number; lang?: Lang; next?: number; every?: number; again?: number; loud?: number; late?: number; md?: string; wish?: true; first?: true; shown?: true; mute?: true; must?: true }
interface PhoneSource { site: string; v: number; list?: true; sig?: Sig }
/** `at`: the last round the page knows of; `go`: one it left, to be gone on with now. */
export interface PhonePlan { at: number; every: number; adult: boolean; works: PhoneWork[]; srcs: Record<string, PhoneSource>; md?: Ids; go?: { at: number; by: 'user' | 'auto' } }

export interface Planned {
  all: readonly Candidate[]; prefs: UpdatePrefs; langs: (c: Candidate) => readonly Lang[]; show: (c: Candidate) => boolean; sigs: ReadonlyMap<string, Sig | Ids>; adult: boolean;
  /** What the phone may say of it; null: nothing. */ told: (c: Candidate) => Told | null;
  /** The catalogue that answers for many: its site, its name for the work at an address there. */ many?: { site: string; id: (url: string) => string | undefined };
  /** The last round, and what of it is still to be asked for. */ last?: number; go?: { at: number; by: 'user' | 'auto'; left: readonly string[] };
}
const MOST = 2000;
export function phonePlan(o: Planned, at: Asking & { site: (id: string) => string }): PhonePlan {
  const now = at.now, p = o.prefs, must = new Set(o.go?.left), list = o.all.filter((c) => (must.has(c.key) || meant(c, p, () => true)) && o.show(c)).map((c) => ({ c, why: must.has(c.key) ? null : skipOf(c, p, now) })).filter((x) => !x.why || OURS.has(x.why));
  const watch = watchers(list.map(({ c }) => ({ c, langs: o.langs(c) })), at), works: PhoneWork[] = [], srcs: Record<string, PhoneSource> = {};
  const source = (id: string, own = false): void => { const s = at.sources.get(id)!, sig = o.sigs.get(id) as Sig | undefined, x = (srcs[id] ??= { site: at.site(id), v: s.version, ...(s.latest ? { list: true as const } : {}) }); if (own && s.latest && sig?.v === s.version) x.sig = sig; };
  for (const { c, why } of list) {
    // (What may be another work of the name is not told by the phone, nor asked in another's place: the page looks at it first.)
    const line = watch.get(c.key); if (!line?.length) continue; const [ref, ...more] = line, g = groundOf(c, (id) => !!at.sources.get(id)?.supported && !at.off?.includes(id)), its = speaksFor(c.work, ref, g) === 'yes', rest = its ? more.filter((r) => speaksFor(c.work, r, g) === 'yes') : more, i = c.info, f = i.from?.[ref.sourceId], parts = inParts(c.work), bell = bellOf(i), mark = `.${lens(c, o.langs(c))}`, group = groupOf(c, now);
    const told = !p.notify || !its || parts || !i.checkedAt || i.top === undefined || bell === 'none' || (bell === 'official' && !f?.p) ? null : o.told(c), md = o.many && at.site(ref.sourceId) === o.many.site ? o.many.id(ref.url) : undefined; source(ref.sourceId, true); const markOf = (id: string): string | undefined => { const h = i.total ? i.from?.[id]?.h : undefined; return h?.endsWith(mark) ? h.slice(0, -mark.length) : undefined; }, h = markOf(ref.sourceId);
    const alt = parts ? [] : rest.map((r): [string, string, number, string?] => { source(r.sourceId); const h = markOf(r.sourceId), at = i.from?.[r.sourceId]?.at ?? 0; return h ? [r.sourceId, r.url, at, h] : [r.sourceId, r.url, at]; });
    works.push({ ...(told ?? { mute: true as const }), id: told?.id ?? c.key, key: c.key, src: ref.sourceId, ...(parts ? { urls: entriesOf(c.work, ref).map((r) => r.url) } : { url: ref.url }), ...(alt.length ? { alt } : {}), ...(f?.at ? { at: f.at } : {}), ...(f?.n ? { n: f.n } : {}), ...(f?.fails ? { fails: f.fails } : {}), ...(h ? { h } : {}),
      ...(i.top !== undefined ? { top: bell === 'official' ? f?.top ?? i.top : i.top } : {}), ...((i.lang ?? c.entry?.lang) ? { lang: i.lang ?? c.entry?.lang } : {}), ...(p.early && i.next !== undefined && !c.wishes.length ? { next: i.next } : {}), ...(i.every ? { every: i.every } : {}), again: group === 'rests' || group === 'over' ? HOW.again.rests : HOW.again.runs, ...(i.foundAt && i.foundAt + HOW.just * DAY > now ? { loud: i.foundAt + HOW.just * DAY } : {}),
      ...(i.newestAt && i.every && !i.paused && !i.guess ? { late: i.newestAt + (i.every + HOW.late) * DAY } : {}), ...(md ? { md } : {}), ...(c.wishes.length ? { wish: true as const } : {}), ...(i.checkedAt ? {} : { first: true as const }), ...(why && why !== 'early' ? { shown: true as const } : {}), ...(must.has(c.key) ? { must: true as const } : {}) });
  }
  works.sort((a, b) => Number(!!b.must) - Number(!!a.must) || Number(!!a.shown) - Number(!!b.shown) || (a.next ?? 0) - (b.next ?? 0)); const md = o.many && (o.sigs.get(o.many.site) as Ids | undefined);
  return { at: o.last ?? 0, every: p.every, adult: o.adult, works: works.slice(0, MOST), srcs, ...(md && works.some((w) => w.md) ? { md } : {}), ...(o.go?.left.length ? { go: { at: o.go.at, by: o.go.by } } : {}) };
}

/* ---------- what it brings back ---------- */
/** A round begins (or goes on) · a list was read · the catalogue answered · a work's chapters, or «as they were» · nothing
 *  came of it · it ends · it was stopped by hand. */
export type PhoneLine =
  | { t: 'begin'; at: number; by: 'user' | 'auto'; now: number; p?: string }
  | { t: 'list'; s: string; v: number; at: number; urls?: string[]; more?: boolean; bad?: boolean }
  | { t: 'md'; at: number; said: Record<string, string> }
  | { t: 'work'; k: string; s: string; u: string; at: number; h?: string; same?: boolean; /** Left out where the file grew too long: to be asked for again. */ items?: EngineChapter[] }
  | { t: 'no'; k: string; s: string; at: number; why: Why; said?: string; link?: string; until?: number; /** Another source was asked for it then. */ stands?: boolean }
  | { t: 'end'; began: number; at: number; done: number; total: number; left: string[]; quiet: string[]; cut?: boolean }
  /** He stopped it, on its notification. */
  | { t: 'stop'; at: number };
export interface PhoneRound { at: number; by: 'user' | 'auto'; profile?: string; lists: Extract<PhoneLine, { t: 'list' | 'md' }>[]; works: Map<string, Extract<PhoneLine, { t: 'work' | 'no' }>[]>; end?: Extract<PhoneLine, { t: 'end' }>; stopped?: boolean; quiet: Set<string> }
/** The lines as they were written, by round: one that was cut and gone on with is one. */
export function roundsOf(lines: readonly PhoneLine[]): PhoneRound[] {
  const by = new Map<string, PhoneRound>(); let r: PhoneRound | undefined; for (const l of lines) {
    if (l.t === 'begin') { const k = `${l.p ?? ''} ${l.at}`; r = by.get(k); if (!r) by.set(k, r = { at: l.at, by: l.by, ...(l.p ? { profile: l.p } : {}), lists: [], works: new Map(), quiet: new Set() }); r.end = r.stopped = undefined; continue; } if (!r) continue;
    if (l.t === 'stop') r.stopped = true; else if (l.t === 'end') { r.end = l; for (const k of l.quiet) r.quiet.add(k); } else if (l.t === 'work' || l.t === 'no') { const x = r.works.get(l.k); if (x) x.push(l); else r.works.set(l.k, [l]); } else r.lists.push(l);
  } return [...by.values()].sort((a, b) => a.at - b.at);
}
/** (A line that was cut off by the phone going out is no line.) */
export function lineOf(s: string): PhoneLine | null { try { const l = JSON.parse(s || 'null') as PhoneLine | null; return l && typeof l.t === 'string' ? l : null; } catch { return null; } }

/** What of a source is needed when the engine does not run: kept with the works' own notes, for those of the library alone. */
export type KeptSource = Pick<EngineSource, 'id' | 'name' | 'lang' | 'home' | 'pkg' | 'version' | 'warning' | 'ownServer' | 'supported' | 'latest'>;
export const slim = (s: EngineSource): KeptSource => ({ id: s.id, name: s.name, lang: s.lang, home: s.home, pkg: s.pkg, version: s.version, warning: s.warning, ownServer: s.ownServer, supported: s.supported, latest: s.latest });
