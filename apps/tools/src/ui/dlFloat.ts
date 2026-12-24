// A download just started, shown where the user is instead of sending them to the Downloads page: a small floating
// bar with its name, its percentage and a thin line; several at once become one bar («Count: n») with their overall
// progress. Tapped, it goes to the Downloads; it leaves a moment after they finish, and a failure stays (with its
// reason) until seen. A download cancelled or removed leaves it. Hidden on the Downloads page itself. The old way —
// straight to the Downloads — is a setting (openDownloadsOnStart).
import { bottomBarTop } from './bottomBar';
import { h, icon, iconButton, toast } from './dom';
import { t, localDigits } from '../i18n';
import { progLine } from './progress';
import { getSettings } from '../settings';
import { navigate, parseRoute, sectionOfRoute } from '../router';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';

const ids = new Set<string>(); let el: HTMLElement | null = null; let off: (() => void) | null = null; let leaveTm = 0; let last: Task[] = []; let seenInList = new Set<string>();
// (The share's changed digits roll: ui/motion.ts, asked for with the first bar.)
let roll: typeof import('./motion').rollNodes | null = null;
const pct = (x: Task) => (x.state === 'done' ? 100 : x.total > 0 ? Math.round((x.done / x.total) * 100) : 0);
const onDownloads = () => sectionOfRoute(parseRoute()) === 'downloads';
const onRouteChange = () => { if (el) { el.hidden = onDownloads(); dock(); } };
// (AN3) Docked: a slim bar just above the bottom navigation (a computer's corner as before), the page given matching
// room at its end while it is shown — it never lies over the list.
function dock(): void {
  if (!el) return; const at = bottomBarTop();
  if (!document.documentElement.classList.contains('pc')) el.style.bottom = at < innerHeight ? `${Math.max(8, Math.round(innerHeight - at + 10))}px` : '';
  const hgt = el.hidden ? 0 : Math.round(el.getBoundingClientRect().height + 16);
  document.documentElement.style.setProperty('--dlf-h', `${hgt}px`); document.body.classList.toggle('has-dl-float', !el.hidden && hgt > 0);
}
function close(): void { window.removeEventListener('resize', dock); document.body.classList.remove('has-dl-float'); document.documentElement.style.removeProperty('--dlf-h'); off?.(); off = null; window.removeEventListener('hashchange', onRouteChange); window.clearTimeout(leaveTm); ids.clear(); seenInList = new Set(); const e = el; el = null; if (e) { e.classList.add('leaving'); setTimeout(() => e.remove(), 200); } }
function paint(tasks: Task[], real = true): void {
  if (!el) return; last = tasks;
  // (Seen in the engine's list once and gone from it since — cancelled, removed —: no longer followed.)
  if (real) for (const id of [...ids]) { if (tasks.some((x) => x.id === id)) seenInList.add(id); else if (seenInList.has(id)) { ids.delete(id); seenInList.delete(id); } }
  if (!ids.size) { close(); return; }
  const mine = tasks.filter((x) => ids.has(x.id)); if (!mine.length) return;
  const failed = mine.filter((x) => x.state === 'failed'); const ended = mine.every((x) => x.state === 'done' || x.state === 'seeding' || x.state === 'failed');
  const total = mine.reduce((s, x) => s + (x.total > 0 ? x.total : 0), 0); const done = mine.reduce((s, x) => s + (x.total > 0 ? Math.min(x.done, x.total) : 0), 0);
  const p = mine.length === 1 ? pct(mine[0]) : total ? Math.round((done / total) * 100) : 0;
  // («Starting…» until real progress comes — never a made-up «0 %» —; then «12 % · 34 MB of 280 MB»; several: «3 downloads · 41 %».)
  const started = mine.some((x) => x.total > 0 && x.done > 0);
  el.querySelector('.dlf-name')!.textContent = mine.length === 1 ? mine[0].name || t('downloadsSection') : t('dlfManyPct', { n: localDigits(mine.length), p: started ? `${localDigits(p)} %` : t('dlfStarting') });
  const why = failed[0]?.error ? String(failed[0].error).split('\n')[0].slice(0, 80) : '';
  const prog = mine.length === 1 ? progLine({ done: mine[0].done, total: mine[0].total }) : progLine({ done, total });
  const say = failed.length ? (why ? `${t('dlFloatFailed')} · ${why}` : t('dlFloatFailed')) : ended ? t('downloaded') : started ? prog : t('dlfStarting');
  { const p0 = el.querySelector('.dlf-pct')!; if (p0.textContent !== say) p0.replaceChildren(...(roll && !el.hidden ? roll(say, p0.textContent) : [say])); }
  (el.querySelector('.dlf-line i') as HTMLElement).style.width = `${Math.max(3, ended && !failed.length ? 100 : p)}%`;
  el.classList.toggle('failed', !!failed.length);
  window.clearTimeout(leaveTm); if (ended && !failed.length) leaveTm = window.setTimeout(close, 2500);
  dock();
}
/** A download (or several) added: the floating bar, or the Downloads page when the setting says so. */
export function downloadStarted(task: Pick<Task, 'id' | 'name'> | null, name?: string): void {
  if (getSettings().openDownloadsOnStart) { navigate('/'); return; }
  if (!task) { toast(t('taskAdded', { name: name ?? '' })); return; }
  ids.add(task.id);
  if (!el) {
    if (!roll) void import('./motion').then((m) => { roll = m.rollNodes; }).catch(() => undefined);
    el = h('div', { class: 'float-bar dl-float', role: 'status', 'aria-live': 'polite' },
      h('button', { type: 'button', class: 'dlf-main', onclick: () => { close(); navigate('/'); } }, icon('download'), h('span', { class: 'grow' }, h('span', { class: 'dlf-name', dir: 'auto' }, task.name || name || ''), h('small', { class: 'dlf-pct' }, '')), h('span', { class: 'dlf-line', 'aria-hidden': 'true' }, h('i'))),
      iconButton('close', t('close'), () => close()));
    document.body.append(el); onRouteChange(); window.addEventListener('resize', dock);
    window.addEventListener('hashchange', onRouteChange);
    off = getEngine().onChange((ts) => { onRouteChange(); paint(ts); });
  }
  paint(last.some((x) => x.id === task.id) ? last : [...last, { id: task.id, name: task.name || name || '', state: 'queued', done: 0, total: 0 } as unknown as Task], false);
}
/** Several downloads added at once (a model's files, a course's lessons). */
export function downloadsStarted(tasks: Pick<Task, 'id' | 'name'>[]): void { if (getSettings().openDownloadsOnStart) { navigate('/'); return; } for (const x of tasks) downloadStarted(x); }
