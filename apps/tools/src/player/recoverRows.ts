// Settings → Player: the engine and recovery (Android: the engine and switching it after an error; a computer: the
// outside mpv when the in-app player fails) and Buffering (the in-app mpv on a phone, the outside mpv on a computer:
// each with its own ranges — buffer.ts). Nothing of one platform's shows on the other.
import { h, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { bufferLimits, clampBuffer, type BufferPlat, type BufferPrefs } from './buffer';

const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string): HTMLElement => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const row = (label: string, control: Node, hint?: string): HTMLElement => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const memGb = (): number | undefined => (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

/** The engine rows: Android's engine and switching; a computer's outside mpv. */
export function engineRows(plat: string, rerender: () => void): HTMLElement[] {
  const s = getSettings();
  if (plat === 'android') return [
    row(t('playerEngine'), pickButton(t('playerEngine'), [['auto', t('playerEngineAuto')], ['mpv', t('playerEngineMpv')], ['web', t('playerEngineWeb')]], s.playerEngine ?? 'auto', (v) => { updateSettings({ playerEngine: v as 'auto' }); rerender(); }, t('close')), (s.playerEngine ?? 'auto') === 'auto' ? t('playerEngineAutoHint') : t('playerEngineHint')),
    toggle(t('engineSwitchOnError'), s.engineSwitchOnError !== false, (v) => updateSettings({ engineSwitchOnError: v }), t('engineSwitchOnErrorHint')),
  ];
  if (plat === 'desktop') return [toggle(t('recoverExternalSetting'), s.recoverExternal !== false, (v) => updateSettings({ recoverExternal: v }), t('recoverExternalSettingHint'))];
  return [];
}

/** Buffering: off (mpv's own) or the three numbers, each kept within this platform's range. */
export function bufferRows(plat: string, rerender: () => void): HTMLElement | null {
  const bp: BufferPlat | null = plat === 'android' ? 'phone' : plat === 'desktop' ? 'pc' : null; if (!bp) return null;
  const b = clampBuffer(getSettings().playerBuffer, bp, memGb()); const L = bufferLimits(bp, memGb());
  const set = (o: Partial<BufferPrefs>) => { const next = clampBuffer({ ...b, ...o }, bp, memGb()); updateSettings({ playerBuffer: next }); rerender(); };
  const num = (label: string, k: 'cacheSecs' | 'readAhead' | 'cacheMb', unit: 'sec' | 'mb') => {
    const lim = k === 'cacheSecs' ? { ...L.cacheSecs, min: b.readAhead } : L[k];
    const input = h('input', { type: 'number', class: 'kt-buf-num', inputmode: 'numeric', dir: 'ltr', min: String(lim.min), max: String(lim.max), step: String(lim.step), value: String(b[k]), 'aria-label': label, onchange: (e: Event) => set({ [k]: Number((e.target as HTMLInputElement).value) }) });
    return row(label, input, t(unit === 'sec' ? 'bufferRangeSec' : 'bufferRangeMb', { min: localDigits(lim.min), max: localDigits(lim.max) }));
  };
  return h('div', { class: 'kt-buffer-rows', 'data-plat': bp },
    h('h4', null, t('bufferTitle')),
    toggle(t('bufferOn'), b.on, (v) => set({ on: v }), t(bp === 'phone' ? 'bufferHintPhone' : 'bufferHintPc')),
    ...(b.on ? [num(t('bufferReadAhead'), 'readAhead', 'sec'), num(t('bufferCacheSecs'), 'cacheSecs', 'sec'), num(t('bufferCacheMb'), 'cacheMb', 'mb')] : []));
}
