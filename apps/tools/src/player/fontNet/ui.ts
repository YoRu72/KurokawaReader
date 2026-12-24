// Online fonts, the screens: the player's Fonts list (the «Details» of «Fonts for this subtitle»: one row per family the
// subtitle uses, with where it was found or what the online search made of it, live) and the «Online fonts» group of
// Settings → Player → Subtitles (the switch, the sources in order, Wi-Fi only on a phone, the
// fetched fonts and their size). Loaded only when one of them opens; nothing here is in the start-up code. The engine's
// states come through subscribe(); each screen lets go of its listeners when it closes.
import { h, icon, iconButton, keepEvent, openSheet, toast } from '../../ui/dom';
import { t, localDigits, formatBytes } from '../../i18n';
import { getSettings, updateSettings } from '../../settings';
import { fontRowsOf, foundOf, fontLabel, type FontPlace, type FontReport } from '../fontResolve';
import * as N from './index';
import type { StoredFont } from './store';
import { tally, type KeepResult } from './keep';
import { isPhone } from '../fontDir';
import { keepMode, saveToFolder, installFonts, installedBySha, uninstallFonts } from './keepNative';
import { openMenu } from '../menu/host';
import * as Ch from './choices';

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
    const { confirmSheet } = await import('../../ui/askFirst');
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
export function fontsListSheet(o: { report: () => FontReport | null; fallback: () => string; want: () => void; /** The styled subtitle itself (the letters each of its fonts is asked for). */ text?: () => string | undefined; /** To the Fonts page, the player closed or put in the mini bar. */ page?: (path: string) => void }): { close: () => void; el: HTMLElement } {
  let unsub: (() => void) | null = null; let onRep: (() => void) | null = null; let frame = 0; let stopRetry: (() => void) | null = null;
  const sh = openMenu(t('fontsDetailsTitle'), { onClose: () => { unsub?.(); unsub = null; stopRetry?.(); stopRetry = null; if (onRep) window.removeEventListener('kt-fontreport', onRep); onRep = null; if (frame) cancelAnimationFrame(frame); frame = 0; } });
  sh.el.classList.add('kt-fontdetails', 'kt-fn-sheet');
  const count = h('p', { class: 'hint kt-fn-count' }); const list = h('ul', { class: 'kt-fontdet-list' });
  let stored = new Map<string, StoredFont>();
  const mode = keepMode(); let inst = new Map<string, string>();
  const readStore = async () => { const m = new Map<string, StoredFont>(); for (const x of await N.fetchedFonts().catch(() => [])) if (!m.has(norm(x.family))) m.set(norm(x.family), x); stored = m; if (mode === 'windows') inst = await installedBySha().catch(() => new Map()); };
  // (A fetched font's own rows: save it to the fonts folder on a phone; install or uninstall it on Windows; remove.)
  const keepRows = (x: StoredFont, row: (ic: string, label: string, act: string, run: () => unknown) => void, last: (ic: string, label: string, act: string, run: () => unknown) => void): void => {
    const at = inst.get(x.sha256);
    if (mode === 'phone') row('folder', t('fnSaveToFolder'), 'fn-save', async () => { const l = await saveFonts([x]); if (l) toast(l, 'info', 5000); });
    if (mode === 'windows' && !at) row('download', t('fnInstall'), 'fn-install', async () => { toast(await installAndSay([x]), 'info', 5000); await readStore(); draw(); });
    if (mode === 'windows' && at) row('close', t('fnUninstall'), 'fn-uninstall', async () => { const r = await uninstallFonts([at]); toast(r.every((y) => y.result === 'removed') ? t('fnUninstalled', { name: x.family }) : keepLine('windows', r), 'info', 5000); await readStore(); draw(); });
    last('trash', t('remove'), 'fn-remove', () => remove(x));
  };
  const word = (p: FontPlace): string => ({ file: t('fontsAtFile'), beside: t('fontsAtBeside'), app: t('fontsAtApp'), folder: t('fontsAtFolder'), computer: t('fontsAtComputer'), bundled: t('fontsAtBundled'), missing: t('fontsAtMissing', { font: fontLabel(o.fallback()) }) })[p];
  // (A source's own check, passed by the user himself: fonts/check.ts, the same way as on the Fonts page.)
  const others = (name: string): string[] => { const r = o.report(); return r ? fontRowsOf(r).filter((x) => x.place === 'missing' && norm(x.name) !== norm(name)).map((x) => x.name) : []; };
  const check = async (name: string, host: string) => { await (await import('../../fonts/check')).passCheck(host, name, () => others(name)); };
  // (What the user may say of a row, without leaving the video — the Fonts page's own choices, fonts/pick.ts.)
  const saying = async (x: { name: string; place: FontPlace; chosen?: string; like?: string }, kept: StoredFont | undefined, e: Event) => {
    keepEvent(e); const P = await import('../../fonts/pick'); const choice = Ch.choiceFor(x.name); const missing = x.place === 'missing'; const text = o.text?.(); const opts = { letters: text ? (await import('../../../../../shared/font-ts/normalise')).lettersOf(text, x.name) ?? undefined : undefined, done: () => soon() };
    const { menuCards } = await import('../../views/menuCards'); const m = openSheet(x.name, t('close'), { stack: true, at: e, menu: true }); m.el.classList.add('kt-fn-menu'); const M = menuCards(m);
    const [say, file, end] = [M.card(), M.card(), M.card()]; const into = (c: typeof say, danger = false) => (ic: string, label: string, act: string, run: () => unknown): void => void c.row(ic, label, () => void run(), { act, danger }); const row = into(say);
    if (choice) row('undo', t('fpTakeBack'), 'fp-c-back', () => P.takeBack(x.name, opts.done));
    if (missing && !choice && enabled()) row('search', t('fnSearchAgain'), 'fn-again', () => again(x.name));
    row('type', t('fpChooseMyself'), 'fp-c-pick', () => P.pickFont(x.name, opts)); row('copy', t('fpUseLike'), 'fp-c-like', () => P.likeSheet(x.name, opts));
    if (kept || x.like) row('close', t('fpNotThis'), 'fp-c-not', async () => { toast(t('fpNotThisDone', { name: x.name }), 'info', 3000); if ((await N.notThis(x.name, { text })) === 'none') toast(t('fpNotThisNone', { name: x.name }), 'info', 5000); await readStore(); draw(); });
    if (missing && choice?.use !== 'leave') row('minus', t('fpLeaveIt'), 'fp-c-leave', () => P.leaveIt(x.name, opts.done));
    if (Ch.refusalsOf(x.name).length) row('refresh', t('fpAllowAgain'), 'fp-c-allow', () => N.allowAgain(x.name));
    if (kept && kept.source !== 'app') keepRows(kept, into(file), into(end, true));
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
      const left = x.place === 'missing' && Ch.choiceFor(x.name)?.use === 'leave';
      // (Here already, the subtitle not redrawn with it yet: said so, never «missing» and «added» at once.)
      const putting = x.place === 'missing' && !fetched && st?.state === 'present';
      const where = putting ? t('fnPutting') : fetched ? (mode === 'windows' && kept && inst.has(kept.sha256) ? `${fetched} · ${t('fnInstalled')}` : fetched) : twin ? stateWords(st!) : x.chosen ? t('fpDrawnIn', { name: x.chosen }) : x.like ? t('fpDrawnLike', { name: x.like }) : left ? `${t('fpLeftAlone')} · ${word(x.place)}` : word(x.place);
      const net = x.place === 'missing' && st && !fetched ? st.state : fetched ? 'saved' : '';
      const lineText = st && !twin ? stateWords(st) : '';
      const line = x.place === 'missing' && st && !fetched && !twin && !putting && !left ? h('small', { class: 'kt-fontdet-net', dir: 'auto', title: lineText }, st.state === 'searching' ? ring() : null, h('span', null, lineText)) : null;
      let act: HTMLElement | null = null;
      if (kept && fetched && kept.source !== 'app') {
        act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-remove', onclick: () => void remove(kept) }, icon('trash'), t('remove'));
      }
      // (One «Open the check» per source: every family waiting on it is asked again once the user has passed it.)
      else if (x.place === 'missing' && on && st?.state === 'needsUser' && st.host && !fetched && checkShown.has(st.host)) act = h('small', { class: 'kt-fn-above', dir: 'auto' }, t('fnCheckAbove'));
      else if (x.place === 'missing' && on && st?.state === 'needsUser' && st.host && !fetched && (isPhone() || hasCheckWindow())) { const host = st.host; checkShown.add(host); act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-check', onclick: () => void check(x.name, host) }, icon('external'), t('fnOpenCheck')); }
      else if (x.place === 'missing' && on && st && st.state !== 'searching' && !fetched && !putting && !left) act = h('button', { type: 'button', class: 'btn tonal kt-fn-act', 'data-act': 'fn-again', onclick: () => again(x.name) }, icon('refresh'), t('fnSearchAgain'));
      const more = iconButton('more', `${t('fpChoose')}: ${x.name}`, (e) => void saying(x, kept, e)); more.dataset.act = 'fn-more'; more.classList.add('kt-fn-more'); act = h('div', { class: 'kt-fn-acts' }, act, more);
      const bad = x.place === 'missing' && !fetched && !x.like && !left && (!st || ['notFound', 'failed', 'wrongFont', 'unsupported'].includes(st.state));
      return h('li', { class: 'kt-fontdet-row' + (bad ? ' missing' : '') + (act ? ' has-act' : ''), 'data-place': x.place, 'data-net': net || null, 'data-family': x.name },
        icon(bad ? 'alert' : fetched ? 'download' : 'type'), h('span', { class: 'kt-fontdet-name', dir: 'auto' }, x.name), h('span', { class: 'kt-fontdet-lines' }, h('small', { class: 'kt-fontdet-where', dir: 'auto', title: where }, where), line), act ? h('div', { class: 'kt-fontdet-act' }, act) : null);
    }));
  };
  const soon = () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; void readStore().then(draw); }); };
  const top = sw(t('fnFind'), t('fnFindHintSheet'), enabled(), (v) => { void setPref({ enabled: v }).then(() => { if (v) o.want(); draw(); }); }, 'enabled');
  const page = o.page; sh.body.append(top, h('div', { class: 'kt-fn-headline' }, count, page ? h('button', { type: 'button', class: 'btn text small', 'data-act': 'fonts-page', onclick: () => { sh.close(); page('/fonts?tab=needed'); } }, t('fpSeeAll')) : null), list);
  unsub = N.subscribe(soon); stopRetry = N.retryWhenOnline();
  onRep = () => soon(); window.addEventListener('kt-fontreport', onRep);
  void readStore().then(draw); draw();
  return { close: sh.close, el: sh.el };
}

/** Settings → Player → Subtitles → «Online fonts»: the switch, and the way to the Fonts page (its sources, its fonts and
 *  all that is done with them are there). */
export function onlineFontsGroup(box: HTMLElement): void {
  box.classList.add('kt-fn-group'); box.dataset.row = 'onlinefonts'; const noSys = h('span', { hidden: true });
  box.replaceChildren(h('span', { class: 'kt-fontdir-title kt-fn-title' }, t('fnTitle')), noSys, sw(t('fnFind'), t('fnFindHint'), enabled(), (v) => void setPref({ enabled: v }), 'enabled'),
    h('button', { type: 'button', class: 'btn tonal kt-fn-page', 'data-act': 'fonts-page', onclick: () => { location.hash = '#/fonts'; } }, icon('type'), t('fpOpenPage')));
  void import('../subFont').then((SF) => { const r = SF.noSystemRow(); r.classList.add('kt-fn-switch'); noSys.replaceWith(r); }).catch(() => undefined);
}
