// (S8) «Subtitle auto-sync», as Harbor's settings page (autosync-panel.tsx): «Auto-sync subtitles» (off) — a subtitle
// found elsewhere synced to the speech when it comes on, the video's own keeping its timing —, and while it is on,
// «Apply audio-based corrections automatically» (off: such a result is only offered). Switches; the gate is syncGate.ts.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { subPrefs, setSubPrefs } from './subPrefs';

export function autoSyncRows(): HTMLElement {
  const box = h('div', { class: 'kt-autosync', 'data-row': 'autosync' });
  const sw = (label: string, hint: string, on: boolean, put: (v: boolean) => void, key: string) => h('label', { class: 'row switch-row', 'data-pref': key }, h('span', null, label, h('small', { class: 'src' }, hint)),
    h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-checked': String(on), onchange: (e: Event) => { put((e.target as HTMLInputElement).checked); draw(); } }));
  const draw = () => {
    const sp = subPrefs();
    box.replaceChildren(h('h4', { class: 'kt-autosync-head' }, t('autoSyncTitle')), h('p', { class: 'hint' }, t('autoSyncHint')),
      sw(t('autoSyncOn'), `${t('autoSyncOnHint')} ${t('autoSyncStream')}`, sp.autoSync, (v) => setSubPrefs({ autoSync: v }), 'autoSync'),
      ...(sp.autoSync ? [h('div', { class: 'kt-autosync-more' }, sw(t('autoSyncApply'), t('autoSyncApplyHint'), sp.autoSyncApply, (v) => setSubPrefs({ autoSyncApply: v }), 'autoSyncApply'))] : []));
  };
  draw(); return box;
}
