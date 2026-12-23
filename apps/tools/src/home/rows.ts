// Settings › Library: the «Continue» tile's switch, and on a phone the button that offers the widget to the launcher.
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { nativePlatform, ktPlugin } from '../native';
import { activeProfile } from '../library/profiles';

type Rows = { toggle: (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => HTMLElement; row: (label: string, el: HTMLElement, hint?: string) => HTMLElement };
export function homeTileRows(o: Rows, rerender: () => void): HTMLElement[] {
  const p = nativePlatform() === 'android' ? (ktPlugin() as unknown as { homeState?(o: { pin: boolean }): Promise<{ pinned?: boolean }> } | null) : null; const d = window.kurokawaTools as unknown as { jumpList?: unknown; os?: string } | undefined;
  if (!p?.homeState && !(d?.jumpList && /^win/.test(d.os ?? ''))) return []; const on = getSettings().homeTile !== false;
  if (activeProfile().pin) return [o.row(t('hmSetting'), h('span', { class: 'src' }, t('webhookOff')), t('hmPin'))];
  const set = (v: boolean): void => { updateSettings({ homeTile: v }); void import('./push').then((m) => m.pushTile()).catch(() => undefined); rerender(); };
  return [o.toggle(t('hmSetting'), on, set, t(p ? 'hmHintPhone' : 'hmHintPc')),
    ...(p?.homeState && on ? [o.row(t('hmWidget'), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void p.homeState!({ pin: true }).then((r) => { if (!r.pinned) toast(t('hmPinNo'), 'info', 8000); }).catch(() => undefined) }, icon('plus'), t('hmAdd')))] : [])];
}
