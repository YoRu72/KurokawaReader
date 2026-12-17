// The video library's settings (another player's Media library, Folders and Thumbnail settings): what is scanned
// (.nomedia and dot-folders, folders added by hand), the folders hidden from it, the cards' labels and the Play button,
// pins, the pictures (a cover beside the video, where the frame is taken, the caches cleared) and the history.
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { ktPlugin } from '../native';
import * as L from './vlib';
import type { LibPrefs } from './vlib';

const sw = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const seg = <T extends string | number>(label: string, opts: [T, string][], v: T, set: (x: T) => void) => { const box = h('div', { class: 'chips vl-seg', role: 'radiogroup', 'aria-label': label }); const draw = (cur: T) => box.replaceChildren(...opts.map(([k, l]) => h('button', { type: 'button', class: 'chip' + (k === cur ? ' on' : ''), role: 'radio', 'aria-checked': String(k === cur), onclick: () => { set(k); draw(k); } }, l))); draw(v); return h('div', { class: 'vl-opt' }, h('span', { class: 'vl-opt-label' }, label), box); };

export function librarySettings(changed: () => void): void {
  let pr = L.libPrefs(); let dirty = false; const set = (o: Partial<LibPrefs>) => { pr = L.setLibPrefs(o); dirty = true; };
  const sh = openSheet(t('vlSettings'), t('close'), { onClose: () => { if (dirty) changed(); } }); sh.el.classList.add('vl-opts');
  const pathRows = (key: 'roots' | 'excluded', empty: string) => {
    const box = h('div', { class: 'dest-list vl-paths' });
    const draw = () => box.replaceChildren(...(pr[key].length ? pr[key].map((p) => h('div', { class: 'dest-row' }, icon(key === 'roots' ? 'folder' : 'eyeOff'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, L.baseOf(p) || p), h('small', { class: 'src', dir: 'ltr' }, p)), iconButton('close', t('remove'), () => { set({ [key]: pr[key].filter((x) => x !== p) } as Partial<LibPrefs>); draw(); }))) : [h('p', { class: 'hint' }, empty)]));
    draw(); return { box, draw };
  };
  const roots = pathRows('roots', t('vlRootsNone')); const hidden = pathRows('excluded', t('vlHiddenNone'));
  const addRoot = h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const { pickDir } = await import('./videosLocal'); const d = await pickDir(); if (!d || pr.roots.includes(d)) return; set({ roots: [...pr.roots, d] }); roots.draw(); } }, icon('folderPlus'), t('vlAddRoot'));
  const addHidden = h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const { pickDir } = await import('./videosLocal'); const d = await pickDir(); if (!d || pr.excluded.includes(d)) return; set({ excluded: [...pr.excluded, d] }); hidden.draw(); } }, icon('eyeOff'), t('vlHideFolderPick'));
  const clearHidden = h('button', { type: 'button', class: 'btn text small danger', onclick: () => { set({ excluded: [] }); hidden.draw(); } }, t('vlClearAll'));
  const p = ktPlugin() as unknown as { videoThumbsClear?(): Promise<unknown> } | null;
  sh.body.append(
    h('h4', null, t('vlScan')),
    sw(t('vlNomedia'), pr.nomedia, (v) => set({ nomedia: v }), t('vlNomediaHint')), sw(t('vlHiddenFiles'), pr.hidden, (v) => set({ hidden: v }), t('vlHiddenFilesHint')),
    h('p', { class: 'hint' }, t('vlRootsHint')), roots.box, h('div', { class: 'row-actions' }, addRoot),
    h('h4', null, t('vlHiddenFolders')), h('p', { class: 'hint' }, t('vlHiddenFoldersHint')), hidden.box, h('div', { class: 'row-actions' }, addHidden, clearHidden),
    h('h4', null, t('vlCards')),
    sw(t('vlNewLabel'), pr.newLabel, (v) => set({ newLabel: v }), t('vlNewLabelHint')), seg(t('vlNewDays'), [3, 7, 14, 30].map((d) => [d, localDigits(d)] as [number, string]), pr.newDays, (v) => set({ newDays: v })),
    sw(t('vlHighlight'), pr.highlight, (v) => set({ highlight: v })), sw(t('vlAutoScroll'), pr.autoScroll, (v) => set({ autoScroll: v }), t('vlAutoScrollHint')),
    seg<LibPrefs['playButton']>(t('vlPlayButton'), [['fab', t('vlPlayFab')], ['header', t('vlPlayHeader')], ['off', t('vlPlayOff')]], pr.playButton, (v) => set({ playButton: v })),
    sw(t('vlPinsIsolate'), pr.pinsIsolate, (v) => set({ pinsIsolate: v }), t('vlPinsIsolateHint')),
    h('h4', null, t('vlPictures')),
    sw(t('vlCovers'), pr.covers, (v) => set({ covers: v }), t('vlCoversHint')),
    seg(t('vlThumbPos'), [[-1, t('vlThumbAuto')], [0, t('vlThumbStart')], [10, '10%'], [25, '25%'], [33, '33%'], [50, '50%']] as [number, string][], pr.thumbPos, (v) => set({ thumbPos: v })),
    h('div', { class: 'row-actions' },
      ...(p?.videoThumbsClear ? [h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { await p.videoThumbsClear!().catch(() => undefined); try { localStorage.setItem('kt.videos.thumbGen', String(Date.now())); } catch { /* */ } dirty = true; toast(t('vlThumbsCleared')); } }, icon('images'), t('vlClearThumbs'))] : []),
      h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const m = await import('./videosLocal'); m.clearProbes(); dirty = true; toast(t('vlFactsCleared')); } }, icon('info'), t('vlClearFacts'))),
    h('h4', null, t('vlHistory')),
    sw(t('vlHistoryOn'), pr.history, (v) => set({ history: v }), t('vlHistoryOnHint')),
    sw(t('vlHistoryExternal'), pr.historyExternal, (v) => set({ historyExternal: v }), t('vlHistoryExternalHint')),
    seg(t('vlHistoryMax'), [[300, localDigits(300)], [1000, localDigits(1000)], [5000, localDigits(5000)], [0, t('vlNoLimit')]] as [number, string][], pr.historyMax, (v) => set({ historyMax: v })),
    sw(t('vlDropDeleted'), pr.dropDeleted, (v) => set({ dropDeleted: v }), t('vlDropDeletedHint')),
    h('p', { class: 'hint' }, t('vlIncognitoNote')));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { dirty = true; sh.close(); } }, icon('refresh'), t('vlRescan')));
}
