// The app's progress line (Tools 0.25.1): its own bar (indeterminate when the total is not known) and the words of
// progressText.ts, at most four updates a second, the numbers in figures of one width so they do not jump.
import { h } from './dom';
import { t, formatBytes, localDigits } from '../i18n';
import { progressText, throttled, type ProgState, type ProgWords } from './progressText';

export const progWords = (): ProgWords => ({ bytes: formatBytes, digits: (n) => localDigits(n), line: (pct, done, total) => t('dlProgressLine', { pct, done, total }), batch: (i, n) => t('dlBatchOf', { i, n }), pct: (p) => `\u2066${p} %\u2069` });
/** The words alone (a card's own line). */
export const progLine = (s: ProgState): string => progressText(s, progWords()).text;

export interface ProgressView { el: HTMLElement; set(s: ProgState): void; flush(): void; clear(): void }
export function progressView(label: string, extraClass = ''): ProgressView {
  const fill = h('i'); const bar = h('div', { class: 'task-bar kt-prog-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
  const words = h('span', { class: 'kt-prog-text', dir: 'auto' });
  const el = h('div', { class: `kt-prog${extraClass ? ` ${extraClass}` : ''}`, hidden: true }, words, bar);
  const draw = (s: ProgState) => {
    const r = progressText(s, progWords()); el.hidden = false; words.textContent = r.text;
    bar.classList.toggle('indeterminate', r.share === null);
    if (r.share === null) { bar.removeAttribute('aria-valuenow'); fill.style.width = ''; } else { const p = Math.round(r.share * 100); bar.setAttribute('aria-valuenow', String(p)); fill.style.width = `${p}%`; }
  };
  const set = throttled(draw, 250);
  return { el, set, flush: () => set.flush(), clear: () => { el.hidden = true; words.textContent = ''; } };
}
