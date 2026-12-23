// The databases that are asked about one opened work, and only for what the catalogues left open: the magazine and the
// house (MangaUpdates, then Kitsu), names in his languages and the makers' own letters (Wikidata), the volumes with their
// days and covers and a synopsis in Chinese, Japanese or Korean (Bangumi), the volumes of older Japanese works (the Media
// Arts Database). Each answers as one more voice of the same work (facts.ts, `tie`), or not at all: the page is drawn
// without them, any of them may fail or be switched off, and none is asked about a work that may not be shown.
import type { Net } from '../anilist';
import { db } from '../db';
import type { Strings } from '../i18n/en';
import { BANGUMI } from './bangumi';
import { ktById, ktFacts } from './kitsu';
import { langMatch, langTag } from './lang';
import { MEDIA_ARTS } from './mediaarts';
import { homeMakers, knownOf, tieOf, type Alone, type Known, type Lack, type MoreCover } from './moreTie';
import { muById, muFacts, muNumber } from './mangaupdates';
import type { Lesson } from './nameBook';
import { mayShow } from './policy';
import { dataOn, readingLangs } from './prefs';
import type { Lang, Work, WorkFacts } from './types';
import { wdFacts, wdOf, type WdItem } from './wikidata';

/** Those that each stand in a file of their own, asked one after the other, last. To take one out: its line here, its file,
 *  and its line in views/licences.ts (and in NOTICE.md); nothing else names it. */
const ALONE: readonly Alone[] = [
  BANGUMI,
  MEDIA_ARTS,
];
/** In the order they stand in the settings. */
export const DATABASES: readonly { id: string; name: string; does: keyof Strings }[] = [{ id: 'mu', name: 'MangaUpdates', does: 'mgsDataMu' }, { id: 'kt', name: 'Kitsu', does: 'mgsDataKt' }, { id: 'wd', name: 'Wikidata', does: 'mgsDataWd' }, ...ALONE];
const SIDE = new Set<string>(DATABASES.map((d) => d.id));

/** (Fans' own works and what comes from elsewhere is in none of them.) */
const EAST = /^(?:ja|ko|zh)/; const comic = (w: Work): boolean => w.format !== 'novel' && !!w.origin && EAST.test(w.origin);
export function lacking(k: Known, langs: readonly Lang[] = readingLangs()): Lack {
  const { w } = k, read = langs.map(langTag).filter((l) => langMatch(l, 'en') === 0);
  return {
    magazine: !w.magazines?.length, house: !w.publishers?.length, days: comic(w) && w.format !== 'oneshot' && !w.books?.some((b) => b.day), maker: comic(w) && !homeMakers(k).length,
    names: read.filter((l) => !w.titles.some((t) => [t.lang, ...(t.also ?? [])].some((x) => !!x && !/-Latn$/.test(x) && langMatch(x, l) > 0))), story: read.filter((l) => EAST.test(l) && !w.synopses.some((s) => langMatch(s.lang, l) > 0)),
  };
}
export const mayAsk = (w: Work): boolean => !w.doujinshi && mayShow({ ...w, mine: true }, 'library');

/* ---------- what was known of a work when it was opened, for its row of covers ---------- */
const met = new Map<string, Known>(); const meet = (k: Known): void => { for (const t of tieOf(k.w)) { met.delete(t); met.set(t, k); } if (met.size > 300) for (const t of [...met.keys()].slice(0, 100)) met.delete(t); };
/** (A cover page opened from elsewhere: what AniList said of the work the last time is still there.) */
async function knownNow(w: Work): Promise<Known> { for (const t of tieOf(w)) { const k = met.get(t); if (k) return k; } const f = w.ids.al ? await db.getMeta<{ v?: WorkFacts | null }>(`mg:al:full:${w.ids.al}`).catch(() => undefined) : undefined; return knownOf(w, f?.v ? [f.v] : []); }

/** (The book of names is there when it is needed: no page waits for it.) */
const tellNames = (l: Lesson): void => { void import('./nameFeed').then((m) => { m.heardMore(l); }).catch(() => undefined); };
/** Its people and magazines in several scripts, for the book of names. (The spellings of one item are one name.) */
function teach(k: Known, x: WdItem): void { const same = [...x.makers.map((m) => ({ sort: 'person' as const, names: Object.values(m) })), ...x.magazines.map((m) => ({ sort: 'magazine' as const, names: Object.values(m) })), ...x.houses.map((m) => ({ sort: 'publisher' as const, names: Object.values(m) }))].map((s) => ({ ...s, names: [...new Set(s.names)] })).filter((s) => s.names.length > 1); if (same.length) tellNames({ sourceId: 'al', adult: !!k.w.adult, same }); }

const SOON = 250; const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((ok) => { if (signal.aborted) { ok(); return; } const t = setTimeout(ok, ms); signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
export interface MoreAsk { signal: AbortSignal; net?: Net; langs?: readonly Lang[]; /** Wait before the first question (a page left again at once asks nobody). */ wait?: number }
/** Asks them in turn, each only while what it may know is still missing. `now`: the work with everything said so far
 *  (undefined: it may no longer be shown); `say`: takes one voice's word. Never fails; `all`: nobody asked has failed. */
export async function askMore(now: () => { work: Work; facts: readonly WorkFacts[] } | undefined, say: (f: WorkFacts) => void, o: MoreAsk): Promise<{ all: boolean }> {
  await pause(o.wait ?? SOON, o.signal); const net: Net = { ...o.net, signal: o.signal }; let all = true;
  const known = (): Known | null => { if (o.signal.aborted) return null; const x = now(); if (!x || !mayAsk(x.work)) return null; const k = knownOf(x.work, x.facts); meet(k); return k; };
  const lacks = (k: Known): Lack => lacking(k, o.langs ?? readingLangs()); const voice = async (id: string, ask: () => Promise<WorkFacts | null>): Promise<void> => { if (!dataOn(id)) return; try { const f = await ask(); if (f && !o.signal.aborted) say(f); } catch { all = false; } };
  let numbers: number[] = []; let asked = false;
  const wikidata = async (k: Known): Promise<void> => { if (asked || !(k.w.ids.al || k.w.ids.mal || k.w.ids.mu || k.w.ids.kt)) return; asked = true; await voice('wd', async () => { const x = await wdOf(k.w.ids, net), k2 = known(); if (!x || !k2) return null; const f = wdFacts(x, k2); if (f) { numbers = x.bg; teach(k2, x); } return f; }); };
  const k0 = known(); if (!k0) return { all }; const l0 = lacks(k0);
  await Promise.all([
    (async () => {
      const n = muNumber(k0.w.ids.mu); if (n && (l0.magazine || l0.house)) await voice('mu', async () => { const s = await muById(n, net), k = known(), f = s && k ? muFacts(s, k) : null; if (f) { const people = s!.makers.filter((m) => m.id).map((m) => ({ from: 'mu' as const, id: String(m.id), sort: 'person' as const, names: [m.name] })); if (people.length) tellNames({ sourceId: 'mu', adult: !!k!.w.adult || !!f.adult, people, ...(s!.title ? { of: s!.title } : {}) }); } return f; });
      let k = known(); if (k && lacks(k).magazine && k.w.ids.kt) await voice('kt', async () => { const m = await ktById(k!.w.ids.kt!, net), k2 = known(); return m && k2 ? ktFacts(m, k2) : null; });
      k = known(); if (k && lacks(k).magazine) await wikidata(k);
    })(),
    l0.maker || l0.names.length ? wikidata(k0) : null,
  ]);
  for (const d of ALONE) { const k = known(); if (!k) break; if (comic(k.w) && d.wants(k, lacks(k), numbers)) await voice(d.id, async () => { const read = await d.ask(k, numbers, net), k2 = known(); return k2 && read(k2); }); }
  return { all };
}

/** What they said on an earlier visit and the work's card still has: it stands in until they have answered again, so that a
 *  page opened a second time does not lose it for a moment. */
export type Had = Pick<Work, 'titles' | 'synopses' | 'magazines' | 'publishers' | 'began' | 'ended' | 'books'>;
export function hadBefore(w: Work): Had | null {
  const side = <T extends { from?: string }>(l: readonly T[] | undefined): T[] => (l ?? []).filter((x) => !!x.from && SIDE.has(x.from) && dataOn(x.from)); const h: Had = { titles: side(w.titles), synopses: side(w.synopses), books: side(w.books), magazines: w.magazines, publishers: w.publishers, began: w.began, ended: w.ended };
  return h.titles.length || h.synopses.length || h.books!.length || h.magazines || h.publishers || h.began || h.ended ? h : null;
}
export function filled(w: Work, h: Had): Work {
  const names = new Set(w.titles.map((t) => t.text)), told = new Set(w.synopses.map((s) => `${s.lang}|${s.from}`)); const rest = (['magazines', 'publishers', 'began', 'ended'] as const).filter((k) => !w[k] && h[k]);
  return { ...w, titles: [...w.titles, ...h.titles.filter((t) => !names.has(t.text))], synopses: [...w.synopses, ...h.synopses.filter((s) => !told.has(`${s.lang}|${s.from}`))], ...Object.fromEntries(rest.map((k) => [k, h[k]])), ...(!w.books?.length && h.books?.length ? { books: h.books } : {}) };
}

/** The volumes that one of them has a picture of, for the covers (covers.ts, coverSet.ts). `has`: the volumes in the work's
 *  own language that are there already — nobody is asked when they are all there. */
export async function moreCovers(w: Work, has: ReadonlySet<string>, net?: Net): Promise<MoreCover[]> {
  const on = ALONE.filter((d) => d.covers && dataOn(d.id)); if (!on.length || !comic(w) || w.format === 'oneshot' || !mayAsk(w)) return []; const most = Math.max(w.volumes ?? 0, ...(w.books ?? []).map((b) => Number(b.volume) || 0)); if (most && has.size >= most) return [];
  const k = await knownNow(w); let numbers: number[] = []; if (!homeMakers(k).length && dataOn('wd')) { const x = await wdOf(w.ids, net).catch(() => null), f = x && wdFacts(x, k); if (f) { numbers = x!.bg; k.makers.push(...(f.authorsAlt ?? [])); } }
  const out: MoreCover[] = []; for (const d of on) out.push(...(await d.covers!(k, numbers, net)).map((c) => ({ ...c, from: d.id, by: d.name }))); return out;
}
