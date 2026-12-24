// Manga's downloads menu (views/stages.ts) over the chapters' queue (manga/jobs.ts): what each job says, and the sites that
// wait for the reader.
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { freeSpace } from '../downloads/freeSpace';
import type { StageItem, WaitWhy } from '../downloads/stageItems';
import { mangaEngine as engine } from '../manga/engine';
import { jobRead } from '../manga/jobHabits';
import { jobShown, mangaJobs, moveJobs, onJobs, pauseJobs, resumeJobs, siteOpened, sortJobs, sourceOf, startJobs, takeOut, type JobError, type MangaJob } from '../manga/jobs';
import { libraryEntry, marksOf } from '../manga/library';
import { bareWork } from '../manga/coverOf';
import { placesOf } from '../manga/jobsNative';
import { onRated } from '../manga/rating';
import { showCover } from './manga/coverView';
import { partHead } from './manga/partUi';
import type { StageSource } from './stages';
import { openDownloadOptions } from './stagesOptions';

/** «Chapter 12.5 · part 2», «Volume 4», or its own name when it has no number. */
export function chapterName(j: Pick<MangaJob, 'chapterKey' | 'info'>): string {
  const { number, part, volume, title } = j.info; if (j.chapterKey.startsWith('vol:')) return t('stgVolume', { n: localDigits(volume ?? j.chapterKey.slice(4)) });
  const own = partHead({ key: j.chapterKey, number, ...(part ? { part } : {}), ...(j.info.piece ? { piece: true } : {}) }); if (own) return own;
  return number === null ? title ?? j.chapterKey.replace(/^x:/, '') : t('stgChapter', { n: localDigits(String(number)) }) + (part ? ` · ${t('stgPart', { n: localDigits(part) })}` : '');
}
const FAILED: Partial<Record<JobError, () => string>> = { gone: () => t('stgWhyGone'), locked: () => t('stgWhyLocked'), pages: () => t('stgWhyPages'), 'source-error': () => t('stgWhySource'), network: () => t('failNet'), limited: () => t('failBusy'), folder: () => t('failFolder'), crashed: () => t('stgWhySource') };
const whyOf = (j: MangaJob): WaitWhy => (j.error === 'needs-page' ? 'site' : j.error === 'space' || j.pause === 'space' ? 'space' : j.error ? 'failed' : j.pause === 'user' ? 'user' : j.pause === 'wifi' ? 'wifi' : 'turn');

export function mangaSource(): StageSource {
  const hidden = { waiting: 0, downloading: 0, ready: 0 }; const names = new Map<string, string>(), homes = new Map<string, string>(), clean = new Set<string>();
  // (The letter while nobody has said that the work is not for adults: a picture here cannot be blurred.)
  const extra = new Set<() => void>(); let off: (() => void) | null = null;
  const item = (j: MangaJob, read: (j: MangaJob) => boolean): StageItem => {
    const why = j.stage === 'waiting' ? whyOf(j) : undefined; const own = j.info.number !== null && j.info.title; const text = why === 'failed' ? (FAILED[j.error!] ?? (() => t('stgWhyCannot')))() : why === 'turn' && j.pause === 'net' ? t('stgWhyNet') : why === 'turn' && j.pause === 'limit' ? t('stgWhyPause') : undefined;
    return { id: j.id, stage: j.stage, group: j.workKey, title: j.workTitle, cover: j.workKey, name: chapterName(j) + (own ? ` · ${j.info.title}` : ''), ...(j.stage === 'ready' && j.place > 0 ? { sub: t('stgOther') } : {}), ...(why ? { why } : {}), ...(text ? { whyText: text } : {}),
      done: j.done, total: j.total, unit: 'pages', bytes: j.stage === 'ready' ? j.bytes : j.estimate, ...(j.stage === 'ready' ? {} : { about: true }), ...(j.speed ? { speed: j.speed } : {}), ...(j.stage === 'ready' ? { seen: read(j) } : {}),
      order: (j.info.number ?? 1e6) + (j.info.part ?? 0) / 100, ...(j.info.number !== null && !j.chapterKey.startsWith('vol:') ? { no: j.info.number } : {}), ...(j.doneAt ? { at: j.doneAt } : {}), ...(why === 'site' ? { site: sourceOf(j) } : {}) };
  };
  return {
    async start() { const ok = await startJobs(); if (ok) void engine()?.sources().then((xs) => { for (const s of xs) { names.set(s.id, s.name); homes.set(s.id, s.home); if (s.warning === 'safe') clean.add(s.id); } extra.forEach((f) => f()); }).catch(() => undefined); return ok; },
    items() {
      hidden.waiting = hidden.downloading = hidden.ready = 0; const marks = new Map<string, ReturnType<typeof marksOf>>(); const out: StageItem[] = [];
      const read = (j: MangaJob): boolean => { let m = marks.get(j.workKey); if (!m) { const w = libraryEntry(j.workKey)?.work ?? { key: j.workKey, ids: {}, titles: [], authors: [], format: 'manga' as const, synopses: [], adult: false, editions: [], sourceRefs: [] }; m = marksOf(w); marks.set(j.workKey, m); } return jobRead(j, m); };
      // (With 18+ off nothing is said of what waits or is done; only one that runs is counted, since it uses the network.)
      for (const j of mangaJobs()) if (jobShown(j)) out.push(item(j, read)); else if (j.stage === 'downloading' && !j.pause && !j.error) hidden.downloading++; return out;
    },
    hidden: () => hidden,
    on(f) { extra.add(f); off = onJobs(f); const un = onRated(f); window.addEventListener('kt-manga-lib', f); return () => { extra.delete(f); off?.(); un(); window.removeEventListener('kt-manga-lib', f); }; },
    pause: pauseJobs, resume: resumeJobs, move: moveJobs, sort: sortJobs, remove: (xs) => takeOut(xs.map((x) => x.id), true),
    async edge(ids, front) { const w = mangaJobs().filter((j) => j.stage === 'waiting' && !ids.includes(j.id)); await moveJobs(ids, front ? w[0]?.id ?? null : null); },
    open(x) { const j = mangaJobs().find((y) => y.id === x.id); if (j) void import('./manga/reader').then((m) => m.openReader({ work: j.workKey, chapter: j.chapterKey, release: placesOf(j)[j.place]?.release.id ?? j.release.id })); },
    picture: (key) => { const j = mangaJobs().find((x) => x.workKey === key), w = libraryEntry(key)?.work; const box = h('span', { class: 'stg-cov', 'aria-hidden': 'true' }, icon('books')); return j ? showCover(box, w ?? bareWork(key, j.workTitle, { ...j.work, ...(j.cover ? { cover: j.cover } : {}), mixed: !clean.has(sourceOf(j)) })) : box; },
    page: (g) => `/manga/work/${encodeURIComponent(g.items[0].group)}`,
    async openSite(site) { const j = mangaJobs().find((y) => y.error === 'needs-page' && sourceOf(y) === site && jobShown(y)); if (!j) return; const e = engine(); if (e && !(await (await import('./manga/sitePage')).passSite({ id: site, name: names.get(site) ?? site, home: homes.get(site) ?? '' }, placesOf(j)[j.place]?.url ?? '', e))) return; await siteOpened(site); },
    siteName: (id) => names.get(id) ?? mangaJobs().find((j) => j.from?.sourceId === id && jobShown(j))?.from?.name ?? '',
    options: (e) => openDownloadOptions(e), wifiInOptions: true,
    free: freeSpace,
  };
}
