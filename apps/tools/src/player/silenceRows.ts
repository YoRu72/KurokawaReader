// «Skip silences»: its rows, the same choices in Settings → Player → Skipping, in a phone's sound menu and in a
// computer's (drawn there with that menu's own switch and sliders). While the switch is on: how the quiet parts are
// passed, their speed, what counts as quiet and for how long; in the player, the time saved in this video.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { valueSlider } from '../ui/valueSlider';
import { getPrefs, updatePrefs, type PlayerPrefs } from './prefs';
import { SILENCE, silenceSet, type SilenceWay } from './silenceRules';

type K = keyof PlayerPrefs;
/** The player's side of it: told of a change, and asked what was saved (none in Settings). */
export interface SilenceRowsHost { changed(keys: K[]): void; /** Seconds saved in this video, and whether it cannot be done here. */ now?(): { saved: number; none: boolean } }

const num = (v: number) => localDigits(Number(v.toFixed(2)));
const speedText = (v: number) => `${num(v)}×`; const dbText = (v: number) => `${v < 0 ? '−' : ''}${num(Math.abs(v))} dB`;
// (Isolated: in Arabic «1.5 ث» reads from the right in the value's left-to-right place.)
const secText = (v: number) => `\u2068${t('pcxNs', { n: num(v) })}\u2069`;
/** «Saved 3 min in this video» (seconds under a minute); '' when nothing was saved yet. */
export const savedText = (s: number): string => (s >= 60 ? t('silenceSaved', { n: localDigits(Math.round(s / 60)) }) : s >= 1 ? t('silenceSavedS', { n: localDigits(Math.round(s)) }) : '');
const lineOf = (o: SilenceRowsHost): string => { const n = o.now?.(); return !n ? '' : n.none ? t('silenceNone') : savedText(n.saved); };
const WAYS: [SilenceWay, 'silenceFast' | 'silenceCut'][] = [['fast', 'silenceFast'], ['cut', 'silenceCut']];
/** The way's two buttons, the one chosen pressed. */
function ways(cls: string, put: (v: SilenceWay) => void): HTMLElement {
  const box: HTMLElement = h('div', { class: cls, role: 'group', 'aria-label': t('silenceWay') }, ...WAYS.map(([v, l]) => h('button', { type: 'button', 'data-way': v, 'aria-pressed': String(silenceSet(getPrefs()).way === v), onclick: (e: Event) => { put(v); for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, t(l))));
  return box;
}

/** Settings' and the phone's rows. */
export function silenceRows(o: SilenceRowsHost): HTMLElement {
  const box = h('div', { class: 'kt-set-rows kt-silence', 'data-row': 'silence' });
  const put = (p: Partial<PlayerPrefs>) => { updatePrefs(p); o.changed(Object.keys(p) as K[]); };
  const slide = (label: string, key: 'silenceSpeed' | 'silenceDb' | 'silenceMin', r: { min: number; max: number; step: number; def: number }, value: number, format: (v: number) => string, hint?: string) =>
    valueSlider({ label, hint, min: r.min, max: r.max, step: r.step, value, def: r.def, format, typed: true, cls: `kt-vs-${key}`, onInput: (v) => put({ [key]: v }) }).el;
  const draw = () => {
    const s = silenceSet(getPrefs()); const line = s.on ? lineOf(o) : '';
    box.replaceChildren(h('label', { class: 'row switch-row', 'data-pref': 'skipSilence' }, h('span', null, t('skipSilence'), h('small', { class: 'src' }, t('skipSilenceHint'))),
      h('input', { type: 'checkbox', role: 'switch', checked: s.on, onchange: (e: Event) => { put({ skipSilence: (e.target as HTMLInputElement).checked }); draw(); } })),
    ...(s.on ? [h('div', { class: 'kt-silence-more' }, line ? h('p', { class: 'src kt-silence-saved', role: 'status' }, line) : null,
      h('div', { class: 'field' }, h('span', { class: 'kt-vs-label' }, t('silenceWay'), h('small', { class: 'src' }, t('silenceWayHint'))), ways('segmented kt-silence-ways', (v) => put({ silenceWay: v }))),
      slide(t('silenceSpeed'), 'silenceSpeed', SILENCE.speed, s.speed, speedText), slide(t('silenceDb'), 'silenceDb', SILENCE.db, s.db, dbText, t('silenceDbHint')), slide(t('silenceMin'), 'silenceMin', SILENCE.len, s.len, secText))] : []));
  };
  draw(); return box;
}

/** What a computer's sound menu draws with (pc/audioMenu.ts). */
export interface PcParts {
  sw(label: string, on: () => boolean, set: (v: boolean) => void, hint?: string): HTMLElement;
  slider(label: string, min: number, max: number, step: number, val: () => number, set: (v: number) => void, fmt: (v: number) => string): { el: HTMLElement };
}
export function pcSilenceRows(o: SilenceRowsHost, x: PcParts): HTMLElement {
  const box = h('div', { class: 'pcx-am-silence' }); const now = () => silenceSet(getPrefs());
  const put = (p: Partial<PlayerPrefs>) => { updatePrefs(p); o.changed(Object.keys(p) as K[]); };
  const draw = () => {
    const s = now(); const line = s.on ? lineOf(o) : '';
    box.replaceChildren(x.sw(t('skipSilence'), () => now().on, (v) => { put({ skipSilence: v }); draw(); }, t('skipSilenceHint')),
      ...(s.on ? [...(line ? [h('p', { class: 'pcx-pop-note kt-silence-saved', role: 'status', dir: 'auto' }, line)] : []),
        ways('pcx-seg4 pcx-seg2', (v) => put({ silenceWay: v })), h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('silenceWayHint')),
        x.slider(t('silenceSpeed'), SILENCE.speed.min, SILENCE.speed.max, SILENCE.speed.step, () => now().speed, (v) => put({ silenceSpeed: v }), speedText).el,
        x.slider(t('silenceDb'), SILENCE.db.min, SILENCE.db.max, SILENCE.db.step, () => now().db, (v) => put({ silenceDb: v }), dbText).el,
        x.slider(t('silenceMin'), SILENCE.len.min, SILENCE.len.max, SILENCE.len.step, () => now().len, (v) => put({ silenceMin: v }), secText).el] : []));
  };
  draw(); return box;
}
