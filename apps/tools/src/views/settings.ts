// Settings: the look and the language, the downloads (folder, limits, seeding, port), a remote aria2, the
// add-ons from the Kurokawa repository, the other Kurokawa apps (installed, or fetched from here), updates, about.
import { bufferRows } from '../player/recoverRows';
import { skipRows, nextRows, extrasRows, seekPreviewRows } from '../player/skipRows';
import { decodingRows } from '../player/decodingRows';
import { shortcutRows } from '../player/keyRows';
import { controllerRows } from './controllers';
import { playerGroups, subOfPanelGroup, foundRows, rowLabel, lightUp, titleOf, PLAYER_SUBS, type PlayerGroups, type PlayerSub } from './settingsGroups';
import { twoPanes } from '../ui/phoneHeader';
import { addonRow } from './settingsPhone';
import { settingsRail, cascade, segThumbs, sliders, railWidthRow, bandOf, bandName, type Rail, type RailPage } from './settingsPc';
import { fold } from '../util/arNorm';
import { brandIcon, setBrandIcon } from '../ui/brandIcon';
import { h, icon, iconButton, toast, openSheet, pickButton, clampable } from '../ui/dom';
import { t, getLang, getLangPref, setLangPref, LANGS, formatBytes, localDigits, dateLocale, countAddons, countDays, getDirPref, setDirPref, digitsPref, type DirPref } from '../i18n';
import { BUILT_IN, getSettings, updateSettings } from '../settings';
import { appearanceCard } from './appearance';
import { releaseGalleryLive } from '../theme/galleryLive';
import { navigate, replaceAddress, previousPath, lastMove } from '../router';
import { onBack, pushLayer } from '../ui/backstack';
import { APP_VERSION, REPO, SITE_URL } from '../repo';
import { nativePlatform, ktPlugin, openExternal } from '../native';
import { canBrowse } from '../browser';
import { Aria2Rpc } from '../engine/aria2';
import { getEngine } from '../engine';
import { animeSettingsCard, anilistCard } from './animeSettings';
import { tvSettingsCard } from './tvSettings';
import { syncCard } from './syncCard';
import { keptSitesCard } from '../video/signin';
import { maxVideoOf, applyVideoQueue } from '../video/queue';
import { advancedCard } from './engineSettings';
import { loadIndex, install, uninstall, installed, nameOf, descOf, updatesAvailable, addonSettings, setAddonSettings, addonStatus, installedVersion, needsApp, type AddonEntry, type AddonStatus } from '../addons';
import { liveRows } from '../liveUpdates';
import { profileRows } from './profilesUi';
import { collectionsSheet } from './libraryUi';
import { cwPrefs, setCw, CW_MIN_CHOICES } from '../library/continueWatching';
import { homeTileRows } from '../home/rows';
import { FRAME_DAYS, frameDays, setFrameDays, clearFrames } from '../library/cwFrames';
import { getPrefs, updatePrefs } from '../player/prefs';
import { keepRunningOf } from '../downloads/keepRunning';
import { offerUndo } from '../ui/undo';
import { updateRows } from '../updates';
import { latestRelease, suitableAsset, fetchAndInstall } from '../installer';

/** A language's own name (the Subtitles add-on's list, else the browser's names). */
const card = (id: string, title: string, ...kids: (Node | null)[]) => h('section', { class: 'card', id }, h('h3', null, title), ...kids);
const row = (label: string, control: Node, hint?: string) => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => { const c = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }); return h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), c); };
/** The window's title bar — offered only where the shell has the page draw it (the Tauri shell on a computer:
 *  ui/winbar.ts, the Reader's too): the app's own or the system's frame (at once on Windows and Linux, on a Mac at the
 *  next start); the app's own transparent or not, its name shown or not. */
function titleBarRows(rerender: () => void): HTMLElement[] {
  if ((window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ !== 'tauri' || nativePlatform() !== 'desktop') return [];
  const s = getSettings();
  const waits = document.documentElement.classList.contains('wb-mac') || /Mac/.test(navigator.platform);
  const sw = (label: string, on: boolean, set: (v: boolean) => void, cls: string, hint?: string): HTMLElement => {
    const c = h('input', { type: 'checkbox', role: 'switch', class: cls, checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) });
    return h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), c);
  };
  return [
    h('div', { class: 'field title-bar-field' }, h('span', { class: 'label' }, t('titleBar')),
      h('div', { class: 'segmented' }, ...([['own', t('titleBarOwn')], ['system', t('titleBarSystem')]] as ['own' | 'system', string][]).map(([id, label]) => h('button', { type: 'button', 'data-tb-kind': id, 'aria-pressed': String(s.titleBarKind === id), onclick: () => { updateSettings({ titleBarKind: id }); rerender(); } }, label))),
      h('p', { class: 'hint' }, t('titleBarHint') + (waits ? ` ${t('titleBarNextStart')}` : ''))),
    ...(s.titleBarKind !== 'system' ? [
      sw(t('titleBarClear'), s.titleBarClear, (v) => { updateSettings({ titleBarClear: v }); rerender(); }, 'wb-clear-switch', t('titleBarClearHint')),
      ...(s.titleBarClear ? [] : [sw(t('titleBarName'), s.titleBarName !== false, (v) => updateSettings({ titleBarName: v }), 'wb-name-switch')]),
    ] : []),
  ];
}
const numberField = (value: number, set: (v: number) => void, o: { min?: number; max?: number; step?: number; width?: string } = {}) => h('input', { type: 'number', value: String(value), min: String(o.min ?? 0), max: o.max !== undefined ? String(o.max) : undefined, step: String(o.step ?? 1), style: { width: o.width ?? '6em' }, onchange: (e: Event) => set(Number((e.target as HTMLInputElement).value) || 0) });

export function settingsView(section?: string): HTMLElement & { dispose?: () => void } {
  const s = getSettings();
  const body = h('div', { class: 'body settings-body kset-one' });
  const heading = h('span', null, t('settings'));
  // (The arrow goes up a level on a phone — a page to its band, a band to the sections —, else leaves Settings.)
  const goBack = iconButton('back', t('back'), () => { if (!up()) void import('../ui/backnav').then((m) => m.leavePlace()); });
  const root = h('div', { class: 'view settings-view kset-view' }, h('header', { class: 'topbar' }, goBack, h('div', { class: 'title' }, heading)), body) as HTMLElement & { dispose?: () => void };
  const search = h('input', { type: 'search', class: 'settings-search', placeholder: t('searchSettings'), 'aria-label': t('searchSettings') }) as HTMLInputElement;
  // (Each installed add-on's sources' options: a page of their own, with the add-ons.)
  let index: Awaited<ReturnType<typeof loadIndex>> | null = null;
  void loadIndex().then((ix) => { index = ix; rerender(); }).catch(() => undefined);
  const withSources = (all: HTMLElement[]): HTMLElement[] => {
    const lang = getLang();
    return [...all, ...addonTabs(getSettings().addons, index, new Set(all.map((c) => c.id))).filter((m) => m.sources.length).map((m) => { const box = card(`src-${m.id}`, m.entry ? nameOf(m.entry, lang) : localAddonName(m.id), h('p', { class: 'hint' }, t('addonSourcesSettings'))); addonFields(box, m.sources, lang); return box; })];
  };
  // As a computer's own settings app has it: one page at a time — a section, or one of the Player's sub-groups
  // (player/<sub>, #/settings/player/<sub>) — and the rail of bands (settingsPc.ts) to pick it, its search listing its
  // finds. A computer has the rail beside the page; a phone has it as its first page — the bands, a band's pages, then
  // the page —, each a level the arrow and Android's back go up from, where it was scrolled to kept.
  // (A tablet or an unfolded phone has room for both: the rail beside the page there as well — `wide`.)
  const pc = () => document.documentElement.classList.contains('pc'); const wide = () => pc() || twoPanes.matches;
  const subAsked = section === 'player' ? /^#\/settings\/player\/([a-z]+)/.exec(location.hash)?.[1] : undefined;
  let pcSec = subAsked ? `player/${subAsked}` : section ?? '';
  let level: 'home' | 'band' | 'page' = section ? 'page' : 'home'; let band = '';
  const railTop = new Map<string, number>();
  let rail: Rail | null = null; let pgroups: PlayerGroups | null = null;
  const cardOf = (id: string) => body.querySelector<HTMLElement>(`:scope > .card#${CSS.escape(id.split('/')[0])}`);
  const address = (id: string) => replaceAddress(`/settings${id ? `/${id}` : ''}`);
  const showSec = (id: string) => {
    const again = id === pcSec && !search.value && level === 'page';
    if (level !== 'page' && rail) railTop.set(band, rail.el.scrollTop);
    if (!again) linked = false;
    pcSec = id; level = 'page'; search.value = ''; applySearch(); body.scrollTop = 0;
    if (!again) cascade(cardOf(id));
    address(id);
  };
  // (A phone: the list of the bands (''), or a band's pages; scrolled as it was when coming back up to it.)
  const showList = (b: string, back = false) => {
    if (level !== 'page' && rail) railTop.set(band, rail.el.scrollTop);
    linked = false; level = b ? 'band' : 'home'; band = b; applySearch(); address('');
    if (rail) rail.el.scrollTop = back ? railTop.get(b) ?? 0 : 0;
  };
  // (A page opened by a link from elsewhere — «Turn it on in Settings» —: Back leaves Settings for there, unless the
  // reader went on inside it. Come back to with Back itself, it goes up as usual.)
  let linked = !!section && lastMove() === 'push' && previousPath() !== undefined;
  const up = (): boolean => {
    if (wide() || level === 'home' || linked) return false;
    if (level === 'band') { showList('', true); return true; }
    const b = bandOf(pcSec); showList((rail?.pagesOf(b).length ?? 0) > 1 ? b : '', true);
    return true;
  };
  // (The page asked for, if it is one; the Player's own, its first group; a place inside a page, that page; else the first.)
  const pageFor = (id: string, pages: RailPage[]): string => {
    if (pages.some((p) => p.id === id)) return id;
    const [c, sub] = id.split('/');
    // (The Player without one of its pages: its first — Appearance, filled a moment later by the player's own preferences.)
    if (c === 'player' && pgroups) return (PLAYER_SUBS as readonly string[]).includes(sub) ? id : `player/${PLAYER_SUBS[0]}`;
    const at = id ? body.querySelector<HTMLElement>(`#${CSS.escape(id)}`) : null; const card = at?.closest<HTMLElement>('.card');
    if (card) { const s = at?.closest<HTMLElement>('.set-sub')?.dataset.sub; return card.id === 'player' && s && pgroups ? `player/${s}` : card.id; }
    return pages[0]?.id ?? '';
  };
  const decorate = () => {
    const cards = Array.from(body.querySelectorAll<HTMLElement>(':scope > .card'));
    rail ??= settingsRail(search, showSec, () => !wide(), (b) => showList(b));
    const pages = cards.filter((c) => c.querySelector(':scope > h3')).flatMap((c): RailPage[] => {
      const ti = c.querySelector<HTMLElement>(':scope > h3')!;
      if (c.id === 'player' && pgroups) return pgroups.filled().map((sub) => ({ id: `player/${sub}`, label: titleOf(sub), dot: false }));
      return [{ id: c.id, label: (ti.textContent ?? '').trim(), dot: !!ti.querySelector('.new-dot:not([hidden])') }];
    });
    pcSec = pageFor(pcSec, pages);
    rail.draw(pages);
    if (rail.el.parentNode !== root) root.insertBefore(rail.el, body);
    segThumbs(body); sliders(body);
    applySearch();
  };
  const applySearch = () => {
    const q = fold(search.value);
    // (The page stays as it is, its name the title; what a search finds is listed in the rail.)
    const [cid, sub] = pcSec.split('/') as [string, PlayerSub | undefined];
    if (sub) pgroups?.open(sub);
    const lvl = wide() ? 'page' : level; root.dataset.level = lvl; root.classList.toggle('kset-two', !pc() && wide());
    // (Settings is a place of the bar, not a page gone into: no arrow on its first page, nor beside the rail.)
    goBack.hidden = !pc() && (lvl === 'home' || wide());
    rail?.band(lvl === 'band' ? band : '');
    heading.textContent = lvl === 'home' ? t('settings') : lvl === 'band' ? bandName(band) : sub ? titleOf(sub) : (cardOf(cid)?.querySelector(':scope > h3')?.textContent ?? t('settings')).trim();
    for (const card of Array.from(body.querySelectorAll<HTMLElement>(':scope > .card'))) card.hidden = card.id !== cid;
    rail?.mark(pcSec);
    rail?.found(q, q ? foundRows(body, q, 24).map((r) => { const c = r.closest<HTMLElement>('.card'); const s = r.closest<HTMLElement>('.set-sub')?.dataset.sub as PlayerSub | undefined;
      const where = [(c?.querySelector(':scope > h3')?.textContent ?? '').trim(), s ? titleOf(s) : ''].filter(Boolean).join(' › ');
      return { label: rowLabel(r), where, sec: s && pgroups ? `player/${s}` : c?.id ?? '', go: () => jumpTo(r) }; }) : []);
  };
  // (A find tapped: its page shown, the row scrolled to and lit for a moment.)
  const jumpTo = (r: HTMLElement) => {
    const c = r.closest<HTMLElement>('.card'); if (!c) return;
    const sub = r.closest<HTMLElement>('.set-sub');
    showSec(sub?.dataset.sub && pgroups ? `player/${sub.dataset.sub}` : c.id);
    for (let d = r.closest('details'); d; d = d.parentElement?.closest('details') ?? null) (d as HTMLDetailsElement).open = true;
    requestAnimationFrame(() => { r.scrollIntoView({ block: 'center' }); lightUp(r); if (pc()) r.querySelector<HTMLElement>('input, button, select, textarea')?.focus({ preventScroll: true }); });
  };
  search.addEventListener('input', applySearch);
  // (Enter opens the first find, Escape lets the search go.)
  search.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') { const go = rail?.first(); if (go) { e.preventDefault(); go(); } }
    else if (e.key === 'Escape' && search.value) { e.preventDefault(); e.stopPropagation(); search.value = ''; applySearch(); }
  });
  // (A redraw that takes out a focused field fires its «change» again, inside this one: that one is done after, not
  // nested — the page shown and the groups it opens stay the same ones; where the page was scrolled to stays.)
  let drawing = false; let redo = false;
  const rerender = () => {
    if (drawing) { redo = true; return; }
    drawing = true; const top = body.scrollTop;
    try { do { redo = false; body.replaceChildren(...withSources(sections())); decorate(); } while (redo); } finally { drawing = false; }
    if (top) body.scrollTop = top;
  };

  const sections = (): HTMLElement[] => {
    const s = getSettings();
    const langOpts: [string, string][] = [['system', t('languageSystem')], ...LANGS.map(([c, n]) => [c, n] as [string, string])];
    const general = card('general', t('general'),
      appIconRow(),
      row(t('language'), pickButton(t('language'), langOpts, getLangPref(), (v) => { setLangPref(v as 'system'); }, t('close'))),
      row(t('direction'), pickButton(t('direction'), [['auto', t('dirAuto')], ['ltr', t('dirLtr')], ['rtl', t('dirRtl')]], getDirPref(), (v) => { setDirPref(v as DirPref); rerender(); }, t('close'))),
      row(t(pc() ? 'navCustomizePc' : 'navCustomize'), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('./navCustomize').then((m) => m.navCustomizeSheet()) }, icon('layout'), t('customizeBtn')), t(pc() ? 'navCustomizeHintPc' : 'navCustomizeHint')),
      toggle(t('swipeTabs'), s.swipeTabs !== false, (v) => updateSettings({ swipeTabs: v }), t(pc() ? 'swipeTabsHintPc' : 'swipeTabsHint')),
      ...(pc() ? [] : [toggle(t('navAway'), s.navAway === true, (v) => updateSettings({ navAway: v }), t('navAwayHint'))]),
      // (A computer: «Automatic» — 100 % in a small window, larger in a big one, styles/pcwide.css — or a size kept at any window, 100 % too.)
      row(t('uiScale'), pickButton(t('uiScale'), [...(pc() ? [['auto', t('uiScaleAuto')] as [string, string]] : []), ['75', '75%'], ['85', '85%'], ['90', '90%'], ['100', '100%'], ['110', '110%'], ['125', '125%']], pc() && s.uiScale === 100 && !s.uiScaleFixed ? 'auto' : String(s.uiScale), (v) => { updateSettings(v === 'auto' ? { uiScale: 100, uiScaleFixed: undefined } : { uiScale: Number(v), uiScaleFixed: pc() || undefined }); rerender(); }, t('close')), t(pc() ? 'uiScaleHintPc' : 'uiScaleHint')),
      ...titleBarRows(rerender),
    );
    // (Settings → Window: the computer's shell only — deskWindow.ts, loaded with the card.)
    const winCard = (window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri' && typeof (window.kurokawaTools as unknown as { winPrefs?: unknown } | undefined)?.winPrefs === 'function'
      ? (() => { const c = card('window', t('winSection')); void import('./deskWindow').then((m) => m.windowRows(c)).catch(() => undefined); return c; })() : null;
    const appearance = appearanceCard(rerender);
    // (The screensaver after a while idle — ui/screensaver.ts; its preview shown at once.)
    appearance.append(h('div', { class: 'ss-set', id: 'screensaver' }, toggle(t('ssOn'), !!s.screensaver, (v) => { updateSettings({ screensaver: v }); rerender(); }, t('ssHint')),
      ...(s.screensaver ? [row(t('ssAfter'), pickButton(t('ssAfter'), (['1', '2', '5', '10', '15', '30', '60'] as const).map((m) => [m, t('parentalMinutes', { n: localDigits(Number(m)) })] as [string, string]), String(s.screensaverMin ?? 5), (v) => updateSettings({ screensaverMin: Number(v) }), t('close'))),
        row(t('ssShow'), pickButton(t('ssShow'), [['backdrops', t('ssBackdrops'), t('ssBackdropsHint')], ['mine', t('ssMine'), t('ssMineHint')]], s.screensaverShow ?? 'backdrops', (v) => updateSettings({ screensaverShow: v as 'backdrops' | 'mine' }), t('close')))] : []),
      row(t('ssPreview'), h('button', { type: 'button', class: 'btn tonal small ss-preview', onclick: () => void import('../ui/screensaver').then((m) => m.show(true)) }, icon('moon'), t('ssPreviewBtn')))));
    if (pc() && s.menuStyle !== 'rail') appearance.querySelector(':scope > .menu-style-row')?.after(railWidthRow());
    const eng = getEngine();
    const dirLabel = h('span', { class: 'src', dir: 'auto' }, s.downloadDir || t('defaultFolder'));
    const canPick = !!(window.kurokawaTools?.pickDir || ktPlugin());
    // Connection (Prism's): the name given to servers, tries, how long to wait, a proxy, a file already there.
    const NET = { uaMode: 'app' as const, ua: '', retries: 5, timeout: 60, proxy: '', conflict: 'rename' as const, ...(s.net ?? {}) };
    const setNet = (o: Partial<typeof NET>) => { const n = { ...NET, ...(getSettings().net ?? {}), ...o }; updateSettings({ net: n }); void import('../downloads/net').then((m) => m.applyNet(n)); };
    const hostsLine = h('small', { class: 'src' });
    const connection = eng.can.http && eng.id !== 'browser' ? card('connection', t('netSection'), h('p', { class: 'hint' }, t('netHint')),
      row(t('netUa'), pickButton(t('netUa'), [['app', t('netUaApp')], ['browser', t('netUaBrowser')], ['custom', t('netUaCustom')]], NET.uaMode, (v) => { setNet({ uaMode: v }); rerender(); }, t('close'))),
      NET.uaMode === 'custom' ? h('input', { type: 'text', dir: 'ltr', class: 'wide-input', value: NET.ua, placeholder: 'Mozilla/5.0 …', onchange: (e: Event) => setNet({ ua: (e.target as HTMLInputElement).value }) }) : null,
      row(t('netRetries'), numberField(NET.retries, (v) => setNet({ retries: Math.max(0, Math.min(30, v)) }), { min: 0, max: 30 }), t('netRetriesHint')),
      row(t('netTimeout'), numberField(NET.timeout, (v) => setNet({ timeout: Math.max(5, Math.min(600, v)) }), { min: 5, max: 600, width: '6em' }), t('netTimeoutHint')),
      row(t('netProxy'), h('input', { type: 'text', dir: 'ltr', value: NET.proxy, placeholder: 'socks5://127.0.0.1:9050', autocomplete: 'off', onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); void import('../downloads/net').then((m) => { if (!m.validProxy(v)) { toast(t('netProxyBad'), 'error'); return; } setNet({ proxy: v }); }); } }), t('netProxyHint')),
      row(t('netConflict'), pickButton(t('netConflict'), [['rename', t('netConflictRename'), t('netConflictRenameHint')], ['overwrite', t('netConflictOverwrite')], ['skip', t('netConflictSkip')]], NET.conflict, (v) => setNet({ conflict: v }), t('close'))),
      // (Can torrents find peers from this network: HTTPS and UDP trackers, the DHT — views/netCheck.ts.)
      row(t('netCheckTitle'), h('button', { type: 'button', class: 'btn tonal small kt-netcheck', onclick: () => void import('./netCheck').then((m) => m.netCheckSheet()) }, icon('gauge'), t('netCheckBtn')), t('netCheckHint')),
      !!ktPlugin() ? h('div', { class: 'row' }, h('span', null, t('netHosts'), hostsLine), h('button', { type: 'button', class: 'btn text small', onclick: () => { void ktPlugin()?.configure({ forgetHosts: true }).then(() => { hostsLine.textContent = ''; toast(t('netHostsForgot')); }); } }, t('netHostsForget'))) : null) : null;
    if (connection && !!ktPlugin()) void (ktPlugin() as unknown as { hosts?(): Promise<{ hosts: Record<string, number> }> } | null)?.hosts?.().then((r) => { const e = Object.entries(r.hosts ?? {}); hostsLine.textContent = e.length ? ' ' + e.slice(0, 4).map(([k, v]) => `${k} ≤ ${localDigits(v)}`).join(' · ') + (e.length > 4 ? ' …' : '') : ' ' + t('netHostsNone'); }).catch(() => undefined);
    const downloads = card('downloads', t('downloadsSection'),
      toggle(t('openDlOnStart'), !!s.openDownloadsOnStart, (v) => updateSettings({ openDownloadsOnStart: v }), t(pc() ? 'openDlOnStartHintPc' : 'openDlOnStartHint')),
      row(t('downloadFolder'), canPick ? h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { try { let d: string | null = null; if (window.kurokawaTools?.pickDir) d = await window.kurokawaTools.pickDir(); else if (ktPlugin()) d = (await ktPlugin()!.pickDir()).dir; if (d) { updateSettings({ downloadDir: d }); const ok = await import('./folderAccess').then((m) => m.ensureFolderAccess(d!)); rerender(); if (ok) toast(t('folderPicked', { dir: d })); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); } } }, icon('folder'), t('changeFolder')) : h('span'), s.downloadDir || t('defaultFolder')),
      // (AN3-E) The folder layout: a computer's rows (root, sections, preview, move); a phone's note.
      (() => { const slot = h('div', { class: 'dl-layout-slot' }); void import('./dlLayoutUi').then((m) => slot.replaceChildren(m.layoutBlock(rerender))); return slot; })(),
      // (Downloads kept before in the app's own storage, out of sight of the phone's file apps: moved to the
      // app's folder in Download in one go.)
      !!ktPlugin() ? (() => { const st = h('small', { class: 'src' }); const btn = h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { await (ktPlugin() as unknown as { notifyAccess?(o: { ask?: boolean }): Promise<{ granted: boolean }> } | null)?.notifyAccess?.({ ask: true }).catch(() => null); for (let k = 0; k < 30; k++) { await new Promise((r) => setTimeout(r, 1000)); if (await show()) return; } } }, icon('bell'), t('notifyAllow'));
        const show = async () => { const r = await (ktPlugin() as unknown as { notifyAccess?(o: { ask?: boolean }): Promise<{ granted: boolean }> } | null)?.notifyAccess?.({}).catch(() => null); st.textContent = r?.granted ? t('notifyOn') : t('notifyOff'); btn.hidden = !!r?.granted; return !!r?.granted; };
        void show(); return row(t('notifyProgress'), h('div', { class: 'row' }, st, btn), t('notifyProgressHint')); })() : null,
      !!ktPlugin() && !s.downloadDir ? row(t('moveFinished'), h('button', { type: 'button', class: 'btn tonal small', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; try { const r = await (ktPlugin() as unknown as { moveFinished(o: { dir?: string }): Promise<{ moved: number; dir: string }> }).moveFinished({}); toast(t('movedFinished', { n: localDigits(r.moved), dir: r.dir }), 'info', 6000); } catch (er) { toast(String((er as Error).message ?? er), 'error'); } b.disabled = false; } }, icon('folder'), t('moveFinishedGo')), t('moveFinishedHint')) : null,
      row(t('maxActive'), numberField(s.maxActive, (v) => { updateSettings({ maxActive: Math.max(1, Math.min(10, v)) }); void (window.kurokawaTools?.configure?.({ maxConnections: v }) ?? ktPlugin()?.configure({ maxActive: v })); }, { min: 1, max: 10 })),
      // (Video downloads have their own limit: each runs yt-dlp — on a phone, Python too —, and their pieces share the line.)
      ...(getSettings().addons.includes('video') ? [row(t('maxVideo'), numberField(maxVideoOf(), (v) => { updateSettings({ maxVideo: Math.max(1, Math.min(10, v)) }); void applyVideoQueue(); }, { min: 1, max: 10 }), t('maxVideoHint'))] : []),
      (() => { const opts: [string, string][] = [['0', t('connAuto')], ...['1', '2', '4', '8', '16', '24'].map((n) => [n, localDigits(n)] as [string, string])]; const pb = pickButton(t('connPerDl'), opts, String(s.connections ?? 0), (v) => updateSettings({ connections: Number(v) })); return row(t('connPerDl'), h('div', { class: 'row' }, pb, h('button', { type: 'button', class: 'btn tonal small speed-btn', onclick: () => void import('../downloads/speedTest').then((m) => m.openSpeedTest((n) => pb.setValue(String(n)))) }, icon('gauge'), t('speedTest'))), t(document.documentElement.classList.contains('pc') ? 'connPerDlHintPc' : 'connPerDlHint')); })(),
      ...(ktPlugin() ? [row(t('connBudget'), numberField(s.connBudget ?? 24, (v) => { updateSettings({ connBudget: Math.max(4, Math.min(128, v)) }); void ktPlugin()?.configure({ connBudget: v }); }, { min: 4, max: 128 }), t('connBudgetHint'))] : []),
      h('div', { class: 'row' }, h('span', null, t('dlAutoClean'), h('small', { class: 'src' }, t('dlAutoCleanHint'))), pickButton(t('dlAutoClean'), [['0', t('never')], ['1', t('days1')], ['7', t('days7')], ['30', t('days30')]], String(s.dlAutoClean ?? 0), (v) => updateSettings({ dlAutoClean: Number(v) }), t('close'))),
      ...(nativePlatform() === 'android' ? [toggle(t('wifiOnly'), !!s.power?.wifiOnly, (v) => void import('../downloads/power').then((m) => m.setPower({ wifiOnly: v })), t('wifiOnlyHint')), toggle(t('batteryGuard'), !!s.power?.batteryGuard, (v) => void import('../downloads/power').then((m) => m.setPower({ batteryGuard: v })), t('batteryGuardHint'))] : []),
      ...(nativePlatform() === 'desktop' ? [
        // (DL1-C) A computer only (never on a phone): closing the window keeps the app — and its downloads — in the tray.
        toggle(t('keepRunning'), keepRunningOf(s.power, String((window.kurokawaTools as unknown as { os?: string } | undefined)?.os ?? '')), (v) => void import('../downloads/power').then((m) => m.setPower({ keepRunning: v })), t('keepRunningHint')),
        toggle(t('keepAwake'), s.power?.keepAwake !== false, (v) => void import('../downloads/power').then((m) => m.setPower({ keepAwake: v })), t('keepAwakeHint')), h('div', { class: 'row' }, h('span', null, t('whenDone')), pickButton(t('whenDone'), [['nothing', t('whenDoneNothing')], ['quit', t('whenDoneQuit')], ['sleep', t('whenDoneSleep')], ['shutdown', t('whenDoneShutdown')]], s.power?.whenDone ?? 'nothing', (v) => void import('../downloads/power').then((m) => m.setPower({ whenDone: v as 'nothing' })), t('close'))),
        toggle(t('notifyDoneDesk'), s.power?.notifyDone !== false, (v) => void import('../downloads/power').then((m) => m.setPower({ notifyDone: v }))),
        (() => { type LA = { localApi?(o: { on?: boolean; token?: string; port?: number }): Promise<{ on: boolean; token: string; port: number }> }; const d = window.kurokawaTools as unknown as LA | undefined; const la = s.localApi ?? { on: false }; const line = h('small', { class: 'src', dir: 'ltr' }, la.on ? `http://127.0.0.1:${la.port ?? 8977} · token ${la.token ?? ''}` : t('localApiOff')); return h('div', null, toggle(t('localApi'), la.on, async (v) => { const r = await d?.localApi?.(v ? { on: true, token: la.token, port: la.port } : { on: false }); updateSettings({ localApi: { on: v, token: r?.token ?? la.token, port: r?.port ?? la.port } }); rerender(); }, t('localApiHint')), h('div', { class: 'row' }, line, la.on ? h('button', { type: 'button', class: 'btn text small', onclick: () => void navigator.clipboard?.writeText(`curl -H 'Authorization: Bearer ${la.token ?? ''}' -H 'Content-Type: application/json' -d '{"url":"https://example.org/file.zip"}' http://127.0.0.1:${la.port ?? 8977}/add`).then(() => toast(t('copied'))) }, icon('copy'), t('localApiCopyCurl')) : h('span'))); })(),
        h('div', { class: 'row' }, h('span', null, t('hotkeysTitle'), h('small', { class: 'src' }, t('hotkeysHint')))),
        ...(['video', 'audio', 'file', 'clip'] as const).map((k) => h('label', { class: 'field row' }, h('span', { class: 'label' }, t(('hotkey_' + k) as 'hotkey_video')), h('input', { type: 'text', dir: 'ltr', value: s.power?.hotkeys?.[k] ?? '', placeholder: 'CommandOrControl+Shift+' + k[0].toUpperCase(), spellcheck: 'false', onchange: (e: Event) => void import('../downloads/power').then((m) => m.setPower({ hotkeys: { ...(getSettings().power?.hotkeys ?? {}), [k]: (e.target as HTMLInputElement).value.trim() } })) })))] : []),
      eng.can.limits ? row(t('downLimit'), numberField(Math.round(s.limits.down / 1024), (v) => { const l = { ...s.limits, down: v * 1024 }; updateSettings({ limits: l }); void eng.setLimits?.(l); }, { width: '7em' }), 'KB/s · 0 = ' + t('unlimited')) : null,
      eng.can.limits ? row(t('upLimit'), numberField(Math.round(s.limits.up / 1024), (v) => { const l = { ...s.limits, up: v * 1024 }; updateSettings({ limits: l }); void eng.setLimits?.(l); }, { width: '7em' }), 'KB/s · 0 = ' + t('unlimited')) : null,
      (window.kurokawaTools as unknown as { mini?: unknown } | undefined)?.mini ? toggle(t('miniAuto'), !!s.miniAuto, (v) => { updateSettings({ miniAuto: v }); void (window.kurokawaTools as unknown as { mini(o: { action: string; on: boolean }): Promise<unknown> }).mini({ action: 'auto', on: v }); }, t('miniAutoHint')) : null,
      eng.can.seeding ? toggle(t('seedAfterDone'), s.seedAfterDone, (v) => { updateSettings({ seedAfterDone: v }); void (window.kurokawaTools?.configure?.({ seed: v }) ?? ktPlugin()?.configure({ seed: v })); }) : null,
      eng.can.torrents && eng.id === 'native' ? row(t('listenPort'), numberField(s.listenPort, (v) => { updateSettings({ listenPort: v }); void (window.kurokawaTools?.configure?.({ listenPort: v }) ?? ktPlugin()?.configure({ listenPort: v })); }, { min: 0, max: 65535, width: '7em' }), `0 = ${t('portRandom')}`) : null,
      toggle(t('sequential'), s.sequentialVideo, (v) => updateSettings({ sequentialVideo: v })),
      toggle(t('useCategoryFolders'), s.useCategoryFolders, (v) => updateSettings({ useCategoryFolders: v }), t('useCategoryFoldersHint')),
      ...(s.addons.includes('debrid') ? [toggle(t('debridDefault'), s.debridDefault, (v) => updateSettings({ debridDefault: v }), t('debridDefaultHint'))] : []),
      ...(eng.can.torrents && eng.id === 'native' ? (() => { const tor = s.torrent; const set = (o: Partial<typeof tor>) => { const n = { ...getSettings().torrent, ...o }; updateSettings({ torrent: n }); void (window.kurokawaTools?.configure?.(n as never) ?? ktPlugin()?.configure(n)); }; return [
        h('details', { class: 'more-options' }, h('summary', null, t('torrentOptions')),
          ...(s.seedAfterDone ? [row(t('seedRatio'), numberField(tor.seedRatio, (v) => set({ seedRatio: Math.max(0, v) }), { min: 0, max: 100, step: 0.1, width: '6em' }), t('zeroUnlimited')), row(t('seedMinutes'), numberField(tor.seedMinutes, (v) => set({ seedMinutes: Math.max(0, v) }), { min: 0, max: 100000, width: '6em' }), t('zeroUnlimited'))] : []),
          row(t('encryption'), pickButton(t('encryption'), [['enabled', t('encEnabled')], ['forced', t('encForced')], ['disabled', t('encDisabled')]], tor.enc, (v) => set({ enc: v }), t('close'))),
          row(t('connsPerTorrent'), numberField(tor.connsPerTorrent ?? 150, (v) => set({ connsPerTorrent: Math.max(0, Math.min(1000, v)) }), { min: 0, max: 1000 }), t('connsPerTorrentHint')), row(t('connsTotal'), numberField(tor.connsTotal ?? 500, (v) => set({ connsTotal: Math.max(20, Math.min(5000, v)) }), { min: 20, max: 5000 }), t('connsTotalHint')), toggle(t('addTrackers'), tor.addTrackers !== false, (v) => set({ addTrackers: v }), t('addTrackersHint')), toggle('DHT', tor.dht, (v) => set({ dht: v })), toggle(t('lsdLabel'), tor.lsd, (v) => set({ lsd: v })), toggle('UPnP', tor.upnp, (v) => set({ upnp: v })), toggle('NAT-PMP', tor.natpmp, (v) => set({ natpmp: v })),
          toggle(t('simpleDisk'), tor.simpleDisk !== false, (v) => set({ simpleDisk: v }), t('simpleDiskHint')), toggle(t('torrentProxy'), !!tor.torrentProxy, (v) => set({ torrentProxy: v }), t('torrentProxyHint')),
          row(t('bindIface'), (() => { const b = pickButton(t('bindIface'), [['', t('bindAny')], ...(tor.bindIface ? [[tor.bindIface, tor.bindIface] as [string, string]] : [])], tor.bindIface ?? '', (v) => set({ bindIface: v }), t('close')); void (ktPlugin() as unknown as { interfaces?(): Promise<{ interfaces: { name: string; vpn: boolean }[] }> } | null)?.interfaces?.().then((r) => { const nb = pickButton(t('bindIface'), [['', t('bindAny')], ...r.interfaces.map((x) => [x.name, x.vpn ? `${x.name} · VPN` : x.name] as [string, string])], getSettings().torrent.bindIface ?? '', (v) => set({ bindIface: v }), t('close')); b.replaceWith(nb); }).catch(() => undefined); return b; })(), t('bindIfaceHint')),
          toggle(t('anonymousMode'), !!tor.anonymous, (v) => set({ anonymous: v }), t('anonymousHint')))]; })() : []),
      toggle(t('clipboardWatch'), s.clipboardWatch, (v) => updateSettings({ clipboardWatch: v }), t('clipboardWatchHint')),
      ...(nativePlatform() === 'android' ? [toggle(t('pbSetting'), s.pasteBar !== false, (v) => updateSettings({ pasteBar: v }), t('pbSettingHint'))] : []),
      ...(pc() ? [] : [row(t('dlSwipe'), pickButton(t('dlSwipe'), [['pause', t('dlSwipePause')], ['remove', t('dlSwipeRemove')], ['off', t('dlSwipeOff')]], s.dlSwipe ?? 'pause', (v) => updateSettings({ dlSwipe: v as 'pause' }), t('close')))]),
      toggle(t('socialAuto'), s.socialAuto !== false, (v) => updateSettings({ socialAuto: v }), t('socialAutoHint')),
      h('div', { class: 'row' }, h('span', null, t('rulesTitle'), h('small', { class: 'src' }, t('rulesHint'))), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../downloads/rules').then((m) => m.rulesSheet()) }, icon('filter'), t('rulesEdit'))),
      ...(nativePlatform() === 'android' ? [h('div', { class: 'row' }, h('span', null, t('cookiesTitle'), h('small', { class: 'src' }, t('cookiesHint'))), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../downloads/cookies').then((m) => m.cookiesSheet()) }, icon('key'), t('cookiesManage')))] : []),
      ...(nativePlatform() === 'android' ? [toggle(t('dedupe'), !!s.dedupe, (v) => { updateSettings({ dedupe: v }); void (ktPlugin() as unknown as { configure(o: Record<string, unknown>): Promise<void> } | null)?.configure({ dedupe: v }).catch(() => undefined); }, t('dedupeHint'))] : []),
      toggle(t('hlsNative'), s.hlsNative !== false, (v) => updateSettings({ hlsNative: v }), t('hlsNativeHint')),
      toggle(t('scheduleOn'), s.schedule.enabled, (v) => { updateSettings({ schedule: { ...getSettings().schedule, enabled: v } }); rerender(); void import('../downloads/background').then((m) => m.startScheduler()); }, t('scheduleHint')),
      ...(s.schedule.enabled ? [h('div', { class: 'row' }, h('span', null, t('scheduleHours')), h('span', { class: 'row-actions', dir: 'ltr' }, h('input', { type: 'time', value: s.schedule.start, onchange: (e: Event) => updateSettings({ schedule: { ...getSettings().schedule, start: (e.target as HTMLInputElement).value } }) }), ' – ', h('input', { type: 'time', value: s.schedule.stop, onchange: (e: Event) => updateSettings({ schedule: { ...getSettings().schedule, stop: (e.target as HTMLInputElement).value } }) }))),
        h('div', { class: 'chip-row wrap' }, ...[0, 1, 2, 3, 4, 5, 6].map((d) => h('button', { type: 'button', class: 'chip small' + (s.schedule.days.includes(d) ? ' on' : ''), onclick: () => { const cur = getSettings().schedule.days; updateSettings({ schedule: { ...getSettings().schedule, days: cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d] } }); rerender(); } }, new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'short' }).format(new Date(2026, 10, 1 + d)))))] : []),
      );
    void dirLabel;
    // Remote aria2
    const url = h('input', { type: 'url', value: s.aria2.url, dir: 'ltr', placeholder: 'http://192.168.1.10:6800/jsonrpc' }) as HTMLInputElement;
    const secret = h('input', { type: 'password', value: s.aria2.secret, dir: 'ltr' }) as HTMLInputElement;
    const saveAria = () => updateSettings({ aria2: { ...getSettings().aria2, url: url.value.trim(), secret: secret.value } });
    url.addEventListener('change', saveAria); secret.addEventListener('change', saveAria);
    const testOut = h('p', { class: 'src' });
    const aria2 = card('aria2', t('remoteAria2'), h('p', { class: 'hint' }, t('remoteAria2Hint')),
      h('label', { class: 'field' }, h('span', { class: 'label' }, t('aria2Url')), url), h('label', { class: 'field' }, h('span', { class: 'label' }, t('aria2Secret')), secret),
      toggle(t('aria2Use'), s.aria2.use, (v) => { saveAria(); updateSettings({ aria2: { ...getSettings().aria2, use: v } }); rerender(); }),
      h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { saveAria(); testOut.textContent = t('checking'); try { const v = await new Aria2Rpc(url.value.trim(), secret.value).version(); testOut.textContent = t('aria2Ok', { v: v.version }); } catch (e) { testOut.textContent = t('aria2Fail', { error: String((e as Error).message ?? e) }); } } }, icon('wifi'), t('aria2Test'))), testOut);
    // Add-ons
    const addonsBox = h('div', { class: 'addons-list' }, h('div', { class: 'center small' }, h('div', { class: 'spinner small' })));
    // (Tools 0.24: the add-on packs that are add-ons of their own — the High-quality GIF add-on —, under the list.)
    const addonPacksBox = h('div'); void import('../packs').then((m) => { const r = m.addonPackRows(); if (r) addonPacksBox.replaceChildren(r); });
    const addons = card('addons', t('addons'), h('p', { class: 'hint' }, t('addonsHint')), addonsBox, addonPacksBox, h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn text small', onclick: () => { toast(t('addonsRefreshing')); void drawAddons(true); } }, icon('refresh'), t('addonsRefresh'))));
    const drawAddons = async (fresh = false) => {
      try {
        const ix = await loadIndex(fresh); const lang = getLang();
        const parents = ix.addons.filter((a) => !a.parent); const plat = nativePlatform();
        const upd = fresh ? await updatesAvailable().catch(() => []) : [];
        // (Each row: the version here, when it was last updated, an update waiting for the app, a failed one's reason.)
        const status: Record<string, AddonStatus> = await addonStatus(); const vers: Record<string, string | undefined> = {};
        for (const id of getSettings().addons) vers[id] = await installedVersion(id);
        const when = (ms: number) => new Date(ms).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
        const why = { checksum: t('addonFailChecksum'), size: t('addonFailSize'), nohash: t('addonFailNohash'), import: t('addonFailImport'), http: t('addonFailImport'), needsApp: t('addonNeedsApp') };
        const lineOf = (a: AddonEntry): HTMLElement | null => {
          const st = status[a.id]; const here = installed(a.id); const v = here ? vers[a.id] ?? a.version : a.version;
          const bits: string[] = [t('addonVersion', { v })]; if (here && st?.at) bits.push(t('addonUpdatedAt', { d: when(st.at) }));
          const wait = needsApp(a) && (!here || v !== a.version);
          const fail = here && st?.failed && st.failed.version === a.version && v !== a.version ? t('addonUpdateFailed', { v: st.failed.version, why: why[st.failed.kind] }) : '';
          return h('small', { class: 'src addon-ver' }, h('span', { dir: 'auto' }, bits.join(' · ')), wait ? h('span', { class: 'addon-needs-app' }, ` · ${t('addonNeedsApp')}`) : null, fail ? h('span', { class: 'addon-failed' }, ` · ${fail}`) : null);
        };
        if (!parents.length) { addonsBox.replaceChildren(h('p', { class: 'src' }, t('addonsNone'))); return; }
        const rowOf = (a: AddonEntry, child = false): HTMLElement => {
          const ok = !a.platforms || a.platforms.includes(plat === 'ios' ? 'ios' : plat);
          // (The player is part of the app now: said so, nothing to install or remove.)
          const builtIn = BUILT_IN.includes(a.id); const on = builtIn || installed(a.id); const btn = h('button', { type: 'button', class: `btn small ${on ? 'tonal' : 'primary'}`, disabled: !ok || (!on && needsApp(a)) || (builtIn && !upd.includes(a.id)) }, icon(on ? (upd.includes(a.id) ? 'refresh' : builtIn ? 'check' : 'trash') : 'download'), on ? (upd.includes(a.id) ? t('addonUpdate') : builtIn ? t('addonBuiltIn') : t('addonRemove')) : t('addonInstall')) as HTMLButtonElement;
          btn.addEventListener('click', async () => { btn.disabled = true; try { if (on && !upd.includes(a.id)) {
            // (undo-redo) Turned off at once, its files and packs deleted only when the Undo is over (and not if it is back by then).
            const fam = [a.id, ...(a.children ?? [])]; const was = [...getSettings().addons]; const off = () => { updateSettings({ addons: getSettings().addons.filter((x) => !fam.includes(x)) }); void drawAddons(); }; off();
            void import('../ui/undo').then((u) => u.offerUndo(t('addonRemovedToast', { name: nameOf(a, lang) }), () => { updateSettings({ addons: was }); void drawAddons(); }, off, { commit: async () => { if (!getSettings().addons.includes(a.id)) await uninstall(a.id); } })); return; } else { await install(a.id); toast(t('addonInstalledToast', { name: nameOf(a, lang) })); if (a.kind === 'subtitles' || a.kind === 'subtitle-source') void import('../subs/autoOffer').then((m) => m.offerAuto(2500)); } await drawAddons(); } catch (e) { if ((e as Error).name !== 'AbortError') toast(String((e as Error).message ?? e), 'error'); btn.disabled = false; } });
          const kids = (a.children ?? []).map((id) => ix.addons.find((x) => x.id === id)).filter(Boolean) as AddonEntry[];
          const withSettings = [a, ...kids].filter((x) => x.settings?.length && installed(x.id));
          // (The Subtitles add-on always has its gear: «Find subtitles automatically» is there, keys or none.)
          const subsGroup = a.kind === 'subtitles' && installed(a.id);
          const gear = withSettings.length || subsGroup ? iconButton('settings', t('addonSettings'), () => addonSettingsSheet(withSettings.length ? withSettings : [a], lang), { text: true }) : null;
          // (The Fonts page is part of the app: opened from here whether or not it has its place in the menu. The GIF section: once added.)
          const page = a.kind === 'fonts' ? ['type', '/fonts'] : a.kind === 'gif' && on ? ['gif', '/gif'] : null;
          if (!pc()) { const upNow = on && upd.includes(a.id); const list = withSettings.length ? withSettings : [a]; const name = nameOf(a, lang);
            return addonRow({ id: a.id, icon: a.icon ?? 'puzzle', name, desc: descOf(a, lang), line: () => (builtIn ? h('small', { class: 'src' }, t('addonBuiltIn')) : lineOf(a)), includes: kids.length ? t('addonIncludesN', { n: localDigits(kids.length) }) : '', on, act: builtIn && !upNow ? null : btn, actInRow: !on || upNow,
              open: page ? { icon: page[0], run: () => navigate(page[1]) } : undefined,
              options: gear ? (note) => addonSettingsSheet(list, lang, { note, title: name }) : null }); }
          const open = page ? h('button', { type: 'button', class: 'btn small tonal', 'data-act': 'addon-open', onclick: () => navigate(page[1]) }, icon(page[0]), t('open')) : null;
          return h('div', { class: 'addon-row' + (child ? ' child' : ''), dataset: { id: a.id } }, icon(a.icon ?? 'puzzle'), h('div', { class: 'grow' }, h('b', { dir: 'auto' }, nameOf(a, lang)), ...clampable(h('small', { class: 'src', ...(a.descriptions?.[lang] ? {} : { dir: 'auto' }) }, descOf(a, lang)), t('more'), t('showLess')), lineOf(a), kids.length ? h('small', { class: 'src' }, t('addonIncludesN', { n: localDigits(kids.length) })) : null), h('div', { class: 'row-btns' }, open, gear, btn));
        };
        addonsBox.replaceChildren(...parents.map((a) => rowOf(a)));
      } catch (e) { addonsBox.replaceChildren(h('p', { class: 'src' }, t('addonsFailed', { error: String((e as Error).message ?? e) }))); }
    };
    void drawAddons();
    // Other apps
    const readerBox = h('div', { class: 'app-row' }, h('img', { src: `${SITE_URL}icons/icon.svg`, alt: '', class: 'app-icon', onerror: (e: Event) => { (e.target as HTMLElement).style.visibility = 'hidden'; } })   /* (UIHUNT2: offline, no broken picture) */, h('div', { class: 'grow' }, h('b', null, t('appReader')), h('small', { class: 'src' }, t('appReaderDesc'))), h('span', { class: 'app-actions' }));
    const otherApps = card('apps', t('otherApps'), h('p', { class: 'hint' }, t('otherAppsHint')), readerBox);
    void drawOtherApp(readerBox.querySelector('.app-actions') as HTMLElement);
    // Updates
    const updates = card('updates', t('updates'), row(t('ckTitle'), h('button', { type: 'button', class: 'btn tonal small ck-go', onclick: () => void import('./checksCard').then((m) => m.checksSheet()) }, icon('clock'), t('open'))), ...updateRows(row, toggle, (label, opts, value, set) => row(label, pickButton(label, opts, value, (v) => { set(v); rerender(); }, t('close')))),
      ...liveRows(toggle, h as never, (k, v) => t(k as 'updates', v), (ms) => new Date(ms).toLocaleString(dateLocale()), icon));
    // (Stage P9, the Tauri build only: the data the previous (Electron) version handed over — brought again, from a
    // folder, or its space freed; ui/handoversheet.ts. Nothing on a phone, the web or the Electron build.)
    const handoverBox = h('div', { class: 'handover-box' });
    if ((window as unknown as { kurokawaHandover?: { shell?: string } }).kurokawaHandover?.shell === 'tauri') void import('../ui/handoversheet').then((m) => { const r = m.handoverRows(); if (r) handoverBox.append(r); }).catch(() => undefined);
    const about = card('about', t('about'), h('p', { class: 'hint' }, t('aboutBody')), h('p', { class: 'hint about-licence' }, t('aboutLicence')), handoverBox, h('div', { class: 'row-actions about-acts' },
      h('button', { type: 'button', class: 'btn text small', onclick: () => void openExternal(`https://github.com/${REPO}`) }, icon('external'), t('sourceCode')),
      h('button', { type: 'button', class: 'btn text small', 'data-act': 'report-problem', onclick: () => void import('./bugReport').then((m) => m.bugReportSheet()) }, icon('note'), t('reportIssue')),
      h('button', { type: 'button', class: 'btn text small', onclick: () => void import('./licences').then((m) => m.licencesSheet()) }, icon('info'), t('licenses')),
      h('button', { type: 'button', class: 'btn text small', onclick: () => void import('../downloads/recorder').then((m) => recorderSheet(m)) }, icon('history'), t('recorderTitle')),
      // (The first start's setup again — ui/onboard.ts, loaded only now.)
      h('button', { type: 'button', class: 'btn text small ob-replay', title: t('obReplayHint'), onclick: () => void import('../ui/onboard').then((m) => m.showOnboarding()).catch(() => undefined) }, icon('refresh'), t('obReplay'))));
    const anime = s.addons.includes('anime') ? animeSettingsCard(rerender) : null;
    const manga = s.addons.includes('manga') ? (() => { const box = h('div'); void import('./manga/settings').then((m) => m.mangaSettings(box)).catch(() => undefined); return card('manga', t('navManga'), box); })() : null;
    const anilist = s.addons.includes('anime') || s.addons.includes('manga') ? anilistCard(rerender) : null;
    // Sync (Beta): the tracking services the profile signs into, for TV, films and anime by their IMDb ids — views/syncCard.ts.
    const sync = s.addons.includes('tv') || s.addons.includes('anime') ? syncCard(card) : null;
    // Watched episodes (another app's storage choices): kept, let go once watched, or some days after; the room they
    // take, and the watched ones or all of them deleted at once.
    const episodes = s.addons.includes('anime') || s.addons.includes('tv') ? (() => {
      const ec = { mode: 'keep' as 'keep' | 'watched' | 'days', days: 7, ...(s.episodeCache ?? {}) };
      const use = h('p', { class: 'src' }, '…');
      const refresh = () => void import('../downloads/episodeCache').then(async (m) => { const u = await m.usage(); use.textContent = t('episodesUsage', { n: localDigits(u.episodes), size: formatBytes(u.bytes), w: localDigits(u.watched), wsize: formatBytes(u.watchedBytes) }); });
      const del = (onlyWatched: boolean) => h('button', { type: 'button', class: 'btn tonal small' + (onlyWatched ? '' : ' danger'), onclick: async () => { if (!confirm(onlyWatched ? t('episodesDeleteWatchedAsk') : t('episodesDeleteAllAsk'))) return; const m = await import('../downloads/episodeCache'); const n = await m.deleteEpisodes(onlyWatched); toast(t('episodesDeleted', { n: localDigits(n) })); refresh(); } }, icon('trash'), onlyWatched ? t('episodesDeleteWatched') : t('episodesDeleteAll'));
      refresh();
      return card('episodes', t('episodesTitle'), h('p', { class: 'hint' }, t('episodesHint')),
        row(t('episodesAfter'), pickButton(t('episodesAfter'), [['keep', t('episodesKeep')], ['watched', t('episodesWhenWatched')], ['days', t('episodesAfterDays')]], ec.mode, (v) => { updateSettings({ episodeCache: { ...ec, mode: v as 'keep' } }); rerender(); }, t('close'))),
        ec.mode === 'days' ? row(t('episodesDays'), numberField(ec.days, (v) => updateSettings({ episodeCache: { ...ec, days: Math.max(1, Math.min(365, v)) } }), { min: 1, max: 365 })) : null,
        use, h('div', { class: 'row-actions wrap kt-ep-dels' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => navigate('/space') }, icon('storage'), t('spcTitle')), del(true), del(false)));
    })() : null;
    // Streaming: what becomes of an episode that was only downloaded to be watched now, once the player is left
    // (asked each time until a choice is remembered in the question itself).
    const streaming = s.addons.includes('anime') || s.addons.includes('tv') || s.addons.includes('player') ? card('streaming', t('streamSection'), h('p', { class: 'hint' }, t('streamKeepHint')),
      row(t('streamKeepRow'), pickButton(t('streamKeepRow'), [['ask', t('streamKeepAsk')], ['keep', t('keepEpisodeKeep')], ['delete', t('keepEpisodeDelete')]], s.streamKeep ?? 'ask', (v) => { updateSettings({ streamKeep: v as 'ask' | 'keep' | 'delete' }); rerender(); }, t('close'))),
      // (Picking a stream by itself, failing over, and what the stream list keeps — ../streams/settingsRows.)
      (() => { const box = h('div', { class: 'stream-pick-settings' }); void import('../streams/settingsRows').then((m) => box.replaceChildren(...m.streamPickRows({ row, toggle, rerender }))).catch(() => undefined); return box; })()) : null;
    // Subtitles (with the Subtitles or Player add-on): the one ordered list of languages (packs, search, auto-find
    // and the video's own tracks read it), and «Find subtitles automatically» with its sources — ../subs/autoSettings.
    const subLangs = s.addons.includes('subtitles') || s.addons.includes('player') ? (() => {
      const box = h('div', { class: 'sub-settings' }); void import('../subs/autoSettings').then((m) => box.replaceChildren(...m.subtitleSettings()));
      return card('sublangs', t('navSubs'), box);
    })() : null;
    const tvCard = s.addons.includes('tv') ? tvSettingsCard(rerender) : null;
    // Privacy (from the reader): DNS over HTTPS — sites blocked by the network's resolver reached through another —
    // and screenshots blocked; the Arabic digits; a backup of the settings.
    // (0.21 P9: the choice, the system-DNS fall-back, each resolver's health and what goes through DoH here —
    // ui/dohSettings.ts, loaded with this card.)
    const dohRows = h('div', { class: 'doh-rows' }); void import('../ui/dohSettings').then((m) => dohRows.append(...m.dohSection({ row, toggle, rerender }))).catch(() => undefined);
    const setSplit = () => void import('../ui/dohSettings').then((m) => m.applyDoh()).catch(() => undefined);
    // (What the phone's resolver is doing, live: the state, the counters, the last events.)
    const dohBox = h('div'); void import('../ui/dohStatus').then((m) => { if (m.canShowDoh()) dohBox.append(m.dohStatusCard()); });
    const privacy = card('privacy', t('privacy'),
      dohRows,
      ...(s.doh !== 'off' && ktPlugin() ? [row(t('dohSplit'), pickButton(t('dohSplit'), [['auto', t('dohSplitAuto')], ['always', t('dohSplitAlways')], ['off', t('dohOff')]], s.dohSplit ?? 'auto', (v) => { updateSettings({ dohSplit: v as 'auto' | 'always' | 'off' }); setSplit(); rerender(); }, t('close')), t('dohSplitHint'))] : []),
      ...(s.doh !== 'off' && ktPlugin() && (s.dohSplit ?? 'auto') !== 'off' ? [h('p', { class: 'hint' }, t('dohWaysHint'))] : []),
      ...(s.doh !== 'off' && ktPlugin() ? [dohBox] : []),
      ...(ktPlugin() ? [toggle(t('secureScreen'), s.secureScreen, (v) => { updateSettings({ secureScreen: v }); void (ktPlugin() as unknown as { secureScreen?(o: { on: boolean }): Promise<void> } | null)?.secureScreen?.({ on: v }); }, t('secureScreenHint'))] : []),
      ...(getLang() === 'ar' ? [row(t('digitsPref'), pickButton(t('digitsPref'), [['auto', t('digitsAuto')], ['western', '123'], ['eastern', '١٢٣']], digitsPref(), (v) => { try { const o = JSON.parse(localStorage.getItem('kr.visual') ?? '{}') as Record<string, string>; o.arDigits = v; localStorage.setItem('kr.visual', JSON.stringify(o)); } catch { /* none */ } location.reload(); }, t('close')))] : []));
    // (H13a: one Backup card — saved and restored by sections, sign-ins only when asked for; views/backupSheet.ts.)
    const backup = card('backup', t('backup'), h('p', { class: 'hint' }, t('backupHint')), h('div', { class: 'row-actions wrap' },
      h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'backup-save', onclick: () => void import('./backupSheet').then((m) => m.saveBackupSheet(APP_VERSION)) }, icon('download'), t('backupSave')),
      h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'backup-restore', onclick: () => void import('./backupSheet').then((m) => m.restoreBackupPick()) }, icon('upload'), t('backupRestore')),
      // (The Manga library has a file of its own, which other manga apps read and write too.)
      s.addons.includes('manga') ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'backup-manga', onclick: () => navigate('/manga/backup') }, icon('book'), t('mbkTitle')) : null));
    // The Archives add-on (HatchZip): unpacking downloads, the space margin, verify first, closing when done.
    let archives: HTMLElement | null = null;
    if (s.addons.includes('archives')) { archives = card('archives', t('archivesSection'), toggle(t('autoUnpackSubs'), s.autoUnpackSubs, (v) => updateSettings({ autoUnpackSubs: v })), toggle(t('autoUnpackAll'), s.autoUnpackAll, (v) => updateSettings({ autoUnpackAll: v }), t('autoUnpackAllHint'))); void import('./extract').then((m) => archives!.append(...m.archiveSettingsRows(row, toggle))); }
    // The Video add-on: yt-dlp's version and an update now, the quality and format taken by default.
    let video: HTMLElement | null = null;
    // (What Settings says here is the default again: a choice kept from the sheet for the same thing gives way to it.)
    const dflt = (keys: string[]): { videoOpts?: Record<string, unknown> } => { const k = getSettings().videoOpts; if (!k) return {}; const o: Record<string, unknown> = { ...k }; for (const x of keys) delete o[x]; return { videoOpts: o }; };
    if (s.addons.includes('video')) {
      const ver = h('small', { class: 'src', dir: 'auto' }, '…');
      void import('../video/ytdlp').then(async (m) => { const v = await m.videoVersion(); ver.textContent = v ?? t('videoGetting'); });
      const upd = h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { upd.disabled = true; try { ver.textContent = (await (await import('../video/updateAsk')).updateAndSay()) ?? ''; } catch { /* said */ } upd.disabled = false; } }, icon('refresh'), t('videoUpdate')) as HTMLButtonElement;
      video = card('video', t('videoKind'),
        h('div', { class: 'row' }, h('span', null, 'yt-dlp', ver), upd),
        // (A computer: the managed binary's older releases kept for a rollback, and a binary of the reader's own choosing.)
        ...(nativePlatform() === 'desktop' ? (() => { type DB = { videoRollback?(): Promise<{ version: string }>; videoBinary?(o?: { path?: string }): Promise<{ path: string; managed: boolean; olds: string[]; min: string }> }; const d = window.kurokawaTools as unknown as DB | undefined; const line = h('small', { class: 'src', dir: 'ltr' }); const back = h('button', { type: 'button', class: 'btn tonal small', hidden: true, onclick: async () => { try { const r = await d!.videoRollback!(); toast(t('videoRolledBack', { v: r.version })); rerender(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } } }, icon('history'), t('videoRollback')); const pathIn = h('input', { type: 'text', dir: 'ltr', value: s.videoBinaryPath ?? '', placeholder: t('videoBinaryHint'), spellcheck: 'false', onchange: async (e: Event) => { const p = (e.target as HTMLInputElement).value.trim(); updateSettings({ videoBinaryPath: p }); const r = await d!.videoBinary!({ path: p }); line.textContent = r.managed ? t('videoManaged', { min: r.min }) : r.path; } }) as HTMLInputElement; void d?.videoBinary?.({ path: s.videoBinaryPath ?? '' }).then((r) => { if (!r) return; line.textContent = r.managed ? t('videoManaged', { min: r.min }) : r.path; if (r.olds.length && r.managed) { back.hidden = false; back.append(` (${r.olds[0]})`); } }); return [h('div', { class: 'row' }, h('span', null, t('videoBinary'), line), back), h('label', { class: 'field' }, h('span', null, t('videoBinaryPath')), pathIn)]; })() : []),
        ...(nativePlatform() === 'desktop' ? [toggle(t('convertHw'), s.convertHw !== false, (v) => updateSettings({ convertHw: v }), t('convertHwHint'))] : []),
        toggle(t('vcAlwaysAsk'), s.videoAsk !== false, (v) => updateSettings({ videoAsk: v }), t('vcAlwaysAskHint')),
        row(t('vcFragments'), pickButton(t('vcFragments'), [['0', t('vcAuto')], ['1', '1'], ['2', '2'], ['4', '4'], ['8', '8'], ['16', '16']], String(s.videoFragments ?? 0), (v) => { updateSettings({ videoFragments: Number(v) }); rerender(); }, t('close')), t('vcFragmentsHint')),
        toggle(t('videoRememberPreset'), s.videoRememberPreset !== false, (v) => updateSettings({ videoRememberPreset: v }), t('videoRememberPresetHint')),
        row(t('videoDefaultQuality'), pickButton(t('videoDefaultQuality'), [['best', t('videoBest')], ['2160', '2160p'], ['1440', '1440p'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['audio', t('videoAudioOnly')]], s.videoQuality, (v) => { updateSettings({ videoQuality: v as 'best', ...dflt(['mode', 'height']) }); rerender(); }, t('close'))),
        row(t('trailerQuality'), pickButton(t('trailerQuality'), [['auto', t('vcAuto')], ['360p', '360p'], ['720p', '720p'], ['1080p', '1080p'], ['best', t('videoBest')]], s.trailerQuality ?? 'auto', (v) => { updateSettings({ trailerQuality: v as 'auto' }); rerender(); }, t('close')), t('trailerQualityHint')),
        row(t('videoContainer'), pickButton(t('videoContainer'), [['mp4', 'MP4'], ['mkv', 'MKV'], ['webm', 'WebM']], s.videoContainer, (v) => { updateSettings({ videoContainer: v as 'mp4', ...dflt(['container']) }); rerender(); }, t('close'))),
        toggle(t('videoEmbedThumb'), s.videoEmbedThumb, (v) => updateSettings({ videoEmbedThumb: v, ...dflt(['embedThumb']) })),
        row(t('videoSponsorMode'), pickButton(t('videoSponsorMode'), [['off', t('videoSponsorOff')], ['remove', t('videoSponsorRemove')], ['mark', t('videoSponsorMark')]], s.videoSponsorMode ?? (s.videoSponsor ? 'remove' : 'off'), (v) => updateSettings({ videoSponsorMode: v, videoSponsor: v !== 'off', ...dflt(['sponsor']) }), t('close')), t('videoSponsorHint')),
        h('div', { class: 'row' }, h('span', null, t('videoSponsorCats')), h('div', { class: 'chip-row wrap' }, ...(['sponsor', 'intro', 'outro', 'selfpromo', 'interaction', 'preview', 'music_offtopic', 'filler'] as const).map((c) => { const on = (s.videoSponsorCats ?? ['sponsor']).includes(c); return h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: (e: Event) => { const cur = new Set(getSettings().videoSponsorCats ?? ['sponsor']); if (cur.has(c)) cur.delete(c); else cur.add(c); updateSettings({ videoSponsorCats: [...cur], ...dflt(['sponsorCats']) }); (e.currentTarget as HTMLElement).classList.toggle('on', cur.has(c)); (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(cur.has(c))); } }, t(('sbCat_' + c) as 'sbCat_sponsor')); }))),
        toggle(t('videoRyd'), s.videoRyd !== false, (v) => updateSettings({ videoRyd: v }), t('videoRydHint')), toggle(t('sidecarChapters'), !!s.sidecarChapters, (v) => updateSettings({ sidecarChapters: v })), toggle(t('sidecarComments'), !!s.sidecarComments, (v) => updateSettings({ sidecarComments: v }), t('sidecarCommentsHint')), toggle(t('sidecarLiveChat'), !!s.sidecarLiveChat, (v) => updateSettings({ sidecarLiveChat: v })), toggle(t('sidecarLyrics'), !!s.sidecarLyrics, (v) => updateSettings({ sidecarLyrics: v }), t('sidecarLyricsHint')),
        toggle(t('sidecarNfo'), !!s.sidecarNfo, (v) => updateSettings({ sidecarNfo: v }), t('sidecarNfoHint')), toggle(t('sidecarKeepJson'), !!s.sidecarKeepJson, (v) => updateSettings({ sidecarKeepJson: v })), toggle(t('sidecarCover'), !!s.sidecarCover, (v) => updateSettings({ sidecarCover: v }), t('sidecarCoverHint')),
        toggle(t('videoChapters'), s.videoChapters !== false, (v) => updateSettings({ videoChapters: v, ...dflt(['chapters']) })),
        toggle(t('videoNumber'), s.videoNumber !== false, (v) => updateSettings({ videoNumber: v, ...dflt(['number']) }), t('videoNumberHint')),
        row(t('videoTemplate'), h('input', { type: 'text', dir: 'ltr', value: s.videoTemplate ?? '', placeholder: '%(title)s [%(id)s]', onchange: (e: Event) => updateSettings({ videoTemplate: (e.target as HTMLInputElement).value.trim(), ...dflt(['name', 'custom']) }) }), t('videoTemplateHint')),
        ...(nativePlatform() === 'desktop' ? [row(t('videoCookies'), pickButton(t('videoCookies'), [['', t('videoCookiesNone')], ['chrome', 'Chrome'], ['edge', 'Edge'], ['firefox', 'Firefox'], ['brave', 'Brave'], ['opera', 'Opera'], ['vivaldi', 'Vivaldi'], ['chromium', 'Chromium'], ['safari', 'Safari']], s.videoCookies ?? '', (v) => { updateSettings({ videoCookies: v }); rerender(); }, t('close')), t('videoCookiesHint')), keptSitesCard()].filter((x): x is HTMLElement => !!x) : []));
    }
    // The player: how videos are watched (another app, or the in-app player of the Player add-on).
    const plat = nativePlatform();
    const withRow = () => row(t('playerWithLabel'), pickButton(t('playerWithLabel'), [['ask', t('playerAsk')], ['app', t('playerApp')], ['external', t('playerExternal')]], s.playerWith, (v) => { updateSettings({ playerWith: v as 'ask' }); rerender(); }, t('close')), t('playerWithHint'));
    // (With the Player add-on, the section in sub-groups — settingsGroups.ts —: Appearance … Recovery & stats; the
    // player's own preferences spread among them. Without it, the one row and another app's.)
    const groups = plat === 'android' || plat === 'desktop' ? (s.addons.includes('player') ? playerGroups((sub) => showSec(`player/${sub}`)) : null) : null; pgroups = groups;
    const extSlot = (plat === 'android' || plat === 'desktop') && s.playerWith !== 'app' ? h('div', { class: 'ext-slot' }) : null;
    const player = plat === 'android' || plat === 'desktop' ? (groups ? card('player', t('playerSection'), groups.el) : card('player', t('playerSection'), withRow(), extSlot)) : null;
    const prevRows = groups ? seekPreviewRows(plat === 'desktop', rerender) : null;
    if (groups) {
      groups.add('playback', withRow(), extSlot, bufferRows(plat, rerender), ...(pc() ? [] : [toggle(t('videosTabToggle'), s.videosTab !== false, (v) => updateSettings({ videosTab: v }), t('videosTabHint'))]));
      groups.add('skipping', skipRows(plat === 'desktop', rerender));
      groups.add('upnext', nextRows(rerender));
      groups.add('seekbar', prevRows);
      groups.add('decoding', decodingRows(plat === 'desktop', rerender));
      // (The fonts folder; the subtitle sections — dual subtitles, choosing, turning on, styled, sync, reset — are player/panel.ts subtitleSections.)
      groups.add('subtitles', ...fontRows(plat === 'desktop'));
      groups.add('controls', extrasRows(plat === 'desktop', rerender));
      // (KEYS1: the player's keys are a section of their own on a computer — Settings → Shortcuts, right after General.)
    }
    // (Another app for each kind of video — src/player/external/settingsRows.ts, loaded with the page's card.)
    if (extSlot) void import('../player/external/settingsRows').then((m) => { const el = m.externalRows(); if (el) extSlot.replaceWith(el); else extSlot.remove(); });
    // The player's own preferences (another player's groups), with the Player add-on: in the Player card's sub-groups,
    // each in a «pp-panel» of its own (one «Player», not a second «Player settings» beside it).
    const playerPrefs = s.addons.includes('player') ? (() => {
      if (groups) { void import('../player/panel').then((m) => { if (pgroups !== groups) return; const panel = m.playerPrefsPanel();
        // (The seek previews' switch is the Seek bar page's own here — with its cache, seekPreviewRows —, not twice.)
        if (prevRows) panel.querySelector('[data-pref="seekPreview"]')?.remove();
        for (const g of Array.from(panel.querySelectorAll<HTMLElement>(':scope > .pp-group'))) { (g as HTMLDetailsElement).open = true; groups.add(subOfPanelGroup(g.dataset.g ?? ''), h('div', { class: 'pp-panel pp-part pp-flat' }, g)); }
        groups.add('subtitles', m.subtitleSections()); decorate(); }); return null; }
      const into = card('playerprefs', t('playerSettings')); into.append(h('p', { class: 'hint player-prefs-hint' }, t('playerPrefsHint'))); void import('../player/panel').then((m) => into.append(m.playerPrefsPanel())); return into; })() : null;
    // Sounds (Prism's): when a download finishes or fails and when all are done; the «Download complete» card.
    const sp = (s.sounds ?? {}) as Partial<import('../downloads/done').SoundPrefs>; const SP = { on: true, complete: 'classic', failed: true, allDone: true, volume: 0.7, card: true, ...sp };
    const setSp = (o: Partial<typeof SP>) => { updateSettings({ sounds: { ...SP, ...o } }); };
    const playIt = (k: 'complete' | 'failed' | 'queue', which?: string) => void import('../downloads/done').then((m) => m.playSound(k, which));
    const soundNames: [string, string][] = [['classic', t('soundClassic')], ['prism', 'Prism'], ['pop', t('soundPop')], ['kalimba', t('soundKalimba')], ['snap', t('soundSnap')], ['cascade', t('soundCascade')], ['glide', t('soundGlide')], ['harp', t('soundHarp')], ['droplet', t('soundDroplet')], ['music-box', t('soundMusicBox')], ['sparkle', t('soundSparkle')]];
    const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(SP.volume), onchange: (e: Event) => { setSp({ volume: Number((e.target as HTMLInputElement).value) }); playIt('complete'); } }) as HTMLInputElement;
    // (Notifications: the new-episode alerts come through here; the test shows how one looks and asks the system's permission.)
    const notifications = card('notifications', t('notificationsTitle'),
      row(t('alertTest'), h('button', { type: 'button', class: 'btn tonal small notify-test', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; try { const ok = await (await import('../tv/alerts')).sendTest(); if (!ok) toast(t('alertDenied'), 'info', 5000); } finally { b.disabled = false; } } }, icon('bell'), t('alertTest')), t('alertTestHint')),
      // (The alerts' list and «Send to Discord or Telegram» — views/webhookRows.ts, loaded with the card.)
      ((slot) => { void import('./webhookRows').then((m) => m.notificationRows()).then((el) => slot.replaceWith(el)); return slot; })(h('div', { class: 'hook-slot' })));
    const sounds = card('sounds', t('soundsSection'),
      toggle(t('soundsOn'), SP.on, (v) => { setSp({ on: v }); rerender(); }),
      ...(SP.on ? [
        row(t('soundComplete'), h('span', { class: 'row-actions' }, pickButton(t('soundComplete'), soundNames, SP.complete, (v) => { setSp({ complete: v }); playIt('complete', v); rerender(); }, t('close')), iconButton('play', t('soundPreview'), () => playIt('complete', getSettings().sounds?.complete ?? 'classic')))),
        toggle(t('soundFailed'), SP.failed, (v) => { setSp({ failed: v }); if (v) playIt('failed'); }),
        toggle(t('soundAllDone'), SP.allDone, (v) => { setSp({ allDone: v }); if (v) playIt('queue'); }),
        row(t('soundVolume'), vol)] : []),
      toggle(t('doneCardSetting'), SP.card, (v) => setSp({ card: v }), t('doneCardHint')));
    // The antivirus check after a download (Prism's): on a computer.
    const AV = { on: false, kind: 'auto' as const, command: '', args: '{file}', extensions: '', ...(s.av ?? {}) } as NonNullable<typeof s.av>;
    const setAv = (o: Partial<typeof AV>) => updateSettings({ av: { ...AV, ...o } });
    const avBox = nativePlatform() === 'desktop' ? card('antivirus', t('avSection'), h('p', { class: 'hint' }, t('avHint')),
      toggle(t('avOn'), AV.on, (v) => { setAv({ on: v, extensions: AV.extensions || 'exe msi zip rar 7z apk dmg pkg deb rpm appimage bat cmd ps1 jar iso' }); rerender(); }),
      ...(AV.on ? [row(t('avScanner'), pickButton(t('avScanner'), [['auto', t('avAuto')], ['defender', 'Microsoft Defender'], ['clamav', 'ClamAV'], ['custom', t('avCustom')]], AV.kind, (v) => { setAv({ kind: v as 'auto' }); rerender(); }, t('close'))),
        ...(AV.kind === 'custom' ? [row(t('avCommand'), h('input', { type: 'text', dir: 'ltr', value: AV.command, placeholder: '/usr/bin/clamdscan', onchange: (e: Event) => setAv({ command: (e.target as HTMLInputElement).value }) })), row(t('avArgs'), h('input', { type: 'text', dir: 'ltr', value: AV.args, placeholder: '--no-summary {file}', onchange: (e: Event) => setAv({ args: (e.target as HTMLInputElement).value }) }), t('avArgsHint'))] : []),
        row(t('avExtensions'), h('input', { type: 'text', dir: 'ltr', value: AV.extensions, onchange: (e: Event) => setAv({ extensions: (e.target as HTMLInputElement).value }) }), t('avExtensionsHint'))] : [])) : null;
    // AI models from Hugging Face (Prism's): the server or a mirror, the access token, the folder.
    const HFP = { endpoint: 'https://huggingface.co', token: '', folder: '', ...(s.hf ?? {}) };
    const setHf = (o: Partial<typeof HFP>) => updateSettings({ hf: { ...HFP, ...o } });
    const models = card('models', t('hfTitle'), h('p', { class: 'hint' }, t('hfHint')),
      row(t('hfServer'), pickButton(t('hfServer'), [['https://huggingface.co', 'huggingface.co'], ['https://hf-mirror.com', 'hf-mirror.com']], HFP.endpoint, (v) => { setHf({ endpoint: v }); rerender(); }, t('close'))),
      row(t('hfToken'), h('input', { type: 'password', dir: 'ltr', value: HFP.token, placeholder: 'hf_…', autocomplete: 'off', onchange: (e: Event) => setHf({ token: (e.target as HTMLInputElement).value.trim() }) }), t('hfTokenHint')),
      row(t('hfFolder'), h('input', { type: 'text', dir: 'ltr', value: HFP.folder, placeholder: t('hfFolderDefault'), onchange: (e: Event) => setHf({ folder: (e.target as HTMLInputElement).value.trim() }) }), t('hfFolderHint')),
      h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('./models').then((m) => m.modelsSheet()) }, icon('search'), t('hfBrowse'))));
    // Storage: the packs (Python, ffmpeg) fetched for add-ons, with their sizes, removable.
    const packsBox = h('div'); void import('../packs').then((m) => { const c = m.packsCard(); if (c) packsBox.replaceChildren(c); });
    // another app's storage view: what the downloads take, by kind, and what is left on the disk.
    const usage = h('div', { class: 'usage' }, h('div', { class: 'spinner small' }));
    void (async () => {
      const ts = await getEngine().list().catch(() => []); const { categoryOf, categoryName } = await import('../downloads/categories'); const { displayName } = await import('../engine');
      const by = new Map<string, { label: string; size: number; n: number }>(); let total = 0;
      for (const x of ts) { const size = x.state === 'done' || x.state === 'seeding' ? x.total || x.done : x.done; if (!size) continue; const c = categoryOf(displayName(x), x.kind); const k = c.id; const e = by.get(k) ?? { label: categoryName(c), size: 0, n: 0 }; e.size += size; e.n++; by.set(k, e); total += size; }
      const free = await import('../archives').then((m) => m.freeSpaceAt(getSettings().downloadDir || '')).catch(() => -1);
      const rows = [...by.values()].sort((a, b) => b.size - a.size);
      usage.replaceChildren(h('div', { class: 'usage-bar' }, ...rows.map((r, i) => h('i', { style: { width: `${total ? (r.size / Math.max(total, total + Math.max(0, free))) * 100 : 0}%`, '--c': `var(--cat-${i % 6})` }, title: r.label }))),
        ...rows.map((r, i) => h('div', { class: 'usage-row' }, h('span', { class: 'dot', style: { '--c': `var(--cat-${i % 6})` } }), h('span', { class: 'grow' }, r.label, h('small', { class: 'src' }, ` · ${localDigits(r.n)}`)), h('b', null, formatBytes(r.size)))),
        h('div', { class: 'usage-row total' }, h('span', { class: 'grow' }, t('usageDownloads')), h('b', null, formatBytes(total))), free >= 0 ? h('div', { class: 'usage-row' }, h('span', { class: 'grow' }, t('usageFree')), h('b', null, formatBytes(free))) : h('span'));
    })();
    // Posters: the small copies of the cards' pictures kept on the device (ui/posterCache.ts), their size, a clear.
    const posterBox = h('div', { class: 'poster-cache' }); if (plat === 'android' || plat === 'desktop') void import('../ui/posterCache').then(async (P) => {
      const size = await P.posterCacheSize();
      posterBox.replaceChildren(toggle(t('posterCacheRow'), P.posterCacheOn(), (v) => P.setPosterCache(v), t('posterCacheHint')),
        h('div', { class: 'row' }, h('span', { class: 'grow' }, t('posterCacheClear'), h('small', { class: 'src' }, t('seekPreviewCacheSize', { size: formatBytes(size.bytes) }))),
          h('button', { type: 'button', class: 'btn tonal small kt-poster-clear', disabled: !size.files, onclick: async () => { await P.clearPosterCache().catch(() => undefined); toast(t('posterCacheCleared')); rerender(); } }, t('seekPreviewCacheBtn'))));
    });
    // (The caches, the app's data and, on a computer, its temporary files — on the web too: ./storageCaches.)
    const cachesBox = h('div'); void import('./storageCaches').then((m) => cachesBox.replaceChildren(m.cacheSection())).catch(() => undefined);
    const storage = plat === 'android' || plat === 'desktop' ? card('storage', t('storageSection'), h('h4', null, t('usageTitle')), usage, h('h4', null, t('usagePacks')), packsBox, h('h4', null, t('posterCacheTitle')), posterBox, cachesBox) : card('storage', t('storageSection'), cachesBox);
    // Translate on screen (the add-on, Android): its own page.
    const screen = (plat === 'android' || plat === 'desktop') && s.addons.includes('screen') ? card('screen', t('scrTitle'), h('p', { class: 'hint' }, t('scrCardHint')), h('a', { class: 'btn filled', href: '#/screen' }, icon('translate'), t('scrOpenPage'))) : null;
    // Device battery (0.21): the computer's page (views/battery.ts); on Android its own, smaller one — the paired
    // Bluetooth devices (0.21 P2, views/batphone.ts) —, said in the phone's words.
    const battery = plat === 'desktop' || plat === 'android' ? card('battery', t('batTitle'), h('p', { class: 'hint' }, t(plat === 'android' ? 'bphCardHint' : 'batCardHint')), h('a', { class: 'btn filled', href: '#/battery' }, icon('gauge'), t('batOpenPage'))) : null;
    // Advanced (phones that carry the Rust core): the download engine — views/engineSettings.ts.
    const advanced = advancedCard(rerender);
    // Profiles, continue watching and collections (each profile's own; the phone switches profile here).
    const library = (() => {
      const cw = cwPrefs(); const setC = (p: Parameters<typeof setCw>[0]) => { setCw(p); rerender(); };
      return card('library', t('libSettings'), ...profileRows(),
        toggle(t('cwSetting'), cw.on, (v) => setC({ on: v }), t('cwSettingHint')),
        ...(cw.on ? [row(t('cwMin'), pickButton(t('cwMin'), CW_MIN_CHOICES.map((n) => [String(n), `${localDigits(n)}%`] as [string, string]), String(cw.minPct), (v) => setC({ minPct: Number(v) }), t('close')), t('cwMinHint', { n: localDigits(getPrefs().watchedAt || 90) })),
          toggle(t('cwNextUp'), cw.nextUp, (v) => setC({ nextUp: v }), t('cwNextUpHint')),
          ...homeTileRows({ toggle, row }, rerender),
          row(t('cwFrames'), h('div', { class: 'cw-frames' }, pickButton(t('cwFrames'), FRAME_DAYS.map((n) => [String(n), n ? countDays(n) : t('cwFramesOff')] as [string, string]), String(frameDays()), (v) => { setFrameDays(Number(v)); rerender(); }, t('close')),
            frameDays() ? h('button', { type: 'button', class: 'btn tonal small cw-frames-clear', onclick: () => void clearFrames().then(() => toast(t('cwFramesCleared'))).catch(() => undefined) }, icon('trash'), t('cwFramesClear')) : null), t('cwFramesHint')),
          ...(Object.keys(cw.removed).length ? [row(t('cwRemovedN', { n: localDigits(Object.keys(cw.removed).length) }), h('button', { type: 'button', class: 'btn tonal small cw-restore', onclick: () => { const was = cwPrefs(); setC({ removed: {} }); offerUndo(t('cwRestored'), () => { setCw(was); rerender(); }); } }, icon('undo'), t('cwRestore')))] : [])] : []),
        row(t('colTitle'), h('button', { type: 'button', class: 'btn tonal small col-manage-btn', onclick: () => collectionsSheet(rerender) }, icon('bookmark'), t('colManage')), t('colSettingHint')));
    })();
    // (keys-android: a keyboard, a TV box's remote or a controller drives the phone's player too — its keys changed here.)
    const shortcuts = nativePlatform() === 'desktop' || nativePlatform() === 'android' ? card('shortcuts', t('scSettings'), shortcutRows({ phone: nativePlatform() === 'android' })) : null;
    // (The phone remote and the devices paired to send a video to — src/remote/settingsCard.ts, loaded with the card.)
    const lan = (window.kurokawaTools as { lanFind?: unknown } | undefined)?.lanFind || (nativePlatform() === 'android' && !!(ktPlugin() as { lanFind?: unknown } | null)?.lanFind) ? (() => { const slot = h('div', { class: 'lan-slot' }); void import('../remote/settingsCard').then((m) => slot.replaceChildren(m.lanBlock())); return card('lan', t('lanCard'), slot); })() : null;
    // (A game controller and TV mode: views/controllers.ts — every device, a phone with a Bluetooth pad and a television too.)
    // (The app's own browser: what it may do at each site, its ad list, its history — views/browserCard.ts, loaded with the card;
    // a shell that keeps none of it has no card, and then no line of it in the list of sections.)
    const browser = canBrowse() ? (() => { const slot = h('div', { class: 'bw-slot' }); const c = card('browser', t('browserCard'), h('p', { class: 'hint' }, t('browserCardHint')), slot); void import('./browserCard').then((m) => m.browserBlock(slot)).then(() => { if (!c.parentNode && root.isConnected) decorate(); }); return c; })() : null;
    const controllers = card('controllers', t('padTitle'), ...controllerRows(rerender));
    return [general, shortcuts, anilist, sync, episodes, streaming, library, appearance, notifications, downloads, connection, browser, sounds, player, playerPrefs, controllers, screen, battery, lan, subLangs, video, models, archives, avBox, privacy, aria2, addons, anime, manga, tvCard, winCard, storage, backup, otherApps, updates, advanced, about].filter(Boolean) as HTMLElement[];
  };
  rerender();
  // (Back: a search typed is let go first; on a phone, then up a level — a page to its band, a band to the list.)
  const unBack = onBack(() => { if (!root.isConnected) return false; if (search.value) { search.value = ''; applySearch(); return true; } return false; }, 'search', 'settings');
  const unUp = pushLayer({ kind: 'subpage', name: 'settings-page', back: up, on: () => root.isConnected && !wide() && level !== 'home' });
  // (An address set from outside between the Player's pages — #/settings/player/<sub> — is the same route to the app,
  // so the view is not built again: the page it names shown here, as a tap on the rail does.)
  const onHash = () => { const m = /^#\/settings\/player\/([a-z]+)/.exec(location.hash); if (root.isConnected && m && pgroups && (PLAYER_SUBS as readonly string[]).includes(m[1]) && `player/${m[1]}` !== pcSec) showSec(`player/${m[1]}`); };
  window.addEventListener('hashchange', onHash);
  // (A phone unfolded or folded again: the rail drawn for the room there is now.)
  const onRoom = () => { if (root.isConnected) decorate(); }; twoPanes.addEventListener('change', onRoom);
  const was = root.dispose; root.dispose = () => { twoPanes.removeEventListener('change', onRoom); unBack(); unUp(); releaseGalleryLive(root); window.removeEventListener('hashchange', onHash); was?.(); };
  // (A link to a place inside a page: shown, scrolled to.)
  if (section) setTimeout(() => { const at = body.querySelector<HTMLElement>(`#${CSS.escape(section)}`); const sub = at?.closest<HTMLElement>('.set-sub'); if (sub?.dataset.sub) (sub.closest('.set-subs') as (HTMLElement & { __open?: (id: string) => void }) | null)?.__open?.(sub.dataset.sub); at?.scrollIntoView({ block: 'start' }); }, 50);
  void s; void navigate; void localDigits; void formatBytes; void openSheet; void countAddons;
  return root;
}

/** The reader on this device: open it when installed (Android: its package; desktop: not known), else fetch
 *  its release — the APK installed from here with its progress, the installer run on Windows. */
async function drawOtherApp(box: HTMLElement): Promise<void> {
  const plat = nativePlatform();
  const p = ktPlugin() as (ReturnType<typeof ktPlugin> & { isInstalled?(o: { pkg: string }): Promise<{ installed: boolean }>; launch?(o: { pkg: string }): Promise<void> }) | null;
  const pkg = 'app.kurokawa.reader';
  const has = p?.isInstalled ? (await p.isInstalled({ pkg }).catch(() => ({ installed: false }))).installed : false;
  if (has) { box.replaceChildren(h('button', { type: 'button', class: 'btn tonal small', onclick: () => void p!.launch?.({ pkg }) }, icon('external'), t('appInstalled'))); return; }
  const get = h('button', { type: 'button', class: 'btn primary small' }, icon('download'), plat === 'android' ? t('appDownloadApk') : t('appGet')) as HTMLButtonElement;
  get.addEventListener('click', async () => {
    get.disabled = true;
    try {
      const rel = await latestRelease('v'); if (!rel) throw new Error('no release');
      const asset = await suitableAsset(rel);
      if (!asset || plat === 'web' || plat === 'ios') { await openExternal(rel.url); return; }
      const sh = openSheet(`${t('appReader')} ${rel.version}`, t('close'));
      const bar = h('div', { class: 'task-bar' }, h('i')); const status = h('p', { class: 'src' }, formatBytes(asset.size));
      sh.body.append(h('p', { class: 'src', dir: 'ltr' }, asset.name), bar, status);
      const r = await fetchAndInstall(asset, (pr) => { (bar.firstChild as HTMLElement).style.width = `${pr.pct}%`; status.textContent = `${t('downloading', { p: localDigits(pr.pct) })} · ${formatBytes(pr.got)} / ${formatBytes(pr.total)}${pr.speed ? ` · ${t('perSecond', { n: formatBytes(pr.speed) })}` : ''}`; });
      toast(r === 'installing' ? t('installStarted') : t('openReleasePage')); sh.close();
    } catch (e) { toast(t('installFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); }
    finally { get.disabled = false; }
  });
  box.replaceChildren(get, h('button', { type: 'button', class: 'btn text small', onclick: () => void openExternal(`https://github.com/${REPO}/releases`) }, icon('external'), t('appOpenReleases')));
}

/** The settings of installed add-ons that have any: a field per declared setting, saved as typed. */
export function addonSettingsSheet(list: AddonEntry[], lang: string, opts: { note?: Node; done?: () => void; title?: string } = {}): ReturnType<typeof openSheet> {
  const sh = openSheet(opts.title ?? t('addonSettings'), t('close'));
  if (opts.note) sh.body.append(opts.note);
  if (opts.done) sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); opts.done!(); } }, icon('search'), t('searchAgain')));
  // (The subtitle sources' settings: «Find subtitles automatically» first — one of the places it is looked for.)
  if (list.some((a) => a.kind === 'subtitles' || a.kind === 'subtitle-source')) sh.body.append(h('label', { class: 'row switch-row sub-auto-on' }, h('span', { class: 'grow' }, t('subAutoOn'), h('small', { class: 'src' }, t('subAutoMenuHint'))), h('input', { type: 'checkbox', role: 'switch', checked: !!getPrefs().autoSubs, onchange: (e: Event) => updatePrefs({ autoSubs: (e.target as HTMLInputElement).checked }) })));
  addonFields(sh.body, list, lang);
  const head = opts.title ? sh.body.querySelector('h4') : null; if (head?.textContent === opts.title) head!.remove();   // (its name is the page's title)
  return sh;
}
/** The options of add-ons (each under its name), saved as they change — in a sheet, or on an add-on's tab. */
export function addonFields(into: HTMLElement, list: AddonEntry[], lang: string): void {
  const sh = { body: into };
  for (const a of list) {
    const cur = addonSettings(a);
    sh.body.append(h('h4', { dir: 'auto' }, nameOf(a, lang)));
    for (const f of a.settings ?? []) {
      const label = f.labels?.[lang] ?? f.label;
      const save = (v: string | number | boolean) => setAddonSettings(a.id, { ...addonSettings(a), [f.id]: v });
      if (f.type === 'toggle') sh.body.append(h('label', { class: 'switch-row' }, h('span', { class: 'grow' }, label), h('input', { type: 'checkbox', role: 'switch', checked: !!cur[f.id], onchange: (e: Event) => save((e.target as HTMLInputElement).checked) })));
      else if (f.type === 'select') sh.body.append(h('label', { class: 'field' }, h('span', null, label), h('select', { onchange: (e: Event) => save((e.target as HTMLSelectElement).value) }, ...(f.options ?? []).map((o) => h('option', { value: o, selected: String(cur[f.id] ?? '') === o }, o || '—')))));
      else sh.body.append(h('label', { class: 'field' }, h('span', null, label), h('input', { type: f.type === 'number' ? 'number' : f.type === 'password' ? 'password' : 'text', value: String(cur[f.id] ?? ''), autocomplete: 'off', spellcheck: 'false', onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; save(f.type === 'number' ? Number(v) : v); } })));
    }
  }
}

/** The Player add-on's subtitle fonts (PL1): the default subtitle font (Bahij Nassim, Uthman while it is absent, unless another is chosen),
 *  the reader's font folder — a computer's path, or a phone's folder chosen with the system picker and kept —, with
 *  how many fonts it holds, Rescan, Change, Forget and the list of them; a computer's installed fonts; font files
 *  added to the app one by one. */
function fontRows(desktop: boolean): HTMLElement[] {
  const D = import('../player/fontDir'); const F = import('../player/fonts');
  /* ---- the folder ---- */
  const folderBox = h('div', { class: 'kt-fontdir' });
  const file = h('input', { type: 'file', multiple: true, accept: '.ttf,.otf,.ttc,.otc,.woff,.woff2', hidden: true, onchange: async (e: Event) => { const fs = Array.from((e.target as HTMLInputElement).files ?? []); if (!fs.length) return; const f = await F; await f.toastAddReport(await f.addFontsReport(fs)); void drawFolder(); } }) as HTMLInputElement;
  let progress: HTMLElement | null = null; let note = '';
  const onEach = (d: number, tot: number, phase: 'copy' | 'names') => { if (progress) progress.textContent = t(phase === 'copy' ? 'fontsCopying' : 'fontsScanning', { done: localDigits(d), total: localDigits(tot) }); };
  const run = async (fn: () => Promise<import('../player/fontDir').ScanInfo | null>) => {
    const dir = await D; progress = h('small', { class: 'src', role: 'status' }, '…');
    folderBox.replaceChildren(h('div', { class: 'row' }, progress, h('button', { type: 'button', class: 'btn text small', onclick: () => dir.cancelScan() }, t('cancel'))));
    note = '';
    try { const r = await fn(); if (r) { const bits: string[] = []; if (r.archives) bits.push(t('fontsArchives', { n: localDigits(r.archives) })); if (r.dropped) bits.push(t('fontsDropped', { n: localDigits(r.dropped), mb: localDigits(dir.capMb()) })); note = bits.join(' '); } }
    catch { /* the state says it */ } finally { progress = null; void drawFolder(); }
  };
  const foundSheet = async () => {
    const ix = (await (await F).folderIndex().catch(() => null)) ?? []; const sh = openSheet(t('fontsList'), t('close')); sh.el.classList.add('p12-solid');
    const q = h('input', { type: 'search', class: 'search-input small', dir: 'auto', placeholder: t('fontsSearch'), 'aria-label': t('fontsSearch') }) as HTMLInputElement; const list = h('div', { class: 'dest-list kt-fontlist' });
    const fams = [...new Map(ix.map((x) => [x.families[0] ?? '', x])).values()].filter((x) => x.families[0]).sort((a, b) => a.families[0].localeCompare(b.families[0]));
    const draw = () => { const k = q.value.trim().toLowerCase(); const shown = fams.filter((x) => !k || x.families.some((n) => n.toLowerCase().includes(k))).slice(0, 400);
      list.replaceChildren(...(shown.length ? shown.map((x) => h('div', { class: 'dest-row' }, icon('type'), h('span', { class: 'grow' }, h('span', { dir: 'auto' }, x.families[0]), h('small', { class: 'src', dir: 'ltr' }, ` ${x.path.split(/[\\/]/).pop()} · ${formatBytes(x.size)}`)))) : [h('p', { class: 'empty small' }, t('fontsNoneFound'))])); };
    q.addEventListener('input', draw); draw(); sh.body.append(q, list);
  };
  const drawFolder = async () => {
    const dir = await D; const f = await F; const st = dir.folderState(); const label = dir.folderLabel(); const ix = (await f.folderIndex().catch(() => null)) ?? [];
    const btn = (ic: string, text: string, fn: () => void) => h('button', { type: 'button', class: 'btn tonal small', onclick: fn }, icon(ic), text);
    const rows: HTMLElement[] = [];
    // (PERF1: one tidy grid of equal-width tonal buttons, two columns — the folder's actions, then «Add font files…»
    // and «App fonts» —, and «Forget» as a text button on its own line at the end.)
    const more = [btn('plus', t('fontsAddFiles'), () => file.click()), btn('list', t('fontsManage'), () => void manage())];
    const grid = (...b: HTMLElement[]) => h('div', { class: 'kt-fontdir-grid' }, ...b);
    if (st === 'none') rows.push(grid(btn('folder', t('fontsChoose'), () => void run(() => dir.chooseFolder(onEach))), ...more));
    else {
      // (PLY2: never silent — «Fonts found: N» with the folder's name, the families, and when none the precise reason;
      // «Scan again» and «Copy details» always there.)
      const info = dir.lastScan(); const n = st === 'noAccess' ? 0 : ix.length; const skippedN = Object.values(info?.skipped ?? {}).reduce((a, b) => a + b, 0);
      const why = n ? '' : st === 'noAccess' || info?.state === 'noAccess' ? t('fontsWhyUnreadable') : skippedN ? t('fontsWhySkipped', { n: localDigits(skippedN) }) : t('fontsWhyEmpty');
      rows.push(h('div', { class: 'row kt-fontdir-now' }, h('span', { class: 'grow' }, h('bdi', { dir: 'auto', class: 'kt-fontdir-path' }, label), h('small', { class: 'src kt-fontdir-count', style: { display: 'block' } }, t('fontsFound', { n: localDigits(n) })), why ? h('small', { class: 'hint kt-fontdir-why', role: 'status', style: { display: 'block' } }, why) : null)));
      if (n) {
        const fams = [...new Set(ix.map((x) => x.families[0]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
        const chips = fams.slice(0, 300).map((f, i) => h('span', { class: 'chip small kt-fontdir-fam', dir: 'auto', hidden: i >= 3 }, f));
        const box = h('div', { class: 'kt-fontdir-fams' }, ...chips);
        if (fams.length > 3) { let open = false; const more2 = h('button', { type: 'button', class: 'btn text small', 'data-act': 'fams-more', onclick: () => { open = !open; chips.forEach((c, i) => { c.hidden = !open && i >= 3; }); more2.textContent = open ? t('fontsShowLess') : t('fontsShowAll', { n: localDigits(fams.length) }); } }, t('fontsShowAll', { n: localDigits(fams.length) })); box.append(more2); }
        rows.push(box);
      }
      if (note) rows.push(h('p', { class: 'hint' }, note));
      const copy = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'copy-details', onclick: () => { void dir.fontDetails(label).then((text) => navigator.clipboard.writeText(text)).then(() => toast(t('copied')), (e) => toast(String((e as Error)?.message ?? e), 'error')); } }, icon('copy'), t('fontsCopyDetails'));
      const rescan = btn('refresh', t('fontsRescan'), () => void run(() => dir.scanFolder(onEach)));
      rows.push(grid(...(st === 'noAccess' ? [btn('folder', t('fontsChooseAgain'), () => void run(() => dir.chooseFolder(onEach))), rescan, copy] : [rescan, btn('folder', t('fontsChange'), () => void run(() => dir.chooseFolder(onEach))), btn('list', t('fontsList'), () => void foundSheet()), copy]), ...more));
      rows.push(h('div', { class: 'kt-fontdir-forget' }, h('button', { type: 'button', class: 'btn text small', 'data-act': 'forget', onclick: () => { void dir.forgetFolder().then(drawFolder); } }, icon('close'), t('fontsForget'))));
    }
    if (!desktop) rows.push(h('small', { class: 'hint' }, t('fontsArchivesHint')));
    folderBox.replaceChildren(...rows);
  };
  void drawFolder();
  /* ---- a computer's installed fonts ---- */
  const sysN = h('small', { class: 'src', style: { display: 'block' } });
  const countSys = async () => { const n = getSettings().playerSystemFonts !== false ? (await (await F).systemFonts().catch(() => [])).length : 0; sysN.textContent = t('fontsComputer', { n: localDigits(n) }); };
  const sys = desktop ? h('label', { class: 'row switch-row' }, h('span', null, t('fontsSystem'), h('small', { class: 'hint', style: { display: 'block' } }, t('fontsSystemHint')), sysN), h('input', { type: 'checkbox', role: 'switch', checked: getSettings().playerSystemFonts !== false, onchange: (e: Event) => { updateSettings({ playerSystemFonts: (e.target as HTMLInputElement).checked }); void countSys(); } })) : null;
  if (desktop) void countSys();
  const manage = async () => {
    const f = await F; const sh = openSheet(t('fontsTitle'), t('close'));
    const draw = async () => { const lib = await f.library(); sh.body.replaceChildren(...(lib.length ? lib.map((x) => h('div', { class: 'dest-row' }, icon('type'), h('span', { class: 'grow' }, h('span', { dir: 'auto' }, x.families[0] ?? x.file), h('small', { class: 'src', dir: 'ltr' }, ` ${x.file} · ${formatBytes(x.size)}`)), iconButton('trash', t('remove'), () => void f.removeFontWithUndo(x, () => { void draw(); })))) : [h('p', { class: 'empty small' }, t('fontsNone'))])); };
    void draw();
  };
  return [
    h('p', { class: 'hint' }, t('fontsHint')),
    ...(sys ? [sys] : []),
    h('div', { class: 'kt-fontdir-group', 'data-row': 'fontdir' }, h('span', { class: 'kt-fontdir-title' }, desktop ? t('fontsDirPc') : t('fontsDirPhone2')), folderBox),
    file,
    // (Online fonts: its group drawn by its own module, loaded with this page — never at the start.)
    (() => { const box = h('div', { class: 'kt-fontdir-group kt-fn-group', 'data-row': 'onlinefonts' }); void import('../player/fontNet/ui').then((m) => m.onlineFontsGroup(box)); return box; })(),
  ];
}


/** Which settings cards belong to which add-on (a card may belong to two: AniList to Anime and to TV & Movies). */
const ADDON_CARDS: Record<string, string[]> = { anime: ['anime', 'anilist', 'sync', 'episodes', 'streaming'], tv: ['tv', 'anilist', 'sync', 'episodes', 'streaming'], manga: ['manga', 'anilist'], player: ['playerprefs', 'player', 'sublangs', 'streaming'], subtitles: ['sublangs'], video: ['video'], archives: ['archives'], screen: ['screen'] };
/** The installed add-ons that have something to set: their cards here, and their (and their sources') options. */
export function addonTabs(addons: string[], index: { addons: AddonEntry[] } | null, cardIds: Set<string>): { id: string; entry?: AddonEntry; cards: string[]; sources: AddonEntry[] }[] {
  const out: { id: string; entry?: AddonEntry; cards: string[]; sources: AddonEntry[] }[] = [];
  const parents = index ? index.addons.filter((a) => !a.parent && addons.includes(a.id)) : addons.map((id) => ({ id } as AddonEntry));
  for (const a of parents) {
    const entry = index?.addons.find((x) => x.id === a.id);
    const cards = (ADDON_CARDS[a.id] ?? []).filter((c) => cardIds.has(c));
    const kids = (entry?.children ?? []).map((id) => index!.addons.find((x) => x.id === id)).filter(Boolean) as AddonEntry[];
    const sources = entry ? [entry, ...kids].filter((x) => x.settings?.length && addons.includes(x.id)) : [];
    if (cards.length || sources.length) out.push({ id: a.id, entry, cards, sources });
  }
  return out;
}

/** The report with mpv's log after it, each line redacted as the events are: a computer's mpv.log (its last 256 KB),
 *  a phone's mpv lines of this run. */
async function reportWithMpv(m: typeof import('../downloads/recorder')): Promise<string> {
  const pcLog = (window as unknown as { kurokawaTools?: { mpvLog?(): Promise<{ text: string }> } }).kurokawaTools?.mpvLog;
  const log = pcLog ? (await pcLog().catch(() => null))?.text ?? '' : (await import('../player/mpv')).mpvLogLines().join('\n');
  const lines = log.split(/\r?\n/).filter((l) => l.trim()).map(m.redact);
  return `${m.report()}\n\n--- mpv.log ---\n${lines.length ? lines.join('\n') : 'No player log yet: mpv has not been started this session.'}`;
}
/** The flight recorder's sheet: the last events, redacted; the report (with mpv's log) copied, saved, or cleared. */
function recorderSheet(m: typeof import('../downloads/recorder')): void {
  const sh = openSheet(t('recorderTitle'), t('close')); const ev = m.events();
  sh.body.append(h('p', { class: 'hint' }, t('recorderHint')), h('pre', { class: 'recorder-log', dir: 'ltr' }, ev.length ? ev.slice(-120).map((e) => `${new Date(e.t).toLocaleTimeString()} ${e.kind} ${e.text}`).join('\n') : t('recorderEmpty')));
  sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { m.clear(); sh.close(); toast(t('done')); } }, t('clockClear')),
    h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('../native').then(async (n) => { const p = await n.saveText('kurokawa-tools-report.txt', await reportWithMpv(m)); if (p) toast(t('recorderSaved')); }) }, icon('download'), t('save')),
    h('button', { type: 'button', class: 'btn tonal', 'data-act': 'diag', title: t('bugRepDiagHint'), onclick: () => void import('./bugReport').then((b) => b.saveDiagnostics()) }, icon('download'), t('bugRepDiag')),
    h('button', { type: 'button', class: 'btn primary', onclick: () => void reportWithMpv(m).then((r) => navigator.clipboard?.writeText(r)).then(() => toast(t('copied'))) }, icon('copy'), t('copy')));
}

/** An add-on's name in the app's language while the add-on index has not come (offline, or still loading) — never
 *  its id. */
function localAddonName(id: string): string {
  const k: Record<string, string> = { anime: 'navAnime', manga: 'navManga', tv: 'navTv', player: 'playerSection', video: 'ruleKindVideo', subtitles: 'navSubs', files: 'filesTitle', fonts: 'navFonts', gif: 'navGif', 'torrent-search': 'torrentSearch' };
  return k[id] ? t(k[id] as 'navAnime') : id;
}

/** «The app's icon»: any picture, cropped — on a computer the window, taskbar and shortcuts show it (and the original
 *  can come back); on Android a home-screen shortcut with it opens the app. Hidden where neither is possible. */
function appIconRow(): HTMLElement | null {
  type Desk = { appIcon?(o?: { set: string | null }): Promise<string | boolean | null> };
  type Plug = { pinIcon?(o: { png: string; label: string }): Promise<{ ok: boolean }> };
  const d = window.kurokawaTools as unknown as Desk | undefined; const p = ktPlugin() as unknown as Plug | null;
  if (!d?.appIcon && !p?.pinIcon) return null;
  const pic = h('img', { class: 'app-icon-now', src: 'icons/icon.svg', alt: '' }) as HTMLImageElement;
  // (Every row on the page shown anew — the settings may have been drawn again since this one was.)
  const show = (u: string | null) => { setBrandIcon(u); showRows(u); };
  const showRows = (u: string | null) => document.querySelectorAll<HTMLElement>('.app-icon-row').forEach((r) => { (r.querySelector('.app-icon-now') as HTMLImageElement).src = u || 'icons/icon.svg'; (r.querySelector('.app-icon-reset') as HTMLElement).hidden = !u; });
  const reset = h('button', { type: 'button', class: 'btn text small app-icon-reset', hidden: true, onclick: async () => { if (d?.appIcon) await d.appIcon({ set: null }); show(null); toast(t('myIconSet')); } }, t('myIconReset'));
  // (The app's own record — an icon chosen before the app kept one — brought into the page's logos too.)
  if (d?.appIcon) void d.appIcon().then((u) => { if (typeof u === 'string' && u) { pic.src = u; reset.hidden = false; if (u !== brandIcon()) setBrandIcon(u); } }).catch(() => undefined);
  else { const u = brandIcon(); if (u) { pic.src = u; reset.hidden = false; } }
  const choose = async () => {
    const { pickIconImage } = await import('../ui/iconCrop'); const u = await pickIconImage(); if (!u) return;
    try {
      if (d?.appIcon) { await d.appIcon({ set: u }); show(u); toast(t('myIconSet')); }
      else { const r = await p!.pinIcon!({ png: u, label: t('appName') }); toast(r?.ok ? t('myIconPinned') : t('taskFailed', { error: '' }), r?.ok ? 'info' : 'error', 5000); if (r?.ok) show(u); }
    } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  };
  return h('div', { class: 'row app-icon-row' }, pic, h('div', { class: 'grow' }, h('span', null, t('myIconTitle')), h('small', { class: 'hint' }, d?.appIcon ? t('myIconHintPc') : t('myIconHintAndroid'))), reset, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void choose() }, icon('images'), t('myIconChoose')));
}
