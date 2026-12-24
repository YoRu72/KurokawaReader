// A computer's audio menu (another player's): beside its button, 360 px of tracks — a search box from five tracks up
// (a language typed in English or in its own script, a title, a codec), the count shown, each track with its
// language, codec, channels and «Default», the one playing checked — and the sound's delay below (±0.1 s, back to 0).
// A second column, 340 px: the sound presets, the equaliser (its switch, preset, preamp and ten bands), loudness
// evened out, mono, the balance, and Reset.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs, type PlayerPrefs } from '../prefs';
import { EQ_FREQS, EQ_PRESETS, presetValues } from '../audio';
import { AUDIO_PRESETS, type AudioPreset } from '../audioPreset';
import { normLang, langLabel } from '../langPrefs';
import { pcIcon } from './icons';
import { fold } from '../../util/arNorm';
import { openPop, popHead, type Pop } from './popover';
import { pcSilenceRows } from '../silenceRows';
import type { PlayerApi } from '../core';

export interface AudioRow { id: string; title: string; lang: string; codec: string; channels: string; isDefault: boolean; selected: boolean }
export interface AudioHost {
  /** The tracks; null when this player cannot list them. */ tracks(): AudioRow[] | null;
  select(id: string): void;
  delay(): number; setDelay(v: number): void;
  setPreset(p: AudioPreset): void; applySound(): void;
  /** Every sound setting back to its start (an Undo offered). */ resetSound(): void;
  /** «Skip silences»: a choice changed, and what it saved in this video (silenceRows.ts). */ silence: import('../silenceRows').SilenceRowsHost;
  /** (mpv) the channels, «Add an audio file», the delay as the default, the sync assistant (audioExtras.ts). */ extras?: import('../audioExtras').AudioExtrasHost;
}
/** Two or three tracks are read at a glance; a dozen dubs are not. */
export const SEARCH_FROM = 5;
const ui = () => document.documentElement.lang || 'en';
const langName = (code: string) => { const c = normLang(code); return c ? langLabel(c, ui()).name : code; };
/** A track found by a language typed in its own script as readily as in English, or by its title or codec. */
export function trackMatches(x: AudioRow, query: string): boolean {
  const want = normLang(query); if (want && x.lang && normLang(x.lang) === want) return true;
  return fold([x.title, x.lang && langName(x.lang), x.codec, x.channels].filter(Boolean).join(' ')).includes(fold(query));
}
export const trackTitle = (x: AudioRow, i: number): string => (x.title.trim() && x.title !== x.lang ? x.title : x.lang ? langName(x.lang) : `${t('audioTrack')} ${localDigits(i + 1)}`);
export const trackSub = (x: AudioRow): string => [x.lang && langName(x.lang), x.codec, x.channels, x.isDefault ? t('pcxDefault') : ''].filter(Boolean).join(' · ');

export function openAudioMenu(api: PlayerApi, host: AudioHost, anchor: HTMLElement | null): Pop | null {
  return openPop(api, { id: 'audio', label: t('audioTracks'), width: 700, cls: 'pcx-audiomenu', anchor, build: (pop) => {
    let query = '';
    const count = h('span', { class: 'pcx-pop-count', dir: 'ltr' });
    const list = h('div', { class: 'pcx-pop-list pcx-tracks', role: 'radiogroup', 'aria-label': t('audioTracks') });
    const all = host.tracks();
    const searchable = !!all && all.length >= SEARCH_FROM;
    const drawList = () => {
      const rows = host.tracks(); const term = query.trim(); const shown = rows && searchable && term ? rows.filter((x) => trackMatches(x, term)) : rows;
      count.textContent = rows?.length ? localDigits(shown!.length) : '';
      if (!rows || !rows.length) { list.replaceChildren(h('p', { class: 'pcx-pop-note', dir: 'auto' }, rows ? t('audioOneTrack') : t('audioTracksNote'))); return; }
      if (!shown!.length) { list.replaceChildren(h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('pcxNoAudioMatch'))); return; }
      list.replaceChildren(...shown!.map((x) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(x.selected), class: 'pcx-track' + (x.selected ? ' sel' : ''), onclick: () => { host.select(x.id); pop.close(); } },
        h('span', { class: 'pcx-track-dot', 'aria-hidden': 'true' }, x.selected ? pcIcon('check', 9, 3) : null),
        h('span', { class: 'pcx-track-text' }, h('span', { class: 'pcx-track-title', dir: 'auto' }, trackTitle(x, rows.indexOf(x))), h('span', { class: 'pcx-track-sub', dir: 'auto' }, trackSub(x))))));
    };
    const clear = h('button', { type: 'button', class: 'pcx-pop-clear', hidden: true, 'aria-label': t('pcxClear'), onclick: () => { input.value = ''; query = ''; clear.hidden = true; drawList(); input.focus(); } }, pcIcon('x', 11, 2.4));
    const input = h('input', { type: 'search', class: 'pcx-pop-search-in', placeholder: t('pcxSearchAudio'), 'aria-label': t('pcxSearchAudio'), dir: 'auto', oninput: () => { query = input.value; clear.hidden = !query; drawList(); } }) as HTMLInputElement;
    const close = h('button', { type: 'button', class: 'pcx-pop-close', 'aria-label': t('close'), onclick: () => pop.close() }, pcIcon('x', 13, 2.2));
    const head = h('header', { class: 'pcx-am-head' }, h('div', { class: 'pcx-am-top' }, h('div', { class: 'pcx-am-name' }, h('span', { dir: 'auto' }, t('audioTracks')), count), close),
      searchable ? h('div', { class: 'pcx-pop-search' }, pcIcon('search', 13, 2.2), input, clear) : null);
    // ---- the delay (another player's sync offset: ±0.1 s; ours never before the picture)
    const dVal = h('span', { class: 'pcx-delay-v', dir: 'ltr' }); const dReset = h('button', { type: 'button', class: 'pcx-delay-reset', 'aria-label': t('pcxResetSync'), onclick: () => setD(0) }, pcIcon('rotateCcw', 12, 2.2));
    const minus = h('button', { type: 'button', class: 'pcx-delay-step', dir: 'ltr', onclick: () => setD(host.delay() - 0.1) }, `−${localDigits('0.1')}s`) as HTMLButtonElement;
    const plus = h('button', { type: 'button', class: 'pcx-delay-step', dir: 'ltr', onclick: () => setD(host.delay() + 0.1) }, `+${localDigits('0.1')}s`) as HTMLButtonElement;
    const paintD = () => { const d = host.delay(); dVal.textContent = `${d > 0 ? '+' : ''}${localDigits(d.toFixed(2))}s`; dVal.classList.toggle('on', d !== 0); dReset.hidden = d === 0; minus.disabled = d <= 0; plus.disabled = d >= 5; };
    const setD = (v: number) => { host.setDelay(Math.round(v * 100) / 100); paintD(); };
    const delay = h('div', { class: 'pcx-delay' }, h('div', { class: 'pcx-delay-top' }, h('span', { class: 'pcx-delay-name', dir: 'auto' }, t('audioDelay')), h('span', { class: 'pcx-delay-end' }, dVal, dReset)), h('div', { class: 'pcx-delay-steps' }, minus, h('i'), plus));
    paintD(); drawList();
    const more = h('div', { class: 'pcx-am-more' });
    pop.el.replaceChildren(h('div', { class: 'pcx-am' }, h('div', { class: 'pcx-am-tracks' }, head, h('div', { class: 'pcx-am-scroll' }, list), delay, more), soundColumn(host)));
    // (mpv: the delay kept as the default, the sync assistant, the channels and an audio file of one's own — loaded apart.)
    const ex = host.extras;
    if (ex) void import('../audioExtras').then((X) => { if (!more.isConnected) return; delay.append(h('div', { class: 'pcx-delay-more' }, X.defaultDelayButton(ex, true)));
      more.append(X.syncAssistant(ex, paintD, true), popHead(t('audioChannels')), X.channelRow(ex, true), X.addAudioButton(ex, true, () => { drawList(); window.setTimeout(drawList, 600); })); });
  } });
}

/** The second column: our sound presets and equaliser. */
function soundColumn(host: AudioHost): HTMLElement {
  const box = h('div', { class: 'pcx-am-sound' });
  const sw = (label: string, on: () => boolean, set: (v: boolean) => void, hint?: string) => {
    const b = h('button', { type: 'button', role: 'switch', class: 'pcx-switch', 'aria-checked': String(on()), 'aria-label': label, onclick: () => { set(!on()); b.setAttribute('aria-checked', String(on())); } }, h('i'));
    return h('div', { class: 'pcx-am-row' }, h('span', { class: 'pcx-am-label', dir: 'auto' }, label, hint ? h('small', null, hint) : null), b);
  };
  const slider = (label: string, min: number, max: number, step: number, val: () => number, set: (v: number) => void, fmt: (v: number) => string) => {
    const out = h('span', { class: 'pcx-am-val', dir: 'ltr' }, fmt(val()));
    const r = h('input', { type: 'range', class: 'pcx-range', min: String(min), max: String(max), step: String(step), value: String(val()), 'aria-label': label, dir: 'ltr', oninput: () => { set(Number(r.value)); out.textContent = fmt(Number(r.value)); } }) as HTMLInputElement;
    return { el: h('div', { class: 'pcx-am-slider' }, h('div', { class: 'pcx-am-row' }, h('span', { class: 'pcx-am-label', dir: 'auto' }, label), out), r), set: (v: number) => { r.value = String(v); out.textContent = fmt(v); } };
  };
  const signed = (v: number, unit = '') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${localDigits(Math.abs(v))}${unit}`;
  const draw = () => {
    const p = getPrefs(); const cur = p.audioPreset ?? 'normal';
    const presets = h('div', { class: 'pcx-seg4', role: 'group', 'aria-label': t('audioPresetTitle') }, ...AUDIO_PRESETS.map((k) => h('button', { type: 'button', 'data-preset': k, 'aria-pressed': String(cur === k), onclick: () => { host.setPreset(k); draw(); } }, t(`audioPreset_${k}` as 'audioPreset_normal'))));
    const eqSel = h('select', { class: 'pcx-select', 'aria-label': t('eqPreset'), onchange: () => { const v = eqSel.value; const pv = presetValues(v); if (pv) { updatePrefs({ ...pv, eqOn: true, eqPreset: v }); host.applySound(); draw(); } } },
      ...[...Object.keys(EQ_PRESETS), 'custom'].map((k) => h('option', { value: k, selected: p.eqPreset === k }, k === 'custom' ? t('eqCustom') : t(`eq_${k}` as 'eq_flat')))) as HTMLSelectElement;
    const pre = slider(t('eqPreamp'), -20, 20, 0.5, () => getPrefs().eqPreamp, (v) => { updatePrefs({ eqPreamp: v }); host.applySound(); }, (v) => signed(v, ' dB'));
    const bands = h('div', { class: 'pcx-eq', dir: 'ltr' }, ...EQ_FREQS.map((f, i) => {
      const bv = h('small', { class: 'pcx-eq-v' }, signed(p.eq[i]));
      const r = h('input', { type: 'range', min: '-20', max: '20', step: '0.5', value: String(p.eq[i]), 'aria-label': `${localDigits(f)} Hz`, oninput: () => { const eq = [...getPrefs().eq] as PlayerPrefs['eq']; eq[i] = Number(r.value); bv.textContent = signed(eq[i]); updatePrefs({ eq, eqOn: true, eqPreset: 'custom' }); eqSel.value = 'custom'; eqSw.setAttribute('aria-checked', 'true'); host.applySound(); } }) as HTMLInputElement;
      return h('label', { class: 'pcx-eq-band' }, bv, r, h('small', null, f >= 1000 ? `${localDigits(f / 1000)}k` : localDigits(f)));
    }));
    const eqRow = sw(t('eqOn'), () => getPrefs().eqOn, (v) => { updatePrefs({ eqOn: v }); host.applySound(); });
    const eqSw = eqRow.querySelector('.pcx-switch') as HTMLElement;
    const bal = slider(t('audioBalance'), -100, 100, 5, () => getPrefs().balance, (v) => { updatePrefs({ balance: v }); host.applySound(); }, (v) => signed(v));
    box.replaceChildren(
      popHead(t('audioPresetTitle')), presets,
      popHead(t('equalizer')), eqRow, h('div', { class: 'pcx-am-row' }, h('span', { class: 'pcx-am-label', dir: 'auto' }, t('eqPreset')), eqSel), pre.el, bands,
      sw(t('normalizeAudio'), () => getPrefs().normalize, (v) => { updatePrefs({ normalize: v }); host.applySound(); }, t('normalizeAudioHint')),
      sw(t('monoAudio'), () => getPrefs().mono, (v) => { updatePrefs({ mono: v }); host.applySound(); }),
      bal.el, pcSilenceRows(host.silence, { sw, slider }),
      h('div', { class: 'pcx-pop-foot' }, h('button', { type: 'button', class: 'pcx-pop-foot-btn', onclick: () => { host.resetSound(); draw(); } }, pcIcon('rotateCcw', 13, 2), h('span', null, t('reset')))));
  };
  draw();
  return box;
}
