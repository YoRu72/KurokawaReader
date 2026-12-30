import { searchFormOf } from '../formats/types';
import { brandIcon, setBrandIcon } from '../ui/brandIcon';
import { h, icon, iconButton, toast, clear, openSheet, pickButton, confirmSheet } from '../ui/dom';
import { isPc, uiSize, setUiSize, UI_SIZES } from '../ui/pcshell';
import { vocab, vocabSheet, onVocabChange } from '../ui/vocab';
import { t, formatBytes, getLangPref, setLangPref, getDirPref, setDirPref, type LangPref, type DirPref, LANGS, systemLang, relabel, localDigits, getLang, countBooks, countChapters, countNovels, countHours, formatPercent, listSep } from '../i18n';
import { navigate, back } from '../router';
import { onBack } from '../ui/backstack';
import { db } from '../db';
import { renderOptions } from '../ui/options';
import { colorField } from '../ui/colorpicker';
import { getSettings, updateSettings, applyOrientation, isDefault, resetSetting, type VisualSettings, type UiMode, type Accent, type Orientation } from '../settings';
import { fontsSync, listFonts, listSystemFonts, canListSystemFonts, addFontFromFile, addFontFromUrl } from '../fonts';
import { renderUpdateCard, APP_VERSION } from '../updates';
import { canSetAppName, setAppName, appIconWay, appIconNow, setAppIcon, appIconHint } from '../native';
import { decksCard } from '../ui/decks';
import { fits, only } from '../platform';
import { titleBarWaits as winBarWaits } from '../ui/winbar';
import { SHORTCUTS, bindingFor, setBinding, resetBindings, comboOf } from '../shortcuts';
import { offerOptionsUndo, stepCount, onApplied } from '../ui/optionsundo';
import { pairField, licencesSheet } from '../readertheme/field';

declare global { interface Window { __krInstallPrompt?: { prompt(): Promise<void> } } }

/** A search typed, kept while the page is drawn anew in the same language (digits, units or direction chosen in what it found). */
let typed: { q: string; lang: string; open: Set<string> | null } | null = null;

export function settingsView(): HTMLElement {
  const body = h('div', { class: 'settings-body' });
  const root = h('div', { class: 'view settings-view' },
    h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/')), h('div', { class: 'title' }, t('settings'))),
    body);
  const s = getSettings();
  // (What the page listens to, let go as it is left: waiting for the next event instead kept the whole page until one came.)
  let left = false; const offs: (() => void)[] = []; const whileHere = (off: () => void): void => { if (left) off(); else offs.push(off); };

  // Language & direction
  const langs: [LangPref, string][] = [['system', `${t('langSystem')} · ${LANGS.find(([c]) => c === systemLang())?.[1] ?? 'English'}`], ...LANGS];
  const dirs: [DirPref, string][] = [['auto', t('dirAuto')], ['ltr', t('dirLtr')], ['rtl', t('dirRtl')]];
  body.append(h('section', { class: 'card' }, h('h3', null, t('language')),
    // A list rather than a row of buttons: it grows as interface languages are added.
    pickButton<LangPref>(t('language'), langs.map(([id, label]): [LangPref, string] => [id, label]), getLangPref(), (id) => { setLangPref(id); }, t('close')),
    ...(canSetAppName() ? [h('div', { class: 'field' }, resettable(t('appNameOnDevice'), 'appName', () => { void setAppName('auto'); renderAppearance(); }), pickButton<VisualSettings['appName']>(t('appNameOnDevice'), [['auto', t('appNameAuto')], ['en', 'KurokawaReader'], ['ar', 'قارئ كروكاوا'], ['ja', '黒川リーダー'], ['zh', '黑川阅读器'], ['ko', '쿠로카와 리더']], getSettings().appName, (v) => { updateSettings({ appName: v }); void setAppName(v); toast(t('appNameChanged')); }, t('close')), h('span', { class: 'hint' }, t('appNameHint')))] : []),
    h('div', { class: 'field' }, h('span', { class: 'label' }, t('direction')), h('div', { class: 'segmented' }, ...dirs.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(getDirPref() === id), onclick: () => { setDirPref(id); } }, label)))),
    ...(getLang() === 'ar' ? [
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('digitsPref')), h('div', { class: 'segmented' }, ...([['auto', t('digitsAuto')], ['western', '123'], ['eastern', '١٢٣']] as ['auto' | 'western' | 'eastern', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(getSettings().arDigits === id), onclick: () => { updateSettings({ arDigits: id }); relabel(); } }, label)))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('sizeUnitsPref')), h('div', { class: 'segmented' }, ...([['latin', 'KB · MB · GB'], ['arabic', 'كيلوبايت · ميغابايت']] as ['latin' | 'arabic', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(getSettings().sizeUnits === id), onclick: () => { updateSettings({ sizeUnits: id }); relabel(); } }, label)))),
    ] : [])));

  // Appearance: interface mode, accent, orientation
  const appearance = h('section', { class: 'card' });
  const renderAppearance = () => {
    clear(appearance);
    const cur = getSettings();
    const modes: [UiMode, string][] = [['system', t('uiSystem')], ['light', t('uiLight')], ['dark', t('uiDark')], ['page', t('uiPage')]];
    const accents: [Accent, string, string][] = [['graphite', t('accentGraphite'), '#c9ccd2'], ['aqua', t('accentAqua'), '#8fd0f0'], ['teal', t('accentTeal'), '#86d6cf'], ['gold', t('accentGold'), '#ebc47e'], ['coral', t('accentCoral'), '#ffb59f'], ['rose', t('accentRose'), '#f3b3c6'], ['mint', t('accentMint'), '#a6d3c4'], ['violet', t('accentViolet'), '#cdbdff'], ['olive', t('accentOlive'), '#c3cf9a'], ['sand', t('accentSand'), '#e3c9a3'], ['mono', t('accentMono'), '#e2e2e2'], ['custom', t('accentCustom'), cur.accentCustom]];
    const orients: [Orientation, string][] = [['auto', t('orientationAuto')], ['portrait', t('orientationPortrait')], ['landscape', t('orientationLandscape')]];
    // (On a computer: the interface's size — everything but an open book. The desktop app's window zooms; a web page
    // has no way to, so it is not offered there.)
    const sizeField = isPc() && fits('desktopApp') ? h('div', { class: 'field' }, h('label', null, t('uiSize')), h('div', { class: 'segmented' }, ...UI_SIZES.map((v) => h('button', { type: 'button', 'aria-pressed': String(Math.abs(uiSize() - v) < 0.01), onclick: () => { setUiSize(v); renderAppearance(); } }, formatPercent(Math.round(v * 100))))), h('p', { class: 'hint' }, t('uiSizeHint'))) : null;
    // (The window's title bar: offered where the shell draws it itself — src/platform.ts's `windowBar`, the Tauri
    // shell —; the app's own (default) or the system's frame, made at once on Windows and Linux, on a Mac at the next
    // start; the app's own transparent or not, its name shown or not. ui/winbar.ts.)
    const barSwitch = (label: string, on: boolean, set: (v: boolean) => void, cls: string, hint?: string): HTMLElement => {
      const c = h('input', { type: 'checkbox', class: cls, onchange: () => set(c.checked) }) as HTMLInputElement; c.checked = on;
      return h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, label, hint ? h('small', { class: 'src', style: { display: 'block' } }, hint) : null), h('span', { class: 'switch' }, c, h('i')));
    };
    const waits = (): boolean => document.documentElement.classList.contains('wb-mac') || /Mac/.test(navigator.platform) || winBarWaits();
    const titleBarFields: HTMLElement[] = only('windowBar',
      h('div', { class: 'field title-bar-field' }, resettable(t('titleBar'), 'titleBarKind', () => renderAppearance()),
        h('div', { class: 'segmented' }, ...([['own', t('titleBarOwn')], ['system', t('titleBarSystem')]] as ['own' | 'system', string][]).map(([id, label]) => h('button', { type: 'button', 'data-tb-kind': id, 'aria-pressed': String(cur.titleBarKind === id), onclick: () => { updateSettings({ titleBarKind: id }); renderAppearance(); } }, label))),
        h('p', { class: 'hint' }, t('titleBarHint') + (waits() ? ` ${t('titleBarNextStart')}` : ''))),
      ...(cur.titleBarKind !== 'system' ? [
        barSwitch(t('titleBarClear'), cur.titleBarClear, (v) => { updateSettings({ titleBarClear: v }); renderAppearance(); }, 'wb-clear-switch', t('titleBarClearHint')),
        ...(cur.titleBarClear ? [] : [barSwitch(t('titleBarName'), cur.titleBarName, (v) => updateSettings({ titleBarName: v }), 'wb-name-switch')]),
      ] : []));
    // (The interface's style — Classic or frosted glass — first: the largest choice of the section. src/readertheme/field.ts.)
    const parts: (HTMLElement | null)[] = [h('h3', null, t('appearance')), pairField(renderAppearance), appIconField(), sizeField, ...titleBarFields,
      h('div', { class: 'field' }, resettable(t('uiMode'), 'uiMode', () => { renderAppearance(); void applyOrientation(); }), h('div', { class: 'segmented' }, ...modes.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.uiMode === id), onclick: () => { updateSettings({ uiMode: id }); renderAppearance(); } }, label)))),
      // (The dark surfaces' tone is Classic's; a glass style brings its own.)
      document.documentElement.dataset.ui !== 'light' && cur.uiStyle === 'classic' ? h('div', { class: 'field' }, resettable(t('darkTone'), 'darkTone', () => { renderAppearance(); }), h('div', { class: 'segmented' }, ...([['dim', t('darkDim')], ['grey', t('darkGrey')], ['black', t('darkBlack')]] as ['dim' | 'grey' | 'black', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.darkTone === id), onclick: () => { updateSettings({ darkTone: id }); renderAppearance(); } }, label)))) : null,
      h('div', { class: 'field' }, resettable(t('accent'), 'accent', () => { renderAppearance(); void applyOrientation(); }), h('div', { class: 'theme-swatches' }, ...accents.map(([id, label, color]) => h('button', { type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(cur.accent === id), style: { background: color, color: '#111' }, onclick: () => { updateSettings({ accent: id }); renderAppearance(); } }, id === 'custom' ? icon('type') : '')))),
      cur.accent === 'custom' ? h('div', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, h('span', null, t('accentCustom')), colorField(cur.accentCustom, (v) => updateSettings({ accentCustom: v }), t('accentCustom'))) : null,
      // (Where each row shows, and why: src/platform.ts. A computer's screen does not turn.)
      ...only('phone', h('div', { class: 'field' }, resettable(t('orientation'), 'orientation', () => { renderAppearance(); void applyOrientation(); }), h('div', { class: 'segmented' }, ...orients.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.orientation === id), onclick: () => { updateSettings({ orientation: id }); void applyOrientation(); renderAppearance(); } }, label))))),
      h('div', { class: 'field' }, resettable(t('libraryView'), 'libraryView', () => { renderAppearance(); void applyOrientation(); }), h('div', { class: 'segmented' }, ...([['cards', t('viewCards')], ['chips', t('viewChips')]] as ['cards' | 'chips', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.libraryView === id), onclick: () => { updateSettings({ libraryView: id }); renderAppearance(); } }, label)))),
      h('div', { class: 'field' }, resettable(t('importButtonPlace'), 'importButton', () => { renderAppearance(); void applyOrientation(); }), h('div', { class: 'segmented' }, ...([['chips', t('importChips')], ['top', t('importTop')], ['fab', t('importFab')]] as ['chips' | 'top' | 'fab', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.importButton === id), onclick: () => { updateSettings({ importButton: id }); renderAppearance(); } }, label)))),
      h('div', { class: 'field' }, resettable(t('coverSize'), 'coverSize', () => { renderAppearance(); void applyOrientation(); }), h('div', { class: 'segmented' }, ...([['small', t('coverSmall')], ['medium', t('coverMedium')], ['large', t('coverLarge')]] as ['small' | 'medium' | 'large', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.coverSize === id), onclick: () => { updateSettings({ coverSize: id }); renderAppearance(); } }, label)))),
      // Cards per row, as Mihon has it: a set number, or as many as fit the width.
      h('div', { class: 'field' }, resettable(t('itemsPerRow'), 'gridColumns', () => { renderAppearance(); }), h('div', { class: 'segmented' }, ...([[0, t('autoFit')], ...[2, 3, 4, 5, 6].map((n) => [n, localDigits(n)])] as [number, string][]).map(([n, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.gridColumns === n), onclick: () => { updateSettings({ gridColumns: n }); renderAppearance(); } }, n ? localDigits(String(n)) : label)))),
      h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('showQuote')), (() => { const c = h('input', { type: 'checkbox', onchange: () => updateSettings({ showQuote: c.checked }) }) as HTMLInputElement; c.checked = cur.showQuote; return h('span', { class: 'switch' }, c, h('i')); })()),
      h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }, title: t('groupSeriesHint') }, h('span', null, t('groupSeries')), (() => { const c = h('input', { type: 'checkbox', checked: cur.groupSeries, onchange: () => updateSettings({ groupSeries: c.checked }) }) as HTMLInputElement; return c; })()),
      h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('showProgressOnCovers')), (() => { const c = h('input', { type: 'checkbox', checked: cur.showProgress, onchange: () => updateSettings({ showProgress: c.checked }) }) as HTMLInputElement; return c; })()),
      h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('showDoneOnCovers')), (() => { const c = h('input', { type: 'checkbox', checked: cur.showDone, onchange: () => updateSettings({ showDone: c.checked }) }) as HTMLInputElement; return c; })()),
      cur.showDone ? h('div', { class: 'field' }, resettable(t('doneMarkPlace'), 'doneMark', () => { renderAppearance(); }), h('div', { class: 'segmented' }, ...([['beside', t('doneBeside')], ['below', t('doneBelow')], ['topLeft', t('doneTopLeft')], ['bottom', t('doneBottom')]] as ['beside' | 'below' | 'topLeft' | 'bottom', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.doneMark === id), onclick: () => { updateSettings({ doneMark: id }); renderAppearance(); } }, label)))) : null,
      h('div', { class: 'field' }, resettable(t('calendarKind'), 'calendar', () => { renderAppearance(); }), h('div', { class: 'segmented' }, ...([['gregory', t('calGregory')], ['hijri', t('calHijri')], ['both', t('calBoth')]] as ['gregory' | 'hijri' | 'both', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.calendar === id), onclick: () => { updateSettings({ calendar: id }); renderAppearance(); } }, label)))),
      h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('openLastOnLaunch')), (() => { const c = h('input', { type: 'checkbox', checked: cur.openLastOnLaunch, onchange: () => updateSettings({ openLastOnLaunch: c.checked }) }) as HTMLInputElement; return c; })()),
      ...only('android', h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('doubleBackExit')), (() => { const c = h('input', { type: 'checkbox', checked: !!cur.doubleBackExit, onchange: () => updateSettings({ doubleBackExit: c.checked }) }) as HTMLInputElement; return c; })())),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('searchEngine')), pickButton(t('searchEngine'), [['duckduckgo', 'DuckDuckGo'], ['google', 'Google'], ['bing', 'Bing'], ['wikipedia', 'Wikipedia'], ['yandex', 'Yandex'], ['baidu', 'Baidu']], cur.searchEngine ?? 'duckduckgo', (v) => updateSettings({ searchEngine: v as VisualSettings['searchEngine'] }), t('close'))),
    ];
    appearance.append(...parts.filter((x): x is HTMLElement => x !== null));
  };
  renderAppearance();
  body.append(appearance);
  // (An Undo or Redo of the options' history — the bar atop the reader options below, Ctrl+Z — may take back a style or
  // a book page chosen here: drawn again as they now are.)
  whileHere(onApplied(() => { if (appearance.isConnected) renderAppearance(); }));

  // Fonts: samples + custom fonts
  const fontsCard = h('section', { class: 'card' });
  const fileInput = h('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2,font/*', multiple: true, hidden: true }) as HTMLInputElement;
  fileInput.addEventListener('change', async () => {
    for (const f of Array.from(fileInput.files ?? [])) {
      try { const font = await addFontFromFile(f); toast(t('fontAdded', { name: font.name })); } catch (e) { toast(`${f.name}: ${String((e as Error).message ?? e)}`, 'error', 4000); }
    }
    fileInput.value = '';
    void renderFonts();
  });
  const renderFonts = async () => {
    Array.from(fontsCard.children).forEach((c) => { if (!c.matches('h3.card-title')) c.remove(); });
    await listFonts(); const fonts = fontsSync();
    const url = h('input', { type: 'text', placeholder: t('fontUrlPlaceholder'), style: { flex: '1 1 180px', minWidth: '0' }, dir: 'ltr' }) as HTMLInputElement;
    if (!fontsCard.querySelector('h3.card-title')) fontsCard.prepend(h('h3', null, t('fonts')));
    fontsCard.append(h('p', null, t('fontsBody')),
      h('p', { class: 'sample', dir: 'auto', style: { fontFamily: "'Literata', var(--font-read)" } }, 'The quick brown fox jumps over the lazy dog.'),
      h('p', { class: 'sample ar' }, 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ — خطُّ عثمان طه للنصِّ العربيِّ، وسلطانُ للواجهة.'),
      h('h3', null, t('customFonts')), h('p', null, t('customFontsBody')),
      fileInput, h('div', { class: 'actions-row font-find' }, h('button', { class: 'btn primary small', 'data-act': 'find-font', onclick: () => openFonts('find') }, icon('search'), t('ffFindFont'))),
      h('div', { class: 'actions-row eq' },
        fonts.length ? h('button', { class: 'btn tonal small', 'data-act': 'my-fonts', onclick: () => openFonts('mine') }, icon('type'), `${t('ffMine')} · ${localDigits(fonts.length)}`) : null,
        h('button', { class: 'btn tonal small', onclick: () => fileInput.click() }, icon('import'), t('addFontFile')),
        h('button', { class: 'btn tonal small', onclick: () => fontSitesSheet() }, icon('external'), t('ffSites')),
        canListSystemFonts() ? h('button', { class: 'btn tonal small', onclick: () => void systemFontsSheet() }, icon('type'), t('systemFontsPick')) : null),
      h('form', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }, onsubmit: async (e: Event) => { e.preventDefault(); if (!url.value.trim()) return; try { const font = await addFontFromUrl(url.value.trim()); toast(t('fontAdded', { name: font.name })); url.value = ''; void renderFonts(); } catch (err) { toast(navigator.onLine ? String((err as Error).message ?? err) : t('offlineService'), 'error', 4000); } } }, url, h('button', { class: 'btn small tonal', type: 'submit' }, icon('download'), t('addFontUrl'))),
      ...(fonts.length ? [] : [h('p', { style: { fontSize: '13px' } }, t('noCustomFonts'))]));
  };
  // (Found by name, tried and managed in their own sheet: src/fontfind.)
  const openFonts = (tab: 'find' | 'mine') => void import('../fontfind/sheet').then((m) => m.fontSheet(tab, { onClose: () => void renderFonts() }));
  void renderFonts();
  body.append(fontsCard);

  function fontSitesSheet() {
    const sh = openSheet(t('browseFonts'), t('close'));
    sh.body.style.fontFamily = 'var(--font-ui)';
    sh.body.append(h('p', { class: 'src' }, t('browseFontsBody')));
    const site = (name: string, url: string) => h('li', null, h('a', { class: 'plain-link', href: url, target: '_blank', rel: 'noopener' }, icon('external'), name));
    sh.body.append(h('ul', { class: 'plain-list' },
      site(`Google Fonts — ${t('fontForArabic')}`, 'https://fonts.google.com/?subset=arabic'),
      site('Google Fonts', 'https://fonts.google.com/'),
      site('Font Squirrel', 'https://www.fontsquirrel.com/'),
      site('Fontsource', 'https://fontsource.org/'),
      site('Scheherazade New (SIL)', 'https://software.sil.org/scheherazade/'),
      site('Noto Naskh Arabic', 'https://fonts.google.com/noto/specimen/Noto+Naskh+Arabic')));
  }

  async function systemFontsSheet() {
    const sh = openSheet(t('systemFontsPick'), t('close'));
    sh.body.style.fontFamily = 'var(--font-ui)';
    sh.body.append(h('p', { class: 'src' }, t('systemFontsBody')));
    const list = h('div', { class: 'dest-list' });
    const search = h('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), style: { width: '100%', marginBottom: '8px' } }) as HTMLInputElement;
    list.append(h('p', { class: 'src' }, t('loading')));
    sh.body.append(search, list);
    const fonts = await listSystemFonts().catch(() => []);
    if (!fonts.length) { search.remove(); list.replaceChildren(h('p', { class: 'src' }, t('notSupportedHere'))); return; }
    const render = () => {
      const q = search.value.trim().toLowerCase();
      const chosen = new Set(getSettings().systemFonts);
      const hits = fonts.filter((f) => !q || f.family.toLowerCase().includes(q)).slice(0, 400);
      if (!hits.length) { list.replaceChildren(h('p', { class: 'src' }, t('noResults'))); return; }
      list.replaceChildren(...hits.map((f) => h('label', { class: 'check-row' },
        h('input', { type: 'checkbox', checked: chosen.has(f.family), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; const next = new Set(getSettings().systemFonts); if (on) next.add(f.family); else next.delete(f.family); updateSettings({ systemFonts: [...next] }); } }),
        h('span', { class: 'name', dir: 'auto', style: { fontFamily: `'${f.family}'`, fontSize: '17px' } }, f.family))));
    };
    search.addEventListener('input', render);
    render();
  }

  // Reader options (shared with the reader panel)
  const opts = h('div');
  renderOptions(opts);
  // (The comic reader's defaults, a group of the same card: src/comic/settingsui.ts, fetched with the comic reader.)
  const comics = h('div', { class: 'cm-settings-group' });
  body.append(h('section', { class: 'card' }, h('h3', null, t('readerSettings')), opts, comics));
  void import('../comic/settingsui').then((m) => m.comicSettingsGroup(comics)).catch(() => undefined);
  // Text rules (a watermark taken out, a name respelt): the list, to change or remove them.
  body.append(h('section', { class: 'card' }, h('h3', null, t('textRules')), h('p', null, t('textRulesAbout')),
    h('div', { class: 'actions-row' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../ui/textrulesheet').then((m) => m.rulesListSheet()) }, icon('pen'), t('textRules')))));

  // Books from the web: the sources (archive.org, Shamela) and the OPDS catalogues.
  const srcNews = h('p', { class: 'hint', hidden: true });
  body.append(h('section', { class: 'card' }, h('h3', null, t('sources')), h('p', null, t('sourcesHint')), srcNews,
    h('div', { class: 'actions-row eq' },
      h('button', { class: 'btn tonal small', onclick: () => navigate('/sources') }, icon('globe'), t('sources')),
      h('button', { class: 'btn tonal small', onclick: () => navigate('/sources') }, icon('plus'), t('addRepo')),
      h('button', { class: 'btn tonal small', onclick: () => navigate('/catalog') }, icon('books'), t('catalogs')))));
  // (What waits at the sources: new chapters for the library's novels, newer extensions.)
  void import('../sources/updates').then((u) => u.pendingCounts()).then((c) => {
    if (!c.books && !c.extensions) return;
    srcNews.hidden = false; srcNews.replaceChildren(icon('bell'), ' ', [c.books ? t('settingsNewChapters', { n: countChapters(c.chapters), books: countNovels(c.books) }) : '', c.extensions ? t('settingsExtUpdates', { n: localDigits(c.extensions) }) : ''].filter(Boolean).join(' · '));
  }).catch(() => undefined);

  // Starter books
  body.append(h('section', { class: 'card' }, h('h3', null, t('sampleBooks')), h('p', null, t('sampleBooksBody')),
    h('div', null, h('button', { class: 'btn tonal small', onclick: async () => { toast(t('addingSamples'), 'info', 60000); try { const { importSamples } = await import('../samples'); const a = await importSamples(); toast(t('imported', { n: countBooks(a.length) })); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } } }, icon('books'), t('sampleBooks')))));

  // AI (translation & voices)
  body.append(h('section', { class: 'card' }, h('h3', null, t('aiSection')), h('p', null, t('aiTranslateBody')),
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'btn tonal small', onclick: async () => { const { aiSettingsSheet } = await import('../ui/aisettings'); aiSettingsSheet(); } }, icon('settings'), t('aiSetup'))),
    // (A new volume with no glossary: its series' glossary taken by itself, offered, or never — also in the Glossary tab.)
    h('div', { class: 'field gloss-vol-mode', style: { marginTop: '12px' } }, h('span', { class: 'label' }, t('glossVolMode')),
      pickButton<'auto' | 'ask' | 'never'>(t('glossVolMode'), [['auto', t('glossVolAuto')], ['ask', t('glossVolAsk')], ['never', t('glossVolNever')]], getSettings().aiVolGlossary ?? 'auto', (v) => updateSettings({ aiVolGlossary: v }), t('close')),
      h('small', { class: 'hint' }, t('glossVolModeHint')))));

  // Checks for new chapters at the sources (the same choices as the bell in Browse offers).
  let updCard: HTMLElement | null = null; let followedNow = false; let extNow = false;
  {
    // (While a work is followed — one added to the library from a source — or an extension is installed; the section shows and goes by itself. With extensions only, the rows about novels and chapters stay out: .upd-nov.)
    const card = h('section', { class: 'card upd-card', hidden: true }, h('h3', null, t('updatesSection')), h('p', { class: 'upd-nov' }, t('updatesSectionBody')));
    updCard = card;
    {
      const last = h('small', { class: 'hint upd-last' }); const status = h('small', { class: 'hint upd-status', 'aria-live': 'polite' });
      const bar = h('span'); const track = h('div', { class: 'progress-bar', hidden: true }, bar);
      const btn = h('button', { type: 'button', class: 'btn tonal' }, icon('refresh'), t('checkNow')) as HTMLButtonElement;
      const paint = (u: typeof import('../sources/updates')) => { last.textContent = u.checkedLine(Number(localStorage.getItem('kr.sources.checkedAt') ?? 0)); btn.disabled = u.isChecking(); };
      void import('../sources/updates').then((u) => {
        paint(u);
        whileHere(u.onUpdatesChanged(() => paint(u)));
        btn.addEventListener('click', async () => {
          btn.disabled = true; track.hidden = false; bar.style.width = '0%'; status.textContent = t('srcChecking');
          try {
            const r = await u.checkAll({ quiet: false, notify: false, force: true, onProgress: (d, tot, title) => { bar.style.width = `${tot ? (d / tot) * 100 : 100}%`; status.textContent = t('checkingBook', { title }); } });
            const n = r.chapters.reduce((a, c) => a + c.n, 0) + (r.volumes ?? []).reduce((a, v) => a + v.n, 0) + r.extensions.filter((e) => !e.done).length;
            status.textContent = n ? t('srcNewCount', { n: localDigits(n) }) : t('srcUpToDate');
          } catch (e) { status.textContent = String((e as Error).message ?? e); }
          finally { track.hidden = true; paint(u); }
        });
      }).catch(() => undefined);
      card.append(h('div', { class: 'upd-check' }, h('div', { class: 'actions-row eq' }, btn), last, status, track));
    }
    void import('../sources/updates').then(({ updatePrefs, setUpdatePref, checkEvery, setCheckEvery }) => {
      const pref = updatePrefs();
      // How often the checks run by themselves (as in the bell's sheet).
      card.append(h('div', { class: 'row upd-nov', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('checkEvery')),
        pickButton(t('checkEvery'), [0, 1, 3, 6, 12, 24].map((n): [string, string] => [String(n), n ? (n === 24 ? t('everyDay') : n === 1 ? t('everyHour') : t('everyHours', { n: countHours(n) })) : t('neverAuto')]), String(checkEvery()), (v) => setCheckEvery(Number(v)), t('close'))));
      const sw = (k: import('../sources/updates').UpdatePref, label: string) => h('label', { class: 'row upd-nov', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, label), (() => { const c = h('input', { type: 'checkbox', checked: pref[k], onchange: () => setUpdatePref(k, c.checked) }) as HTMLInputElement; return c; })());
      card.append(sw('wifiOnly', t('updWifiOnly')), sw('onlyOngoing', t('updOnlyOngoing')), sw('autoFetch', t('updAutoFetch')), sw('smart', t('updSmart')), sw('skipUnread', t('updSkipUnread')), sw('skipNotStarted', t('updSkipNotStarted')),
        h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('extAutoUpdate')), (() => { const c = h('input', { type: 'checkbox', checked: localStorage.getItem('kr.ext.autoUpdate') !== 'off', onchange: () => localStorage.setItem('kr.ext.autoUpdate', c.checked ? 'on' : 'off') }) as HTMLInputElement; return c; })()));
      card.querySelectorAll<HTMLElement>('.upd-nov').forEach((el) => { if (!followedNow) el.hidden = true; });
    });
    body.append(card);
  }

  // The downloads: the manager's list, from here as from the library.
  body.append(h('section', { class: 'card' }, h('h3', null, t('downloads')), h('p', null, t('downloadsBody')),
    h('div', { class: 'actions-row' }, h('button', { class: 'btn tonal small', type: 'button', onclick: async () => { const { downloadsSheet } = await import('../ui/downloadsheet'); downloadsSheet(); } }, icon('download'), t('downloads')))));

  // The app's own browser: any site opened in it (to sign in, pass a check, or just look), its sign-ins forgotten.
  {
    const card = h('section', { class: 'card' }, h('h3', null, t('inAppBrowser')), h('p', null, t('inAppBrowserBody')));
    void import('../sources/http').then(({ hasBrowser, openBrowser, forgetSite, hasDoh, dohProvider, setDoh, testDoh, DOH_PROVIDERS }) => {
      // (Without an app browser the DNS-over-HTTPS choice still shows where the shell has one — the Tauri shell's,
      // for its own requests; every other shell with DoH has a browser too.)
      if (!hasBrowser()) card.append(h('p', { class: 'hint' }, t('inAppBrowserNone')));
      else card.append(
        h('div', { class: 'actions-row eq' },
          h('button', { class: 'btn tonal small', type: 'button', onclick: () => void openBrowser() }, icon('globe'), t('openBrowser')),
          h('button', { class: 'btn tonal small', type: 'button', onclick: async () => { const n = await forgetSite('https://example.com/', true); toast(t('sitesForgotten', { n: localDigits(n) })); } }, icon('trash'), t('forgetAllSites'))));
      if (!hasDoh()) return;
      // DNS over HTTPS, as 1DM+ offers it: the sites' names asked of a resolver over HTTPS, not of the network.
      const status = h('span', { class: 'hint', dir: 'auto' });
      const custom = h('input', { type: 'url', placeholder: 'https://…/dns-query', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', dir: 'ltr', style: { flex: '1', minWidth: '0' } }) as HTMLInputElement;
      const now = dohProvider();
      const isCustom = /^https:/.test(now);
      if (isCustom) custom.value = now;
      const customRow = h('div', { style: { display: isCustom ? 'flex' : 'none', gap: '8px', alignItems: 'center', marginTop: '8px' } }, custom,
        h('button', { class: 'btn small tonal', type: 'button', onclick: async () => { const u = custom.value.trim(); if (!/^https:\/\/[^\s]+$/.test(u)) { toast(t('dohBadAddress'), 'error'); return; } await setDoh(u); toast(t('dohSet')); } }, t('saveFile')));
      const names: Record<string, string> = { off: t('dohOff'), cloudflare: 'Cloudflare', google: 'Google', quad9: 'Quad9', adguard: 'AdGuard', custom: t('dohCustom') };
      const options = [...DOH_PROVIDERS, 'custom'].map((id): [string, string] => [id, names[id]]);
      const test = h('button', { class: 'btn small tonal', type: 'button', onclick: async () => {
        test.disabled = true; status.textContent = t('dohTesting');
        try { const r = await testDoh('example.com'); status.replaceChildren(t('dohWorks', { ms: localDigits(r.ms ?? 0) }), ...(r.ips?.length ? [' · ', h('bdi', { dir: 'ltr' }, r.ips.join(', '))] : [])); }
        catch (e) { status.textContent = t('dohFailed', { why: String((e as Error)?.message ?? e).slice(0, 120) }); }
        finally { test.disabled = false; }
      } }, icon('check'), t('dohTest')) as HTMLButtonElement;
      card.append(h('div', { class: 'field', style: { marginTop: '14px' } },
        h('label', null, t('doh')),
        h('div', { class: 'doh-row' },
          pickButton(t('doh'), options, isCustom ? 'custom' : now, (v) => {
            customRow.style.display = v === 'custom' ? 'flex' : 'none';
            if (v === 'custom') { custom.focus(); return; }
            void setDoh(v).then(() => { status.textContent = ''; toast(v === 'off' ? t('dohTurnedOff') : t('dohSet')); });
          }, t('close')), test),
        // (The Tauri shell's resolver serves the app's own requests only: the web view's own keep the system's DNS.)
        customRow, h('span', { class: 'hint' }, t((window as unknown as { __KR_SHELL__?: string }).__KR_SHELL__ === 'tauri' ? 'dohHintApp' : 'dohHint')), status));
    });
    body.append(card);
  }

  // Tracking (AniList) and the book page
  // (Its title is set now, so the card folds and sits in the headings like the others; the rest fills in.)
  const trackCard = h('section', { class: 'card' }, h('h3', null, t('tracking')));
  const renderTrack = async () => {
    const al = await import('../anilist'); const cur = getSettings(); const u = al.user();
    const parts: (HTMLElement | null)[] = [h('p', null, t('trackingBody')),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('bookPagePref')), h('div', { class: 'segmented' }, ...([['chaptered', t('bookPageChaptered')], ['always', t('bookPageAlways')], ['never', t('bookPageNever')]] as ['chaptered' | 'always' | 'never', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(cur.bookPage === id), onclick: () => { updateSettings({ bookPage: id }); void renderTrack(); } }, label)))),
      h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('anilistEnable')), (() => { const c = h('input', { type: 'checkbox', checked: cur.anilistEnabled, onchange: () => { updateSettings({ anilistEnabled: c.checked }); void renderTrack(); } }) as HTMLInputElement; return c; })()),
    ];
    if (cur.anilistEnabled) {
      if (u) {
        parts.push(h('div', { class: 'track-user' }, u.avatar ? h('img', { src: u.avatar, alt: '' }) : null, h('span', null, t('anilistLinkedAs', { name: u.name })),
          h('button', { class: 'btn small', onclick: () => { al.unlink(); void renderTrack(); } }, icon('close'), t('anilistUnlink'))),
          h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } }, h('span', null, t('anilistAutoProgress')), (() => { const c = h('input', { type: 'checkbox', checked: cur.anilistAutoProgress, onchange: () => updateSettings({ anilistAutoProgress: c.checked }) }) as HTMLInputElement; return c; })()));
      } else {
        // (Not linked: one button — the sign-in, or the short guide that makes the client with you.)
        parts.push(h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, h('button', { class: 'btn primary small', onclick: () => void import('../ui/anilistlink').then((m) => m.anilistSignIn(() => void renderTrack())) }, icon('user'), t('anilistSignInWith')),
          h('button', { class: 'btn text small', onclick: () => void import('../ui/anilistlink').then((m) => m.anilistLinkSheet(() => void renderTrack())) }, t('anilistOwnClient'))));
      }
    }
    Array.from(trackCard.children).forEach((c) => { if (!c.matches('h3')) c.remove(); });
    trackCard.append(...parts.filter((x): x is HTMLElement => x !== null));
  };
  void renderTrack();
  body.append(trackCard);

  // Account & sync
  body.append(h('section', { class: 'card' }, h('h3', null, t('sync')), h('p', null, t('syncBody')),
    h('div', null, h('button', { class: 'btn tonal small', onclick: () => void import('../ui/syncsheet').then((m) => m.syncSheet()) }, icon('cloud'), t('sync')))));

  // Privacy: incognito, and (Android) the app lock and keeping the contents out of screenshots.
  {
    const card = h('section', { class: 'card' }, h('h3', null, t('privacy')));
    const sw = (label: string, on: boolean, set: (v: boolean, el: HTMLInputElement) => void, hint?: string) => { const c = h('input', { type: 'checkbox', checked: on }) as HTMLInputElement; c.addEventListener('change', () => set(c.checked, c)); return h('label', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }, title: hint }, h('span', null, label, hint ? h('small', { class: 'src', style: { display: 'block' } }, hint) : null), c); };
    card.append(sw(t('incognito'), getSettings().incognito, (v) => updateSettings({ incognito: v }), t('incognitoHint')));
    void import('../applock').then(async (L) => {
      if (!L.lockAvailable() || !(await L.canLock())) return;
      // (How long before it locks: a choice only while the lock is on.)
      const after = h('div', { class: 'field', hidden: !L.lockOn() }, h('span', { class: 'label' }, t('appLockAfter')), pickButton(t('appLockAfter'), [0, 1, 5, 15, 30].map((n): [string, string] => [String(n), n ? t('appLockMinutes', { n: localDigits(n) }) : t('appLockAlways')]), String(L.lockAfter()), (v) => L.setLockAfter(Number(v)), t('close')));
      card.append(
        sw(t('appLock'), L.lockOn(), (v, el) => void L.setLock(v).then((ok) => { if (!ok) el.checked = !v; after.hidden = !el.checked; }), t('appLockHint')), after,
        sw(t('secureScreen'), L.secureOn(), (v) => void L.setSecure(v), t('secureScreenHint')));
    });
    body.append(card);
  }

  // Backup & restore: automatic backups every few days, the last few kept on the device (Mihon's).
  function autoBackupRow(): HTMLElement {
    const slot = h('div', { hidden: true });
    void import('../backup').then((b) => {
      const keep = h('div', { class: 'field', hidden: !b.autoBackupEvery() }, h('span', { class: 'label' }, t('autoBackupKeep')),
        pickButton(t('autoBackupKeep'), [3, 5, 10].map((n): [string, string] => [String(n), localDigits(n)]), String(b.autoBackupKeep()), (v) => b.setAutoBackupKeep(Number(v)), t('close')));
      const every = h('div', { class: 'field' }, h('span', { class: 'label' }, t('autoBackup')),
        pickButton(t('autoBackup'), [0, 1, 3, 7].map((n): [string, string] => [String(n), n ? (n === 1 ? t('everyDay') : t('everyDays', { n: localDigits(n) })) : t('autoBackupOff')]), String(b.autoBackupEvery()), (v) => { b.setAutoBackupEvery(Number(v)); keep.hidden = !Number(v); }, t('close')),
        h('span', { class: 'hint' }, t('autoBackupHint')));
      slot.replaceWith(every, keep, h('div', { class: 'actions-row auto-backup' },
        h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { try { await b.makeAutoBackup(); toast(t('autoBackupMade')); } catch (err) { backupError(err); } } }, icon('download'), t('autoBackupNow'))));
    });
    return slot;
  }
  const restoreInput = h('input', { type: 'file', accept: '.json,.zip,application/json,application/zip', hidden: true }) as HTMLInputElement;
  const bkStatus = h('p', { class: 'src bk-status', role: 'status' });
  const backupError = (err: unknown): void => toast(t('backupFailed', { why: String((err as Error)?.message ?? err) }), 'error', 6000);
  restoreInput.addEventListener('change', async () => {
    const f = restoreInput.files?.[0]; restoreInput.value = ''; if (!f) return;
    bkStatus.textContent = t('importing', { n: countBooks(1) });
    try { const { restoreBackup } = await import('../backup'); const n = await restoreBackup(f, (title) => { bkStatus.textContent = title; }); bkStatus.textContent = t('restored', { n }); toast(t('restored', { n })); }
    catch (err) { bkStatus.textContent = `${t('restoreFailed')} — ${String((err as Error).message ?? err)}`; }
  });
  body.append(h('section', { class: 'card' }, h('h3', null, t('backup')), h('p', null, t('backupBody')),
    h('div', { class: 'actions-row eq' },
      h('button', { class: 'btn tonal small', onclick: async () => { try { const { backupNotes } = await import('../backup'); await backupNotes(); } catch (err) { backupError(err); } } }, icon('download'), t('backupNotes')),
      h('button', { class: 'btn tonal small', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; try { const { backupFull } = await import('../backup'); const left = await backupFull((d, n) => { bkStatus.textContent = `${localDigits(d)}/${localDigits(n)}`; }); bkStatus.textContent = left.length ? t('backupLeftOut', { list: left.slice(0, 5).map((x) => `\u2068${x}\u2069`).join(listSep()) + (left.length > 5 ? ` +${localDigits(left.length - 5)}` : '') }) : ''; } catch (err) { bkStatus.textContent = ''; backupError(err); } finally { b.disabled = false; } } }, icon('books'), t('backupFull')),
      h('button', { class: 'btn tonal small', onclick: () => void import('../ui/restoresheet').then((m) => m.restoreSheet()) }, icon('import'), t('restore'))),
    restoreInput, bkStatus, autoBackupRow()));
  // (Stage R6a, the Rust build only — where the shell reads a hand-over: the library from the previous version.)
  if ((window as unknown as { kurokawaHandover?: { find?: unknown } }).kurokawaHandover?.find) {
    const bkCard = body.lastElementChild;
    void import('../ui/handoversheet').then((m) => { const rows = m.handoverRows(); if (rows && bkCard) bkCard.append(rows); });
  }

  // Keyboard shortcuts: every computer, the desktop app or a browser (touch-screen laptops included); phones and
  // tablets — a phone's browser too — skip it.
  if (fits('computer')) {
    const list = h('div', { class: 'dest-list' });
    const renderKeys = () => {
      list.replaceChildren(...SHORTCUTS.map((sc) => {
        const combo = bindingFor(sc.id);
        const keyBtn = h('button', { type: 'button', class: 'key-cap', dir: 'ltr', 'aria-label': t('pressNewShortcut') }, combo.replace('ArrowRight', '→').replace('ArrowLeft', '←').replace('ArrowUp', '↑').replace('ArrowDown', '↓') || '—');
        keyBtn.addEventListener('click', () => {
          list.dispatchEvent(new Event('kr-key-off'));   // (one waits at a time)
          keyBtn.textContent = t('pressKeys'); keyBtn.classList.add('listening');
          list.addEventListener('kr-key-off', () => { window.removeEventListener('keydown', onKey, true); keyBtn.textContent = combo || '—'; keyBtn.classList.remove('listening'); }, { once: true });
          const onKey = (e: KeyboardEvent) => {
            // (Settings left with the pointer while a key was waited for: the wait ends, the key goes where it was meant to.)
            if (!keyBtn.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
            e.preventDefault(); e.stopPropagation();
            if (e.key === 'Escape') { window.removeEventListener('keydown', onKey, true); renderKeys(); return; }
            const c = comboOf(e); if (!c) return;
            window.removeEventListener('keydown', onKey, true);
            const n = stepCount(); setBinding(sc.id, c); renderKeys(); offerOptionsUndo(t('shortcutChanged'), renderKeys, n);
          };
          window.addEventListener('keydown', onKey, true);
        });
        return h('div', { class: 'dest-row' }, icon(sc.scope === 'reader' ? 'books' : 'library'), h('span', { class: 'name' }, t(sc.label as 'library'), sc.id === 'fontUp' ? ' +' : sc.id === 'fontDown' ? ' −' : ''), keyBtn);
      }));
    };
    renderKeys();
    body.append(h('section', { class: 'card' }, h('h3', null, t('keyboardShortcuts')), h('p', null, t('shortcutsEditBody')), list,
      h('div', null, h('button', { class: 'btn small outlined', onclick: () => { const n = stepCount(); resetBindings(); renderKeys(); offerOptionsUndo(t('shortcutsResetDone'), renderKeys, n); } }, t('resetDefaults')))));
  }

  // Learning decks: optional downloads, nothing installed by default
  body.append(decksCard());
  // The vocabulary notebook: words looked up while reading, ready for Anki.
  {
    const count = h('span', { class: 'hint' });
    const draw = () => { count.textContent = t('wordsCount', { n: localDigits(String(vocab().length)) }); };
    const cb = h('input', { type: 'checkbox', onchange: () => updateSettings({ vocabSave: cb.checked }) }) as HTMLInputElement; cb.checked = getSettings().vocabSave;
    body.append(h('section', { class: 'card' }, h('h3', null, t('vocabulary')), h('p', null, t('vocabularyBody')),
      h('label', { class: 'row' }, h('span', { class: 'label' }, t('vocabSave')), h('span', { class: 'switch' }, cb, h('i'))),
      h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } }, h('button', { class: 'btn small primary', type: 'button', onclick: vocabSheet }, icon('books'), t('openVocabulary')), count)));
    draw(); whileHere(onVocabChange(draw));
  }

  // Updates
  const upd = h('section', { class: 'card' }, h('h3', null, t('updates')));
  renderUpdateCard(upd);
  const desk = (window as unknown as { kurokawaDesktop?: { platform?: string; openDefaultApps?(): Promise<unknown> } }).kurokawaDesktop;
  if (desk?.openDefaultApps && desk.platform === 'win32') upd.append(h('p', { style: { marginTop: '12px' } }, t('defaultAppsBody')), h('div', { class: 'actions-row' }, h('button', { class: 'btn tonal small', onclick: () => void desk.openDefaultApps!() }, icon('external'), t('defaultApps'))));
  body.append(upd);

  // Storage
  const storageP = h('p', null, t('storageUnknown'));
  const storageActions = h('div', { class: 'actions-row', style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } });
  const paintStorage = () => void import('../storage').then(async (m) => {
    const r = await m.storageReport();
    storageP.textContent = [r.total != null ? t('storageAppTotal', { size: formatBytes(r.total) }) : null, t('storageBooks', { n: r.books, linked: r.linked, copied: r.copied.length, size: formatBytes(r.copiedBytes) }), r.cache != null ? t('storageCache', { size: formatBytes(r.cache) }) : null].filter(Boolean).join(' · ');
    clear(storageActions);
    storageActions.append(h('button', { class: 'btn small', type: 'button', onclick: async () => { const freed = await m.freeSpace(); toast(t('spaceFreed', { size: formatBytes(freed) })); paintStorage(); } }, icon('trash'), t('freeSpace')));
    if (r.copied.length && m.canMoveOut()) {
      const status = h('span', { class: 'hint' });
      storageActions.append(h('button', { class: 'btn small tonal', type: 'button', onclick: async (e: Event) => {
        (e.currentTarget as HTMLButtonElement).disabled = true;
        const n = await m.moveBooksOut(r.copied, (done, total, name) => { status.textContent = name ? `${localDigits(done + 1)}/${localDigits(total)} · ${name}` : ''; });
        toast(t('movedOut', { n })); paintStorage();
      } }, icon('folder'), t('moveOut', { n: r.copied.length, size: formatBytes(r.copiedBytes) })), status);
    }
  }).catch(() => undefined);
  paintStorage();
  if (navigator.storage?.persist) navigator.storage.persisted().then((p) => { if (!p) void navigator.storage.persist(); }).catch(() => undefined);
  const importModeField = (fits('android') || fits('desktopApp')) ? h('div', { class: 'field' }, resettable(t('importMode'), 'importMode', () => relabel()), h('div', { class: 'segmented' }, ...([['link', t('importLink')], ['copy', t('importCopy')]] as ['link' | 'copy', string][]).map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(getSettings().importMode === id), onclick: () => { updateSettings({ importMode: id }); relabel(); } }, label))), h('span', { class: 'hint' }, t('importModeHint'))) : null;
  body.append(h('section', { class: 'card' }, h('h3', null, t('storage')), storageP, storageActions, importModeField,
    h('div', null, h('button', { class: 'btn danger small', onclick: async () => { if (!await confirmSheet({ title: t('clearLibrary'), lines: [t('deleteConfirm', { n: localDigits((await db.allBooks()).length) })], ok: t('clearLibrary') })) return; await db.clearAll(); toast(t('done')); } }, icon('trash'), t('clearLibrary')))));

  // About
  const installBtn = h('button', { class: 'btn primary small', onclick: async () => { await window.__krInstallPrompt?.prompt(); } }, icon('download'), t('installApp'));
  const standalone = matchMedia('(display-mode: standalone)').matches;
  body.append(h('section', { class: 'card' }, h('h3', null, t('about')), h('p', null, t('aboutBody')),
    h('p', null, `${t('version')} ${APP_VERSION}`),
    standalone ? h('p', null, t('installed')) : window.__krInstallPrompt ? installBtn : null,
    // (What the app measured of itself on this device, to copy and send: ui/perfsheet.ts.)
    h('div', { class: 'field perf-entry' }, h('div', { class: 'grow' }, h('span', null, t('perfTitle')), h('small', { class: 'hint' }, t('perfAbout'))),
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../ui/perfsheet').then((m) => m.perfSheet()) }, icon('chart'), t('perfTitle'))),
    // (What the app carries from others, with its licence: the ported glass styles' MIT notice, a pack's own.)
    h('div', { class: 'field licences-entry' }, h('div', { class: 'grow' }, h('span', null, t('licences'))),
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => licencesSheet() }, icon('info'), t('licences'))),
    h('h3', null, t('supportedFormats')),
    h('ul', null, ...(['fmtEpub', 'fmtPdf', 'fmtDocx', 'fmtXlsx', 'fmtPptx', 'fmtText', 'fmtFb2', 'fmtOdt', 'fmtCbz', 'fmtImages'] as const).map((k) => h('li', null, t(k)))),
    ...only('computer', h('h3', null, t('keyboardShortcuts')), h('p', null, t('shortcutsBody')))));

  void s;

  // ---- Sections, collapsing and search ----
  const cards = Array.from(body.querySelectorAll<HTMLElement>(':scope > .card'));
  // the fonts card fills in asynchronously; give it its title now so it collapses and appears in the nav
  if (!fontsCard.querySelector('h3')) fontsCard.prepend(h('h3', null, t('fonts')));
  const nav = h('div', { class: 'folder-chips settings-nav', role: 'tablist' });
  const search = h('input', { type: 'search', class: 'settings-search', placeholder: t('searchSettings'), 'aria-label': t('searchSettings') }) as HTMLInputElement;
  const head = h('div', { class: 'settings-head' }, search, nav);
  body.prepend(head);
  // On a computer, as its own settings app has it: the side list picks one section, shown open on its own (the one
  // last seen, remembered); a search still looks through them all. A phone keeps the folding list.
  const pc = () => document.documentElement.classList.contains('pc');
  const SEC_KEY = 'kr.settings.sec';
  let pcSec = (() => { try { return localStorage.getItem(SEC_KEY) ?? ''; } catch { return ''; } })();
  const showSec = (id: string) => { pcSec = id; try { localStorage.setItem(SEC_KEY, id); } catch { /* fine */ } search.value = ''; applySearch(); root.querySelector('.settings-body, .body')?.scrollTo?.({ top: 0 }); };
  cards.forEach((card, i) => {
    const title = card.querySelector('h3');
    if (!title) return;
    card.id = `s-${i}`;
    title.classList.add('card-title');
    title.setAttribute('role', 'button'); title.setAttribute('tabindex', '0');
    title.prepend(icon('chevronDown'));
    // Everything starts folded except Updates, so the page is a short list of headings.
    if ((title.textContent ?? '').trim() !== t('updates')) card.classList.add('collapsed');
    const toggleCard = () => { if (!pc()) card.classList.toggle('collapsed'); };
    title.addEventListener('click', toggleCard);
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCard(); } });
    nav.append(h('button', { type: 'button', class: 'chip small', 'data-sec': card.id, onclick: () => { if (pc()) { showSec(card.id); return; } card.classList.remove('collapsed'); card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, h('span', null, title.textContent ?? '')));
  });
  // (Back with a search typed: the search emptied first, every section shown again — then Back leaves Settings.)
  whileHere(onBack(() => { if (!root.isConnected || !search.value) return false; search.value = ''; search.blur(); applySearch(); return true; }));
  const titled = cards.filter((c) => c.querySelector(':scope > h3'));
  const updOn = () => followedNow || extNow;
  const shown = () => titled.filter((c) => c !== updCard || updOn());
  if (!shown().some((c) => c.id === pcSec)) pcSec = shown()[0]?.id ?? '';
  // (A phone: the sections open before a search, folded again as they were once it is emptied.)
  let openBefore: Set<string> | null = null;
  // (The section last seen may stand far down the side list: the list scrolled to it, once it is on the screen.)
  const seeSec = (b: HTMLElement) => requestAnimationFrame(() => { if (b.isConnected && b.classList.contains('on')) b.scrollIntoView({ block: 'nearest' }); });
  const applySearch = () => {
    const q = searchFormOf(search.value).trim();
    if (q && !openBefore && !pc()) openBefore = new Set(cards.filter((c) => !c.classList.contains('collapsed')).map((c) => c.id));
    if (!q && openBefore) { const was = openBefore; openBefore = null; if (!pc()) for (const c of cards) if (c.id) c.classList.toggle('collapsed', !was.has(c.id)); }
    // (The section of the followed works: out of the list, its chip and every search while nothing is followed.)
    if (!shown().some((c) => c.id === pcSec)) pcSec = shown()[0]?.id ?? '';
    const one = pc() && !q;
    body.classList.toggle('pc-one', one);
    if (updCard) nav.querySelector<HTMLElement>(`[data-sec="${updCard.id}"]`)?.toggleAttribute('hidden', !updOn());
    for (const b of Array.from(nav.querySelectorAll<HTMLElement>('[data-sec]'))) { const on = one && b.dataset.sec === pcSec; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); if (on) seeSec(b); }
    for (const card of cards) {
      if (card === updCard && !updOn()) { card.hidden = true; card.querySelectorAll<HTMLElement>('[data-sq]').forEach((el) => { el.hidden = false; el.removeAttribute('data-sq'); }); continue; }
      if (one) { card.hidden = card.id !== pcSec; card.classList.remove('collapsed'); card.querySelectorAll<HTMLElement>('[data-sq]').forEach((el) => { el.hidden = false; el.removeAttribute('data-sq'); }); continue; }
      if (!q) { card.hidden = false; card.querySelectorAll<HTMLElement>('[data-sq]').forEach((el) => { el.hidden = false; el.removeAttribute('data-sq'); }); continue; }
      card.classList.remove('collapsed');
      let any = false;
      // rows under the card title: show those whose text (or a nested label) mentions the query
      for (const row of Array.from(card.children) as HTMLElement[]) {
        if (row.matches('h3')) continue;
        const hit = searchFormOf(row.textContent ?? '').includes(q);
        // inside the reader options grid, filter control by control; a section heading stays if any control under it matches
        const grid = row.querySelector<HTMLElement>('.options-grid');
        if (grid) {
          let sub = false; let heading: HTMLElement | null = null; let headingHit = false;
          const kids = Array.from(grid.children) as HTMLElement[];
          const flush = () => { if (heading) { heading.hidden = !headingHit; heading.setAttribute('data-sq', '1'); } };
          for (const k of kids) {
            if (k.tagName === 'H4') { flush(); heading = k; headingHit = false; continue; }
            const ok = searchFormOf(k.textContent ?? '').includes(q) || Array.from(k.querySelectorAll('[title],[aria-label]')).some((e) => searchFormOf((e.getAttribute('title') ?? '') + (e.getAttribute('aria-label') ?? '')).includes(q));
            k.hidden = !ok; k.setAttribute('data-sq', '1'); if (ok) { sub = true; headingHit = true; }
          }
          flush();
          row.hidden = !sub; row.setAttribute('data-sq', '1'); if (sub) any = true; continue;
        }
        row.hidden = !hit; row.setAttribute('data-sq', '1'); if (hit) any = true;
      }
      card.hidden = !any;
    }
    none.hidden = !q || cards.some((c) => !c.hidden);
    // (Nothing followed: the rows about novels and chapters stay out, whatever the search says.)
    if (updCard) updCard.querySelectorAll<HTMLElement>('.upd-nov').forEach((el) => { if (!followedNow) el.hidden = true; else if (!el.hasAttribute('data-sq')) el.hidden = false; });
  };
  const none = h('p', { class: 'hint settings-none', role: 'status', hidden: true }, t('noResults')); body.append(none);
  search.addEventListener('input', applySearch);
  if (typed?.lang === getLang()) { search.value = typed.q; openBefore = typed.open; }
  typed = null;
  applySearch();
  (root as HTMLElement & { dispose?: () => void }).dispose = () => {
    if (search.value.trim() && location.hash.startsWith('#/settings')) typed = { q: search.value, lang: getLang(), open: openBefore };
    left = true; for (const f of offs.splice(0)) f();
  };
  void import('../sources/updates').then((u) => {
    extNow = u.installedExtCount() > 0; applySearch();
    const set = (n: number) => { const on = n > 0; if (on === followedNow) return; followedNow = on; applySearch(); };
    void u.followedCount().then((n) => { followedNow = false; set(n); }).catch(() => undefined);
    whileHere(u.onFollowedChanged(set));
  }).catch(() => undefined);
  return root;
}

/** Field label with a "back to default" button once the setting has been changed. */
function resettable(text: string, key: keyof VisualSettings, after: () => void): HTMLElement {
  const span = h('span', { class: 'label' }, text);
  if (!isDefault(key)) span.append(h('button', { type: 'button', class: 'reset-one', title: t('resetThis'), 'aria-label': t('resetThis'), onclick: () => { resetSetting(key); after(); } }, icon('undo')));
  return span;
}

/** «The app's icon»: any picture, cropped — on a computer the window, taskbar and shortcuts show it (the original can
 *  come back); on Android a home-screen shortcut with it opens the app. Hidden where neither is possible. */
function appIconField(): HTMLElement | null {
  const way = appIconWay(); if (!way) return null;
  const show = (u: string | null) => { setBrandIcon(u); showRows(u); };
  const showRows = (u: string | null) => document.querySelectorAll<HTMLElement>('.app-icon-row').forEach((r) => { (r.querySelector('.app-icon-now') as HTMLImageElement).src = u || 'icons/icon.svg'; (r.querySelector('.app-icon-reset') as HTMLElement).hidden = !u; });
  const pic = h('img', { class: 'app-icon-now', src: 'icons/icon.svg', alt: '' });
  const reset = h('button', { type: 'button', class: 'btn text small app-icon-reset', hidden: true, onclick: async () => { await setAppIcon(null, t('appName')); show(null); toast(t('myIconSet')); } }, t('myIconReset'));
  // (The app's own record brought into the page's logos too; on a phone, the one pinned last.)
  if (way === 'desktop') void appIconNow().then((u) => { if (u) show(u); }); else { const u = brandIcon(); if (u) showRows(u); }
  const choose = async () => {
    const { pickIconImage } = await import('../ui/iconCrop'); const u = await pickIconImage(); if (!u) return;
    try { const ok = await setAppIcon(u, t('appName')); if (way === 'desktop') { show(u); toast(t('myIconSet')); } else { if (ok) show(u); toast(ok ? t('myIconPinned') : t('iconCantRead'), ok ? 'info' : 'error', 5000); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  };
  return h('div', { class: 'field app-icon-row' }, pic, h('div', { class: 'grow' }, h('span', null, t('myIconTitle')), h('small', { class: 'hint' }, way === 'desktop' ? t(appIconHint()) : t('myIconHintAndroid'))), reset, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void choose() }, icon('images'), t('myIconChoose')));
}
