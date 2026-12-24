// One work brought together for its page: what is known already at once (handed over by the list it was opened from, or
// kept with the library), then what AniList, MangaDex, MangaBaka and the extension it came from say of it, as each answers.
// A work of the library that is known whole is shown as it is kept, and nobody is asked until that is old (ages.ts) or the
// reader wants it renewed.
import type { Net } from '../anilist';
import { entrySeen, mangaById, type AlMangaEntry, type AlMangaItem } from './alManga';
import { kept } from './catalogue';
import { factsOfWork, engineNow } from './chapterFeed';
import type { MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { factsAge } from './ages';
import { askedAt, askedNow, fullWork, handLinks, libraryPort, refreshWork, wholeWork } from './library';
import { mbById, mbOf } from './mangabaka';
import { mdById, mdOf } from './mangadex';
import { askMore, filled, hadBefore } from './moreVoices';
import { isNever } from './policy';
import { hearFacts } from './rating';
import type { Work, WorkFacts } from './types';
import { keysOf, WorkPool } from './works';

const handed = new Map<string, Work>();
/** The work a card stands for, so that its page is there at once. */
export function handOver(w: Work): void { for (const k of keysOf(w)) handed.set(k, w); if (handed.size > 400) for (const k of [...handed.keys()].slice(0, 200)) handed.delete(k); }

export interface Loaded { work: Work; facts: WorkFacts[]; /** Its entry on his AniList list; null: none; unset: nobody signed in, or not known yet. */ entry?: AlMangaEntry | null; /** As it is kept: nobody was asked. */ still?: true }
/** `on` is told every time more is known. Fails only when nothing is known at all. `more`: also ask the databases that fill
 *  what is missing (moreVoices.ts); that goes on after it has settled, and `on` is told of it the same way. */
export async function loadWork(key: string, on: (l: Loaded) => void, o: { signal: AbortSignal; engine?: MangaEngine | null; net?: Net; fresh?: boolean; more?: boolean }): Promise<void> {
  if (isNever({ key })) throw new Error('not here'); const pool = new WorkPool(handLinks()); /** Its AniList number, once that has told of his entry. */ let entryAt = 0; let shown = ''; /** An answer told that it is never shown: whoever has it on the screen is told, nothing more is asked. */ let gone = false; let error: unknown; const seen = new Set<string>();
  // (What a list hands over is only its card: the whole of it stands in the database.)
  const whole = await wholeWork(key).catch(() => null), first = whole ?? handed.get(key) ?? (await fullWork(key)) ?? undefined; if (o.signal.aborted) return;
  if (whole && !o.fresh && Date.now() - askedAt(whole.key) < factsAge(whole.status)) { handOver(whole); on({ work: whole, facts: [factsOfWork(whole)], still: true }); return; }
  const mine = whole?.key ?? (libraryPort.get(key) ? key : undefined); if (first) pool.add(factsOfWork(first)); let had = first ? hadBefore(first) : null;
  /** (The extensions it was read from stay with it: what is said of a work does not name them. Unless one was split off by hand.) */
  const placed = (w: Work): Work => { const parted = handLinks().apart, mine = new Set(keysOf(w)), more = (first?.sourceRefs ?? []).filter((r) => { const at = `src:${r.sourceId}|${r.url}`; return !w.sourceRefs.some((x) => x.sourceId === r.sourceId && x.url === r.url) && !parted.some(([a, b]) => (a === at && mine.has(b)) || (b === at && mine.has(a))); }); return more.length ? { ...w, sourceRefs: [...w.sourceRefs, ...more] } : w; };
  const now = (): Work | undefined => { const w = pool.get(key) ?? (first ? pool.get(first.key) : undefined); return w && placed(w); };
  const tell = (): void => { if (o.signal.aborted) return; const bare = now(); if (!bare) { const w = pool.whole(key) ?? (first && pool.whole(first.key)); if (w && !gone && isNever(w)) { gone = true; on({ work: w, facts: [] }); } return; } const work = had ? filled(bare, had) : bare; /* (As it is known now: the others answer later than AniList, and he may have changed it since.) */ const entry = entryAt ? entrySeen(entryAt, Infinity) : undefined; const sig = JSON.stringify([work, entry]); if (sig === shown) return; shown = sig; handOver(work); on({ work, facts: pool.factsOf(work.key), ...(entry !== undefined ? { entry } : {}) }); };
  /** (MangaDex answers a name with fans' works beside the one that is meant: each is heard for its own work, or one of theirs
   *  for adults would hide the original.) */
  const heard = (w: Work, l: readonly WorkFacts[]): void => { const by = new Map<string, { w: Work; l: WorkFacts[] }>(); for (const f of l) { const o = pool.whole(f.at); if (!o) continue; const had = by.get(o.key); if (had) had.l.push(f); else by.set(o.key, { w: o.key === w.key ? w : o, l: [f] }); } for (const x of by.values()) hearFacts(x.w, x.l); };
  const add = (...f: (WorkFacts | null | undefined)[]): void => { const l = f.filter((x): x is WorkFacts => !!x); if (l.length) { pool.add(...l); const w = now() ?? pool.whole(key) ?? (first && pool.whole(first.key)); if (w) heard(w, l); tell(); } };
  const once = async (id: string, ask: () => Promise<void>): Promise<void> => { if (seen.has(id) || o.signal.aborted) return; seen.add(id); try { await ask(); } catch (e) { error ??= e; } };
  const al = (id: number): Promise<void> => once(`al:${id}`, async () => {
    let live: AlMangaItem | null = null; const facts = await kept(`al:full:${id}`, 1, async () => { live = await mangaById(id, o.net); return (live as AlMangaItem | null)?.facts ?? null; }, { fresh: o.fresh }); const x = live as AlMangaItem | null; if (x?.entry !== undefined) entryAt = id; add(facts);
  });
  const md = (id: string): Promise<void> => once(`md:${id}`, async () => add(await mdById(id, o.net)));
  const mb = (id: number): Promise<void> => once(`mb:${id}`, async () => add(await mbById(id, o.net)));
  tell();
  // Its own address first.
  const at = /^(al|md|mb|src):(.+)$/.exec(key); const from = at?.[1];
  if (from === 'al') await al(Number(at![2])); else if (from === 'md') await md(at![2]); else if (from === 'mb') await mb(Number(at![2]));
  else if (from === 'src') await once(key, async () => {
    const i = at![2].indexOf('|'), sourceId = at![2].slice(0, i), url = at![2].slice(i + 1), engine = o.engine ?? engineNow(); if (!engine || i < 0) return; await engine.start(); const s = (await engine.sources()).find((x) => x.id === sourceId); if (s) add(sourceFacts(await engine.details(sourceId, url, o.signal), s, { full: true }));
  });
  // (AniList is away: MangaBaka knows a work by its AniList number too.)
  if (from === 'al' && !now()) await once(`mbof:${at![2]}`, async () => add(await mbOf({ ids: { al: Number(at![2]) } }, o.net)));
  // Then the others by what is known of it. (An id one catalogue gives of another is asked for once.)
  for (let round = 0; round < 2 && !o.signal.aborted; round++) {
    const w = now(); if (!w || gone || isNever(w)) break;
    await Promise.all([
      ...(w.ids.al ? [al(w.ids.al)] : []),
      once(`mdof:${w.ids.md?.join() ?? w.key}`, async () => add(...(await mdOf(w, o.net)))),
      ...(w.ids.mb || w.ids.al || w.ids.mu || w.ids.kt ? [once(`mbof:${w.ids.mb ?? w.ids.al ?? w.key}`, async () => add(await mbOf(w, o.net)))] : []),
    ]);
    if (!w.ids.al && now()?.ids.al === undefined) break;
  }
  if (o.signal.aborted) return; if (!gone && !now()) throw error ?? new Error('nothing known of it'); /* (Somebody did not answer: asked again the next time.) */ if (mine && !gone && !error && !o.more) askedNow(mine);
  if (o.more && !gone) void askMore(() => { const work = now(); return work && { work, facts: pool.factsOf(work.key) }; }, add, { signal: o.signal, net: o.net }).then((r) => { if (r.all && had && !o.signal.aborted) { had = null; tell(); } const w = now(); if (!mine || !w || gone) return; refreshWork(had ? filled(w, had) : w); if (r.all && !error && !o.signal.aborted) askedNow(mine); });
}
