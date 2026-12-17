// Settings → Player → Layout: «Button pictures» — each of the player's buttons with the picture it shows now, «Choose
// a picture» (a file of your own), «Solid» where a ready-made set has one, and Reset. Folded until opened (the list is
// long); each row's buttons 48 px on a phone.
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { toolControls } from './controls';
import type { PlayerApi } from './core';
import { SOLID, customIcon, setCustomIcon, fileToIcon, iconImg } from './iconStore';

export function iconRows(): HTMLElement {
  // (Every tool of the registry, by its own icon and name — its actions never run here.)
  const none = new Proxy({}, { get: () => () => undefined }) as unknown as PlayerApi;
  const tools: [string, string, string][] = toolControls(none).map((x) => [x.id, x.label, x.icon]);
  const fixed: [string, string, string][] = [['play-pause:paused', t('iconPlayL'), 'play'], ['play-pause:playing', t('iconPauseL'), 'pause'], ['seek-back', t('iconSeekBack'), 'rewind'], ['seek-forward', t('iconSeekFwd'), 'fastForward'], ['prev', t('previous'), 'rewind'], ['next', t('next'), 'skipFwd'], ['back', t('back'), 'back'], ['fullscreen', t('fullscreen'), 'fullscreen']];
  const list = h('div', { class: 'dest-list kt-icon-list' });
  const row = ([id, label, ic]: [string, string, string]): HTMLElement => {
    const prev = h('span', { class: 'kt-icon-prev', 'aria-hidden': 'true' });
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true, onchange: async () => { const f = file.files?.[0]; file.value = ''; if (!f) return; try { setCustomIcon(id, await fileToIcon(f)); draw(); } catch (e) { toast(t((e as Error).message === 'too-big' ? 'iconTooBig' : 'iconBad'), 'error'); } } }) as HTMLInputElement;
    const reset = h('button', { type: 'button', class: 'btn text small', onclick: () => { setCustomIcon(id, null); draw(); } }, t('reset'));
    const solid = SOLID[id] ? h('button', { type: 'button', class: 'chip small', onclick: () => { setCustomIcon(id, SOLID[id]); draw(); } }, t('iconSolid')) : null;
    const draw = () => { const u = customIcon(id); prev.replaceChildren(u ? iconImg(u) : ic ? icon(ic) : h('b', { class: 'kt-tool-text' }, label.slice(0, 2))); reset.hidden = !u; solid?.classList.toggle('on', !!u && u === SOLID[id]); };
    draw();
    return h('div', { class: 'dest-row kt-icon-row', 'data-icon-slot': id }, prev, h('span', { class: 'name grow', dir: 'auto' }, label),
      h('span', { class: 'kt-icon-acts' }, solid, h('button', { type: 'button', class: 'btn tonal small', onclick: () => file.click() }, t('iconChoose')), reset, file));
  };
  list.append(...fixed.map(row), ...tools.map(row));
  return h('details', { class: 'kt-icon-box' }, h('summary', null, h('b', null, t('ppIcons'))), h('p', { class: 'hint' }, t('ppIconsHint')), list);
}
