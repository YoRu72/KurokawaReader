// What the buttons of a notice of new chapters do to a work: open the first one not read, mark them as read, download them.
import { t } from '../../i18n';
import { addJobs, jobFor, planOf, startJobs } from '../../manga/jobs';
import { recount } from '../../manga/known';
import { libraryEntry, setRead } from '../../manga/library';
import type { Work } from '../../manga/types';
import { chapterOf } from '../../manga/updateRows';
import type { LogRow } from '../../manga/updates';
import { navigate } from '../../router';
import { toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { iso, nChapters } from './daysUi';
import { openReader } from './reader';

const workOf = (key: string, rows: readonly LogRow[]): Work | undefined => libraryEntry(key)?.work ?? rows.find((r) => r.c)?.c;
export async function read(key: string, rows: readonly LogRow[]): Promise<void> { const r = [...rows].sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || a.f - b.f)[0]; openReader({ work: key, chapter: r.k, release: `${r.s}|${r.u}` }); }
/** (With the app in front it can be undone; from outside it is as said.) */
export async function markRead(key: string, list: readonly LogRow[], title: string): Promise<void> {
  const w = workOf(key, list); if (!w) return; const rows = list.map(chapterOf);
  const put = (on: boolean): void => { setRead(w, rows, on, { rows, volumes: [], resets: w.resetsPerVolume === true }); const e = libraryEntry(w.key); if (e) void recount(e, e.lang).catch(() => undefined); };
  put(true); if (!document.hidden) offerUndo(t('mgdMarkedRead', { name: iso(title) }), () => put(false), () => put(true));
}
export async function download(key: string, list: readonly LogRow[], title: string): Promise<void> {
  try {
    const w = workOf(key, list); if (!w || !(await startJobs())) throw new Error('none'); const left = list.filter((r) => !jobFor(w, r.k, r.l)), all = left.map(chapterOf); let n = 0;
    // (Each in the language it came in and from the group that made it, as on the Updates page.)
    const jobs = left.flatMap((r, i) => { const plan = planOf(w, { rows: all }, [all[i]], { title, prefs: { lang: r.l, ...(r.g?.length ? { groups: r.g } : {}) } }); n += plan.chapters; return plan.jobs; });
    if (left.length && !n) throw new Error('none'); if (n) await addJobs(jobs); toast(t('mgdAdded', { c: nChapters(n || list.length) }), 'info', 3000, { label: t('mgdSee'), run: () => navigate('/manga/downloads') });
  } catch { toast(t('mgdNoDownload'), 'error', 4000); }
}
