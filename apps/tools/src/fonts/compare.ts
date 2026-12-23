// Up to four fonts side by side in the same words: columns on a computer, one under the other on a phone; the line and
// its size changed for all at once.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { watchFaces } from './faces';
import { btn, sampleBar, sampleIn, sampleOf, toggleSubs } from './bits';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import { SIDES, type Ctx } from './ctx';

/** The fonts waiting to be compared, along the bottom of the page. */
export function tray(c: Ctx): { el: HTMLElement; draw(): void } {
  const el = h('div', { class: 'fp-tray', hidden: true });
  const draw = (): void => { el.hidden = !c.sides.length; if (el.hidden) return; el.replaceChildren(h('div', { class: 'fp-tray-names' }, ...c.sides.map((s) => h('span', { class: 'fp-side', 'data-side': s.id }, h('bdi', null, s.name), iconButton('close', `${t('fpCompareOut')}: ${s.name}`, () => c.toggleSide(s))))), btn('columns', t(c.sides.length > 1 ? 'fpCompare' : 'fpCompareMore'), 'fp-compare', () => openCompare(c), 'primary')); (el.lastElementChild as HTMLButtonElement).disabled = c.sides.length < 2; };
  return { el, draw };
}
export function openCompare(c: Ctx): void {
  let size = 34; const w = { x: null as ReturnType<typeof watchFaces> | null }; const sh = openSheet(t('fpCompare'), t('close'), { onClose: () => { w.x?.dispose(); offs(); } }); sh.el.classList.add('fp-compare');
  const grid = h('div', { class: 'fp-cells' }); const zoom = h('input', { type: 'range', class: 'fp-zoom', min: 18, max: 80, step: 2, value: size, 'aria-label': t('fpLetterSize'), oninput: (e: Event) => { size = Number((e.target as HTMLInputElement).value); grid.style.setProperty('--fp-size', `${size}px`); } });
  const draw = (): void => { if (!c.sides.length) { sh.close(); return; } grid.style.setProperty('--fp-size', `${size}px`); grid.dataset.n = String(Math.min(SIDES, c.sides.length));
    grid.replaceChildren(...c.sides.map((s) => { const scripts = s.scripts as ScriptName[]; const f = s.font && c.families().find((y) => y.files.some((z) => z.ref === s.font!.ref));
      return h('section', { class: 'fp-cell', 'data-side': s.id }, h('header', null, h('b', { dir: 'auto' }, s.name), iconButton('close', `${t('fpCompareOut')}: ${s.name}`, () => c.toggleSide(s))), s.font ? sampleOf(c, s.font, scripts, { cls: 'fp-wrap' }) : sampleIn(c, s.css ?? '', scripts, { cls: 'fp-wrap' }),
        f ? btn('subtitles', t('fpUseSubs'), 'fp-subs', () => void toggleSubs(c, f)) : !s.font ? btn('download', t('fpGet'), 'fp-get', async () => { const [m, T] = await Promise.all([import('../player/fontNet/tryout'), import('./tries')]); const x = m.triedFont(s.id); if (x && (await T.get(x))) { c.toggleSide(s); await c.reload(); } }) : null); })); w.x?.sync(); };
  const on = (): void => draw(); c.root.addEventListener('fp-line', on); c.root.addEventListener('fp-sides', on); const offs = (): void => { c.root.removeEventListener('fp-line', on); c.root.removeEventListener('fp-sides', on); };
  sh.body.append(h('div', { class: 'fp-compare-tools' }, sampleBar(c), h('label', { class: 'fp-zoom-box' }, h('span', { class: 'fp-zoom-a', 'aria-hidden': 'true' }, 'A'), zoom, h('span', { class: 'fp-zoom-a big', 'aria-hidden': 'true' }, 'A'))), grid); w.x = watchFaces(sh.el); draw(); void icon;
}
