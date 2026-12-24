// Chapters of many works put in the downloads at once: the next one of each, the next few, or everything left to read.
// Each work's few best sources are asked for their lists (the ones a check for new chapters asks), a few works at a time.
import { infosFor } from './adopt';
import { buildChapters, oneshot, type SourceList } from './chapters';
import { few } from './partFind';
import { partOfRef, partsKnown, workOfRef } from './partPlace';
import type { EngineSource, MangaEngine } from './engine';
import { addJobs, habitOf, planOf, type MangaJob } from './jobs';
import { marksIn, readsIn } from './known';
import { listsShown } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import type { ChapterRow, LibraryEntry } from './types';
import { engineReady, sourcesHere } from './updateRun';
import { pickSources } from './updates';

export interface Queued { chapters: number; works: number; /** Works none of whose sources could be asked, or answered. */ failed: LibraryEntry[] }
export interface QueueDeps { engine?: Pick<MangaEngine, 'chapters'>; sources?: readonly EngineSource[]; add?: (jobs: MangaJob[]) => Promise<void>; title?: (e: LibraryEntry) => string; signal?: AbortSignal; on?: (done: number, of: number) => void }
/** The chapters still to read, from the furthest one read on (none read: from the first), in order. */
export function toRead(rows: readonly ChapterRow[], e: Pick<LibraryEntry, 'readKeys'>, most: number, langs: readonly string[]): ChapterRow[] {
  const marks = marksIn(e.readKeys); const list = [...rows].filter((r) => r.releases.some((x) => readsIn([x.lang], undefined) && (!langs.length || langs.some((l) => readsIn([x.lang], l)))) || !!r.parts?.length).sort((a, b) => a.order - b.order);
  let from = 0; list.forEach((r, i) => { if (marks.isRead(r)) from = i + 1; }); const next = (most ? list.slice(from) : list).filter((r) => !marks.isRead(r)); return most ? next.slice(0, most) : next;
}
/** `most`: how many of each work; 0: everything not read. */
export async function queueMany(entries: readonly LibraryEntry[], most: number, d: QueueDeps = {}): Promise<Queued> {
  const engine = d.engine ?? await engineReady(), sources = new Map((d.sources ?? await sourcesHere()).map((s) => [s.id, s])), infos = await infosFor(entries); const out: Queued = { chapters: 0, works: 0, failed: [] }; const left = [...entries]; let done = 0; const prefs = mangaPrefs();
  const one = async (e: LibraryEntry): Promise<void> => {
    const langs = e.lang ? [e.lang] : readingLangs(prefs); const refs = pickSources({ work: e.work, entry: e, info: infos.get(e.workKey) ?? {} }, langs, { sources, off: prefs.off, order: prefs.sources, now: Date.now() });
    const lists = (await few(refs, 4, async (r): Promise<SourceList> => { const s = sources.get(r.sourceId)!; return { sourceId: r.sourceId, edition: r.edition, title: r.title, ...partOfRef(r), chapters: await engine.chapters(r.sourceId, r.url, d.signal, workOfRef(r)), ...(s.lang && s.lang !== 'all' && s.lang !== 'multi' ? { lang: s.lang } : {}) }; }, () => !!d.signal?.aborted)).flatMap((g) => (g && 'ok' in g ? [g.ok] : []));
    if (d.signal?.aborted) return; if (!lists.length) { out.failed.push(e); return; }
    const table = buildChapters({ lists: listsShown(e.work, lists), resets: e.work.resetsPerVolume, oneshot: oneshot(e.work), languages: langs, parts: partsKnown(e.work) }); const plan = planOf(e.work, table, toRead(table.rows, e, most, langs), { ...(d.title ? { title: d.title(e) } : {}), prefs: habitOf(e.work) });
    if (plan.jobs.length) { await (d.add ?? addJobs)(plan.jobs); out.works++; out.chapters += plan.chapters; }
  };
  await Promise.all(Array.from({ length: Math.min(3, left.length) }, async () => { for (let e = left.shift(); e && !d.signal?.aborted; e = left.shift()) { await one(e); d.on?.(++done, entries.length); } })); return out;
}
