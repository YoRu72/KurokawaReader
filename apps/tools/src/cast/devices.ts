// «Cast to a TV»: the televisions and Chromecasts on this network, looked for as the sheet opens (those found before at
// once). One tapped, the video goes there.
import { h, icon, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { current } from './run';
import { find, found, type Device } from './bridge';
import { styles } from './parts';

export function castSheet(go: (d: Device) => void): void {
  styles(); const sh = openSheet(t('tvcRow'), t('close')); sh.el.classList.add('kt-cast-find');
  const list = h('div', { class: 'lan-list' }); const wait = h('div', { class: 'row lan-wait', role: 'status' }, h('div', { class: 'spinner' }), h('span', { class: 'src' }, t('tvcFinding')));
  const none = h('div', { class: 'kt-cast-none' }, icon('tv'), h('b', null, t('tvcNone')), h('p', { class: 'hint' }, t('tvcNoneHint')));
  const again = h('button', { type: 'button', class: 'btn tonal' }, icon('refresh'), t('lanFindAgain')) as HTMLButtonElement;
  const rowOf = (d: Device) => {
    // (Two with the same name: told apart by their address.)
    const twin = found().some((x) => x.id !== d.id && x.name === d.name); const about = [d.model && d.model !== d.name ? d.model : d.maker, twin ? d.host : ''].filter(Boolean).join(' · ');
    return h('button', { type: 'button', class: 'dest-row lan-row kt-cast-row', onclick: () => { sh.close(); go(d); } }, icon('tv'), h('span', { class: 'grow' }, h('b', null, h('bdi', null, d.name || d.host)), about ? h('small', { class: 'src' }, h('bdi', null, about)) : null), current()?.device.id === d.id ? icon('check') : null);
  };
  const paint = (devices: Device[], searching: boolean) => { if (!sh.el.isConnected) return; list.replaceChildren(...devices.map(rowOf)); wait.hidden = !searching; none.hidden = searching || !!devices.length; again.disabled = searching; };
  const scan = () => { paint(found(), true); void find(paint).then((l) => paint(l, false)); };
  again.addEventListener('click', scan); sh.body.append(list, wait, none); sh.actions.append(again); scan();
}
