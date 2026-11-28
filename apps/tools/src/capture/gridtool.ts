// Capture — the grid tool: any pictures (from the results, the gallery, or files) made into one contact sheet:
// columns × rows or as many rows as needed, the gaps, the background, rounded corners, a header line on or off, each
// tile's time on or off, the output's width and format; the pictures dragged into their order; a live preview with
// its size; saved beside the batch (a computer, a phone) or downloaded (the web build). Uses the engine's grid.
import { h, iconButton, openSheet, toast, pickButton } from '../ui/dom';
import { t } from '../i18n';
import { captureIO } from './io';
import { GRID_BACKGROUNDS, GRID_PRESETS, type GridOptions } from './grid';
import { timeLabel } from './job';
import { itemBytes, itemUrl } from './ops';
import { unique } from './naming';
import { getLib } from './live';
import { galleryList } from './library';

export interface GridSrc { path?: string; file?: File; name: string; t?: number }
const isPc = () => document.documentElement.classList.contains('pc');

export function openGridTool(o: { items?: GridSrc[]; header?: string; dir?: string; /** The saved sheet's name (before « grid»). */ name?: string } = {}): void {
  const io = captureIO(); let items: GridSrc[] = (o.items ?? []).slice(0, 120);
  let g: GridOptions = { ...GRID_PRESETS.storyboard, header: !!o.header, palette: false };
  let auto = true; let header = o.header ?? '';
  const urls = new Map<GridSrc, string>(); const own: string[] = [];
  const sh = openSheet(t('capGridTool'), t('close'), { onClose: () => { alive = false; for (const u of own) URL.revokeObjectURL(u); if (prevUrl) URL.revokeObjectURL(prevUrl); } });
  sh.el.classList.add('cap-gridtool'); let alive = true;
  const urlOf = async (s: GridSrc) => { const had = urls.get(s); if (had) return had; let u: string | null = null; if (s.file) { u = URL.createObjectURL(s.file); own.push(u); } else if (s.path) u = await itemUrl(s.path); if (u) urls.set(s, u); return u ?? ''; };
  const cols = () => (auto ? Math.max(1, Math.min(6, Math.round(Math.sqrt(items.length * 1.2)) || 1)) : g.cols);

  // ---- the pictures, in order (drag one onto another's place; or its arrows)
  const strip = h('div', { class: 'cap-gt-strip', role: 'list', 'aria-label': t('capGtPictures') });
  let dragFrom = -1;
  const drawStrip = () => {
    strip.replaceChildren(...items.map((s, i) => {
      const im = h('img', { alt: '', draggable: false }) as HTMLImageElement; void urlOf(s).then((u) => { im.src = u; });
      const el = h('div', { class: 'cap-gt-item', role: 'listitem', draggable: true, 'data-i': String(i), title: s.name,
        ondragstart: (e: DragEvent) => { dragFrom = i; e.dataTransfer?.setData('text/plain', String(i)); }, ondragover: (e: Event) => e.preventDefault(),
        ondrop: (e: Event) => { e.preventDefault(); if (dragFrom >= 0 && dragFrom !== i) move(dragFrom, i); dragFrom = -1; } },
        im, h('span', { class: 'cap-gt-n', dir: 'ltr' }, String(i + 1)),
        h('div', { class: 'cap-gt-acts' }, iconButton('chevronLeft', t('capGtEarlier'), () => move(i, i - 1)), iconButton('close', t('capGtRemove'), () => { items.splice(i, 1); changed(); }), iconButton('chevronRight', t('capGtLater'), () => move(i, i + 1))));
      return el;
    }), ...(items.length ? [] : [h('p', { class: 'hint' }, t('capGtEmpty'))]));
  };
  const move = (a: number, b: number) => { if (b < 0 || b >= items.length) return; const [x] = items.splice(a, 1); items.splice(b, 0, x); changed(); };
  const addFiles = async () => {
    if (io.kind === 'web') { const inp = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => { for (const f of Array.from(inp.files ?? [])) items.push({ file: f, name: f.name }); inp.remove(); changed(); } }) as HTMLInputElement; document.body.append(inp); inp.click(); return; }
    const { pickFiles } = await import('../archives'); const ps = (await pickFiles(true).catch(() => [] as string[])).filter((p) => /\.(png|jpe?g|webp|gif)$/i.test(p));
    for (const p of ps) items.push({ path: p, name: p.split(/[\\/]/).pop() ?? p }); changed();
  };
  const fromGallery = () => {
    const all = galleryList(getLib(), { kind: 'all', sort: 'date' }).filter((x) => x.kind !== 'gif'); const chosen = new Set<string>();
    const pk = openSheet(t('capGtFromGallery'), t('close'), { stack: true }); pk.el.classList.add('cap-gt-pick');
    const tiles = h('div', { class: 'cap-res-tiles' }, ...all.map((x) => { const im = h('img', { alt: '' }) as HTMLImageElement; void itemUrl(x.path).then((u) => { im.src = u ?? ''; }); const b = h('button', { type: 'button', class: 'cap-rtile', 'aria-pressed': 'false', 'aria-label': x.name, onclick: () => { if (chosen.has(x.path)) chosen.delete(x.path); else chosen.add(x.path); b.setAttribute('aria-pressed', String(chosen.has(x.path))); } }, im, x.t !== undefined ? h('span', { class: 'cap-time', dir: 'ltr' }, timeLabel(x.t)) : null); return b; }));
    pk.body.append(all.length ? tiles : h('p', { class: 'hint' }, t('capGalleryEmpty')));
    pk.actions.classList.add('cap-actions'); pk.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => pk.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary', onclick: () => { for (const x of all) if (chosen.has(x.path)) items.push({ path: x.path, name: x.name, t: x.t }); pk.close(); changed(); } }, t('capGtAdd')));
  };

  // ---- the options
  const form = h('div', { class: 'cap-form cap-gt-form' });
  const step = (label: string, v: number, lo: number, hi: number, fn: (x: number) => void, by = 1, shown?: string) => h('div', { class: 'row cap-steprow' }, h('span', null, label), h('div', { class: 'cap-step', dir: 'ltr' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capLess')} — ${label}`, disabled: v <= lo, onclick: () => fn(Math.max(lo, v - by)) }, '−'), h('output', null, shown ?? String(v)), h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capMore')} — ${label}`, disabled: v >= hi, onclick: () => fn(Math.min(hi, v + by)) }, '+')));
  const sw = (label: string, on: boolean, fn: (v: boolean) => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => fn((e.target as HTMLInputElement).checked) }));
  const set = (p: Partial<GridOptions>) => { g = { ...g, ...p }; changed(); };
  const drawForm = () => {
    form.replaceChildren(...[
      sw(t('capGtAutoCols'), auto, (v) => { auto = v; if (!v) g.cols = cols(); changed(); }),
      auto ? null : step(t('capGridColumns'), g.cols, 1, 8, (v) => set({ cols: v })),
      step(t('capGtRows'), g.rows, 0, 20, (v) => set({ rows: v }), 1, g.rows ? String(g.rows) : t('capGtRowsAuto')),
      step(t('capGtGap'), g.gap, 0, 48, (v) => set({ gap: v, margin: Math.max(v, 0) * 2 }), 4),
      step(t('capGtCorners'), g.radius, 0, 32, (v) => set({ radius: v }), 4),
      h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capGridBackground')), h('div', { class: 'cap-swatches', role: 'group', 'aria-label': t('capGridBackground') }, ...Object.entries(GRID_BACKGROUNDS).map(([k, c]) => h('button', { type: 'button', class: 'cap-swatch', title: k, 'aria-label': k, 'aria-pressed': String(g.background === k), style: { background: c }, onclick: () => set({ background: k }) })))),
      sw(t('capGridHeader'), g.header, (v) => set({ header: v })),
      g.header ? h('input', { type: 'text', class: 'cap-text', dir: 'auto', 'aria-label': t('capGtHeaderText'), placeholder: t('capGtHeaderText'), value: header, oninput: (e: Event) => { header = (e.target as HTMLInputElement).value; schedule(); } }) : null,
      sw(t('capGridLabels'), g.labels, (v) => set({ labels: v })),
      h('div', { class: 'row' }, h('span', null, t('capGtWidth')), pickButton(t('capGtWidth'), ([1280, 1920, 2560, 3840] as const).map((w) => [String(w), `${w} px`] as [string, string]), String(g.width), (v) => set({ width: Number(v) }), t('close'))),
      h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capFormat')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capFormat') }, ...([['jpg', 'JPEG'], ['png', 'PNG'], ['webp', 'WebP']] as const).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(g.format === k), onclick: () => set({ format: k }) }, l))))].filter((x): x is NonNullable<typeof x> => !!x));
  };

  // ---- the live preview
  const preview = h('img', { class: 'cap-gt-preview', alt: t('capGtPreview') }) as HTMLImageElement; const size = h('p', { class: 'cap-gt-size', dir: 'ltr', 'aria-live': 'polite' });
  let prevUrl = ''; let made: { bytes: Uint8Array; width: number; height: number } | null = null; let timer = 0; let busy = 0;
  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(() => void render(), 250); };
  const render = async () => {
    const my = ++busy; if (!items.length) { made = null; preview.removeAttribute('src'); size.textContent = ''; return; }
    const blobs: { image: Uint8Array | Blob; label?: string }[] = [];
    for (const s of items) { const b = s.file ? s.file : s.path ? await itemBytes(s.path) : null; if (b) blobs.push({ image: b, label: s.t !== undefined ? timeLabel(s.t) : undefined }); }
    if (my !== busy || !alive || !blobs.length) return;
    let aspect = 16 / 9; try { const bm = await createImageBitmap(blobs[0].image instanceof Blob ? blobs[0].image : new Blob([blobs[0].image as Uint8Array<ArrayBuffer>])); aspect = bm.width / bm.height; bm.close(); } catch { /* the default */ }
    const opts = { ...g, cols: cols(), maxRows: 40 }; const { drawGrid } = await import('./gridDraw');
    const sheets = await drawGrid(blobs, aspect, opts, header).catch(() => []); if (my !== busy || !alive || !sheets.length) return;
    made = sheets[0]; if (prevUrl) URL.revokeObjectURL(prevUrl); prevUrl = URL.createObjectURL(new Blob([made.bytes as Uint8Array<ArrayBuffer>], { type: g.format === 'png' ? 'image/png' : g.format === 'webp' ? 'image/webp' : 'image/jpeg' })); preview.src = prevUrl;
    size.textContent = `${made.width} × ${made.height} px${sheets.length > 1 ? ` · ${t('capGtSheets', { n: String(sheets.length) })}` : ''}`;
  };
  const changed = () => { drawStrip(); drawForm(); schedule(); paintActs(); };
  const save = async () => {
    if (!made) return; const ext = g.format; const stem = (o.name?.trim() || header.trim() || 'grid').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80).trim() || 'grid';
    if (io.kind === 'web') { (await import('./webkeep')).download(new Blob([made.bytes as Uint8Array<ArrayBuffer>]), `${stem} grid.${ext}`); toast(t('capGtSaved')); return; }
    try {
      const dir = o.dir || await io.defaultDir(); const name = unique(`${stem} grid`, ext, new Set((await io.names(dir)).map((x) => x.toLowerCase()))); const path = io.join(dir, name);
      await io.write(path, made.bytes); toast(t('capGtSavedAt', { name }), 'info', 5000, isPc() ? { label: t('openFolder'), run: () => void io.open(dir) } : undefined); sh.close();
    } catch (e) { toast(t('capFailed', { why: String((e as Error)?.message ?? e).slice(0, 160) }), 'error'); }
  };
  // (Tools 0.24: the same pictures, in this order, made into a GIF instead — framesGif.ts; a computer or a phone.)
  const gifBtn = io.kind === 'web' ? null : h('button', { type: 'button', class: 'btn tonal', 'data-act': 'gt-gif', onclick: () => { const xs = items.filter((x) => x.path).map((x) => ({ path: x.path!, name: x.name, t: x.t })); if (xs.length < 2) { toast(t('framesGifNone'), 'error'); return; } void import('./framesGif').then((m) => m.openFramesGif({ items: xs, name: o.name, dir: o.dir })); } }, t('framesGifMake'));
  const acts = h('div', { class: 'cap-gt-adds' }, h('button', { type: 'button', class: 'btn tonal', onclick: fromGallery }, t('capGtFromGallery')), h('button', { type: 'button', class: 'btn tonal', onclick: () => void addFiles() }, t('capGtAddFiles')), gifBtn);
  const saveBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => void save() }, t('capSave')) as HTMLButtonElement;
  const paintActs = () => { saveBtn.disabled = !items.length; };
  sh.body.append(h('div', { class: 'cap-gt-layout' }, h('div', { class: 'cap-gt-left' }, strip, acts, h('div', { class: 'cap-gt-pv' }, preview, size)), form));
  sh.actions.classList.add('cap-actions'); sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('cancel')), saveBtn);
  changed();
}
