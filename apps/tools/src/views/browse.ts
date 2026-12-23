// «Browse the web» from the + menu: an address or words to search, and the sites opened lately.
import { h, icon, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { openBrowser, recentSites, forgetRecent, addressOf } from '../browser';
import { browserData, engineOf, pageName, siteOf } from '../browserData';

/** A text from another app opened in the browser: the link in it, or its words searched for. */
export async function browseText(text: string): Promise<void> {
  openBrowser(/https?:\/\/[^\s<>"]+/i.exec(text)?.[0] ?? addressOf(text.slice(0, 300), engineOf(await browserData())).url);
}

export function browseSheet(initial = ''): void {
  const sh = openSheet(t('browseTitle'), t('close')); let engine = engineOf(null); const data = browserData(); void data.then((d) => { engine = engineOf(d); });
  const input = h('input', { type: 'text', inputmode: 'url', dir: 'ltr', class: 'search-input', value: initial, placeholder: t('browsePh'), autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go' }) as HTMLInputElement;
  const go = () => { const u = addressOf(input.value, engine).url; sh.close(); openBrowser(u); };
  // (D5: what Go will do, said as it is typed — an address opened, or words searched for.)
  const will = h('p', { class: 'hint browse-will', 'aria-live': 'polite', dir: 'auto' });
  const say = () => { const v = input.value.trim(); const a = addressOf(v, engine); will.hidden = !v; will.textContent = !v ? '' : a.search ? t('browseWillSearch', { q: v }) : t('browseWillOpen', { url: a.url }); };
  input.addEventListener('input', say); say();
  sh.body.append(h('form', { class: 'search-form', onsubmit: (e: Event) => { e.preventDefault(); go(); } }, input), will);
  const recent = (rec: string[]): Node[] => (rec.length ? [h('span', { class: 'label' }, t('browseRecent')), ...rec.map((u) => h('button', { type: 'button', class: 'dest-row browse-row', onclick: () => { sh.close(); openBrowser(u); } }, icon('globe'), h('span', { class: 'grow', dir: 'ltr' }, u.replace(/^https?:\/\//, ''))))] : []);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); openBrowser(''); } }, icon('external'), t('browseOpen')), h('button', { type: 'button', class: 'btn primary', onclick: go }, icon('globe'), t('browseGo')));
  // (The browser's own bookmarks, kept by the shell.)
  void data.then((d) => {
    // (The last page of each site; what the user cleared or took out of the history is not here either.)
    const seen = new Set<string>(); if (d) forgetRecent(); sh.body.append(...recent(d ? d.history.map((x) => x.url).filter((u) => { const s = siteOf(u); return !seen.has(s) && !!seen.add(s); }).slice(0, 12) : recentSites()));
    if (d?.bookmarks.length) sh.body.append(h('span', { class: 'label' }, t('bwBookmarks')), ...d.bookmarks.slice(0, 12).map((b) => h('button', { type: 'button', class: 'dest-row browse-row', onclick: () => { sh.close(); openBrowser(b.url); } }, icon('bookmark'), h('span', { class: 'grow', dir: 'auto' }, pageName(b))))); });
  setTimeout(() => input.focus(), 60);
}
