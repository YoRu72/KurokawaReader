// (REX) A phone's subtitle file picker inside the app, as REX Player's (PlayerSheets.kt FilePickerDialog): it opens at
// the video's folder (Settings → Subtitles «Open at the video's folder»), else at the folder pinned as the picker's
// own, else where a file was picked last, else the phone's first storage; the files whose name starts with the
// video's are marked and listed first; folders open; «Up» goes to the folder above; «Start here» pins the folder shown;
// «System picker» falls back to Android's own. Subtitle files only (REX's list, sidecarSubs.ts) and packs (.zip, .gz).
import { h, icon, iconButton } from '../ui/dom';
import { t } from '../i18n';
import { ktPlugin } from '../native';
import { openMenu } from './menu/host';
import { subPrefs, setSubPrefs } from './subPrefs';
import { pickerStart, pickerRows, dirOf, type PickEntry as Entry } from './sidecarSubs';

type Plug = { filesList(o: { path: string }): Promise<{ entries: Entry[] }>; filesRoots(): Promise<{ roots: { path: string; readable: boolean }[] }> };
export const canPickInApp = (): boolean => !!(ktPlugin() as unknown as Partial<Plug> | null)?.filesList;
export async function openSubPicker(o: { videoPath?: string; pick(path: string, name: string): Promise<boolean>; system(): void }): Promise<void> {
  const pl = ktPlugin() as unknown as Plug | null; if (!pl?.filesList) { o.system(); return; }
  const roots = await pl.filesRoots().then((r) => r.roots.filter((x) => x.readable).map((x) => x.path)).catch(() => [] as string[]);
  let at = pickerStart(subPrefs().picker, o.videoPath, roots[0] ?? '/storage/emulated/0');
  const sh = openMenu(t('subPickTitle'), { id: 'subpicker', size: 'tall' }); sh.el.classList.add('kt-subpicker');
  const where = h('small', { class: 'src kt-subpick-where', dir: 'ltr' }); const list = h('div', { class: 'dest-list kt-subpick-list' });
  const pin = h('button', { type: 'button', class: 'btn text small kt-subpick-pin' }, icon('folder'), t('subPickPin'));
  const up = iconButton('chevronLeft', t('subPickUp'), () => { if (!roots.includes(at) && at !== '/') void go(dirOf(at)); }); up.classList.add('kt-subpick-up');
  pin.onclick = () => { setSubPrefs({ picker: { ...subPrefs().picker, folder: at } }); pin.setAttribute('aria-pressed', 'true'); };
  const go = async (p: string): Promise<void> => {
    at = p; where.textContent = p; pin.setAttribute('aria-pressed', String(subPrefs().picker.folder === p)); list.replaceChildren(h('p', { class: 'src' }, t('loading')));
    let entries: Entry[] = []; try { entries = (await pl.filesList({ path: p })).entries ?? []; } catch { entries = []; }
    if (at !== p) return; const rows = pickerRows(entries, o.videoPath);
    list.replaceChildren(...(rows.length ? rows.map((e) => h('button', { type: 'button', class: 'dest-row kt-subpick-row' + (e.match ? ' on kt-subpick-match' : ''), dataset: { path: e.path }, onclick: async () => {
      if (e.dir) { void go(e.path); return; }
      if (await o.pick(e.path, e.name)) { setSubPrefs({ picker: { ...subPrefs().picker, last: dirOf(e.path) } }); sh.close(); }
    } }, icon(e.dir ? 'folder' : 'subtitles'), h('span', { class: 'grow name', dir: 'auto' }, e.name), e.match ? h('span', { class: 'kt-subpick-chip' }, t('subPickMatch')) : null)) : [h('p', { class: 'empty small' }, t('subPickEmpty'))]));
  };
  sh.body.append(h('div', { class: 'row kt-subpick-head' }, up, where, pin), list);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal kt-subpick-system', onclick: () => { sh.close(); o.system(); } }, icon('upload'), t('subPickSystem')));
  await go(at);
}
