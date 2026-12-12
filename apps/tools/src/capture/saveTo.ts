// Capture — «Save to…» of a selection: the folder used last offered first (its grant still held), else the system's
// picker; the progress said while it copies; then what is really in the folder — «Saved n images», or what was not and why.
import { h, icon, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { captureIO } from './io';
import type { SaveDest, SaveReport } from './ops';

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

/** A selection saved: the folder asked for (the last one offered first), its progress and outcome on one card
 *  (saveCard.ts) — `status` only cleared at the end. */
export async function saveSelection(paths: string[], status?: (s: string) => void, to?: 'gallery', x?: { /** Paths not in the list (a cached video): what to copy to `key`. */ only?(key: string, paths: string[]): string[]; after?(r: SaveReport): void }): Promise<SaveReport | null> {
  // (Tools 0.25.1: what is saved is marked so, per place; a result saved there already is not copied again.)
  const K = await import('./keep'); const L = await import('./live'); const C = await import('./saveCard');
  const only = (key: string, xs: string[]) => (x?.only ? x.only(key, xs) : K.toSave(L.getLib(), xs, key).go);
  const O = await import('./ops'); let dest: SaveDest | 'pick' | 'gallery' = to ?? 'pick';
  if (captureIO().kind !== 'web' && !to) {
    const gallery = captureIO().kind === 'android'; const l0 = O.lastSaveDest(); const last = l0 && (await O.lastDestOk(l0)) ? l0 : null;
    if (gallery || last) { const c = await chooseDest(last, gallery); if (!c) return null; dest = c; }
  }
  // (A folder still to be picked: the card waits for the first file, never under the system's picker.)
  if (dest !== 'pick' && captureIO().kind !== 'web') C.saving(0, paths.length);
  try {
    const r = await O.saveItemsTo(paths, { dest, only, onStep: (d, n) => C.saving(d, n) });
    if (r.key && r.savedPaths?.length && !x?.only) L.setLib(K.markSaved(L.getLib(), r.savedPaths, r.key));
    x?.after?.(r);
    C.finished(r, C.allImages(paths), why); return r;
  } finally { C.dismiss(); status?.(''); }
}
