// Settings → Player: «Skipping» (the skip buttons; auto-skip per kind, all off; the timestamp service's address,
// empty — none asked; how to press it: a computer's Enter and a gamepad, a phone's gamepad only) and «Next episode»
// (when the card shows: a share of the episode 97–100 % or minutes before the end 0–3.5; «Still watching?» and
// after how many episodes).
import { h, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { clearSegmentCache } from './segSources';
import { skipPrefs, segmentService, nextPrefs } from './skipPrefs';
import { NEXT_LIMITS, type NextPrefs } from './nextRules';
import type { SkipKind } from './segments';

const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, id?: string): HTMLElement => h('label', { class: 'row switch-row', ...(id ? { 'data-skip': id } : {}) }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const row = (label: string, control: Node, hint?: string): HTMLElement => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);

export function skipRows(pc: boolean, rerender: () => void): HTMLElement {
  const p = skipPrefs(); const s = getSettings().playerSkip ?? {};
  const setAuto = (k: SkipKind, v: boolean) => updateSettings({ playerSkip: { ...(getSettings().playerSkip ?? {}), auto: { ...(getSettings().playerSkip?.auto ?? {}), [k]: v } } });
  const kinds: [SkipKind, string][] = [['intro', t('autoSkipIntro')], ['recap', t('autoSkipRecap')], ['outro', t('autoSkipCredits')], ['preview', t('autoSkipPreview')]];
  const addr = h('input', { type: 'url', class: 'kt-seg-addr', dir: 'ltr', inputmode: 'url', spellcheck: 'false', placeholder: 'https://', value: segmentService(), 'aria-label': t('skipServiceLabel'),
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); updateSettings({ playerSkip: { ...(getSettings().playerSkip ?? {}), base: /^https?:\/\//i.test(v) ? v : '' } }); clearSegmentCache(); rerender(); } });
  return h('div', { class: 'kt-set-rows kt-skip-rows', 'data-plat': pc ? 'pc' : 'phone' },
    h('h4', null, t('skipGroup')),
    toggle(t('skipButtonsSetting'), p.buttons, (v) => { updateSettings({ playerSkip: { ...s, buttons: v } }); rerender(); }, t('skipButtonsHint'), 'buttons'),
    ...kinds.map(([k, label], i) => toggle(label, p.auto[k], (v) => setAuto(k, v), i === kinds.length - 1 ? t('autoSkipOnceHint') : undefined, k)),
    h('label', { class: 'field kt-seg-field' }, h('span', null, t('skipServiceLabel'), h('small', { class: 'src' }, t('skipServiceHint'))), addr),
    h('p', { class: 'hint kt-skip-keys' }, t(pc ? 'skipKeysPc' : 'skipKeysPhone')));
}

export function nextRows(rerender: () => void): HTMLElement {
  const p = nextPrefs();
  const set = (o: Partial<NextPrefs>) => { updateSettings({ playerNext: { ...(getSettings().playerNext ?? {}), ...o } }); rerender(); };
  const num = (label: string, k: 'percent' | 'minutes' | 'stillWatchingAfter', lim: { min: number; max: number; step: number }) =>
    row(label, h('input', { type: 'number', class: 'kt-buf-num', inputmode: 'decimal', dir: 'ltr', min: String(lim.min), max: String(lim.max), step: String(lim.step), value: String(p[k]), 'aria-label': label,
      onchange: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); if (Number.isFinite(v)) set({ [k]: Math.max(lim.min, Math.min(lim.max, v)) }); else rerender(); } }), t('nextRange', { min: localDigits(lim.min), max: localDigits(lim.max) }));
  return h('div', { class: 'kt-set-rows kt-next-rows' },
    h('h4', null, t('nextGroup')),
    row(t('nextCardWhen'), pickButton(t('nextCardWhen'), [['percent', t('nextCardPercent')], ['minutes', t('nextCardMinutes')]], p.mode, (v) => set({ mode: v as NextPrefs['mode'] }), t('close')), t('nextCardHint')),
    p.mode === 'minutes' ? num(t('nextCardMinutesLabel'), 'minutes', NEXT_LIMITS.minutes) : num(t('nextCardPercentLabel'), 'percent', NEXT_LIMITS.percent),
    toggle(t('stillWatchingSetting'), p.stillWatching, (v) => set({ stillWatching: v }), t('stillWatchingHint'), 'still'),
    ...(p.stillWatching ? [num(t('stillWatchingAfter'), 'stillWatchingAfter', NEXT_LIMITS.after)] : []));
}
