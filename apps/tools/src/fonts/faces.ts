// The faces the Fonts page draws its rows in: loaded only for the samples on (or near) the screen, a few at a time, the
// newest asked first, and let go once they are scrolled away and room is wanted — a folder of 1,500 fonts never holds
// more than FACES_MAX of them. A sample is marked with `faceAttrs(font)`; the page calls `sync()` after it drew or
// scrolled. A computer's installed font is taken by its own name first (nothing read). A file too big to be read for
// one row waits until its font is opened (`force`).
import type { ShelfFont } from '../player/fontNet/shelf';

export const FACES_MAX = 48; const BYTES_MAX = 64 << 20; const ROW_MAX = 24 << 20; const AT_ONCE = 3;
type State = 'loading' | 'on' | 'bad' | 'big';
interface Live { css: string; state: State; size: number; at: number; face?: FontFace }
const live = new Map<string, Live>(); const known = new Map<string, ShelfFont>(); const roots = new Set<HTMLElement>(); const waiting: string[] = []; let running = 0; let seq = 0;
const hash = (s: string): string => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b, 33) ^ c) >>> 0; } return a.toString(36) + b.toString(36); };
/** The CSS family a file of the device is drawn by here. */
export const faceCss = (ref: string): string => `ktf-${hash(ref)}`;
/** What a sample's element carries: which file, its family, and how it stands now (so a row drawn again is the same). */
export function faceAttrs(f: ShelfFont): { 'data-face': string; 'data-st': string; style: { fontFamily: string } } {
  known.set(f.ref, f); return { 'data-face': f.ref, 'data-st': live.get(f.ref)?.state ?? 'loading', style: { fontFamily: `${faceCss(f.ref)}, var(--fp-blank)` } };
}
export const faceState = (ref: string): State | undefined => live.get(ref)?.state;
const paint = (ref: string, st: State): void => { for (const r of roots) for (const e of r.querySelectorAll<HTMLElement>(`[data-face="${CSS.escape(ref)}"]`)) if (e.dataset.st !== st) e.dataset.st = st; };
const letGo = (ref: string): void => { const l = live.get(ref); if (!l) return; if (l.face) try { document.fonts.delete(l.face); } catch { /* no page */ } live.delete(ref); };
/** An installed font's own full name: what the page knows it by. */
const localName = (f: ShelfFont): string | null => {
  const x = f.facts; if (f.place !== 'computer' || !x || x.kind === 'ttc') return null; const full = /^(regular|normal|book)?$/i.test(x.style) ? x.family : `${x.family} ${x.style}`;
  return x.names.includes(full) ? full : null;
};
async function load(ref: string): Promise<void> {
  const f = known.get(ref); const l = live.get(ref); if (!f || !l) return;
  const how: FontFaceDescriptors = f.facts?.weights ? { weight: f.facts.weights.join(' ') } : {}; let face: FontFace | null = null; let size = 0;
  const own = localName(f); if (own) { const x = new FontFace(l.css, `local("${own.replace(/["\\]/g, '')}")`, how); face = await x.load().catch(() => null); }
  if (!face) { const b = await (await import('../player/fontSources')).fontBytes(ref).catch(() => null); if (b && b.length > 12) { size = b.length; const x = new FontFace(l.css, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, how); face = await x.load().catch(() => null); } }
  if (live.get(ref) !== l) return; l.size = size; if (!face) { l.state = 'bad'; paint(ref, 'bad'); return; }
  l.face = face; document.fonts.add(face); l.state = 'on'; paint(ref, 'on');
}
function pump(): void {
  while (running < AT_ONCE && waiting.length) { const ref = waiting.pop()!; if (live.get(ref)?.state !== 'loading') continue; running++; void load(ref).catch(() => { const l = live.get(ref); if (l) { l.state = 'bad'; paint(ref, 'bad'); } }).finally(() => { running--; pump(); }); }
}
/** What is on the screen now loaded, what is not wanted dropped from the queue, the oldest let go when there are too many. */
function sync(): void {
  const want = new Set<string>(); const force = new Set<string>();
  for (const r of roots) for (const e of r.querySelectorAll<HTMLElement>('[data-face]')) { if (!e.isConnected || !e.getClientRects().length) continue; const b = e.getBoundingClientRect(); if (b.bottom < -300 || b.top > innerHeight + 300) continue; want.add(e.dataset.face!); if (e.closest('[data-open-font]')) force.add(e.dataset.face!); }
  // (Asked for and scrolled past before their turn: not read at all.)
  for (let i = waiting.length - 1; i >= 0; i--) if (!want.has(waiting[i])) { live.delete(waiting[i]); waiting.splice(i, 1); }
  for (const ref of [...want].reverse()) {
    const l = live.get(ref); if (l && !(l.state === 'big' && force.has(ref))) { l.at = ++seq; continue; }
    const f = known.get(ref); if (!f) continue; const big = f.size > ROW_MAX && !force.has(ref) && !localName(f); live.set(ref, { css: faceCss(ref), state: big ? 'big' : 'loading', size: f.size, at: ++seq }); paint(ref, big ? 'big' : 'loading'); if (!big) waiting.push(ref);
  }
  let n = 0, bytes = 0; for (const l of live.values()) { n++; bytes += l.size; }
  for (const [ref, l] of [...live].sort((a, b) => a[1].at - b[1].at)) { if (n <= FACES_MAX && bytes <= BYTES_MAX) break; if (want.has(ref) || l.state === 'loading') continue; n--; bytes -= l.size; letGo(ref); }
  pump();
}
let timer = 0;
export interface Faces { /** After a drawing or a scroll. */ sync(): void; dispose(): void }
/** A place with samples in it, looked after until it is let go. */
export function watchFaces(root: HTMLElement): Faces {
  roots.add(root); const soon = (): void => { if (!timer) timer = window.setTimeout(() => { timer = 0; sync(); }, 60); };
  root.addEventListener('scroll', soon, { passive: true, capture: true }); window.addEventListener('scroll', soon, { passive: true }); window.addEventListener('resize', soon);
  return { sync: soon, dispose: () => { roots.delete(root); root.removeEventListener('scroll', soon, { capture: true }); window.removeEventListener('scroll', soon); window.removeEventListener('resize', soon); if (!roots.size) { waiting.length = 0; for (const ref of [...live.keys()]) letGo(ref); known.clear(); } } };
}
/** A file that changed or went: its face let go. */
export function forgetFace(ref: string): void { letGo(ref); known.delete(ref); }
/** (Tests) How many faces are held, and how many of them are drawn. */
export const _faces = (): { held: number; on: number } => ({ held: live.size, on: [...live.values()].filter((l) => l.state === 'on').length });
