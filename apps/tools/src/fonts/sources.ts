// «Sources» of the Fonts page: where a missing font is looked for — by section, each with its switch, its place in the
// order, its last answer and a test —, and what becomes of the fonts fetched: kept on the device by themselves or not, over
// Wi-Fi only or not, how much room they take, all of them saved, installed or cleared.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import * as N from '../player/fontNet';
import type { StoredFont } from '../player/fontNet/store';
import { GROUPS, groupOf, type Group } from '../../../../shared/font-ts/source';
import { keepMode } from '../player/fontNet/keepNative';
import { installAndSay, saveFonts, sourceName } from '../player/fontNet/ui';
import { btn, ring, searchField } from './bits';

type Prefs = NonNullable<ReturnType<typeof getSettings>['onlineFonts']>;
const prefs = (): Prefs => getSettings().onlineFonts ?? {};
const setPref = async (p: Partial<Prefs>): Promise<void> => { updateSettings({ onlineFonts: { ...prefs(), ...p } }); await N.prefsChanged(); };
const sw = (label: string, hint: string | null, on: boolean, set: (v: boolean) => void, data: string): HTMLElement =>
  h('label', { class: 'row switch-row kt-fn-switch', 'data-fn': data }, h('span', { class: 'grow' }, label, hint ? h('small', { class: 'src', style: { display: 'block' } }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

/** `changed`: the fonts fetched were cleared, saved or installed (the page reads them again). */
export function openSources(o: { desktop: boolean; changed?: () => void; at?: Event }): void {
  const sh = openSheet(t('fnSources'), t('close')); sh.el.classList.add('fp-sources'); const mode = keepMode(); let busy = false;
  const doing = async (run: () => Promise<string | null>): Promise<void> => { if (busy) return; busy = true; cache.classList.add('kt-fn-busy'); try { const line = await run(); if (line) toast(line, 'info', 5000); } finally { busy = false; cache.classList.remove('kt-fn-busy'); await drawStore(); o.changed?.(); } };
  const cache = h('div', { class: 'kt-fn-cache' });
  const order = (): { id: string; on: boolean }[] => N.sourceOrder(prefs().sources ?? [], N.sourceDefs());
  // (FONTNET-100: over a hundred sources) A search box; the sources by section (every script, Arabic, Latin, CJK,
  // other), each section folded with its count and a switch for all of it; each source with its last answer and a
  // «Test». Opened sections and the search are kept while the list is drawn again.
  const openGroups = new Set<string>(); let query = ''; const testing = new Set<string>();
  const listBox = h('div', { class: 'kt-fn-srcs', role: 'list' }); const total = h('small', { class: 'src kt-fn-total' });
  const secs = (ms: number) => t('fnSecs', { s: localDigits((ms / 1000).toFixed(ms < 10_000 ? 1 : 0)) });
  const resWord = (r: string): string => (r === 'saved' || r === 'found' ? t('fnResFound') : r === 'challenge' || r === 'paused' ? t('fnResCheck') : r === 'offline' ? t('fnOffline') : r === 'notFound' || r === 'ok' || r === 'wrongFont' || r === 'unsupported' || r === 'tooBig' ? t('fnResAnswers') : t('fnResFailed'));
  const lastLine = (id: string): string => {
    if (testing.has(id)) return t('fnTesting');
    const st = N.sourceStats()[id]; if (!st) return '';
    if (N.sourceResting(id)) return t('fnResting', { time: new Date(st.rest).toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' }) });
    const x = st.test && (!st.last || st.test.at >= st.last.at) ? st.test : st.last; if (!x) return '';
    const bits = [`${st.test === x ? `${t('fnTest')}: ` : ''}${resWord(x.r)}`, x.ms ? secs(x.ms) : '']; if (st.asks) bits.push(t('fnHitRate', { n: localDigits(st.hits), m: localDigits(st.asks) }));
    return bits.filter(Boolean).join(' · ');
  };
  const SCRIPT_KEY = { all: 'fnForAll', arabic: 'fnForArabic', latin: 'fnForLatin', cjk: 'fnForCjk', cyrillic: 'fnForCyrillic', greek: 'fnForGreek', hebrew: 'fnForHebrew', thai: 'fnForThai', indic: 'fnForIndic', other: 'fnForOther' } as const;
  const GROUP_KEY = { open: 'fnGroupOpen', arabic: 'fnGroupArabic', latin: 'fnGroupLatin', cjk: 'fnGroupCjk', other: 'fnGroupOther' } as const;
  const scriptWord = (x: string): string => t(SCRIPT_KEY[x as keyof typeof SCRIPT_KEY] ?? 'fnForOther');
  const groupWord = (g: Group): string => t(GROUP_KEY[g]);
  const setOn = (ids: Set<string>, on: boolean) => { const n = order().map((x) => (ids.has(x.id) ? { ...x, on } : x)); void setPref({ sources: n }).then(drawList); };
  const drawList = () => {
    const o = order(); const defs = new Map(N.sourceDefs().map((d) => [d.id, d])); const top = listBox.scrollTop;
    total.textContent = t('fnOnCount', { n: localDigits(o.filter((x) => x.on).length), m: localDigits(o.length) });
    // (Up and down move a source past the next one of its own section: the order asked, as before.)
    const move = (id: string, dir: number) => {
      const g = groupOf(defs.get(id) ?? {}); const n = [...o]; const i = n.findIndex((x) => x.id === id); let j = i + dir;
      while (j >= 0 && j < n.length && groupOf(defs.get(n[j].id) ?? {}) !== g) j += dir; if (j < 0 || j >= n.length) return;
      [n[i], n[j]] = [n[j], n[i]];
      void setPref({ sources: n }).then(() => { drawList(); const row = listBox.querySelector<HTMLElement>(`[data-src="${id}"]`); row?.scrollIntoView({ block: 'nearest' }); row?.querySelector<HTMLElement>(dir < 0 ? '[data-act="fn-up"]' : '[data-act="fn-down"]')?.focus({ preventScroll: true }); });
    };
    const sections = GROUPS.map((g) => {
      const members = o.map((s, i) => ({ s, i, d: defs.get(s.id)! })).filter((x) => x.d && groupOf(x.d) === g); if (!members.length) return null;
      const shown = query ? members.filter((x) => `${x.d.label} ${sourceName(x.s.id)} ${(x.d.scripts ?? []).map(scriptWord).join(' ')}`.toLowerCase().includes(query)) : members;
      if (query && !shown.length) return null;
      const open = !!query || openGroups.has(g); const onN = members.filter((x) => x.s.on).length;
      const head = h('button', { type: 'button', class: 'kt-fn-gh', 'aria-expanded': String(open), 'data-act': 'fn-group', onclick: () => { if (openGroups.has(g)) openGroups.delete(g); else openGroups.add(g); drawList(); } },
        icon(open ? 'chevronDown' : 'chevronRight'), h('span', { class: 'grow kt-fn-gname' }, groupWord(g), h('small', { class: 'src' }, t('fnOnCount', { n: localDigits(onN), m: localDigits(members.length) }))));
      const all = h('label', { class: 'kt-fn-src-sw kt-fn-gsw' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': t('fnGroupAll', { group: groupWord(g) }), checked: onN === members.length, onchange: (e: Event) => setOn(new Set(members.map((x) => x.s.id)), (e.target as HTMLInputElement).checked) }));
      const rows = open ? shown.map(({ s, i, d }, k) => {
        const name = sourceName(s.id); const sc = (d.scripts ?? []).map(scriptWord).join(' · '); const line = lastLine(s.id);
        const up = iconButton('chevronUp', t('fnUp'), () => move(s.id, -1)); up.dataset.act = 'fn-up'; up.disabled = !!query || k === 0;
        const down = iconButton('chevronDown', t('fnDown'), () => move(s.id, 1)); down.dataset.act = 'fn-down'; down.disabled = !!query || k === shown.length - 1;
        const test = iconButton('gauge', `${t('fnTest')}: ${name}`, () => { testing.add(s.id); drawList(); void N.testSource(s.id).finally(() => { testing.delete(s.id); drawList(); }); }); test.dataset.act = 'fn-test'; test.disabled = testing.has(s.id);
        return h('div', { class: 'switch-row kt-fn-src', role: 'listitem', 'data-src': s.id, 'data-resting': N.sourceResting(s.id) ? '1' : null },
          h('span', { class: 'grow kt-fn-src-name' }, h('span', { class: 'kt-fn-pos' }, localDigits(i + 1)), h('span', { class: 'kt-fn-src-text' }, h('span', { class: 'kt-fn-src-label', dir: 'ltr' }, name), sc ? h('small', { class: 'src kt-fn-src-covers' }, sc) : null, line ? h('small', { class: 'src kt-fn-src-last', dir: 'auto' }, testing.has(s.id) ? ring() : null, line) : null)),
          h('div', { class: 'kt-fn-move' }, test, up, down),
          h('label', { class: 'kt-fn-src-sw' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': name, checked: s.on, onchange: (e: Event) => { const n = order().map((x) => (x.id === s.id ? { ...x, on: (e.target as HTMLInputElement).checked } : x)); void setPref({ sources: n }).then(drawList); } })));
      }) : [];
      return h('div', { class: 'kt-fn-sec', 'data-group': g, 'data-open': open ? '1' : null }, h('div', { class: 'switch-row kt-fn-ghead' }, head, all), ...rows);
    }).filter((x) => !!x) as HTMLElement[];
    listBox.replaceChildren(...(sections.length ? sections : [h('p', { class: 'empty small kt-fn-none' }, t('fnNoMatch'))]));
    listBox.scrollTop = top;
  };
  const drawStore = async (): Promise<void> => {
    const all = await N.fetchedFonts().catch(() => [] as StoredFont[]); const size = all.reduce((a, x) => a + x.size, 0); const cap = (await import('../player/fontDir')).capMb() * (1 << 20);
    const bulk = mode === 'phone' ? btn('folder', t('fnSaveAll'), 'fn-save-all', () => void doing(() => saveFonts(all))) : mode === 'windows' ? btn('download', t('fnInstallAll'), 'fn-install-all', () => void doing(() => installAndSay(all))) : null; if (bulk) bulk.disabled = !all.length;
    const clear = btn('trash', t('fnClear'), 'fn-clear', async () => {
      const { confirmSheet } = await import('../ui/askFirst'); if (!(await confirmSheet(t('fnClearAsk'), [t('fnClearAskLine')], t('fnClear')))) return;
      const n = await N.removeFetched(); toast(t('fnCleared', { n: localDigits(n) })); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); await drawStore(); o.changed?.();
    }); clear.disabled = !all.length;
    cache.replaceChildren(h('span', { class: 'grow kt-fn-cache-text' }, t('fnCache', { n: localDigits(all.length), size: formatBytes(size), cap: formatBytes(cap) })), h('div', { class: 'kt-fn-btns' + (bulk ? ' two' : '') }, bulk, clear));
  };
  const field = searchField(t('fnSearchSources'), (v) => { query = v.trim().toLowerCase(); drawList(); }); field.input.classList.add('kt-fn-q');
  sh.el.insertBefore(h('div', { class: 'fp-src-top' }, field.el, total), sh.body);
  sh.body.append(h('div', { class: 'kt-fn-group', 'data-row': 'onlinefonts' }, listBox,
    ...(mode ? [sw(t('fnKeepAuto'), t(mode === 'phone' ? 'fnKeepAutoPhone' : 'fnKeepAutoPc'), prefs().keep === true, (v) => void setPref({ keep: v }), 'keep')] : []),
    ...(o.desktop ? [] : [sw(t('fnWifiOnly'), t('fnWifiOnlyHint'), prefs().wifiOnly === true, (v) => void setPref({ wifiOnly: v }), 'wifi')]), cache));
  drawList(); void drawStore();
}
