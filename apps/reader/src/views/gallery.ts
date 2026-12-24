// Image gallery: every picture from the open books, with a lightbox.
import { zoomable, type Zoomable } from '../ui/zoom';
import { h, icon, iconButton, clear } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { ImageRef } from '../formats/types';
import { shareFile, fetchAsBlob, saveImage, copyImage } from '../ui/share';
import { toast } from '../ui/dom';
import { pushLayer } from '../ui/backstack';

/** `startAt` opens straight into the lightbox; with `lightboxOnly` the grid never shows and closing the picture closes everything. */
export function openGallery(images: ImageRef[], onJump: (anchor: string) => void, opts: { startAt?: number; lightboxOnly?: boolean; /** a line over the pictures, with a button (a novel's chapters still to fetch) */ note?: { text: string; action?: { label: string; run(say: (text: string) => void): Promise<void> } } } = {}): () => void {
  const grid = h('div', { class: 'gallery-grid' });
  const body = h('div', { class: 'gallery-body' }, grid);
  if (opts.note) {
    const say = h('span', { class: 'src' }, opts.note.text);
    const box = h('div', { class: 'gallery-note' }, say);
    if (opts.note.action) {
      const a = opts.note.action;
      const btn = h('button', { type: 'button', class: 'btn tonal small' }, icon('download'), a.label) as HTMLButtonElement;
      btn.addEventListener('click', async () => { btn.disabled = true; try { await a.run((text) => { say.textContent = text; }); } catch (e) { toast(String((e as Error)?.message ?? e), 'error'); btn.disabled = false; } });
      box.append(btn);
    }
    body.prepend(box);
  }
  const close = () => { root.remove(); offRoot(); window.removeEventListener('keydown', onKey); };
  const root = h('div', { class: 'view', style: { position: 'fixed', inset: '0', zIndex: '45', background: 'var(--bg)' }, role: 'dialog', 'aria-label': t('galleryTitle') },
    h('header', { class: 'topbar' }, iconButton('back', t('back'), close), h('div', { class: 'title' }, t('galleryTitle'), h('small', null, t('galleryCount', { n: images.length })))),
    body);

  if (!images.length) body.append(h('div', { class: 'empty' }, icon('images'), h('p', null, t('galleryEmpty'))));
  /** Object URL of a picture, decompressing lazily loaded ones on first use. */
  const srcOf = async (im: ImageRef): Promise<string> => { if (!im.src && im.load) im.src = await im.load(); return im.src; };
  const lazyImg = (im: ImageRef, attrs: Record<string, string>) => { const el = h('img', { ...attrs, alt: im.alt ?? '' }) as HTMLImageElement; void srcOf(im).then((u) => { if (u) el.src = u; }); return el; };
  images.forEach((img, i) => {
    grid.append(h('button', { type: 'button', onclick: () => lightbox(i) },
      lazyImg(img, { loading: 'lazy', decoding: 'async' }),
      h('span', { class: 'cap', dir: 'auto' }, img.alt || img.bookTitle)));
  });

  let lb: HTMLElement | null = null;
  let current = 0;
  let zoom: Zoomable | null = null;
  // (The picture's full view and the grid: each a layer of Back's stack — src/ui/backstack.ts —, the picture over the grid.)
  let offLb: (() => void) | null = null;
  const closeLb = () => { zoom?.dispose(); zoom = null; lb?.remove(); lb = null; offLb?.(); offLb = null; if (opts.lightboxOnly) close(); };
  const blobOf = async (src: string) => { const blob = await fetchAsBlob(src); const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg'); return { blob, ext }; };
  function lightbox(i: number) {
    current = i;
    const img = images[i];
    const go = (d: 1 | -1) => { current = (current + d + images.length) % images.length; render(); };
    const render = () => {
      const im = images[current];
      zoom?.dispose(); zoom = null;
      clear(lb!);
      // (Pinch, double tap, the wheel: a closer look; a tap closes it, a swipe goes to the next picture.)
      const stage = h('div', { class: 'lb-img' }, lazyImg(im, {}));
      zoom = zoomable(stage, () => stage.querySelector('img'), { tap: closeLb, swipe: images.length > 1 ? go : undefined });
      lb!.append(
        stage,
        h('div', { class: 'lb-bar' },
          iconButton('chevronLeft', t('previousPage'), () => { current = (current - 1 + images.length) % images.length; render(); }),
          h('span', { class: 'cap', dir: 'auto' }, `${localDigits(current + 1)} / ${localDigits(images.length)} · ${im.alt || t('imageFrom', { title: im.bookTitle })}`),
          opts.lightboxOnly ? null : iconButton('target', t('jumpToImage'), () => { lb?.remove(); lb = null; close(); onJump(im.anchor); }),
          iconButton('download', t('saveImage'), async () => { try { const { blob, ext } = await blobOf(await srcOf(im)); await saveImage(blob, `${(im.bookTitle || 'image').slice(0, 30)}-${current + 1}.${ext}`); } catch (err) { toast(String((err as Error).message ?? err), 'error'); } }),
          iconButton('copy', t('copyImage'), async () => { try { const { blob } = await blobOf(await srcOf(im)); if (await copyImage(blob)) toast(t('copied')); } catch (err) { toast(String((err as Error).message ?? err), 'error'); } }),
          iconButton('external', t('shareImage'), async () => { try { const { blob, ext } = await blobOf(await srcOf(im)); await shareFile(blob, `image-${current + 1}.${ext}`, im.bookTitle); } catch { /* ignore */ } }),
          iconButton('chevronRight', t('nextPage'), () => { current = (current + 1) % images.length; render(); }),
          (() => { const b = iconButton('close', t('close'), closeLb); b.classList.add('lb-close'); return b; })(),
        ));
    };
    lb = h('div', { class: 'lightbox', role: 'dialog' });
    document.body.append(lb);
    offLb?.(); offLb = pushLayer(closeLb, lb);
    render();
    void img;
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); if (lb) closeLb(); else close(); }
    else if (lb && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { current = (current + (e.key === 'ArrowRight' ? 1 : -1) + images.length) % images.length; lightbox(current); lb?.previousElementSibling?.remove(); document.querySelectorAll('.lightbox').forEach((x, j, all) => { if (j < all.length - 1) x.remove(); }); }
  };
  window.addEventListener('keydown', onKey);
  if (opts.lightboxOnly) root.style.display = 'none';
  document.body.append(root);
  const offRoot = opts.lightboxOnly ? () => undefined : pushLayer(close, root);
  if (opts.startAt !== undefined && images[opts.startAt]) lightbox(opts.startAt);
  return close;
}
