// Settings → Downloads → Browser: the app's own browser's choices, read from the shell that keeps them (browserData.ts):
// the list of ad and tracking sites, what each site may open (asked, allowed, blocked), its history. Loaded with the card.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { nativePlatform } from '../native';
import { browserData, siteOf, ENGINES, type BrowserData, type BrowserOp, type SiteRule } from '../browserData';

export async function browserBlock(slot: HTMLElement): Promise<void> {
  const first = await browserData(); if (!first) { slot.closest<HTMLElement>('.card')?.remove(); return; }
  const input = h('input', { type: 'text', inputmode: 'url', dir: 'ltr', class: 'search-input grow', placeholder: t('browserSitePh'), 'aria-label': t('browserAddSite'), autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done' }) as HTMLInputElement;
  // (A site added starts blocked: what one is added by hand for; its row then offers the others.)
  const add = h('form', { class: 'search-form bw-add', onsubmit: (e: Event) => { e.preventDefault(); const s = siteOf(input.value); if (!/^[^\s.]+(\.[^\s.]+)+$/.test(s)) { toast(t('browserSiteBad'), 'error'); return; } input.value = ''; void act({ op: 'rule', site: s, rule: 'block' }); } }, input,
    h('button', { type: 'submit', class: 'btn tonal' }, icon('plus'), t('browserAddSite')));
  const act = async (o: BrowserOp): Promise<void> => { const d = await browserData(o); if (d) draw(d); };
  const RULES: [SiteRule, string][] = [['ask', t('bwRuleAsk')], ['allow', t('bwRuleAllow')], ['block', t('bwRuleBlock')]];
  const siteRow = (x: BrowserData['sites'][number]): HTMLElement => h('div', { class: 'bw-site', 'data-site': x.site }, h('span', null, h('bdi', { dir: 'ltr' }, x.site)),
    h('div', { class: 'segmented', role: 'group', 'aria-label': x.site }, ...RULES.map(([r, label]) => h('button', { type: 'button', 'aria-pressed': String(r === x.rule), onclick: () => void act({ op: 'rule', site: x.site, rule: r }) }, label))));
  const list = h('div', { class: 'bw-sites' }); const rest = h('div'); const pc = nativePlatform() === 'desktop';
  const ads = h('input', { type: 'checkbox', role: 'switch', onchange: (e: Event) => void act({ op: 'adblock', on: (e.target as HTMLInputElement).checked }) }) as HTMLInputElement;
  const engine = h('select', { 'aria-label': t('bwEngine'), onchange: (e: Event) => void act({ op: 'pref', key: 'engine', value: (e.target as HTMLSelectElement).value }) }, ...Object.keys(ENGINES).map((x) => h('option', { value: x }, x))) as HTMLSelectElement;
  const low = h('input', { type: 'checkbox', role: 'switch', onchange: (e: Event) => void act({ op: 'pref', key: 'bottom', value: (e.target as HTMLInputElement).checked }) }) as HTMLInputElement;
  const draw = (d: BrowserData): void => {
    ads.checked = d.adblock; engine.value = d.prefs.engine && d.prefs.engine in ENGINES ? d.prefs.engine : 'duckduckgo.com'; low.checked = d.prefs.bottom ?? pc;
    list.replaceChildren(...(d.sites.length ? d.sites.map(siteRow) : [h('p', { class: 'hint' }, t('browserSitesNone'))]));
    rest.replaceChildren(h('div', { class: 'row' }, h('span', null, t('bwHistory'), h('small', { class: 'src' }, t('browserHistoryN', { n: localDigits(d.history.length) }))),
      h('button', { type: 'button', class: 'btn tonal small bw-clear', disabled: !d.history.length, onclick: () => { const was = d.history; void act({ op: 'clearHistory' }).then(() => toast(t('browserHistoryCleared'), 'info', 6000, { label: t('bwUndo'), run: () => void act({ op: 'putHistory', list: was }) })); } }, icon('trash'), t('bwClearHistory'))));
  };
  slot.replaceChildren(h('label', { class: 'row' }, h('span', null, t('bwEngine'), h('small', { class: 'src' }, t('bwEngineHint'))), engine), h('label', { class: 'row switch-row' }, h('span', null, t('bwBarLow')), low),
    h('label', { class: 'row switch-row' }, h('span', null, t(pc ? 'bwAdblockPc' : 'bwAdblock'), h('small', { class: 'src' }, t(pc ? 'browserAdblockPcHint' : 'browserAdblockHint'))), ads),
    h('div', { class: 'row' }, h('span', null, t('browserSites'), h('small', { class: 'src' }, t('browserSitesHint')))), list, add, rest);
  draw(first);
}
