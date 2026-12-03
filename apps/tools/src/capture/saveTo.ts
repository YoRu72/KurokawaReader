// Capture — «Save to…» of a selection: the folder used last offered first (its grant still held), else the system's
// picker; the progress said while it copies; then what is really in the folder — «Saved: n», or what was not and why.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, countLabel, countNum, getLang } from '../i18n';
import { captureIO } from './io';
import type { SaveDest, SaveReport } from './ops';

const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));
const WHY: Record<string, () => string> = { noAccess: () => t('capSaveWhyAccess'), missing: () => t('capSaveWhyMissing'), unknown: () => t('capSaveWhyUnknown'), refused: () => t('capSaveWhyRefused'), noSpace: () => t('capSaveWhySpace'), picker: () => t('capSaveWhyPicker') };
const why = (w: string): string => (WHY[w || 'unknown']?.() ?? w.slice(0, 120));

/** Where to: a phone's gallery first (one tap, no picker — Tools 0.24.4), the folder used last, or another: asked in a
 *  small sheet (null: closed). */
function chooseDest(last: SaveDest | null, gallery: boolean): Promise<SaveDest | 'pick' | 'gallery' | null> {
  return new Promise((res) => {
    let done = false; const end = (v: SaveDest | 'pick' | 'gallery' | null) => { if (done) return; done = true; res(v); };
    const sh = openSheet(t('capSaveTo'), t('close'), { stack: true, onClose: () => end(null) }); sh.el.classList.add('cap-save-sheet');
    sh.body.append(h('div', { class: 'dest-list' },
      gallery ? h('button', { type: 'button', class: 'dest-row cap-menu-row', 'data-act': 'save-gallery', onclick: () => { end('gallery'); sh.close(); } }, icon('images'), h('span', { class: 'grow', dir: 'auto' }, t('capSaveGallery'), ' ', h('small', { class: 'src', dir: 'ltr' }, 'Pictures/Kurokawa'))) : null,
      last ? h('button', { type: 'button', class: 'dest-row cap-menu-row', 'data-act': 'save-last', onclick: () => { end(last); sh.close(); } }, icon('folder'), h('span', { class: 'grow', dir: 'auto' }, t('capSaveToLast', { name: `⁨${last.name}⁩` }))) : null,
      h('button', { type: 'button', class: 'dest-row cap-menu-row', 'data-act': 'save-pick', onclick: () => { end('pick'); sh.close(); } }, icon('folderPlus'), h('span', { class: 'grow' }, t('capSaveChoose')))));
  });
}

/** The report said: a toast that tells the truth. */
export function tellSave(r: SaveReport): void {
  if (r.kind === 'none' || r.kind === 'zip') return;
  const where = `⁨${r.where}⁩`;
  if (!r.failed.length) { toast(t('capSavedAll', { n: countLabel(r.saved), where }), 'info', 4000); return; }
  // (The plain reason said; the technical one in the save log, a tap away — Tools 0.24.4.)
  const first = why(r.failed[0].why); const details = { label: t('details'), run: () => void import('./savelog').then((m) => m.openSaveLog()) };
  if (!r.saved) toast(t('capSaveNone', { why: first }), 'error', 9000, details);
  else toast(t('capSavedSome', { n: num(r.saved), m: num(r.failed.length), why: first }), 'error', 9000, details);
}

/** A selection saved: the folder asked for (the last one offered first), the progress told through `status`, the
 *  result said. */
export async function saveSelection(paths: string[], status?: (s: string) => void, to?: 'gallery'): Promise<SaveReport | null> {
  const O = await import('./ops'); let dest: SaveDest | 'pick' | 'gallery' = to ?? 'pick';
  if (captureIO().kind !== 'web' && !to) {
    const gallery = captureIO().kind === 'android'; const l0 = O.lastSaveDest(); const last = l0 && (await O.lastDestOk(l0)) ? l0 : null;
    if (gallery || last) { const c = await chooseDest(last, gallery); if (!c) return null; dest = c; }
  }
  status?.(t('capSavingN', { n: `${num(0)}/${num(paths.length)}` }));
  try {
    const r = await O.saveItemsTo(paths, { dest, onStep: (d, n) => status?.(t('capSavingN', { n: `${num(d)}/${num(n)}` })) });
    tellSave(r); return r;
  } finally { status?.(''); }
}
