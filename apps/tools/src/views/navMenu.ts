// A phone's «≡» menu: the places that are not on the bar, as large rows. A tap opens one; a long press (or its pin
// button) pins it to the bar in place of the bar's last place, which comes here.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getSettings, updateSettings } from '../settings';
import { BAR_MAX } from '../ui/navPlaces';

type Place = [id: string, icon: string, key: string, go: () => void];

export function navMenuSheet(menu: Place[], main: string[], here: string): void {
  const sh = openSheet(t('navMenu'), t('close')); sh.el.classList.add('nav-menu-sheet');
  const pin = (id: string, key: string) => {
    const was = getSettings().navMain; const next = [...main];
    if (next.length >= BAR_MAX) next[next.length - 1] = id; else next.push(id);
    sh.close(); updateSettings({ navMain: next });
    offerUndo(t('navPinned', { name: t(key as 'navDownloads') }), () => updateSettings({ navMain: was }), () => updateSettings({ navMain: next }));
  };
  const row = ([id, ic, key, go]: Place) => {
    const name = t(key as 'navDownloads'); let timer = 0; let pressed = false; let at = { x: 0, y: 0 };
    const stop = () => { clearTimeout(timer); timer = 0; };
    const long = () => { stop(); if (pressed) return; pressed = true; navigator.vibrate?.(20); pin(id, key); };
    const open = h('button', { type: 'button', class: 'nav-menu-go', 'data-dest': id, 'aria-current': id === here ? 'page' : undefined,
      onpointerdown: id === 'settings' ? undefined : (e: PointerEvent) => { pressed = false; at = { x: e.clientX, y: e.clientY }; stop(); timer = window.setTimeout(long, 550); },
      onpointermove: (e: PointerEvent) => { if (Math.hypot(e.clientX - at.x, e.clientY - at.y) > 10) stop(); },
      onpointerup: stop, onpointercancel: stop, onpointerleave: stop,
      oncontextmenu: (e: Event) => { e.preventDefault(); if (id !== 'settings') long(); },
      onclick: () => { if (pressed) { pressed = false; return; } sh.close(); go(); } },
    icon(ic), h('span', { class: 'grow' }, name), id === here ? h('small', { class: 'src' }, t('navHere')) : null);
    if (id === 'settings') { return h('div', { class: 'nav-menu-row' + (id === here ? ' on' : '') }, open); }
    return h('div', { class: 'nav-menu-row' + (id === here ? ' on' : '') }, open, iconButton('pin', t('navPinNamed', { name }), () => pin(id, key)));
  };
  sh.body.append(h('div', { class: 'nav-menu-list' }, ...menu.map(row)), h('p', { class: 'hint' }, t('navMenuHint')),
    h('button', { type: 'button', class: 'btn tonal nav-menu-edit', onclick: () => { sh.close(); void import('./navCustomize').then((m) => m.navCustomizeSheet()); } }, icon('pen'), t('navCustomizeOpen')));
}
