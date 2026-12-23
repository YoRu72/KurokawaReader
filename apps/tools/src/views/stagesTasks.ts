// The downloads menu of Anime and of TV & Movies (views/stages.ts): the downloads engine's own list, the section's part
// of it — nothing is downloaded another way, nothing is kept twice. A season downloaded as one is one row while it
// comes, and its episodes once it is here. What is watched is what the lists and the player know.
import { getEngine, onEngineChange, displayName, isVideo } from '../engine';
import type { Task } from '../engine/types';
import { db } from '../db';
import type { Anime } from '../anilist';
import { episodeOfFile } from '../anime/epIndex';
import { plainEngineError, failureOf } from '../downloads/errors';
import { isStalled, retryLine, steadyEta } from '../downloads/live';
import { freeSpace } from '../downloads/freeSpace';
import { stageOf, tasksFor, type StageItem } from '../downloads/stageItems';
import { getSettings } from '../settings';
import { t, localDigits } from '../i18n';
import { toast } from '../ui/dom';
import * as lib from '../tv/library';
import type { EpProgress } from '../tv/epLogic';
import { heldTasks, removeWithUndo, stateLabel, fmtEta } from './downloads';
import { showRoute } from './downloadsOptions';
import type { StageSource } from './stages';

const err = (e: unknown): void => { toast(String((e as Error)?.message ?? e), 'error', 5000); };
const biggest = (x: Task): number => [...x.files].filter((f) => isVideo(f.path)).sort((a, b) => b.size - a.size)[0]?.index ?? x.files[0]?.index ?? 0;

export function taskSource(section: 'anime' | 'tv'): StageSource {
  const eng = getEngine; let tasks: Task[] = []; let items: StageItem[] = []; const hidden = { waiting: 0, downloading: 0, ready: 0 }; const subs = new Set<() => void>(); const offs: (() => void)[] = []; let stopped = false;
  /* What is known of the shows on this device: the name in the user's words, for adults or not, how far it was watched. */
  const shows = new Map<number, { adult: boolean; progress: number; title: string; cover?: string } | null>(); const asked = new Set<number>(); const seenBy = new Map<string, Map<string, EpProgress>>(); let progressOf: typeof import('./epList').progressOf | null = null;
  const tell = (): void => { build(); for (const f of [...subs]) f(); };
  const learn = async (again = false): Promise<void> => {
    const mine = tasksFor(tasks, section); const ask: Promise<unknown>[] = []; const P = progressOf ??= (await import('./epList')).progressOf;
    const titleOf = section === 'anime' ? (await import('./anime')).titleOf : null;
    for (const key of new Set(mine.map(groupKey))) {
      if (again || !seenBy.has(key)) { const m = mine.find((x) => groupKey(x) === key)!.meta!; if (!seenBy.has(key)) seenBy.set(key, new Map()); ask.push(P(section === 'anime' ? { anilistId: m.anilistId! } : { imdbId: m.imdbId! }).then((p) => { seenBy.set(key, p); }).catch(() => undefined)); }
    }
    if (titleOf) for (const id of new Set(mine.map((x) => x.meta!.anilistId!))) if (again || !shows.has(id)) { if (!shows.has(id)) shows.set(id, null); ask.push(db.getMeta<{ v: Anime }>(`alm:${id}`).then((k) => { if (k?.v) shows.set(id, { adult: k.v.isAdult, progress: k.v.entry?.progress ?? 0, title: titleOf(k.v), cover: k.v.cover }); }).catch(() => undefined)); }
    if (ask.length) { await Promise.all(ask); if (!stopped) tell(); }
    // (Nothing kept of a show, so whether it is for adults is not known: asked once, while those are hidden.)
    const strange = section === 'anime' && getSettings().animeAdult !== true ? [...shows].filter(([id, k]) => !k && !asked.has(id)).map(([id]) => id).slice(0, 100) : []; if (!strange.length) return; for (const id of strange) asked.add(id);
    void import('../anilist').then((al) => al.mediaMany(strange)).then((xs) => { for (const a of xs) shows.set(a.id, { adult: a.isAdult, progress: a.entry?.progress ?? 0, title: titleOf!(a), cover: a.cover }); if (xs.length && !stopped) tell(); }).catch(() => undefined);
  };
  const groupKey = (x: Task): string => (section === 'anime' ? `al:${x.meta!.anilistId}` : x.meta!.imdbId!);
  function build(): void {
    hidden.waiting = hidden.downloading = hidden.ready = 0; const out: StageItem[] = []; const seen = section === 'tv' ? lib.seen() : {}; const adult = getSettings().animeAdult === true;
    for (const x of tasksFor(tasks, section)) {
      if (heldTasks.has(x.id)) continue; const m = x.meta!; const { stage, why } = stageOf(x); const show = section === 'anime' ? shows.get(m.anilistId!) : null; if (show?.adult && !adult) { hidden[stage]++; continue; }
      const group = groupKey(x); const played = seenBy.get(group); const vids = x.files.filter((f) => isVideo(f.path) && (f.priority > 0 || f.done > 0)); const many = stage === 'ready' && vids.length > 1;
      const watched = (ep: number | undefined): boolean => (section === 'anime' ? ep !== undefined && ((show?.progress ?? 0) >= ep || !!played?.get(String(ep))?.watched) : ep === undefined ? !!seen[m.imdbId!] : !!seen[`${m.imdbId}:${m.season}:${ep}`] || !!played?.get(`${m.season}:${ep}`)?.watched);
      const epName = (ep: number): string => (m.season !== undefined && section === 'tv' ? `${t('tvSeasonN', { n: localDigits(m.season) })} · ${t('episodeN', { n: localDigits(ep) })}` : t('episodeN', { n: localDigits(ep) }));
      const pack = vids.length > 1 ? vids.length : 0; const name = m.episode && !m.batch ? epName(m.episode) : section === 'tv' && m.season === undefined ? t('formatMovie') : `${m.season !== undefined ? `${t('tvSeasonN', { n: localDigits(m.season) })} · ` : ''}${pack ? t('stgEpN', { n: localDigits(pack) }) : m.season === undefined ? displayName(x) : ''}`.replace(/ · $/, '');
      const base = { id: x.id, stage, group, title: show?.title || m.title || displayName(x), ...(m.cover ?? show?.cover ? { cover: m.cover ?? show?.cover } : {}), unit: 'bytes' as const };
      const at = x.doneAt ?? x.addedAt; const order = (s: number | undefined, e: number | undefined): number => (s ?? 0) * 10000 + (e ?? 9999);
      if (many) { for (const f of vids) { const ep = episodeOfFile(x, f.index); out.push({ ...base, name: ep ? epName(ep) : f.path.split(/[\\/]/).pop()!, done: f.size, total: f.size, bytes: f.size, file: f.index, order: order(m.season, ep), ...(ep && section === 'anime' ? { no: ep } : {}), seen: watched(ep), at }); } continue; }
      const eta = steadyEta(x); const waits = retryLine(x, fmtEta);
      const text = x.state === 'failed' ? (x.error ? failureOf(x.error)?.text ?? plainEngineError(x.error) ?? x.error : undefined) : waits ?? (x.state === 'metadata' || x.state === 'checking' ? stateLabel(x.state) : x.state === 'downloading' && isStalled(x) ? t('stalled') : undefined);
      out.push({ ...base, name, ...(why ? { why } : {}), ...(text ? { whyText: text } : {}), done: x.done, total: x.total, bytes: stage === 'ready' ? x.total || x.done : x.total, order: order(m.season, m.episode), ...(section === 'anime' && m.episode && !m.batch ? { no: m.episode } : {}), ...(x.state === 'downloading' && x.downSpeed ? { speed: x.downSpeed } : {}), ...(eta !== undefined ? { eta } : {}), seen: stage === 'ready' && watched(m.batch ? undefined : m.episode), at });
    }
    items = out;
  }
  const take = (xs: Task[]): void => { tasks = xs; tell(); void learn(); };
  const byId = (id: string): Task | undefined => tasks.find((x) => x.id === id); const each = (ids: string[], f: (x: Task) => Promise<unknown>): Promise<unknown> => Promise.all(ids.map(byId).filter((x): x is Task => !!x).map(f));
  const again = (): void => { void learn(true); };
  return {
    async start() {
      tasks = await eng().list(); build(); await learn(); let off = eng().onChange(take); offs.push(() => off(), onEngineChange((e) => { off(); off = e.onChange(take); }), heldTasks.on(tell));
      for (const ev of ['kt-anime-watched', 'focus', 'hashchange']) { window.addEventListener(ev, again); offs.push(() => window.removeEventListener(ev, again)); } if (stopped) offs.forEach((f) => f()); return true;
    },
    stop() { stopped = true; offs.forEach((f) => f()); },
    items: () => items, hidden: () => hidden, on: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    pause: (ids) => each(ids, (x) => eng().pause(x.id)),
    // (Held for Wi-Fi or the battery and told to go on: it goes on anyway; one that cannot is asked for again, as the Downloads page does.)
    resume: (ids) => each(ids, (x) => eng().resume(x.id, !!x.heldBy).catch((e: unknown) => { if (x.state !== 'failed') throw e; return eng().remove(x.id, false).then(() => eng().add({ source: x.source, dir: x.dir, name: x.name, meta: x.meta })); })),
    // (Finished: the app's own question, with the files or without, and the library; else off the list, with its Undo.)
    remove(xs, label) { const ts = [...new Set(xs.map((x) => x.id))].map(byId).filter((x): x is Task => !!x); if (ts.some((x) => stageOf(x).stage === 'ready')) void import('./downloadsMenu').then((m) => m.removeSheet(ts)).catch(err); else removeWithUndo(ts, label); return null; },
    open(x) { const k = byId(x.id); if (k) void import('./player').then((m) => m.playTaskFile(k, x.file ?? biggest(k))).catch(err); },
    ...(eng().move ? { edge: async (ids: string[], front: boolean) => { for (const id of front ? [...ids].reverse() : ids) await eng().move!(id, front ? -2 : 2); } } : {}),
    page: (g) => showRoute(byId(g.items[0].id)?.meta),
    free: freeSpace,
  };
}
