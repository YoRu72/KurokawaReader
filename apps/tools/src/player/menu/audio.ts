// A phone's audio menu (another player's AudioTracks sheet and AudioDelay panel, the computer's track search): the
// tracks as cards — a search box from five tracks up, by a language typed in any script, a title or a codec —, the
// sound's delay (mpv: −100…+100 s, chips of a tenth and half a second either way, «none»), then the sound presets,
// the volume, the equaliser and the rest (`extras`, the player's own rows).
import { h, icon } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { valueSlider, fmt } from '../../ui/valueSlider';
import { openMenu } from './host';
import { silenceRows } from '../silenceRows';
import { SEARCH_FROM, trackMatches, trackTitle, trackSub, type AudioHost } from '../pc/audioMenu';

/** The delay's ends: mpv's (either way); the page's own sound only later, up to 5 s. */
export const delayRange = (mpv: boolean): [number, number] => (mpv ? [-100, 100] : [0, 5]);

export function phoneAudioMenu(host: AudioHost, o: { mpv: boolean; extras: () => Node[] }): void {
  const m = openMenu(t('audioSection'), { id: 'audio', size: 'tall' });
  const list = h('div', { class: 'dest-list kt-audiolist' }); let query = '';
  const all = host.tracks(); const searchable = !!all && all.length >= SEARCH_FROM;
  const draw = () => {
    const rows = host.tracks(); const term = query.trim(); const shown = rows && searchable && term ? rows.filter((x) => trackMatches(x, term)) : rows;
    if (!rows) { list.replaceChildren(h('p', { class: 'src' }, t('audioTracksNote'))); return; }
    if (rows.length < 2) { list.replaceChildren(h('p', { class: 'src' }, t('audioOneTrack'))); return; }
    list.replaceChildren(...(shown ?? []).map((x) => h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(x.selected), class: 'dest-row kt-audiorow' + (x.selected ? ' on' : ''), onclick: () => { host.select(x.id); window.setTimeout(draw, 150); } },
      icon('music'), h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'auto' }, trackTitle(x, rows.indexOf(x))), h('small', { class: 'src', dir: 'auto' }, trackSub(x))), x.selected ? icon('check') : null)));
  };
  const search = searchable ? h('input', { type: 'search', class: 'kt-audio-search', placeholder: t('pcxSearchAudio'), 'aria-label': t('pcxSearchAudio'), dir: 'auto', oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; draw(); } }) : null;
  // ---- the delay
  const [lo, hi] = delayRange(o.mpv);
  const delay = valueSlider({ label: t('audioDelay'), hint: t('audioDelayTitleHint'), min: lo, max: hi, step: 0.05, value: host.delay(), def: 0, format: fmt.secs, typed: true, cls: 'kt-vs-audiodelay', onInput: (v) => host.setDelay(v) });
  const chips = h('div', { class: 'chips kt-delay-chips', dir: 'ltr' }, ...[-0.5, -0.1, 0, 0.1, 0.5].filter((d) => lo < 0 || d >= 0).map((d) => h('button', { type: 'button', class: 'chip', onclick: () => { const v = d === 0 ? 0 : Math.max(lo, Math.min(hi, Math.round((host.delay() + d) * 100) / 100)); host.setDelay(v); delay.set(host.delay()); } }, d === 0 ? localDigits(0) : `${d > 0 ? '+' : '−'}${localDigits(Math.abs(d))} s`)));
  draw();
  // (mpv: an audio file of one's own under the tracks; «Set as default» and the sync assistant under the delay; the
  // channels — audioExtras.ts, loaded apart.)
  const addAt = h('div', { class: 'kt-audio-add-at' }); const delayMore = h('div', { class: 'kt-delay-more' }); const chanAt = h('div', { class: 'kt-chan-at' });
  const ex = o.mpv ? host.extras : undefined;
  if (ex) void import('../audioExtras').then((X) => { if (!m.el.isConnected) return; addAt.append(X.addAudioButton(ex, false, () => { draw(); window.setTimeout(draw, 600); }));
    delayMore.append(X.defaultDelayButton(ex), X.syncAssistant(ex, () => delay.set(host.delay())));
    chanAt.append(h('h4', null, t('audioChannels')), X.channelRow(ex)); });
  m.body.append(h('h4', null, t('audioTracks')), ...(search ? [search] : []), list, addAt, delay.el, chips, delayMore, chanAt, ...o.extras(), silenceRows(host.silence));
  m.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { host.resetSound(); m.close(); } }, t('reset')));
}
