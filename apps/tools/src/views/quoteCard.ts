// Quote card: a subtitle line over its frame as a picture to share, in the viewer's own subtitle style. Opened from a
// scene found (views/scenes.ts) and from the player's picture sheet (player/quoteNow.ts). The sheet shows the picture itself; what is
// changed is drawn at once.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { nativePlatform } from '../native';
import { drawCard, type CardShape, type CardStyle } from '../scenes/cardDraw';
import css from '../styles/quotecard.css' with { type: 'text' };

export interface QuoteAsk { /** The video and the time of the frame… */ path?: string; t?: number; /** …or the frame itself. */ frame?: Blob; text: string; other?: string; title?: string; ep?: string; at?: number }
const KEY = 'kt.quoteCard';
interface Kept { shape: CardShape; title: boolean; other: boolean }
const kept = (): Kept => { try { return { shape: 'frame', title: true, other: false, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>) }; } catch { return { shape: 'frame', title: true, other: false }; } };

/** The viewer's style as the card draws it; the font loaded into the page first. */
async function styleOf(): Promise<CardStyle> {
  const [{ getPrefs }, F, { UTHMAN_SUB_FONT }] = await Promise.all([import('../player/prefs'), import('../player/subFont'), import('../player/fontResolve')]); const P = getPrefs(); const font = F.effectiveFont();
  await Promise.all([F.ensureFace(font), F.ensureFace(UTHMAN_SUB_FONT)]).catch(() => undefined);
  return { font, bold: P.subBold, italic: P.subItalic, color: P.subColor, outline: P.subOutline, outlineWidth: P.subOutlineWidth, background: P.subBackground, bgOpacity: P.subBgOpacity / 100, boxColor: P.subBoxColor || '#000000', opacity: Math.max(0.4, (P.subOpacity ?? 100) / 100), size: P.subSize };
}
async function frameOf(o: QuoteAsk): Promise<Blob> {
  if (o.frame) return o.frame;
  const { captureIO } = await import('../capture/io'); const io = captureIO(); const id = `quote-${Date.now().toString(36)}`; const src = io.kind === 'web' ? (await (await import('../player/files')).localFileUrl(o.path!)) ?? o.path! : o.path!;
  const out = io.kind === 'web' ? undefined : await io.temp(`${id}.jpg`, '');
  try { await io.probe(src).catch(() => undefined); const r = await io.frame(src, o.t ?? 0, { width: 1920, format: 'jpg', quality: 94, out }, id); const b = r.bytes ?? (out ? await io.read(out) : null); if (!b || b.length < 200) throw new Error('frame'); return new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }); }
  finally { if (out) await io.remove(out).catch(() => undefined); }
}

export async function quoteCard(o: QuoteAsk): Promise<void> {
  if (!document.getElementById('qc-css')) document.head.append(h('style', { id: 'qc-css' }, css as string));
  const K = kept(); const sh = openSheet(t('qcTitle'), t('close'), { stack: true }); sh.el.classList.add('qc-sheet');
  const canvas = h('canvas', { class: 'qc-canvas', role: 'img', 'aria-label': o.text }) as HTMLCanvasElement; const stage = h('div', { class: 'qc-stage busy' }, canvas);
  const line = h('textarea', { class: 'text-input qc-text', rows: '2', dir: 'auto', 'aria-label': t('qcLine') }) as HTMLTextAreaElement; line.value = o.text;
  const shapes = h('div', { class: 'chips qc-shapes', role: 'group', 'aria-label': t('qcShape') }); let im: ImageBitmap | null = null; let st: CardStyle | null = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(K)); } catch { /* full */ } };
  const draw = () => {
    shapes.replaceChildren(...([['frame', t('qcFrame')], ['square', t('qcSquare')], ['story', t('qcStory')]] as const).map(([k, label]) => h('button', { type: 'button', class: 'chip' + (K.shape === k ? ' on' : ''), 'aria-pressed': String(K.shape === k), onclick: () => { K.shape = k; save(); draw(); } }, h('i', { class: `qc-sh ${k}`, 'aria-hidden': 'true' }), label)));
    if (!im || !st) return;
    drawCard(canvas, im, { shape: K.shape, text: line.value.replace(/\s+/g, ' ').trim(), other: K.other ? o.other : undefined, title: K.title ? o.title : undefined, sub: o.ep, style: st, ui: getComputedStyle(document.body).fontFamily || 'Inter, sans-serif', rtl: document.documentElement.dir === 'rtl' });
    stage.style.setProperty('--ar', `${canvas.width / canvas.height}`);
  };
  const sw = (label: string, k: 'title' | 'other') => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', role: 'switch', checked: K[k], onchange: (e: Event) => { K[k] = (e.target as HTMLInputElement).checked; save(); draw(); } }));
  line.addEventListener('input', draw);
  sh.body.append(h('div', { class: 'qc-in' }, stage, h('div', { class: 'qc-side' }, line, shapes, o.title ? sw(t('qcWithTitle'), 'title') : null, o.other ? sw(t('qcWithOther'), 'other') : null)));
  const blob = (): Promise<Blob> => new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
  const plat = nativePlatform(); const name = `${(o.title ?? 'Quote').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 60).trim() || 'Quote'}${o.ep ? ` ${o.ep.replace(/[<>:"/\\|?*\u2066-\u2069]/g, '')}` : ''} ${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.png`;
  const run = (b: HTMLButtonElement, f: () => Promise<void>) => { b.disabled = true; void f().catch((e) => toast(String((e as Error).message ?? e), 'error', 6000)).finally(() => { b.disabled = false; }); };
  const btn = (cls: string, ic: string, label: string, act: string, f: () => Promise<void>) => { const b = h('button', { type: 'button', class: `btn ${cls}`, 'data-act': act, disabled: true, onclick: () => run(b, f) }, icon(ic), label) as HTMLButtonElement; return b; };
  const temp = async (): Promise<string> => { const { captureIO } = await import('../capture/io'); return captureIO().tempBytes(name, new Uint8Array(await (await blob()).arrayBuffer()), 'share'); };
  const saveIt = async () => {
    const { savePicture } = await import('../scenes/savePicture'); const where = await savePicture(await blob(), name, o.title ?? '', plat === 'android' ? temp : undefined); if (where) toast(t('shotSavedTo', { show: where }));
  };
  const acts = plat === 'android' ? [btn('tonal', 'download', t('save'), 'save', saveIt), btn('primary', 'share', t('share'), 'share', async () => { const { shareFiles } = await import('../ui/shareMany'); await shareFiles([await temp()]); })]
    : [btn('tonal', 'copy', t('copy'), 'copy', async () => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await blob() })]); toast(t('copied')); }), btn('primary', 'download', t('save'), 'save', saveIt)];
  sh.actions.append(...acts); draw();
  try {
    const [f, s] = await Promise.all([frameOf(o), styleOf()]); im = await createImageBitmap(f); st = s; await document.fonts.ready; draw(); stage.classList.remove('busy'); for (const b of acts) b.disabled = false;
  } catch { stage.classList.remove('busy'); stage.replaceChildren(h('p', { class: 'empty small' }, icon('alert'), t('qcNoFrame'), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void quoteCard(o); } }, icon('refresh'), t('tryAgain')))); }
}
