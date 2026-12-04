// Settings → Subtitles: the ONE ordered list of subtitle languages (settings.subLangs — the pack matcher, the search,
// the auto-find and the player's choice of the video's own tracks all read it): add from a searchable list (each
// language by its own name, the app's language's name beside it), remove, drag or «up» to reorder; then «Find
// subtitles automatically» (the player's preference, off by default) with «Only my languages», a switch per installed
// subtitle source (by the name its add-on carries), and on a phone «Wi-Fi only».
import { h, icon, openSheet } from '../ui/dom';
import { t, getLang } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { getPrefs, updatePrefs } from '../player/prefs';
import { nativePlatform } from '../native';
import { subLangRows } from '../player/langRows';

const CODES = ['ar', 'en', 'ja', 'ko', 'zh', 'fr', 'de', 'es', 'pt', 'it', 'ru', 'tr', 'fa', 'ur', 'id', 'ms', 'vi', 'th', 'hi', 'bn', 'ta', 'nl', 'pl', 'sv', 'no', 'da', 'fi', 'el', 'ro', 'hu', 'cs', 'uk', 'bg', 'hr', 'sr'];
const dn = (inLang: string, code: string): string => { try { return new Intl.DisplayNames([inLang], { type: 'language' }).of(code) ?? code; } catch { return code; } };
/** A language by its own name, and by the app's language's name when that differs. */
export const langLabel = (code: string): { own: string; ui: string } => { const own = dn(code, code); const ui = dn(getLang(), code); return { own, ui: ui.toLowerCase() === own.toLowerCase() ? '' : ui }; };
const sw = (label: string, hint: string, on: boolean, set: (v: boolean) => void, cls: string) => h('label', { class: `row switch-row ${cls}` }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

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
  return [subLangRows(), auto];
}
