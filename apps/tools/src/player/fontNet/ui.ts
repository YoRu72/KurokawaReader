// Online fonts, the screens: the player's Fonts list (the «Details» of «Fonts for this subtitle»: one row per family the
// subtitle uses, with where it was found or what the online search made of it, live) and the «Online fonts» group of
// Settings → Player → Subtitles (the switch, the sources in order, the licence switch, Wi-Fi only on a phone, the
// fetched fonts and their size). Loaded only when one of them opens; nothing here is in the start-up code. The engine's
// states come through subscribe(); each screen lets go of its listeners when it closes.
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { t, localDigits, formatBytes } from '../../i18n';
import { getSettings, updateSettings } from '../../settings';
import { fontRowsOf, foundOf, type FontPlace, type FontReport } from '../fontResolve';
import * as N from './index';
import type { Licence } from './source';
import type { StoredFont } from './store';

type Prefs = NonNullable<ReturnType<typeof getSettings>['onlineFonts']>;
const prefs = (): Prefs => getSettings().onlineFonts ?? {};
const enabled = (): boolean => prefs().enabled !== false;
/** One online-fonts setting changed, and the engine told. */
async function setPref(p: Partial<Prefs>): Promise<void> { updateSettings({ onlineFonts: { ...prefs(), ...p } }); await N.prefsChanged(); }

/** A source's name on screen: its definition's own label (sources.ts); its place in the list when it has none. */
export function sourceName(id: string): string { const all = N.sourceDefs(); const i = all.findIndex((s) => s.id === id); return all[i]?.label || t('fnSourceN', { n: localDigits(i >= 0 ? i + 1 : 1) }); }
const LIC: Record<Licence, 'fnLicFree'> = { free: 'fnLicFree', personal: 'fnLicPersonal' as 'fnLicFree', trial: 'fnLicTrial' as 'fnLicFree', commercial: 'fnLicCommercial' as 'fnLicFree', unknown: 'fnLicUnknown' as 'fnLicFree' };
export const licenceName = (l: Licence | undefined): string => t(LIC[l ?? 'unknown'] ?? 'fnLicUnknown');
const fetchedLine = (source: string, lic: Licence | undefined): string => t('fnFetched', { source: sourceName(source), licence: licenceName(lic) });
const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
const isPc = (): boolean => document.documentElement.classList.contains('pc');
/** The app's own small progress ring (never the browser's spinner). */
const ring = (): HTMLElement => h('span', { class: 'kt-fn-ring', role: 'progressbar', 'aria-label': t('fnSearching') });
const sw = (label: string, hint: string | null, on: boolean, set: (v: boolean) => void, data: string): HTMLElement =>
  h('label', { class: 'row switch-row kt-fn-switch', 'data-fn': data }, h('span', { class: 'grow' }, label, hint ? h('small', { class: 'src', style: { display: 'block' } }, hint) : null),
    h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

/** The words for a family's online state (none for one still to be asked). */
function stateWords(s: N.FamilyState): string {
  switch (s.state) {
    case 'searching': return t('fnSearching');
    case 'saved': case 'present': return s.source ? fetchedLine(s.source, s.licence) : t('fontsAtApp');
    case 'notFound': return t('fnNotFound');
    case 'needsUser': return t('fnNeedsUser');
    case 'skippedLicence': return t('fnSkipped');
    case 'tooBig': return t('fnTooBig');
    case 'offline': return t('fnOffline');
    case 'wrongFont': return t('fnWrongFont');
    case 'unsupported': return t('fnUnsupported');
    default: return t('fnFailed');
  }
}

/**
 * The player's Fonts list: «Find missing fonts online» on top (the same setting as in Settings), then one row per family
 * the subtitle uses — in the video, with the subtitle, in the app, the fonts folder, this computer, fetched (its source
 * and licence), searching, not found, replaced by the fallback, needs you, skipped, too big, offline — with «Search
 * again» or «Remove» where they apply. `report` is read again at each change; `want` asks the player to look for its
 * missing fonts (the switch turned on).
 */
export function fontsListSheet(o: { report: () => FontReport | null; fallback: () => string; want: () => void }): { close: () => void; el: HTMLElement } {
  let unsub: (() => void) | null = null; let onRep: (() => void) | null = null; let frame = 0; let stopRetry: (() => void) | null = null;
  const sh = openSheet(t('fontsDetailsTitle'), t('close'), { onClose: () => { unsub?.(); unsub = null; stopRetry?.(); stopRetry = null; if (onRep) window.removeEventListener('kt-fontreport', onRep); onRep = null; if (frame) cancelAnimationFrame(frame); frame = 0; } });
  sh.el.classList.add('kt-fontdetails', 'kt-fn-sheet');
  const count = h('p', { class: 'hint kt-fn-count' }); const list = h('ul', { class: 'kt-fontdet-list' });
  let stored = new Map<string, StoredFont>();
  const readStore = async () => { const m = new Map<string, StoredFont>(); for (const x of await N.fetchedFonts().catch(() => [])) if (!m.has(norm(x.family))) m.set(norm(x.family), x); stored = m; };
  const word = (p: FontPlace): string => ({ file: t('fontsAtFile'), beside: t('fontsAtBeside'), app: t('fontsAtApp'), folder: t('fontsAtFolder'), computer: t('fontsAtComputer'), bundled: t('fontsAtBundled'), missing: t('fontsAtMissing', { font: o.fallback() }) })[p];
  const check = async (name: string, host: string) => {
    const { confirmSheet } = await import('../../ui/undo');
    // (The source's page in the app's own page view; when he has closed it, he says whether he passed it.)
    const yes = await N.openCheck({ host, family: name, title: t('fnCheckTitle'), finished: () => confirmSheet(t('fnCheckAsk'), [t('fnCheckAskLine')], t('fnSearchAgain'), false) });
    if (yes && N.stateOf(name)?.state === 'needsUser') toast(t('fnCheckAgain'), 'info', 6000);
  };
  const again = (name: string) => { const s = N.stateOf(name); if (s?.state === 'needsUser' && s.host) N.resumeHost(s.host); void N.ensureFonts([name], { force: true }); };
  const remove = async (x: StoredFont) => {
    await N.removeFetched([x.id]); toast(t('fnRemoved', { name: x.family }));
    // (The player resolves its fonts again: the family is no longer in the app.)
    window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); await readStore(); draw();
  };
  const draw = () => {
    const r = o.report(); if (!sh.el.isConnected) return;
    if (!r) { count.textContent = ''; list.replaceChildren(); return; }
    const rows = fontRowsOf(r); count.textContent = t('fontsForSub', { n: localDigits(foundOf(r).found), m: localDigits(rows.length) });
    const on = enabled();
    list.replaceChildren(...rows.map((x) => {
      const st = N.stateOf(x.name); const kept = stored.get(norm(x.name));
      const fetched = kept && x.place !== 'missing' ? fetchedLine(kept.source, kept.licence) : st && (st.state === 'saved' || (st.state === 'present' && st.source)) ? stateWords(st) : '';
      // (Where it is; for a missing one, the fallback drawn and, beneath, what the online search made of it.)
      const where = fetched || word(x.place);
      const net = x.place === 'missing' && st && !fetched ? st.state : fetched ? 'saved' : '';
      const line = x.place === 'missing' && st && !fetched ? h('small', { class: 'kt-fontdet-net', dir: 'auto', title: stateWords(st) }, st.state === 'searching' ? ring() : null, h('span', null, stateWords(st))) : null;
      let act: HTMLElement | null = null;
      if (kept && fetched) act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-remove', onclick: () => void remove(kept) }, icon('trash'), t('remove'));
      else if (x.place === 'missing' && on && st?.state === 'needsUser' && st.host && !fetched) { const host = st.host; act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-check', onclick: () => void check(x.name, host) }, icon('external'), t('fnOpenCheck')); }
      else if (x.place === 'missing' && on && st && st.state !== 'searching' && !fetched) act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-again', onclick: () => again(x.name) }, icon('refresh'), t('fnSearchAgain'));
      const bad = x.place === 'missing' && !fetched && (!st || ['notFound', 'failed', 'wrongFont', 'unsupported'].includes(st.state));
      return h('li', { class: 'kt-fontdet-row' + (bad ? ' missing' : '') + (act ? ' has-act' : ''), 'data-place': x.place, 'data-net': net || null, 'data-family': x.name },
        icon(bad ? 'alert' : fetched ? 'download' : 'type'), h('span', { class: 'kt-fontdet-name', dir: 'auto' }, x.name), h('span', { class: 'kt-fontdet-lines' }, h('small', { class: 'kt-fontdet-where', dir: 'auto', title: where }, where), line), act ? h('div', { class: 'kt-fontdet-act' }, act) : null);
    }));
  };
  const soon = () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; void readStore().then(draw); }); };
  const top = sw(t('fnFind'), t('fnFindHintSheet'), enabled(), (v) => { void setPref({ enabled: v }).then(() => { if (v) o.want(); draw(); }); }, 'enabled');
  sh.body.append(top, count, list);
  unsub = N.subscribe(soon); stopRetry = N.retryWhenOnline();
  onRep = () => soon(); window.addEventListener('kt-fontreport', onRep);
  void readStore().then(draw); draw();
  return { close: sh.close, el: sh.el };
}

/**
 * Settings → Player → Subtitles → «Online fonts»: on/off; the sources, each with a switch, moved up and down (the order
 * asked); «Skip trial and commercial-only fonts»; on a phone «Wi-Fi only»; «Fetched fonts: N · X of CAP» with «Clear»;
 * the fetched fonts, each with its source, licence, size and Remove. `desktop`: a computer's (no phone-only row).
 */
export function onlineFontsGroup(box: HTMLElement, desktop: boolean): void {
  box.classList.add('kt-fn-group'); box.dataset.row = 'onlinefonts';
  const srcBox = h('div', { class: 'kt-fn-sources' }); const cache = h('div', { class: 'kt-fn-cache' }); const list = h('div', { class: 'kt-fn-list' });
  const order = (): { id: string; on: boolean }[] => {
    const all = N.sourceDefs(); const mine = (prefs().sources ?? []).filter((s) => all.some((d) => d.id === s.id)); const seen = new Set(mine.map((s) => s.id));
    return [...mine.map((s) => ({ id: s.id, on: s.on !== false })), ...all.filter((d) => !seen.has(d.id)).map((d) => ({ id: d.id, on: true }))];
  };
  const drawSources = () => {
    const o = order();
    const move = (i: number, d: number) => { const n = [...o]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; void setPref({ sources: n }).then(() => { drawSources(); (srcBox.querySelectorAll<HTMLElement>('.kt-fn-src')[j]?.querySelector<HTMLElement>(d < 0 ? '[data-act="fn-up"]' : '[data-act="fn-down"]') ?? srcBox.querySelectorAll<HTMLElement>('.kt-fn-src')[j]?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true }); }); };
    srcBox.replaceChildren(h('div', { class: 'kt-fn-sub' }, t('fnSources'), h('small', { class: 'src', style: { display: 'block' } }, t('fnSourcesHint'))), ...o.map((s, i) => {
      const up = iconButton('chevronUp', t('fnUp'), () => move(i, -1)); up.dataset.act = 'fn-up'; up.disabled = i === 0;
      const down = iconButton('chevronDown', t('fnDown'), () => move(i, 1)); down.dataset.act = 'fn-down'; down.disabled = i === o.length - 1;
      const name = sourceName(s.id);
      return h('div', { class: 'switch-row kt-fn-src', 'data-src': s.id }, h('span', { class: 'grow kt-fn-src-name' }, h('span', { class: 'kt-fn-pos' }, localDigits(i + 1)), name),
        ...(o.length > 1 ? [h('div', { class: 'kt-fn-move' }, up, down)] : []),
        h('label', { class: 'kt-fn-src-sw' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': name, checked: s.on, onchange: (e: Event) => { const n = order().map((x) => (x.id === s.id ? { ...x, on: (e.target as HTMLInputElement).checked } : x)); void setPref({ sources: n }); } })));
    }));
  };
  const drawStore = async () => {
    const all = await N.fetchedFonts().catch(() => [] as StoredFont[]); const size = all.reduce((a, x) => a + x.size, 0);
    const cap = (await import('../fontDir')).capMb() * (1 << 20);
    cache.replaceChildren(h('span', { class: 'grow kt-fn-cache-text' }, t('fnCache', { n: localDigits(all.length), size: formatBytes(size), cap: formatBytes(cap) })),
      h('button', { type: 'button', class: 'btn tonal kt-fn-clear', 'data-act': 'fn-clear', disabled: !all.length, onclick: async () => {
        const { confirmSheet } = await import('../../ui/undo');
        if (!(await confirmSheet(t('fnClearAsk'), [t('fnClearAskLine')], t('fnClear')))) return;
        const n = await N.removeFetched(); toast(t('fnCleared', { n: localDigits(n) })); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); void drawStore();
      } }, icon('trash'), t('fnClear')));
    list.replaceChildren(...(all.length ? all.map((x) => h('div', { class: 'kt-fn-font', 'data-family': x.family }, icon('type'),
      h('span', { class: 'grow kt-fn-font-text' }, h('span', { class: 'kt-fn-font-name', dir: 'auto' }, x.family), h('small', { class: 'src', dir: 'auto' }, [sourceName(x.source), licenceName(x.licence), formatBytes(x.size)].join(' · '))),
      (() => { const b = iconButton('trash', t('remove'), () => { void N.removeFetched([x.id]).then(() => { toast(t('fnRemoved', { name: x.family })); void drawStore(); }); }); b.dataset.act = 'fn-remove'; return b; })()))
      : [h('p', { class: 'empty small kt-fn-none' }, t('fnNone'))]));
  };
  const rest = h('div', { class: 'kt-fn-rest' });
  const fill = () => {
    rest.hidden = !enabled();
    rest.replaceChildren(srcBox,
      sw(t('fnSkipRestricted'), t('fnSkipRestrictedHint'), prefs().skipRestricted !== false, (v) => void setPref({ skipRestricted: v }), 'skip'),
      ...(desktop ? [] : [sw(t('fnWifiOnly'), t('fnWifiOnlyHint'), prefs().wifiOnly === true, (v) => void setPref({ wifiOnly: v }), 'wifi')]),
      cache, list);
  };
  box.replaceChildren(h('span', { class: 'kt-fontdir-title kt-fn-title' }, t('fnTitle')),
    sw(t('fnFind'), t('fnFindHint'), enabled(), (v) => { void setPref({ enabled: v }).then(() => { if (v) { drawSources(); fill(); void drawStore(); } else rest.hidden = true; }); }, 'enabled'), rest);
  drawSources(); fill(); void drawStore();
}
