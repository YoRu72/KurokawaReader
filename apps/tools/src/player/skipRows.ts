// Settings → Player: «Skipping» (the skip buttons; auto-skip per kind, all off; the timestamp service's address,
// empty — the built-in one, its switch alone turning it off; the TV and film services and a key of one's own for one; how to press it: a computer's Enter and a gamepad, a phone's gamepad only) and «Next episode»
// (when the card shows: a share of the episode 97–100 % or minutes before the end 0–3.5; «Still watching?» and
// after how many episodes).
import { h, pickButton, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { clearSegmentCache } from './segSources';
import { skipPrefs, skipButtonsOn, nextPrefs, DEFAULT_SKIP_SOURCE, customSkipSource, skipServicesOn, skipServiceKey } from './skipPrefs';
import { NEXT_LIMITS, type NextPrefs } from './nextRules';
import type { SkipKind } from './segments';
import { offerUndo } from '../ui/undo';
import { getPrefs, updatePrefs } from './prefs';
import { audioRoute } from './subsyncRun';
import { findBySoundOn, forgetFound, restoreFound, foundCount } from './introFind';
import { previewCacheSize, clearPreviewCache } from './seekSprite';
import { AUDIO_PRESETS, type AudioPreset } from './audioPreset';

const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, id?: string): HTMLElement => h('label', { class: 'row switch-row', ...(id ? { 'data-skip': id } : {}) }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const row = (label: string, control: Node, hint?: string): HTMLElement => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);

export function skipRows(pc: boolean, rerender: () => void): HTMLElement {
  const p = skipPrefs(); const s = getSettings().playerSkip ?? {};
  const setAuto = (k: SkipKind, v: boolean) => updateSettings({ playerSkip: { ...(getSettings().playerSkip ?? {}), auto: { ...(getSettings().playerSkip?.auto ?? {}), [k]: v } } });
  const kinds: [SkipKind & ('intro' | 'recap' | 'outro' | 'preview'), string][] = [['intro', t('autoSkipIntro')], ['recap', t('autoSkipRecap')], ['outro', t('autoSkipCredits')], ['preview', t('autoSkipPreview')]];
  const setSkip = (o: Record<string, unknown>) => { updateSettings({ playerSkip: { ...(getSettings().playerSkip ?? {}), ...o } }); clearSegmentCache(); };
  // (The address: empty, the built-in one meant (never shown); only one's own is kept and shown; Reset empties it.)
  const shared = s.shared !== false; const own = customSkipSource();
  const addr = h('input', { type: 'url', class: 'kt-seg-addr', dir: 'ltr', inputmode: 'url', spellcheck: 'false', placeholder: t('skipServiceBuiltIn'), value: own, 'aria-label': t('skipServiceLabel'), disabled: !shared,
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setSkip({ base: /^https?:\/\/\S+$/i.test(v) && v !== DEFAULT_SKIP_SOURCE ? v : undefined }); rerender(); } });
  const reset = h('button', { type: 'button', class: 'btn tonal small kt-seg-reset', disabled: !shared || !own, onclick: () => { const was = getSettings().playerSkip?.base; setSkip({ base: undefined }); rerender(); offerUndo(t('skipServiceReset'), () => { setSkip({ base: was }); rerender(); }, () => { setSkip({ base: undefined }); rerender(); }); } }, t('reset'));
  return h('div', { class: 'kt-set-rows kt-skip-rows', 'data-plat': pc ? 'pc' : 'phone' },
    h('h4', null, t('skipGroup')),
    toggle(t('skipButtonsSetting'), skipButtonsOn(), (v) => { setSkip({ buttons: v }); rerender(); }, t('skipButtonsHint'), 'buttons'),
    ...kinds.map(([k, label], i) => toggle(label, p.mode[k] === 'auto', (v) => setAuto(k, v), i === kinds.length - 1 ? t('autoSkipOnceHint') : undefined, k)),
    toggle(t('skipSharedSetting'), shared, (v) => { setSkip({ shared: v }); rerender(); }, t('skipSharedHint'), 'shared'),
    h('label', { class: 'field kt-seg-field' }, h('span', null, t('skipServiceLabel'), h('small', { class: 'src' }, t('skipServiceHint'))), h('span', { class: 'kt-seg-addr-row' }, addr, reset)),
    // (The TV and film services — skipServices.ts —, by IMDb id: on; one of them takes a key of one's own, optional.)
    toggle(t('skipServicesSetting'), skipServicesOn(), (v) => { setSkip({ services: v }); rerender(); }, t('skipServicesHint'), 'services'),
    ...(skipServicesOn() ? [h('label', { class: 'field kt-seg-field kt-seg-key' }, h('span', null, t('skipServiceKeyLabel'), h('small', { class: 'src' }, t('skipServiceKeyHint'))),
      h('input', { type: 'password', class: 'kt-seg-key-in', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', value: skipServiceKey(), placeholder: t('skipServiceKeyNone'), 'aria-label': t('skipServiceKeyLabel'),
        onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); setSkip({ introDbKey: v || undefined }); } }))] : []),
    // (Intros found by sound in a local series — introFind.ts —: where ffmpeg's route is; on a computer on, on a phone
    // off unless turned on. «Forget found intros» lets every kept finding go, with Undo.)
    ...(audioRoute() ? [toggle(t('findSoundSetting'), findBySoundOn(), (v) => { setSkip({ sound: v }); rerender(); }, t('findSoundHint'), 'sound'),
      h('div', { class: 'kt-found-row' }, h('button', { type: 'button', class: 'btn tonal small kt-found-forget', disabled: !foundCount(),
        onclick: () => { const was = forgetFound(); clearSegmentCache(); rerender(); offerUndo(t('findSoundForgotten'), () => { restoreFound(was); clearSegmentCache(); rerender(); }, () => { forgetFound(); clearSegmentCache(); rerender(); }); } }, t('findSoundForget')))] : []),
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

/** Settings → Player: «While playing» — the sound preset, the pause overlay (both), the media keys (a computer only:
 *  a phone's media controls follow the system's own). */
export function extrasRows(pc: boolean, rerender: () => void): HTMLElement {
  const s = getSettings(); const P = getPrefs();
  return h('div', { class: 'kt-set-rows kt-extra-rows', 'data-plat': pc ? 'pc' : 'phone' },
    h('h4', null, t('playerExtrasGroup')),
    row(t('audioPresetTitle'), pickButton(t('audioPresetTitle'), AUDIO_PRESETS.map((k) => [k, t(`audioPreset_${k}` as 'audioPreset_normal')] as [string, string]), P.audioPreset ?? 'normal', (v) => { updatePrefs({ audioPreset: v as AudioPreset }); rerender(); }, t('close')), t('audioPresetHint')),
    toggle(t('pauseOverlaySetting'), s.playerPauseOverlay !== false, (v) => { updateSettings({ playerPauseOverlay: v }); rerender(); }, t('pauseOverlayHint'), 'pauseov'),
    ...(pc ? [toggle(t('mediaKeysSetting'), s.playerMediaKeys !== false, (v) => { updateSettings({ playerMediaKeys: v }); rerender(); }, t('mediaKeysHint'), 'mediakeys')] : []));
}

/** Settings → Player → Seek bar: the seek previews — seekSprite.ts —: a local file's pictures, where ffmpeg's route is;
 *  a phone makes them while it charges unless «Also on battery» (a phone's own row); the cache's size and «Clear». */
export function seekPreviewRows(pc: boolean, rerender: () => void): HTMLElement | null {
  if (!audioRoute()) return null;
  const P = getPrefs();
  return h('div', { class: 'kt-set-rows kt-prev-rows' },
    toggle(t('seekPreview'), P.seekPreview, (v) => { updatePrefs({ seekPreview: v }); rerender(); }, t('seekPreviewHint'), 'seekprev'),
    ...(!pc && P.seekPreview ? [toggle(t('seekPreviewBattery'), !!P.seekPreviewBattery, (v) => { updatePrefs({ seekPreviewBattery: v }); rerender(); }, t('seekPreviewBatteryHint'), 'seekbat')] : []),
    row(t('seekPreviewCache'), h('button', { type: 'button', class: 'btn tonal small kt-prev-clear', disabled: !previewCacheSize(), onclick: async () => { await clearPreviewCache(); toast(t('seekPreviewCleared')); rerender(); } }, t('seekPreviewCacheBtn')), t('seekPreviewCacheSize', { size: formatBytes(previewCacheSize()) })));
}
