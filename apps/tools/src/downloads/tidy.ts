// (AN3) The folder layout kept without a manual step, and its root watched:
//  • a show's or a film's download that FINISHED (and is not seeding) is tidied into its folder by itself — the
//    batch's wrapper dropped, extras under Extras/ — with the same verified, never-overwriting move as «Move existing
//    downloads»; what moved is remembered (the task's paths, the episode index), Undo from the task's page. One still
//    seeding waits («Will be tidied when seeding ends», or «Stop seeding and tidy now»). Engines that placed the files
//    at add time (the phone's libtorrent, the computer's aria2 through index-out) leave nothing to move.
//  • the layout's root gone (an unplugged drive, a removed folder): the downloads writing under it paused, a bar
//    says so with «Choose another folder» and «Try again»; resumed when it is back — never written elsewhere.
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { layoutNow, tidyOff, planTaskOf, shellFs, noteRelocated, rootAvailable } from './layoutRuntime';
import { planMove, runMove, undoItems, type MoveItem } from './layout';

const TKEY = 'kt.dl.tidied';
export interface Tidied { at: number; dest?: string; items: MoveItem[]; failed?: number; undone?: boolean }
export const tidiedAll = (): Record<string, Tidied> => { try { return JSON.parse(localStorage.getItem(TKEY) ?? '{}') as Record<string, Tidied>; } catch { return {}; } };
const keep = (m: Record<string, Tidied>) => { const ks = Object.keys(m).sort((a, b) => m[b].at - m[a].at); for (const k of ks.slice(500)) delete m[k]; try { localStorage.setItem(TKEY, JSON.stringify(m)); } catch { /* full */ } };
export const tidiedOf = (id: string): Tidied | undefined => tidiedAll()[id];
/** A download the tidy is for: a show's episode or batch, a film, their subtitles. */
export const tidyable = (x: Task): boolean => !!(x.meta?.anilistId || x.meta?.imdbId) && x.kind !== 'video';
const busy = new Set<string>();
/** One download tidied now (it must be finished: done, or paused with every chosen file complete). */
export async function tidyTask(x: Task, force = false): Promise<Tidied | null> {
  if (busy.has(x.id) || !layoutNow()) return null; busy.add(x.id);
  try {
    const complete = x.files.length > 0 && x.files.every((f) => f.priority === 0 || (f.size > 0 && f.done >= f.size));
    if (!(x.state === 'done' || (force && complete))) return null;
    const pt = await planTaskOf({ ...x, state: 'done' }); const plan = planMove([pt]);
    const rec: Tidied = { at: Date.now(), dest: pt.dest, items: [] };
    if (plan.items.length) { const fs = await shellFs(); if (!fs) return null; const r = await runMove(plan.items, fs); noteRelocated(r.moved); rec.items = r.moved; rec.failed = r.failed.length; }
    const all = tidiedAll(); all[x.id] = rec; keep(all); window.dispatchEvent(new CustomEvent('kt-tidied', { detail: { id: x.id } }));
    return rec;
  } finally { busy.delete(x.id); }
}
/** Undo: the tidied files moved back; the download not tidied again by itself. */
export async function undoTidy(id: string): Promise<number> {
  const rec = tidiedOf(id); if (!rec?.items.length) return 0; const fs = await shellFs(); if (!fs) return 0;
  const back = await runMove(undoItems({ moved: rec.items, failed: [] }), fs); noteRelocated(back.moved.map((x) => ({ ...x, to: x.from })), true);
  const all = tidiedAll(); all[id] = { ...rec, items: [], undone: true }; keep(all); window.dispatchEvent(new CustomEvent('kt-tidied', { detail: { id } }));
  return back.moved.length;
}
/** «Stop seeding and tidy now»: paused (it no longer seeds), then moved. */
export async function stopSeedingAndTidy(x: Task): Promise<Tidied | null> {
  await getEngine().pause(x.id).catch(() => undefined);
  const now = (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === x.id) ?? x; return tidyTask(now, true);
}
async function onTasks(ts: Task[]): Promise<void> {
  if (tidyOff() || !layoutNow()) return; const done = tidiedAll();
  for (const x of ts) if (x.state === 'done' && tidyable(x) && !done[x.id] && !busy.has(x.id)) await tidyTask(x).catch(() => null);
}

/* ---------- the root watched ---------- */
const PKEY = 'kt.dl.rootPaused'; let bar: HTMLElement | null = null;
const pausedIds = (): string[] => { try { return JSON.parse(localStorage.getItem(PKEY) ?? '[]') as string[]; } catch { return []; } };
const under = (dir: string, root: string): boolean => { const n = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); return n(dir) === n(root) || n(dir).startsWith(`${n(root)}/`); };
/** The root checked now: gone → the downloads under it paused and said; back → resumed. */
export async function guardRoot(): Promise<void> {
  const l = layoutNow(); const root = l?.root; if (!root) { hideBar(); return; }
  const ok = await rootAvailable(root, true); const eng = getEngine(); const ts = await eng.list().catch(() => [] as Task[]);
  if (!ok) {
    const victims = ts.filter((x) => ['downloading', 'queued', 'metadata', 'checking'].includes(x.state) && under(x.dir, root));
    for (const x of victims) await eng.pause(x.id).catch(() => undefined);
    const ids = [...new Set([...pausedIds(), ...victims.map((x) => x.id)])]; try { localStorage.setItem(PKEY, JSON.stringify(ids)); } catch { /* full */ }
    showBar(root, ids.length);
  } else {
    const ids = pausedIds(); if (ids.length) { for (const id of ids) if (ts.some((x) => x.id === id && x.state === 'paused')) await eng.resume(id).catch(() => undefined); try { localStorage.removeItem(PKEY); } catch { /* none */ } }
    hideBar();
  }
}
function showBar(root: string, n: number): void {
  const text = `${t('dlRootGone', { dir: root })}${n ? ` · ${t('dlRootPaused', { n: localDigits(n) })}` : ''}`;
  if (bar) { bar.querySelector('.rg-text')!.textContent = text; return; }
  bar = h('div', { class: 'float-bar root-gone-bar', role: 'alert' }, icon('alert'), h('span', { class: 'grow rg-text', dir: 'auto' }, text),
    h('button', { type: 'button', class: 'btn text small', onclick: () => void guardRoot() }, t('dlRootRetry')),
    h('button', { type: 'button', class: 'btn tonal small', onclick: () => navigate('/settings/downloads') }, t('dlRootChoose')));
  document.body.append(bar);
}
function hideBar(): void { bar?.remove(); bar = null; }

let started = false;
export function startTidy(): void {
  if (started) return; started = true;
  getEngine().onChange((ts) => void onTasks(ts));
  void guardRoot();
  // (No timer ticking while nothing shows: the folder is looked at again when the app comes back to the front, and — as above — whenever the downloads change.)
  let last = Date.now(); const again = () => { if (document.hidden || Date.now() - last < 5000) return; last = Date.now(); void guardRoot(); };
  document.addEventListener('visibilitychange', again); window.addEventListener('focus', again);
}
