// Online fonts, the screens: the player's Fonts list (the «Details» of «Fonts for this subtitle»: one row per family the
// subtitle uses, with where it was found or what the online search made of it, live) and the «Online fonts» group of
// Settings → Player → Subtitles (the switch, the sources in order, Wi-Fi only on a phone, the
// fetched fonts and their size). Loaded only when one of them opens; nothing here is in the start-up code. The engine's
// states come through subscribe(); each screen lets go of its listeners when it closes.
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { t, localDigits, formatBytes } from '../../i18n';
import { getSettings, updateSettings } from '../../settings';
import { fontRowsOf, foundOf, fontLabel, type FontPlace, type FontReport } from '../fontResolve';
import * as N from './index';
import type { StoredFont } from './store';
import { tally, type KeepResult } from './keep';
import { isPhone } from '../fontDir';
import { keepMode, saveToFolder, installFonts, installedBySha, uninstallFonts } from './keepNative';
import { openMenu } from '../menu/host';
import { GROUPS, groupOf, type Group } from './source';

type Prefs = NonNullable<ReturnType<typeof getSettings>['onlineFonts']>;
const prefs = (): Prefs => getSettings().onlineFonts ?? {};
const enabled = (): boolean => prefs().enabled !== false;
/** One online-fonts setting changed, and the engine told. */
async function setPref(p: Partial<Prefs>): Promise<void> { updateSettings({ onlineFonts: { ...prefs(), ...p } }); await N.prefsChanged(); }

/** A source's name on screen: its definition's own label (sources.ts); its place in the list when it has none. */
export function sourceName(id: string): string { const all = N.sourceDefs(); const i = all.findIndex((s) => s.id === id); return all[i]?.label || t('fnSourceN', { n: localDigits(i >= 0 ? i + 1 : 1) }); }
/** ('app': a copy of a font that was here, under the name a subtitle asks — index.ts fromHere.) */
const fetchedLine = (source: string): string => (source === 'app' ? t('fontsAtApp') : t('fnFetched', { source: sourceName(source) }));
const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
/** The computer's shell has its own check window (fontwindow.rs). */
const hasCheckWindow = (): boolean => typeof (window as unknown as { kurokawaTools?: { fontWindow?: unknown } }).kurokawaTools?.fontWindow === 'function';
const isPc = (): boolean => document.documentElement.classList.contains('pc');
/** The app's own small progress ring (never the browser's spinner). */
const ring = (): HTMLElement => h('span', { class: 'kt-fn-ring', role: 'progressbar', 'aria-label': t('fnSearching') });
const sw = (label: string, hint: string | null, on: boolean, set: (v: boolean) => void, data: string): HTMLElement =>
  h('label', { class: 'row switch-row kt-fn-switch', 'data-fn': data }, h('span', { class: 'grow' }, label, hint ? h('small', { class: 'src', style: { display: 'block' } }, hint) : null),
    h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

/* ---------- keeping fetched fonts: a phone's fonts folder, a Windows account ---------- */
/** A batch's result line: «Saved N · already there M» (or Installed…), the failures named. */
export function keepLine(mode: 'phone' | 'windows', rs: KeepResult[]): string {
  const x = tally(rs); let s = t(mode === 'phone' ? 'fnSavedLine' : 'fnInstalledLine', { n: localDigits(x.done), m: localDigits(x.already) });
  if (x.failed.length) s += ' · ' + t('fnKeepFailed', { names: x.failed.map((f) => f.name).join(document.documentElement.lang === 'ar' ? '، ' : ', ') });
  return s;
}
/** A phone: fonts saved into the user's folder; with none chosen (or its grant gone) the folder chooser offered first.
 *  The result line, or null when he chose none. */
export async function saveFonts(list: StoredFont[]): Promise<string | null> {
  let r = await saveToFolder(list);
  if (r.state !== 'ok') {
    const { confirmSheet } = await import('../../ui/undo');
    if (!(await confirmSheet(t(r.state === 'noFolder' ? 'fnNoFolderAsk' : 'fnNoAccess'), [t('fnNoFolderLine')], t('fnChooseFolder'), false))) return null;
    const F = await import('../fontDir'); await F.chooseFolder().catch(() => null);
    if (!getSettings().playerFontsTree) return null;
    r = await saveToFolder(list); if (r.state !== 'ok') { toast(t('fnNoAccess'), 'error', 5000); return null; }
  }
  return keepLine('phone', r.results);
}
/** Windows: fonts installed for this account; the result line. */
export async function installAndSay(list: StoredFont[]): Promise<string> { return keepLine('windows', await installFonts(list)); }

/** The words for a family's online state (none for one still to be asked). */
function stateWords(s: N.FamilyState): string {
  switch (s.state) {
    case 'searching': if (s.loading) return s.loading.percent !== undefined ? `${t('fnLoading')} · ${localDigits(s.loading.percent)}%` : t('fnLoading');
      return s.progress?.total ? `${t('fnSearching')} · ${t('fnAsked', { n: localDigits(s.progress.done), m: localDigits(s.progress.total) })}` : t('fnSearching');
    case 'saved': case 'present': return s.source ? fetchedLine(s.source) + (s.arabicIn ? ` · ${t('fnArabicIn', { x: s.arabicIn })}` : '') : t('fontsAtApp');
    // (A stand-in drawn in its place — never silently; the note says why.)
    case 'replaced': return t('fnReplaced', { x: s.twin ?? '' });
    case 'notFound': return t('fnNotFound');
    case 'needsUser': return t('fnNeedsUser');
    case 'tooBig': return t('fnTooBig');
    case 'offline': return t('fnOffline');
    case 'wrongFont': return t('fnWrongFont');
    case 'unsupported': return t('fnUnsupported');
    default: return t('fnFailed');
  }
}

/**
 * The player's Fonts list: «Find missing fonts online» on top (the same setting as in Settings), then one row per family
 * the subtitle uses — in the video, with the subtitle, in the app, the fonts folder, this computer, fetched (its source),
 * searching, not found, replaced by the fallback, needs you, too big, offline — with «Search
 * again» or «Remove» where they apply. `report` is read again at each change; `want` asks the player to look for its
 * missing fonts (the switch turned on).
 */
export function fontsListSheet(o: { report: () => FontReport | null; fallback: () => string; want: () => void }): { close: () => void; el: HTMLElement } {
  let unsub: (() => void) | null = null; let onRep: (() => void) | null = null; let frame = 0; let stopRetry: (() => void) | null = null;
  const sh = openMenu(t('fontsDetailsTitle'), { onClose: () => { unsub?.(); unsub = null; stopRetry?.(); stopRetry = null; if (onRep) window.removeEventListener('kt-fontreport', onRep); onRep = null; if (frame) cancelAnimationFrame(frame); frame = 0; } });
  sh.el.classList.add('kt-fontdetails', 'kt-fn-sheet');
  const count = h('p', { class: 'hint kt-fn-count' }); const list = h('ul', { class: 'kt-fontdet-list' });
  let stored = new Map<string, StoredFont>();
  const mode = keepMode(); let inst = new Map<string, string>();
  const readStore = async () => { const m = new Map<string, StoredFont>(); for (const x of await N.fetchedFonts().catch(() => [])) if (!m.has(norm(x.family))) m.set(norm(x.family), x); stored = m; if (mode === 'windows') inst = await installedBySha().catch(() => new Map()); };
  // (A fetched font's own menu: save it to the fonts folder on a phone; install or uninstall it on Windows; remove.)
  const menu = (x: StoredFont, e: Event) => {
    const m = openSheet(x.family, t('close'), { stack: true, at: e, menu: true }); m.el.classList.add('kt-fn-menu');
    const row = (ic: string, label: string, act: string, run: () => Promise<void> | void) => h('button', { type: 'button', class: 'dest-row', 'data-act': act, onclick: () => { m.close(); void run(); } }, icon(ic), h('span', { class: 'name' }, label));
    const at = inst.get(x.sha256);
    m.body.append(h('div', { class: 'dest-list' },
      mode === 'phone' ? row('folder', t('fnSaveToFolder'), 'fn-save', async () => { const l = await saveFonts([x]); if (l) toast(l, 'info', 5000); }) : null,
      mode === 'windows' && !at ? row('download', t('fnInstall'), 'fn-install', async () => { toast(await installAndSay([x]), 'info', 5000); await readStore(); draw(); }) : null,
      mode === 'windows' && at ? row('close', t('fnUninstall'), 'fn-uninstall', async () => { const r = await uninstallFonts([at]); toast(r.every((y) => y.result === 'removed') ? t('fnUninstalled', { name: x.family }) : keepLine('windows', r), 'info', 5000); await readStore(); draw(); }) : null,
      row('trash', t('remove'), 'fn-remove', () => remove(x))));
  };
  const word = (p: FontPlace): string => ({ file: t('fontsAtFile'), beside: t('fontsAtBeside'), app: t('fontsAtApp'), folder: t('fontsAtFolder'), computer: t('fontsAtComputer'), bundled: t('fontsAtBundled'), missing: t('fontsAtMissing', { font: fontLabel(o.fallback()) }) })[p];
  const check = async (name: string, host: string) => {
    const { confirmSheet } = await import('../../ui/undo');
    // (The source's page in the app's own page view; when he has closed it, he says whether he passed it.)
    const yes = await N.openCheck({ host, family: name, title: t('fnCheckTitle'), finished: () => confirmSheet(t('fnCheckAsk'), [t('fnCheckAskLine')], t('fnSearchAgain'), false) });
    if (yes && N.stateOf(name)?.state === 'needsUser') toast(t('fnCheckAgain'), 'info', 6000);
  };
  // (A computer: the shell's own check window — the user passes the check and downloads the font there; with the file's
  // address known, a sheet offers to send the still-open window to it. Every file it catches is verified here.)
  const others = (name: string): string[] => { const r = o.report(); return r ? fontRowsOf(r).filter((x) => x.place === 'missing' && norm(x.name) !== norm(name)).map((x) => x.name) : []; };
  const askFetch = (closed: Promise<void>): Promise<boolean> => new Promise((done) => {
    let yes = false; const a = openSheet(t('fnFetchAsk'), t('cancel'), { stack: true, onClose: () => done(yes) }); a.el.classList.add('confirm-sheet', 'kt-fn-fetch');
    a.body.append(h('p', { dir: 'auto' }, t('fnFetchAskLine')));
    a.actions.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'fn-fetch-no', onclick: () => a.close() }, t('cancel')),
      h('button', { type: 'button', class: 'btn primary', 'data-act': 'fn-fetch-yes', onclick: () => { yes = true; a.close(); } }, icon('download'), t('fnFetchHere')));
    void closed.then(() => { if (a.el.isConnected) a.close(); });
  });
  const checkPc = async (name: string, host: string) => {
    await N.openCheckWindow({ host, family: name, title: t('fnCheckWinTitle'), others: () => others(name), ask: askFetch,
      onOpen: (known) => { if (!known) toast(t('fnCheckWinTitle'), 'info', 8000); },
      onFile: (x) => { if (x.result === 'saved') toast(t('fnCaught', { names: x.families.join(document.documentElement.lang === 'ar' ? '، ' : ', ') }), 'info', 5000); else toast(t(x.result === 'tooBig' ? 'fnTooBig' : 'fnWrongFont'), 'error', 5000); } });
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
    const rows = fontRowsOf(r); const looking = rows.filter((x) => x.place === 'missing' && N.stateOf(x.name)?.state === 'searching').length;
    // (While fonts are looked up online, the line says so, with how many.)
    count.textContent = t('fontsForSub', { n: localDigits(foundOf(r).found), m: localDigits(rows.length) }) + (looking ? ` · ${t('fnLookingN', { n: localDigits(looking) })}` : '');
    const on = enabled(); const checkShown = new Set<string>();
    list.replaceChildren(...rows.map((x) => {
      const st = N.stateOf(x.name); const kept = stored.get(norm(x.name));
      const fetched = kept && x.place !== 'missing' ? fetchedLine(kept.source) + (st?.arabicIn ? ` · ${t('fnArabicIn', { x: st.arabicIn })}` : '') : st && (st.state === 'saved' || (st.state === 'present' && st.source)) ? stateWords(st) : '';
      // (Where it is; for a missing one, the fallback drawn and, beneath, what the online search made of it.)
      const twin = x.place === 'missing' && !fetched && st?.state === 'replaced';
      // (Here already, the subtitle not redrawn with it yet: said so, never «missing» and «added» at once.)
      const putting = x.place === 'missing' && !fetched && st?.state === 'present';
      const where = putting ? t('fnPutting') : fetched ? (mode === 'windows' && kept && inst.has(kept.sha256) ? `${fetched} · ${t('fnInstalled')}` : fetched) : twin ? stateWords(st!) : word(x.place);
      const net = x.place === 'missing' && st && !fetched ? st.state : fetched ? 'saved' : '';
      const lineText = st && !twin ? stateWords(st) : '';
      const line = x.place === 'missing' && st && !fetched && !twin && !putting ? h('small', { class: 'kt-fontdet-net', dir: 'auto', title: lineText }, st.state === 'searching' ? ring() : null, h('span', null, lineText)) : null;
      let act: HTMLElement | null = null;
      if (kept && fetched && kept.source !== 'app') {
        act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-remove', onclick: () => void remove(kept) }, icon('trash'), t('remove'));
        if (mode) { const more = iconButton('more', t('fnMore'), (e) => menu(kept, e)); more.dataset.act = 'fn-more'; more.classList.add('kt-fn-more'); act = h('div', { class: 'kt-fn-acts' }, act, more); }
      }
      // (One «Open the check» per source: every family waiting on it is asked again once the user has passed it.)
      else if (x.place === 'missing' && on && st?.state === 'needsUser' && st.host && !fetched && checkShown.has(st.host)) act = h('small', { class: 'kt-fn-above', dir: 'auto' }, t('fnCheckAbove'));
      else if (x.place === 'missing' && on && st?.state === 'needsUser' && st.host && !fetched && (isPhone() || hasCheckWindow())) { const host = st.host; checkShown.add(host); act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-check', onclick: () => void (isPhone() ? check(x.name, host) : checkPc(x.name, host)) }, icon('external'), t('fnOpenCheck')); }
      else if (x.place === 'missing' && on && st && st.state !== 'searching' && !fetched && !putting) act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-again', onclick: () => again(x.name) }, icon('refresh'), t('fnSearchAgain'));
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
 * asked); on a phone «Wi-Fi only»; «Fetched fonts: N · X of CAP» with «Clear»;
 * the fetched fonts, each with its source, size and Remove. `desktop`: a computer's (no phone-only row).
 */
/** The first ancestor's background that is (nearly) opaque: what a sticky header over a scrolling list is painted with. */
function solidUnder(el: HTMLElement): string {
  for (let e = el.parentElement; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor; const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) continue;
    const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); if ((v[3] ?? 1) >= 0.95) return c;
  }
  return '';
}
export function onlineFontsGroup(box: HTMLElement, desktop: boolean): void {
  box.classList.add('kt-fn-group'); box.dataset.row = 'onlinefonts';
  const srcBox = h('div', { class: 'kt-fn-sources' }); const cache = h('div', { class: 'kt-fn-cache' }); const list = h('div', { class: 'kt-fn-list' });
  // (Phone: «Save all» and each font's «Save to my fonts folder»; Windows: «Install all», «Install» / «Installed» with «Uninstall».)
  const mode = keepMode(); const said = h('p', { class: 'small kt-fn-keepline', role: 'status', 'aria-live': 'polite', dir: 'auto', hidden: true });
  const say = (line: string | null) => { if (!line) return; said.textContent = line; said.hidden = false; };
  let busy = false;
  const doing = async (run: () => Promise<void>) => { if (busy) return; busy = true; box.classList.add('kt-fn-busy'); try { await run(); } finally { busy = false; box.classList.remove('kt-fn-busy'); } };
  const order = (): { id: string; on: boolean }[] => N.sourceOrder(prefs().sources ?? [], N.sourceDefs());
  // (FONTNET-100: over a hundred sources) A search box; the sources by section (every script, Arabic, Latin, CJK,
  // other), each section folded with its count and a switch for all of it; each source with its last answer and a
  // «Test». Opened sections and the search are kept while the list is drawn again.
  const openGroups = new Set<string>(); let query = ''; const testing = new Set<string>();
  const search = h('input', { type: 'search', class: 'search-input small kt-fn-q', dir: 'auto', placeholder: t('fnSearchSources'), 'aria-label': t('fnSearchSources'), enterkeyhint: 'search', autocomplete: 'off', oninput: () => { query = search.value.trim().toLowerCase(); drawList(); } }) as HTMLInputElement;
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
  const drawSources = () => {
    // (The name, the count and the search held at the top while the page scrolls through the long list, on the page's own
    // solid tone so no row shows through it.)
    const head = h('div', { class: 'kt-fn-srchead' }, h('div', { class: 'kt-fn-sub' }, t('fnSources'), h('small', { class: 'src', style: { display: 'block' } }, t('fnSourcesHint')), total), search);
    srcBox.replaceChildren(head, listBox);
    requestAnimationFrame(() => { const bg = solidUnder(srcBox); if (bg) head.style.setProperty('--kt-fn-head-bg', bg); });
    drawList();
  };
  const drawStore = async () => {
    const all = await N.fetchedFonts().catch(() => [] as StoredFont[]); const size = all.reduce((a, x) => a + x.size, 0);
    const cap = (await import('../fontDir')).capMb() * (1 << 20);
    const inst = mode === 'windows' ? await installedBySha().catch(() => new Map<string, string>()) : new Map<string, string>();
    const bulk = mode === 'phone' ? h('button', { type: 'button', class: 'btn tonal kt-fn-bulk', 'data-act': 'fn-save-all', disabled: !all.length, onclick: () => void doing(async () => say(await saveFonts(all))) }, icon('folder'), t('fnSaveAll'))
      : mode === 'windows' ? h('button', { type: 'button', class: 'btn tonal kt-fn-bulk', 'data-act': 'fn-install-all', disabled: !all.length, onclick: () => void doing(async () => { say(await installAndSay(all)); await drawStore(); }) }, icon('download'), t('fnInstallAll')) : null;
    cache.replaceChildren(h('span', { class: 'grow kt-fn-cache-text' }, t('fnCache', { n: localDigits(all.length), size: formatBytes(size), cap: formatBytes(cap) })),
      h('div', { class: 'kt-fn-btns' + (bulk ? ' two' : '') }, bulk, h('button', { type: 'button', class: 'btn tonal kt-fn-clear', 'data-act': 'fn-clear', disabled: !all.length, onclick: async () => {
        const { confirmSheet } = await import('../../ui/undo');
        if (!(await confirmSheet(t('fnClearAsk'), [t('fnClearAskLine')], t('fnClear')))) return;
        const n = await N.removeFetched(); toast(t('fnCleared', { n: localDigits(n) })); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); void drawStore();
      } }, icon('trash'), t('fnClear'))));
    const keepBtn = (x: StoredFont): HTMLElement | null => {
      const at = inst.get(x.sha256); let b: HTMLButtonElement | null = null;
      if (mode === 'phone') { b = iconButton('folder', t('fnSaveToFolder'), () => void doing(async () => say(await saveFonts([x])))); b.dataset.act = 'fn-save'; }
      else if (mode === 'windows' && at) { b = iconButton('close', t('fnUninstall'), () => void doing(async () => { const r = await uninstallFonts([at]); say(r.every((y) => y.result === 'removed') ? t('fnUninstalled', { name: x.family }) : keepLine('windows', r)); await drawStore(); })); b.dataset.act = 'fn-uninstall'; }
      else if (mode === 'windows') { b = iconButton('download', t('fnInstall'), () => void doing(async () => { say(await installAndSay([x])); await drawStore(); })); b.dataset.act = 'fn-install'; }
      return b;
    };
    list.replaceChildren(...(all.length ? all.map((x) => h('div', { class: 'kt-fn-font', 'data-family': x.family, 'data-installed': mode === 'windows' && inst.has(x.sha256) ? '1' : null }, icon('type'),
      h('span', { class: 'grow kt-fn-font-text' }, h('span', { class: 'kt-fn-font-name', dir: 'auto' }, x.family, mode === 'windows' && inst.has(x.sha256) ? h('span', { class: 'kt-fn-badge' }, t('fnInstalled')) : null), h('small', { class: 'src', dir: 'auto' }, [sourceName(x.source), formatBytes(x.size)].join(' · '))),
      keepBtn(x),
      (() => { const b = iconButton('trash', t('remove'), () => { void N.removeFetched([x.id]).then(() => { toast(t('fnRemoved', { name: x.family })); void drawStore(); }); }); b.dataset.act = 'fn-remove'; return b; })()))
      : [h('p', { class: 'empty small kt-fn-none' }, t('fnNone'))]));
  };
  const rest = h('div', { class: 'kt-fn-rest' }); const noSys = h('span', { hidden: true });
  const fill = () => {
    rest.hidden = !enabled();
    rest.replaceChildren(srcBox,
      ...(mode ? [sw(t('fnKeepAuto'), t(mode === 'phone' ? 'fnKeepAutoPhone' : 'fnKeepAutoPc'), prefs().keep === true, (v) => void setPref({ keep: v }), 'keep')] : []),
      // (The stand-in switch is not shown: the player cannot draw a stand-in for one family yet. Its setting is kept.)
      ...(desktop ? [] : [sw(t('fnWifiOnly'), t('fnWifiOnlyHint'), prefs().wifiOnly === true, (v) => void setPref({ wifiOnly: v }), 'wifi')]),
      cache, said, list);
  };
  box.replaceChildren(h('span', { class: 'kt-fontdir-title kt-fn-title' }, t('fnTitle')), noSys,
    sw(t('fnFind'), t('fnFindHint'), enabled(), (v) => { void setPref({ enabled: v }).then(() => { if (v) { drawSources(); fill(); void drawStore(); } else rest.hidden = true; }); }, 'enabled'), rest);
  drawSources(); fill(); void drawStore();
  void import('../subFont').then((SF) => { const r = SF.noSystemRow(); r.classList.add('kt-fn-switch'); noSys.replaceWith(r); }).catch(() => undefined);
}
