// The Downloads line's sheet on a phone: how fast it goes now and the room left, slow mode and the limits, and the folder
// downloads go to (downloadsFolder.ts). Loaded on its first tap.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { getEngine } from '../engine';
import { getSettings, updateSettings } from '../settings';
import type { Task } from '../engine/types';

export interface SpeedHost { tasks(): Task[]; folder(): string; path(): string; free(): number; next(): string | null; saving(): void }

/** The downloads held to a gentle speed, and back to what they were held to before. */
export function setSlow(on: boolean): void {
  const s = getSettings(); if (!!s.slowMode === on) return;
  const limits = s.slowMode ? (s.slowMode.prev ?? { down: 0, up: 0 }) : { down: 512 * 1024, up: 64 * 1024 };
  updateSettings({ limits, slowMode: on ? { prev: s.limits } : undefined }); void getEngine().setLimits?.(limits); window.dispatchEvent(new CustomEvent('kt:limits'));
}

export function speedSheet(host: SpeedHost): void {
  const eng = getEngine(); const sh = openSheet(t('dlLineTitle'), t('close'), { onClose: () => { off(); window.removeEventListener('kt:limits', limits); } });
  sh.el.classList.add('dl-speed'); const per = (n: number) => t('perSecond', { n: formatBytes(n) });
  const fig = (ic: string, name: string) => { const b = h('b', { dir: 'ltr' }); return { el: h('div', { class: 'fig' }, h('small', null, icon(ic), name), b), set: (s: string) => { if (b.textContent !== s) b.textContent = s; } }; };
  const down = fig('arrowDown', t('dlDownNow')), up = fig('arrowUp', t('dlUpNow')), room = fig('folder', t('dlRoomLeft')); const line = h('p', { class: 'hint fig-line' });
  const paint = () => {
    const xs = host.tasks(); down.set(per(xs.reduce((a, x) => a + (x.downSpeed || 0), 0))); up.set(per(xs.reduce((a, x) => a + (x.upSpeed || 0), 0)));
    const f = host.free(); room.el.hidden = f < 0; if (f >= 0) room.set(formatBytes(f));
    const act = xs.filter((x) => x.state === 'downloading' || x.state === 'metadata' || x.state === 'checking').length; const wait = xs.filter((x) => x.state === 'queued').length; const next = host.next();
    line.textContent = [t('sbActive', { a: localDigits(act), q: localDigits(wait) }), next ? t('sbNext', { time: next }) : ''].filter(Boolean).join(' · ');
  };
  const slow = h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'slow', onchange: () => { setSlow(slow.checked); if (slow.checked) toast(t('slowModeOnToast')); } }) as HTMLInputElement;
  const field = (key: 'down' | 'up') => {
    const i = h('input', { type: 'number', class: 'input', min: '0', step: '64', inputmode: 'numeric', dir: 'ltr', 'data-limit': key, onchange: () => { const l = { ...getSettings().limits, [key]: Math.max(0, Math.round(Number(i.value) || 0)) * 1024 }; updateSettings({ limits: l, slowMode: undefined }); void eng.setLimits?.(l); window.dispatchEvent(new CustomEvent('kt:limits')); } }) as HTMLInputElement;
    return i;
  };
  const fd = field('down'), fu = field('up');
  const limits = () => { const s = getSettings(); slow.checked = !!s.slowMode; fd.value = String(Math.round(s.limits.down / 1024)); fu.value = String(Math.round(s.limits.up / 1024)); };
  const limRow = (name: string, i: HTMLInputElement) => h('label', { class: 'lk-row' }, h('span', { class: 'grow' }, name, h('small', null, h('bdi', null, 'KB/s'), ` · 0 = ${t('unlimited')}`)), i);
  sh.body.append(h('div', { class: 'figs' }, down.el, up.el, room.el), line,
    ...(eng.can.limits ? [h('div', { class: 'lk-card' }, h('label', { class: 'lk-row switch-row' }, h('span', { class: 'grow' }, t('slowModeOn'), h('small', null, `${per(512 * 1024)} · ${per(64 * 1024)}`)), slow), limRow(t('downLimit'), fd), limRow(t('upLimit'), fu))] : []),
    h('div', { class: 'lk-card' }, h('button', { type: 'button', class: 'lk-row dl-folder', 'aria-label': t('dlSavingTo', { folder: host.path() || host.folder() }), onclick: () => { sh.close(); host.saving(); } }, icon('folder'), h('span', { class: 'grow' }, t('dlSavingToTitle'), h('small', { dir: 'auto' }, host.folder())), h('span', { class: 'lk-go' }, icon('chevronRight')))));
  const off = eng.onChange(() => paint()); window.addEventListener('kt:limits', limits); limits(); paint();
}
