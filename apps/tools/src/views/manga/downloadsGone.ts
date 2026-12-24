// Downloaded chapters deleted by hand, wherever a chapter says that it is there: the page of a work and the updates.
// Always a tap on «delete» in a sheet first and «Undo» after. The files go the way every file of the queue goes
// (takeOut); what was read, the bookmarks and the place in the chapter are not kept with them, and so stay.
import { formatBytes, t } from '../../i18n';
import { jobsOf, takeOut, type MangaJob } from '../../manga/jobs';
import { langMatch } from '../../manga/lang';
import type { ChapterKey, Lang, Work } from '../../manga/types';
import { offerUndo } from '../../ui/undo';
import { isOpen } from './reader';
import { num } from './workUi';

/** The files of these chapters on the device, a chapter kept in parts with all of them. */
export function filesOf(w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, keys?: ReadonlySet<ChapterKey>, lang?: Lang): MangaJob[] {
  return jobsOf(w).filter((j) => j.stage === 'ready' && (!keys || keys.has(j.chapterKey) || keys.has(j.chapterKey.split('#', 1)[0])) && (!lang || langMatch(j.release.lang, lang) > 0));
}
/** «3 · 120 MB», or the size alone of one. */
export const sizeOf = (jobs: readonly MangaJob[]): string => `${jobs.length > 1 ? `${num(jobs.length)} · ` : ''}${formatBytes(jobs.reduce((n, j) => n + j.bytes, 0))}`;
/** (What is being read stays.) `scope`: the page it can be undone on, when that is not the one in front. */
export function deleteFiles(jobs: readonly MangaJob[], scope?: string): void {
  const go = jobs.filter((j) => !isOpen(j.workKey, j.chapterKey)); if (!go.length) return; const r = takeOut(go.map((j) => j.id), true);
  offerUndo(go.length === 1 ? t('mwDlGone1') : t('mwDlGoneN', { n: num(go.length) }), () => r.back(), undefined, { commit: () => r.commit(), ...(scope ? { scope } : {}) });
}
