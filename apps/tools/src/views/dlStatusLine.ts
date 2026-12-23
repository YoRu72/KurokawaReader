// A phone's Downloads page says how it goes on one slim line — the speeds, how many run and wait, the limit when there is
// one, the room left; nothing running, the folder downloads go to — and a tap opens what can be set there
// (downloadsSpeed.ts). The line is one button that stays while its words change, so a tap is never lost between draws.
import { h, icon } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';

export interface StatusFacts { down: number; up: number; act: number; queued: number; lim: number; free: number; folder: string }

export function statusLine(open: () => void): { el: HTMLButtonElement; draw(f: StatusFacts): void } {
  const el = h('button', { type: 'button', class: 'dl-line', 'aria-haspopup': 'dialog', title: t('dlLineTitle'), onclick: open }) as HTMLButtonElement;
  const per = (n: number) => t('perSecond', { n: formatBytes(n) });
  // («2 active · 1 queued» in two pieces: where there is no room for both, the second goes whole, not cut.)
  const counts = (x: string) => x.split(' · ').flatMap((p, i) => (i ? [' ', h('span', null, '· ' + p)] : [h('span', null, p)]));
  const draw = (f: StatusFacts) => {
    const busy = f.act > 0 || f.queued > 0 || f.down > 0 || f.up > 0;
    el.replaceChildren(...[
      busy ? h('span', { class: 'sb down', title: t('sbTotalDown') }, icon('arrowDown'), h('b', { dir: 'ltr' }, per(f.down))) : h('span', { class: 'sb dl-folder' }, icon('folder'), h('b', { dir: 'auto' }, f.folder)),
      busy && f.up ? h('span', { class: 'sb', title: t('sbTotalUp') }, icon('arrowUp'), h('b', { dir: 'ltr' }, per(f.up))) : null,
      busy ? h('span', { class: 'sb dl-counts' }, ...counts(t('sbActive', { a: localDigits(f.act), q: localDigits(f.queued) }))) : null,
      h('span', { class: 'grow' }),
      f.lim ? h('span', { class: 'sb on' }, icon('flash'), h('b', { dir: 'ltr' }, per(f.lim))) : f.free >= 0 ? h('span', { class: 'sb dl-free' }, t('sbFree', { size: formatBytes(f.free) })) : null,
      icon('chevronDown')].filter((x): x is NonNullable<typeof x> => !!x));
  };
  return { el, draw };
}
