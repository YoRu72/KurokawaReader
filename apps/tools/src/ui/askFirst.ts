// Asked before something that cannot be taken back, or before unsaved work is closed (what can be taken back: undo.ts).
import { h, icon, openSheet } from './dom';
import { t } from '../i18n';

/* ---------- asking first ---------- */
/** A question before something that cannot be taken back: true when the reader went on. */
export function confirmSheet(title: string, lines: (string | HTMLElement)[], ok: string, danger = true): Promise<boolean> {
  return new Promise((done) => {
    let answered = false; const sh = openSheet(title, t('cancel'), { stack: true, onClose: () => { if (!answered) done(false); } }); sh.el.classList.add('confirm-sheet');
    sh.body.append(...lines.map((l) => (typeof l === 'string' ? h('p', { dir: 'auto' }, l) : l)));
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')),
      h('button', { type: 'button', class: 'btn primary' + (danger ? ' danger' : ''), onclick: () => { answered = true; sh.close(); done(true); } }, ok));
  });
}
/** Unsaved work and the editor closing: Save, Discard, or Keep editing (its own close, Back and Escape: keep). */
export function askUnsaved(what?: string): Promise<'save' | 'discard' | 'keep'> {
  return new Promise((done) => {
    let answer: 'save' | 'discard' | 'keep' = 'keep';
    const sh = openSheet(t('unsavedTitle'), t('unsavedKeep'), { stack: true, onClose: () => done(answer) }); sh.el.classList.add('confirm-sheet', 'unsaved-sheet');
    sh.body.append(h('p', { dir: 'auto' }, what ? t('unsavedAskNamed', { name: what }) : t('unsavedAsk')));
    const b = (a: typeof answer, label: string, cls: string, ic?: string) => h('button', { type: 'button', class: 'btn ' + cls, 'data-answer': a, onclick: () => { answer = a; sh.close(); } }, ic ? icon(ic) : null, label);
    sh.actions.append(b('keep', t('unsavedKeep'), 'text'), b('discard', t('unsavedDiscard'), 'tonal danger', 'trash'), b('save', t('save'), 'primary', 'check'));
  });
}
/** For openSheet's `beforeClose`: nothing unsaved closes at once; else asked (Save runs `save`, which says whether it worked). */
export function dirtyGuard(isDirty: () => boolean, save: () => Promise<boolean>, what?: () => string): () => Promise<boolean> {
  let asking = false;
  return async () => {
    if (!isDirty()) return true; if (asking) return false; asking = true;
    try { const a = await askUnsaved(what?.()); return a === 'discard' ? true : a === 'save' ? await save() : false; } finally { asking = false; }
  };
}
