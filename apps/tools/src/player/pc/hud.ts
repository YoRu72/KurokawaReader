// A computer's volume and speed cards (another player's indicators): a glass card at the top of the picture, 256 px
// wide, for 1.2 s after a key or the wheel changed the volume or the speed — the icon, the word, the value and a bar
// (the volume's marked at 100 % with the boost on, the speed's at 1×); one card at a time. Space held: a pill
// «2× speed» there instead while it is held. The volume past 100 % in the accent colour. Bars read left to right in
// every language.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { pcIcon } from './icons';
import { NORMAL_FRACTION, fractionFromValue } from './volume';

export const HUD_MS = 1200;
export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;
const speedFraction = (r: number) => (Math.max(SPEED_MIN, Math.min(SPEED_MAX, r)) - SPEED_MIN) / (SPEED_MAX - SPEED_MIN);
/** A speed as written: «1.25×». */
export const rateText = (r: number): string => `${localDigits(Number(r.toFixed(2)))}×`;

export interface Hud { volume(v: number, muted: boolean, max: number): void; speed(rate: number): void; hold(rate: number | null): void }

export function pcHud(root: HTMLElement): Hud {
  const card = (cls: string) => {
    const ic = h('span', { class: 'pcx-hud-ic' }); const word = h('span', { class: 'pcx-hud-word', dir: 'auto' }); const val = h('span', { class: 'pcx-hud-val' });
    const fill = h('i', { class: 'pcx-hud-fill' }); const mark = h('i', { class: 'pcx-hud-mark' });
    const el = h('div', { class: `pcx-hud ${cls}`, dir: 'ltr', 'aria-hidden': 'true' }, ic, h('span', { class: 'pcx-hud-body' }, h('span', { class: 'pcx-hud-line' }, word, val), h('span', { class: 'pcx-hud-track' }, fill, mark)));
    return { el, ic, word, val, fill, mark };
  };
  const vol = card('pcx-hud-vol'); const spd = card('pcx-hud-speed');
  const pill = h('div', { class: 'pcx-hold', dir: 'auto', role: 'status' });
  const live = h('div', { class: 'pcx-sr', role: 'status', 'aria-live': 'polite' });
  root.append(vol.el, spd.el, pill, live);
  let timer = 0; let holding = false;
  const show = (c: typeof vol | null) => { window.clearTimeout(timer); vol.el.classList.toggle('on', c === vol && !holding); spd.el.classList.toggle('on', c === spd && !holding); if (c) timer = window.setTimeout(() => c.el.classList.remove('on'), HUD_MS); };
  return {
    volume(v, muted, max) {
      const m = Math.max(1, max); const x = Math.max(0, Math.min(m, v)); const off = muted || x <= 0; const boosting = m > 1 && !off && x > 1.001;
      vol.ic.replaceChildren(pcIcon(off ? 'volumeX' : x < 0.5 ? 'volume1' : 'volume', 26, 2.1)); vol.word.textContent = t('volume');
      vol.val.textContent = off ? t('pcxMuted') : `${localDigits(Math.round(x * 100))}%`;
      vol.fill.style.width = `${off ? 0 : fractionFromValue(x, m) * 100}%`; vol.mark.hidden = m <= 1; vol.mark.style.left = `${NORMAL_FRACTION * 100}%`;
      vol.el.classList.toggle('boosting', boosting); live.textContent = vol.val.textContent; show(vol);
    },
    speed(rate) {
      spd.ic.replaceChildren(pcIcon('gauge', 26, 2.1)); spd.word.textContent = t('speed');
      spd.val.textContent = Math.abs(rate - 1) < 0.01 ? t('pcxNormal') : rateText(rate);
      spd.fill.style.width = `${speedFraction(rate) * 100}%`; spd.mark.style.left = `${speedFraction(1) * 100}%`; live.textContent = spd.val.textContent; show(spd);
    },
    hold(rate) {
      holding = rate !== null; pill.classList.toggle('on', holding);
      if (holding) { pill.replaceChildren(h('b', { dir: 'ltr' }, `${localDigits(Number(rate!.toFixed(2)))}×`), h('span', null, t('pcxHoldSpeed'))); show(null); }
    },
  };
}
