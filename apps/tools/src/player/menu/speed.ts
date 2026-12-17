// A phone's speed and sleep-timer menu (another player's PlaybackSpeed and SleepTimer sheets, with the computer's
// sleep choices): the speed now, large; a slider from 0.1× to 4× with a step either side; the presets; «Keep the pitch»
// (a switch); the speed made the default for every video. The sleep timer: minutes, the end of this episode or of the
// next, the time left while one runs, and «Cancel timer». Opened by the bar's speed chip and the tools' sleep timer.
import { h, icon, iconButton, onLongPress } from '../../ui/dom';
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
    // (REX's PlaybackSpeedSheet: a preset held goes in or out of the speed button's cycle — marked with a dot; the speed
    // now added as a preset or taken off.)
    const P = getPrefs(); const cyc = P.speedCycle ?? [];
    const inCyc = (x: number) => cyc.some((y) => Math.abs(y - x) < 0.001);
    presets.replaceChildren(...P.speedPresets.filter((x) => x >= SPEED_LO && x <= SPEED_HI).map((x) => {
      const b = h('button', { type: 'button', class: 'chip' + (Math.abs(x - v) < 0.001 ? ' on' : '') + (inCyc(x) ? ' kt-cyc' : ''), 'aria-pressed': String(Math.abs(x - v) < 0.001), 'data-speed': String(x), title: inCyc(x) ? t('speedInCycle') : '', onclick: () => { api.setSpeed(x); paint(); } }, `${localDigits(x)}×`);
      onLongPress(b, () => { const now = getPrefs().speedCycle ?? []; const next = inCyc(x) ? now.filter((y) => Math.abs(y - x) >= 0.001) : [...now, x].sort((a, c) => a - c); if (!next.length) return; updatePrefs({ speedCycle: next }); api.redraw(); paint(); });
      return b; }));
    const has = P.speedPresets.some((x) => Math.abs(x - v) < 0.001);
    presetAct.replaceChildren(icon(has ? 'minus' : 'plus'), t(has ? 'speedRemovePreset' : 'speedAddPreset', { s: localDigits(v) })); presetAct.disabled = has && P.speedPresets.length < 2;
  };
  const presetAct = h('button', { type: 'button', class: 'btn text small kt-speed-preset', onclick: () => { const v = api.speed(); const l = getPrefs().speedPresets; const has = l.some((x) => Math.abs(x - v) < 0.001);
    updatePrefs({ speedPresets: has ? l.filter((x) => Math.abs(x - v) >= 0.001) : [...l, Math.round(v * 100) / 100].sort((a, b) => a - b), ...(has ? { speedCycle: (getPrefs().speedCycle ?? []).filter((x) => Math.abs(x - v) >= 0.001) } : {}) }); paint(); } }) as HTMLButtonElement;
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
    slider.el, presets, h('p', { class: 'hint kt-speed-cychint' }, t('speedCycleHint')), h('div', { class: 'row-actions' }, presetAct), h('label', { class: 'row switch-row' }, h('span', null, t('pitchCorrection')), pitch), h('div', { class: 'row-actions' }, asDefault),
    sleepHead, sleepBox, cancel);
  if (at === 'sleep') requestAnimationFrame(() => sleepHead.scrollIntoView({ block: 'start' }));
}
