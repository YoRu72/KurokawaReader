// GIF — the editor of one project: the preview, the strip with the range and the layers' times, the tools (tools.ts,
// layerPanel.ts) and what will be saved with its size. Every change goes through `put`, which keeps it for undo, shows
// it everywhere and measures it once the hand rests. A phone has the picture above and one low panel; a wide window
// three columns: the picture's tools, the picture, and what lies over it with the button that saves.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { menuCards } from '../views/menuCards';
import { t, formatBytes, localDigits } from '../i18n';
import { captureIO } from '../capture/io';
import { engineNow, type GifMaker } from '../capture/gifAddon';
import { cleanLook } from '../capture/gifLook';
import { getSettings, updateSettings } from '../settings';
import { undoScope } from '../ui/undo';
import { Lines, lineAt, linesIn, type Line } from './cues';
import { fitTo, ROOM, smaller, type Fit } from './fit';
import { FrameStore, stretchFor } from './frames';
import { History } from './history';
import { besides, copied, MAX_LAYERS, newPicture, type Layer } from './layers';
import { layerPanel, lineLayer } from './layerPanel';
import { findLoops, SIG_H, SIG_W, signature, type Loop } from './loop';
import { cancelMake, filmEncoder, guessSize, makeGif, type Made } from './make';
import { keyOf, seconds, type Ctx, type PutHow } from './parts';
import { GifPreview } from './preview';
import { cropPx, cropTo, framesOf, isWhole, MAX_FRAMES, maxStretch, sizes, tooMany, withRange, type Format, type GifProject, type Shape } from './project';
import { newFile, noteMade } from './save';
import { keepProject } from './store';
import { momentLabel, RangeStrip } from './strip';
import { TOOLS } from './tools';
import { LayerTracks } from './tracks';

export interface EditorOptions {
  /** The project as it is now (kept by the caller while the section is left and come back to). */ onProject(p: GifProject): void;
  /** The file it was opened from. */ from: string; /** The lines handed over with the moment (the player's). */ cues?: Line[];
  /** Just made from a file: it begins at its first tool, not at the one the last project was left on. */ fresh?: boolean;
}
/** Every GIF being made has ended: what they read from may go. */
let running: Promise<unknown> = Promise.resolve(); export const settled = (): Promise<unknown> => running;

export interface GifEditor { el: HTMLElement; /** Undo and redo, for the bar above. */ actions: HTMLElement[]; /** The section was left: nothing plays or is measured, the preview's pictures go (a GIF being made goes on). */ rest(): void; wake(): void; dispose(): void }

let runs = 0; let tool = 'trim'; const WIDE = 1080;
const job = (kind: string): string => `${kind}${Date.now().toString(36)}${++runs}`;

export function gifEditor(first: GifProject, o: EditorOptions): GifEditor {
  if (o.fresh) tool = 'trim';
  const io = captureIO(); const phone = io.kind !== 'pc'; let p = first; let alive = true; let asleep = false; let wide = false; let maker: GifMaker = 'builtin'; let films: Format[] = []; let asked = false; let shape: Shape = isWhole(p) ? 'whole' : 'free'; let span: [number, number] = stretchFor(p.src, p.a, p.b);
  let sel: string | null = null; let busy = ''; let loops: Loop[] | 'busy' | null = null; const history = new History(); const lines = new Lines(p.src, io, o.cues ?? null);
  /* what will be saved: its size, and the look brought under the limit */
  let size: number | null = null, fit: Fit | null = null, sizing = false, fitting = false, failed = false; let guess = ''; let guessTimer = 0; let making = ''; let share = 0; let ended = false;
  const openStore = () => new FrameStore(p.src, io, { side: phone ? 560 : 800, keep: phone ? 48 : 96, onChange: () => onStore() }); let store = openStore();
  const pv = new GifPreview(p, {
    onCrop: (crop, done) => { if (shape === 'whole') shape = 'free'; put({ ...p, crop }, { quiet: !done, held: true, kind: 'crop' }); },
    onFrame: (i, n) => { place.textContent = `${momentLabel(i / p.look.fps)} / ${momentLabel(n / p.look.fps)}`; showMoment(); },
    onPlaying: (on) => { playBtn.replaceChildren(icon(on ? 'pause' : 'play')); playBtn.setAttribute('aria-label', t(on ? 'pause' : 'play')); if (on || !alive) return; if (tool === 'crop') pv.look('crop', shape); else drawPanel(); },
    onPick: (id) => pick(id, true), onLayer: (l, done) => change(l, { quiet: !done, held: true, kind: `hand:${l.id}` }),
  });
  const note = h('div', { class: 'gif-note', role: 'status', hidden: true });
  const playBtn = h('button', { type: 'button', class: 'icon-btn gif-play', 'data-act': 'gif-play', 'aria-label': t('play'), onclick: () => toggle() }, icon('play')); const place = h('span', { class: 'gif-time' });
  const toggle = () => { if (pv.playing) pv.pause(); else pv.play(); }; let stepped = 0;
  // (The panel follows the picture stepped to — «this picture», «here» — once the hand rests.)
  const moved = () => { window.clearTimeout(stepped); stepped = window.setTimeout(() => { if (alive && !pv.playing) drawPanel(); }, 160); };
  const nudge = (d: number) => { pv.pause(); const [i, n] = pv.at; pv.seek((i + d + n) % n); moved(); };
  const strip = new RangeStrip(p, store, {
    onSeek: (time) => { pv.pause(); pv.seekTo(time); moved(); },
    onRange: (a, b, end, done) => { pv.pause(); const q = withRange(p, a, b, phone, end === 'b' ? 'b' : 'a'); put(q, { quiet: !done, held: true, kind: 'range' }); pv.seek(end === 'b' ? framesOf(q).seq.length - 1 : 0); },
  });
  const tracks = new LayerTracks({ onPick: (id) => pick(id), onSpan: (id, from, to, done) => { const l = p.layers.find((x) => x.id === id); if (l) change({ ...l, from, to }, { quiet: !done, held: true, kind: `span:${id}` }); } });
  const tabs = h('div', { class: 'segmented gif-tools', role: 'tablist', 'aria-label': t('gifTools') }); const panel = h('div', { class: 'gif-panel', role: 'tabpanel' }); const sum = h('div', { class: 'gif-sum' }); const foot = h('div', { class: 'gif-foot' });
  const side = h('div', { class: 'gif-side' }, tabs, panel, foot); const overBox = h('div', { class: 'gif-panel' }); const over = h('div', { class: 'gif-side gif-over', hidden: true }, h('h2', null, t('gifLayersTool')), overBox);
  const el = h('div', { class: 'gif-ed', tabindex: '-1' },
    h('div', { class: 'gif-view' }, h('div', { class: 'gif-stage-wrap' }, pv.el, note), h('div', { class: 'gif-transport', dir: 'ltr' }, h('button', { type: 'button', class: 'icon-btn', 'data-act': 'gif-prev', 'aria-label': t('gifPrevPic'), onclick: () => nudge(-1) }, icon('chevronLeft')), playBtn, h('button', { type: 'button', class: 'icon-btn', 'data-act': 'gif-next', 'aria-label': t('gifNextPic'), onclick: () => nudge(1) }, icon('chevronRight')), place), h('div', { class: 'gif-times' }, strip.el, tracks.el)), side, over);
  const back = iconButton('undo', t('undo'), () => step('undo')), forth = iconButton('redo', t('redo'), () => step('redo')); back.dataset.act = 'gif-undo'; forth.dataset.act = 'gif-redo';

  /* ---------- the project ---------- */
  const redraw = () => { if (alive) drawPanel(); };
  /** Three columns: something is laid over the picture, so the whole picture under the crop's box gives way to it. */
  const seeLayers = () => { if (!wide || tool !== 'crop') return; tool = 'trim'; drawTabs(); pv.look('play', shape); drawTool(); };
  const change = (l: Layer, how?: PutHow) => put({ ...p, layers: p.layers.map((x) => (x.id === l.id ? l : x)) }, how);
  const layerNow = () => p.layers.find((l) => l.id === sel) ?? null;
  const ctx: Ctx = {
    get p() { return p; }, phone, get wide() { return wide; }, get shape() { return shape; }, get maker() { return maker; }, get films() { return films; }, get moment() { return pv.moment; }, get at() { const f = framesOf(p); return f.order[pv.at[0]] ?? 0; }, get sel() { return layerNow(); }, get loops() { return loops; }, lines, get busy() { return busy; },
    put, redraw, pick: (id) => pick(id), change,
    setShape: (s) => { shape = s; pv.look(pv.playing ? 'play' : 'crop', s); put(cropTo(p, s)); },
    setLook: (l, also) => { updateSettings({ capture: { ...(getSettings().capture ?? { presets: [] }), gifLook: l } }); put({ ...p, ...also, look: cleanLook(l) }); },
    getAddon: () => { void (async () => { const P = await import('../packs'); if (await P.ensurePacks(['gif'], t('gifAddonWhy')).catch(() => false)) { maker = await engineNow().catch(() => maker); if (alive) { drawPanel(); put(p); } } })(); },
    add: (l) => { if (p.layers.length >= MAX_LAYERS) return; pv.pause(); sel = l.id; put({ ...p, layers: [...p.layers, besides(l, p.layers)] }); pv.pick(l.id); if (l.kind === 'text' && !phone) (wide ? overBox : panel).querySelector<HTMLTextAreaElement>('.gif-words')?.select(); },
    remove: (id) => { if (sel === id) sel = null; put({ ...p, layers: p.layers.filter((x) => x.id !== id) }); pv.pick(sel); },
    copy: (id) => { const l = p.layers.find((x) => x.id === id); if (l) ctx.add(copied(l, `l${job('')}`)); },
    move: (id, by) => { const at = p.layers.findIndex((x) => x.id === id); const to = at + by; if (at < 0 || to < 0 || to >= p.layers.length) return; const ls = [...p.layers]; ls.splice(to, 0, ls.splice(at, 1)[0]); put({ ...p, layers: ls }); },
    addPicture: () => void addPicture(), addLines: (all) => void addLines(all), chooseLines: () => void chooseLines(), findLoops: () => void seekLoops(), reorder: () => void import('./order').then((m) => m.orderSheet(p, io, (src) => { if (alive) put(withRange({ ...p, src, cuts: [], holds: [] }, 0, src.dur, phone)); })),
  };
  /** The project becomes `q`: kept for undo, shown, and measured once the hand rests. */
  function put(q: GifProject, how: PutHow = {}): void { if (q.layers !== p.layers) seeLayers(); if (q !== p) history.note(p, how.kind, how.held); take(q, how); if (!how.quiet) history.settle(); }
  function take(q: GifProject, how: PutHow = {}): void {
    const range = q.a !== p.a || q.b !== p.b; const other = q.src !== p.src; const same = q === p; p = q; if (!same) { o.onProject(p); keepSoon(); }
    if (other) { void store.close(); store = openStore(); strip.use(store); pv.use(store); loops = null; }
    pv.set(p); if (!how.quiet || other) span = stretchFor(p.src, p.a, p.b); else if (p.a < span[0] - 0.02 || p.b > span[1] + 0.02) span = stretchFor(p.src, p.a, p.b);
    if (!how.quiet) drawPanel(); showTimes(); if (range || other || !how.quiet) store.want(p.a, p.b, other); void strip.thumbs(); const [u, r] = history.can; (back as HTMLButtonElement).disabled = !u; (forth as HTMLButtonElement).disabled = !r;
    if (!same || !how.quiet) { size = null; fit = null; sizing = fitting = failed = false; drawSum(); if (!how.held || !how.quiet) measure(); }
  }
  function step(op: 'undo' | 'redo'): boolean { const q = op === 'undo' ? history.undo(p) : history.redo(p); if (!q) return false; pv.pause(); if (!q.layers.some((l) => l.id === sel)) sel = null; const cropped = JSON.stringify(q.crop) !== JSON.stringify(p.crop); if (cropped) shape = isWhole(q) ? 'whole' : 'free'; take(q); pv.pick(sel); if (cropped && tool === 'crop') pv.look('crop', shape); return true; }
  /** Kept among the projects a moment after the last change. */
  let keepTimer = 0; const thumb = (): string | null => (store.stretch?.have ? pv.small(320)?.toDataURL('image/jpeg', 0.8) ?? null : null);
  const keepNow = (all = false) => { if (!keepTimer && !all) return; window.clearTimeout(keepTimer); keepTimer = 0; void keepProject(p, o.from, thumb()).catch(() => undefined); }; const keepSoon = () => { window.clearTimeout(keepTimer); keepTimer = window.setTimeout(() => keepNow(), 1500); };

  /* ---------- layers ---------- */
  function pick(id: string | null, onPicture = false): void {
    if (id === sel && id) { pv.pick(id); return; } sel = id; pv.pause(); const l = layerNow(); if (l && !wide && tool !== 'layers') { tool = 'layers'; drawTabs(); pv.look('play', shape); } if (l) seeLayers();
    // (Chosen from the list while it is not on: the picture goes to where it is.)
    if (l && !onPicture) { const m = pv.moment; const a = Math.max(p.a, l.from ?? p.a), b = Math.min(p.b, l.to ?? p.b); if ((m < a || m >= b) && b > a) pv.seekTo(a + 1e-4); } pv.pick(id); drawPanel(); showTimes();
  }
  async function addPicture(): Promise<void> {
    if (busy) return; const { pickFiles } = await import('../archives'); const [f] = await pickFiles(false).catch(() => [] as string[]); if (!f || !alive) return; busy = 'picture'; redraw();
    try {
      const bytes = await io.read(f); if (!bytes?.length) throw new Error('empty'); let b: Blob = new Blob([bytes as BlobPart]); const im = await createImageBitmap(b); const [w, hh] = [im.width, im.height]; const k = Math.min(1, 1600 / Math.max(w, hh)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k)); const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); im.close(); b = (await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.92))) ?? b;
      const id = job('pic'); const { db } = await import('../db'); const { pictureKey } = await import('./draw'); await db.putFile(pictureKey(id), b); if (!alive) return; const S = sizes(p); busy = ''; ctx.add(newPicture(`l${id}`, id, w / hh, { w: Math.max(0.05, Math.min(0.4, (0.5 * S.h * (w / hh)) / S.w)) }));
    } catch { toast(t('gifPictureBad'), 'error', 4000); } finally { busy = ''; redraw(); }
  }
  async function addLines(all: boolean): Promise<void> {
    if (busy) return; pv.pause(); busy = all ? 'lines' : 'line'; redraw(); const m = pv.moment;
    try {
      const got = await lines.about(p.a, p.b, job('gifsub')); if (!alive) return; if (!lines.known?.length) { toast(t('gifNoSubs'), 'info', 7000, { label: t('gifSubFile'), run: () => void subFile() }); return; }
      const one = lineAt(got, m); const want = all ? linesIn(got, p) : one ? [one] : []; if (!want.length) { toast(t(all ? 'gifNoLines' : 'gifNoLineHere')); return; }
      const there = (w: Line) => p.layers.find((l) => l.kind === 'text' && l.from !== null && Math.abs(l.from - w.start) < 0.05); const fresh = want.filter((w) => !there(w)).slice(0, MAX_LAYERS - p.layers.length).map((w) => lineLayer(w.text, w.start, w.end)); if (fresh.length) put({ ...p, layers: fresh.reduce((ls, l) => [...ls, besides(l, ls)], p.layers) });
      busy = ''; if (all) toast(t('gifLinesAdded', { n: localDigits(fresh.length) })); else pick(fresh[0]?.id ?? there(want[0])?.id ?? null);
    } catch (e) { toast(t('gifSubsFailed', { why: String((e as Error)?.message ?? e).slice(0, 160) }), 'error', 5000); } finally { busy = ''; redraw(); }
  }
  async function subFile(): Promise<void> { const { pickFiles } = await import('../archives'); const [f] = await pickFiles(false).catch(() => [] as string[]); if (!f || !alive) return; if (!/\.(ass|ssa|srt|vtt)$/i.test(f)) { toast(t('gifNotSubs'), 'error', 4000); return; } lines.add(f); redraw(); toast(t('gifSubsTaken')); }
  async function chooseLines(): Promise<void> {
    const sh = openSheet(t('gifLinesFrom'), t('close')); const all = await lines.list(); const c = menuCards(sh).card(); for (const x of all) c.row(x.id === lines.track ? 'check' : 'subtitles', x.label || t('gifShownInPlayer'), () => { lines.track = x.id; sh.close(); redraw(); }, { on: x.id === lines.track, dir: 'auto' }); c.row('folder', t('gifSubFile'), () => { sh.close(); void subFile(); });
  }
  async function seekLoops(): Promise<void> {
    if (loops === 'busy') return; loops = 'busy'; pv.pause(); redraw(); const from = store; let found: Loop[] = [];
    try {
      for (let i = 0; i < 150 && alive && from === store && store.loading; i++) await new Promise((r) => setTimeout(r, 200)); const s = store.stretch; if (!alive || from !== store || !s?.have) return;
      const rate = Math.min(12, s.rate); const n = Math.floor((s.to - s.from) * rate); const [cw, ch, cx, cy] = cropPx(p); const c = document.createElement('canvas'); c.width = SIG_W; c.height = SIG_H; const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; const sigs: Float32Array[] = [];
      for (let i = 0; i < n; i++) { const b = await store.jpeg(s.from + i / rate); if (!alive || from !== store) return; const im = b?.length ? await createImageBitmap(new Blob([b as BlobPart], { type: 'image/jpeg' })).catch(() => null) : null; if (!im) { if (sigs.length) sigs.push(sigs[sigs.length - 1]); else return; continue; } const kx = im.width / p.src.w, ky = im.height / p.src.h; g.drawImage(im, cx * kx, cy * ky, cw * kx, ch * ky, 0, 0, SIG_W, SIG_H); im.close(); sigs.push(signature(g.getImageData(0, 0, SIG_W, SIG_H).data)); }
      found = findLoops(sigs, { from: s.from, rate, least: 0.6, most: Math.min(maxStretch(p, phone), s.to - s.from), near: [p.a, p.b] }).filter((l) => l.smooth > 0.3);
    } finally { if (alive) { loops = from === store ? found : null; redraw(); } }
  }

  /* ---------- drawing ---------- */
  function onStore(): void {
    if (!alive) return; const bad = store.error; const empty = !store.stretch?.have; note.hidden = !bad && !empty;
    if (bad) note.replaceChildren(h('p', null, t('gifPreviewFailed')), h('small', { class: 'src', dir: 'auto' }, bad), h('button', { type: 'button', class: 'btn tonal', 'data-act': 'gif-retry', onclick: () => store.retry(p.a, p.b) }, t('retry')));
    else if (empty && !note.querySelector('.spinner')) note.replaceChildren(h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', null, t('gifReading')));
    pv.draw(); void strip.thumbs(); if (store.stretch?.done && size === null && !sizing) measure();
  }
  const showTimes = () => { strip.set(p, ...span); tracks.set(p, ...span, sel, wide); showMoment(); }; const showMoment = () => { const m = pv.moment; strip.moment(m); tracks.el.style.setProperty('--at', `${Math.min(1, Math.max(0, (m - span[0]) / (span[1] - span[0]))) * 100}%`); };
  const shown = () => TOOLS.filter((x) => !wide || x.id !== 'layers');
  function drawTabs(): void { if (wide && tool === 'layers') tool = 'trim'; tabs.replaceChildren(...shown().map((x) => h('button', { type: 'button', role: 'tab', 'data-tool': x.id, 'aria-selected': String(tool === x.id), 'aria-pressed': String(tool === x.id), onclick: () => { tool = x.id; if (!wide && tool !== 'layers') { sel = null; pv.pick(null); showTimes(); } drawTabs(); pv.look(tool === 'crop' && !pv.playing ? 'crop' : 'play', shape); drawPanel(); if (tool === 'look') void askFilms(); if (tool === 'layers' && lines.possible && !lines.known) void lines.list().then(() => { if (!sel) redraw(); }).catch(() => undefined); } }, icon(x.icon), h('span', null, x.name())))); }
  /** One panel's controls drawn anew: where it was scrolled to and the control that had the focus are kept. */
  function fill(box: HTMLElement, kids: (Node | string | null)[]): void { const at = box.scrollTop; const on = document.activeElement as HTMLElement | null; const was = on && box.contains(on) ? keyOf(on) : ''; const sel0 = on instanceof HTMLTextAreaElement && was ? [on.selectionStart, on.selectionEnd] : null; box.replaceChildren(...kids.filter((x): x is HTMLElement => x instanceof Node)); box.scrollTop = at; const next = was ? box.querySelector<HTMLElement>(was) : null; next?.focus({ preventScroll: true }); if (sel0 && next instanceof HTMLTextAreaElement) next.setSelectionRange(sel0[0], sel0[1]); }
  let panelOf = ''; const drawTool = () => fill(panel, (TOOLS.find((x) => x.id === tool) ?? TOOLS[0]).panel(ctx)); function drawPanel(): void { const key = `${tool}:${tool === 'layers' ? sel : ''}`; if (key !== panelOf) { panelOf = key; panel.scrollTop = 0; } drawTool(); if (wide) fill(overBox, layerPanel(ctx)); }
  async function askFilms(): Promise<void> { if (asked) return; asked = true; const got = await Promise.all((['webp', 'mp4'] as const).map(async (f) => ((await filmEncoder(f, io).catch(() => null)) ? f : null))); if (!alive) return; films = got.filter((f): f is 'webp' | 'mp4' => !!f); if (p.format !== 'gif' && !films.includes(p.format)) put({ ...p, format: 'gif' }); else if (films.length && tool === 'look') redraw(); }
  const bdi = (s: string) => h('bdi', { dir: 'ltr' }, s); const target = (): GifProject => (fit ? { ...p, look: fit.look } : p);
  function drawSum(): void {
    const q = target(); const S = sizes(q); const f = framesOf(q); const many = tooMany(p); const over = !!fit && !fit.ok; sum.classList.toggle('bad', !!many || over);
    if (many) { sum.replaceChildren(h('span', null, t('gifAddonTooMany', { n: localDigits(many), max: localDigits(MAX_FRAMES) }))); drawFoot(); return; }
    sum.replaceChildren(h('b', { 'data-size': size === null ? '' : String(size) }, over ? t('gifCannotFit', { size: formatBytes(fit!.bytes) }) : size !== null ? t('gifAbout', { size: formatBytes(size) }) : failed ? t('gifSizeUnknown') : fitting ? t('gifFitting') : t('gifMeasuring')), h('span', null, bdi(`${localDigits(S.w)}×${localDigits(S.h)}`), ' · ', seconds((Math.round(f.len * 10) / 10).toFixed(1)), ' · ', t('gifPictures', { n: localDigits(f.order.length) }), fit?.ok ? ` · ${t('gifFps', { n: localDigits(q.look.fps) })}` : '')); drawFoot();
  }
  const bar = h('div', { class: 'cap-bar', role: 'progressbar', 'aria-label': t('framesGifMaking'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i')); const saveName = h('span', null, t('gifSave')); const saveBtn = h('button', { type: 'button', class: 'btn primary', 'data-act': 'gif-save', onclick: () => void save() }, icon('download'), saveName) as HTMLButtonElement;
  const doing = h('span', { role: 'status' }, t('framesGifMaking')); const busyBox = h('div', { class: 'gif-busy' }, doing, bar, h('button', { type: 'button', class: 'btn', 'data-act': 'gif-cancel', onclick: () => stop() }, t('cancel')));
  function drawFoot(): void { saveBtn.disabled = !!tooMany(p); saveName.textContent = p.format === 'gif' ? t('gifSave') : t('gifSaveAs', { kind: p.format === 'mp4' ? 'MP4' : 'WebP' }); if (making) { if (busyBox.parentElement !== foot) foot.replaceChildren(busyBox); const k = Math.round(share * 100); (bar.firstChild as HTMLElement).style.width = `${k}%`; bar.setAttribute('aria-valuenow', String(k)); } else if (saveBtn.parentElement !== foot) foot.replaceChildren(sum, saveBtn); }

  /* ---------- its size ---------- */
  const stopGuess = () => { window.clearTimeout(guessTimer); if (guess) { void cancelMake(guess); guess = ''; } sizing = fitting = false; };
  /** The look that weighs no more than the limit, measured with the real encoder. */
  const fitted = (q: GifProject, had: number | null, id: string, goOn: () => boolean) => fitTo(q, q.limit!, had, (l) => guessSize({ ...q, look: l }, id, {}, io), goOn);
  /** Measured once the hand has rested and the preview is there (two runs of ffmpeg at once slow both). */
  function measure(): void {
    stopGuess(); if (tooMany(p) || making) return;
    guessTimer = window.setTimeout(async () => {
      if (!alive || asleep || making || store.loading || store.error) return; const id = (guess = job('gifest')); const q = p; const on = () => alive && guess === id; sizing = true; drawSum(); let n = await guessSize(q, id, {}, io); if (!on()) return; let f: Fit | null = null;
      if (n !== null && q.limit !== null && n > q.limit * ROOM) { fitting = true; drawSum(); f = await fitted(q, n, id, on); if (!on()) return; n = f?.bytes ?? null; }
      guess = ''; sizing = fitting = false; size = n; fit = f; failed = n === null; drawSum();
    }, 900);
  }
  const stop = () => { ended = true; void cancelMake(making); };
  function save(): void { if (making || tooMany(p)) return; running = Promise.all([running, make()]); }
  async function make(): Promise<void> {
    const own = p; stopGuess(); making = job('gif'); const id = making; share = 0; ended = false; const go = () => { if (ended) throw new Error('cancelled'); }; doing.textContent = t('framesGifMaking'); pv.pause(); drawFoot(); const onProgress = (x: number) => { share = x; if (alive) drawFoot(); };
    try {
      let q = target(); if (q.limit !== null && size === null) { doing.textContent = t('gifFitting'); const f = await fitted(own, null, id, () => !ended); go(); if (f) q = { ...own, look: f.look }; doing.textContent = t('framesGifMaking'); }
      const out = await newFile(q, io); go(); let r: Made = await makeGif(q, id, out, { onProgress }, io);
      // (The size was measured on its first moments; the rest may weigh more: made again, smaller, until it holds.)
      for (let i = 0; i < 3 && q.limit !== null && r.bytes > q.limit; i++) { const l = smaller(q.look, sizes(q).pw, r.bytes, q.limit); if (!l) break; q = { ...q, look: l }; share = 0; drawFoot(); await io.remove(out).catch(() => undefined); go(); r = await makeGif(q, id, out, { onProgress }, io); }
      const full = q.limit !== null && r.bytes > q.limit; if (p === own) { size = r.bytes; fit = q.look === own.look ? null : { look: q.look, bytes: r.bytes, ok: !full }; } keepNow(true); await noteMade(q, o.from, out).catch(() => undefined);
      const { resultSheet } = await import('./result'); const show = () => resultSheet({ path: out, format: q.format, bytes: r.bytes, w: r.w, h: r.h, over: full ? q.limit! : null }, io);
      // (Somewhere else by now: it is said, and nothing opens over what is being done there.)
      if (alive && el.isConnected) show(); else toast(t('gifReady'), 'info', 7000, { label: t('capShow'), run: show });
    } catch (e) { const m = String((e as Error)?.message ?? e); toast(m === 'cancelled' ? t('cancelled') : t('gifNotMade', { why: m.slice(0, 200) }), m === 'cancelled' ? 'info' : 'error', 6000); } finally { making = ''; if (alive) { drawSum(); if (size === null) measure(); } }
  }

  /* ---------- a computer's keys ---------- */
  const keys = (e: KeyboardEvent) => {
    if (!el.isConnected || e.defaultPrevented || e.altKey || document.querySelector('.sheet')) return; const at = e.target as HTMLElement; const k = e.key.toLowerCase(); const did = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.ctrlKey || e.metaKey) { if (k === 's') { did(); void save(); } else if (k === 'd' && sel) { did(); ctx.copy(sel); } return; } if (at.closest?.('input:not([type=checkbox]), textarea, select, [contenteditable], [role=slider]')) return;
    if (e.key === ' ' && !at.closest?.('button, summary, [role=switch]')) { did(); toggle(); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { did(); nudge(e.key === 'ArrowLeft' ? -1 : 1); } else if (k === 'i') { did(); pv.pause(); put(withRange(p, pv.moment, p.b, phone, 'a')); } else if (k === 'o') { did(); pv.pause(); put(withRange(p, p.a, pv.moment + p.speed / p.look.fps, phone, 'b')); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { did(); if (sel) ctx.remove(sel); } else if (e.key === 'Escape' && sel) { did(); pick(null); }
  };
  document.addEventListener('keydown', keys); const undoOff = undoScope((op) => el.isConnected && !document.querySelector('.sheet') && step(op));
  /** Three columns when there is room for them. */
  const layout = () => { const w = !phone && el.clientWidth >= WIDE; if (!el.clientWidth || w === wide) return; wide = w; el.classList.toggle('wide', w); over.hidden = !w; (w ? over : side).append(foot); drawTabs(); pv.look(tool === 'crop' && !pv.playing ? 'crop' : 'play', shape); drawPanel(); showTimes(); if (w && lines.possible && !lines.known) void lines.list().then(redraw).catch(() => undefined); };
  const ro = new ResizeObserver(layout); ro.observe(el);

  drawTabs(); drawPanel(); showTimes(); onStore(); drawSum(); pv.set(p); pv.look(tool === 'crop' ? 'crop' : 'play', shape); store.want(p.a, p.b, true); pv.use(store); (back as HTMLButtonElement).disabled = (forth as HTMLButtonElement).disabled = true; if (tool === 'look') void askFilms();
  void engineNow().then((m) => { maker = m; if (alive && tool === 'look') drawPanel(); }).catch(() => undefined);
  const still = () => { stopGuess(); pv.pause(); keepNow(); };
  return { el, actions: [back, forth], rest() { if (asleep) return; asleep = true; still(); store.rest(); }, wake() { if (!asleep) return; asleep = false; store.want(p.a, p.b, true); drawSum(); }, dispose() { still(); alive = false; if (making) toast(t('framesGifMaking'), 'info', 6000, { label: t('cancel'), run: stop }); ro.disconnect(); undoOff(); document.removeEventListener('keydown', keys); strip.close(); pv.close(); void store.close(); } };
}
