// «Saving to» (D13, after Harbor's save-location chip): the Downloads page's folder chip opens this — the whole path,
// Change (the same picker as Settings), Show in folder, back to the default, and the folder layout (dlLayoutUi.ts).
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { ktPlugin } from '../native';

type Desk = { pickDir?(): Promise<string | null>; openPath?(p: string): Promise<unknown> };

export function savingToSheet(defDir: string, changed: () => void): void {
  const sh = openSheet(t('dlSavingToTitle'), t('close'));
  const desk = window.kurokawaTools as unknown as Desk | undefined;
  const draw = () => {
    const s = getSettings(); const dir = s.downloadDir || defDir;
    const canPick = !!(desk?.pickDir || ktPlugin());
    const change = async () => {
      try {
        let d: string | null = null; if (desk?.pickDir) d = await desk.pickDir(); else if (ktPlugin()) d = (await ktPlugin()!.pickDir()).dir;
        if (!d) return; updateSettings({ downloadDir: d }); const ok = await import('./folderAccess').then((m) => m.ensureFolderAccess(d!)); if (ok) toast(t('folderPicked', { dir: d })); draw(); changed();
      } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
    };
    const open = () => { if (!dir) return; if (desk?.openPath) void desk.openPath(dir).catch((e) => toast(String((e as Error).message ?? e), 'error')); else void import('./folder').then((m) => { sh.close(); if (!m.filesAt(dir)) m.folderSheet(dir); }); };
    const slot = h('div', { class: 'dl-layout-slot' }); void import('./dlLayoutUi').then((m) => slot.replaceChildren(m.layoutBlock(draw)));
    sh.body.replaceChildren(
      h('p', { class: 'src dl-saving-path', dir: 'auto' }, s.downloadDir || defDir || t('defaultFolder')),
      h('div', { class: 'dl-saving-acts' },
        canPick ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'change', onclick: () => void change() }, icon('folder'), t('changeFolder')) : null,
        dir && (desk?.openPath || ktPlugin()) ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'open', onclick: open }, icon('external'), t('showInFolder')) : null,
        s.downloadDir ? h('button', { type: 'button', class: 'btn text small', 'data-act': 'reset', onclick: () => { updateSettings({ downloadDir: '' }); draw(); changed(); } }, icon('refresh'), t('cacheDirReset')) : null),
      slot);
  };
  draw();
}
