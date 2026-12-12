// The subtitles window (the shell's kt-subpop, desktop-tauri subpop.rs; opened by the player's «Pop out subtitles» —
// player/pc/subPop.ts): the line playing now, large, on a dark box; the last line kept, faded, between lines. On hover:
// the subtitle's language, «Paused», larger / smaller, close. Dragged by its body; scrolled back, «Jump to latest».
import { h } from '../ui/dom';
import { t } from '../i18n';
import { pcIcon } from '../player/pc/icons';
import css from '../styles/subpopwin.css' with { type: 'text' };

type Cue = { text?: string; lang?: string | null; paused?: boolean; face?: string; font?: string };
type Bridge = { onSubpopCue(cb: (c: Cue) => void): () => void; subpopReady(): Promise<boolean>; subpopSize(o: { big: boolean }): Promise<boolean>; subpopClose(): Promise<boolean> };
const bridge = (): Bridge | null => (window as unknown as { kurokawaTools?: Bridge }).kurokawaTools ?? null;

export function subpopView(): HTMLElement {
  document.documentElement.classList.add('kt-subpop-doc'); document.head.append(h('style', { id: 'kt-subpopwin-css' }, css as string));
  let cue: Required<Pick<Cue, 'text' | 'lang' | 'paused'>> = { text: '', lang: null, paused: false }; let last = ''; let big = false; let atBottom = true;
  const lang = h('span', { class: 'kt-sp-tag', dir: 'auto' }); const paused = h('span', { class: 'kt-sp-tag' }, t('subPopPaused'));
  const sizeBtn = h('button', { type: 'button', class: 'kt-sp-btn', onclick: () => { big = !big; paintSize(); void bridge()?.subpopSize({ big }).catch(() => undefined); } }) as HTMLButtonElement;
  const paintSize = () => { const l = big ? t('subPopShrink') : t('subPopExpand'); sizeBtn.title = l; sizeBtn.ariaLabel = l; sizeBtn.replaceChildren(pcIcon(big ? 'minimize' : 'maximize', 13, 2.2)); };
  const closeBtn = h('button', { type: 'button', class: 'kt-sp-btn', title: t('close'), 'aria-label': t('close'), onclick: () => void bridge()?.subpopClose().catch(() => undefined) }, pcIcon('x', 14, 2.4));
  const tools = h('div', { class: 'kt-sp-tools', 'data-no-drag': '' }, lang, paused, sizeBtn, closeBtn);
  const mid = h('div', { class: 'kt-sp-mid' }); const scroll = h('div', { class: 'kt-sp-scroll' }, mid);
  const latest = h('button', { type: 'button', class: 'kt-sp-latest', 'data-no-drag': '', title: t('subPopLatest'), 'aria-label': t('subPopLatest'), hidden: true, onclick: () => { scroll.scrollTop = scroll.scrollHeight; atBottom = true; latest.hidden = true; } }, pcIcon('chevronDown', 14, 2.4));
  scroll.addEventListener('scroll', () => { atBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 8; latest.hidden = atBottom; });
  // (Dragged by the box — the shell's window has no frame —; not from its tools or its edges, which resize.)
  const box = h('section', { class: 'kt-sp-box', 'data-tauri-drag-region': '' }, tools, scroll, latest);
  const paint = () => {
    if (cue.text) last = cue.text; const shown = cue.text || last;
    lang.textContent = cue.lang ?? ''; lang.hidden = !cue.lang; paused.hidden = !cue.paused;
    mid.replaceChildren(shown ? h('p', { class: 'kt-sp-line' + (cue.text ? '' : ' old'), dir: 'auto', 'data-tauri-drag-region': '' }, shown) : h('p', { class: 'kt-sp-wait', 'data-tauri-drag-region': '' }, t('subPopWaiting')));
    if (atBottom) scroll.scrollTop = scroll.scrollHeight;
  };
  paintSize(); paint();
  // (The player's subtitle font: its face loaded here as the player loads it — the app's, the reader's own, a ready-made
  // one's web faces —, the line drawn in its stack.)
  let faceNow = '';
  const useFont = (face: string, font: string) => {
    if (font) box.style.setProperty('--kt-sp-font', font); else box.style.removeProperty('--kt-sp-font');
    if (face && face !== faceNow) { faceNow = face; void import('../player/subFace').then((m) => m.presetFaces(face)); void import('../player/subFont').then((m) => m.ensureFace(face)).catch(() => undefined); }
  };
  bridge()?.onSubpopCue((c) => { cue = { text: typeof c?.text === 'string' ? c.text : '', lang: c?.lang ?? null, paused: !!c?.paused }; useFont(typeof c?.face === 'string' ? c.face : '', typeof c?.font === 'string' ? c.font : ''); paint(); });
  void bridge()?.subpopReady().catch(() => undefined);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') void bridge()?.subpopClose().catch(() => undefined); });
  return h('div', { class: 'kt-sp-win' }, box);
}
