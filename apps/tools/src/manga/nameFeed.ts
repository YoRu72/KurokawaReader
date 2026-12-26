import type { EngineAnswer, EngineChapter, EngineField, EngineList, EngineManga, EngineSource } from './engine';
import { mangaEngine, sameSources } from './engine';
import { behind, inBites } from './hands';
import { noNotes } from './library';
import { forgetSources, knownSources, learn, noteOfSource, noteSource, openBook, restSources, tellSources, type CataloguePerson, type Lesson, type SourceNote } from './nameBook';
import { mangaPrefs } from './prefs';
import { adultGenres, never } from './rated';
import { splitGroups } from './releases';
import { keepTagSources, learnTags } from './tagLearn';
import { mayTake, taken } from './whom';

const MONTH = 30 * 86400_000;
let table = new Map<string, EngineSource>(), asking: Promise<unknown> | null = null;
const met = new Map<string, { title: string; adult: boolean }>(); const place = (sourceId: string, url: unknown): string => `${sourceId} ${String(url)}`;
function meet(m: EngineManga, adult: boolean): void { const k = place(m.sourceId, m.url); met.delete(k); met.set(k, { title: m.title, adult: adult || adultGenres(Array.isArray(m.genres) ? m.genres.filter((g) => typeof g === 'string') : []) }); if (met.size > 3000) met.delete(met.keys().next().value!); }

const noteOf = (id: string): SourceNote => noteOfSource(id) ?? {};
const allOff = async (): Promise<boolean> => { const l = await mangaEngine()?.repos?.().catch(() => null); return !!l?.length && l.every((r) => !r.on); };
let last: readonly EngineSource[] = [], until = Infinity;
async function came(list: readonly EngineSource[], left?: string): Promise<void> {
  if (left === undefined && list.length && sameSources(list, last) && Date.now() < until) return; if (!list.length && left === undefined && !(await allOff())) return; last = list; until = Infinity; table = new Map(list.map((s) => [s.id, s])); await openBook();
  const there = list.filter((s) => s.supported), now = Date.now(), gone: string[] = []; for (let i = 0; i < there.length; i += 500) { if (i) await rest(); tellSources(there.slice(i, i + 500)); }
  await inBites(knownSources(), ({ id, note }) => { if (!table.has(id)) { if ((left !== undefined && note?.repo === left) || (note?.gone && now - note.gone > MONTH)) gone.push(id); else { if (!note?.gone) noteSource(id, { ...note, gone: now }); until = Math.min(until, (note?.gone ?? now) + MONTH); } } else if (note?.gone) { const { gone: _, ...back } = note; noteSource(id, back); } });
  await inBites(there, (s) => { const n = noteOf(s.id); if (s.repo && n.repo !== s.repo) noteSource(s.id, { ...n, repo: s.repo }); }); if (gone.length) forgetSources(gone); resting();
}
const rest = (): Promise<void> => new Promise((ok) => { setTimeout(ok, 0); });
const resting = (): void => { const no = new Set(mangaPrefs().off); keepTagSources([...table.keys()].filter((id) => !no.has(id))); restSources(knownSources().filter((s) => s.note?.gone || no.has(s.id)).map((s) => s.id)); };
async function sourceOf(id: string): Promise<EngineSource | null> { const s = table.get(id); if (s) return s; const e = mangaEngine(); if (!e) return null; asking ??= e.sources().then(came, () => undefined).finally(() => { setTimeout(() => { asking = null; }, 60_000); }); await asking; return table.get(id) ?? null; }

const due = new Map<string, number>(); let reading = false, lastHeard = 0; const EARLY = 3000, LATE = 20_000, QUIET = 1500; const read = new Set<string>();
function lists(s: EngineSource): void {
  if (!s.filters || due.has(s.id) || read.has(s.id)) return; const n = noteOf(s.id); if (n.v === s.version && n.late === s.version) { read.add(s.id); return; } due.set(s.id, Date.now() + (n.v === s.version ? LATE : EARLY) * pace()); look();
}
const pace = (): number => (globalThis as { __ktNamePace?: number }).__ktNamePace ?? 1;
function look(): void {
  if (reading || !due.size) return; reading = true; const [id, when] = [...due].reduce((a, b) => (b[1] < a[1] ? b : a));
  setTimeout(() => { void (async () => {
    try {
      if (Date.now() - lastHeard < QUIET * pace()) return; due.delete(id); const s = table.get(id), e = mangaEngine(); if (!s || !e || noNotes() || mangaPrefs().off.includes(id)) return; if (!mayTake(s)) return; const again = noteOf(id).v === s.version; taken(s); await e.filters(id);
      if (again) read.add(id); else due.set(id, Date.now() + LATE * pace());
    } catch { } finally { reading = false; look(); }
  })(); }, Math.max(0, when - Date.now(), QUIET * pace() - (Date.now() - lastHeard)));
}
function shape(l: readonly EngineField[]): number {
  let h = 7; const mix = (x: string): void => { h = (Math.imul(h, 31) + x.length * 7 + (x.charCodeAt(0) || 0) * 3 + (x.charCodeAt(x.length - 1) || 0)) | 0; };
  const walk = (fs: readonly EngineField[]): void => { for (const f of fs) { mix(f.name); if (f.kind === 'group') walk(f.fields); else if (f.kind === 'select') f.values.forEach(mix); } }; walk(l); return h;
}
function filtersOf(s: EngineSource, fields: EngineField[]): void {
  const h = shape(fields), n = noteOf(s.id); noteSource(s.id, { ...n, v: s.version, h, ...(n.v === s.version ? { late: s.version } : {}) });
  if (n.h !== h) learn({ ...lesson(s), fields });
}

const lesson = (s: EngineSource): Lesson => ({ sourceId: s.id, adult: s.warning === 'adult', ...(s.warning === 'mixed' ? { mixed: true } : {}) });
let line: Promise<unknown> = Promise.resolve();
export function hearEngine(a: EngineAnswer): void { if (a.ask !== 'sources' && a.ask !== 'filters') lastHeard = Date.now(); line = line.then(() => new Promise<void>((ok) => { behind(ok); })).then(() => take(a)).catch((e) => { console.warn('names', e); }); }
export const fed = (): Promise<unknown> => line;
async function take(a: EngineAnswer): Promise<void> {
  if (a.ask === 'sources') { await came((a.answer as EngineSource[] | null) ?? []); return; }
  if (a.ask === 'removeRepo') { const l = await mangaEngine()?.sources().catch(() => null); if (l) await came(l, String(a.args[0])); return; }
  await openBook(); const s = await sourceOf(a.sourceId); if (!s) return; const tags = { sourceId: s.id, adult: s.warning === 'adult', pkg: s.pkg, name: s.name };
  if (a.ask === 'filters') { learnTags({ ...tags, fields: (a.answer as EngineField[] | null) ?? [] }); filtersOf(s, (a.answer as EngineField[] | null) ?? []); return; }
  if (a.ask === 'chapters') {
    const w = met.get(place(s.id, a.args[1])), groups = [...new Set(((a.answer as EngineChapter[] | null) ?? []).flatMap((c) => splitGroups(c.scanlator)))]; if (groups.length) learn({ sourceId: s.id, adult: s.warning === 'adult' || (w ? w.adult : s.warning !== 'safe'), groups, ...(w ? { of: w.title } : {}) });
  } else { const works = a.ask === 'details' ? [{ ...(a.answer as EngineManga), sourceId: s.id }] : (a.answer as EngineList | null)?.items ?? []; if (works.length) { learnTags({ ...tags, works }); for (const m of works) meet(m, s.warning === 'adult'); learn({ ...lesson(s), works }); } }
  lists(s);
}
try { window.addEventListener('kt-manga-prefs', () => { void openBook().then(resting); }); } catch { }

type MdRel = { id: string; type: string; attributes?: { name?: string; altNames?: Record<string, string>[] } | null };
interface AlMedia { id?: number; isAdult?: boolean | null; genres?: (string | null)[] | null; tags?: ({ name?: string | null } | null)[] | null; title?: { romaji?: string | null; english?: string | null; native?: string | null } | null; staff?: { edges?: ({ role?: string | null; node?: { id?: number; name?: { full?: string | null; native?: string | null; alternative?: (string | null)[] | null } | null } | null } | null)[] | null } | null }
const NOT_MAKER = /translat|letter|editing|editor|touch|assist|design|lettering|supervis|publish/i;
export function heardAniList(list: readonly (AlMedia | null | undefined)[]): void {
  for (const m of list) {
    if (!m || never({ adult: !!m.isAdult, titles: [m.title?.romaji, m.title?.english, m.title?.native].flatMap((text) => (text ? [{ text }] : [])), genres: [...(m.genres ?? []), ...(m.tags ?? []).map((t) => t?.name)].filter((x): x is string => !!x) })) continue;
    const people: CataloguePerson[] = []; for (const e of m?.staff?.edges ?? []) { const n = e?.node, names = [n?.name?.full, n?.name?.native, ...(n?.name?.alternative ?? [])].filter((x): x is string => !!x?.trim()); if (n?.id && names.length && !NOT_MAKER.test(e?.role ?? '')) people.push({ from: 'al', id: n.id, sort: 'person', names }); }
    const of = m?.title?.romaji ?? m?.title?.english ?? m?.title?.native ?? undefined; if (people.length) learn({ sourceId: 'al', adult: !!m?.isAdult, people, ...(of ? { of } : {}) });
  }
}
export function heardMore(l: Lesson): void { learn(l); }
export function heardMangaDex(list: readonly ({ attributes?: { title?: Record<string, string>; altTitles?: Record<string, string>[] | null; contentRating?: string | null; tags?: { attributes?: { name?: Record<string, string> } | null }[] | null } | null; relationships?: MdRel[] | null } | null | undefined)[]): void {
  for (const m of list) {
    const adult = /erotica|pornographic/.test(m?.attributes?.contentRating ?? ''), of = Object.values(m?.attributes?.title ?? {})[0]; if (never({ adult, titles: [m?.attributes?.title ?? {}, ...(m?.attributes?.altTitles ?? [])].flatMap((x) => Object.values(x).map((text) => ({ text }))), genres: (m?.attributes?.tags ?? []).flatMap((t) => Object.values(t.attributes?.name ?? {})) })) continue;
    const people = [...new Map((m?.relationships ?? []).filter((r) => (r.type === 'author' || r.type === 'artist') && r.attributes?.name).map((r) => [r.id, r])).values()].map((r): CataloguePerson => ({ from: 'md', id: r.id, sort: 'person', names: [r.attributes!.name!] }));
    if (people.length) learn({ sourceId: 'md', adult, people, ...(of ? { of } : {}) });
  }
}
