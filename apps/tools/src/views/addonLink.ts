// A link that adds a manifest add-on (`kurokawatools://addon?url=…`, or the add-on link scheme) opened with the app:
// never installed by itself — a sheet shows where it comes from (its host and address) and waits for «Install».
import { h, icon, toast, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { addonLink } from '../tv/addonCatalog';

export function addonLinkSheet(raw: string): void {
  const got = addonLink(raw);
  if (!got) { toast(t('addonLinkBad'), 'error', 5000); return; }
  const sh = openSheet(t('addonLinkTitle'), t('cancel'));
  sh.el.classList.add('addon-link-sheet');
  sh.body.append(h('p', { class: 'hint' }, t('addonLinkHint')),
    h('div', { class: 'addon-link-host' }, icon('link'), h('b', { dir: 'ltr' }, got.host)),
    h('p', { class: 'src addon-link-url', dir: 'ltr' }, got.url));
  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    go.disabled = true;
    try { const { installRepo } = await import('../anime/providers'); const r = await installRepo(got.url); sh.close(); toast(t('addonInstalledToast', { name: r[0]?.name ?? got.host })); }
    catch (e) { toast(`${got.host}: ${String((e as Error)?.message ?? e)}`, 'error', 6000); go.disabled = false; }
  } }, icon('plus'), t('addonInstall')) as HTMLButtonElement;
  sh.actions.append(go);
}
