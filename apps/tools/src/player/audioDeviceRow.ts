// (A computer's mpv) Settings → Sound: «Output device» — the system's own, or one of the outputs mpv sees (its list
// asked of the shell when the row is drawn; a chosen device no longer there still shown by its name).
import { h, pickButton } from '../ui/dom';
import { t } from '../i18n';
import { getPrefs, updatePrefs } from './prefs';

export function audioDeviceRow(): HTMLElement {
  const hint = h('small', { class: 'src' }, t('audioOutDetecting'));
  const el = h('div', { class: 'row', 'data-pref': 'audioDevice' }, h('span', { style: { flex: '1 1 11em' } }, t('audioOutDevice'), hint));
  const draw = (devs: { name: string; description: string }[]) => {
    const cur = getPrefs().audioDevice ?? '';
    const opts: [string, string][] = [['', t('audioOutDefault')], ...devs.map((d) => [d.name, d.description || d.name] as [string, string])];
    if (cur && !devs.some((d) => d.name === cur)) opts.push([cur, cur]);
    hint.textContent = t('audioOutHint');
    el.querySelector('.pick-btn')?.remove();
    el.append(pickButton(t('audioOutDevice'), opts, cur, (v) => updatePrefs({ audioDevice: v }), t('close')));
  };
  draw([]); hint.textContent = t('audioOutDetecting');
  void import('./mpv').then((m) => m.mpvAudioDevices()).then(draw, () => draw([]));
  return el;
}
