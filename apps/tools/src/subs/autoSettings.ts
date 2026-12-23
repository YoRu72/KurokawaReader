// Settings → Subtitles: the ONE ordered list of subtitle languages (settings.subLangs — the pack matcher, the search,
// the auto-find and the player's choice of the video's own tracks all read it) — the same component as Settings →
// Player → Subtitles (player/langRows.ts: add from a searchable sheet, remove, drag or ↑/↓); then «Find
// subtitles automatically» (the player's preference, off by default) with «Only my languages», a switch per installed
// subtitle source (by the name its add-on carries), and on a phone «Wi-Fi only».
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { getPrefs, updatePrefs } from '../player/prefs';
import { nativePlatform } from '../native';
import { subLangRows } from '../player/langRows';

const sw = (label: string, hint: string, on: boolean, set: (v: boolean) => void, cls: string) => h('label', { class: `row switch-row ${cls}` }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

export function subtitleSettings(): HTMLElement[] {
  // (PERF1: the same ordered list as Settings → Player → Subtitles — one component, player/langRows.ts.)
  const auto = h('div', { class: 'sub-auto-box' });
  const drawAuto = () => {
    const on = !!getPrefs().autoSubs; const s = getSettings(); const srcBox = h('div', { class: 'sub-auto-sources' });
    auto.replaceChildren(sw(t('subAutoOn'), t('subAutoHint'), on, (v) => { updatePrefs({ autoSubs: v }); drawAuto(); }, 'sub-auto-on'));
    if (!on) return;
    auto.append(sw(t('subAutoOnly'), t('subAutoOnlyHint'), s.subAutoOnly !== false, (v) => updateSettings({ subAutoOnly: v }), 'sub-auto-only'),
      ...(nativePlatform() === 'android' ? [sw(t('subAutoWifi'), t('subAutoWifiHint'), s.subAutoWifi !== false, (v) => updateSettings({ subAutoWifi: v }), 'sub-auto-wifi')] : []),
      h('h4', null, t('subAutoSources')), srcBox);
    void import('./search').then((S) => S.subtitleSources()).then((srcs) => {
      if (!srcs.length) { srcBox.replaceChildren(h('p', { class: 'hint' }, t('subAutoNoSources'))); return; }
      srcBox.replaceChildren(...srcs.map((a) => sw(a.name, '', !(getSettings().subAutoOff ?? []).includes(a.id), (v) => { const off = new Set(getSettings().subAutoOff ?? []); if (v) off.delete(a.id); else off.add(a.id); updateSettings({ subAutoOff: [...off] }); }, 'sub-auto-src')));
      srcBox.querySelectorAll<HTMLElement>('.sub-auto-src').forEach((el, i) => { el.dataset.id = srcs[i].id; });
    }).catch(() => srcBox.replaceChildren());
  };
  drawAuto();
  return [subLangRows(), auto, sw(t('subsBeforeOn'), t('subsBeforeHint'), !!getSettings().subsBefore, (v) => { updateSettings({ subsBefore: v || undefined }); if (v) void import('./search').then((S) => S.subtitleSources()).then((xs) => { if (!xs.length) void import('../addons/need').then((N) => N.needAddon('subtitles', t('subAutoHint'), { start: true })); }).catch(() => undefined); }, 'sub-before-on'), ...rexRows()];
}
/** (REX) The search's «Hearing-impaired friendly»; on a phone, where the subtitle file picker opens; «Clear downloaded
 *  subtitles» — the files «Save too» downloaded, each a download of its own, taken off the device after one question. */
function rexRows(): HTMLElement[] {
  const out: HTMLElement[] = [h('h4', null, t('subSearchPrefs')), sw(t('subSearchHi'), t('subSearchHiHint'), getSettings().subHiFirst === true, (v) => updateSettings({ subHiFirst: v }), 'sub-search-hi')];
  if (nativePlatform() === 'android') {
    const box = h('div', { class: 'sub-picker-prefs' });
    const draw = () => void import('../player/subPrefs').then(({ subPrefs, setSubPrefs }) => {
      const pk = subPrefs().picker;
      box.replaceChildren(h('h4', null, t('subPickTitle')), sw(t('subPickAtVideo'), t('subPickAtVideoHint'), pk.atVideo, (v) => { setSubPrefs({ picker: { ...subPrefs().picker, atVideo: v } }); }, 'sub-pick-atvideo'),
        h('div', { class: 'row sub-pick-folder' }, h('span', null, t('subPickFolder'), h('small', { class: 'src', dir: pk.folder ? 'ltr' : 'auto' }, pk.folder || t('subPickFolderNone'))),
          pk.folder ? h('button', { type: 'button', class: 'btn text small', onclick: () => { setSubPrefs({ picker: { ...subPrefs().picker, folder: '' } }); draw(); } }, t('subPickFolderClear')) : null));
    });
    draw(); out.push(box);
  }
  const clear = h('button', { type: 'button', class: 'btn tonal small sub-clear-dl', onclick: () => void clearDownloaded(clear) }, t('subClearDl'));
  out.push(h('div', { class: 'row sub-clear-row' }, h('span', null, t('subClearDl'), h('small', { class: 'src' }, t('subClearDlHint'))), clear));
  return out;
}
async function clearDownloaded(btn: HTMLButtonElement): Promise<void> {
  const { getEngine } = await import('../engine'); const eng = getEngine();
  const subs = (await eng.list().catch(() => [])).filter((x) => x.meta?.kind === 'subtitle');
  const { toast } = await import('../ui/dom');
  if (!subs.length) { toast(t('subClearDlNone')); return; }
  const { confirmSheet } = await import('../ui/askFirst');
  if (!(await confirmSheet(t('subClearDl'), [t('subClearDlAsk', { n: localDigits(subs.length) })], t('delete')))) return;
  btn.disabled = true; let n = 0;
  for (const x of subs) { try { await eng.remove(x.id, true); n++; } catch { /* one left */ } }
  btn.disabled = false; toast(t('subClearDlDone', { n: localDigits(n) }));
}
