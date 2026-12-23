// Quick look (loaded with the first): what a file is without opening it — a picture, a film's still, a song to listen to,
// the first lines of a text, what an archive or a folder holds, an app's version —, with its facts. A phone shows it in a
// sheet, a swipe to the next one; a computer over the page on Space, or beside the list all the time (the preview pane).
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { Track, commits } from '../ui/drag';
import { t, formatBytes, formatDate, localDigits, countFiles, countFolders, countItems } from '../i18n';
import { kindOfFile } from './taskFiles';
import { typeWord } from './filesPc';
import { pageStyles } from './filesPages';
import { nameEl, type Entry } from './files';

export interface Meta { exif?: Record<string, string | number>; media?: Record<string, string>; apk?: Record<string, string | number> }
export interface PeekHost {
  iconOf(e: Entry): string; /** A small picture, where the list has one. */ thumb(el: HTMLElement, e: Entry): void; /** A large still of a picture, film or document; null: none. */ still(e: Entry): Promise<string | null>;
  url(e: Entry): Promise<string | null>; head(e: Entry): Promise<string | null>; meta(e: Entry): Promise<Meta | null>;
  /** What a folder or an archive holds at its top; null where that cannot be said. */ inside(e: Entry): Promise<Entry[] | null>; /** A folder's size and counts, where known. */ size(e: Entry): Promise<{ bytes: number; files: number; folders: number; sure: boolean } | null>;
  open(e: Entry): void; info(e: Entry): void; share: ((e: Entry) => void) | null; del(e: Entry): void; /** The page follows what is looked at. */ follow?(e: Entry): void;
}
const TEXT = /\.(txt|nfo|md|log|json|xml|srt|ass|ssa|vtt|csv|ini|cfg|conf|ya?ml|toml|html?|css|js|mjs|ts|py|sh|bat|java|kt|c|h|cpp|rs|go|sql|lrc|cue|m3u8?|url)$/i;
const ARC = /\.(zip|7z|rar|tar|gz|tgz|xz|bz2|zst|cbz|cbr|cb7|apks|xapk|apkm|jar)$/i;
const clock = (ms: number): string => { const s = Math.round(ms / 1000); const m = Math.floor(s / 60) % 60, H = Math.floor(s / 3600); return `${H ? `${H}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
/** What the file says of itself, as pairs to show. */
export function facts(m: Meta | null): [string, string][] {
  const out: [string, string][] = []; const add = (k: string, ...v: unknown[]) => { const s = v.filter(Boolean).join(' · '); if (s) out.push([k, s]); }; const side = (w: unknown, x: unknown) => (Number(w) > 0 && Number(x) > 0 ? `${w}×${x}` : '');
  if (m?.exif) { const x = m.exif; add(t('fpDims'), side(x.width, x.height)); add(t('fpCamera'), x.make && x.model ? (String(x.model).startsWith(String(x.make)) ? x.model : `${x.make} ${x.model}`) : x.model ?? x.make); add(t('fpTaken'), x.taken); }
  if (m?.media) { const x = m.media; add(t('fpLength'), Number(x.duration) > 0 ? clock(Number(x.duration)) : ''); add(t('fpDims'), side(x.width, x.height)); add(t('fpTrack'), x.title, x.artist, x.album); }
  if (m?.apk) { const x = m.apk; add(t('filesApp'), x.label, x.version ? `v${x.version}` : ''); add(t('fpPackage'), x.package); add('', x.installedVersion ? t('filesInstalledVersion', { v: String(x.installedVersion) }) : t('filesNotInstalled')); }
  return out.filter(([, v]) => v);
}
export interface PeekView { el: HTMLElement; show(e: Entry): void; /** Several chosen, or none. */ say(title: string, sub: string): void; dispose(): void }
export function peekView(host: PeekHost): PeekView {
  pageStyles(); const stage = h('div', { class: 'fx-pk-stage' }); const name = h('div', { class: 'fx-pk-name' }); const list = h('dl', { class: 'fx-pk-facts' }); const el = h('div', { class: 'fx-peek' }, stage, name, list);
  let my = 0; let sound: HTMLAudioElement | null = null; const quiet = () => { sound?.pause(); sound?.removeAttribute('src'); sound = null; };
  const line = (k: string, v: string) => h('div', null, h('dt', null, k), h('dd', null, h('bdi', null, v)));
  const big = (e: Entry): HTMLElement => { const x = h('span', { class: `fx-pk-ic files-ic${e.dir ? ' dir' : ''}` }, icon(host.iconOf(e))); if (!e.dir) host.thumb(x, e); return x; };
  const player = (url: string): HTMLElement => {
    const a = sound = new Audio(); a.preload = 'metadata'; a.src = url; const at = h('small', { class: 'src' }, '0:00'); const range = h('input', { type: 'range', min: '0', max: '1000', value: '0', 'aria-label': t('fpLength') }) as HTMLInputElement;
    const b = iconButton('play', t('play'), () => { if (a.paused) void a.play().catch(() => box.classList.add('off')); else a.pause(); }); const box = h('div', { class: 'fx-pk-sound' }, b, range, at);
    const paint = () => { b.replaceChildren(icon(a.paused ? 'play' : 'pause')); }; a.onplay = a.onpause = paint; a.onended = paint; a.ontimeupdate = () => { if (a.duration > 0) range.value = String(Math.round((a.currentTime / a.duration) * 1000)); at.textContent = clock(a.currentTime * 1000); }; a.onerror = () => box.classList.add('off');
    range.oninput = () => { if (a.duration > 0) a.currentTime = (Number(range.value) / 1000) * a.duration; }; return box;
  };
  const names = (l: Entry[]): HTMLElement => h('ul', { class: 'fx-pk-list' }, ...l.slice(0, 60).map((x) => { const ic = h('span', { class: `files-ic${x.dir ? ' dir' : ''}` }, icon(host.iconOf(x))); if (!x.dir) host.thumb(ic, x); return h('li', null, ic, nameEl(x.name), h('small', { class: 'src' }, x.dir || x.size < 0 ? '' : formatBytes(x.size))); }), l.length > 60 ? h('li', { class: 'src' }, `+${localDigits(l.length - 60)}`) : null);
  const show = async (e: Entry) => {
    const n = ++my; const old = () => n !== my; quiet(); stage.className = 'fx-pk-stage'; const k = kindOfFile(e.name); stage.replaceChildren(big(e)); name.replaceChildren(h('b', null, nameEl(e.name)));
    const base = [line(t('filesKind'), typeWord(e)), ...(e.dir || e.size < 0 ? [] : [line(t('fileSize'), formatBytes(e.size))]), ...(e.mtime > 0 ? [line(t('fileDate'), formatDate(e.mtime))] : [])]; list.replaceChildren(...base);
    const more = (rows: [string, string][]) => { if (!old()) list.append(...rows.map(([a, b]) => line(a, b))); };
    try {
      if (e.dir) {
        void host.size(e).then((s) => { if (s) more([[t('fileSize'), `${s.sure ? '' : '≈ '}${formatBytes(s.bytes)}`], [t('fpHolds'), `${countFiles(s.files)} · ${countFolders(s.folders)}`]]); });
        const l = await host.inside(e); if (old() || !l) return; if (l.length) { stage.className = 'fx-pk-stage list'; stage.replaceChildren(names(l)); } else stage.append(h('small', { class: 'src' }, t('folderEmpty'))); return;
      }
      void host.meta(e).then((m) => more(facts(m)), () => undefined);
      if (TEXT.test(e.name)) { const x = await host.head(e); if (old()) return; if (x !== null) { stage.className = 'fx-pk-stage text'; stage.replaceChildren(h('pre', { dir: 'auto' }, x || ' ')); return; } }
      if (ARC.test(e.name)) { const l = await host.inside(e); if (old()) return; if (l?.length) { stage.className = 'fx-pk-stage list'; stage.replaceChildren(names(l)); more([[t('fpHolds'), countItems(l.length)]]); return; } }
      if (k === 'audio') { const u = await host.url(e); if (old() || !u) return; stage.append(player(u)); return; }
      const u = await host.still(e); if (old() || !u) return; const img = h('img', { alt: '', class: 'fx-pk-img', draggable: 'false' }) as HTMLImageElement;
      img.onload = () => { if (old()) return; stage.className = 'fx-pk-stage pic'; stage.replaceChildren(img, ...(k === 'video' ? [h('button', { type: 'button', class: 'fx-pk-play', 'aria-label': t('play'), onclick: () => host.open(e) }, icon('play'))] : [])); }; img.src = u;
    } catch { /* the icon and the facts stand */ }
  };
  return { el, show: (e) => void show(e), say: (a, b) => { my++; quiet(); stage.className = 'fx-pk-stage'; stage.replaceChildren(h('span', { class: 'fx-pk-ic files-ic' }, icon('eye'))); name.replaceChildren(h('b', null, a), b ? h('small', { class: 'src' }, b) : ''); list.replaceChildren(); }, dispose: () => { my++; quiet(); } };
}

/** One file after another looked at, over the page. */
export function peek(items: Entry[], start: number, host: PeekHost): void {
  let i = start; const view = peekView(host); const pc = document.documentElement.classList.contains('pc'); const rtl = document.documentElement.dir === 'rtl'; const count = h('small', { class: 'src fx-pk-n', dir: 'ltr' });
  const sh = openSheet(t('fpPeek'), t('close'), { onClose: () => { window.removeEventListener('keydown', key, true); view.dispose(); } }); sh.el.classList.add('fx-peek-sheet'); sh.el.querySelector('h3')?.append(count);
  const leave = (run: () => void) => () => { sh.close(); run(); }; const it = () => items[i];
  const go = (d: number) => { if (items.length < 2) return; i = (i + d + items.length) % items.length; show(); };
  const show = () => { count.textContent = items.length > 1 ? `${localDigits(i + 1)} / ${localDigits(items.length)}` : ''; view.show(it()); host.follow?.(it()); };
  const key = (ev: KeyboardEvent) => {
    const all = document.querySelectorAll('.sheet'); if (all[all.length - 1] !== sh.el || (ev.target as HTMLElement).tagName === 'INPUT') return; const on = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const run = ev.key === on || ev.key === 'ArrowDown' ? () => go(1) : ev.key === back || ev.key === 'ArrowUp' ? () => go(-1) : ev.key === ' ' ? sh.close : ev.key === 'Enter' && !(ev.target as HTMLElement).closest('.sheet button') ? leave(() => host.open(it())) : null; if (!run) return; ev.preventDefault(); ev.stopImmediatePropagation(); run();
  };
  window.addEventListener('keydown', key, true);
  if (items.length > 1) {
    // (Across: the next one or the one before, following the finger; up and down stay the sheet's and the text's own.)
    let tr: Track | null = null, x0 = 0, y0 = 0, axis = ''; const stage = view.el.firstElementChild as HTMLElement; const back = () => { stage.style.transition = 'transform 180ms var(--ease-emph)'; stage.style.transform = ''; tr = null; axis = ''; };
    stage.addEventListener('pointerdown', (ev) => { if (ev.pointerType === 'mouse' || (ev.target as HTMLElement).closest('input, button')) return; x0 = ev.clientX; y0 = ev.clientY; tr = new Track(x0, y0); axis = ''; stage.style.transition = 'none'; });
    stage.addEventListener('pointermove', (ev) => { if (!tr) return; tr.add(ev.clientX, ev.clientY, ev.timeStamp); const dx = ev.clientX - x0, dy = ev.clientY - y0; if (!axis && Math.hypot(dx, dy) > 10) { axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y'; if (axis === 'x') stage.setPointerCapture(ev.pointerId); } if (axis === 'x') stage.style.transform = `translateX(${dx}px)`; });
    stage.addEventListener('pointerup', (ev) => { if (!tr) return; const dx = ev.clientX - x0; const v = tr.velocity('x', ev.timeStamp) ?? 0; const turn = axis === 'x' && commits(Math.abs(dx), 60, Math.abs(v) * (Math.sign(v) === Math.sign(dx) ? 1 : 0), 0.5, 30); back(); if (turn) go(dx * (rtl ? -1 : 1) < 0 ? 1 : -1); });
    stage.addEventListener('pointercancel', back);
    if (pc) view.el.append(h('div', { class: 'fx-pk-nav' }, iconButton('chevronLeft', t('previous'), () => go(-1)), iconButton('chevronRight', t('next'), () => go(1))));
  }
  sh.body.append(view.el);
  sh.actions.append(...(host.share && !it().dir ? [iconButton('share', t('share'), () => host.share!(it()))] : []), iconButton('info', t('properties'), leave(() => host.info(it()))), iconButton('trash', t('delete'), leave(() => host.del(it()))),
    h('button', { type: 'button', class: 'btn primary', onclick: leave(() => host.open(it())) }, icon('external'), t('open')));
  show();
}
