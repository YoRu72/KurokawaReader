// A backup of Mihon, or of an app that came from it (mihonBackup.ts), looked at before anything is done: how many works are
// in it and how much of them was read, which entries are one work — with each other, or with one that is here —, which of
// their sources are not here, what cannot come. Nothing is written; what the reader then chooses is carried out in pieces
// (backupBring.ts).
// Which entries are one work is decided where every other list decides it (works.ts); two that merely may be are asked.
// What may not be shown while 18+ is off is kept apart (`behind`): a page never lists, counts or mentions it. It comes
// along as hidden as any other such work of the library, so that nothing is missing when 18+ is switched on.
import type { EngineSource } from './engine';
import { sourceFacts } from './facts';
import { keep, line, type Keep, type LibraryPort } from './keep';
import { cleanNote } from './known';
import { ReadMarks } from './readMarks';
import { plainName } from './chapters';
import { asFile, printOf, readList, type Limits, type Names, type RawManga } from './mihonBackup';
import { chapterSays } from './chapterRule';
import { adultGenres, olderOf, youngNamed } from './rated';
import { chaptersShown, isNever as never, mayShow } from './policy'; // (never by anybody's word, a chapter's name read before too)
import { warningOf } from './rating';
import { isSeen, type Seen, type SeenAt } from './seen';
import type { Sort } from './shelf';
import { shownTitle } from './titles';
import type { Lang, LibraryEntry, Work, WorkFacts } from './types';
import { groupLater } from './worksLater';
import { cleanOwn, oursOf, ratedOf } from './backupOwn';
import { buildWorks, keysOf, type HandLinks } from './works';
export { BackupProblem, type BackupTrouble } from './mihonBackup';

export type From = Pick<EngineSource, 'id' | 'name' | 'lang' | 'home' | 'warning'>;
export interface PlanEntry {
  /** Its place in the file. */ n: number; /** «src:<source>|<address>». */ at: string; source: string; title: string;
  /** In the other library; else only read there. */ kept: boolean; chapters: number; read: number; marked: number; /** Chapters left in the middle. */ begun: number; added: number; lastAt: number; cats: string[]; /** The address of its picture. */ cover?: string; /** The work that is here has this very place already. */ known?: true;
  /** The reader: this one is a work of its own. */ apart?: boolean;
}
export interface PlanCard {
  id: number; title: string; work: Work; entries: PlanEntry[]; /** The work of this library it goes into, and what it is called here. */ here?: { key: string; title: string };
  /** What was read of it was here before, under this key. */ old?: string; /** Set apart by hand before: known by its address only. */ alone?: true;
  /** Whether it comes: his to switch. */ on: boolean;
}
/** Two that may be one work: a card, and another one of the file (`b`) or a work that is here. */
export interface PlanPair { a: number; b?: number; here?: string; titles: [string, string]; join: boolean; /** The reader: they are two. Not asked again. */ apart?: true }
/** `offered`: a repository that is here has it · `device`: files on the other device, which no backup holds. */
export interface PlanSource { id: string; name: string; lang: string; works: number; state: 'here' | 'offered' | 'gone' | 'device' }
export interface BackupPlan {
  /** The file, told from others; `again`: it has been brought in before, then. */ print: string; again?: number;
  /** Works that were in its library; and those only read there. */ cards: PlanCard[]; others: PlanCard[]; /** See above: never mentioned. */ behind: PlanCard[];
  pairs: PlanPair[]; sources: PlanSource[]; /** Repositories of its extensions: offered, never added by themselves. */ stores: { url: string; name: string }[];
  categories: { name: string; sort?: Sort }[]; /** Works tied to services this app does not keep in step with. */ services: { name: string; works: number }[];
  /** Entries that could not be read. */ damaged: number; /** Works that are never kept here (rated.ts never): only their number. */ barred: number; /** Its own settings are in it: they mean nothing here. */ settings: boolean;
  /** Of every source it names, what is needed to read its works again; and each entry's address. */ from: Record<string, From>; at: string[];
}
export interface PlanDeps {
  library: Pick<LibraryPort, 'all'>; keep?: Keep; sources: readonly From[]; /** Sources the repositories here have, though not added. */ offered?: readonly From[]; links?: HandLinks; langs?: readonly Lang[];
  show?: (w: Work) => boolean; now?: number; signal?: AbortSignal; progress?: (part: number) => void; limits?: Partial<Limits>;
}

const STATUS: Record<number, string> = { 1: 'ongoing', 2: 'completed', 4: 'completed', 5: 'cancelled', 6: 'hiatus', 7: 'cancelled', 8: 'upcoming' };
export const SERVICES: Record<number, string> = { 1: 'MyAnimeList', 2: 'AniList', 3: 'Kitsu', 4: 'Shikimori', 5: 'Bangumi', 6: 'Komga', 7: 'MangaUpdates', 8: 'Kavita', 9: 'Suwayomi', 10: 'Hikka', 11: 'MangaBaka', 12: 'Comick' };
export const SORT: Record<number, Sort['by']> = { 0: 'title', 4: 'lastRead', 8: 'checked', 12: 'unread', 16: 'chapters', 20: 'newest', 24: 'found', 28: 'added', 32: 'score', 60: 'random' };
const whole = (s: string): number | undefined => (/^[1-9]\d{0,8}$/.test(s) ? Number(s) : undefined);
/** A picture's address only when it is on the open web: a file must not make the app knock on doors at home. */
export function openCover(url: string): string | undefined {
  try { const u = new URL(url); const h = u.hostname.toLowerCase(); return u.protocol === 'https:' && !u.username && !u.password && !u.port && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(h) && !/\.(?:local|localhost|internal|lan|home|arpa|test|onion)$/.test(h) ? u.href : undefined; } catch { return undefined; }
}
function idsOf(m: RawManga): Work['ids'] {
  const of = (service: number, key: string): string => m.tracks.find((t) => t.service === service)?.id ?? m.ids.find(([k]) => k.toLowerCase().replace(/[^a-z]/g, '') === key)?.[1] ?? ''; const mu = of(7, 'mangaupdates'); const out: Work['ids'] = {};
  const al = whole(of(2, 'anilist')), mal = whole(of(1, 'myanimelist')), mb = whole(of(11, 'mangabaka')), kt = whole(of(3, 'kitsu')); if (al) out.al = al; if (mal) out.mal = mal; if (mb) out.mb = mb; if (kt) out.kt = String(kt); if (/^\d{1,19}$/.test(mu)) out.mu = BigInt(mu).toString(36); else if (/^[a-z0-9]{1,16}$/.test(mu)) out.mu = mu; return out;
}
/** (Everything known of it is asked by: its names, its rating, not only a mark.) */
export const mayList = (w: Work): boolean => mayShow({ ...w, mine: true }, 'library');
/** (The backup counts them from 0.) */
const AGES: readonly string[] = ['everyone', 'teen', 'mature', 'adults'];
/** Whose chapters' names are read for what they say of the work: every entry's but those that are plainly not for adults. */
export function namesRead(sources: Iterable<Pick<From, 'id' | 'warning'>>): Names { const safe = new Set([...sources].filter((s) => s.warning === 'safe').map((s) => s.id)); return (m) => (safe.has(m.source) && !adultGenres(m.genres) ? null : chapterSays); }
/** What one entry says of its work. */
export function entryFacts(m: RawManga, src: From): WorkFacts {
  const title = line(m.title, 300) || line(m.alt[0], 300) || line(m.url.split(/[/?#]/).filter(Boolean).at(-1), 100) || '?', cover = openCover(m.cover), first = m.sum.first && plainName(m.sum.first, title);
  const f = sourceFacts({ sourceId: m.source, url: m.url, title, author: line(m.author, 200), artist: line(m.artist, 200), description: cleanNote(m.about), genres: m.genres.map((g) => line(g, 60)).filter(Boolean), altTitles: m.alt.map((t) => line(t, 300)).filter(Boolean), ...(STATUS[m.status] ? { status: STATUS[m.status] } : {}), ...(cover ? { cover } : {}), ...(AGES[m.rating] ? { rating: AGES[m.rating] } : {}), ...(m.origin ? { origin: m.origin } : {}) }, src, { full: true, ...(first && first.length > 3 && !/\d/.test(first) ? { firstChapter: first } : {}), ...(m.sum.top ? { held: m.sum.top } : {}) });
  f.ids = { ...f.ids, ...idsOf(m) }; if (f.ref && f.ref.linkedBy !== 'id' && m.favourite) f.ref.linkedBy = 'user';
  // (chapterRule.ts: the only chapter's name is one more title, and what one of an anthology is called says nothing of the rest.)
  const told = f.tags?.includes('anthology') ? undefined : m.sum.young || (m.sum.chapters === 1 && m.sum.first ? youngNamed([...f.titles.map((x) => x.text), m.sum.first], f.tags) : undefined); if (told) f.young = olderOf(f.young, told); return f;
}
/** The card of entries that are one work, whoever said so. `alone`: known by its address only, whatever ids it names. */
export function cardOf(facts: readonly WorkFacts[], alone = false): Work {
  const l = alone ? facts.map((f) => ({ ...f, ids: {} })) : facts; const w = buildWorks(l, { same: l.slice(1).map((f): [string, string] => [l[0].at, f.at]), apart: [] }).works[0];
  const by = new Map(l.map((f) => [f.at.slice(4), f.ref?.linkedBy])); return { ...w, sourceRefs: w.sourceRefs.map((r) => ({ ...r, linkedBy: by.get(`${r.sourceId}|${r.url}`) ?? r.linkedBy })) };
}
/** A work that is here, as one more voice among the entries. */
const factsOfWork = (w: Work): WorkFacts => ({ ...ratedOf(w), ...(w.adult ? { adult: true } : {}), ...(w.genres?.length ? { genres: w.genres } : {}), from: w.ids.al ? 'al' : w.ids.md?.length ? 'md' : w.ids.mb ? 'mb' : (w.sourceRefs[0]?.sourceId ?? 'mb'), at: w.key, ids: w.ids, titles: w.titles, authors: w.authors, format: w.format, synopses: w.synopses, full: true, ...(w.year ? { year: w.year } : {}), ...(w.origin ? { origin: w.origin } : {}), ...(w.doujinshi ? { doujinshi: true } : {}) });

/** Everything the file would bring. Throws BackupProblem when it is not a backup, or not a whole one. */
export async function planBackup(input: Blob | Uint8Array, d: PlanDeps): Promise<BackupPlan> {
  const file = asFile(input), now = d.now ?? Date.now(), k = d.keep ?? keep(), show = d.show ?? mayList; let breath = performance.now(); const breathe = async (part: number): Promise<void> => { if (performance.now() - breath < 24) return; d.progress?.(part); await new Promise((r) => setTimeout(r, 0)); d.signal?.throwIfAborted(); breath = performance.now(); };
  const when = (t: number): number => (t > 0 && t <= now + 864e5 ? t : 0); const raws: (RawManga | null)[] = []; let bytes = 0;
  const list = await readList(file, { limits: d.limits, signal: d.signal, names: namesRead([...d.sources, ...(d.offered ?? [])]), works: async (m) => { if (m) { bytes += 600 + m.sum.uploads * 130; m.note = ''; } raws.push(m); await breathe(0.6 * Math.min(1, bytes / (file.size * 6))); } });
  const cats = new Map<number, string>(), sorts = new Map<string, Sort>(); for (const c of list.categories) { const name = line(c.name, 60); if (!name) continue; cats.set(c.order, name); const by = SORT[c.flags & 0b111100]; /* (64: by title, as every category begins) */ if (c.flags && c.flags !== 64 && by) sorts.set(name, { by, desc: !(c.flags & 0b1000000) }); }
  const at = new Map(d.sources.map((s) => [s.id, s])), off = new Map((d.offered ?? []).map((s) => [s.id, s])), theirs = new Map(list.sources.map((s) => [s.id, s])), from: BackupPlan['from'] = {};
  const source = (id: string): From => (from[id] ??= ((s: From | undefined): From => { if (s) return { id, name: s.name, lang: s.lang, home: s.home, warning: s.warning }; const t = theirs.get(id), name = line(t?.name, 100); return { id, name, lang: line(t?.lang, 20) || 'all', home: /^mangadex/i.test(name) ? 'https://mangadex.org' : '', warning: warningOf(name) }; })(at.get(id) ?? off.get(id)));

  // ---- the entries, and what each says
  interface Light { e: PlanEntry; f: WorkFacts; k?: string; /** As this app itself wrote it down. */ w?: Work } const light: Light[] = [], facts = new Map<string, WorkFacts>(), services = new Map<string, Set<number>>(); let damaged = 0;
  for (const [n, m] of raws.entries()) {
    await breathe(0.6 + (0.15 * n) / raws.length); const own = m && oursOf(m), full = own && !own.also ? cleanOwn(m) : null; if (!m || (!m.source && !own)) { damaged++; continue; } let f: WorkFacts;
    try { const o = m.source ? null : full; if (o) { m.favourite = !!o.kept; m.added = o.at; m.sum.read = new ReadMarks(o.m).size; m.sum.chapters = o.known?.length ?? 0; m.sum.lastAt = o.hist?.c[0]?.at ?? 0; } f = o ? { ...factsOfWork(o.w), at: `own:${o.k}` } : entryFacts(m, source(m.source)); } catch { damaged++; continue; }
    if (full?.hist) chaptersShown(full.w, full.hist.c, (c) => c.t); // (what a chapter read is called may say it of the work: remembered, and asked for below)
    light.push({ f, ...(own ? { k: own.k } : {}), ...(full ? { w: full.w } : {}), e: { n, at: f.at, source: m.source, title: f.titles[0]?.text ?? '?', kept: m.favourite, chapters: m.sum.chapters, read: m.sum.read, marked: m.sum.marked, begun: m.sum.begun, added: when(m.added), lastAt: when(m.sum.lastAt), cats: [...new Set(m.cats.map((o) => cats.get(o)).filter((x): x is string => !!x))], ...((y) => (y ? { cover: y } : {}))(f.cover ?? full?.w.cover) } });
    const had = facts.get(f.at); facts.set(f.at, had && had.ref?.linkedBy === 'user' ? had : f); for (const s of new Set(m.tracks.map((y) => y.service))) if (s !== 2 && SERVICES[s] && m.favourite) { const l = services.get(SERVICES[s]); if (l) l.add(n); else services.set(SERVICES[s], new Set([n])); } raws[n] = null;
  }

  // ---- which of them are here already: by the address, else by what works.ts makes of all of them (a number alone is not
  //  enough: some services give the parts of a series the number of the whole)
  const entries = d.library.all(), hereOf = new Map<string, LibraryEntry>(); for (const e of entries) for (const y of [e.workKey, ...keysOf(e.work)]) if (!hereOf.has(y)) hereOf.set(y, e); const hand = d.links ?? { same: [], apart: [] };
  const read = [...await k.many<Seen | SeenAt>('seen:')].filter((x): x is [string, Seen] => isSeen(x[1])), readOf = new Map<string, string>(); for (const [key, s] of read) for (const y of [key, ...keysOf(s.w)]) if (!readOf.has(y)) readOf.set(y, key);
  const parted = new Set(hand.apart.flat()), into = new Map<string, Light[]>(), loose: Light[] = [], put = (key: string, x: Light): void => { const l = into.get(key); if (l) l.push(x); else into.set(key, [x]); };
  // (Entries of one work of ours were one work when the file was written, and those of two were two.)
  const mine = new Map<string, Work>(), homes = new Map<string, string>(); const home = (x: Light): string | undefined => { const keys = [x.f.at, ...(x.k ? [x.k] : [])], e = keys.map((y) => hereOf.get(y)).find(Boolean); if (e) return `here ${e.workKey}`; const s = keys.map((y) => readOf.get(y)).find(Boolean); return s && `seen ${s}`; };
  for (const x of light) if (x.k) { if (x.w) mine.set(x.k, x.w); const h = homes.get(x.k) ?? home(x); if (h) homes.set(x.k, h); }
  for (const x of light) { const h = home(x) ?? (x.k && homes.get(x.k)); if (h) put(h, x); else loose.push(x); }
  const maybe: [string, string][] = [];
  if (loose.length) {
    const byName = new Map<string, Light[]>(), ofAt = new Map<string, string>(); for (const x of loose) { const name = x.k && mine.has(x.k) ? `own ${x.k}` : x.f.at, l = byName.get(name); ofAt.set(x.f.at, name); if (l) l.push(x); else byName.set(name, [x]); }
    const lib = entries.map((e) => ({ ...factsOfWork(e.work), at: `here ${e.workKey}` })), old = read.map(([key, s]) => ({ ...factsOfWork(s.w), at: `seen ${key}` })), now = [...byName.keys()].map((n) => (n.startsWith('own ') ? { ...factsOfWork(mine.get(n.slice(4))!), at: n } : facts.get(n)!));
    // (A pair made by hand names a work by any of its keys.)
    const named = (y: string): string => { const e = hereOf.get(y), s = e ? undefined : readOf.get(y); return e ? `here ${e.workKey}` : s ? `seen ${s}` : ofAt.get(y) ?? y; }; const links: HandLinks = { same: hand.same.map(([a, b]) => [named(a), named(b)]), apart: hand.apart.map(([a, b]) => [named(a), named(b)]) };
    const got = await groupLater([...lib, ...old, ...now], links, d.signal); d.signal?.throwIfAborted(); d.progress?.(0.9); const nameOf = new Map<string, string>();
    for (const g of got.groups) { const own = g.filter((y) => y.startsWith('own ')), name = g.find((y) => y.startsWith('here ')) ?? g.find((y) => y.startsWith('seen ')) ?? own[0] ?? g[0]; for (const y of g) { const to = own.indexOf(y) > 0 ? y : name; nameOf.set(y, to); for (const x of byName.get(y) ?? []) put(to, x); } }
    for (const [a, b] of got.maybe) { const x = nameOf.get(a), y = nameOf.get(b); if (x && y && x !== y && (into.has(x) || into.has(y))) maybe.push([x, y]); }
  }

  // ---- the cards
  const plan: BackupPlan = { print: await printOf(file), cards: [], others: [], behind: [], pairs: [], sources: [], stores: list.stores.map((s) => ({ url: s.url, name: line(s.name, 100) })), categories: [], services: [], damaged, barred: 0, settings: list.settings, from, at: [] }; const cardAt = new Map<string, PlanCard>(), byKey = new Map(entries.map((e) => [e.workKey, e])); let id = 0; const seen = new Set<PlanCard>(), used = new Map<string, 'shown' | 'hidden'>();
  for (const [name, xs] of into) {
    await breathe(0.9 + (0.1 * id) / into.size); const e = name.startsWith('here ') ? byKey.get(name.slice(5)) : undefined, s = name.startsWith('seen ') ? read.find(([key]) => key === name.slice(5))?.[1] : undefined; const alone = xs.some((x) => parted.has(x.f.at)); const work = cardOf([...new Set(xs.map((x) => facts.get(x.f.at)!))], alone);
    const said = [work, ...(e ? [e.work] : []), ...(s ? [s.w] : []), ...xs.flatMap((x) => (x.w ? [x.w] : []))]; if (said.some((w) => never(w))) { for (const x of xs) for (const y of x.e.cats) if (!used.has(y)) used.set(y, 'hidden'); if (xs.some(({ e: x }) => x.kept || x.read || x.marked || x.begun || x.lastAt)) plan.barred++; continue; } const best = xs.reduce((a, b) => (Number(b.e.kept) - Number(a.e.kept) || b.e.read - a.e.read) > 0 ? b : a);
    const k0 = xs.find((x) => x.k)?.k; if (k0) work.key = k0; const had = new Set(e?.work.sourceRefs.map((r) => `src:${r.sourceId}|${r.url}`)); if (e) for (const x of xs) if (had.has(x.e.at) || x.k) x.e.known = true; const c: PlanCard = { id: id++, title: e ? shownTitle(e.work, d.langs?.[0] ? { lang: d.langs[0] } : {}) : best.e.title, work, entries: xs.map((x) => x.e).sort((a, b) => a.n - b.n), on: true, ...(e ? { here: { key: e.workKey, title: shownTitle(e.work) } } : {}), ...(s ? { old: name.slice(5) } : {}), ...(alone ? { alone: true as const } : {}) }; for (const x of c.entries) plan.at[x.n] = x.at; cardAt.set(name, c);
    // (Known, here or to the file's own words, as a work that may not be shown: whatever else is said of it, neither is this.)
    if (!said.every((w) => show(w))) { plan.behind.push(c); continue; } seen.add(c); if (e || c.entries.some((x) => x.kept)) plan.cards.push(c); else if (c.entries.some((x) => x.read || x.marked || x.begun || x.lastAt)) plan.others.push(c);
  }
  const kept = new Set(plan.cards);
  for (const [x, y] of maybe) { const [a, b] = cardAt.has(x) ? [x, y] : [y, x], ca = cardAt.get(a), cb = cardAt.get(b); if (!ca || !kept.has(ca) || (ca.here && (!cb || cb.here))) continue; if (cb) { if (kept.has(cb)) plan.pairs.push({ a: ca.id, b: cb.id, titles: [ca.title, cb.title], join: false }); continue; } const e = b.startsWith('here ') ? byKey.get(b.slice(5)) : undefined; if (e && show(e.work)) plan.pairs.push({ a: ca.id, here: e.workKey, titles: [ca.title, shownTitle(e.work)], join: false }); }

  // ---- what they come from
  const count = new Map<string, number>(), told = new Set<number>(); for (const c of [...plan.cards, ...plan.others, ...plan.behind]) for (const e of c.entries) { const open = seen.has(c); for (const x of e.cats) if (open || !used.has(x)) used.set(x, open ? 'shown' : 'hidden'); if (open && e.kept && e.source) { told.add(e.n); count.set(e.source, (count.get(e.source) ?? 0) + 1); } }
  plan.categories = [...new Set(cats.values())].filter((c) => used.get(c) !== 'hidden').map((c) => ({ name: c, ...(sorts.has(c) ? { sort: sorts.get(c)! } : {}) }));
  plan.sources = [...count].map(([sid, works]): PlanSource => ({ id: sid, name: from[sid]?.name ?? '', lang: from[sid]?.lang ?? 'all', works, state: sid === '0' ? 'device' : at.has(sid) ? 'here' : off.has(sid) ? 'offered' : 'gone' })).sort((a, b) => b.works - a.works);
  plan.services = [...services].map(([name, l]) => ({ name, works: [...l].filter((n) => told.has(n)).length })).filter((x) => x.works).sort((a, b) => b.works - a.works); const was = [...(await k.many<{ print: string; at: number; state: string }>('bring:')).values()].filter((x) => x.print === plan.print && x.state === 'done').sort((a, b) => b.at - a.at)[0]; if (was) plan.again = was.at; d.progress?.(1); return plan;
}

/* ---------- what is chosen ---------- */
export interface BringParts { /** The works of its library. */ library: boolean; /** What was read of others. */ others: boolean; categories: boolean; /** For each work: how and in which language it is read, groups left out, notes. */ settings: boolean; /** Chapters read, marks, where he stopped, when he read. */ progress: boolean }
export const ALL_PARTS: BringParts = { library: true, others: true, categories: true, settings: true, progress: true };
/** One work to be carried out: the entries it is made of, by their place in the file. */
export interface Go { key: string; es: number[]; kept: boolean; /** The key is of a work that is here. */ here?: true; /** Set apart by the reader: known by its address only. */ alone?: true; /** Never mentioned. */ hidden?: true }
/** The works as the plan stands with what was joined and set apart. No two may answer to the same number, here or in what
 *  comes: the library would take them for one. The second is then known by its address only. `taken`: what each key that is
 *  given already belongs to. */
export function works(plan: BackupPlan, parts: BringParts = ALL_PARTS, taken: ReadonlyMap<string, string> = new Map()): Go[] {
  const out: Go[] = [], at = new Map<number, Go>(), cards = new Map<Go, PlanCard[]>();
  const add = (c: PlanCard, hidden: boolean): void => {
    if (!c.on) return; const main = c.entries.filter((e) => !e.apart); for (const e of c.entries) if (e.apart) out.push({ key: e.at, es: [e.n], kept: e.kept, alone: true, ...(hidden ? { hidden: true as const } : {}) });
    if (main.length) { const kept = main.some((e) => e.kept); const g: Go = { key: c.here?.key ?? (kept ? undefined : c.old) ?? c.work.key, es: main.map((e) => e.n), kept, ...(c.here ? { here: true as const } : {}), ...(c.alone ? { alone: true as const } : {}), ...(hidden ? { hidden: true as const } : {}) }; at.set(c.id, g); cards.set(g, [c]); out.push(g); }
  };
  for (const c of plan.cards) add(c, false); for (const c of plan.others) add(c, false); for (const c of plan.behind) add(c, true);
  for (const p of plan.pairs) if (p.join) { const a = at.get(p.a); if (!a) continue; if (p.here) { if (!a.here) { a.key = p.here; a.here = true; } continue; } const b = p.b === undefined ? undefined : at.get(p.b); if (!b || a === b || (a.here && b.here)) continue; const [x, y] = b.here ? [b, a] : [a, b]; x.es.push(...y.es); x.kept ||= y.kept; cards.get(x)!.push(...cards.get(y)!); out.splice(out.indexOf(y), 1); for (const [id, g] of at) if (g === y) at.set(id, x); }
  const chosen = out.filter((g) => (g.kept || g.here ? parts.library : parts.others && parts.progress)), used = new Map(taken); const first = (g: Go): number => (g.here ? 0 : g.kept ? 1 : 2);
  for (const [i, g] of [...chosen].sort((a, b) => first(a) - first(b)).entries()) {
    g.es.sort((a, b) => a - b); const me = g.here ? g.key : `${i}`, keys = g.alone ? [] : (cards.get(g) ?? []).flatMap((c) => keysOf(c.work)); if ([...(g.here ? [] : [g.key]), ...keys].some((k) => used.has(k) && used.get(k) !== me)) { g.alone = true; if (!g.here) g.key = plan.at[g.es[0]]; keys.length = 0; } for (const k of [g.key, ...keys]) if (!used.has(k)) used.set(k, me);
  }
  return chosen;
}
/** What the reader said by hand, to be kept with the works joined and split by hand: a later look at the same works asks
 *  nothing again. */
export function answers(plan: BackupPlan): { a: string; b: string; how: 'same' | 'apart' }[] {
  const by = new Map([...plan.cards, ...plan.others].map((c) => [c.id, c])), name = (c: PlanCard): string => c.here?.key ?? c.entries.find((e) => !e.apart)?.at ?? c.entries[0].at; const out: ReturnType<typeof answers> = [];
  for (const c of by.values()) if (c.on) for (const e of c.entries) if (e.apart) for (const b of new Set([...(c.here ? [c.here.key] : []), ...c.entries.filter((x) => x !== e).map((x) => x.at)])) if (b !== e.at) out.push({ a: e.at, b, how: 'apart' });
  for (const p of plan.pairs) { const a = by.get(p.a), b = p.here ?? (p.b === undefined || !by.has(p.b) ? undefined : name(by.get(p.b)!)); if ((p.join || p.apart) && a?.on && b) out.push({ a: name(a), b, how: p.join ? 'same' : 'apart' }); } return out;
}
export interface PlanSum { /** Entries of its library that come. */ entries: number; /** New here, and going into one that is here. */ added: number; joined: number; /** Entries that are one work with another. */ doubles: number; chapters: number; read: number; /** Works only read there. */ others: number; /** For adults; 0 while they are switched off. */ adult: number }
/** The numbers of what is chosen now, without what may not be mentioned. */
export function planSum(plan: BackupPlan): PlanSum {
  const by = new Map<number, PlanEntry>(), s: PlanSum = { entries: 0, added: 0, joined: 0, doubles: 0, chapters: 0, read: 0, others: 0, adult: 0 }; for (const c of [...plan.cards, ...plan.others]) for (const e of c.entries) by.set(e.n, e);
  for (const g of works(plan)) { if (g.hidden) continue; const es = g.es.map((n) => by.get(n)!), kept = es.filter((e) => e.kept).length; if (!g.kept && !g.here) { s.others++; continue; } s.entries += kept; if (g.here) s.joined++; else s.added++; s.doubles += Math.max(0, g.here ? es.filter((e) => e.kept && !e.known).length : kept - 1); s.chapters += Math.max(...es.map((e) => e.chapters)); s.read += es.reduce((n, e) => n + e.read, 0); }
  s.adult = plan.cards.filter((c) => c.on && c.work.adult).length; return s;
}
/** Works whose every source is missing, the ones opened or read last first: «find elsewhere» takes them in this order, a
 *  few at a time (migrate.ts lookFor). */
export function homeless(entries: readonly LibraryEntry[], sources: ReadonlySet<string>, show?: (w: Work) => boolean): LibraryEntry[] {
  const may = show ?? ((w: Work): boolean => mayShow({ ...w, mine: true }, 'library'));
  return entries.filter((e) => e.work.sourceRefs.length && !e.work.sourceRefs.some((r) => sources.has(r.sourceId)) && may(e.work)).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0) || b.readKeys.length - a.readKeys.length || b.addedAt - a.addedAt);
}
