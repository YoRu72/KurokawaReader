// Tiny DOM helpers — no framework, so the bundle stays small and offline-friendly.
import { dragToClose } from './gestures';
import { edgeBelow } from './scrollEdge';
import { pushLayer } from './backstack';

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
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) { if (sv === undefined || sv === null) continue; if (sk.startsWith('--')) el.style.setProperty(sk, String(sv)); else (el.style as unknown as Record<string, unknown>)[sk] = sv; } }  // (custom properties need setProperty)
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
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

/** Puts `kids` in `parent` keeping what is already painted: a child with the same `data-key` and the same content stays
 *  the very node it was (its picture is not loaded again); one whose content changed is swapped for the new node, which
 *  takes over its loaded pictures. Only the nodes that move are touched. */
export function patchKids(parent: Element, kids: Element[]): void {
  const old = new Map<string, Element>();
  for (const c of parent.children) { const k = c.getAttribute('data-key'); if (k !== null && !old.has(k)) old.set(k, c); }
  const next = kids.map((n) => {
    const k = n.getAttribute('data-key'); const o = k !== null ? old.get(k) : undefined; if (!o) return n; old.delete(k!);
    const pics = new Map<string, HTMLImageElement>(); o.querySelectorAll('img').forEach((i) => { if (i.complete && i.naturalWidth) pics.set(i.getAttribute('src') ?? '', i); });
    const same = [...n.querySelectorAll('img')].map((i) => { const p = pics.get(i.getAttribute('src') ?? ''); if (p) { pics.delete(i.getAttribute('src') ?? ''); i.className = p.className; } return [i, p] as const; });
    if (o.isEqualNode(n)) return o;
    for (const [i, p] of same) if (p) i.replaceWith(p);
    return n;
  });
  // (Nothing kept — placeholders, another list: put in at once.)
  if (!next.some((n) => n.parentElement === parent)) { parent.replaceChildren(...next); return; }
  next.forEach((n, i) => { const at = parent.children[i]; if (at !== n) parent.insertBefore(n, at ?? null); });
  while (parent.children.length > next.length) parent.lastElementChild!.remove();
}

/** A picture that fades in once it has loaded (its box is laid out before, so nothing moves). */
export const fadeIn = (e: Event): void => { (e.target as HTMLElement).classList.add('in'); };

/** Inline SVG icons (Lucide-style strokes). */
const PATHS: Record<string, string> = {
  magnet: '<path d="M6 15 12 9l6 6a8 8 0 0 1-12 0Z"/><path d="M6 15 3 12l6-6 3 3"/><path d="m18 15 3-3-6-6-3 3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  volumeOff: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  jobs: '<path d="M4 6h12M4 12h8M4 18h6"/><path d="m15 14 6 4-6 4z"/>',
  film: '<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 9h5M2 15h5M17 9h5M17 15h5"/>',
  subtitles: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 14h4M12 14h6M6 10h2M10 10h8"/>',
  archive: '<rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M2 9a14 14 0 0 1 20 0"/><circle cx="12" cy="19.5" r="1"/>',
  tv: '<rect x="2" y="7" width="20" height="13" rx="2"/><polyline points="17 2 12 7 7 2"/>',
  seed: '<path d="M12 22V10"/><path d="M12 10c0-4 3-7 7-7 0 4-3 7-7 7z"/><path d="M12 14c0-4-3-7-7-7 0 4 3 7 7 7z"/>',
  playCircle: '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/>',
  library: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  import: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  images: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  rewind: '<path d="M11 6 3 12l8 6z"/><path d="M21 6l-8 6 8 6z"/>',
  fastForward: '<path d="m13 6 8 6-8 6z"/><path d="m3 6 8 6-8 6z"/>',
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
  cloud: '<path d="M17.5 19a4.5 4.5 0 1 0-.9-8.9A6 6 0 0 0 5 12.3 3.5 3.5 0 0 0 6 19h11.5z"/><path d="M12 13v6"/><path d="m9.5 15.5 2.5-2.5 2.5 2.5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  define: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h6"/><path d="M9 11h6"/>',
  translate: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  speak: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  brightness: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  fullscreenExit: '<path d="M3 8h3a2 2 0 0 0 2-2V3"/><path d="M16 3v3a2 2 0 0 0 2 2h3"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M8 21v-3a2 2 0 0 0-2-2H3"/>',
  fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  railFloat: '<rect x="3" y="3" width="7" height="18" rx="3.5"/><path d="M6.5 8h.01M6.5 12h.01M6.5 16h.01"/><path d="M14 7h7M14 12h7M14 17h5"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  swap: '<polyline points="16 3 21 8 16 13"/><line x1="4" y1="8" x2="21" y2="8"/><polyline points="8 21 3 16 8 11"/><line x1="20" y1="16" x2="3" y2="16"/>',
  columns: '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  chevronUp: '<polyline points="18 15 12 9 6 15"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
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
  up: '<polyline points="6 15 12 9 18 15"/>',
  down: '<polyline points="6 9 12 15 18 9"/>',
  top: '<polyline points="6 18 12 12 18 18"/><line x1="6" y1="7" x2="18" y2="7"/>',
  bottom: '<polyline points="6 6 12 12 18 6"/><line x1="6" y1="17" x2="18" y2="17"/>',
  mini: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="12" width="7" height="6" rx="1"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8M17 6l3 3M14.5 8.5l2 2"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15.5 14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><polyline points="21 3 21 9 15 9"/>',
  note: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/><path d="M9 13h6"/><path d="M9 17h4"/>',
  storage: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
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
  thumbUp: '<path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3z"/><path d="M7 10l4-7a2 2 0 0 1 2.9 1.9L13.2 9H19a2 2 0 0 1 2 2.3l-1.2 7.6A2.5 2.5 0 0 1 17.3 21H7"/>',
  thumbDown: '<path d="M17 14V3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-3z"/><path d="M17 14l-4 7a2 2 0 0 1-2.9-1.9l.7-4.1H5a2 2 0 0 1-2-2.3l1.2-7.6A2.5 2.5 0 0 1 6.7 3H17"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
  heartFill: '<path fill="currentColor" d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
  // (undo-redo) Redo: the Undo arrow turned the other way.
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 15-6.7L21 13"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  // (The player's own buttons.)
  gauge: '<path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  screenRotate: '<rect x="7" y="3" width="10" height="18" rx="2" transform="rotate(45 12 12)"/><path d="M3 9a9 9 0 0 1 6-6M21 15a9 9 0 0 1-6 6"/>',
  // (The player's «Frames and A/B» tool: a frame step between brackets; a step on to its bar.)
  frameAb: '<path d="M6 4H4v16h2"/><path d="M18 4h2v16h-2"/><path d="M9 8.5v7"/><path d="m12 8.5 4 3.5-4 3.5z"/>',
  stepFwd: '<path d="M18 5v14"/><path d="m6 5 9 7-9 7z"/>',
  aperture: '<circle cx="12" cy="12" r="10"/><path d="M14.31 8l5.74 9.94M9.69 8h11.48M7.38 12l5.74-9.94M9.69 16L3.95 6.06M14.31 16H2.83M16.62 12l-5.74 9.94"/>',
  aspect: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 12V8h4M18 12v4h-4"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  shuffle: '<path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>',
  flipH: '<path d="M12 3v18"/><path d="M8 7H4v10h4z"/><path d="M16 7h4v10h-4" stroke-dasharray="2 2"/>',
  flipV: '<path d="M3 12h18"/><path d="M7 8V4h10v4z"/><path d="M7 16v4h10v-4" stroke-dasharray="2 2"/>',
  skipFwd: '<polygon points="4 5 12 12 4 19 4 5"/><polygon points="12 5 20 12 12 19 12 5"/>',
  headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
  ambience: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="6" r="1"/><circle cx="12" cy="18" r="1"/><circle cx="6" cy="12" r="1"/><circle cx="18" cy="12" r="1"/><circle cx="7.8" cy="7.8" r="1"/><circle cx="16.2" cy="16.2" r="1"/><circle cx="16.2" cy="7.8" r="1"/><circle cx="7.8" cy="16.2" r="1"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  hq: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9v6M11 9v6M7 12h4"/><path d="M14 9h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2zM16.5 14.5l1.5 1.5"/>',
  paste: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M12 10v7M9 14l3 3 3-3"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12"/>',
  chapters: '<path d="M8 3h11v18l-5.5-4L8 21z"/><path d="M5 6v15"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  gesture: '<path d="M4 15c2-3 4-6 6-6s1 6 3 6 3-8 5-8 2 3 2 3"/>',
  minus: '<path d="M5 12h14"/>',
  // (The text editor's wrap and go-to-line buttons: each its own picture.)
  wrapText: '<path d="M3 6h18"/><path d="M3 12h13a3 3 0 0 1 0 6h-4"/><path d="m14 15-3 3 3 3"/><path d="M3 18h4"/>',
  lineBreak: '<path d="M20 5v8a3 3 0 0 1-3 3H5"/><path d="m9 12-4 4 4 4"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
};

export function icon(name: keyof typeof PATHS | string): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name] ?? PATHS.more;
  return svg;
}

/** One ResizeObserver for the whole page (a new one per row or menu piled up, one for every render): each element keeps
 *  its own callback in a weak map, so nothing is held once the element is gone. Returns false where there is no ResizeObserver. */
// (An element taken out of the page is let go — a closed sheet's body, a view's row — else the observer keeps it alive;
// one put back on a later page change is watched again, as ui/homeRows.ts does. Not before it was ever in the page.)
const roFns = new WeakMap<Element, () => void>(); let sharedRo: ResizeObserver | null = null;
const roShown = new WeakSet<Element>(); let roParked: WeakRef<Element>[] = [];
// (Listened to only while something waits to be watched again: no page-wide listener otherwise.)
let roHashOn = false;
const roHash = () => window.setTimeout(() => { roParked = roParked.filter((r) => { const x = r.deref(); if (!x) return false; if (!x.isConnected) return true; sharedRo?.observe(x); return false; }); if (!roParked.length && roHashOn) { roHashOn = false; window.removeEventListener('hashchange', roHash); } }, 0);
function watchSize(el: Element, fn: () => void): boolean {
  if (typeof ResizeObserver === 'undefined') return false;
  if (!sharedRo) {
    sharedRo = new ResizeObserver((es) => { for (const e of es) {
      if (e.target.isConnected) { roShown.add(e.target); roFns.get(e.target)?.(); }
      else if (roShown.has(e.target)) { sharedRo!.unobserve(e.target); roShown.delete(e.target); if (roParked.length > 64) roParked = roParked.filter((r) => r.deref()); roParked.push(new WeakRef(e.target)); if (!roHashOn) { roHashOn = true; window.addEventListener('hashchange', roHash); } }
    } });
  }
  roFns.set(el, fn); sharedRo.observe(el); return true;
}
/** No longer watched (a sheet closed): the observer lets the element go. */
function unwatchSize(el: Element): void { roFns.delete(el); sharedRo?.unobserve(el); }

/** A sideways row of chips that fades where it is cut (left and right as drawn, so a right-to-left page is the same),
 *  and brings the chosen chip (`.on`) to the middle. Safe to call again after the row's children change. */
export function fadeEdges(bar: HTMLElement): void {
  bar.classList.add('pick-fade');
  const upd = () => { const max = bar.scrollWidth - bar.clientWidth; const x = bar.scrollLeft; const rtl = getComputedStyle(bar).direction === 'rtl';
    const left = max > 1 && (rtl ? -x < max - 1 : x > 1); const right = max > 1 && (rtl ? x < -1 : x < max - 1);
    bar.classList.toggle('cut-l', left); bar.classList.toggle('cut-r', right); };
  if (!(bar as HTMLElement & { _fade?: boolean })._fade) { (bar as HTMLElement & { _fade?: boolean })._fade = true; bar.addEventListener('scroll', upd, { passive: true }); watchSize(bar, upd); }
  requestAnimationFrame(() => { const on = bar.querySelector<HTMLElement>('.chip.on, .chip[aria-selected="true"]');
    if (on) { const a = on.getBoundingClientRect(); const b = bar.getBoundingClientRect(); bar.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2); }
    upd(); });
}

/** A long description folded to three lines with «More» (labels given by the caller): returns the text and its button,
 *  the button shown only when the text really is cut (it follows the width, so a phone and a computer each decide). */
export function clampable(el: HTMLElement, more: string, less: string, lines = 3): HTMLElement[] {
  el.classList.add('clamp'); el.style.setProperty('--clamp', String(lines));
  const btn = h('button', { type: 'button', class: 'clamp-more', hidden: true, 'aria-expanded': 'false' }, more);
  const measure = () => { if (el.classList.contains('open')) return; btn.hidden = !(el.scrollHeight > el.clientHeight + 1); };
  btn.addEventListener('click', () => { const on = el.classList.toggle('open'); btn.textContent = on ? less : more; btn.setAttribute('aria-expanded', String(on)); if (!on) measure(); });
  if (!watchSize(el, measure)) setTimeout(measure, 0);
  return [el, btn];
}

export function iconButton(name: string, label: string, onClick?: (e: MouseEvent) => void, opts: { pressed?: boolean; text?: boolean } = {}): HTMLButtonElement {
  const b = h('button', { class: 'icon-btn' + (opts.text ? ' has-label' : ''), type: 'button', title: label, 'aria-label': label, 'data-icon': name }, icon(name), opts.text ? h('span', null, label) : null);
  if (opts.pressed !== undefined) b.setAttribute('aria-pressed', String(opts.pressed));
  if (onClick) b.addEventListener('click', onClick);
  // A mouse click must not leave the button focused, or Enter/Space would fire it again later.
  b.addEventListener('click', (e) => { if (e.detail) b.blur(); });
  return b;
}

let toastTimer: number | undefined;
export function toast(msg: string, kind: 'info' | 'error' = 'info', ms = 2200, action?: { label: string; run: () => void }): void {
  // (undo-redo) A snackbar offering Undo (ui/undo.ts's, or any with an action such as Appearance's) is not dropped by a
  // plain message: the message shows above it, the Undo still in reach, each gone at its own time.
  document.querySelectorAll(action ? '.toast:not(.undo-snack)' : '.toast:not(.undo-snack):not(.with-action)').forEach((t) => t.remove());
  // (With an action — «Show» —: a button in it, and it can be touched.)
  const el = h('div', { class: 'toast' + (kind === 'error' ? ' error' : '') + (action ? ' with-action' : ''), role: 'status' }, h('span', null, msg),
    action ? h('button', { type: 'button', class: 'toast-act', onclick: () => { el.remove(); action.run(); } }, action.label) : null);
  placeToast(el);
  document.body.appendChild(el);
  toastTimer = window.setTimeout(() => el.remove(), ms);   // (undo-redo: each its own time, so a message never cuts an Undo short)
}
/** Where a snackbar sits: above the player's bar, or Capture's selection / save bar, while it shows. */
export function placeToast(el: HTMLElement): void {
  // (Over the player: placed just above its control bar, never on top of the controls, a computer's and a phone's.)
  const bar = document.querySelector<HTMLElement>('.kt-player .kt-bottom'); const r = bar?.getBoundingClientRect();
  if (bar && r && r.height > 0) el.style.bottom = `${Math.max(16, Math.round(window.innerHeight - r.top + 12))}px`;
  // (Tools 0.25.1, Capture: above a selection's bar or the results' save bar held along the bottom — never over their buttons.)
  // (Kept so while it shows: a bar that comes or goes under it moves it.)
  else if (document.querySelector('.cap-view')) {
    const place = () => { let top = Infinity; for (const b of document.querySelectorAll<HTMLElement>('.cap-view .cap-selbar, .cap-view .cap-res-savebar')) { const q = b.getBoundingClientRect(); if (q.height > 0 && q.top > window.innerHeight / 2 && q.top < window.innerHeight) top = Math.min(top, q.top); }
      const want = top === Infinity ? '' : `${Math.round(window.innerHeight - top + 12)}px`; if (el.style.bottom !== want) { if (want) el.style.bottom = want; else el.style.removeProperty('bottom'); } };
    place(); const tick = window.setInterval(() => { if (!el.isConnected) { clearInterval(tick); return; } place(); }, 250);
  }
}

/** A bottom sheet. Returns the body element and a close function. */
/** Every open sheet closed the proper way (its listeners let go), not merely pulled out of the page. */
export function closeSheets(): void {
  document.querySelectorAll<HTMLElement & { __close?: () => void }>('.sheet').forEach((s) => { if (s.__close) s.__close(); else s.remove(); });
  document.querySelectorAll('.sheet-scrim').forEach((s) => s.remove());
}
export function openSheet(title: string, closeLabel: string, opts: { stack?: boolean; /** Told once, however the sheet went (the button, the scrim, Escape, or `close`). */ onClose?: () => void; /** (undo-redo) Asked before any close but closeSheets' (the button, the scrim, Escape, Back, a drag): false keeps it open — unsaved work. */ beforeClose?: () => boolean | Promise<boolean>; /** On a computer: a small menu at this point (the pointer, or the button's corner) instead of a dialog. */ at?: { x: number; y: number } | Event; /** With `at`: that small menu on a phone too (a row's own menu over a sheet — never a second sheet). */ menu?: boolean } = {}): { body: HTMLElement; actions: HTMLElement; close: () => void; el: HTMLElement } {
  // A stacked sheet opens above the current one (choice lists inside a form) instead of replacing it.
  if (!opts.stack) closeSheets();
  const depth = opts.stack ? document.querySelectorAll('.sheet').length : 0;
  const body = h('div', { class: 'sheet-body' });
  const actions = h('div', { class: 'sheet-actions' });
  let restore: (() => void) | null = null;
  // (FULLFIX1: the scroll-edge watchers let go when the sheet closes — a MutationObserver and the size watch were left
  // behind by every sheet opened since UIHUNT2: tests/animbg, bglibrary, scenemix count them.)
  let edgeMo: MutationObserver | null = null;
  let closed = false; const shut = () => { el.remove(); scrim.remove(); unLayer(); edgeMo?.disconnect(); edgeMo = null; unwatchSize(body); unwatchSize(el); window.removeEventListener('keydown', onEsc, true); if (!closed) { closed = true; opts.onClose?.(); restore?.(); } };
  // (undo-redo) With `beforeClose`: asked first; kept open, a sheet dragged half away comes back.
  const close = () => { if (!opts.beforeClose || closed) { shut(); return; } void Promise.resolve(opts.beforeClose()).then((go) => { if (go) shut(); else { el.style.transform = ''; scrim.style.opacity = ''; } }); };
  // Escape closes the top-most sheet (capture phase, so the reader's own shortcuts don't fire underneath).
  const onEsc = (e: KeyboardEvent) => { if (!el.isConnected) { close(); return; } if (e.key !== 'Escape') return; const all = document.querySelectorAll('.sheet'); if (all[all.length - 1] !== el) return; e.preventDefault(); e.stopPropagation(); close(); };
  window.addEventListener('keydown', onEsc, true);
  const head = h('div', { class: 'sheet-head' }, h('h3', null, title), iconButton('close', closeLabel, close));
  const el = h('div', { class: 'sheet' + (depth ? ' stacked' : ''), role: 'dialog', 'aria-label': title, style: depth ? { zIndex: String(70 + depth * 2) } : undefined },
    head, body, actions);
  // (UIHUNT2: text scrolled under the header shows the app's divider under it: ui/scrollEdge.ts.)
  { const edge = () => { edgeBelow(body); for (const c of body.children) if (c instanceof HTMLElement && c.scrollHeight > c.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(c).overflowY)) edgeBelow(c); }; requestAnimationFrame(edge); watchSize(body, edge); edgeMo = new MutationObserver(edge); edgeMo.observe(body, { childList: true, subtree: true }); }
  const scrim = h('div', { class: 'scrim sheet-scrim', style: depth ? { zIndex: String(69 + depth * 2) } : undefined, onclick: close });
  (el as HTMLElement & { __close?: () => void }).__close = shut;
  // (On the back stack: Back closes the newest sheet first, through its own close — its question about unsaved work too.)
  const unLayer = pushLayer({ kind: opts.at ? 'menu' : 'sheet', back: () => { close(); return true; }, on: () => el.isConnected, name: title });
  document.body.append(scrim, el);
  const pc = document.documentElement.classList.contains('pc');
  if (opts.at && !pc && opts.menu) placeMenu(el, scrim, opts.at);
  else if (opts.at && pc) {
    placeMenu(el, scrim, opts.at);
    // (A computer's menu, keys too: its first row takes the focus, ↑/↓ move through its rows, and the focus goes back to
    // what opened it when it closes.)
    const opener = document.activeElement as HTMLElement | null;
    restore = () => { if (opener?.isConnected && !document.querySelector('.sheet')) opener.focus({ preventScroll: true }); };
    const rows = () => [...el.querySelectorAll<HTMLElement>('.sheet-body button, .sheet-body [tabindex]:not([tabindex="-1"]), .sheet-actions button')].filter((x) => x.offsetParent !== null && !(x as HTMLButtonElement).disabled);
    requestAnimationFrame(() => { if (el.isConnected && !el.contains(document.activeElement)) rows()[0]?.focus({ preventScroll: true }); });
    el.addEventListener('keydown', (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const all = rows(); if (!all.length) return; const i = all.indexOf(document.activeElement as HTMLElement); e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); });
  }
  else dragToClose(el, scrim, close);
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
    Object.assign(el.style, { left: `${Math.max(pad, Math.min(x, innerWidth - w - pad))}px`, top: `${Math.max(pad, Math.min(top, innerHeight - hh - pad))}px` });   // (UIHUNT2: never off the screen, whatever opened it)
  };
  queueMicrotask(place); watchSize(el, place);
}


export function debounce<T extends (...a: never[]) => void>(fn: T, ms: number): T {
  let t: number | undefined;
  return ((...args: never[]) => { window.clearTimeout(t); t = window.setTimeout(() => fn(...args), ms); }) as T;
}

/** Runs fn at most once a frame, with the latest arguments; flush() runs a waiting call now, cancel() drops it. */
export function perFrame<A extends unknown[]>(fn: (...a: A) => void): ((...a: A) => void) & { flush(): void; cancel(): void } {
  let f = 0; let last: A | null = null;
  const run = () => { f = 0; const a = last; last = null; if (a) fn(...a); };
  return Object.assign((...a: A) => { last = a; if (!f) f = requestAnimationFrame(run); }, { flush: () => { if (f) { cancelAnimationFrame(f); run(); } }, cancel: () => { if (f) cancelAnimationFrame(f); f = 0; last = null; } });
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
export function pickSheet<T extends string>(title: string, options: [T, string, string?][], value: T, onPick: (v: T) => void, closeLabel = 'Close', at?: Event): void {
  const sh = openSheet(title, closeLabel, { stack: true, at });
  sh.body.style.fontFamily = 'var(--font-ui)';
  sh.body.append(h('div', { class: 'dest-list' }, ...options.map(([id, label, ic]) => h('label', { class: 'dest-row' + (id === value ? ' on' : '') },
    h('input', { type: 'radio', name: 'kr-pick', checked: id === value, onclick: () => { sh.close(); onPick(id); } }),
    ic ? icon(ic) : h('span'), h('span', { class: 'name', dir: 'auto' }, label)))));
}

/** A dropdown-looking button that opens an M3 choice sheet (replaces native <select>). */
export function pickButton<T extends string>(title: string, options: [T, string, string?][], value: T, onChange: (v: T) => void, closeLabel = 'Close'): HTMLButtonElement & { setValue(v: T): void } {
  const label = h('span', { class: 'pick-label', dir: 'auto' }, options.find((o) => o[0] === value)?.[1] ?? String(value));
  const btn = h('button', { type: 'button', class: 'pick-btn', 'aria-haspopup': 'dialog' }, label, icon('chevronDown')) as HTMLButtonElement & { setValue(v: T): void };
  let cur = value;
  btn.setValue = (v: T) => { cur = v; label.textContent = options.find((o) => o[0] === v)?.[1] ?? String(v); };
  // (On a computer a dropdown under the button; on a phone a sheet.)
  btn.addEventListener('click', (e) => pickSheet(title, options, cur, (v) => { btn.setValue(v); onChange(v); btn.dispatchEvent(new Event('change', { bubbles: true })); }, closeLabel, e));
  return btn;
}

/** A long press (half a second held, or a right click) on `el`: `fn` called, and the tap that follows the press
 *  swallowed so the element's own tap does not also run. */
// After a hold: the click on letting go, and a phone's «contextmenu» for the same hold, are the hold's, not new ones —
// dropped wherever they land, since what the hold did (a selection, a menu) often redraws the very element held.
let heldAt = 0; let heldUp = false;
function swallowAfterHold(): void {
  if ((swallowAfterHold as { on?: boolean }).on) return; (swallowAfterHold as { on?: boolean }).on = true;
  const recent = () => heldAt && performance.now() - heldAt < 1500;
  document.addEventListener('pointerup', () => { if (recent()) heldUp = true; }, true);
  document.addEventListener('click', (e) => { if (recent() && heldUp) { e.stopPropagation(); e.preventDefault(); heldAt = 0; heldUp = false; } }, true);
  document.addEventListener('contextmenu', (e) => { if (recent() && !heldUp) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('pointerdown', () => { heldAt = 0; heldUp = false; }, true);
}

export function onLongPress(el: HTMLElement, fn: (e: Event) => void): void {
  // (One hold, one call: the timer's end or a «contextmenu», whichever comes first. A mouse's right-click, with no
  // hold before it, is a call of its own.)
  swallowAfterHold();
  let timer = 0; let x = 0, y = 0;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const fire = (e: Event) => { cancel(); heldAt = performance.now(); heldUp = false; fn(e); };
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; x = e.clientX; y = e.clientY; cancel(); timer = window.setTimeout(() => { try { navigator.vibrate?.(12); } catch { /* none */ } fire(e); }, 500); });
  el.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(ev, cancel);
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); fire(e); });
}
