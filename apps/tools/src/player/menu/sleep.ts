// The sleep timer in a phone's speed menu (speed.ts): the ready lengths, the viewer's own last one and the end of this
// episode or of the next; under them any length, by a slider with a step either side or typed; «Start timer», and while
// one runs its time left and «Cancel timer». A running timer's length is changed right there: it starts over with it.
// (The slider with − and + after REX Player's SleepTimerSheet.kt, Apache License 2.0; see NOTICE.md.)
import { h, iconButton } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { valueSlider } from '../../ui/valueSlider';
import { getPrefs, updatePrefs } from '../prefs';
import { SLEEP_SLIDER, SLEEP_TYPED, sleepChips, sleepLength, sleepStep, sleepUsed } from '../sleepRules';
import { formatRemaining } from '../pc/speedMenu';
import type { PlayerApi, SleepMode } from '../core';

const minutes = (n: number) => t('minutesN', { n: localDigits(n) });
/** A run of − or + sets a running timer once, when it rests: the chips would move under the finger otherwise. */
const REST_MS = 500;

/** The section's parts in their order, its heading first; `open`: the menu is still there. */
export function sleepSection(api: PlayerApi, open: () => boolean): HTMLElement[] {
  let drawn: SleepMode | null = null; let rest = 0;
  const running = (): number | null => { const m = api.sleep().mode; return typeof m === 'number' ? m : null; };
  const set = (m: SleepMode) => { window.clearTimeout(rest); if (typeof m === 'number') updatePrefs(sleepUsed(m)); api.setSleep(m); draw(); };

  const left = h('span', { class: 'kt-sleep-left', dir: 'ltr' });
  const head = h('h4', { class: 'kt-sleep-head' }, h('span', null, t('sleepTimer')), left);
  const chips = h('div', { class: 'chips kt-sleep-chips' });
  // (Isolated: «25 د» reads from the right in the value's left-to-right place.)
  const length = valueSlider({ label: t('sleepLength'), ...SLEEP_SLIDER, typed: true, typedRange: SLEEP_TYPED, value: sleepLength(getPrefs().sleepLast), format: (v) => `\u2068${minutes(v)}\u2069`, cls: 'kt-vs-sleep',
    onInput: () => ends(), onChange: (v) => { if (running() !== null) set(v); } });
  const step = (dir: 1 | -1) => {
    length.set(sleepStep(length.value(), dir)); ends(); window.clearTimeout(rest);
    if (running() !== null) rest = window.setTimeout(() => { if (api.root.isConnected && running() !== null) set(length.value()); }, REST_MS);
  };
  const less = iconButton('minus', `−${minutes(SLEEP_SLIDER.step)}`, () => step(-1)); const more = iconButton('plus', `+${minutes(SLEEP_SLIDER.step)}`, () => step(1));
  const ends = () => { const v = length.value(); less.toggleAttribute('disabled', v <= SLEEP_SLIDER.min); more.toggleAttribute('disabled', v >= SLEEP_TYPED.max); };
  const track = h('div', { class: 'kt-sleep-track' }); length.input.replaceWith(track); track.append(less, length.input, more);
  const start = h('button', { type: 'button', class: 'btn tonal kt-sleep-start', onclick: () => set(length.value()) }, t('sleepStart'));
  const cancel = h('button', { type: 'button', class: 'btn text kt-sleep-cancel', onclick: () => set('off') }, t('pcxCancelTimer'));

  function draw(): void {
    const s = api.sleep(); const now = running(); drawn = s.mode;
    const chip = (mode: SleepMode, label: string) => h('button', { type: 'button', class: 'chip' + (s.mode === mode ? ' on' : ''), 'aria-pressed': String(s.mode === mode), onclick: () => set(mode) }, label);
    chips.replaceChildren(...sleepChips(getPrefs().sleepOwn, now).map((n) => chip(n, minutes(n))), chip('ep', t('pcxSleepEp')), chip('ep2', t('pcxSleepEp2')));
    if (now !== null) length.set(now); ends();
    start.hidden = now !== null; cancel.hidden = s.mode === 'off';
    left.textContent = s.remainingMs !== null && s.mode !== 'off' ? formatRemaining(s.remainingMs) : '';
  }
  // (The time left each second; drawn anew when the timer ended or was changed elsewhere.)
  const iv = window.setInterval(() => {
    if (!open()) { window.clearInterval(iv); return; }
    const s = api.sleep(); if (s.mode !== drawn) draw(); else if (s.remainingMs !== null) left.textContent = formatRemaining(s.remainingMs);
  }, 1000);
  draw();
  return [head, chips, length.el, h('div', { class: 'row-actions kt-sleep-acts' }, start, cancel)];
}
