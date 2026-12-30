// A book from a link (a PDF or an EPUB on the web, as a download manager takes one from the clipboard): fetched through
// the downloads — in the background, with its progress — into the library. `address`: the link another app shared
// (src/sources/linkopen.ts); without one, the clipboard's link, when it holds one, is offered.
import { h, icon, openSheet, toast } from './dom';
import { t } from '../i18n';
import { navigate } from '../router';
import { safeDecode } from '../formats/types';

export async function fromLinkSheet(address = ''): Promise<void> {
  const sh = openSheet(t('importFromLink'), t('close'));
  sh.el.classList.add('from-link'); sh.body.style.fontFamily = 'var(--font-ui)';
  const addr = h('input', { type: 'url', placeholder: 'https://…/book.epub', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', dir: 'ltr', value: address }) as HTMLInputElement;
  const status = h('p', { class: 'hint' }, t('importFromLinkHint'));
  sh.body.append(h('label', { class: 'field' }, h('span', null, t('link')), addr), status);
  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    let url = addr.value.trim(); if (!url) { addr.focus(); return; }
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    let u: URL; try { u = new URL(url); } catch { status.textContent = t('badLink'); return; }
    const name = safeDecode(u.pathname.split('/').pop() || '') || u.host;
    // (A novel's page, a Shamela book, an Archive item — not a file: opened in its source.)
    if (!/\.[a-z0-9]{2,5}$/i.test(u.pathname)) { const { targetOf } = await import('../sources/linkopen'); const to = await targetOf(url); if ('route' in to) { sh.close(); navigate(to.route); return; } }
    go.disabled = true; status.textContent = t('downloadStartedBg');
    const { startDownload } = await import('../downloads');
    sh.close();
    try { await startDownload({ url, name: /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}.bin`, title: name.replace(/\.[a-z0-9]{2,5}$/i, ''), then: { srcId: 'link', itemId: url, title: name } }); toast(t('addedToLibrary')); }
    catch (e) { if (String((e as Error)?.message) !== 'cancelled') toast(String((e as Error)?.message ?? e), 'error', 6000); }
  } }, icon('download'), t('download')) as HTMLButtonElement;
  // (A shared link may be a page after all.)
  if (address) sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => { sh.close(); void import('../sources/http').then((m) => m.openBrowser(address)); } }, icon('globe'), t('ffOpenSite')));
  sh.actions.append(go);
  addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
  if (address) { go.focus({ preventScroll: true }); return; }
  try { const clip = (await navigator.clipboard?.readText?.())?.trim(); if (clip && /^https?:\/\/\S+$/i.test(clip) && !addr.value) addr.value = clip; } catch { /* no leave */ }
  setTimeout(() => addr.focus(), 60);
}
