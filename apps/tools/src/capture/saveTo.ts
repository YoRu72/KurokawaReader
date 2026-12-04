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
/** Where a save's outcome is said: a toast, or (Tools 0.25.1) a line inside the results, never over their controls. */
export type SaveNote = (msg: string, kind: 'info' | 'error', ms: number, action?: { label: string; run: () => void }) => void;
export function tellSave(r: SaveReport, note: SaveNote = toast): void {
  if (r.kind === 'none') return;
  // (Tools 0.25.1: everything asked for was saved there already — nothing copied twice.)
  if (!r.saved && !r.failed.length) { if (r.skipped) note(t('capSaveAlready', { n: countLabel(r.skipped) }), 'info', 4000); return; }
  if (r.kind === 'zip') return;
  const where = `⁨${r.where}⁩`;
  if (!r.failed.length) { note(t('capSavedAll', { n: countLabel(r.saved), where }), 'info', 4000); return; }
  // (The plain reason said; the technical one in the save log, a tap away — Tools 0.24.4.)
  const first = why(r.failed[0].why); const details = { label: t('details'), run: () => void import('./savelog').then((m) => m.openSaveLog()) };
  if (!r.saved) note(t('capSaveNone', { why: first }), 'error', 9000, details);
  else note(t('capSavedSome', { n: num(r.saved), m: num(r.failed.length), why: first }), 'error', 9000, details);
}

/** A selection saved: the folder asked for (the last one offered first), the progress told through `status`, the
 *  result said. */
export async function saveSelection(paths: string[], status?: (s: string) => void, to?: 'gallery', pv?: import('../ui/progress').ProgressView, x?: { /** Paths not in the list (a cached video): what to copy to `key`. */ only?(key: string, paths: string[]): string[]; after?(r: SaveReport): void; note?: SaveNote }): Promise<SaveReport | null> {
  // (Tools 0.25.1: what is saved is marked so, per place; a result saved there already is not copied again.)
  const K = await import('./keep'); const L = await import('./live');
  const only = (key: string, xs: string[]) => (x?.only ? x.only(key, xs) : K.toSave(L.getLib(), xs, key).go);
  const O = await import('./ops'); let dest: SaveDest | 'pick' | 'gallery' = to ?? 'pick';
  if (captureIO().kind !== 'web' && !to) {
    const gallery = captureIO().kind === 'android'; const l0 = O.lastSaveDest(); const last = l0 && (await O.lastDestOk(l0)) ? l0 : null;
    if (gallery || last) { const c = await chooseDest(last, gallery); if (!c) return null; dest = c; }
  }
  if (!pv) status?.(t('capSavingN', { n: `${num(0)}/${num(paths.length)}` }));
  try {
    // (Tools 0.25.1: «3 of 8 · 12.4 MB of 29.6 MB» on the app's own bar — the sizes read first; one not read: the share
    // counted in files.)
    const go = only(dest === 'pick' ? '' : K.destKey(dest), paths); const sizes = pv ? await Promise.all(go.map(async (p) => (O.isWeb(p) ? 0 : (await L.statOf(p))?.size ?? 0))) : [];
    const known = sizes.length > 0 && sizes.every((x) => x > 0); const total = sizes.reduce((a, b) => a + b, 0);
    const step = (d: number, n: number) => { status?.(pv ? '' : t('capSavingN', { n: `${num(d)}/${num(n)}` })); if (!pv) return; const done = sizes.slice(0, d).reduce((a, b) => a + b, 0); pv.set({ done, total: known ? total : 0, item: { i: Math.min(n, d + 1), n, share: n ? d / n : 0 } }); };
    if (pv) step(0, go.length || paths.length);
    const r = await O.saveItemsTo(paths, { dest, only, onStep: step });
    if (r.key && r.savedPaths?.length && !x?.only) L.setLib(K.markSaved(L.getLib(), r.savedPaths, r.key));
    x?.after?.(r);
    tellSave(r, x?.note); return r;
  } finally { status?.(''); pv?.flush(); pv?.clear(); }
}
