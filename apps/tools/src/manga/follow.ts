// People whose new works are told: an author, an artist, a circle the reader follows. Everything by them is asked for
// once a day at most, with the check of the library; the first look only learns what there is already.
import { mayKeep } from './gate';
import { keep, type Keep } from './keep';
import type { Person } from './people';
import { adultOn } from './policy';
import type { Work } from './types';
import { dayOf, dayStart } from './upcoming';
import { keysOf } from './works';

export type { Person };
export interface Followed { person: Person; at: number; /** Every key of every work known by them. */ known?: string[]; /** Works for adults were shown at the last look: turning them on makes none of them new. */ adult?: boolean; checkedAt?: number; fails?: number }
export interface WorkNews { p: string; name: string; work: Work; f: number }
type All = Record<string, Followed>;
const NEWS_MAX = 300, KNOWN_MAX = 5000, DAY = 864e5;

export const followed = async (k: Keep = keep()): Promise<Followed[]> => Object.values((await k.get<All>('people')) ?? {}).sort((a, b) => b.at - a.at);
export const follows = async (key: string, k: Keep = keep()): Promise<boolean> => !!(await k.get<All>('people'))?.[key];
/** `works`: everything the person's page found just now, so that none of it is ever told as new. */
export function follow(person: Person, works?: readonly Work[], k: Keep = keep(), now = Date.now()): Promise<unknown> { return k.change<All>('people', (o) => ({ ...o, [person.key]: { ...(o?.[person.key] ?? {}), person, at: o?.[person.key]?.at ?? now, ...(works?.length ? { known: [...new Set(works.flatMap(keysOf))].slice(-KNOWN_MAX), ...(adultOn() ? { adult: true } : {}), checkedAt: now } : {}) } })); }
/** Who somebody followed is has become known better since (a catalogue's number, more spellings): what was learnt stays. */
export async function refollow(was: string, person: Person, k: Keep = keep()): Promise<void> {
  await k.change<All>('people', (o) => { if (!o?.[was]) return o; const n = { ...o }; delete n[was]; n[person.key] = { ...o[was], person }; return n; });
  if (was !== person.key) await k.change<WorkNews[]>('works', (o) => (o?.some((n) => n.p === was) ? o.map((n) => (n.p === was ? { ...n, p: person.key } : n)) : o));
}
export function unfollow(key: string, k: Keep = keep()): Promise<unknown> { return k.change<All>('people', (o) => { if (!o?.[key]) return o; const n = { ...o }; delete n[key]; return Object.keys(n).length ? n : undefined; }); }

/** Everyone followed asked about once more; answers what is new. One who cannot be asked now is asked next time. */
export async function checkPeople(d: { worksOf: (p: Person, signal: AbortSignal) => Promise<readonly Work[]>; now?: () => number; keep?: Keep; signal?: AbortSignal; show?: (w: Work) => boolean }): Promise<WorkNews[]> {
  const k = d.keep ?? keep(), now = d.now ?? Date.now, signal = d.signal ?? new AbortController().signal, show = d.show ?? ((w: Work): boolean => mayKeep(w, 'notify')); const news: WorkNews[] = [];
  for (const f of await followed(k)) {
    if (signal.aborted) break; if (f.checkedAt && now() - f.checkedAt < 0.8 * DAY) continue; let works: readonly Work[];
    try { works = await d.worksOf(f.person, signal); } catch { if (!signal.aborted) await k.change<All>('people', (o) => (o?.[f.person.key] ? { ...o, [f.person.key]: { ...o[f.person.key], fails: (f.fails ?? 0) + 1 } } : o)); continue; }
    if (signal.aborted) break; const known = new Set(f.known ?? []); const grown = adultOn(), fresh = f.known ? works.filter((w) => !keysOf(w).some((x) => known.has(x)) && !(w.adult && grown && !f.adult)) : [];
    for (const w of works) for (const x of keysOf(w)) known.add(x); for (const w of fresh) news.push({ p: f.person.key, name: f.person.names[0] ?? '', work: { ...w, synopses: [], relations: undefined, books: undefined, titles: w.titles.slice(0, 6) }, f: now() });
    await k.change<All>('people', (o) => (o?.[f.person.key] ? { ...o, [f.person.key]: { person: f.person, at: f.at, known: [...known].slice(-KNOWN_MAX), ...(grown ? { adult: true } : {}), checkedAt: now() } } : o));
  }
  if (news.length) await k.change<WorkNews[]>('works', (o) => { const seen = new Set<string>(); return [...news, ...(o ?? [])].filter((n) => { const x = `${n.p} ${n.work.key}`; return !seen.has(x) && seen.add(x); }).slice(0, NEWS_MAX); });
  return news.filter((n) => show(n.work));
}
/** New works by people followed now, by day, the newest first: only what may be shown, each work once whoever made it. */
export async function newWorks(o: { show?: (w: Work) => boolean; keep?: Keep } = {}): Promise<{ day: number; at: number; items: { work: Work; by: string[]; f: number }[] }[]> {
  const k = o.keep ?? keep(), show = o.show ?? ((w: Work): boolean => mayKeep(w)), on = (await k.get<All>('people')) ?? {}; const days = new Map<number, { work: Work; by: string[]; f: number }[]>(), had = new Map<string, { by: string[] }>();
  for (const n of (await k.get<WorkNews[]>('works')) ?? []) {
    if (!on[n.p] || !show(n.work)) continue; const x = had.get(n.work.key); if (x) { if (!x.by.includes(n.name)) x.by.push(n.name); continue; }
    const item = { work: n.work, by: [n.name], f: n.f }, d = dayOf(n.f), l = days.get(d); had.set(n.work.key, item); if (l) l.push(item); else days.set(d, [item]);
  }
  return [...days].sort((a, b) => b[0] - a[0]).map(([day, l]) => ({ day, at: dayStart(day), items: l }));
}
