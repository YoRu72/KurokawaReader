// Settings → Appearance: the theme gallery (theme/gallery.ts), how much glass is blurred, light or dark, the dark
// tone (for the themes that follow it), the accent; a phone's battery choice, a computer's sidebar choice.
import { h, icon, toast, openSheet, pickButton } from '../ui/dom';
import { t, formatBytes, localDigits, getLang } from '../i18n';
import { getSettings, updateSettings, glassNow, reloadThemePictures, setThemePreview, type Accent, type UiMode, type DarkTone, type Settings } from '../settings';
import { onBack } from '../ui/backstack';
import { whileOn } from '../ui/liveEvents';
import { undoScope } from '../ui/undo';
import { saveText, nativePlatform } from '../native';
import { myStore } from '../myStore';
import type { EditorDeps } from '../theme/editor';
import { themeById, DEFAULT_THEME, type BlurPref } from '../theme/themes';
import { themeGalleryLive } from '../theme/galleryLive';
import { themeIo } from '../themeIo';
import { SCENE_GROUPS, MIX_GROUPS, sceneEntry, type SceneGroup } from '../theme/sceneList';
// (The palette themes join the list with this page: theme/palettes.ts registers them as it loads.)
import '../theme/palettes';

const row = (label: string, control: Node, hint?: string) => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => { const c = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }); return h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), c); };
// (Olive, gold and sand are yellow or amber: no longer offered — still shown while one is the accent in use, so it can
//  be seen and changed.)
const ACCENTS: Accent[] = ['graphite', 'mono', 'teal', 'aqua', 'mint', 'coral', 'rose', 'violet'];
const RETIRED: Accent[] = ['olive', 'gold', 'sand'];
/** A background's name, by its settings id (the editor's colours per background). */
function bgName(id: string): string {
  const s = getSettings();
  if (id === 'drift' || id === 'flow' || id === 'match') return t(({ drift: 'animBgDrift', flow: 'animBgFlow', match: 'animBgMatch' } as const)[id]);
  const named = (list: unknown, key: string): string | undefined => { const x = Array.isArray(list) ? list.find((v) => v && typeof v === 'object' && (v as { id?: unknown }).id === key) as { name?: unknown } | undefined : undefined; return typeof x?.name === 'string' ? x.name.slice(0, 40) : undefined; };
  if (id.startsWith('scene:mix:')) { const e = sceneEntry(id.slice(6)); return e ? t(e.name as 'animBg') : named(s.animBgMixes, id.slice(10)) ?? t('animBgScenes'); }
  if (id.startsWith('scene:user:')) return named(s.animBgLib, id.slice(11)) ?? t('animBgMine');
  const e = id.startsWith('scene:') ? sceneEntry(id.slice(6)) : undefined;
  return e ? e.label ?? t(e.name as 'animBg') : t('animBgScenes');
}

/** A theme put in use: its own colours brought (or the accent given back), its pictures read. */
function useTheme(id: string, own: boolean): void {
  const cur = getSettings(); const next = themeById(id);
  const hasRoles = !next.classic && !!(next.dark?.roles || next.light?.roles);
  const takeOwn = own && hasRoles;
  const accent: Accent = takeOwn ? 'theme' : cur.accent === 'theme' ? (cur.accentPrev ?? 'graphite') : cur.accent;
  updateSettings({ theme: id, themeChosen: true, accent, accentPrev: takeOwn && cur.accent !== 'theme' ? cur.accent : cur.accentPrev });
  reloadThemePictures();
  // (A theme that came as a file with its interface font pair — Harbor's «font:» — brings the pair; a font of the
  // reader's own, when one is chosen, stays over it.)
  const pair = next.custom ? next.font : undefined;
  if (pair) void import('../theme/uiFont').then((m) => { if (m.UI_PAIRS.some((p) => p.id === pair) && getSettings().theme === id) updateSettings({ uiFontPair: pair === 'default' ? undefined : pair }); });
}
/** A file chosen by the reader (null when the chooser was closed). */
function pickFile(accept: string): Promise<Blob | null> {
  return new Promise((res) => {
    const f = h('input', { type: 'file', accept, style: { display: 'none' } }) as HTMLInputElement;
    f.addEventListener('change', () => { res(f.files?.[0] ?? null); f.remove(); });
    f.addEventListener('cancel', () => { res(null); f.remove(); });
    document.body.append(f); f.click();
  });
}
/** What the shared theme editor needs from this app. */
export function editorDeps(rerender: () => void): EditorDeps {
  const pc = () => document.documentElement.classList.contains('pc');
  return {
    t: (k, v) => t(k as 'appearance', v), icon, store: myStore, isPc: pc, darkTone: () => getSettings().darkTone,
    mode: () => (document.documentElement.dataset.ui === 'light' ? 'light' : 'dark'),
    blurLimit: () => { if (glassNow.blur === 'full') return null; const what = { reduced: t('glassBlurReduced'), off: t('glassBlurOff') }[glassNow.blur as 'reduced' | 'off']; const why = { chosen: t('glassBlur'), platform: t(pc() ? 'glassWhyPc' : 'glassWhyPhone'), memory: t('glassWhyMemory'), transparency: t('glassWhyTransparency'), motion: t('glassWhyMotion'), battery: t('glassWhyBattery') }[glassNow.why]; return t('editorBlurLimited', { what, why }); },
    preview: (p) => setThemePreview(p), use: (id, own) => { useTheme(id, own); rerender(); }, inUse: () => getSettings().theme ?? '',
    choose: (title, actions) => { const x = openSheet(title, t('close')); x.body.append(h('div', { class: 'te-choices' }, ...actions.map((a) => h('button', { type: 'button', class: 'dest-row te-choice' + (a.danger ? ' danger' : ''), onclick: () => { x.close(); a.run(); } }, a.icon ? icon(a.icon) : null, h('span', null, a.label))))); },
    toast: (m, k, action, ms) => toast(m, k ?? 'info', ms ?? 4200, action),
    onBack: (fn) => onBack(fn, 'editor', 'theme editor'), pickFile, saveText: (n, txt) => saveText(n, txt, 'text/plain'),
    packPictures: async () => {
      const { installed, pictureUrls } = await import('../theme/packs'); const { themeIo } = await import('../themeIo');
      const have = await installed(themeIo); const out: { id: string; asset: string; label: string; url: string }[] = [];
      for (const rec of Object.values(have)) { const urls = await pictureUrls(themeIo, rec.id); for (const a of rec.assets) if (urls[a]) out.push({ id: rec.id, asset: a, label: `${rec.name ?? rec.id} · ${a === 'bg-dark' ? t('uiDark') : a === 'bg-light' ? t('uiLight') : a}`, url: urls[a] }); }
      return out;
    },
    changed: () => rerender(),
    // (The app's Ctrl+Z listener takes the keys first, in the capture phase: the editor's stack goes in as its scope.)
    keys: (handler) => undoScope(handler),
    // (A computer's backgrounds, for the theme's colours per background.)
    backgrounds: { current: () => { const b = getSettings().animBg; return pc() && b && b !== 'off' ? b : null; }, name: bgName },
    // (A theme passed on as a file carries the interface's font pair — its name only.)
    uiFont: () => getSettings().uiFontPair ?? 'default',
    // (H20: a Base16, Kodi or Spicetify scheme — theme/importers.ts — becomes one theme of the viewer's, or one per scheme.)
    importForeign: async (text, name, save) => {
      const im = await import('../theme/importers'); if (!im.formatOf(text)) return false;
      let got; try { got = im.readForeign(text, name); } catch { toast(t('myImportForeignBad'), 'error', 6000); return true; }
      const made = got.palettes.map((p) => im.paletteTheme(p, getSettings().darkTone));
      for (const my of made) await save(my);
      toast(made.length === 1 ? t('myImported', { name: made[0].name }) : t('myImportedMany', { n: made.length })); return true;
    },
  };
}
const RESET_KEYS = ['cardSize', 'cardNames', 'uiCorners', 'uiDensity', 'wallLight', 'wallTall', 'theme', 'themeChosen', 'glassBlur', 'amoled', 'accent', 'accentCustom', 'accentPrev', 'darkTone', 'uiMode', 'uiScale', 'uiScaleFixed', 'glassRail', 'menuStyle', 'glassBattery', 'themeKeepColours', 'animBg', 'animBgLevel', 'animBgWhere', 'animBgTint', 'animBgReact', 'uiFontPair', 'uiFontOwn', 'animBgLib'] as const;
/** The wallpapers with their effects (theme/wallFx.ts) back to the theme's own — their pictures and layout kept. */
const noFx = (v: unknown): unknown => (Array.isArray(v) ? v.map((x) => { if (!x || typeof x !== 'object') return x; const o = { ...(x as Record<string, unknown>) }; delete o.fx; if (o.lt && typeof o.lt === 'object') { const lt = { ...(o.lt as Record<string, unknown>) }; delete lt.fx; o.lt = lt; } return o; }) : v);
type AnimPref = NonNullable<Settings['animBg']>; type AnimLevel = NonNullable<Settings['animBgLevel']>;
/** «Your pictures and videos» chosen in the row while none of them is the background yet: the library shown. */
let libShown = false;
/** A computer's animated background: the choice, how much it moves, a live preview and one line saying what it does
 *  now and why (paused, still). Its engine (theme/animbg.ts) is fetched only once it is chosen. A phone (`phone`):
 *  only a wallpaper of the reader's own pictures, never moving — none of the designs or scenes. */
function animRows(rerender: () => void, phone = false): (HTMLElement | null)[] {
  const s = getSettings(); const pref: AnimPref = s.animBg ?? 'off';
  // (The hint says what the choice made does; a pick's third value would be an icon, so the words go here.)
  // («Motes», «Night snowfall»: scenes of the Rust engine — core/kt-scene, loaded as wasm only when chosen; drift where it cannot load.)
  // (The scenes are many: the row offers «Scene», and the grid below it shows them all, grouped, as pictures.)
  // («Your pictures and videos»: «scene:user:<id>», drawn by the same engine path — views/bgLibrary.ts, theme/bgLib.ts.)
  const isUser = pref.startsWith('scene:user:'); const mine = isUser || libShown; if (isUser) libShown = false;
  const isSceneNow = pref.startsWith('scene:') && !isUser; const entry = isSceneNow ? sceneEntry(pref.slice(6)) : undefined;
  type Choice = 'off' | 'match' | 'drift' | 'flow' | 'scene' | 'mine';
  const what = phone ? t(mine ? 'wallPhoneHint' : 'wallOffHint') : mine ? t('animBgMineHint') : entry ? (entry.repo ? entry.label ?? t('animBgScenes') : t(entry.hint as 'animBgHint')) : isSceneNow && pref.startsWith('scene:mix:') ? t('mixMineHint') : ({ off: t('animBgHint'), match: t('animBgMatchHint'), drift: t('animBgDriftHint'), flow: t('animBgFlowHint') } as Record<string, string>)[pref] ?? t('animBgHint');
  const choices: [Choice, string][] = phone ? [['off', t('animBgOff')], ['mine', t('wallMine')]] : [['off', t('animBgOff')], ['match', t('animBgMatch')], ['drift', t('animBgDrift')], ['flow', t('animBgFlow')], ['scene', t('animBgScenes')], ['mine', t('animBgMine')]];
  const choice = row(t(phone ? 'wallRow' : 'animBg'), pickButton<Choice>(t(phone ? 'wallRow' : 'animBg'), choices, mine ? 'mine' : phone ? 'off' : isSceneNow ? 'scene' : (pref as Choice), (v) => {
    libShown = v === 'mine';
    if (v !== 'mine') updateSettings({ animBg: v === 'scene' ? (isSceneNow ? pref : 'scene:night-snowfall') : v });
    rerender();
  }, t('close')), what);
  choice.dataset.row = 'wallpaper';
  // (The library: drawn once its module is here — the row keeps its place meanwhile.)
  const lib = mine ? h('div', { class: 'row abg-grid-row', 'data-bg-lib': '' }) : null;
  if (lib) void import('./bgLibrary').then((m) => { if (lib.isConnected) m.fillLibrary(lib, rerender); });
  if (pref === 'off' || (mine && !isUser) || (phone && !isUser)) return [choice, lib];
  const grid = isSceneNow ? sceneGrid(pref.slice(6), rerender) : lib;
  const level: AnimLevel = s.animBgLevel ?? 'full';
  // (A still picture: drawn once, a computer's too — nothing to move, so no motion choice.)
  const stillPic = isUser && (Array.isArray(s.animBgLib) ? s.animBgLib : []).some((x) => { const o = x as { id?: unknown; kind?: unknown; still?: unknown } | null; return o?.id === pref.slice(11) && (o.kind === 'image' || o.still === true); });
  const levelRow = phone || stillPic ? null : row(t('animBgLevel'), pickButton(t('animBgLevel'), [['full', t('animBgFull')], ['reduced', t('animBgReduced')], ['still', t('animBgStill')]], level, (v) => { updateSettings({ animBgLevel: v as AnimLevel }); rerender(); }, t('close')), level === 'full' ? t('animBgHint') : t(level === 'reduced' ? 'animBgReducedHint' : 'animBgStillHint'));
  // (A scene: where it shows, whether the app's colours follow it, how much it answers the mouse.)
  const scene = pref.startsWith('scene:');
  const where = s.animBgWhere === 'sidebar' && phone ? 'whole' : s.animBgWhere ?? 'whole'; const react = s.animBgReact ?? 'subtle';
  type Where = NonNullable<Settings['animBgWhere']>;
  const wheres: [Where, string][] = [['whole', t('animBgWhole')], ['content', t('animBgContent')], ...(phone ? [] : [['sidebar', t('wallWhereSide')]] as [Where, string][]), ['home', t('wallWhereHome')]];
  // (A wallpaper of the reader's own: another of the library for light mode, and for an upright window.)
  const items = isUser ? (Array.isArray(s.animBgLib) ? s.animBgLib : []).map((x) => x as { id?: unknown; name?: unknown }).filter((x): x is { id: string; name: string } => typeof x?.id === 'string' && typeof x.name === 'string') : [];
  const other = (key: 'wallLight' | 'wallTall', label: string, hint: string): HTMLElement | null => {
    if (items.length < 2) return null; const cur = items.some((x) => x.id === s[key]) ? (s[key] as string) : '';
    const r = row(label, pickButton(label, [['', t('wallSame')], ...items.map((x) => [x.id, x.name] as [string, string])], cur, (v) => { updateSettings({ [key]: v || undefined }); rerender(); }, t('close')), hint);
    r.dataset.row = key; return r;
  };
  const sceneRows = scene ? [
    row(t('animBgWhereRow'), pickButton(t('animBgWhereRow'), wheres, where, (v) => { updateSettings({ animBgWhere: v }); rerender(); }, t('close')), t(isUser ? 'wallWhereHint' : 'animBgWhereHint')),
    other('wallLight', t('wallLightRow'), t('wallLightHint')), other('wallTall', t('wallTallRow'), t('wallTallHint')),
    toggle(t('animBgTintRow'), s.animBgTint === true, (v) => { updateSettings({ animBgTint: v }); rerender(); }, t('animBgTintHint')),
    isUser ? null : row(t('animBgReactRow'), pickButton(t('animBgReactRow'), [['off', t('animBgReactOff')], ['subtle', t('animBgReactSubtle')], ['lively', t('animBgReactLively')]], react, (v) => { updateSettings({ animBgReact: v as 'off' | 'subtle' | 'lively' }); rerender(); }, t('close')), t('animBgReactHint')),
  ] : [];
  const box = h('div', { class: 'abg-preview', role: 'img', 'aria-label': t('animBgPreview') }, h('div', { class: 'abg-sample' }, h('b', null, t('animBgSample')), h('small', null, t('animBgSampleDim'))));
  const now = h('small', { class: 'src abg-now', 'aria-live': 'polite' });
  void import('../theme/animbg').then((m) => {
    if (!box.isConnected) return;
    const html = document.documentElement; const kind = m.kindFor(pref, html.dataset.theme, html.dataset.anim);
    if (!kind) { box.hidden = true; now.textContent = t('animBgNone'); return; }
    m.previewAnimBg(box, kind);   // (taken down by itself once its box is off the page)
    const say = (): void => {
      const st = m.animState(); const lv = getSettings().animBgLevel ?? 'full';
      now.textContent = phone || stillPic ? t(st.fallback ? (phone ? 'wallMissingNow' : 'animBgSceneFallback') : 'wallStillNow') : st.fallback ? t('animBgSceneFallback') : st.paused ? t(({ hidden: 'animBgPausedHidden', focus: 'animBgPausedFocus', video: 'animBgPausedVideo', fullscreen: 'animBgPausedFull' } as const)[st.paused])
        : lv === 'still' ? t('animBgStillChosen') : st.still ? t(({ motion: 'animBgStillMotion', battery: 'animBgStillBattery', slow: 'animBgStillSlow' } as const)[st.still])
        : t(lv === 'reduced' ? 'animBgMovingReduced' : 'animBgMoving');
    };
    whileOn(now, m.watchAnim, say); say();
  });
  return [choice, grid, levelRow, ...sceneRows, h('div', { class: 'row abg-row' }, box, now)];
}

/** The interface's shape over any theme's: its corners, and (a computer's) its spacing — a phone keeps the theme's,
 *  so nothing there falls under a finger's 48 px. Unset: the theme's own (settings.ts applyChrome, styles/tools.css). */
function lookRows(rerender: () => void, pc: boolean): HTMLElement[] {
  const s = getSettings();
  type Corners = 'theme' | NonNullable<Settings['uiCorners']>; type Density = 'theme' | NonNullable<Settings['uiDensity']>;
  const corners = row(t('uiCornersRow'), pickButton<Corners>(t('uiCornersRow'), [['theme', t('uiTheme')], ['square', t('uiCornersSquare')], ['subtle', t('uiCornersSubtle')], ['round', t('uiCornersRound')], ['pill', t('uiCornersPill')]], s.uiCorners ?? 'theme', (v) => { updateSettings({ uiCorners: v === 'theme' ? undefined : v }); rerender(); }, t('close')), t('uiCornersHint'));
  corners.dataset.row = 'corners';
  const cards = cardRows();
  if (!pc) return [corners, ...cards];
  const density = row(t('uiDensityRow'), pickButton<Density>(t('uiDensityRow'), [['theme', t('uiTheme')], ['comfortable', t('editorComfortable')], ['compact', t('editorCompact')]], s.uiDensity ?? 'theme', (v) => { updateSettings({ uiDensity: v === 'theme' ? undefined : v }); rerender(); }, t('close')), t('uiDensityHint'));
  density.dataset.row = 'density';
  return [corners, density, ...cards];
}
/** The posters' size and whether their names are written under them, with a few cards that follow at once. */
function cardRows(): HTMLElement[] {
  const s = getSettings(); const box = h('div', { class: 'card-look', 'data-row': 'cards' }); const demo = h('div', { class: 'kc-row card-demo', 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, () => h('span', { class: 'kc kc-poster kc-text kc-skel' }, h('span', { class: 'kc-pic' }), h('span', { class: 'kc-title' }, h('span', { class: 'kc-skel-bar' })))));
  void import('../ui/valueSlider').then((V) => box.prepend(V.valueSlider({ label: t('cardSize'), min: 70, max: 140, step: 5, value: s.cardSize ?? 100, def: 100, format: V.fmt.pct, onInput: (v) => document.documentElement.style.setProperty('--card-scale', String(v / 100)), onChange: (v) => { updateSettings({ cardSize: v === 100 ? undefined : v }); window.dispatchEvent(new Event('resize')); } }).el));
  box.append(demo); return [box, toggle(t('cardNames'), s.cardNames !== false, (v) => updateSettings({ cardNames: v ? undefined : false }))];
}

/** The scenes as a grid of pictures, grouped; each drawn once by the engine (theme/sceneThumbs.ts) and kept. A radio
 *  group: the chosen one marked, Tab reaches it, the arrow keys move between them. */
function sceneGrid(current: string, rerender: () => void): HTMLElement {
  const tiles: HTMLButtonElement[] = [];
  const pick = (id: string): void => { updateSettings({ animBg: `scene:${id}` }); rerender(); };
  const tile = (id: string, name: string, hint: string): HTMLButtonElement => {
    const on = id === current;
    const b = h('button', { type: 'button', class: 'abg-tile' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on ? 'true' : 'false', tabindex: on ? '0' : '-1', 'data-scene': id, title: hint, onclick: () => pick(id) },
      h('span', { class: 'abg-thumb' }), h('span', { class: 'abg-name', dir: 'auto' }, name)) as HTMLButtonElement;
    tiles.push(b); return b;
  };
  const group = (gr: SceneGroup) => h('div', { class: 'abg-group' }, h('div', { class: 'abg-group-title' }, t(gr.key as 'animBg')),
    h('div', { class: 'abg-tiles' }, ...gr.scenes.map((sc) => tile(sc.id, t(sc.name as 'animBg'), t(sc.hint as 'animBg')))));
  // (The reader's own mixes: «Mix your own» first, then each saved one — read, cleaned, once the mixer's module is here.)
  const mineTitle = h('div', { class: 'abg-group-title' }, t('animBgGroupMine'));
  const mixer = () => import('./mixer');
  const newCard = h('button', { type: 'button', class: 'abg-tile abg-mix-new', 'data-mix-new': '', title: t('mixNewHint'), onclick: () => void mixer().then((x) => x.openMixer(rerender)) },
    h('span', { class: 'abg-thumb abg-plus' }, icon('plus')), h('span', { class: 'abg-name' }, t('mixNew')));
  const mineTiles = h('div', { class: 'abg-tiles' }, newCard);
  const mineActs = h('div', { class: 'abg-mix-acts', hidden: true });
  // (The repository's scenes, after the built-in ones: filled from the kept list once its module is here.)
  const repoTiles = h('div', { class: 'abg-tiles' }); const repoGroup = h('div', { class: 'abg-group abg-repo' }, h('div', { class: 'abg-group-title' }, t('animBgGroupRepo')), repoTiles);
  const groups = [...SCENE_GROUPS.map(group), ...MIX_GROUPS.map(group), h('div', { class: 'abg-group abg-mine' }, mineTitle, mineTiles, mineActs)];
  const grid = h('div', { class: 'abg-grid', role: 'radiogroup', 'aria-label': t('animBgScenes'), onkeydown: (e: KeyboardEvent) => {
    const i = tiles.indexOf(document.activeElement as HTMLButtonElement); if (i < 0) return;
    const rtl = document.documentElement.dir === 'rtl'; const fwd = ['ArrowDown', rtl ? 'ArrowLeft' : 'ArrowRight']; const back = ['ArrowUp', rtl ? 'ArrowRight' : 'ArrowLeft'];
    const j = fwd.includes(e.key) ? (i + 1) % tiles.length : back.includes(e.key) ? (i - 1 + tiles.length) % tiles.length : e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : -1;
    if (j < 0) return; e.preventDefault(); tiles[i].tabIndex = -1; tiles[j].tabIndex = 0; tiles[j].focus();
  } }, ...groups);
  if (!tiles.some((b) => b.tabIndex === 0) && tiles[0]) tiles[0].tabIndex = 0;
  // (The pictures: drawn one after another once the grid is on the page — the saved mixes' tiles added first.)
  void Promise.all([import('../theme/sceneThumbs'), import('../theme/sceneMix'), import('../theme/sceneRepo')]).then(async ([m, mx, sr]) => {
    // (Repository scenes: a newer engine needed — «needs the app update», not chosen; not downloaded yet — its catalogue
    //  colours as the picture, fetched when chosen; «New» until shown once.)
    const cat = await sr.keptScenes().catch(() => null); const list = await sr.listRepoScenes(cat).catch(() => []); const have = await sr.installedScenes();
    const fresh = new Set(sr.newScenes(cat)); const lang = getLang(); const light = document.documentElement.dataset.ui === 'light';
    for (const e of list) {
      const b = tile(e.id, sr.nameOfScene(e, lang), sr.engineOk(e) ? (have[e.id] ? sr.nameOfScene(e, lang) : t('sceneToDownload')) : t('sceneNeedsApp'));
      b.dataset.repo = '1';
      if (fresh.has(e.id)) b.querySelector('.abg-name')?.append(h('span', { class: 'tg-new' }, t('themeNew')));
      if (!sr.engineOk(e)) { b.disabled = true; b.classList.add('needs-app'); b.append(h('small', { class: 'src abg-needs' }, t('sceneNeedsApp'))); }
      if (!have[e.id] || !sr.engineOk(e)) { const c = (light ? e.preview.light : e.preview.dark) ?? e.preview.dark ?? e.preview.light ?? ['#283048', '#141828']; const th = b.querySelector<HTMLElement>('.abg-thumb'); if (th) { th.style.backgroundImage = `linear-gradient(180deg, ${c.join(', ')})`; th.classList.add('drawn'); } b.dataset.still = '1'; }
      repoTiles.append(b);
    }
    // (Only when there are some: in its place after the built-in groups.)
    if (list.length) grid.insertBefore(repoGroup, grid.children[SCENE_GROUPS.length] ?? null);
    if (fresh.size) { const seen = new Set(getSettings().seenScenes ?? []); fresh.forEach((x) => seen.add(x)); updateSettings({ seenScenes: [...seen] }); }
    const mine = mx.savedMixes();
    mineTitle.textContent = mine.length ? t('animBgGroupMineN', { n: localDigits(mine.length) }) : t('animBgGroupMine');
    for (const x of mine) mineTiles.append(tile(`mix:${x.id}`, x.name, t('mixMineHint')));
    // (The chosen one a saved mix: what can be done with it, under the group.)
    const cur = current.startsWith('mix:') ? mine.find((x) => `mix:${x.id}` === current) : undefined;
    if (cur) {
      const act = (ic: string, label: string, run: () => void, cls = '') => h('button', { type: 'button', class: 'btn tonal small' + cls, onclick: run }, icon(ic), label);
      mineActs.append(act('pen', t('mixEdit'), () => void mixer().then((x) => x.openMixer(rerender, cur))), act('type', t('mixRename'), () => void mixer().then((x) => x.renameMix(cur.id, rerender))), act('trash', t('mixDelete'), () => void mixer().then((x) => x.deleteMix(cur.id, rerender)), ' danger'));
      mineActs.hidden = false;
    }
    if (!tiles.some((b) => b.tabIndex === 0) && tiles[0]) tiles[0].tabIndex = 0;
    await new Promise((r) => requestAnimationFrame(r));
    for (const b of tiles) {
      if (!grid.isConnected) break;
      if (b.dataset.still) continue;
      const url = await m.sceneThumb(b.dataset.scene!); const th = b.querySelector<HTMLElement>('.abg-thumb'); if (!th) continue;
      th.style.backgroundImage = url.startsWith('gradient:') ? url.slice(9) : `url("${url}")`; th.classList.add('drawn');
    }
  });
  return h('div', { class: 'row abg-grid-row' }, grid);
}

/** Repository themes not seen yet (the gallery's «New»), filled from the kept list. */
const freshThemes = new Set<string>();
/** How many repository themes and (a computer's) wallpapers are new, the theme set refreshed. */
async function freshNow(pc: boolean): Promise<number> {
  try {
    const { readCatalog } = await import('../catalog'); const io = await import('../themeIo');
    const ix = (await readCatalog('themes/themes.json', io.checkThemeIndex, { offlineOnly: true })).data;
    const { installed } = await import('../theme/packs'); const have = await installed(io.themeIo);
    freshThemes.clear(); for (const id of io.newThemes(ix, getSettings().seenThemes)) if (!have[id]) freshThemes.add(id);
    let n = freshThemes.size;
    if (pc) { const sc = await import('../theme/sceneRepo'); const cat = await sc.keptScenes().catch(() => null); n += sc.newScenes(cat).length; }
    return n;
  } catch { return 0; }
}
/** A computer: the menu as the side panel (icons and names) or as a slim floating rail of icons — a segmented choice,
 *  switched at once (the shell only changes a class; nothing is rebuilt), kept with the settings. */
function menuStyleRow(rerender: () => void): HTMLElement {
  const cur = getSettings().menuStyle === 'rail' ? 'rail' : 'panel';
  const opts: ['panel' | 'rail', string, string][] = [['panel', t('menuStylePanel'), 'sidebar'], ['rail', t('menuStyleRail'), 'railFloat']];
  const seg = h('div', { class: 'segmented menu-style-seg', role: 'radiogroup', 'aria-label': t('menuStyle') }, ...opts.map(([v, label, ic]) => h('button', { type: 'button', role: 'radio', 'data-menu-style': v, 'aria-checked': String(cur === v), 'aria-pressed': String(cur === v), tabindex: cur === v ? '0' : '-1',
    onclick: () => { updateSettings({ menuStyle: v === 'rail' ? 'rail' : undefined }); rerender(); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-menu-style="${v}"]`)?.focus()); } }, icon(ic), h('span', null, label))));
  // (A radio group: the arrow keys move the choice.)
  seg.addEventListener('keydown', (e: KeyboardEvent) => { if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); const b = seg.querySelector<HTMLElement>(`[data-menu-style="${cur === 'rail' ? 'panel' : 'rail'}"]`); b?.click(); });
  return h('div', { class: 'row menu-style-row' }, h('span', null, t('menuStyle'), h('small', { class: 'src' }, t('menuStyleHint'))), seg);
}
/** The colours chosen, seen at once: a small sample in the app's own parts (text, a button, a chosen chip, a switch, a
 *  bar), drawn with the live colours — it changes the moment a theme, the accent or «AMOLED black» does. Only a picture:
 *  nothing in it can be reached or pressed. */
function themePreviewRow(): HTMLElement {
  const sw = h('input', { type: 'checkbox', checked: true, tabindex: '-1', 'aria-hidden': 'true' });
  return h('div', { class: 'row theme-preview-row' }, h('span', null, t('themePreview')),
    h('div', { class: 'theme-preview', role: 'img', 'aria-label': t('themePreview'), inert: '' },
      h('b', { class: 'tp-title' }, t('themePreviewTitle')), h('small', { class: 'src tp-text' }, t('themePreviewText')),
      h('div', { class: 'tp-row' }, h('span', { class: 'btn primary small tp-btn' }, icon('play'), t('play')), h('span', { class: 'chip small on tp-chip' }, t('themePreviewChip')), h('label', { class: 'tp-switch switch-row' }, sw)),
      h('div', { class: 'task-bar tp-bar' }, h('i', { style: { width: '62%' } }))));
}
/** «Colours from the wallpaper» (Material You): the phone's own accent, Android 12+ only — the row stays hidden where
 *  the phone gives none. */
function materialYouRow(rerender: () => void): HTMLElement | null {
  if (nativePlatform() !== 'android') return null;
  const box = h('div', { class: 'material-you-row', hidden: true });
  void import('../theme/materialYou').then(async (m) => {
    if (!(await m.materialYouAvailable())) return;
    box.replaceChildren(toggle(t('matYouRow'), !!getSettings().materialYou, (v) => { void m.setMaterialYou(v).then((ok) => { if (!ok) toast(t('materialYouNone'), 'error'); rerender(); }); }, t('materialYouHint')));
    box.hidden = false;
  });
  return box;
}
/** «Interface font»: the font pairs and the reader's own fonts (views/uiFontGrid.ts, loaded when opened). */
function uiFontRow(): HTMLElement {
  const label = h('span', { class: 'pick-label', dir: 'auto' }); const grid = () => import('./uiFontGrid');
  const paint = () => void grid().then((m) => { label.textContent = m.uiFontNow(); }); paint();
  const r = row(t('uifRow'), h('button', { type: 'button', class: 'pick-btn', 'data-row': 'uifont', 'aria-haspopup': 'dialog', onclick: () => void grid().then((m) => m.openUiFontSheet(paint)) }, label, icon('chevronDown')), t('uifRowHint'));
  r.dataset.keys = t('uifKeys'); return r;
}
export function appearanceCard(rerender: () => void): HTMLElement {
  const s = getSettings(); const def = themeById(s.theme);
  const pc = document.documentElement.classList.contains('pc');
  const ed = editorDeps(rerender);
  const editor = () => import('../theme/editor');
  const ownColours = !def.classic && !!(def.dark?.roles || def.light?.roles);
  const gallery = themeGalleryLive({
    t: (k, v) => t(k as 'appearance', v), icon, formatBytes, io: themeIo,
    current: () => { const x = getSettings(); return { theme: themeById(x.theme).id, mode: document.documentElement.dataset.ui === 'light' ? 'light' : 'dark', darkTone: x.darkTone }; },
    // (A theme with colours of its own brings them — a theme of the reader's, as it was saved.)
    choose: (id) => { const n = themeById(id); useTheme(id, !(n.custom && n.followsAccent)); rerender(); },
    sheet: (title, onClose) => { const x = openSheet(title, t('close'), { onClose }); return { body: x.body, close: x.close }; },
    toast: (m, k, action, ms) => toast(m, k ?? 'info', ms ?? 4200, action),
    mine: { customise: (id) => void editor().then((m) => { m.myThemes(myStore); m.customise(ed, id); }), menu: (id) => void editor().then((m) => { m.myThemes(myStore); m.mineMenu(ed, id); }), importTheme: () => void editor().then((m) => { m.myThemes(myStore); return m.importFile(ed); }),
      // (H20: what a file may be — the app's own themes and three other programs' colour schemes.)
      importKinds: () => t('myImportKinds') },
    fresh: () => freshThemes,
    shown: (ids) => { const seen = new Set(getSettings().seenThemes ?? []); ids.forEach((x) => seen.add(x)); updateSettings({ seenThemes: [...seen] }); ids.forEach((x) => freshThemes.delete(x)); },
    mineLoader: async (id) => { const { minePictureUrls, loadMine } = await import('../theme/custom'); const my = loadMine(myStore).find((x) => x.id === id); return my ? minePictureUrls(myStore.io, my) : {}; },
  });
  const blurNow = { full: t('glassBlurFull'), reduced: t('glassBlurReduced'), off: t('glassBlurOff') }[glassNow.blur];
  const why = { chosen: '', platform: t(pc ? 'glassWhyPc' : 'glassWhyPhone'), memory: t('glassWhyMemory'), transparency: t('glassWhyTransparency'), motion: t('glassWhyMotion'), battery: t('glassWhyBattery') }[glassNow.why];
  const glassHint = def.classic ? t('glassClassicHint') : (s.glassBlur ?? 'auto') === 'auto' ? t('glassAutoNow', { what: blurNow, why }) : t('glassBlurHint');
  const swatches = h('div', { class: 'accent-swatches' },
    ownColours ? h('button', { type: 'button', class: 'swatch theme' + (s.accent === 'theme' ? ' on' : ''), 'data-accent': 'theme', 'aria-label': t('accentTheme'), title: t('accentTheme'), style: { '--sw': (def.dark ?? def.light)!.roles!.primary } }) : null,
    ...[...ACCENTS, ...RETIRED.filter((a) => s.accent === a)].map((a) => h('button', { type: 'button', class: 'swatch' + (s.accent === a ? ' on' : ''), 'data-accent': a, 'aria-label': a, onclick: () => { updateSettings({ accent: a, materialYou: false }); rerender(); } })),
    // (P15: only the cool and neutral accents above — no free-form colour. One chosen before stays shown, as it is,
    // while it is in use, so it can be seen and changed.)
    s.accent === 'custom' ? h('span', { class: 'swatch custom-kept on', 'data-accent': 'custom', role: 'img', 'aria-label': s.accentCustom, title: s.accentCustom, style: { '--sw': s.accentCustom } }) : null);
  const themeSwatch = swatches.querySelector<HTMLElement>('.swatch.theme'); if (themeSwatch) themeSwatch.onclick = () => { updateSettings({ accent: 'theme', accentPrev: getSettings().accent === 'theme' ? getSettings().accentPrev : getSettings().accent }); rerender(); };
  const followsTone = def.classic || !!def.followsAccent && !def.force && !def.dark?.surfaces;
  // (Repository themes and wallpapers not seen yet: «New» on them, a dot on this card's title — from the kept lists, no network.)
  const dot = h('span', { class: 'new-dot', role: 'img', 'aria-label': t('newDot'), title: t('newDot'), hidden: true });
  void freshNow(pc).then((n) => {
    dot.hidden = !n; (gallery as HTMLElement & { redraw?: () => void }).redraw?.();
    // (The settings' side list on a computer: its Appearance entry carries the dot too.)
    document.querySelectorAll<HTMLElement>('[data-sec="appearance"]').forEach((b) => { const d = b.querySelector('.new-dot'); if (n && !d) b.append(h('i', { class: 'new-dot', 'aria-hidden': 'true' })); else if (!n) d?.remove(); });
  });
  return h('section', { class: 'card', id: 'appearance' }, h('h3', null, t('appearance'), dot),
    h('p', { class: 'hint' }, t(pc ? 'themeGalleryHintPc' : 'themeGalleryHint')),
    gallery,
    def.classic ? null : row(t('glassBlur'), pickButton(t('glassBlur'), [['auto', t('glassBlurAuto')], ['full', t('glassBlurFull'), t('glassBlurFullHint')], ['reduced', t('glassBlurReduced'), t('glassBlurReducedHint')], ['off', t('glassBlurOff'), t('glassBlurOffHint')]], (s.glassBlur ?? 'auto') as BlurPref, (v) => { updateSettings({ glassBlur: v }); rerender(); }, t('close')), glassHint),
    !def.classic && !pc ? toggle(t('glassBattery'), s.glassBattery !== false, (v) => { updateSettings({ glassBattery: v }); rerender(); }, t('glassBatteryHint')) : null,
    pc ? menuStyleRow(rerender) : null,
    !def.classic && pc ? toggle(t('glassRail'), s.glassRail !== false, (v) => updateSettings({ glassRail: v }), t('glassRailHint')) : null,
    pc ? toggle(t('hpRow'), s.hoverPreview !== false, (v) => updateSettings({ hoverPreview: v }), t('hpHint')) : null,
    ...animRows(rerender, !pc),
    ...lookRows(rerender, pc),
    def.force ? row(t('uiMode'), h('span', { class: 'src' }, t(def.force === 'dark' ? 'themeDarkOnly' : 'themeLightOnly'))) : row(t('uiMode'), pickButton(t('uiMode'), [['system', t('uiSystem')], ['light', t('uiLight')], ['dark', t('uiDark')]], s.uiMode, (v) => { updateSettings({ uiMode: v as UiMode }); rerender(); }, t('close')), t('uiModeHint')),
    // («AMOLED black»: a phone's and a computer's; over the dark tone, which it makes needless while on.)
    def.force === 'light' ? null : h('label', { class: 'row switch-row amoled-row' }, h('span', null, t('amoledBlack'), h('small', { class: 'src' }, t('amoledBlackHint'))), h('input', { type: 'checkbox', role: 'switch', class: 'amoled-switch', checked: !!s.amoled, onchange: (e: Event) => { updateSettings({ amoled: (e.target as HTMLInputElement).checked || undefined }); rerender(); } })),
    followsTone && !s.amoled ? row(t('darkTone'), pickButton(t('darkTone'), [['default', t('darkToneDefault')], ['grey', t('darkToneGrey')], ['black', t('darkToneBlack')]], s.darkTone, (v) => { updateSettings({ darkTone: v as DarkTone }); rerender(); }, t('close'))) : null,
    row(t('accent'), swatches, ownColours ? t('accentThemeHint') : undefined),
    materialYouRow(rerender),
    uiFontRow(),
    themePreviewRow(),
    h('div', { class: 'row' }, h('span', null, t('appearanceReset'), h('small', { class: 'src' }, t('appearanceResetHint'))), h('button', { type: 'button', class: 'btn text small', onclick: () => {
      const cur = getSettings(); const before = Object.fromEntries(RESET_KEYS.map((k) => [k, cur[k]])) as Partial<Settings>;
      updateSettings({ theme: DEFAULT_THEME, themeChosen: undefined, glassBlur: 'auto', amoled: undefined, accent: 'graphite', accentCustom: '#7fb8ff', accentPrev: undefined, darkTone: 'default', uiMode: 'system', uiScale: 100, uiScaleFixed: undefined, glassRail: undefined, menuStyle: undefined, glassBattery: undefined, themeKeepColours: undefined, animBg: undefined, animBgLevel: undefined, animBgWhere: undefined, animBgTint: undefined, animBgReact: undefined, uiFontPair: undefined, uiFontOwn: undefined, uiCorners: undefined, uiDensity: undefined, cardSize: undefined, cardNames: undefined, wallLight: undefined, wallTall: undefined, animBgLib: noFx(cur.animBgLib) as unknown[] | undefined }); reloadThemePictures(); rerender();
      toast(t('appearanceResetDone'), 'info', 6000, { label: t('undo'), run: () => { updateSettings(before); reloadThemePictures(); rerender(); } });
    } }, icon('refresh'), t('appearanceReset'))),
    def.by ? h('div', { class: 'row theme-credit' }, h('span', null, t('themeBy', { who: def.by }), h('small', { class: 'src' }, t('themeLicence'))), h('button', { type: 'button', class: 'btn text small', onclick: () => void import('./licences').then((m) => m.licencesSheet()) }, icon('info'), t('licenses'))) : null);
}
