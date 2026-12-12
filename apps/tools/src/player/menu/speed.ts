// A phone's speed and sleep-timer menu (another player's PlaybackSpeed and SleepTimer sheets, with the computer's
// sleep choices): the speed now, large; a slider from 0.1× to 4× with a step either side; the presets; «Keep the pitch»
// (a switch); the speed made the default for every video. The sleep timer: minutes, the end of this episode or of the
// next, the time left while one runs, and «Cancel timer». Opened by the bar's speed chip and the tools' sleep timer.
import { h, icon, iconButton } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs } from '../prefs';
import { valueSlider, fmt } from '../../ui/valueSlider';
import { openMenu } from './host';
import { formatRemaining } from '../pc/speedMenu';
import type { PlayerApi, SleepMode } from '../core';

/** The slider's ends (another player's sheet). */
export const SPEED_LO = 0.1; export const SPEED_HI = 4;
/** The sleep timer's minutes. */
export const SLEEP_MINUTES = [15, 30, 45, 60, 90, 120];

export function phoneSpeedMenu(api: PlayerApi, at: 'speed' | 'sleep' = 'speed'): void {
  const m = openMenu(t('pcxSpeedSleep'), { id: 'speed', size: 'tall' });
  const out = h('b', { class: 'kt-speed-now', dir: 'ltr' });
  const slider = valueSlider({ label: t('playbackSpeed'), min: SPEED_LO, max: SPEED_HI, step: 0.05, value: api.speed(), def: 1, format: fmt.times, typed: true, cls: 'kt-vs-speed', onInput: (v) => { api.setSpeed(v); paint(); } });
  const step = (d: number) => { api.setSpeed(Math.max(SPEED_LO, Math.min(SPEED_HI, Math.round((api.speed() + d) * 100) / 100))); paint(); };
  const presets = h('div', { class: 'chips kt-speed-chips', dir: 'ltr' });
  const paint = () => {
    const v = api.speed(); out.textContent = `${localDigits(v)}×`; slider.set(v);
    presets.replaceChildren(...getPrefs().speedPresets.filter((x) => x >= SPEED_LO && x <= SPEED_HI).map((x) => h('button', { type: 'button', class: 'chip' + (Math.abs(x - v) < 0.001 ? ' on' : ''), 'aria-pressed': String(Math.abs(x - v) < 0.001), onclick: () => { api.setSpeed(x); paint(); } }, `${localDigits(x)}×`)));
  };
  const pitch = h('input', { type: 'checkbox', role: 'switch', checked: getPrefs().pitchCorrection, onchange: () => { updatePrefs({ pitchCorrection: pitch.checked }); api.video.preservesPitch = pitch.checked; } }) as HTMLInputElement;
  const asDefault = h('button', { type: 'button', class: 'btn tonal small kt-speed-default', onclick: () => { updatePrefs({ defaultSpeed: api.speed() }); asDefault.replaceChildren(icon('check'), t('speedDefaultSet', { s: localDigits(api.speed()) })); } }, t('speedMakeDefault'));
  // ---- the sleep timer
  const sleepBox = h('div', { class: 'chips kt-sleep-chips' }); const left = h('span', { class: 'kt-sleep-left', dir: 'ltr' });
  const cancel = h('button', { type: 'button', class: 'btn text kt-sleep-cancel', onclick: () => { api.setSleep('off'); drawSleep(); } }, t('pcxCancelTimer'));
  const drawSleep = () => {
    const s = api.sleep(); const chip = (mode: SleepMode, label: string) => h('button', { type: 'button', class: 'chip' + (s.mode === mode ? ' on' : ''), 'aria-pressed': String(s.mode === mode), onclick: () => { api.setSleep(mode); drawSleep(); } }, label);
    sleepBox.replaceChildren(...SLEEP_MINUTES.map((n) => chip(n, t('minutesN', { n: localDigits(n) }))), chip('ep', t('pcxSleepEp')), chip('ep2', t('pcxSleepEp2')));
    cancel.hidden = s.mode === 'off'; left.textContent = s.remainingMs !== null && s.mode !== 'off' ? formatRemaining(s.remainingMs) : '';
  };
  const iv = window.setInterval(() => { if (!m.el.isConnected) { window.clearInterval(iv); return; } const s = api.sleep(); if (s.remainingMs !== null) left.textContent = formatRemaining(s.remainingMs); }, 1000);
  paint(); drawSleep();
  const sleepHead = h('h4', { class: 'kt-sleep-head' }, h('span', null, t('sleepTimer')), left);
  m.body.append(h('div', { class: 'kt-speed-head', dir: 'ltr' }, iconButton('minus', '−0.05', () => step(-0.05)), out, iconButton('plus', '+0.05', () => step(0.05))),
    slider.el, presets, h('label', { class: 'row switch-row' }, h('span', null, t('pitchCorrection')), pitch), h('div', { class: 'row-actions' }, asDefault),
    sleepHead, sleepBox, cancel);
  if (at === 'sleep') requestAnimationFrame(() => sleepHead.scrollIntoView({ block: 'start' }));
}
