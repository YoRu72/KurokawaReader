// (S10) «Styled (ASS) subtitles», as Harbor's (subtitle-section.tsx): three ways — Keep original, Resize only, Use my
// style — each with what it does, a word on which to pick, and «Normalize embedded subtitle size» while the file's own
// look is kept (mpv only: it reads the track's dialogue size, assHeader.ts). The same rows in Settings, the phone's
// Subtitles menu and the computer's appearance bar; each change is live (the player listens for «kt-subsprefs»).
import { h } from '../ui/dom';
import { t } from '../i18n';
import { subPrefs, setSubPrefs, type AssMode } from './subPrefs';

export const ASS_MODES: AssMode[] = ['no', 'scale', 'force'];
const LABEL: Record<AssMode, ['assKeep' | 'assScale' | 'assForce', 'assKeepHint' | 'assScaleHint' | 'assForceHint']> = { no: ['assKeep', 'assKeepHint'], scale: ['assScale', 'assScaleHint'], force: ['assForce', 'assForceHint'] };
export const assModeLabel = (m: AssMode): string => t(LABEL[m][0]);
export function setAssMode(p: { assMode?: AssMode; assNormalize?: boolean }): void { setSubPrefs(p); window.dispatchEvent(new Event('kt-subsprefs')); }

/** `normalize`: whether the size normalising applies here (an mpv player). */
export function assModeRows(o: { normalize: boolean; cls?: string } = { normalize: true }): HTMLElement {
  const box = h('div', { class: `kt-assmode ${o.cls ?? ''}`, 'data-row': 'assmode' });
  const draw = () => {
    const sp = subPrefs();
    const choice = (m: AssMode) => h('button', { type: 'button', class: 'kt-assmode-choice' + (sp.assMode === m ? ' on' : ''), role: 'radio', 'aria-checked': String(sp.assMode === m), 'data-mode': m, onclick: () => { setAssMode({ assMode: m }); draw(); } },
      h('span', { class: 'kt-assmode-dot', 'aria-hidden': 'true' }), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, t(LABEL[m][0])), h('small', { dir: 'auto' }, t(LABEL[m][1]))));
    const norm = o.normalize && sp.assMode !== 'force' ? h('label', { class: 'row switch-row kt-assnorm' }, h('span', null, t('assNormalize'), h('small', { class: 'src' }, t('assNormalizeHint'))),
      h('input', { type: 'checkbox', role: 'switch', checked: sp.assNormalize, 'aria-checked': String(sp.assNormalize), onchange: (e: Event) => { setAssMode({ assNormalize: (e.target as HTMLInputElement).checked }); } })) : null;
    box.replaceChildren(h('h4', { class: 'kt-assmode-head' }, t('assModeTitle')), h('div', { class: 'kt-assmode-list', role: 'radiogroup', 'aria-label': t('assModeTitle') }, ...ASS_MODES.map(choice)), h('p', { class: 'hint' }, t('assModeHint')), ...(norm ? [norm] : []));
  };
  draw(); return box;
}
