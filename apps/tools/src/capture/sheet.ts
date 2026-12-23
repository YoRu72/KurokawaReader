// Capture — the player's sheet (a bottom sheet on a phone, a side panel on a computer): the preset, how many, what to
// make (stills, a grid, both, GIFs), the filters, the subtitles (hidden or drawn in; a file chosen when the video has
// none), the format and width, the names (with a live example of the first one), where to save (a computer: a typed
// path and Browse; a phone: a chosen folder) with «Make a folder for this batch» on by default; «Preview picks» shows
// the frames proposed — tap to leave one out, hold or right-click to re-roll or nudge it —, then «Save», with its
// progress and a result line. While the episode is still downloading, the run is queued and waits for it.
import { h, icon, iconButton, openSheet, toast, onLongPress, pickButton } from '../ui/dom';
import { pushLayer } from '../ui/backstack';
import { menuCards } from '../views/menuCards';
import { t, countLabel, countNum, getLang } from '../i18n';
/** A count inside a string that names what it counts: «العدد: 12» in Arabic, the bare number elsewhere. */
const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));
import { getSettings, updateSettings } from '../settings';
import { allPresets, cleanRecipe, savePreset, removePreset, DEFAULT_RECIPE, type Recipe } from './recipe';
import { batchNames, parseEpisode } from './naming';
import { GRID_PRESETS, GRID_BACKGROUNDS, type GridPreset } from './grid';
import { captureIO } from './io';
import { prepare, previewTiles, enqueue, pickOptions, timeLabel, estimateAll, type CaptureSource, type CaptureJob, type PreparedPicks } from './job';
import { formatBytes } from '../i18n';
import { nudge, freshStills, nextSeed } from './pick';
import { gifControls } from './gifControls';
import { cleanLook } from './gifLook';
import type { Pick } from './types';

export interface CaptureCtx { source: CaptureSource; video: HTMLVideoElement; hasSubtitle: boolean; /** The picks shown on the player's seek bar (null: none). */ marks?(times: number[] | null): void; /** Jump the player to a time. */ seek?(t: number): void; /** The player's A–B segment, when set. */ ab?: { a: number; b: number } | null; /** The player left (what comes next is not over it). */ leave?(): void }
const isPc = () => document.documentElement.classList.contains('pc');
let openClose: (() => void) | null = null;

export function openCapture(ctx: CaptureCtx): void {
  openClose?.();
  const io = captureIO(); const store = getSettings().capture; const presets = allPresets(store);
  let r: Recipe = cleanRecipe(store?.last ?? presets.find((p) => p.id === store?.lastPreset)?.recipe ?? DEFAULT_RECIPE);
  let presetId = store?.lastPreset ?? 'b:stills'; let seed = nextSeed();
  let prep: PreparedPicks | null = null; let picks: Pick[] = []; /** Moments shown in this sheet (Tools 0.24.4: «Pick again» never shows one twice until none is left). */ let shown: number[] = []; let busy = false; let cancelled = false; const tileUrls = new Map<number, string>();
  let job: CaptureJob | null = null; let unJob: (() => void) | null = null;
  const streaming = !!ctx.source.stream && !ctx.source.stream.complete();
  const remember = () => updateSettings({ capture: { ...(getSettings().capture ?? { presets: [] }), presets: getSettings().capture?.presets ?? [], last: r, lastPreset: presetId } });
  const set = (p: Partial<Recipe>) => { r = cleanRecipe({ ...r, ...p }); remember(); draw(); };

  // ---- the frame: a side panel on a computer, a sheet on a phone
  const title = t('capTitle'); let body: HTMLElement, actions: HTMLElement, close: () => void;
  const cleanup = () => { cancelled = true; ctx.marks?.(null); unJob?.(); for (const u of tileUrls.values()) URL.revokeObjectURL(u); tileUrls.clear(); openClose = null; document.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && panel?.isConnected && !document.querySelector('.sheet')) { e.preventDefault(); e.stopPropagation(); close(); } };
  let panel: HTMLElement | null = null;
  const side = isPc() || window.innerWidth > window.innerHeight;
  if (side) {
    body = h('div', { class: 'cap-body' }); actions = h('div', { class: 'cap-actions' });
    panel = h('aside', { class: 'kt-cap-panel' + (isPc() ? '' : ' phone'), role: 'dialog', 'aria-label': title, onpointerdown: (e: Event) => e.stopPropagation(), onclick: (e: Event) => e.stopPropagation() },
      h('div', { class: 'cap-head' }, h('h3', null, title), iconButton('close', t('close'), () => close())), body, actions);
    const unLayer = pushLayer({ kind: 'overlay', name: 'capture panel', back: () => { close(); return true; }, on: () => !!panel?.isConnected });
    close = () => { unLayer(); panel?.remove(); cleanup(); };
    document.body.append(panel); document.addEventListener('keydown', onKey, true);
  } else {
    const sh = openSheet(title, t('close'), { onClose: () => cleanup() }); sh.el.classList.add('cap-sheet'); body = sh.body; actions = sh.actions; close = sh.close; actions.classList.add('cap-actions');
  }
  openClose = close;

  // ---- small controls
  const sw = (label: string, on: boolean, fn: (v: boolean) => void, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => fn((e.target as HTMLInputElement).checked) }));
  const seg = <T extends string>(label: string, opts: [T, string][], v: T, fn: (x: T) => void) => h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, label), h('div', { class: 'segmented', role: 'group', 'aria-label': label }, ...opts.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === v), onclick: () => fn(k) }, l))));
  const stepper = (label: string, v: number, lo: number, hi: number, fn: (x: number) => void, step = 1) => h('div', { class: 'row cap-steprow' }, h('span', null, label), h('div', { class: 'cap-step', dir: 'ltr' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capLess')} — ${label}`, disabled: v <= lo, onclick: () => fn(Math.max(lo, v - step)) }, '−'), h('output', { 'aria-live': 'polite' }, String(v)), h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capMore')} — ${label}`, disabled: v >= hi, onclick: () => fn(Math.min(hi, v + step)) }, '+')));
  const group = (label: string, ...kids: (HTMLElement | null | false)[]) => h('section', { class: 'cap-group' }, h('h4', null, label), ...kids.filter((x): x is HTMLElement => !!x));

  async function editGif(): Promise<void> {
    const at = ctx.ab ?? { a: ctx.video.currentTime || 0 }; const own = ctx.source.subtitle; const late = own?.ass ? own.delay ?? 0 : 0; const { sourceCues } = await import('./job'); const cues = own ? sourceCues(ctx.source).filter((c) => !c.sign).map((c) => ({ start: c.start + late, end: c.end + late, text: c.text })) : undefined;
    const { openGif } = await import('../gif/open'); await openGif({ files: [ctx.source.src], name: ctx.source.name, ...at, cues }, t('gifMakeWhy'), () => { close(); ctx.leave?.(); });
  }
  const srcW = () => prep?.probe.width || ctx.video.videoWidth || 0;
  const firstName = () => { const ep = parseEpisode(ctx.source.name); const tm = picks.find((p) => !p.off)?.t ?? ctx.video.currentTime ?? 0; return batchNames(r.naming, [tm], r.stills ? r.format : r.grid_.format, { name: ctx.source.name, custom: r.naming.custom, show: ctx.source.meta?.show ?? ep.show, ep: ctx.source.meta?.ep ?? ep.ep, date: new Date().toISOString().slice(0, 10) }, [])[0]; };
  const example = h('p', { class: 'cap-example', dir: 'auto' });
  const paintExample = () => { example.textContent = t('capNameExample', { name: firstName() }); };

  const presetRow = () => {
    const opts = allPresets(getSettings().capture).map((p) => [p.id, p.builtin ? t(p.name as 'capPresetStills') : p.name] as [string, string]);
    const pb = pickButton(t('capPreset'), opts, opts.some((o) => o[0] === presetId) ? presetId : opts[0][0], (id) => { const p = allPresets(getSettings().capture).find((x) => x.id === id); if (!p) return; presetId = id; r = cleanRecipe({ ...p.recipe, dest: r.dest, subFile: r.subFile }); remember(); prep = null; picks = []; drawPreview(); draw(); }, t('close'));
    const own = !presetId.startsWith('b:');
    return h('div', { class: 'row cap-presets' }, h('span', null, t('capPreset')), pb,
      iconButton('bookmarkAdd', t('capPresetSave'), () => askName()),
      own ? iconButton('delete', t('capPresetDelete'), () => { updateSettings({ capture: removePreset(getSettings().capture, presetId) }); presetId = 'b:stills'; remember(); draw(); }) : null);
  };
  const askName = () => {
    const sh = openSheet(t('capPresetSave'), t('close'), { stack: true }); const inp = h('input', { type: 'text', class: 'cap-text', 'aria-label': t('capPresetNamePrompt'), placeholder: t('capPresetNamePrompt') }) as HTMLInputElement;
    sh.body.append(h('label', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capPresetNamePrompt')), inp));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const name = inp.value.trim(); if (!name) { inp.focus(); return; } const st = savePreset(getSettings().capture, name, r); presetId = st.lastPreset ?? presetId; updateSettings({ capture: { ...st, last: r } }); sh.close(); toast(t('capPresetSaved', { name })); draw(); } }, t('capSave')));
    setTimeout(() => inp.focus(), 50);
  };
  const chooseSub = async () => {
    const d = window.kurokawaTools as unknown as { pickFile?(o: unknown): Promise<unknown> } | undefined; const p = (await import('../native')).ktPlugin() as unknown as { pickFile?(o: unknown): Promise<{ paths?: string[] }> } | null;
    let path = ''; try { const x = d?.pickFile ? await d.pickFile({ filters: [{ name: 'Subtitles', extensions: ['ass', 'ssa', 'srt', 'vtt'] }] }) : await p?.pickFile?.({}); path = typeof x === 'string' ? x : Array.isArray(x) ? String(x[0] ?? '') : (x as { paths?: string[]; path?: string } | null)?.paths?.[0] ?? (x as { path?: string } | null)?.path ?? ''; } catch { /* cancelled */ }
    if (path) set({ subFile: path, subs: 'drawn' });
  };
  const chooseDir = async () => { const d = await io.pickDir(); if (d) set({ dest: d }); };

  // ---- the form
  const form = h('div', { class: 'cap-form' });
  let moreOpen = false; let settingsOpen: boolean | undefined; const settingsBox = h('div', { class: 'cap-settings-box' });
  function draw(): void {
    const web = io.kind === 'web'; const pc = isPc(); const widths = [0, 1920, 1280, 960, 640].filter((w) => !w || !srcW() || w < srcW());
    const gridChip = r.grid ? h('button', { type: 'button', class: 'chip cap-chip', dir: 'ltr', 'aria-label': t('capGridColumns'), onclick: () => { moreOpen = true; draw(); } }, `${r.grid_.cols}×${Math.max(1, Math.ceil(r.count / r.grid_.cols))}`) : null;
    const subsRow = h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capSubs')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capSubs') },
      h('button', { type: 'button', 'aria-pressed': String(r.subs === 'off'), onclick: () => set({ subs: 'off' }) }, t('capSubsOff')), h('button', { type: 'button', 'aria-pressed': String(r.subs === 'drawn'), onclick: () => set({ subs: 'drawn' }) }, t('capSubsDrawn')),
      !ctx.hasSubtitle && !web ? h('button', { type: 'button', 'aria-pressed': String(!!r.subFile), title: r.subFile ? t('capSubChosen', { name: r.subFile.split(/[\\/]/).pop() ?? '' }) : t('capSubsNone'), onclick: () => void chooseSub() }, r.subFile ? (r.subFile.split(/[\\/]/).pop() ?? '') : t('capSubChoose')) : null));
    const nameRow = h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capNaming')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capNaming') }, ...([['number', t('capNameNumber')], ['file', t('capNameFile')], ['custom', t('capNameCustom')]] as const).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(r.naming.preset === k), onclick: () => set({ naming: { ...r.naming, preset: k, pattern: undefined } }) }, l))),
      r.naming.preset === 'custom' ? h('input', { type: 'text', class: 'cap-text', dir: 'auto', 'aria-label': t('capNameCustomField'), placeholder: t('capNameCustomField'), value: r.naming.custom, oninput: (e: Event) => { r = cleanRecipe({ ...r, naming: { ...r.naming, custom: (e.target as HTMLInputElement).value } }); paintExample(); }, onchange: () => remember() }) : null, example);
    const whereRows = web ? [] : [
      h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capWhere')), pc ? h('div', { class: 'cap-path' }, h('input', { type: 'text', class: 'cap-text', dir: 'ltr', 'aria-label': t('capPath'), placeholder: t('capPath'), value: r.dest, onchange: (e: Event) => set({ dest: (e.target as HTMLInputElement).value.trim() }) }), h('button', { type: 'button', class: 'btn tonal', onclick: () => void chooseDir() }, t('capBrowse')))
        : h('div', { class: 'row' }, h('span', { dir: 'auto', class: 'cap-dest' }, r.dest ? r.dest.split('/').slice(-2).join('/') : t('capFolderDefault')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void chooseDir() }, icon('folder'), h('span', null, t('capChooseFolder'))))),
      h('div', { class: 'row switch-row cap-folder' }, h('span', null, t('capMakeFolder')), r.folder.make ? pickButton(t('capFolderName'), [['episode', t('capFolderEpisode')], ['custom', t('capFolderCustom')]], r.folder.mode, (v) => set({ folder: { ...r.folder, mode: v } }), t('close')) : null, h('input', { type: 'checkbox', checked: r.folder.make, 'aria-label': t('capMakeFolder'), onchange: (e: Event) => set({ folder: { ...r.folder, make: (e.target as HTMLInputElement).checked } }) })),
      r.folder.make && r.folder.mode === 'custom' ? h('input', { type: 'text', class: 'cap-text', dir: 'auto', 'aria-label': t('capFolderName'), placeholder: t('capFolderName'), value: r.folder.custom, onchange: (e: Event) => set({ folder: { ...r.folder, custom: (e.target as HTMLInputElement).value } }) }) : null];
    // (The short set first — the phone shows only it, the rest behind «More…»; a computer shows the long set, its finer points behind «More…».)
    const counts = [stepper(t('capStills'), r.count, 1, 60, (v) => set({ count: v })),
      h('div', { class: 'row switch-row' }, h('span', null, t('capAlsoGrid')), gridChip, h('input', { type: 'checkbox', checked: r.grid, 'aria-label': t('capAlsoGrid'), onchange: (e: Event) => set({ grid: (e.target as HTMLInputElement).checked }) }))];
    const gifRow = web ? null : stepper(t('capGifs'), r.gifs ? r.gifCount : 0, 0, 12, (v) => set(v ? { gifs: true, gifCount: v } : { gifs: false }));
    // (Under the GIFs, when there are some: their quality and the Advanced fold — gifControls.ts.)
    const gifLook = !web && r.gifs ? h('div', { class: 'cap-giflook' }, ...gifControls(cleanLook({ ...(r.gif.look ?? {}), fps: r.gif.fps, width: r.gif.width }), (l) => set({ gif: { ...r.gif, look: l, fps: l.fps, width: l.width } }), { srcW: srcW() })) : null;
    const skip = sw(t('capSkipRanges'), r.skipRanges, (v) => set({ skipRanges: v }), pc ? undefined : undefined);
    const dupes = sw(t('capDropDupes'), r.dropDupes, (v) => set({ dropDupes: v }));
    const finer = [presetRow(), sw(t('capRejectBad'), r.rejectBad, (v) => set({ rejectBad: v })), sw(t('capRandom'), r.random, (v) => set({ random: v }), t('capRandomHint')),
      sw(t('capStillsToo'), r.stills, (v) => set({ stills: v })),
      r.stills ? seg(t('capFormat'), [['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP']], r.format, (v) => set({ format: v })) : null,
      r.stills ? h('div', { class: 'row' }, h('span', null, t('capWidth')), pickButton(t('capWidth'), widths.map((w) => [String(w), w ? `${w} px` : t('capWidthSource')] as [string, string]), String(widths.includes(r.width) ? r.width : 0), (v) => set({ width: Number(v) }), t('close'))) : null,
      r.grid ? seg(t('capGridLook'), [['storyboard', t('capPresetStoryboard')], ['compact', t('capPresetCompact')], ['strip', t('capPresetStrip')]], gridPresetOf(), (v: GridPreset) => set({ grid_: { ...GRID_PRESETS[v] } })) : null,
      r.grid ? stepper(t('capGridColumns'), r.grid_.cols, 1, 8, (v) => set({ grid_: { ...r.grid_, cols: v } })) : null,
      r.grid ? sw(t('capGridLabels'), r.grid_.labels, (v) => set({ grid_: { ...r.grid_, labels: v } })) : null,
      r.grid ? sw(t('capGridHeader'), r.grid_.header, (v) => set({ grid_: { ...r.grid_, header: v } })) : null,
      r.grid ? sw(t('capGridPalette'), r.grid_.palette, (v) => set({ grid_: { ...r.grid_, palette: v } })) : null,
      r.grid ? h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capGridBackground')), h('div', { class: 'cap-swatches', role: 'group', 'aria-label': t('capGridBackground') }, ...Object.entries(GRID_BACKGROUNDS).map(([k, c]) => h('button', { type: 'button', class: 'cap-swatch', title: k, 'aria-label': k, 'aria-pressed': String(r.grid_.background === k), style: { background: c }, onclick: () => set({ grid_: { ...r.grid_, background: k } }) })),
        h('input', { type: 'color', class: 'cap-swatch', 'aria-label': t('capGridBackground'), value: /^#/.test(r.grid_.background) ? r.grid_.background : '#101317', onchange: (e: Event) => set({ grid_: { ...r.grid_, background: (e.target as HTMLInputElement).value } }) }))) : null,
      sw(t('capNameTime'), r.naming.includeTime, (v) => set({ naming: { ...r.naming, includeTime: v } }))];
    // (The GIF editor on the A–B segment, else from the moment on the screen, with the lines the player shows.)
    const gifEdit = web || streaming || !ctx.leave || /^https?:/i.test(ctx.source.src) ? null : h('button', { type: 'button', class: 'btn tonal cap-gif-edit', 'data-act': 'gif-edit', onclick: () => void editGif() }, icon('gif'), h('span', null, t('gifMakeHere')), h('small', { dir: 'ltr' }, ctx.ab ? `${timeLabel(ctx.ab.a)}–${timeLabel(ctx.ab.b)}` : timeLabel(ctx.video.currentTime || 0)));
    const modeRow = web ? null : h('div', { class: 'segmented cap-seg cap-mode', role: 'group', 'aria-label': t('capMode') }, h('button', { type: 'button', 'aria-pressed': String(r.mode === 'pick'), onclick: () => set({ mode: 'pick' }) }, t('capModePick')), h('button', { type: 'button', 'aria-pressed': String(r.mode === 'all'), onclick: () => set({ mode: 'all' }) }, t('capModeAll')));
    let shortSet: (HTMLElement | null)[] = pc ? [modeRow, ...counts, gifRow, gifLook, skip, dupes, subsRow, nameRow, ...whereRows] : [modeRow, ...counts, skip, subsRow];
    let moreSet: (HTMLElement | null)[] = pc ? finer : [gifRow, gifLook, dupes, nameRow, ...whereRows, ...finer];
    if (r.mode === 'all') {
      // «All frames»: every distinct frame (or every frame) of the episode or of the A–B segment, in numbered folders of 1,000.
      const rangeRow = h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capAllRange')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capAllRange') },
        h('button', { type: 'button', 'aria-pressed': String(!r.range), onclick: () => set({ range: null }) }, t('capAllWhole')),
        h('button', { type: 'button', disabled: !ctx.ab, 'aria-pressed': String(!!r.range), title: ctx.ab ? `${timeLabel(ctx.ab.a)}–${timeLabel(ctx.ab.b)}` : t('capAllNoAb'), onclick: () => { if (ctx.ab) set({ range: { ...ctx.ab } }); } }, ctx.ab ? `A–B ${timeLabel(ctx.ab.a)}–${timeLabel(ctx.ab.b)}` : 'A–B')));
      const fmt = seg(t('capFormat'), [['jpg', 'JPEG'], ['png', 'PNG'], ['webp', 'WebP']], r.format, (v) => set({ format: v }));
      const width = h('div', { class: 'row' }, h('span', null, t('capWidth')), pickButton(t('capWidth'), widths.map((w) => [String(w), w ? `${w} px` : t('capWidthSource')] as [string, string]), String(widths.includes(r.width) ? r.width : 0), (v) => set({ width: Number(v) }), t('close')));
      shortSet = [modeRow, sw(t('capAllDistinct'), r.allDistinct, (v) => set({ allDistinct: v }), t('capAllDistinctHint')), rangeRow, r.range ? null : skip, fmt, ...(pc ? [width, ...whereRows] : [])];
      moreSet = pc ? [h('small', { class: 'src' }, t('capAllNames'))] : [width, ...whereRows, h('small', { class: 'src' }, t('capAllNames'))];
    }
    const more = h('details', { class: 'cap-more', open: moreOpen, ontoggle: (e: Event) => { moreOpen = (e.target as HTMLDetailsElement).open; } }, h('summary', null, t('capMoreOptions')), ...moreSet.filter((x): x is HTMLElement => !!x));
    // (The picks come first, right under the mode switch; the settings folded under «Settings» — open by themselves
    // when there are no picks to show: all frames, a stream still downloading.)
    form.replaceChildren(...([
      ...(streaming ? [h('p', { class: 'cap-note', role: 'status' }, icon('download'), h('span', null, t('capStreamWait')))] : []),
      shortSet[0] === modeRow ? modeRow : null, gifEdit,
    ] as (HTMLElement | null)[]).filter((x): x is HTMLElement => !!x));
    const open = settingsOpen ?? (r.mode === 'all' || streaming);
    settingsBox.replaceChildren(h('details', { class: 'cap-settings', open, ontoggle: (e: Event) => { settingsOpen = (e.target as HTMLDetailsElement).open; } }, h('summary', null, icon('settings'), h('span', null, t('capSettings'))),
      ...[...shortSet.filter((x) => x !== modeRow), more].filter((x): x is HTMLElement => !!x)));
    paintExample(); drawActions(); drawPreview();
  }
  const gridPresetOf = (): GridPreset => (Object.keys(GRID_PRESETS) as GridPreset[]).find((k) => GRID_PRESETS[k].cols === r.grid_.cols && GRID_PRESETS[k].width === r.grid_.width) ?? 'storyboard';

  // ---- the preview of the picks
  const preview = h('div', { class: 'cap-preview', hidden: true });
  const status = h('div', { class: 'cap-status', role: 'status', 'aria-live': 'polite' });
  function drawPreview(): void {
    if (!prep || !picks.length || r.mode === 'all') { preview.hidden = true; preview.replaceChildren(); return; }
    preview.hidden = false;
    const names: Record<string, string> = { opening: t('capOpening'), ending: t('capEnding'), preview: t('capPreviewRange'), credits: t('capCredits') };
    const ranges = r.skipRanges ? prep.scan.ranges.map((x) => `${names[x.kind]} ${timeLabel(x.start)}–${timeLabel(x.end)}`) : [];
    preview.replaceChildren(
      h('div', { class: 'cap-pickhead' }, h('small', { class: 'cap-label grow' }, t('capPickedHead', { n: num(picks.filter((x) => !x.off).length) }), ' — ', t(isPc() ? 'capPickHintPc' : 'capPickHintPhone'), ranges.length ? h('span', { dir: 'auto', class: 'cap-ranges' }, t('capRangesLine', { list: ranges.join(' · ') })) : null)),

      h('div', { class: 'cap-tiles' }, ...picks.map((p, i) => tile(p, i))));
  }
  const tile = (p: Pick, i: number) => {
    const b = h('button', { type: 'button', class: 'cap-tile' + (p.off ? ' off' : ''), 'aria-pressed': String(!p.off), 'aria-label': `${timeLabel(p.t)}${p.off ? ` — ${t('capTileOff')}` : ''}`, onclick: () => { ctx.seek?.(p.t); for (const x of preview.querySelectorAll('.cap-tile.now')) x.classList.remove('now'); b.classList.add('now'); } },
      tileUrls.get(i) ? h('img', { src: tileUrls.get(i), alt: '' }) : h('span', { class: 'cap-tile-wait' }), h('span', { class: 'cap-time', dir: 'ltr' }, timeLabel(p.t)), p.off ? h('span', { class: 'cap-offmark' }, icon('close')) : null);
    onLongPress(b, (e) => tileMenu(i, e)); b.addEventListener('contextmenu', (e) => { e.preventDefault(); });
    return b;
  };
  const tileMenu = (i: number, e: Event) => {
    if (!prep) return; const sh = openSheet(timeLabel(picks[i].t), t('close'), { stack: true, at: e });
    const M = menuCards(sh); const pick = M.card(), move = M.card();
    const redo = (np: Pick) => { picks[i] = np; const u = tileUrls.get(i); if (u) URL.revokeObjectURL(u); tileUrls.delete(i); drawPreview(); ctx.marks?.(picks.filter((x) => !x.off).map((x) => x.t)); void loadTiles([i]); };
    pick.row(picks[i].off ? 'undo' : 'close', picks[i].off ? t('capPutBack') : t('capLeaveOut'), () => { picks[i] = { ...picks[i], off: !picks[i].off }; drawPreview(); paintExample(); ctx.marks?.(picks.filter((x) => !x.off).map((x) => x.t)); });
    pick.row('shuffle', t('capReroll'), () => { seed = (seed + 7919) >>> 0; const f = freshStills(prep!.scan, picks, [i], pickOptions(r, seed), shown, seed); if (f.stale.length) { toast(t('capNoFreshLeft')); shown = picks.map((x) => x.t); } shown.push(f.picks[i].t); redo(f.picks[i]); });
    move.row('rewind', t('capEarlier1s'), () => redo(nudge(prep!.scan, picks[i], -1, 'second'))); move.row('stepBack', t('capEarlier1f'), () => redo(nudge(prep!.scan, picks[i], -1, 'frame')));
    move.row('stepFwd', t('capLater1f'), () => redo(nudge(prep!.scan, picks[i], 1, 'frame'))); move.row('fastForward', t('capLater1s'), () => redo(nudge(prep!.scan, picks[i], 1, 'second')));
  };
  const loadTiles = async (only?: number[]) => {
    const which = only ?? picks.map((_, i) => i);
    for (const i of which) { if (cancelled) return; await previewTiles(ctx.source, [picks[i]], 320, (_, img) => { const u = URL.createObjectURL(new Blob([img as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })); tileUrls.set(i, u); const el = preview.querySelectorAll('.cap-tile')[i]; const w = el?.querySelector('.cap-tile-wait'); if (w) w.replaceWith(h('img', { src: u, alt: '' })); }, { id: `capprev-${i}`, isCancelled: () => cancelled }).catch(() => undefined); }
  };
  const refreshTiles = () => { for (const u of tileUrls.values()) URL.revokeObjectURL(u); tileUrls.clear(); drawPreview(); paintExample(); ctx.marks?.(picks.filter((x) => !x.off).map((x) => x.t)); void loadTiles(); };
  const pickAgain = () => {
    if (!prep) { void runPreview(); return; } seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const f = freshStills(prep.scan, picks.map((x) => ({ ...x, off: undefined })), picks.map((_, i) => i), pickOptions(r, seed), shown, seed);
    if (f.stale.length) { toast(t('capNoFreshLeft')); shown = []; }
    picks = f.picks.slice().sort((a, b) => a.t - b.t); shown.push(...picks.map((x) => x.t)); refreshTiles();
  };

  const runPreview = async () => {
    if (busy) return; busy = true; drawActions(); status.replaceChildren(progressLine(t('capPhaseScan'), 0));
    try {
      prep = await prepare(ctx.source, r, seed, { id: `capprep${Date.now().toString(36)}`, onProgress: (p) => status.replaceChildren(progressLine(t('capPhaseScan'), p)), isCancelled: () => cancelled });
      picks = prep.picks; shown = picks.map((x) => x.t); status.replaceChildren(); if ((r.stills || r.grid) && picks.length < r.count) status.append(h('small', { class: 'src' }, t('capFewer', { n: countLabel(picks.length) })));
      refreshTiles(); draw();
    } catch (e) { status.replaceChildren(h('p', { class: 'hint error' }, why(e))); } finally { busy = false; drawActions(); }
  };
  const why = (e: unknown) => { const m = String((e as Error)?.message ?? e); return /pack:ffmpeg/.test(m) ? t('capNeedsFfmpeg') : t('capFailed', { why: m.slice(0, 200) }); };
  const progressLine = (label: string, p: number) => h('div', { class: 'cap-prog' }, h('span', null, label), h('div', { class: 'cap-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(p * 100)) }, h('i', { style: { width: `${Math.round(p * 100)}%` } })));
  const PHASE: Record<string, string> = { scan: 'capPhaseScan', pick: 'capPhasePick', stills: 'capPhaseStills', grid: 'capPhaseGrid', gifs: 'capPhaseGifs', clip: 'capPhaseClip', finish: 'capPhaseFinish' };

  const saveAll = async () => {
    busy = true; drawActions(); status.replaceChildren(progressLine(t('capAllEstimating'), 0));
    try {
      const est = await estimateAll(ctx.source, r); const line = t('capAllEstimate', { n: num(est.count), size: formatBytes(est.bytes) });
      status.replaceChildren(h('p', { class: 'cap-note' }, icon('info'), h('span', null, line)));
      if (!isPc() && !est.phoneOk) { status.append(h('p', { class: 'hint error' }, t('capAllPhoneNo'))); return; }
      const go = () => { const j = enqueue(ctx.source, r, { estimate: est }); watch(j); };
      if (!est.confirm) { go(); return; }
      const sh = openSheet(t('capAllConfirmTitle'), t('close'), { stack: true }); sh.body.append(h('p', null, line), h('p', { class: 'hint' }, t('capAllConfirmBody')));
      sh.actions.classList.add('cap-actions'); sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); go(); } }, t('capAllStart')));
    } catch (e) { status.replaceChildren(h('p', { class: 'hint error' }, why(e))); } finally { busy = false; drawActions(); }
  };
  const save = () => {
    if (r.mode === 'all') { void saveAll(); return; }
    remember();
    const j = enqueue(ctx.source, r, { picks: prep && picks.length ? picks : undefined, gifs: prep?.gifs, seed, onWaitEnd: () => toast(t('capWaitDone', { name: ctx.source.name })) });
    watch(j); if (j.state === 'waiting') toast(t('capWaiting'));
  };
  const watch = (j: CaptureJob) => {
    job = j; unJob?.(); let last = '';
    const paint = (x: CaptureJob) => {
      if (x.state === 'done' && x.result) { status.replaceChildren(resultLine(x)); job = null; }
      else if (x.state === 'failed') { status.replaceChildren(h('p', { class: 'hint error' }, why(x.error))); job = null; }
      else if (x.state === 'cancelled') { status.replaceChildren(h('p', { class: 'hint' }, t('capCancelled'))); job = null; }
      else if (x.state === 'waiting') status.replaceChildren(h('p', { class: 'cap-note' }, icon('download'), h('span', null, t('capWaiting'))));
      else status.replaceChildren(progressLine(t(PHASE[x.phase] as 'capPhaseScan'), x.progress));
      if (x.state !== last) { last = x.state; drawActions(); }
    };
    unJob = j.on(paint); paint(j);
    // (Told when it ends even after the sheet is gone: the run goes on without the player.)
    const off = j.on((x) => { if (['done', 'failed', 'cancelled'].includes(x.state)) { off(); if (!panel?.isConnected && !body.isConnected) toast(x.state === 'done' ? t('capSaved', { n: countLabel(x.result?.count ?? 0) }) : x.state === 'failed' ? why(x.error) : t('capCancelled'), x.state === 'failed' ? 'error' : 'info', 6000); } });
  };
  const resultLine = (x: CaptureJob) => {
    const res = x.result!;
    if (res.zip) { const a = document.createElement('a'); a.href = URL.createObjectURL(res.zip); a.download = `${ctx.source.name.replace(/\.[^.]+$/, '') || 'capture'}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); }
    const open = res.zip ? null : h('button', { type: 'button', class: 'btn tonal small', onclick: () => void io.open(isPc() ? res.dir : res.files[0] ?? res.dir).catch(() => undefined) }, icon('folder'), h('span', null, isPc() ? t('openFolder') : t('capShow')));
    return h('div', { class: 'cap-result' }, icon('check'), h('span', { class: 'grow' }, t('capSaved', { n: countLabel(res.count) }), res.zip ? h('small', { class: 'src' }, t('capZipReady')) : null), open);
  };
  function drawActions(): void {
    const running = !!job && ['running', 'paused', 'queued', 'waiting'].includes(job.state);
    if (running) {
      const j = job!;
      actions.replaceChildren(
        j.state === 'waiting' || j.state === 'queued' ? h('span') : h('button', { type: 'button', class: 'btn tonal', onclick: () => (j.state === 'paused' ? j.resume() : j.pause()) }, t(j.state === 'paused' ? 'capResume' : 'capPause')),
        h('button', { type: 'button', class: 'btn', onclick: () => j.cancel() }, t('cancel')));
      return;
    }
    if (streaming) { actions.replaceChildren(h('button', { type: 'button', class: 'btn primary wide', onclick: save }, icon('download'), h('span', null, t('capQueue')))); return; }
    if (r.mode === 'all' && !streaming) { actions.replaceChildren(h('button', { type: 'button', class: 'btn primary wide', disabled: busy, onclick: save }, icon('download'), h('span', null, t('capAllSave')))); return; }
    const n = picks.length ? picks.filter((x) => !x.off).length : r.count;
    const what = r.stills && r.grid ? 'capSaveStillsGrid' : r.grid ? 'capSaveGrid' : r.stills ? 'capSaveStills' : 'capSaveGifs';
    actions.replaceChildren(
      h('button', { type: 'button', class: 'btn tonal', disabled: busy, onclick: pickAgain }, icon('shuffle'), h('span', null, prep ? t('capPickAgain') : t('capPreview'))),
      h('button', { type: 'button', class: 'btn primary', disabled: busy, onclick: save }, h('span', null, isPc() || io.kind === 'web' || r.dest ? t(what as 'capSaveStills', { n: num(n), g: num(r.gifCount) }) : t('capSaveToPictures'))));
  }
  body.append(form, status, preview, settingsBox); draw();
  // (The picks proposed at once — a scanned episode's from its cache; a stream's only once it is whole.)
  if (!streaming && r.mode === 'pick' && (r.stills || r.grid)) void runPreview();
}
