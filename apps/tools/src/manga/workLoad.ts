// One work brought together for its page: what is known already at once (handed over by the list it was opened from, or
// kept with the library), then what AniList, MangaDex, MangaBaka and the extension it came from say of it, as each answers.
// A work of the library that is known whole is shown as it is kept, and nobody is asked until that is old (ages.ts) or the
// reader wants it renewed. Any other work is shown at once with what was answered the last time, old or not; what is old is
// asked for again behind it, and only what turned out otherwise is drawn anew.
import type { Net } from '../anilist';
import { mangaById } from './alManga';
import { askedOnce, kept } from './catalogue';
import { factsOfWork, engineNow } from './chapterFeed';
import { lasting } from './coverOf';
import type { EngineManga, MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { factsAge } from './ages';
import { whenStill } from './hands';
import { askedAt, askedNow, fullWork, handLinks, libraryPort, refreshWork, wholeWork } from './library';
import { factsKept, fuller, isVerdict, milder, sourceNow } from './keptRule';
import { slim, type Slim } from './listStore';
import { mbById, mbOf } from './mangabaka';
import { mdById, mdOf } from './mangadex';
import { askMore, filled, hadBefore } from './moreVoices';
import { workOfRef } from './partPlace';
import { asAsked, isNever } from './policy';
import { isPrivate, leaveNone, moreOfPrivate, workPrivate } from './private';
import { noTrace } from './rated';
import { hearFacts } from './rating';
import { markedAs, rememberSources, sourcesKnown, sourcesTold } from './sourceMarks';
import type { Work, WorkFacts } from './types';
import { keysOf, WorkPool } from './works';

const handed = new Map<string, Work>();
/** The work a card stands for, so that its page is there at once. */
export function handOver(w: Work): void { for (const k of keysOf(w)) handed.set(k, w); if (handed.size > 400) for (const k of [...handed.keys()].slice(0, 200)) handed.delete(k); }

/** What an extension says of a work on its page there, kept for three days as a catalogue's answer is: asked for again it
 *  costs its site a page, and without a connection there is nobody to ask. Null: the extension is not there, and nothing is
 *  kept. (The address of the cover that the engine signs is good for an hour: kept is the one behind it.) What was kept is
 *  judged by how the extension stands now (keptRule.ts): with `later` at once by how it stood the last time, and again
 *  behind it when the engine has told; without, once it has. `title`: what it is called where he comes from — some sites do
 *  not say it on the page itself. */
async function saidBy(sourceId: string, url: string, engine: MangaEngine | null, o: { signal: AbortSignal; fresh?: boolean; title?: string; quiet?: () => boolean; later?: (f: WorkFacts) => void }): Promise<WorkFacts | null> {
  interface Said { m: EngineManga; s: Slim } const at = `det:${sourceId}|${url}`; let none = false, now: Said | undefined, shown = '';
  const facts = (x: Said): WorkFacts | null => { const s = sourceNow(x.s); return s && sourceFacts(x.m, s, { full: true }); };
  const told = async (e: MangaEngine): Promise<Slim | undefined> => { const l = await e.sources(); sourcesTold(l); const s = l.find((x) => x.id === sourceId); return s && slim(s); };
  const ask = (was?: Said): Promise<Said> => askedOnce(at, o.signal, async (signal) => {
    if (engine) await engine.start(); const s = engine && (await told(engine)); if (!engine || !s) { none = true; throw new Error('no such extension'); } return { m: await engine.details(sourceId, url, signal, workOfRef({ title: was?.m.title || o.title })), s };
  });
  const lasts = ({ cover, ...m }: EngineManga): EngineManga => { const c = lasting(cover); return c ? { ...m, cover: c } : m; };
  // (It has answered: that a list came without it meanwhile takes nothing of what it said.)
  const keep = (x: Said): Said | undefined => { const f = sourceFacts(x.m, sourceNow(x.s) ?? x.s, { full: true }); if (isPrivate(undefined, sourceId) || isNever(asAsked(x.m, x.s)) || isNever(f)) return undefined; if (!o.quiet?.()) rememberSources([sourceId]); return { m: lasts(x.m), s: x.s }; };
  /** (Told only what is another word than the one before it.) */
  const sigOf = (f: WorkFacts | null | undefined): string => JSON.stringify(f ? { ...f, cover: lasting(f.cover) } : null), again = (): void => { const f = now && facts(now), sig = sigOf(f); if (f && sig !== shown) { shown = sig; o.later!(f); } };
  try {
    if (engine && !sourcesKnown() && (!o.later || markedAs(sourceId) === 'gone')) await told(engine).catch(() => undefined);
    const get = (fresh = o.fresh): Promise<Said> => kept(at, 3, ask, { fresh, keep, holds: (v) => !milder(v.s), empty: (v) => !v.m.title.trim(), fill: (v, was) => ({ m: fuller(v.m, was.m), s: v.s }), quiet: o.quiet, later: o.later && ((v) => { now = v; again(); }) }), x = await get();
    now ??= x; const f = facts(now); shown = sigOf(f); if (o.later && engine) void told(engine).then(async () => { again(); if (now && milder(now.s) && !o.signal.aborted) { now = await get(true); again(); } }).catch(() => undefined); return f;
  } catch (e) { if (none) return null; throw e; }
}

export interface Loaded { work: Work; facts: WorkFacts[]; /** As it is kept: nobody was asked. */ still?: true }
/** `on` is told every time more is known. Fails only when nothing is known at all. `more`: also ask the databases that fill
 *  what is missing (moreVoices.ts); that goes on after it has settled, and `on` is told of it the same way. */
export async function loadWork(key: string, on: (l: Loaded) => void, o: { signal: AbortSignal; engine?: MangaEngine | null; net?: Net; fresh?: boolean; more?: boolean }): Promise<void> {
  if (isNever({ key })) { noTrace(handed.get(key) ?? { key }); throw new Error('not here'); } const pool = new WorkPool(handLinks()); let shown = ''; /** An answer told that it is never shown: whoever has it on the screen is told, nothing more is asked. */ let gone = false, hushed = false; let error: unknown; const seen = new Set<string>();
  // (What a list hands over is only its card: the whole of it stands in the database.)
  const whole = await wholeWork(key).catch(() => null), first = whole ?? handed.get(key) ?? (await fullWork(key)) ?? undefined; if (o.signal.aborted) return;
  if (whole && !o.fresh && Date.now() - askedAt(whole.key) < factsAge(whole.status)) { handOver(whole); on({ work: whole, facts: [factsOfWork(whole)], still: true }); return; }
  const mine = whole?.key ?? (libraryPort.get(key) ? key : undefined); if (first) pool.add(factsOfWork(first)); let had = first ? hadBefore(first) : null;
  /** (The extensions it was read from stay with it: what is said of a work does not name them. Unless one was split off by hand.) */
  const placed = (w: Work): Work => { const parted = handLinks().apart, mine = new Set(keysOf(w)), more = (first?.sourceRefs ?? []).filter((r) => { const at = `src:${r.sourceId}|${r.url}`; return !w.sourceRefs.some((x) => x.sourceId === r.sourceId && x.url === r.url) && !parted.some(([a, b]) => (a === at && mine.has(b)) || (b === at && mine.has(a))); }); return more.length ? { ...w, sourceRefs: [...w.sourceRefs, ...more] } : w; };
  const now = (): Work | undefined => { const w = pool.get(key) ?? (first ? pool.get(first.key) : undefined); return w && placed(w); };
  /** (Written down is nothing of a work he reads in private, by whichever of its names he has set it so, and nothing more of one
   *  that is never shown.) */
  const quiet = (): boolean => gone || !!o.net?.quiet?.() || workPrivate(now() ?? pool.whole(key) ?? { key, ids: {} }), net: Net = { ...o.net, quiet };
  const tell = (): void => { if (o.signal.aborted) return; const bare = now(); if (!bare) { const w = pool.whole(key) ?? (first && pool.whole(first.key)); if (w && !gone && isNever(w)) { gone = true; noTrace(w); on({ work: w, facts: [] }); } return; } if (moreOfPrivate(bare) || (!hushed && workPrivate(bare))) { hushed = true; leaveNone(bare); } const work = had ? filled(bare, had) : bare; const sig = JSON.stringify(work); if (sig === shown) return; shown = sig; handOver(work); on({ work, facts: pool.factsOf(work.key) }); };
  /** (MangaDex answers a name with fans' works beside the one that is meant: each is heard for its own work, or one of theirs
   *  for adults would hide the original.) */
  const heard = (w: Work, l: readonly WorkFacts[]): void => { const by = new Map<string, { w: Work; l: WorkFacts[] }>(); for (const f of l) { const o = pool.whole(f.at); if (!o) continue; const had = by.get(o.key); if (had) had.l.push(f); else by.set(o.key, { w: o.key === w.key ? w : o, l: [f] }); } for (const x of by.values()) hearFacts(x.w, x.l); };
  const add = (...f: (WorkFacts | null | undefined)[]): void => { const l = f.filter((x): x is WorkFacts => !!x); if (l.length) { pool.add(...l); const w = now() ?? pool.whole(key) ?? (first && pool.whole(first.key)); if (w) heard(w, l); tell(); } };
  const once = async (id: string, ask: () => Promise<void>): Promise<void> => { if (seen.has(id) || o.signal.aborted) return; seen.add(id); try { await ask(); } catch (e) { error ??= e; } };
  // (Not for a work of the library: it stands there already, and what is asked of it now is written down with it. Put to the
  // others once nothing moves under his hand; a word that may take it off the screen, at once.)
  const late = mine || o.fresh ? undefined : (...f: WorkFacts[]): void => { if (f.some((x) => x.adult || x.adultSite || isNever(x))) add(...f); else whenStill(() => add(...f)); };
  // (Of AniList only what it says of the work is ever kept, never what it says of the reader: alManga.ts.)
  const al = (id: number): Promise<void> => once(`al:${id}`, async () => {
    add(await kept(`al:full:${id}`, 1, async () => (await mangaById(id, net))?.facts ?? null, { fresh: o.fresh, keep: (f) => f && factsKept(f), empty: (f) => !!f && !f.titles.length && !isVerdict(f), quiet, later: late && ((f) => { if (f) late(f); }) }));
  });
  const md = (id: string): Promise<void> => once(`md:${id}`, async () => add(await mdById(id, net, late)));
  const mb = (id: number): Promise<void> => once(`mb:${id}`, async () => add(await mbById(id, net, late)));
  tell();
  // Its own address first.
  const at = /^(al|md|mb|src):(.+)$/.exec(key); const from = at?.[1];
  if (from === 'al') await al(Number(at![2])); else if (from === 'md') await md(at![2]); else if (from === 'mb') await mb(Number(at![2]));
  else if (from === 'src') await once(key, async () => {
    const i = at![2].indexOf('|'), id = at![2].slice(0, i), url = at![2].slice(i + 1), title = first && (first.sourceRefs.find((r) => r.sourceId === id && r.url === url)?.title ?? first.titles[0]?.text); if (i > 0) add(await saidBy(id, url, o.engine ?? engineNow(), { signal: o.signal, fresh: o.fresh, title, quiet, later: late }));
  });
  // (AniList is away: MangaBaka knows a work by its AniList number too.)
  if (from === 'al' && !now()) await once(`mbof:${at![2]}`, async () => add(await mbOf({ ids: { al: Number(at![2]) } }, net, late)));
  // Then the others by what is known of it. (An id one catalogue gives of another is asked for once.)
  for (let round = 0; round < 2 && !o.signal.aborted; round++) {
    const w = now(); if (!w || gone || isNever(w)) break;
    await Promise.all([
      ...(w.ids.al ? [al(w.ids.al)] : []),
      once(`mdof:${w.ids.md?.join() ?? w.key}`, async () => add(...(await mdOf(w, net, late)))),
      ...(w.ids.mb || w.ids.al || w.ids.mu || w.ids.kt ? [once(`mbof:${w.ids.mb ?? w.ids.al ?? w.key}`, async () => add(await mbOf(w, net, late)))] : []),
    ]);
    if (!w.ids.al && now()?.ids.al === undefined) break;
  }
  if (o.signal.aborted) return; if (!gone && !now()) throw error ?? new Error('nothing known of it'); /* (Somebody did not answer: asked again the next time.) */ if (mine && !gone && !error && !o.more) askedNow(mine);
  if (o.more && !gone) void askMore(() => { const work = now(); return work && { work, facts: pool.factsOf(work.key) }; }, add, { signal: o.signal, net }).then((r) => { if (r.all && had && !o.signal.aborted) { had = null; tell(); } const w = now(); if (!mine || !w || gone) return; refreshWork(had ? filled(w, had) : w); if (r.all && !error && !o.signal.aborted) askedNow(mine); });
}
