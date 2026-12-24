// A chapter that is a file on the device (a CBZ of the downloads), read without a connection.
import { fileAddress } from '../player/files';
import { openPages } from '../../../../shared/comic-ts/pages';
import { jobFor, jobsOf, startJobs } from './jobs';
import type { FileChapter } from './readRun';
import type { ChapterRow, Lang, Release, Work } from './types';

async function bytes(path: string): Promise<Blob> {
  const from = /^(?:https?|blob):/.test(path) ? path : await fileAddress(path); if (!from) throw new Error('no way to the file'); const r = await fetch(from); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob();
}
/** The file of a chapter in a language, when it is there and can be read. `of`: of several (another edition has a file of its own) the one of this release. */
export async function keptChapter(w: Work, row: Pick<ChapterRow, 'key'>, lang: Lang, of?: Release): Promise<FileChapter | null> {
  await startJobs(); const j = (of && jobsOf(w).find((x) => x.chapterKey === row.key && x.stage === 'ready' && x.release.places.some((p) => of.places.some((q) => q.sourceId === p.sourceId && q.url === p.url)))) ?? jobFor(w, row.key, lang); if (j?.stage !== 'ready' || !j.file) return null;
  const src = await openPages(await bytes(j.file), 'cbz', j.file.split(/[\\/]/).pop() ?? 'chapter.cbz'); if (!src.pages.length) return null;
  return { count: src.pages.length, read: (i) => src.pages[i].blob(), releaseId: j.release.id };
}
