// The one place that decides what of the Manga section may be seen. Every list asks here before it draws, counts, fetches or
// tells anything (tests/mangapolicy.cjs knows every giver of works and fails when a new one does not):
//   · works for adults are not there at all while the switch is off — not locked, not counted, not hinted at. Nothing is
//     deleted: what is in the library comes back with the switch. A profile under parental controls has no switch;
//   · a work for adults that names characters who are children is never there, whatever is switched on (rated.ts never);
//   · whether a work is for adults is everybody's word on it (rating.ts): its own, a catalogue's, another copy's, the reader's;
//   · what the reader always leaves out (manhwa, a tag, a source…) is not brought up by browsing. It never touches a work
//     they added, and asking for the very thing in one search brings it back for that search.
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
/** Whether it is for adults, by anything known of it. */
export const isAdult = (w: About): boolean => forWhom(w) === 'adult';
/** `browse`: Discover, Search, a source's list, related works, a person's works. `library`: what the reader added, read or
 *  downloaded (Updates, History, «continue», the queue). `notify`, `widget`: outside the app. */
export type Place = 'browse' | 'library' | 'notify' | 'widget';
/** `mine`: the reader added it. */
export type Asked = About & { mine?: boolean };

/* ---------- how it stands now ---------- */
interface Now { sig: string; adult: boolean; locked: boolean; out: LeftOut; held: Held }
const raw = (k: string): string => localStorage.getItem(k) ?? '';
let at: Now | null = null; let from = ''; let held: Now | null = null;
/** A list of thousands of works looked at in one go: how things stand is read from the storage once for all of them. */
export function inOneGo<T>(f: () => T): T { if (held) return f(); held = now(); try { return handHeld(f); } finally { held = null; } }
function now(): Now {
  if (held) return held;
  let id = 'p1', text = ''; try { id = activeId(); text = [id, raw(PARENTAL_KEY), raw(keyFor('kt.manga.prefs', id)), raw(keyFor('kt.manga.leftOut', id))].join('\n'); } catch { /* no storage: as it is by default */ }
  if (at && text === from) return at;
  // (The rule itself, not whether the parent's PIN was typed in this run: a place opened for a child opens nothing else.)
  const locked = !!ruleOf(id), p = mangaPrefs(), adult = p.adult && !locked, l = leftOut();
  const out: LeftOut = { ...l, types: LEFT_OUT_TYPES.filter((t) => l.types.includes(t) || (t === 'doujinshi' && !p.doujinshi)) };
  from = text; return (at = { sig: JSON.stringify([id, adult, locked, out]), adult, locked, out, held: withLeftOut(emptyQuery(), out) });
}

/* ---------- the switch ---------- */
export const adultOn = (): boolean => now().adult;
/** False under parental controls: the switch is not drawn at all, nor anything that says there is one. */
export const hasSwitch = (): boolean => !now().locked;
/** Answers how it stands afterwards. */
export function setAdult(on: boolean): boolean { if (hasSwitch()) setMangaPrefs({ adult: on }); return adultOn(); }

const heard = new Set<() => void>(); let last = '', listening = false;
const changed = (): void => { const s = now().sig; if (s === last) return; last = s; for (const f of [...heard]) f(); };
/** Told when what may be seen has changed — the switch, a lasting choice, parental controls, another window — and only
 *  then: draw again, and take back what stands outside the app (a notification, a widget). */
export function onPolicyChange(f: () => void): () => void {
  if (!heard.size) last = now().sig;
  if (!listening) { listening = true; onLeftOutChange(changed); if (typeof window !== 'undefined') for (const e of ['kt-manga-prefs', 'kt-parental', 'storage']) window.addEventListener(e, changed); }
  heard.add(f); return () => { heard.delete(f); };
}
/** Other sources' words («Yetişkin», «Для взрослых») are known once this is done: waited for before the first list. */
export const ready = (): Promise<void> => Promise.all([loadAliases().then(readAgain), copiesReady()]).then(() => undefined);

/* ---------- a work ---------- */
/** The keys of the works the reader added (library.ts tells them: it asks here itself, so it cannot be asked from here). */
export const own: { keys: () => ReadonlySet<string> } = { keys: () => new Set() };
const holds = new WeakMap<MangaQuery, { sig: string; held: Held }>();
function heldFor(q: MangaQuery | undefined): Held { const s = now(); if (!q) return s.held; let h = holds.get(q); if (h?.sig !== s.sig) holds.set(q, (h = { sig: s.sig, held: withLeftOut(q, s.out) })); return h!.held; }
const base = (l: string): string => l.split('-')[0];
const SAID = HOMES.filter((t) => ['manga', 'manhwa', 'manhua', 'comic'].includes(t));
function typesOf(w: Rated): Set<TypeId> {
  if (w.format === 'novel') return new Set(); if (w.origin) { const t = typeOfLang(w.origin); return new Set(t ? [t] : []); }
  // (Nobody says where it is from: a source's own word for it. «Thai» among the words of one is the language it is read in.)
  const words = (w.genres ?? []).flatMap((g) => [...(wordsOf(g) ?? [])]); return new Set(SAID.filter((t) => words.includes(`type:${t}`)));
}
function isLeftOut(w: Rated, h: Held): boolean {
  if (h.types.length) { const t = typesOf(w); if (h.types.some((x) => t.has(x))) return true; }
  if (h.langs.length && w.origin && h.langs.some((l) => base(l) === base(w.origin!))) return true;
  if (h.tags.length) { const has = new Set([...tagIds(w.tags), ...tagIds(w.genres), ...(w.format === 'novel' ? ['novel'] : w.format === 'oneshot' ? ['oneshot'] : []), ...(w.doujinshi ? ['doujinshi'] : []), ...(w.longStrip ? ['long-strip'] : [])]); if (h.tags.some((x) => has.has(x))) return true; }
  if (h.people?.length) { const by = w as { authors?: readonly string[]; authorsAlt?: readonly string[] }; if (by.authors?.length && sameAuthors(h.people, [...by.authors, ...(by.authorsAlt ?? [])]) === 'same') return true; }
  // (Only a source that is left out has it, and no catalogue knows it.)
  return !!h.sources.length && !!w.sourceRefs?.length && !w.ids?.al && !w.ids?.md?.length && !w.ids?.mb && w.sourceRefs.every((r) => h.sources.includes(r.sourceId));
}
/** Whether a work may be there at all. `asked`: the search it answers, which may lift what is always left out. */
export function mayShow(w: Asked, place: Place, asked?: MangaQuery): boolean {
  if (isNever(w) || (!adultOn() && isAdult(w))) return false;
  return place === 'library' || !!w.mine || !isLeftOut(w, heldFor(asked));
}
/** Never shown, asked for or kept, by anybody's word on it. */
export const isNever = (w: Asked): boolean => barred(allWords(w));
/** Of anything that names a work (rows of the history, updates, items of a list), those whose work may be there. */
export const visible = <T>(list: readonly T[], place: Place, work: (x: T) => Asked, asked?: MangaQuery): T[] => list.filter((x) => mayShow(work(x), place, asked));
/** A work that may be there, without the entries of sources that may not (`no`: also without these). */
export function trimmed<W extends Pick<Work, 'sourceRefs'> & Pick<Partial<Work>, 'cover' | 'ids'> & About>(w: W, no: readonly string[] = []): W {
  // (One the reader himself set to «not for adults» keeps them: it may have no other.)
  const bare = (r: SourceRef): boolean => !!r.adult && ((!adultOn() && markOf(w) !== 'plain') || !!youngIn(w)), drop = (r: SourceRef): boolean => bare(r) || no.includes(r.sourceId); if (!w.sourceRefs.some(drop)) return w; const next = { ...w, sourceRefs: w.sourceRefs.filter((r) => !drop(r)) };
  // (The address of its cover may be from one of those: it stays only where it tells itself that it is of a catalogue that knows the work.)
  if (w.cover && w.sourceRefs.some(bare) && !keysOf({ key: '', ids: w.ids ?? {}, sourceRefs: [] }).includes(named(w.cover) ?? '-')) delete next.cover; return next;
}
/** The works of a list, as they may be shown: also without the entries of sources that may not be. (`mine` said, true or
 *  not: the library is not looked at for it.) */
export function shown<W extends Work & { mine?: boolean }>(works: readonly W[], place: Place = 'browse', asked?: MangaQuery): W[] {
  const out: W[] = []; let mine: ReadonlySet<string> | null = null;
  for (const w of works) {
    const added = place === 'library' || (w.mine ?? (place !== 'browse' ? false : (mine ??= own.keys()).size > 0 && keysOf(w).some((k) => mine!.has(k))));
    if (!mayShow(added ? { ...w, mine: true } : w, place, asked)) continue;
    out.push(trimmed(w, added ? [] : heldFor(asked).sources));
  }
  return out;
}
/** What a work is tied to (its page names them): known only by a name, a cover and what the catalogue says of its age. A
 *  cover that may not be drawn as it is, is not there. */
export const relationsShown = (w: Pick<Work, 'relations'>): WorkRelation[] => visible(w.relations ?? [], 'browse', (r) => ({ ...r, doujinshi: r.relation === 'doujinshi' })).map((r) => (r.cover && coverOf(r, 'browse') !== 'show' ? { ...r, cover: undefined } : r));
/** Pairs that may be one work (works.ts Maybe), of which both are there: `here` is what shown() gave. */
export const pairsShown = (maybe: readonly Maybe[], here: readonly Work[]): Maybe[] => { const is = new Set(here.map((w) => w.key)); return maybe.filter((m) => is.has(m.a) && is.has(m.b)); };
/** What is still to be asked of a catalogue (works.ts WorksOut.ask): for works that are there. */
export const asksShown = (ask: readonly Wanted[], here: readonly Work[]): Wanted[] => { const is = new Set(here.map((w) => w.key)); return ask.map((a) => ({ ...a, for: a.for.filter((k) => is.has(k)) })).filter((a) => a.for.length); };
/** A work's cover: as it is; blurred, while nobody has said that it is not for adults; or none, where nothing can be
 *  blurred (outside the app). */
export function coverOf(w: Asked, place: Place): 'show' | 'blur' | 'none' {
  if (!mayShow({ ...w, mine: true }, place)) return 'none'; if (adultOn() || forWhom(w) !== 'unsure') return 'show'; if (place === 'notify' || place === 'widget') return 'none';
  askFirst(w); return 'blur';
}
/** A work about to be written over what is kept of it (`was`). A card drawn while things for adults are hidden lacks those
 *  sources' entries, and one made of fewer answers may not know that it is for adults: neither may be lost by it. (With the
 *  switch on, a card that has a rating is believed.) */
export function carried(w: Work, was: Work | undefined): Work {
  if (!was) return w; const on = adultOn(), sure = on && !!w.rating;
  const refs = on ? [] : was.sourceRefs.filter((r) => r.adult && !w.sourceRefs.some((x) => x.sourceId === r.sourceId && x.url === r.url)); const young = sure ? w.young : olderOf(w.young, was.young);
  return { ...w, ...(refs.length ? { sourceRefs: [...w.sourceRefs, ...refs] } : {}), ...(!sure && saysAdult(was) && !saysAdult(w) ? { adult: true, adultFrom: was.adultFrom, rating: ratingOf(was) ?? w.rating } : {}), ...(young ? { young } : {}) };
}
/** What is kept beside a name of the work, so that it can be asked about later without the work. */
export function stampOf(card: About): Stamp {
  const w = allWords(card), open = forWhom(card) === 'unsure', rating = open ? undefined : ratingOf(w), young = youngIn(w); const s: Stamp = { adult: saysAdult(w) || undefined, rating, young, tags: w.tags?.length ? w.tags : undefined, origin: w.origin, format: w.format, longStrip: w.longStrip || undefined, doujinshi: w.doujinshi || undefined, mixed: open || undefined };
  for (const k of Object.keys(s) as (keyof Stamp)[]) if (s[k] === undefined) delete s[k]; return s;
}

/* ---------- sources, and what they list ---------- */
/** The sources that are there. For `browse` also without those always left out, unless the search asks for them; and one
 *  for adults is not asked for words that name children. */
export function sourcesAllowed(list: readonly EngineSource[], place: Place = 'library', asked?: MangaQuery): EngineSource[] {
  const s = now(), no = place === 'browse' ? heldFor(asked).sources : [], text = !!asked && saysChild(asked.text, true);
  return list.filter((x) => (x.warning !== 'adult' || (s.adult && !text)) && !no.includes(x.id));
}
/** Those that may be asked for this work's chapters: also its own, though for adults, when the reader has set the work to
 *  «not for adults» (it is shown, so it can be read). */
export function sourcesFor(w: Asked, list: readonly EngineSource[]): EngineSource[] {
  const ok = sourcesAllowed(list); if (ok.length === list.length || markOf(w) !== 'plain') return ok; const own = new Set((w.sourceRefs ?? []).map((r) => r.sourceId)); return list.filter((s) => ok.includes(s) || own.has(s.id));
}
/** An entry as a source lists it (a name, sometimes its genres), before it is a work. */
export function asAsked(m: Pick<EngineManga, 'sourceId' | 'url' | 'title' | 'genres' | 'altTitles' | 'rating' | 'origin' | 'reading'>, src: Pick<EngineSource, 'warning'>): Asked {
  const rating = sourceRating(m, src.warning), mixed = src.warning === 'mixed' && !rating, origin = m.origin ? langTag(m.origin) : undefined;
  return { sourceRefs: [{ sourceId: m.sourceId, url: m.url, title: m.title, edition: 'main', linkedBy: 'title', ...(mixed ? { mixed } : {}) }], title: m.title, titles: (m.altTitles ?? []).map((text) => ({ text })), genres: m.genres, adult: src.warning === 'adult' || forAdults(rating), mixed, ...(rating ? { rating } : {}), ...(origin && origin !== UNKNOWN ? { origin } : {}), ...(m.reading === 'strip' ? { longStrip: true } : {}) };
}
/** An extension's entry that is proven to be this work: its names are names of the work. '': nothing in them; 'entry': that
 *  one stays out, the work is for everybody; 'work': the work itself is never shown, and that is remembered. */
export function entrySays(w: Asked, m: EngineManga, src: Pick<EngineSource, 'warning'>): '' | 'entry' | 'work' {
  const all = allWords(w); if (!isNever(asAsked(m, src)) && !never({ ...all, titles: [...(all.titles ?? []), ...[m.title, ...(m.altTitles ?? [])].map((text) => ({ text }))], genres: [...(all.genres ?? []), ...(m.genres ?? [])] })) return '';
  if (!saysAdult(all) && forWhom(w) !== 'unsure') return 'entry'; bar(all); return 'work';
}
export const itemsShown = (items: readonly EngineManga[], src: Pick<EngineSource, 'warning'>, asked?: MangaQuery): EngineManga[] => visible(items, 'browse', (m) => asAsked(m, src), asked);

/** (AniList has it among its 18+ tags, MangaDex shows it to everybody under a neutral name: only that name is drawn then.) */
const blunt = (w: string): boolean => (wordsOf(w) ?? []).includes('sexual-violence') && !(NAMES.get('sexual-violence') ?? []).some((n) => wordKey(n) === wordKey(w));
/** Whether a source's or a tag's word may stand in a list to choose from. */
const wordHere = (w: string): boolean => !isChildWord(w) && (adultOn() || !(blunt(w) || forAdults(ratingOfWords([w])) || (wordsOf(w) ?? []).some((id) => { const x = tagById(id); return x && !mayName(x, false); })));
/** A work's genres and tags as chips: without those for adults while they are switched off, and never one that names children
 *  (a chip starts a search). */
export const wordsShown = (words: readonly string[] | undefined): string[] => (words ?? []).filter(wordHere);
/** A source's own filters as they may be drawn. `whole` turns what was chosen back into what the source expects — its lists
 *  as long as they were —, with what names children left out wherever the source can say so. */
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

/* ---------- what there is to choose from ---------- */
export const ratingsNow = (): Rating[] => RATINGS.filter((r) => adultOn() || !forAdults(r));
export const tagsNow = (): readonly Tag[] => listedTags(adultOn());
/** Everything the filter panel may list. */
export function choicesNow(sources: readonly EngineSource[]): { ratings: Rating[]; tags: readonly Tag[]; types: readonly TypeId[]; leaveOut: readonly LeftOutType[]; sources: EngineSource[]; /** Shown first. */ usual: string[] } {
  return { ratings: ratingsNow(), tags: tagsNow(), types: TYPES, leaveOut: LEFT_OUT_TYPES, sources: sourcesAllowed(sources), usual: usualTags(adultOn()) };
}
/** The ratings a new search starts with: those chosen last, of the ones there are ([]: all of them). */
export const ratingsChosen = (): Rating[] => { const here = ratingsNow(), l = mangaPrefs().ratings.filter((r) => here.includes(r)); return adultOn() && l.length < here.length ? l : []; };
export const rememberRatings = (r: readonly Rating[]): void => { if (adultOn()) setMangaPrefs({ ratings: RATINGS.filter((x) => r.includes(x)) }); };

/** A query as it may be asked now: only the ratings there are, what is always left out in it (see query.ts Held), and —
 *  where works for adults may answer — what names children left out. Null: it asks for what is not there; nothing is
 *  sent, and the screen says that nothing was found, as for any other search. */
export function queryNow(q0: MangaQuery): Held | null {
  const s = now(), asked = clean(q0); if (!s.adult && needsAdult(asked)) return null; const q = s.adult ? asked : mild(asked);
  // (Words that name children are asked of ordinary works only; asked of works for adults, clean() has taken them out.)
  const ratings = q.ratings.length ? q.ratings.filter((r) => s.adult || !forAdults(r)) : ratingsNow().filter((r) => !forAdults(r) || !saysChild(q.text, true));
  const h = withLeftOut(q, { ...s.out, tags: ratings.some(forAdults) ? [...new Set([...s.out.tags, 'loli', 'shota'])] : s.out.tags });
  // (Only for whoever is asked: an ordinary work that somebody tagged so is not thrown out of the answers for it.)
  return { ...h, query: { ...h.query, ratings }, tags: h.tags.filter((x) => tagById(x)?.young !== 'never' || s.out.tags.includes(x)) };
}

/* ---------- always left out ---------- */
export const alwaysOut = (): LeftOut => now().out;
/** (Fans' own works are left out until the reader says otherwise, so that one stands in the settings: prefs.ts.) */
export function setAlwaysOut(to: Partial<LeftOut>): void {
  if (to.types) setMangaPrefs({ doujinshi: !to.types.includes('doujinshi') });
  setLeftOut(to.types ? { ...to, types: to.types.filter((t) => t !== 'doujinshi') } : to);
}
/** Whether a translators' group is left out of a work's releases (never on a work the reader added). */
export const groupOut = (groups: readonly string[], w: { mine?: boolean }): boolean => { if (w.mine || !groups.length) return false; const no = now().out.groups.map((g) => g.toLowerCase()); return groups.every((g) => no.includes(g.toLowerCase())); };

/* ---------- searches kept ---------- */
export const recentNow = (): MangaQuery[] => recentSearches(adultOn());
export const savedNow = (): SavedSearch[] => savedSearches(adultOn());
/** A search that was run. `adult`: whether it brought works for adults, so that its words are not there either while they
 *  are switched off; not said: it is taken to have, if it could. Nothing of it is kept while he reads in private: neither
 *  the search nor the tags and names in it. (One he saves by hand is.) */
export const searchRun = (q: MangaQuery, adult = adultOn()): void => { if (!isPrivate()) rememberSearch(q, adult && adultOn()); };
/** What that search brought, once it is known. (Only while works for adults are shown: else nobody can tell.) */
export const searchBrought = (q: MangaQuery, adult: boolean): void => { if (adultOn()) markSearch(q, adult); };
export const searchSave = (name: string, q: MangaQuery, row = false, adult = adultOn()): string => saveSearch(name, q, row, adult && adultOn());
/** Taken away; what is given back puts it there again as it was kept (for adults or not). */
export function savedDrop(id: string): () => void { const was = savedSearches(true).find((x) => x.id === id), adult = !savedSearches(false).some((x) => x.id === id); removeSaved(id); return () => { if (was) saveSearch(was.name, was.query, was.row, adult); }; }
export function recentForget(): () => void { const was = recentSearches(true), plain = new Set(recentSearches(false).map(toLink)); forgetSearch(); return () => { for (const x of [...was].reverse()) rememberSearch(x, !plain.has(toLink(x))); }; }

/* ---------- the download queue ---------- */
/** The jobs that may be listed, and how many run on without a name: the one place that says so («1 hidden»), since they use
 *  the network. Those that wait or are done are not spoken of. (One without a stamp says nothing of itself: it is named only
 *  while everything is.) */
export function jobsShown(jobs: readonly DownloadJob[]): { jobs: DownloadJob[]; running: number } {
  const here = visible(jobs, 'library', (j) => ({ ...(j.rated ?? { adult: true }), key: j.workKey, title: j.workTitle })), is = new Set(here);
  return { jobs: here, running: jobs.filter((j) => !is.has(j) && j.stage === 'downloading' && !j.pause && !j.error).length };
}
