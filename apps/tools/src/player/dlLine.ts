// A download coming while it plays (a stream): one slim line under the player's title row — percent, speed, «n of m»,
// the peers when the engine knows them — shown with the controls (hidden with them, in the picture-in-picture too);
// finished: «Downloaded» for a moment, then gone (a stream's own says it in loadedPill.ts alone). Numbers are isolated so they read the same in right-to-left.
import { h } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import type { Task } from '../engine/types';
import { isMade } from './streamMade';

export function downloadLine(top: HTMLElement, task: Task, gone: () => boolean, offs: (() => void)[]): void {
  const dlLine = h('div', { class: 'kt-dl', hidden: true, role: 'status', 'aria-live': 'off' }); top.append(dlLine);
  let doneAt = 0; let doneTm = 0; const tid = task.id;
  const num = (txt: string) => h('bdi', { dir: 'ltr' }, txt);
  const paintDl = (x: Task | undefined) => {
    if (!x || gone() || doneAt) return;
    const total = Number.isFinite(x.total) && x.total > 0 ? x.total : 0; const got = Number.isFinite(x.done) && x.done > 0 ? (total ? Math.min(x.done, total) : x.done) : 0;
    if (x.state === 'done' || x.state === 'seeding') { doneAt = Date.now(); if (isMade(tid, x)) { dlLine.hidden = true; return; } dlLine.replaceChildren(h('span', null, t('downloaded'))); dlLine.hidden = false; doneTm = window.setTimeout(() => { dlLine.hidden = true; }, 2500); return; }
    const parts: (HTMLElement | string)[] = [];
    if (total) parts.push(num(`${localDigits(Math.max(0, Math.min(100, Math.floor((got / total) * 100))))}%`));
    if (Number.isFinite(x.downSpeed) && x.downSpeed > 0) parts.push(h('span', null, `\u2068${t('perSecond', { n: formatBytes(x.downSpeed) })}\u2069`));
    if (total) parts.push(h('span', null, ...t('dlOfTotal', { a: '\u0001', b: '\u0002' }).split(/(\u0001|\u0002)/).map((seg) => (seg === '\u0001' ? num(formatBytes(got)) : seg === '\u0002' ? num(formatBytes(total)) : seg))));
    if (x.kind === 'torrent' && typeof x.peers === 'number' && Number.isFinite(x.peers)) parts.push(h('bdi', null, t('peersN', { n: localDigits(Math.max(0, x.peers)) })));
    dlLine.replaceChildren(...parts.flatMap((el, i) => (i ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), el] : [el]))); dlLine.hidden = !parts.length;
  };
  void import('../engine').then(({ getEngine }) => { if (gone()) return; const eng = getEngine(); void eng.list().then((ts) => paintDl(ts.find((y) => y.id === tid))).catch(() => undefined); const un = eng.onChange((ts) => paintDl(ts.find((y) => y.id === tid))); offs.push(un, () => window.clearTimeout(doneTm)); });
}
