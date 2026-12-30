// Tiny DOM helpers — no framework, so the bundle stays small and offline-friendly.
import { pushLayer } from './backstack';
import { t, isRtlText } from '../i18n';
import { placePill, placeToast, swipeAway } from './pill';

type Child = Node | string | number | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, unknown> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

/** A name shown greyed in an empty field (used when nothing is typed) in its own direction, whatever the interface's:
 *  an English title in an Arabic field was shown from its middle. */
export function nameAsked<T extends HTMLInputElement>(input: T, name: string): T {
  input.placeholder = name; input.dataset.asks = isRtlText(name) ? 'rtl' : 'ltr'; return input;
}

export function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Inline SVG icons (Lucide-style strokes). */
const PATHS = {
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  library: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  import: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  images: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  toc: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  bookmarkAdd: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><line x1="12" y1="7" x2="12" y2="13"/><line x1="9" y1="10" x2="15" y2="10"/>',
  type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8z"/>',
  pen: '<path d="M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z"/><path d="M13.5 7.5l3 3"/>',
  eraser: '<path d="M7 20h10"/><path d="M4.5 14.5l8-8a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8l-6 6a2 2 0 0 1-2.8 0l-5.2-4z"/><path d="M9 10l5 5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  sortAsc: '<path d="M4 7h10M4 12h7M4 17h4M18 6v12M15 15l3 3 3-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sort: '<path d="M11 5h10"/><path d="M11 9h7"/><path d="M11 13h4"/><path d="m3 17 3 3 3-3"/><path d="M6 18V4"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  pairs: '<rect x="2.5" y="4" width="8.5" height="16" rx="1.5"/><rect x="13" y="4" width="8.5" height="16" rx="1.5"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  cloud: '<path d="M17.5 19a4.5 4.5 0 1 0-.9-8.9A6 6 0 0 0 5 12.3 3.5 3.5 0 0 0 6 19h11.5z"/><path d="M12 13v6"/><path d="m9.5 15.5 2.5-2.5 2.5 2.5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  define: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h6"/><path d="M9 11h6"/>',
  translate: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  speak: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  chevronUp: '<polyline points="18 15 12 9 6 15"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  zoomIn: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>',
  zoomOut: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  scroll: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  books: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7"/><path d="M9 11h5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  empty: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="m9 8 3 3 3-3"/><path d="M12 11v5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  puzzle: '<path d="M14 7h3a2 2 0 0 1 2 2v3h-1.5a1.5 1.5 0 0 0 0 3H19v3a2 2 0 0 1-2 2h-3v-1.5a1.5 1.5 0 0 0-3 0V20H8a2 2 0 0 1-2-2v-3h1.5a1.5 1.5 0 0 0 0-3H6V9a2 2 0 0 1 2-2h3V5.5a1.5 1.5 0 0 1 3 0z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><polyline points="21 3 21 9 15 9"/>',
  note: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/><path d="M9 13h6"/><path d="M9 17h4"/>',
  archive: '<rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  alert: '<path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  key: '<circle cx="8" cy="15.5" r="4.5"/><path d="M11.2 12.3 20 3.5"/><path d="m16.5 7 3 3"/>',
  book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  folderPlus: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M12 10v6"/><path d="M9 13h6"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  flash: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>',
  flashOff: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/><path d="M3 3l18 18"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  file: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/>',
  convert: '<path d="M4 7h12l-3-3"/><path d="M16 7l-3 3"/><path d="M20 17H8l3 3"/><path d="M8 17l3-3"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
  heartFill: '<path fill="currentColor" d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
  // (The comic reader's reading modes: a page and the way it is read — src/views/comic.ts.)
  modeLtr: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 12h8"/><path d="m13 9 3 3-3 3"/>',
  modeRtl: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M16 12H8"/><path d="m11 9-3 3 3 3"/>',
  modeVertical: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 7v9"/><path d="m9 13 3 3 3-3"/>',
  modeStrip: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M6 9h12"/><path d="M6 15h12"/>',
  modeGap: '<rect x="6" y="2" width="12" height="9" rx="1.5"/><rect x="6" y="13" width="12" height="9" rx="1.5"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  minus: '<path d="M5 12h14"/>',
  expand: '<path d="M12 4v16"/><path d="M8 12H2m3-3-3 3 3 3"/><path d="M16 12h6m-3-3 3 3-3 3"/>',
  keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  // (Pins in the library: src/pins.ts.)
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  pinOff: '<path d="M12 17v5"/><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"/><path d="m2 2 20 20"/><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/>',
};

/** The app's icons by name: an unknown one fails the typecheck (it used to draw «…» in silence). */
export type IconName = keyof typeof PATHS;
export const isIcon = (n: string): n is IconName => Object.hasOwn(PATHS, n);
export function icon(name: IconName): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name];
  return svg;
}

export function iconButton(name: IconName, label: string, onClick?: (e: MouseEvent) => void, opts: { pressed?: boolean; text?: boolean } = {}): HTMLButtonElement {
  const b = h('button', { class: 'icon-btn' + (opts.text ? ' has-label' : ''), type: 'button', title: label, 'aria-label': label, 'data-icon': name }, icon(name), opts.text ? h('span', null, label) : null);
  if (opts.pressed !== undefined) b.setAttribute('aria-pressed', String(opts.pressed));
  if (onClick) b.addEventListener('click', onClick);
  // A mouse click must not leave the button focused, or Enter/Space would fire it again later.
  b.addEventListener('click', (e) => { if (e.detail) b.blur(); });
  return b;
}

let toastTimer: number | undefined;
/** A snackbar's one action («Undo», «Redo»…): `run` when tapped (the snackbar then goes). */
export interface ToastAction { label: string; run: () => void }
/** A plain toast raised while a sheet is open never lies over the sheet's labels and switches: above a phone's bottom sheet; under a computer's dialog
 *  (or, with no room there, where it was). */
function liftOverSheet(el: HTMLElement): void {
  const sheets = [...document.querySelectorAll<HTMLElement>('.sheet:not(.as-menu)')]; const sh = sheets[sheets.length - 1];
  if (!sh) { placeToast(el); return; }
  if (getComputedStyle(sh).position !== 'fixed') return;
  const top = sh.offsetTop, h = sh.offsetHeight, th = el.offsetHeight;   // (layout, not the rise animation's moving picture)
  if (document.documentElement.classList.contains('pc')) { if (innerHeight - (top + h) >= th + 24) el.style.bottom = '16px'; return; }
  // (No room above it: an error is still said — over the sheet's title, at the top —; a plain word is let go.)
  if (h + 12 + th + 8 > innerHeight) { if (el.classList.contains('error')) { el.style.bottom = 'auto'; el.style.top = 'calc(8px + var(--safe-top, 0px))'; } else el.style.visibility = 'hidden'; return; }
  el.style.bottom = `${h + 12}px`;
}
/** A plain toast taken off once what it said is no longer so («Adding 3 books…»), only while it still says that: a word
 *  said since by somebody else stays. */
export function hideToast(says: string): void {
  document.querySelectorAll<HTMLElement>('.toast:not(.has-action)').forEach((x) => { if (x.textContent === says) x.remove(); });
}
/** The plain toasts on the screen placed again: a sheet opened over them, or closed. */
function relift(): void {
  document.querySelectorAll<HTMLElement>('.toast:not(.has-action)').forEach((x) => { for (const k of ['top', 'bottom', 'visibility']) x.style.removeProperty(k); liftOverSheet(x); });
}
/** The snackbar: one at a time (a new one replaces it), said aloud (role=status). The third argument is its time,
 *  or { action, ms, onEnd }: a button on it, and longer to read (6.5 s unless said); `onEnd(acted)` once it goes —
 *  by its time, replaced, or its action taken (acted). */
export function toast(msg: string, kind: 'info' | 'error' = 'info', ms: number | { action?: ToastAction; ms?: number; onEnd?: (acted: boolean) => void } = 2200): void {
  const o = typeof ms === 'number' ? { ms } : ms;
  document.querySelectorAll<HTMLElement & { __end?: (acted: boolean) => void; __tick?: number }>('.toast').forEach((x) => { window.clearInterval(x.__tick); x.__end?.(false); x.remove(); });
  const el = h('div', { class: 'toast' + (kind === 'error' ? ' error' : '') + (o.action ? ' has-action' : ''), role: 'status', 'aria-live': 'polite' }, h('span', { class: 'toast-text' }, msg)) as HTMLElement & { __end?: (acted: boolean) => void; __tick?: number };
  let ended = false;
  el.__end = (acted) => { if (ended) return; ended = true; o.onEnd?.(acted); };
  window.clearTimeout(toastTimer);
  if (!o.action) {
    document.body.appendChild(el); liftOverSheet(el);
    toastTimer = window.setTimeout(() => { el.__end?.(false); el.remove(); }, o.ms ?? 2200);
    return;
  }
  // A snackbar with an action (the floating Undo) can always be closed — its × (48 px on a phone), a swipe aside — and what it
  // held is then done (onEnd(false)). Its time (a deadline, not only a timer: a phone's web view in the background slows
  // timers) stands still while a finger is on it, the page is hidden or a sheet lies over it.
  const a = o.action; const total = o.ms ?? 6500; let until = Date.now() + total; let last = Date.now(); let touching = false;
  const finish = (acted: boolean): void => { window.clearInterval(el.__tick); el.__end?.(acted); el.remove(); };
  el.append(h('button', { type: 'button', class: 'toast-action', onclick: () => { finish(true); a.run(); } }, a.label),
    h('button', { type: 'button', class: 'toast-x', title: t('close'), 'aria-label': t('close'), onclick: () => finish(false) }, icon('close')));
  swipeAway(el, () => finish(false));
  el.addEventListener('pointerdown', () => { touching = true; }); const up = () => { touching = false; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  document.body.appendChild(el);
  const sweep = (): void => {
    if (!el.isConnected) { window.clearInterval(el.__tick); return; }
    placePill(el);
    const now = Date.now(); const paused = touching || document.visibilityState === 'hidden' || el.classList.contains('behind-sheet');
    if (paused) { until += now - last; last = now; return; }
    last = now;
    if (until <= now) finish(false);
  };
  el.__tick = window.setInterval(sweep, 250);
  placePill(el); requestAnimationFrame(() => placePill(el));
}

/** A bottom sheet. Returns the body element and a close function. */
/** Every open sheet closed the proper way (its listeners let go), not merely pulled out of the page. */
export function closeSheets(): void {
  document.querySelectorAll<HTMLElement & { __close?: () => void }>('.sheet').forEach((s) => { if (s.__close) s.__close(); else s.remove(); });
  document.querySelectorAll('.sheet-scrim').forEach((s) => s.remove());
}
export function openSheet(title: string, closeLabel: string, opts: { stack?: boolean; /** On a computer: a small menu at this point (the pointer, or the button's corner) instead of a dialog. */ at?: { x: number; y: number } | Event; /** Called once when the sheet goes, however it is closed. */ onClose?: () => void } = {}): { body: HTMLElement; actions: HTMLElement; close: () => void; el: HTMLElement } {
  // A stacked sheet opens above the current one (choice lists inside a form) instead of replacing it.
  if (!opts.stack) closeSheets();
  const depth = opts.stack ? document.querySelectorAll('.sheet').length : 0;
  const body = h('div', { class: 'sheet-body' });
  const actions = h('div', { class: 'sheet-actions' });
  let closed = false;
  const close = () => { el.remove(); scrim.remove(); relift(); offLayer(); window.removeEventListener('keydown', onEsc, true); if (!closed) { closed = true; opts.onClose?.(); } };
  // Escape closes the top-most sheet (capture phase, so the reader's own shortcuts don't fire underneath).
  const onEsc = (e: KeyboardEvent) => { if (!el.isConnected) { close(); return; } if (e.key !== 'Escape') return; const all = document.querySelectorAll('.sheet'); if (all[all.length - 1] !== el) return; e.preventDefault(); e.stopPropagation(); close(); };
  window.addEventListener('keydown', onEsc, true);
  const el = h('div', { class: 'sheet' + (depth ? ' stacked' : ''), role: 'dialog', 'aria-label': title, style: depth ? { zIndex: String(70 + depth * 2) } : undefined },
    h('div', { class: 'sheet-head' }, h('h3', null, title), iconButton('close', closeLabel, close)),
    body, actions);
  const scrim = h('div', { class: 'scrim sheet-scrim', style: depth ? { zIndex: String(69 + depth * 2) } : undefined, onclick: close });
  (el as HTMLElement & { __close?: () => void }).__close = close;
  document.body.append(scrim, el);
  // (A word already on the screen — «Adding 1 file…» — goes above the sheet too, once its rows are in.)
  requestAnimationFrame(relift);
  // (A layer of Back's stack: src/ui/backstack.ts.)
  const offLayer = pushLayer(close, el);
  if (opts.at && document.documentElement.classList.contains('pc')) placeMenu(el, scrim, opts.at);
  return { body, actions, close, el };
}
/** A sheet as a computer's menu: beside the pointer (or under the button that opened it), kept on the screen. */
function placeMenu(el: HTMLElement, scrim: HTMLElement, at: { x: number; y: number } | Event): void {
  el.classList.add('as-menu'); scrim.classList.add('menu-scrim');
  // (Where it opens is read now — the button is the event's only while it is handled —; the size once the rows are in,
  // and again when more arrive later.)
  const b = at instanceof Event && at.type !== 'contextmenu' ? (at.currentTarget as HTMLElement | null)?.getBoundingClientRect() : undefined;
  const p = at instanceof Event ? { x: (at as MouseEvent).clientX, y: (at as MouseEvent).clientY } : at;
  const place = () => {
    const w = el.offsetWidth, hh = el.offsetHeight, pad = 8, rtl = document.documentElement.dir === 'rtl';
    // (Right-clicked: from the pointer, toward the reading side; from a button: under it, flush with its outer edge.)
    const x = b ? (rtl ? b.left : b.right - w) : rtl ? p.x - w : p.x; const y = b ? b.bottom + 4 : p.y;
    const top = y + hh + pad > innerHeight ? Math.max(pad, (b ? b.top - 4 : y) - hh) : y;
    Object.assign(el.style, { left: `${Math.max(pad, Math.min(x, innerWidth - w - pad))}px`, top: `${top}px` });
  };
  queueMicrotask(place); new ResizeObserver(place).observe(el);
}

export function debounce<T extends (...a: never[]) => void>(fn: T, ms: number): T {
  let t: number | undefined;
  return ((...args: never[]) => { window.clearTimeout(t); t = window.setTimeout(() => fn(...args), ms); }) as T;
}

export function throttle<T extends (...a: never[]) => void>(fn: T, ms: number): T {
  let last = 0; let t: number | undefined;
  return ((...args: never[]) => {
    const now = Date.now();
    const run = () => { last = now; fn(...args); };
    if (now - last >= ms) run();
    else { window.clearTimeout(t); t = window.setTimeout(run, ms - (now - last)); }
  }) as T;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Deterministic warm palette for generated covers. */
export function coverColors(seed: string): [string, string] {
  let hsh = 0;
  for (const ch of seed) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hsh % 360;
  return [`hsl(${hue} 28% 30%)`, `hsl(${(hue + 40) % 360} 32% 18%)`];
}

/** An M3 choice sheet (radio list) used in place of native <select> menus. */
export function pickSheet<T extends string>(title: string, options: [T, string, IconName?][], value: T, onPick: (v: T) => void, closeLabel = 'Close', at?: Event): void {
  const sh = openSheet(title, closeLabel, { stack: true, at });
  sh.body.style.fontFamily = 'var(--font-ui)';
  sh.body.append(h('div', { class: 'dest-list' }, ...options.map(([id, label, ic]) => h('label', { class: 'dest-row' + (id === value ? ' on' : '') },
    h('input', { type: 'radio', name: 'kr-pick', checked: id === value, onchange: () => { sh.close(); onPick(id); } }),
    ic ? icon(ic) : h('span'), h('span', { class: 'name', dir: 'auto' }, label)))));
}

/** A dropdown-looking button that opens an M3 choice sheet (replaces native <select>). */
export function pickButton<T extends string>(title: string, options: [T, string, IconName?][], value: T, onChange: (v: T) => void, closeLabel = 'Close'): HTMLButtonElement & { setValue(v: T): void } {
  const label = h('span', { class: 'pick-label', dir: 'auto' }, options.find((o) => o[0] === value)?.[1] ?? String(value));
  const btn = h('button', { type: 'button', class: 'pick-btn', title, 'aria-haspopup': 'dialog' }, label, icon('chevronDown')) as HTMLButtonElement & { setValue(v: T): void };
  let cur = value;
  btn.setValue = (v: T) => { cur = v; label.textContent = options.find((o) => o[0] === v)?.[1] ?? String(v); };
  // (On a computer a dropdown under the button; on a phone a sheet.)
  btn.addEventListener('click', (e) => pickSheet(title, options, cur, (v) => { btn.setValue(v); onChange(v); btn.dispatchEvent(new Event('change', { bubbles: true })); }, closeLabel, e));
  return btn;
}

/** The app's own yes-or-no question (never the browser's `confirm()`, which is a foreign box in English or the device's
 *  language): what happens, one line each, then cancel and the answer side by side, as wide as each other. The answer is a
 *  deletion (red, a bin) unless `plain`. Resolves to whether it was said yes. */
export function confirmSheet(o: { title: string; lines: string[]; ok: string; cancel?: string; icon?: IconName; plain?: boolean; cls?: string }): Promise<boolean> {
  return new Promise((resolve) => {
    // (On a computer the answer is in hand — of a deletion, «Cancel» —, and what had been is again once it is given: Enter pressed anew
    // would press the button behind the question.)
    const had = document.documentElement.classList.contains('pc') ? (document.activeElement as HTMLElement | null) : null;
    let yes = false; const no = o.cancel ?? t('cancel'); const sh = openSheet(o.title, no, { stack: true, onClose: () => { had?.focus?.({ preventScroll: true }); resolve(yes); } });
    sh.el.classList.add('confirm-sheet', ...(o.cls ? [o.cls] : [])); sh.body.style.fontFamily = 'var(--font-ui)';
    sh.body.append(...o.lines.map((l) => h('p', { class: 'confirm-line', dir: 'auto' }, l)));
    const ic = o.icon ?? (o.plain ? null : 'trash');
    sh.actions.append(h('button', { type: 'button', class: 'btn text confirm-cancel', onclick: () => sh.close() }, no),
      h('button', { type: 'button', class: `btn ${o.plain ? 'primary' : 'danger'} confirm-ok`, onclick: () => { yes = true; sh.close(); } }, ic ? icon(ic) : null, o.ok));
    if (had) sh.actions.querySelector<HTMLElement>(o.plain ? '.confirm-ok' : '.confirm-cancel')!.focus({ preventScroll: true });
  });
}

/**
 * Ask for a password in the app's own dialog (window.prompt does not exist in the desktop app, and looks foreign
 * on a phone). Resolves with what was typed, or null when the dialog is closed or cancelled. Nothing typed is kept:
 * the field goes with the dialog.
 */
export function askPassword(o: { title: string; hint: string; wrong?: boolean; open: string; cancel: string; label: string }): Promise<string | null> {
  return new Promise((resolve) => {
    let answer: string | null = null;
    const sh = openSheet(o.title, o.cancel, { stack: true, onClose: () => resolve(answer) });
    sh.el.classList.add('password-sheet');
    const input = h('input', { type: 'password', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', 'aria-label': o.label }) as HTMLInputElement;
    const submit = () => { if (!input.value) { input.focus(); return; } answer = input.value; input.value = ''; sh.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    sh.body.append(h('p', { class: 'hint' + (o.wrong ? ' error' : ''), role: o.wrong ? 'alert' : undefined }, o.hint), h('label', { class: 'field' }, h('span', null, o.label), input));
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => sh.close() }, o.cancel), h('button', { type: 'button', class: 'btn primary', onclick: submit }, o.open));
    setTimeout(() => input.focus(), 30);
  });
}

/**
 * Ask for a line of text (a name, a number) — or several lines, `multiline` — in the app's own dialog, as
 * askPassword does (window.prompt does not exist in the desktop app). Resolves with what was typed, or null when
 * the dialog is closed or cancelled.
 */
export function askText(o: { title: string; label: string; ok: string; cancel: string; value?: string; hint?: string; multiline?: boolean; numeric?: boolean }): Promise<string | null> {
  return new Promise((resolve) => {
    let answer: string | null = null;
    const sh = openSheet(o.title, o.cancel, { stack: true, onClose: () => resolve(answer) });
    sh.el.classList.add('text-ask-sheet');
    const input = (o.multiline
      ? h('textarea', { dir: 'auto', rows: 6, spellcheck: 'false', 'aria-label': o.label })
      : h('input', { type: 'text', dir: 'auto', autocomplete: 'off', 'aria-label': o.label, ...(o.numeric ? { inputmode: 'numeric' } : {}) })) as HTMLInputElement | HTMLTextAreaElement;
    input.value = o.value ?? '';
    const submit = () => { if (!input.value.trim()) { input.focus(); return; } answer = input.value; sh.close(); };
    // (Enter gives the answer; in several lines, Ctrl/⌘+Enter.)
    input.addEventListener('keydown', (e) => { const k = e as KeyboardEvent; if (k.key === 'Enter' && !k.isComposing && (!o.multiline || k.ctrlKey || k.metaKey)) { e.preventDefault(); submit(); } });
    sh.body.append(...(o.hint ? [h('p', { class: 'hint' }, o.hint)] : []), h('label', { class: 'field' }, h('span', null, o.label), input));
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => sh.close() }, o.cancel), h('button', { type: 'button', class: 'btn primary text-ask-ok', onclick: submit }, o.ok));
    setTimeout(() => { input.focus(); if (!o.multiline) (input as HTMLInputElement).select(); }, 30);
  });
}
