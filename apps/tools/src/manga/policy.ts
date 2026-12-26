import { activeId, keyFor } from '../library/profiles';
import { PARENTAL_KEY, ruleOf } from '../library/parentalGate';
import type { EngineField, EngineManga, EngineSource } from './engine';
import { langTag, UNKNOWN } from './lang';
import { mangaPrefs, setMangaPrefs } from './prefs';
import { isPrivate } from './private';
import { HOMES, typeOfLang } from './kinds';
import { TYPES, RATINGS, clean, emptyQuery, forgetSearch, leftOut, listedTags, mild, needsAdult, onLeftOutChange, recentSearches, markSearch, rememberSearch, removeSaved, saveSearch, savedSearches, setLeftOut, toLink, usualTags, withLeftOut, LEFT_OUT_TYPES, type Held, type LeftOut, type LeftOutType, type MangaQuery, type SavedSearch, type TypeId } from './query';
import { bar, barred, forAdults, isAdult as saysAdult, never, olderOf, ratingOf, ratingOfWords, readAgain, sourceRating, tagIds, youngIn, type Rated } from './rated';
import { allWords, askFirst, forWhom, handHeld, markOf, ready as copiesReady, type About } from './rating';
import { isChildWord, loadAliases, wordsOf } from './tagFind';
import { NAMES, mayName, saysChild, tagById, wordKey, type Tag } from './tags';
import type { DownloadJob, Rating, SourceRef, Stamp, Work, WorkRelation } from './types';
import { sameAuthors } from './titles';
import { named } from './whose';
import { keysOf, type Asked as Wanted, type Maybe } from './works';

export type { Rating, Stamp, Held, LeftOut };
export { barsKnown, never, ratingOf } from './rated';
export { chapterShown, chaptersShown, listsShown, rowsShown, wouldGo } from './chapterRule';
export const isAdult = (w: About): boolean => forWhom(w) === 'adult';
export type Place = 'browse' | 'library' | 'notify' | 'widget';
export type Asked = About & { mine?: boolean };

interface Now { sig: string; adult: boolean; locked: boolean; out: LeftOut; held: Held }
const raw = (k: string): string => localStorage.getItem(k) ?? '';
let at: Now | null = null; let from = ''; let held: Now | null = null;
export function inOneGo<T>(f: () => T): T { if (held) return f(); held = now(); try { return handHeld(f); } finally { held = null; } }
function now(): Now {
  if (held) return held;
  let id = 'p1', text = ''; try { id = activeId(); text = [id, raw(PARENTAL_KEY), raw(keyFor('kt.manga.prefs', id)), raw(keyFor('kt.manga.leftOut', id))].join('\n'); } catch { }
  if (at && text === from) return at;
  const locked = !!ruleOf(id), p = mangaPrefs(), adult = p.adult && !locked, l = leftOut();
  const out: LeftOut = { ...l, types: LEFT_OUT_TYPES.filter((t) => l.types.includes(t) || (t === 'doujinshi' && !p.doujinshi)) };
  from = text; return (at = { sig: JSON.stringify([id, adult, locked, out]), adult, locked, out, held: withLeftOut(emptyQuery(), out) });
}

export const adultOn = (): boolean => now().adult;
export const hasSwitch = (): boolean => !now().locked;
export function setAdult(on: boolean): boolean { if (hasSwitch()) setMangaPrefs({ adult: on }); return adultOn(); }

const heard = new Set<() => void>(); let last = '', listening = false;
const changed = (): void => { const s = now().sig; if (s === last) return; last = s; for (const f of [...heard]) f(); };
export function onPolicyChange(f: () => void): () => void {
  if (!heard.size) last = now().sig;
  if (!listening) { listening = true; onLeftOutChange(changed); if (typeof window !== 'undefined') for (const e of ['kt-manga-prefs', 'kt-parental', 'storage']) window.addEventListener(e, changed); }
  heard.add(f); return () => { heard.delete(f); };
}
export const ready = (): Promise<void> => Promise.all([loadAliases().then(readAgain), copiesReady()]).then(() => undefined);

export const own: { keys: () => ReadonlySet<string> } = { keys: () => new Set() };
const holds = new WeakMap<MangaQuery, { sig: string; held: Held }>();
function heldFor(q: MangaQuery | undefined): Held { const s = now(); if (!q) return s.held; let h = holds.get(q); if (h?.sig !== s.sig) holds.set(q, (h = { sig: s.sig, held: withLeftOut(q, s.out) })); return h!.held; }
const base = (l: string): string => l.split('-')[0];
const SAID = HOMES.filter((t) => ['manga', 'manhwa', 'manhua', 'comic'].includes(t));
function typesOf(w: Rated): Set<TypeId> {
  if (w.format === 'novel') return new Set(); if (w.origin) { const t = typeOfLang(w.origin); return new Set(t ? [t] : []); }
  const words = (w.genres ?? []).flatMap((g) => [...(wordsOf(g) ?? [])]); return new Set(SAID.filter((t) => words.includes(`type:${t}`)));
}
function isLeftOut(w: Rated, h: Held): boolean {
  if (h.types.length) { const t = typesOf(w); if (h.types.some((x) => t.has(x))) return true; }
  if (h.langs.length && w.origin && h.langs.some((l) => base(l) === base(w.origin!))) return true;
  if (h.tags.length) { const has = new Set([...tagIds(w.tags), ...tagIds(w.genres), ...(w.format === 'novel' ? ['novel'] : w.format === 'oneshot' ? ['oneshot'] : []), ...(w.doujinshi ? ['doujinshi'] : []), ...(w.longStrip ? ['long-strip'] : [])]); if (h.tags.some((x) => has.has(x))) return true; }
  if (h.people?.length) { const by = w as { authors?: readonly string[]; authorsAlt?: readonly string[] }; if (by.authors?.length && sameAuthors(h.people, [...by.authors, ...(by.authorsAlt ?? [])]) === 'same') return true; }
  return !!h.sources.length && !!w.sourceRefs?.length && !w.ids?.al && !w.ids?.md?.length && !w.ids?.mb && w.sourceRefs.every((r) => h.sources.includes(r.sourceId));
}
export function mayShow(w: Asked, place: Place, asked?: MangaQuery): boolean {
  if (isNever(w) || (!adultOn() && isAdult(w))) return false;
  return place === 'library' || !!w.mine || !isLeftOut(w, heldFor(asked));
}
export const isNever = (w: Asked): boolean => barred(allWords(w));
export const visible = <T>(list: readonly T[], place: Place, work: (x: T) => Asked, asked?: MangaQuery): T[] => list.filter((x) => mayShow(work(x), place, asked));
export function trimmed<W extends Pick<Work, 'sourceRefs'> & Pick<Partial<Work>, 'cover' | 'ids'> & About>(w: W, no: readonly string[] = []): W {
  const bare = (r: SourceRef): boolean => !!r.adult && ((!adultOn() && markOf(w) !== 'plain') || !!youngIn(w)), drop = (r: SourceRef): boolean => bare(r) || no.includes(r.sourceId); if (!w.sourceRefs.some(drop)) return w; const next = { ...w, sourceRefs: w.sourceRefs.filter((r) => !drop(r)) };
  if (w.cover && w.sourceRefs.some(bare) && !keysOf({ key: '', ids: w.ids ?? {}, sourceRefs: [] }).includes(named(w.cover) ?? '-')) delete next.cover; return next;
}
export function shown<W extends Work & { mine?: boolean }>(works: readonly W[], place: Place = 'browse', asked?: MangaQuery): W[] {
  const out: W[] = []; let mine: ReadonlySet<string> | null = null;
  for (const w of works) {
    const added = place === 'library' || (w.mine ?? (place !== 'browse' ? false : (mine ??= own.keys()).size > 0 && keysOf(w).some((k) => mine!.has(k))));
    if (!mayShow(added ? { ...w, mine: true } : w, place, asked)) continue;
    out.push(trimmed(w, added ? [] : heldFor(asked).sources));
  }
  return out;
}
export const relationsShown = (w: Pick<Work, 'relations'>): WorkRelation[] => visible(w.relations ?? [], 'browse', (r) => ({ ...r, doujinshi: r.relation === 'doujinshi' })).map((r) => (r.cover && coverOf(r, 'browse') !== 'show' ? { ...r, cover: undefined } : r));
export const pairsShown = (maybe: readonly Maybe[], here: readonly Work[]): Maybe[] => { const is = new Set(here.map((w) => w.key)); return maybe.filter((m) => is.has(m.a) && is.has(m.b)); };
export const asksShown = (ask: readonly Wanted[], here: readonly Work[]): Wanted[] => { const is = new Set(here.map((w) => w.key)); return ask.map((a) => ({ ...a, for: a.for.filter((k) => is.has(k)) })).filter((a) => a.for.length); };
export function coverOf(w: Asked, place: Place): 'show' | 'blur' | 'none' {
  if (!mayShow({ ...w, mine: true }, place)) return 'none'; if (adultOn() || forWhom(w) !== 'unsure') return 'show'; if (place === 'notify' || place === 'widget') return 'none';
  askFirst(w); return 'blur';
}
export function carried(w: Work, was: Work | undefined): Work {
  if (!was) return w; const on = adultOn(), sure = on && !!w.rating;
  const refs = on ? [] : was.sourceRefs.filter((r) => r.adult && !w.sourceRefs.some((x) => x.sourceId === r.sourceId && x.url === r.url)); const young = sure ? w.young : olderOf(w.young, was.young);
  return { ...w, ...(refs.length ? { sourceRefs: [...w.sourceRefs, ...refs] } : {}), ...(!sure && saysAdult(was) && !saysAdult(w) ? { adult: true, adultFrom: was.adultFrom, rating: ratingOf(was) ?? w.rating } : {}), ...(young ? { young } : {}) };
}
export function stampOf(card: About): Stamp {
  const w = allWords(card), open = forWhom(card) === 'unsure', rating = open ? undefined : ratingOf(w), young = youngIn(w); const s: Stamp = { adult: saysAdult(w) || undefined, rating, young, tags: w.tags?.length ? w.tags : undefined, origin: w.origin, format: w.format, longStrip: w.longStrip || undefined, doujinshi: w.doujinshi || undefined, mixed: open || undefined };
  for (const k of Object.keys(s) as (keyof Stamp)[]) if (s[k] === undefined) delete s[k]; return s;
}

export function sourcesAllowed(list: readonly EngineSource[], place: Place = 'library', asked?: MangaQuery): EngineSource[] {
  const s = now(), no = place === 'browse' ? heldFor(asked).sources : [], text = !!asked && saysChild(asked.text, true);
  return list.filter((x) => (x.warning !== 'adult' || (s.adult && !text)) && !no.includes(x.id));
}
export function sourcesFor(w: Asked, list: readonly EngineSource[]): EngineSource[] {
  const ok = sourcesAllowed(list); if (ok.length === list.length || markOf(w) !== 'plain') return ok; const own = new Set((w.sourceRefs ?? []).map((r) => r.sourceId)); return list.filter((s) => ok.includes(s) || own.has(s.id));
}
export function asAsked(m: Pick<EngineManga, 'sourceId' | 'url' | 'title' | 'genres' | 'altTitles' | 'rating' | 'origin' | 'reading'>, src: Pick<EngineSource, 'warning'>): Asked {
  const rating = sourceRating(m, src.warning), mixed = src.warning === 'mixed' && !rating, origin = m.origin ? langTag(m.origin) : undefined;
  return { sourceRefs: [{ sourceId: m.sourceId, url: m.url, title: m.title, edition: 'main', linkedBy: 'title', ...(mixed ? { mixed } : {}) }], title: m.title, titles: (m.altTitles ?? []).map((text) => ({ text })), genres: m.genres, adult: src.warning === 'adult' || forAdults(rating), mixed, ...(rating ? { rating } : {}), ...(origin && origin !== UNKNOWN ? { origin } : {}), ...(m.reading === 'strip' ? { longStrip: true } : {}) };
}
export function entrySays(w: Asked, m: EngineManga, src: Pick<EngineSource, 'warning'>): '' | 'entry' | 'work' {
  const all = allWords(w); if (!isNever(asAsked(m, src)) && !never({ ...all, titles: [...(all.titles ?? []), ...[m.title, ...(m.altTitles ?? [])].map((text) => ({ text }))], genres: [...(all.genres ?? []), ...(m.genres ?? [])] })) return '';
  if (!saysAdult(all) && forWhom(w) !== 'unsure') return 'entry'; bar(all); return 'work';
}
export const itemsShown = (items: readonly EngineManga[], src: Pick<EngineSource, 'warning'>, asked?: MangaQuery): EngineManga[] => visible(items, 'browse', (m) => asAsked(m, src), asked);

const blunt = (w: string): boolean => (wordsOf(w) ?? []).includes('sexual-violence') && !(NAMES.get('sexual-violence') ?? []).some((n) => wordKey(n) === wordKey(w));
const wordHere = (w: string): boolean => !isChildWord(w) && (adultOn() || !(blunt(w) || forAdults(ratingOfWords([w])) || (wordsOf(w) ?? []).some((id) => { const x = tagById(id); return x && !mayName(x, false); })));
export const wordsShown = (words: readonly string[] | undefined): string[] => (words ?? []).filter(wordHere);
export function fieldsShown(all: readonly EngineField[]): { fields: EngineField[]; whole: (edited: readonly EngineField[]) => EngineField[] } {
  type Part = { shown: EngineField | null; back: (e: EngineField) => EngineField };
  const part = (f: EngineField): Part => {
    const same: Part = { shown: f, back: (e) => e };
    if (f.kind === 'group') { const g = fieldsShown(f.fields); return g.fields.some((x) => x.kind !== 'header' && x.kind !== 'separator') || !f.fields.length ? { shown: { ...f, fields: g.fields }, back: (e) => ({ ...f, fields: g.whole(e.kind === 'group' ? e.fields : []) }) } : { shown: null, back: () => ({ ...f, fields: g.whole([]) }) }; }
    if (f.kind === 'select' || f.kind === 'sort') {
      if (!wordHere(f.name)) return { shown: null, back: () => f }; const keep = f.values.map((v, i) => (wordHere(v) ? i : -1)).filter((i) => i >= 0); if (keep.length === f.values.length) return same;
      if (!keep.length) return { shown: null, back: () => f }; const values = keep.map((i) => f.values[i]);
      if (f.kind === 'select') return { shown: { ...f, values, state: Math.max(0, keep.indexOf(f.state)) }, back: (e) => ({ ...f, state: e.kind === 'select' ? keep[e.state] ?? keep[0] : keep[0] }) };
      const i = f.state ? keep.indexOf(f.state.index) : -1; return { shown: { ...f, values, state: f.state && i >= 0 ? { ...f.state, index: i } : null }, back: (e) => ({ ...f, state: e.kind === 'sort' && e.state ? { ...e.state, index: keep[e.state.index] ?? keep[0] } : null }) };
    }
    if (f.kind === 'text') return { shown: f, back: (e) => (e.kind === 'text' && saysChild(e.state) ? { ...e, state: '' } : e) };
    if (f.kind === 'tri') return wordHere(f.name) ? same : { shown: null, back: () => ({ ...f, state: isChildWord(f.name) ? 2 : 0 }) };
    if (f.kind === 'check') return wordHere(f.name) ? same : { shown: null, back: () => ({ ...f, state: false }) };
    return wordHere(f.name) ? same : { shown: null, back: () => f };
  };
  const parts = all.map(part); const fields = parts.flatMap((p) => (p.shown ? [p.shown] : []));
  return { fields, whole: (edited) => { let i = 0; return parts.map((p, n) => (p.shown ? p.back(edited[i++] ?? p.shown) : p.back(all[n]))); } };
}

export const ratingsNow = (): Rating[] => RATINGS.filter((r) => adultOn() || !forAdults(r));
export const tagsNow = (): readonly Tag[] => listedTags(adultOn());
export function choicesNow(sources: readonly EngineSource[]): { ratings: Rating[]; tags: readonly Tag[]; types: readonly TypeId[]; leaveOut: readonly LeftOutType[]; sources: EngineSource[]; usual: string[] } {
  return { ratings: ratingsNow(), tags: tagsNow(), types: TYPES, leaveOut: LEFT_OUT_TYPES, sources: sourcesAllowed(sources), usual: usualTags(adultOn()) };
}
export const ratingsChosen = (): Rating[] => { const here = ratingsNow(), l = mangaPrefs().ratings.filter((r) => here.includes(r)); return adultOn() && l.length < here.length ? l : []; };
export const rememberRatings = (r: readonly Rating[]): void => { if (adultOn()) setMangaPrefs({ ratings: RATINGS.filter((x) => r.includes(x)) }); };

export function queryNow(q0: MangaQuery): Held | null {
  const s = now(), asked = clean(q0); if (!s.adult && needsAdult(asked)) return null; const q = s.adult ? asked : mild(asked);
  const ratings = q.ratings.length ? q.ratings.filter((r) => s.adult || !forAdults(r)) : ratingsNow().filter((r) => !forAdults(r) || !saysChild(q.text, true));
  const h = withLeftOut(q, { ...s.out, tags: ratings.some(forAdults) ? [...new Set([...s.out.tags, 'loli', 'shota'])] : s.out.tags });
  return { ...h, query: { ...h.query, ratings }, tags: h.tags.filter((x) => tagById(x)?.young !== 'never' || s.out.tags.includes(x)) };
}

export const alwaysOut = (): LeftOut => now().out;
export function setAlwaysOut(to: Partial<LeftOut>): void {
  if (to.types) setMangaPrefs({ doujinshi: !to.types.includes('doujinshi') });
  setLeftOut(to.types ? { ...to, types: to.types.filter((t) => t !== 'doujinshi') } : to);
}
export const groupOut = (groups: readonly string[], w: { mine?: boolean }): boolean => { if (w.mine || !groups.length) return false; const no = now().out.groups.map((g) => g.toLowerCase()); return groups.every((g) => no.includes(g.toLowerCase())); };

export const recentNow = (): MangaQuery[] => recentSearches(adultOn());
export const savedNow = (): SavedSearch[] => savedSearches(adultOn());
export const searchRun = (q: MangaQuery, adult = adultOn()): void => { if (!isPrivate()) rememberSearch(q, adult && adultOn()); };
export const searchBrought = (q: MangaQuery, adult: boolean): void => { if (adultOn()) markSearch(q, adult); };
export const searchSave = (name: string, q: MangaQuery, row = false, adult = adultOn()): string => saveSearch(name, q, row, adult && adultOn());
export function savedDrop(id: string): () => void { const was = savedSearches(true).find((x) => x.id === id), adult = !savedSearches(false).some((x) => x.id === id); removeSaved(id); return () => { if (was) saveSearch(was.name, was.query, was.row, adult); }; }
export function recentForget(): () => void { const was = recentSearches(true), plain = new Set(recentSearches(false).map(toLink)); forgetSearch(); return () => { for (const x of [...was].reverse()) rememberSearch(x, !plain.has(toLink(x))); }; }

export function jobsShown(jobs: readonly DownloadJob[]): { jobs: DownloadJob[]; running: number } {
  const here = visible(jobs, 'library', (j) => ({ ...(j.rated ?? { adult: true }), key: j.workKey, title: j.workTitle })), is = new Set(here);
  return { jobs: here, running: jobs.filter((j) => !is.has(j) && j.stage === 'downloading' && !j.pause && !j.error).length };
}
