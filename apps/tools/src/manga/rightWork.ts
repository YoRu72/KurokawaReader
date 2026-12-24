// The pages of the work that was meant, at a site whose chapters are called alike in all of them (chapterAddress.ts).
import { chapterAt, toldOf } from './chapterAddress';
import { EngineError, type EngineChapter, type EnginePage, type MangaEngine } from './engine';

type Asks = Pick<MangaEngine, 'chapters'> & { pages(sourceId: string, chapterUrl: string, signal?: AbortSignal, note?: string, of?: string): Promise<EnginePage[]>;
  /** It keeps such chapters by their work, and is told which is meant: then nothing here has to wait its turn. (An engine of before does not.) */ byWork?(): Promise<boolean> };
interface Turn { of: string; n: number; wait: { of: string; go: () => void; first: boolean }[] }
/** The two questions of the engine that hang together, asked so that the pages are those of the work that was meant. */
export function rightWork(e: Asks): Pick<MangaEngine, 'chapters' | 'pages'> {
  /** By source: whose list the engine heard last at each such address, with its note ('': two came at once). */
  const last = new Map<string, Map<string, { of: string; note?: string }>>(), under = new Map<string, Set<{ of: string; mixed: boolean; done: Promise<unknown> }>>(), turns = new Map<string, Turn>();
  // (One work at a time at such a source, whoever wants pages first. What belongs to one work goes together.)
  const enter = async (id: string, of: string, first: boolean, signal?: AbortSignal): Promise<() => void> => {
    signal?.throwIfAborted();
    const t = turns.get(id) ?? { of, n: 0, wait: [] }; turns.set(id, t); const leave = (): void => { if (--t.n) return; const x = t.wait.find((w) => w.first) ?? t.wait[0]; if (!x) { turns.delete(id); return; } t.of = x.of; const go = t.wait.filter((w) => w.of === x.of); t.wait = t.wait.filter((w) => w.of !== x.of); t.n = go.length; for (const w of go) w.go(); };
    if (!t.n || (t.of === of && !t.wait.some((w) => w.first))) { t.of = of; t.n++; return leave; }
    await new Promise<void>((ok, no) => { const w = { of, first, go: () => { signal?.removeEventListener('abort', off); ok(); } }; const off = (): void => { t.wait = t.wait.filter((x) => x !== w); no(signal!.reason); }; signal?.addEventListener('abort', off, { once: true }); t.wait.push(w); }); return leave;
  };
  const ask = async (id: string, of: string, signal?: AbortSignal, want?: string): Promise<EngineChapter[]> => {
    const all = under.get(id) ?? new Set(); under.set(id, all); let end = (): void => undefined; const me = { of, mixed: false, done: new Promise<void>((ok) => { end = ok; }) }; for (const x of all) if (x.of !== of) x.mixed = me.mixed = true; all.add(me);
    try {
      const l = await e.chapters(id, of, signal), out = toldOf(l, of); const had = last.get(id);
      l.forEach((c, i) => { if (out[i] === c && !had?.has(c.url) && c.url !== want) return; const m = last.get(id) ?? new Map<string, { of: string; note?: string }>(); last.set(id, m); m.set(c.url, { of: me.mixed ? '' : of, ...(c.note ? { note: c.note } : {}) }); }); return out;
    } catch (x) { /* (It may have come to the engine all the same.) */ if (signal?.aborted) last.get(id)?.forEach((v) => { if (v.of !== of) v.of = ''; }); throw x; }
    finally { all.delete(me); end(); }
  };
  return {
    async chapters(id, of, signal) { if (await e.byWork?.()) return toldOf(await e.chapters(id, of, signal), of); if (!last.has(id) && !turns.has(id)) return ask(id, of, signal); const leave = await enter(id, of, false, signal); try { return await ask(id, of, signal); } finally { leave(); } },
    async pages(id, at, signal) {
      const { url, of } = chapterAt(at); if (of === undefined) return e.pages(id, url, signal); if (await e.byWork?.()) return e.pages(id, url, signal, undefined, of);
      const leave = await enter(id, of, true, signal);
      try {
        await Promise.all([...(under.get(id) ?? [])].filter((x) => x.of !== of).map((x) => x.done)); signal?.throwIfAborted();
        if (last.get(id)?.get(url)?.of !== of) { await ask(id, of, signal, url); if (last.get(id)?.get(url)?.of !== of) throw new EngineError('gone', 'the chapter is not in the list of its work any more'); }
        return await e.pages(id, url, signal, last.get(id)?.get(url)?.note);
      } finally { leave(); }
    },
  };
}
