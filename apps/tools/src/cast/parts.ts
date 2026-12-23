// The two pieces the bar and the controls share: the styles, put in once, and the buttons that keep their left-to-right
// drawing in Arabic.
import { h, icon, iconButton } from '../ui/dom';
import { t } from '../i18n';
import css from './cast.css' with { type: 'text' };
import type { Cast } from './run';

export function styles(): void { if (!document.getElementById('kt-cast-css')) document.head.append(h('style', { id: 'kt-cast-css' }, css as string)); }
const NEXT = '<path d="M18 5v14"/><path d="M5 5l10 7-10 7z"/>';
export function nextButton(run: () => void): HTMLButtonElement { const b = iconButton('skipFwd', t('next'), run); b.querySelector('svg')!.innerHTML = NEXT; return b; }
export function playButton(run: () => void): { el: HTMLButtonElement; set(c: Cast): void } {
  const el = iconButton('play', t('play'), run); let was = '';
  return { el, set: (c) => {
    const k = c.wait ? 'wait' : c.video.paused ? 'play' : 'pause'; el.disabled = c.phase !== 'on'; if (k === was) return; was = k;
    const word = c.video.paused ? t('play') : t('pause'); el.setAttribute('aria-label', word); el.title = word; el.dataset.icon = k;
    el.replaceChildren(k === 'wait' ? h('span', { class: 'spinner tiny' }) : icon(k));
  } };
}
export const cover = (c: Cast, cls: string): HTMLElement => h('span', { class: cls, 'aria-hidden': 'true' }, c.art ? h('img', { src: c.art, alt: '' }) : icon('tv'));
