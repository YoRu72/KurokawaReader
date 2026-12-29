// «Look inside the books»: the EPUBs and comics added before the reader kept the series a file names, or whose titles say nothing of
// one, opened once each for it. A series the reader gave, or took a book out of, is left as it is.
import { db } from './db';
import { seriesMap } from './series';

/** How many books stand with others of their series after it, that stood alone before. `alive`: false to stop. */
export async function findSeriesInFiles(onEach: (done: number, total: number) => void, alive: () => boolean): Promise<number> {
  const together = async () => { const m = seriesMap(await db.allBooks()); const n = new Map<string, number>(); for (const p of m.values()) n.set(p.key, (n.get(p.key) ?? 0) + 1); return new Set([...m].filter(([, p]) => n.get(p.key)! > 1).map(([id]) => id)); };
  const before = await together();
  const list = (await db.allBooks()).filter((b) => (b.format === 'epub' || b.format === 'cbz') && !b.series);
  const { readMeta } = await import('./formats');
  for (let i = 0; i < list.length && alive(); i++) {
    onEach(i, list.length);
    try {
      const file = await db.getFile(list[i].id); const said = file && (await readMeta(file, list[i].fileName, list[i].format)).series;
      if (said) await db.updateBook(list[i].id, (b) => { if (!b.series) b.series = said; });
    } catch { /* a file that cannot be read tells nothing */ }
  }
  return [...await together()].filter((id) => !before.has(id)).length;
}
