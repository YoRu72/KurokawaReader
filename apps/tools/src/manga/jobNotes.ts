// What the queue of chapters has to say outside its own page: how it went once nothing moves any more, and that a site
// waits for the reader (notify/notify.ts puts it where it belongs). Nothing is counted of works that may not be shown, and
// no work for adults or a private one is named.
import { t, localDigits } from '../i18n';
import { chaptersEnded, sitesWait } from '../notify/notify';
import { iso } from '../notify/words';
import { mayKeep } from './gate';
import { jobShown, mangaJobs, onJobs, sourceOf, type MangaJob } from './jobs';
import { isAdult } from './policy';

type Seen = 'ready' | 'failed' | 'site' | 'open';
export const seenAs = (j: Pick<MangaJob, 'stage' | 'error' | 'pause'>): Seen => (j.stage === 'ready' ? 'ready' : j.error === 'needs-page' && j.pause !== 'user' ? 'site' : j.error ? 'failed' : 'open');
/** Something still comes by itself. (What waits for Wi-Fi or for room may do so for days: what is there is told.) */
const moves = (j: Pick<MangaJob, 'stage' | 'error' | 'pause'>): boolean => j.stage === 'downloading' || (j.stage === 'waiting' && !j.error && (!j.pause || j.pause === 'limit'));
/** What ended between two looks at the queue. A job not seen before was there already, or was added a moment ago. */
export function ended(was: ReadonlyMap<string, Seen>, now: readonly MangaJob[]): { ready: MangaJob[]; failed: MangaJob[] } {
  const turned = (to: Seen): MangaJob[] => now.filter((j) => seenAs(j) === to && was.has(j.id) && was.get(j.id) !== to); return { ready: turned('ready'), failed: turned('failed') };
}
const NAMES = 3;
/** The works' names, a few of them. */
export function namesOf(jobs: readonly MangaJob[]): string {
  const m = new Map<string, string>(); for (const j of jobs) { const w = { ...j.work, key: j.workKey, title: j.workTitle }; if (!m.has(j.workKey) && !isAdult(w) && mayKeep(w, 'notify')) m.set(j.workKey, j.workTitle); }
  const all = [...m.values()]; return [...all.slice(0, NAMES).map(iso), ...(all.length > NAMES ? [t('ntMore', { n: localDigits(all.length - NAMES) })] : [])].join(' · ');
}

let on = false;
export function watchJobs(): void {
  if (on) return; on = true; let timer = 0, sites = ''; let was: Map<string, Seen> | null = null;
  const look = async (): Promise<void> => {
    const jobs = mangaJobs(), stand = new Map(jobs.map((j) => [j.id, seenAs(j)])); const wait = [...new Set(jobs.filter((j) => stand.get(j.id) === 'site' && jobShown(j)).map(sourceOf))].sort();
    if (!was || wait.join() !== sites) { sites = wait.join(); await sitesWait(wait); }
    if (!was) { was = stand; return; } for (const [id, s] of stand) if (s === 'open' || !was.has(id)) was.set(id, s === 'site' ? s : 'open'); if (jobs.some(moves)) return;
    const { ready, failed } = ended(was, jobs); was = stand; for (const [ok, l] of [[true, ready.filter(jobShown)], [false, failed.filter(jobShown)]] as const) if (l.length) await chaptersEnded({ ok, title: t(ok ? 'ntChDoneN' : 'ntChFailN', { n: localDigits(l.length) }), text: namesOf(l) });
  };
  // (Told many times a second while pages come: looked at when it has been still for a moment, and every few seconds at the most.)
  let first = 0; const soon = (): void => { const now = Date.now(); first ||= now; clearTimeout(timer); timer = window.setTimeout(() => { first = 0; void look().catch((e) => console.warn('chapters', e)); }, Math.max(0, Math.min(1500, first + 5000 - now))); };
  onJobs(soon); soon();
}
