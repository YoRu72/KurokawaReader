// Capture — «Save to…» of a selection: the folder used last offered first (its grant still held), else the system's
// picker; the progress said while it copies; then what is really in the folder — «Saved: n», or what was not and why.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, countLabel, countNum, getLang } from '../i18n';
import { captureIO } from './io';
import type { SaveDest, SaveReport } from './ops';

const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));
const why = (w: string): string => (w === 'noAccess' ? t('capSaveWhyAccess') : w === 'missing' ? t('capSaveWhyMissing') : w === 'unknown' || !w ? t('capSaveWhyUnknown') : w.slice(0, 120));

/** The last folder, or another: asked in a small sheet (null: closed). */
function chooseDest(last: SaveDest): Promise<SaveDest | 'pick' | null> {
  return new Promise((res) => {
    let done = false; const end = (v: SaveDest | 'pick' | null) => { if (done) return; done = true; res(v); };
    const sh = openSheet(t('capSaveTo'), t('close'), { stack: true, onClose: () => end(null) }); sh.el.classList.add('cap-save-sheet');
    sh.body.append(h('div', { class: 'dest-list' },
      h('button', { type: 'button', class: 'dest-row cap-menu-row', 'data-act': 'save-last', onclick: () => { end(last); sh.close(); } }, icon('folder'), h('span', { class: 'grow', dir: 'auto' }, t('capSaveToLast', { name: `⁨${last.name}⁩` }))),
      h('button', { type: 'button', class: 'dest-row cap-menu-row', 'data-act': 'save-pick', onclick: () => { end('pick'); sh.close(); } }, icon('folderPlus'), h('span', { class: 'grow' }, t('capSaveChoose')))));
  });
}

/** The report said: a toast that tells the truth. */
export function tellSave(r: SaveReport): void {
  if (r.kind === 'none' || r.kind === 'zip') return;
  const where = `⁨${r.where}⁩`;
  if (!r.failed.length) { toast(t('capSavedAll', { n: countLabel(r.saved), where }), 'info', 4000); return; }
  const first = why(r.failed[0].why);
  if (!r.saved) toast(t('capSaveNone', { why: first }), 'error', 7000);
  else toast(t('capSavedSome', { n: num(r.saved), m: num(r.failed.length), why: first }), 'error', 7000);
}

/** A selection saved: the folder asked for (the last one offered first), the progress told through `status`, the
 *  result said. */
export async function saveSelection(paths: string[], status?: (s: string) => void): Promise<SaveReport | null> {
  const O = await import('./ops'); let dest: SaveDest | 'pick' = 'pick';
  if (captureIO().kind !== 'web') { const last = O.lastSaveDest(); if (last && (await O.lastDestOk(last))) { const c = await chooseDest(last); if (!c) return null; dest = c; } }
  status?.(t('capSavingN', { n: `${num(0)}/${num(paths.length)}` }));
  try {
    const r = await O.saveItemsTo(paths, { dest, onStep: (d, n) => status?.(t('capSavingN', { n: `${num(d)}/${num(n)}` })) });
    tellSave(r); return r;
  } finally { status?.(''); }
}
