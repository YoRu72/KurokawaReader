// Settings → Player: recovery (a computer: the outside mpv when the in-app player fails; a phone has mpv only, nothing
// to choose) and Buffering (the in-app mpv on a phone, the outside mpv on a computer:
// each with its own ranges — buffer.ts). Nothing of one platform's shows on the other.
import { h, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { bufferLimits, bufferProfile, clampBuffer, BUFFER_SIZES, type BufferPlat, type BufferPrefs, type BufferSize } from './buffer';

const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string): HTMLElement => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const row = (label: string, control: Node, hint?: string): HTMLElement => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const memGb = (): number | undefined => (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

/** A computer's outside mpv. */
export function engineRows(plat: string): HTMLElement[] {
  const s = getSettings();
  if (plat === 'desktop') return [toggle(t('recoverExternalSetting'), s.recoverExternal !== false, (v) => updateSettings({ recoverExternal: v }), t('recoverExternalSettingHint'))];
  return [];
}

const SIZE_KEY = { auto: 'bufferAuto', small: 'bufferSmall', medium: 'bufferMedium', large: 'bufferLarge', max: 'bufferMax', custom: 'bufferCustom' } as const;
function sizePick(b: BufferPrefs, bp: BufferPlat, pick: (v: BufferSize) => void): HTMLElement {
  const of = (size: BufferSize): string | undefined => { const p = bufferProfile({ ...b, size }, bp, memGb()); return p ? t('bufferSizeOf', { secs: localDigits(p.cacheSecs), mb: localDigits(p.cacheMb) }) : undefined; };
  const el = pickButton(t('bufferSize'), BUFFER_SIZES.map((v) => { const o = of(v); return [v, o ? `${t(SIZE_KEY[v])} · ${o}` : t(SIZE_KEY[v])] as [BufferSize, string]; }), b.size, pick, t('close'));
  el.classList.add('kt-buf-size'); return el;
}
/** Buffering: a size — auto (mpv's own), small … max, each kept within this platform's range — or custom: the three numbers. */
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
    row(t('bufferSize'), sizePick(b, bp, (size) => set({ size })), t(bp === 'phone' ? 'bufferHintPhone' : 'bufferHintPc')),
    ...(b.size === 'custom' ? [num(t('bufferReadAhead'), 'readAhead', 'sec'), num(t('bufferCacheSecs'), 'cacheSecs', 'sec'), num(t('bufferCacheMb'), 'cacheMb', 'mb')] : []));
}
