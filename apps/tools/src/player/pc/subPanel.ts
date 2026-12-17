// A computer's subtitle panel (P8): beside the subtitles button, 56 px in from its side and 150 px up, 720 × 460 at
// first and resized from its grip (panelSize.ts). Three columns: the languages (on/off, the second subtitle, each
// language with its count, the translations and the show's pack), the variants of the language picked (a dot for the
// one on, the source, codec and marks, the match estimate against this video — releaseMatch.ts —, «2nd» on hover,
// «Better match», the filters All/Embedded/External and HI/Forced) and the settings (the delay with hold-to-repeat,
// the size and position, the second subtitle, the auto-sync verdict with «Looks right / Still off», the frame rate,
// the sync pill, the choosing rules). The header holds the sync menu (Live sync, Auto sync, Manual offset) and the
// appearance bar's button. «Find more subtitles» searches inside it (subSearch.ts). Every control writes its pref and
// is seen at once. Its words read right to left in Arabic; the columns mirror with them.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs } from '../prefs';
import { subPrefs, setSubPrefs, type OffsetPos } from '../subPrefs';
import { normLang } from '../langPrefs';
import { pcIcon } from './icons';
import { openPop, type Pop, type PopSpec } from './popover';
import { readPanelSize, savePanelSize, fitPanelSize, keySize, DEFAULT_PANEL_SIZE, type PanelSize } from './panelSize';
import { classLabels, rankByRelease, bestMatch, type ReleaseTags, type MatchReason } from '../../subs/releaseMatch';
import { releaseLabel } from '../../subs/releaseLabel';
import { armMarquee } from '../../ui/marquee';
import type { SyncPhase } from '../textSync';
import type { Slot } from '../subSelect';
import type { PlayerApi } from '../core';
import { secondLangOptions, setSecond } from '../dualRows';
import { SUBTITLE_FPS_PRESETS, validateSubtitleFps, formatSubtitleFps, subFpsOptions } from '../subFps';
import { zoomOf } from '../../ui/zoomOf';

export interface PanelRow { id: string; slot: Slot; name: string; lang?: string; fmt: string; external: boolean; imported: boolean; forced: boolean; sdh: boolean; isDefault: boolean; machine: boolean; synced: boolean; on: boolean; second: boolean; /** (REX) An added file: taken out of the list by its «×». */ removable?: boolean }
export type SyncView = { phase: 'idle' } | { phase: 'working'; done: number; of: number } | { phase: SyncPhase; by?: number; scaled?: boolean };
export interface SearchAsk { title: string; /** The file's year (a film's). */ year?: number; anilistId?: number; imdbId?: string; season?: number; episode?: number; videoName?: string; showKey?: string | null; series: boolean }
export interface SubPanelHost {
  rows(): PanelRow[]; langName(code?: string): string;
  pick(slot: Slot | null): Promise<void>; second(slot: Slot | null): Promise<void>;
  delay(): number; setDelay(v: number): void;
  /** (REX) The default delay (Reset goes back to it) and «Set as default»; an added track taken out of the list. */
  defaultDelay?(): number; setDefaultDelay?(): void; remove?(slot: Slot): void;
  /** (subFps.ts) The subtitle file's frame rate for this play (null: the page's own player, which has none), and the video's. */
  subFps(): string | null; setSubFps(v: string): void; videoFps(): number | null;
  /** This video's release tags (its name, season and episode), for the match estimate. */ stream(): ReleaseTags | null;
  sync(): SyncView; runSync(): void; applyOffer(): void; undoSync(): void; thumb(up: boolean): void; canSync(): Promise<boolean>;
  liveSync(): void; openStyleBar(): void; restyle(): void;
  /** (S19) The offset bar over the picture; (S12) the subtitles the one on can be lined up with, and lining it up. */
  manualOffset(): void; matchCandidates(): { id: string; name: string; lang?: string }[]; matchTrack(id: string): void;
  addFile(): void; voice(): void; addPack(kind: 'folder' | 'archive'): void; hasShow(): Promise<boolean>;
  packRows(close: () => void): Promise<HTMLElement | null>; foundRows(close: () => void): HTMLElement | null; auto(): { state: 'none' | 'looking' | 'done' | 'failed'; n: number }; autoAgain(): void;
  canTranslate(): boolean; translate(target: string, keep: boolean, status: HTMLElement): void; exportSrt(): void;
  searchAsk(): Promise<SearchAsk>; loadFiles(files: { name: string; bytes: Uint8Array }[], lang?: string): Promise<boolean>;
  fontsLine(close: () => void): HTMLElement;
  /** «Pop out subtitles» (pc/subPop.ts): here (the computer's shell), open now, and the switch. */
  canPop(): boolean; popOpen(): boolean; togglePop(): Promise<boolean>;
}
type Mode = 'tracks' | 'search' | 'pack' | 'found' | 'translate';
const ALL = '__all__';
const sw = (label: string, on: () => boolean, set: (v: boolean) => void, hint?: string, cls = '') => {
  const b = h('button', { type: 'button', role: 'switch', class: 'pcx-switch', 'aria-checked': String(on()), 'aria-label': label, onclick: () => { set(!on()); b.setAttribute('aria-checked', String(on())); } }, h('i'));
  return h('div', { class: `pcx-am-row ${cls}` }, h('span', { class: 'pcx-am-label', dir: 'auto' }, label, hint ? h('small', null, hint) : null), b);
};
/** A button that repeats while held (after 0.4 s, every 70 ms); a tap is one step. */
export function holdRepeat(el: HTMLButtonElement, fn: () => void): HTMLButtonElement {
  // (Stops on a release anywhere, and once the button has left the page — a redraw can replace it while held.)
  let held = false; let tm = 0; let iv = 0;
  const stop = () => { window.clearTimeout(tm); window.clearInterval(iv); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); };
  const step = () => { if (!el.isConnected) { stop(); return; } fn(); };
  el.addEventListener('click', () => { if (held) { held = false; return; } fn(); });
  el.addEventListener('pointerdown', () => { held = false; stop(); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); tm = window.setTimeout(() => { if (!el.isConnected) { stop(); return; } held = true; fn(); iv = window.setInterval(step, 70); }, 400); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, stop);
  return el;
}
/** A − value + stepper (its order follows the reading direction). */
function stepper(label: string, value: () => string, dec: () => void, inc: () => void, cls: string, hold = false): { el: HTMLElement; paint: () => void } {
  const v = h('span', { class: 'pcx-sp-v', dir: 'ltr' });
  const mk = (ic: 'minus' | 'plus', name: string, f: () => void) => { const b = h('button', { type: 'button', class: 'pcx-sp-step', 'aria-label': `${label}: ${name}` }, pcIcon(ic, 14, 2.2)) as HTMLButtonElement; if (hold) holdRepeat(b, () => { f(); paint(); }); else b.onclick = () => { f(); paint(); }; return b; };
  const paint = () => { v.textContent = value(); };
  const el = h('div', { class: `pcx-am-row ${cls}` }, h('span', { class: 'pcx-am-label', dir: 'auto' }, label), h('div', { class: 'pcx-sp' }, mk('minus', t('less'), dec), v, mk('plus', t('more'), inc)));
  paint(); return { el, paint };
}
const fmtDelay = (v: number) => { const a = Math.abs(v) < 0.005 ? 0 : v; return `${a > 0 ? '+' : a < 0 ? '−' : ''}${localDigits(Math.abs(a).toFixed(2))} s`; };
const reasonText = (r: MatchReason): string => t(r.k, Object.fromEntries(Object.entries(r.v ?? {}).map(([k, v]) => [k, typeof v === 'number' ? localDigits(v) : String(v).toUpperCase()])));

export function openSubPanel(api: PlayerApi, host: SubPanelHost, anchor: HTMLElement | null): Pop | null {
  let size: PanelSize = readPanelSize(); let timer = 0;
  const spec: PopSpec = { id: 'subs', label: t('navSubs'), width: size.width, cls: 'pcx-subpanel', anchor, build: (p) => { p.el.style.height = `${size.height}px`; build(p); }, onClose: () => { window.clearInterval(timer); window.removeEventListener('resize', onResize); } };
  const setSize = (s: PanelSize, keep: boolean) => { size = fitPanelSize(s); spec.width = size.width; if (pop) { pop.el.style.height = `${size.height}px`; pop.place(); } if (keep) savePanelSize(size); };
  function onResize() { setSize(size, true); }
  const pop = openPop(api, spec);
  if (pop) window.addEventListener('resize', onResize);
  return pop;

  function build(pop: Pop): void {
    let mode: Mode = 'tracks'; let lang: string | null = null; let source: 'all' | 'embedded' | 'external' = 'all'; let hideHI = false; let forcedOnly = false;
    // ---- the grip (top corner away from the button): drag, arrows, Home
    const grip = h('button', { type: 'button', class: 'pcx-sp-grip', 'aria-label': t('psResize'), title: t('psResizeHint') }, pcIcon('moveDiag', 14, 2)) as HTMLButtonElement;
    let drag: (PanelSize & { x: number; y: number; dir: number }) | null = null;
    grip.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); drag = { ...size, x: e.clientX, y: e.clientY, dir: pop.el.style.right ? -1 : 1 }; grip.setPointerCapture(e.pointerId); grip.classList.add('on'); });
    grip.addEventListener('pointermove', (e) => { if (!drag) return; const z = zoomOf(grip); setSize({ width: drag.width + ((e.clientX - drag.x) / z) * drag.dir, height: drag.height + (drag.y - e.clientY) / z }, false); });
    const end = (e: PointerEvent) => { if (!drag) return; drag = null; if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId); grip.classList.remove('on'); savePanelSize(size); };
    grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
    grip.addEventListener('keydown', (e) => { const n = keySize(size, e.key, e.shiftKey); if (!n) return; e.preventDefault(); e.stopPropagation(); setSize(e.key === 'Home' ? DEFAULT_PANEL_SIZE : n, true); });
    // ---- the header
    const count = h('span', { class: 'pcx-pop-count', dir: 'ltr' });
    const syncBtn = h('button', { type: 'button', class: 'pcx-sp-syncbtn', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }) as HTMLButtonElement;
    const syncMenu = h('div', { class: 'pcx-sp-menu', role: 'menu', hidden: true });
    const paintSyncBtn = () => { const s = host.sync(); const on = s.phase === 'working'; syncBtn.replaceChildren(...(on ? [h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 13, 2.4))] : []), h('span', null, s.phase === 'synced' ? t('psSyncedOn') : t('psAutoSync')), pcIcon('chevronDown', 13, 2.4), ...(host.delay() && !on ? [h('i', { class: 'pcx-sp-dot' })] : [])); syncBtn.setAttribute('aria-label', t('psSyncOptions')); };
    const menuItem = (ic: 'audioLines' | 'wand' | 'timer' | 'layers' | 'captions', label: string, fn: () => void, end?: string, disabled = false) => h('button', { type: 'button', role: 'menuitem', class: 'pcx-sp-mi', disabled, onclick: () => { syncMenu.hidden = true; syncBtn.setAttribute('aria-expanded', 'false'); fn(); } }, pcIcon(ic, 14, 2.2), h('span', { class: 'grow', dir: 'auto' }, label), end ? h('small', { dir: 'auto' }, end) : null);
    syncBtn.onclick = () => {
      const open = syncMenu.hidden; syncMenu.hidden = !open; syncBtn.setAttribute('aria-expanded', String(open)); if (!open) return;
      const on = host.rows().some((r) => r.on);
      syncMenu.replaceChildren(menuItem('audioLines', t('psLiveSync'), () => { pop.close(); host.liveSync(); }, t('psGuided'), !on),
        menuItem('wand', t('psAutoSync'), () => { host.runSync(); }, undefined, !on),
        menuItem('timer', t('psManualOffset'), () => { pop.close(); host.manualOffset(); }, host.delay() ? fmtDelay(host.delay()) : undefined),
        // (S12: one subtitle to line up with — done at once; several — chosen from the menu, the video's own first.)
        menuItem('layers', t('psMatchTrack'), () => { const c = host.matchCandidates(); if (c.length === 1) { host.matchTrack(c[0].id); return; }
          syncMenu.hidden = false; syncBtn.setAttribute('aria-expanded', 'true');
          syncMenu.replaceChildren(...c.map((x) => menuItem('captions', x.name, () => host.matchTrack(x.id), host.langName(x.lang) || undefined))); syncMenu.querySelector<HTMLButtonElement>('button')?.focus(); },
          host.matchCandidates().length ? undefined : t('psMatchNone'), !on || !host.matchCandidates().length));
      syncMenu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    };
    syncMenu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); syncMenu.hidden = true; syncBtn.focus(); } }, true);
    const look = h('button', { type: 'button', class: 'pcx-pop-close', 'aria-label': t('psAppearance'), title: t('psAppearance'), onclick: () => { pop.close(); host.openStyleBar(); } }, pcIcon('palette', 17, 2));
    const close = h('button', { type: 'button', class: 'pcx-pop-close', 'aria-label': t('close'), onclick: () => pop.close() }, pcIcon('x', 15, 2.2));
    const popBtn = host.canPop() ? h('button', { type: 'button', class: 'pcx-pop-close pcx-sp-popout' + (host.popOpen() ? ' on' : ''), 'aria-pressed': String(host.popOpen()), 'aria-label': host.popOpen() ? t('subPopHide') : t('subPopOut'), title: host.popOpen() ? t('subPopHide') : t('subPopOut'),
      onclick: () => { void host.togglePop().then((on) => { popBtn!.classList.toggle('on', on); popBtn!.setAttribute('aria-pressed', String(on)); popBtn!.title = popBtn!.ariaLabel = on ? t('subPopHide') : t('subPopOut'); }); } }, pcIcon('captions', 16, 2)) : null;
    const head = h('header', { class: 'pcx-sp-head' }, h('div', { class: 'pcx-am-name' }, h('span', { dir: 'auto' }, t('navSubs')), count), h('div', { class: 'pcx-sp-tools' }, h('div', { class: 'pcx-sp-syncwrap' }, syncBtn, syncMenu), look, ...(popBtn ? [popBtn] : []), close));
    // ---- the columns
    const rail = h('nav', { class: 'pcx-sp-rail', 'aria-label': t('psLanguages') });
    const mid = h('section', { class: 'pcx-sp-mid' }); const side = h('aside', { class: 'pcx-sp-side' });
    armMarquee(mid, '.pcx-sp-row');   // (S24: a long name slides into view while pointed at)
    const rows = () => host.rows();
    const groupKey = (r: PanelRow) => normLang(r.lang) ?? 'und';
    const groups = () => { const m = new Map<string, PanelRow[]>(); for (const r of rows()) { const k = groupKey(r); (m.get(k) ?? m.set(k, []).get(k)!).push(r); } return [...m.entries()].map(([k, v]) => ({ k, label: k === 'und' ? t('psUnknownLang') : host.langName(k) || k, rows: v })); };
    const railBtn = (label: string, n: number | null, active: boolean, fn: () => void, ic?: HTMLElement | SVGElement, dot = false, cls = '') => h('button', { type: 'button', class: `pcx-sp-lang ${cls}` + (active ? ' on' : ''), 'aria-current': active ? 'true' : undefined, onclick: fn }, ic ?? null, h('span', { class: 'grow', dir: 'auto' }, label), dot ? h('i', { class: 'pcx-sp-dot', 'aria-hidden': 'true' }) : null, n !== null ? h('small', { dir: 'ltr' }, localDigits(n)) : null);
    let packOk = false; void host.hasShow().then((v) => { packOk = v; drawRail(); });
    const drawRail = () => {
      const gs = groups(); const any = rows().some((r) => r.on); const sec = rows().find((r) => r.second);
      if (lang !== ALL && (!lang || !gs.some((g) => g.k === lang))) lang = gs.find((g) => g.rows.some((r) => r.on))?.k ?? gs[0]?.k ?? null;
      const a = host.auto();
      rail.replaceChildren(
        h('button', { type: 'button', class: 'pcx-sp-onoff' + (any ? ' on' : ''), disabled: !any, onclick: () => { void host.pick(null).then(redraw); } }, h('span', { class: 'pcx-track-dot', 'aria-hidden': 'true' }, any ? pcIcon('check', 9, 3) : null), h('span', { dir: 'auto' }, any ? t('psOn') : t('psOff'))),
        ...(sec ? [h('div', { class: 'pcx-sp-2nd' }, h('span', { class: 'grow' }, h('b', null, t('ps2nd')), h('span', { dir: 'auto' }, host.langName(sec.lang) || sec.name)), h('button', { type: 'button', class: 'pcx-pop-x', 'aria-label': t('psStop2nd'), onclick: () => { void host.second(null).then(redraw); } }, pcIcon('x', 11, 2.6)))] : []),
        ...(gs.length ? [h('div', { class: 'pcx-sp-railhead' }, t('psLanguages'))] : []),
        ...(gs.length > 1 ? [railBtn(t('psAllLangs'), rows().length, mode === 'tracks' && lang === ALL, () => { mode = 'tracks'; lang = ALL; redraw(); }, pcIcon('languages', 14, 2), false, 'pcx-sp-all')] : []),
        ...gs.map((g) => railBtn(g.label, g.rows.length, mode === 'tracks' && lang === g.k, () => { mode = 'tracks'; lang = g.k; redraw(); }, undefined, g.rows.some((r) => r.on))),
        ...(host.canTranslate() || packOk || a.state !== 'none' ? [h('div', { class: 'pcx-sp-railhead' }, t('psMore'))] : []),
        ...(host.canTranslate() ? [railBtn(t('psTranslations'), null, mode === 'translate', () => { mode = 'translate'; redraw(); }, pcIcon('sparkles', 14, 2), false, 'pcx-sp-tr')] : []),
        ...(packOk ? [railBtn(t('psPacks'), null, mode === 'pack', () => { mode = 'pack'; redraw(); }, pcIcon('library', 14, 2), false, 'pcx-sp-pk')] : []),
        ...(a.state !== 'none' ? [railBtn(t('subAutoTitle'), a.state === 'done' ? a.n : null, mode === 'found', () => { mode = 'found'; redraw(); }, pcIcon(a.state === 'looking' ? 'loader' : 'search', 14, 2), false, 'pcx-sp-found')] : []));
    };
    // ---- the variants
    const tab = (id: typeof source, label: string, n: number) => h('button', { type: 'button', class: 'pcx-sp-tab' + (source === id ? ' on' : ''), 'aria-pressed': String(source === id), disabled: !n && id !== 'all', onclick: () => { source = id; drawMid(); } }, label, h('small', { dir: 'ltr' }, localDigits(n)));
    const chip = (label: string, on: boolean, fn: () => void, hint?: string) => h('button', { type: 'button', class: 'pcx-sp-chip' + (on ? ' on' : ''), 'aria-pressed': String(on), title: hint, onclick: fn }, label);
    const tags = (r: PanelRow): [string, 'warn' | 'info' | 'plain'][] => [...classLabels({ hearingImpaired: r.sdh, forced: r.forced, machineTranslated: r.machine }, t, 'compact').map((x): [string, 'warn' | 'info'] => [x.label, x.kind === 'forced' ? 'info' : 'warn']), ...(r.synced ? [[t('psAudioVerified'), 'info']] : []), ...(r.isDefault ? [[t('subMarkDefault'), 'plain']] : [])] as [string, 'warn' | 'info' | 'plain'][];
    // (A track live sync saved, «Synced (SRT) · name» in every language, keeps its «Synced (…) · » before the short
    //  release label — else it reads the same as the subtitle it was made from.)
    const shownName = (r: PanelRow): string => {
      if (!r.external) return r.name;
      const m = /^(.{1,24}? \((?:SRT|ASS)\) · )(.+)$/.exec(r.name); const lab = releaseLabel(m ? m[2] : r.name);
      return lab ? (m ? m[1] + lab : lab) : r.name;
    };
    const variant = (r: PanelRow, rank: number, pct: number | undefined, why: MatchReason[]) => {
      const src = r.imported ? t('psImported') : r.external ? t('psExternal') : t('psEmbedded');
      const est = pct === undefined ? `${t('psMatch')}: ${t('psUnknown')}` : `${t('psMatch')}: ${localDigits(pct)}%`;
      return h('div', { class: 'pcx-sp-row' + (r.on ? ' sel' : '') + (r.second ? ' sec' : ''), dataset: { slot: `${r.slot.k}:${r.slot.id}` } },
        h('button', { type: 'button', class: 'pcx-sp-pick', 'aria-pressed': String(r.on), onclick: () => { void host.pick(r.on ? null : r.slot).then(redraw); } },
          h('span', { class: 'pcx-track-dot', 'aria-hidden': 'true' }, r.on ? pcIcon('check', 9, 3) : null),
          h('span', { class: 'pcx-track-text' }, h('span', { class: 'pcx-track-title', dir: 'auto', title: r.name, dataset: { raw: r.name } }, shownName(r)),
            h('span', { class: 'pcx-sp-meta' }, h('b', { dir: 'auto' }, host.langName(r.lang) || (r.lang ?? '').toUpperCase() || t('psUnknownLang')), h('span', { 'aria-hidden': 'true' }, '·'), h('span', { class: r.imported ? 'acc' : '' }, src), r.fmt ? h('span', { 'aria-hidden': 'true' }, '·') : null, r.fmt ? h('span', { dir: 'ltr' }, r.fmt.toUpperCase()) : null,
              ...tags(r).map(([l, tone]) => h('span', { class: `pcx-sp-tag ${tone}` }, l))))),
        r.removable && host.remove ? h('button', { type: 'button', class: 'pcx-sp-rm', title: t('subRemove'), 'aria-label': `${t('subRemove')}: ${r.name}`, onclick: () => { host.remove!(r.slot); window.setTimeout(redraw, 60); } }, pcIcon('x', 12, 2.4)) : null,
        !r.on ? h('button', { type: 'button', class: 'pcx-sp-sec' + (r.second ? ' on' : ''), 'aria-pressed': String(r.second), title: r.second ? t('psStop2nd') : t('psShow2nd'), 'aria-label': r.second ? t('psStop2nd') : t('psShow2nd'), onclick: () => { void host.second(r.second ? null : r.slot).then(redraw); } }, pcIcon('languages', 12, 2.4)) : null,
        h('span', { class: 'pcx-sp-est', title: [est, ...why.map(reasonText)].join('\n'), 'aria-label': `${localDigits(rank)}, ${est}` }, h('span', { 'aria-hidden': 'true', class: r.on ? 'acc' : '' }, localDigits(rank)), h('span', { 'aria-hidden': 'true', class: pct === undefined ? 'mute' : pct >= 90 ? 'acc' : pct >= 70 ? '' : 'mute', dir: 'ltr' }, pct === undefined ? '—' : `${localDigits(pct)}%`)));
    };
    const footer = () => h('div', { class: 'pcx-sp-foot' },
      h('button', { type: 'button', class: 'pcx-sp-fbtn grow' + (mode === 'search' ? ' on' : ''), 'aria-pressed': String(mode === 'search'), 'data-act': 'find', onclick: () => { mode = mode === 'search' ? 'tracks' : 'search'; redraw(); } }, pcIcon('search', 12, 2.2), mode === 'search' ? t('psHideSearch') : t('psFindMore')),
      h('button', { type: 'button', class: 'pcx-sp-fbtn', 'data-act': 'file', title: t('psLoadFileHint'), onclick: () => host.addFile() }, pcIcon('folderOpen', 12, 2.2), t('psLoadFile')),
      h('button', { type: 'button', class: 'pcx-sp-fbtn', 'data-act': 'voice', title: t('subsAddVoice'), 'aria-label': t('subsAddVoice'), onclick: () => { pop.close(); host.voice(); } }, pcIcon('mic', 12, 2.2)));
    let searchEl: HTMLElement | null = null;
    const drawMid = () => {
      const all = rows(); count.textContent = all.length ? localDigits(all.length) : '';
      if (mode === 'search') { if (!searchEl) { searchEl = h('div', { class: 'pcx-sp-scroll' }, h('p', { class: 'pcx-pop-note' }, t('loading'))); void import('./subSearch').then((S) => { const el = S.searchSection(host); searchEl?.replaceWith(el); searchEl = el; }); } mid.replaceChildren(searchEl, footer()); return; }
      if (mode === 'pack') { const box = h('div', { class: 'pcx-sp-scroll pcx-sp-legacy' }, h('p', { class: 'pcx-pop-note' }, t('loading'))); mid.replaceChildren(box, footer()); void host.packRows(() => pop.close()).then((el) => box.replaceChildren(el ?? h('p', { class: 'pcx-pop-note' }, t('packNone')), h('div', { class: 'pcx-sp-adds' }, h('button', { type: 'button', class: 'pcx-pop-foot-btn', onclick: () => host.addPack('folder') }, pcIcon('folderOpen', 13, 2), t('packFolder')), h('button', { type: 'button', class: 'pcx-pop-foot-btn', onclick: () => host.addPack('archive') }, pcIcon('library', 13, 2), t('packArchive'))))); return; }
      if (mode === 'found') { mid.replaceChildren(h('div', { class: 'pcx-sp-scroll pcx-sp-legacy' }, host.foundRows(() => pop.close()) ?? h('p', { class: 'pcx-pop-note' }, t('noResults'))), footer()); return; }
      if (mode === 'translate') { mid.replaceChildren(translateBox(), footer()); return; }
      const pool = lang === ALL ? all : all.filter((r) => groupKey(r) === lang);
      const vis = pool.filter((r) => !(source === 'embedded' && r.external) && !(source === 'external' && !r.external) && !(hideHI && r.sdh) && !(forcedOnly && !r.forced));
      const stream = host.stream(); const mt = (r: PanelRow) => ({ id: r.id, text: r.name, external: r.external, synced: r.synced });
      const verdicts = new Map(rankByRelease(pool.map(mt), stream).map((v) => [v.id, v]));
      const best = bestMatch(pool.map(mt), stream); const better = best && !pool.find((r) => r.id === best.id)?.on ? pool.find((r) => r.id === best.id) : null;
      const a = host.auto();
      const parts: HTMLElement[] = [];
      if (all.length) parts.push(h('div', { class: 'pcx-sp-filters' }, tab('all', t('psAll'), all.length), tab('embedded', t('psEmbedded'), all.filter((r) => !r.external).length), tab('external', t('psExternal'), all.filter((r) => r.external).length),
        h('span', { class: 'pcx-sp-chips' }, chip(t('clsHIShort'), !hideHI, () => { hideHI = !hideHI; drawMid(); }, hideHI ? t('psHidden') : t('psShown')), chip(t('clsForced'), forcedOnly, () => { forcedOnly = !forcedOnly; drawMid(); }))));
      if (better) parts.push(h('div', { class: 'pcx-sp-better', role: 'status' }, h('span', { class: 'grow', dir: 'auto' }, h('b', null, t('psBetterMatch')), ' · ', better.name), h('button', { type: 'button', class: 'pcx-sp-use', onclick: () => { void host.pick(better.slot).then(redraw); } }, t('psUseIt'))));
      if (a.state === 'looking') parts.push(h('p', { class: 'pcx-sp-line' }, h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 12, 2.4)), t('psSearchingAll')));
      else if (a.state === 'failed') parts.push(h('p', { class: 'pcx-sp-line err' }, h('span', { class: 'grow' }, t('psSearchFailed')), h('button', { type: 'button', class: 'pcx-sp-use ghost', onclick: () => { host.autoAgain(); drawMid(); } }, t('subsTryAgain'))));
      const list = h('div', { class: 'pcx-sp-scroll' });
      if (!all.length) list.append(h('div', { class: 'pcx-sp-empty' }, h('p', { dir: 'auto' }, t('psNone')), h('button', { type: 'button', class: 'pcx-sp-use', onclick: () => { mode = 'search'; redraw(); } }, pcIcon('search', 12, 2.2), t('psFindMore'))));
      else if (!vis.length) list.append(h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('psNoFilterMatch')));
      else {
        const order = [...vis].sort((x, y) => { const a1 = verdicts.get(x.id), b1 = verdicts.get(y.id); return (b1?.percent ?? -1) - (a1?.percent ?? -1); });
        list.append(h('div', { class: 'pcx-pop-list' }, ...order.map((r, i) => { const v = verdicts.get(r.id); return variant(r, i + 1, v?.percent, v?.reasons ?? []); })));
        list.append(h('button', { type: 'button', class: 'pcx-sp-again', onclick: () => { mode = 'search'; redraw(); } }, pcIcon('refresh', 12, 2.2), t('psNotTheOne')));
      }
      mid.replaceChildren(...parts, list, footer());
    };
    // ---- the translation (our translator: a new track, the original kept above it when asked)
    let trTarget = ''; let trKeep = true;
    const translateBox = () => {
      const status = h('p', { class: 'pcx-sp-line', 'aria-live': 'polite' }); const sel = h('select', { class: 'pcx-select', 'aria-label': t('scrTo'), onchange: () => { trTarget = sel.value; } }) as HTMLSelectElement;
      void import('../../screen/config').then(({ loadScreen, SCREEN_LANGS }) => { trTarget ||= loadScreen().target; sel.replaceChildren(...SCREEN_LANGS.map(([c, l]) => h('option', { value: c, selected: c === trTarget }, l))); });
      return h('div', { class: 'pcx-sp-scroll pcx-sp-trbox' }, h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('psTrHint')), h('div', { class: 'pcx-am-row' }, h('span', { class: 'pcx-am-label' }, t('scrTo')), sel),
        sw(t('subTrKeep'), () => trKeep, (v) => { trKeep = v; }), h('div', { class: 'pcx-sp-adds' }, h('button', { type: 'button', class: 'pcx-sp-use', onclick: () => host.translate(trTarget || sel.value, trKeep, status) }, pcIcon('sparkles', 12, 2.2), t('subTrGo')), h('button', { type: 'button', class: 'pcx-pop-foot-btn', onclick: () => host.exportSrt() }, t('subExport'))), status);
    };
    // ---- the settings column
    let delayBox: HTMLElement = h('div');
    // (A sync's progress repaints only the timing's value and verdict, so a held stepper, an open select or a half-typed rate survive it.)
    let vBox: HTMLElement = h('div'); let paintTiming = () => {};
    const drawSide = () => {
      const d = stepper(t('subDelay'), () => fmtDelay(host.delay()), () => { host.setDelay(host.delay() - 0.05); showReset(); }, () => { host.setDelay(host.delay() + 0.05); showReset(); }, 'pcx-sp-delay', true);
      // (REX: Reset goes back to the default delay; «Set as default» makes the delay now every video's.)
      const def = host.defaultDelay?.() ?? 0; const zl = def ? t('subDelayReset0') : t('subDelayZero');
      const zero = h('button', { type: 'button', class: 'pcx-delay-reset', 'aria-label': zl, title: zl, hidden: Math.abs(host.delay() - def) < 0.005, onclick: () => { host.setDelay(def); drawSide(); } }, pcIcon('rotateCcw', 12, 2.2));
      const setDef = host.setDefaultDelay ? h('button', { type: 'button', class: 'pcx-delay-default', 'aria-label': t('subDelayDefault'), title: t('subDelayDefaultHint'), hidden: Math.abs(host.delay() - def) < 0.005, onclick: () => { host.setDefaultDelay!(); drawSide(); } }, pcIcon('check', 12, 2.4)) : null;
      // (Shown as soon as the delay leaves the default, not at the next redraw.)
      function showReset(): void { const away = Math.abs(host.delay() - def) >= 0.005; zero.hidden = !away; if (setDef) setDef.hidden = !away; }
      d.el.querySelector('.pcx-sp')?.after(zero, ...(setDef ? [setDef] : [])); delayBox = d.el;
      vBox = verdictBox(); paintTiming = () => { d.paint(); showReset(); const nb = verdictBox(); vBox.replaceWith(nb); vBox = nb; };
      const size = stepper(t('subSize'), () => `${localDigits(getPrefs().subSize)}%`, () => { updatePrefs({ subSize: Math.max(40, getPrefs().subSize - 5) }); host.restyle(); }, () => { updatePrefs({ subSize: Math.min(250, getPrefs().subSize + 5) }); host.restyle(); }, 'pcx-sp-size');
      const pos = stepper(t('subPosition'), () => `${localDigits(getPrefs().subPos)}%`, () => { updatePrefs({ subPos: Math.max(0, getPrefs().subPos - 2) }); host.restyle(); }, () => { updatePrefs({ subPos: Math.min(100, getPrefs().subPos + 2) }); host.restyle(); }, 'pcx-sp-pos');
      const sel = <T extends string>(label: string, opts: [T, string][], cur: T, set: (v: T) => void, cls: string) => { const s = h('select', { class: 'pcx-select', 'aria-label': label, onchange: () => set(s.value as T) }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === cur }, l))) as HTMLSelectElement; return h('div', { class: `pcx-am-row ${cls}` }, h('span', { class: 'pcx-am-label', dir: 'auto' }, label), s); };
      // (The subtitle file's frame rate: mpv only; «Custom» shows a field for a rate of one's own.)
      const fpsRow = (): HTMLElement | null => { const ch = host.subFps(); if (ch == null) return null;
        const known = ch === 'default' || ch === 'auto' || SUBTITLE_FPS_PRESETS.some((x) => x.label === ch); const cur = known ? ch : 'custom';
        const own = h('input', { type: 'number', class: 'pcx-subfps-num', inputmode: 'decimal', dir: 'ltr', min: '1', max: '240', step: '0.001', value: known ? '' : ch, hidden: known, 'aria-label': t('subFpsCustom'),
          onchange: () => { const v = validateSubtitleFps(own.value); if (v == null) { own.setAttribute('aria-invalid', 'true'); return; } own.removeAttribute('aria-invalid'); own.value = formatSubtitleFps(v, 6); host.setSubFps(own.value); } }) as HTMLInputElement;
        const r = sel(t('subFps'), subFpsOptions({ none: t('subFpsNone'), auto: t('subFpsAuto'), custom: t('subFpsCustom') }, host.videoFps()), cur, (v) => { own.hidden = v !== 'custom'; if (v === 'custom') { own.value = formatSubtitleFps(host.videoFps() ?? 25, 6); own.focus(); return; } host.setSubFps(v); }, 'pcx-sp-subfps');
        r.append(own); return r; };
      const op = subPrefs().offsetPill;
      const POS: OffsetPos[] = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
      const pill = (p: Partial<typeof op>) => { setSubPrefs({ offsetPill: { ...subPrefs().offsetPill, ...p } }); void import('./offsetPill').then((m) => m.showOffsetPill(api.root, host.delay(), true)); };
      side.replaceChildren(
        h('div', { class: 'pcx-pop-head' }, h('span', { class: 'pcx-pop-title' }, t('subTiming'))), d.el, vBox,
        // (S8: auto-sync and, while it is on, applying what the audio alone found — autoSyncRows.ts's on the settings page.)
        sw(t('autoSyncOn'), () => subPrefs().autoSync, (v) => { setSubPrefs({ autoSync: v }); drawSide(); }, t('autoSyncOnHint'), 'pcx-sp-autosync'),
        ...(subPrefs().autoSync ? [sw(t('autoSyncApply'), () => subPrefs().autoSyncApply, (v) => setSubPrefs({ autoSyncApply: v }), t('autoSyncApplyHint'), 'pcx-sp-autoapply')] : []),
        h('div', { class: 'pcx-pop-head' }, h('span', { class: 'pcx-pop-title' }, t('subsStyle'))), size.el, pos.el,
        // (S9: the second language, turned on by itself beside the main one, and where its line sits — dualRows.ts.)
        sel(t('dualLang'), secondLangOptions(), subPrefs().second.lang, (v) => { setSecond({ lang: v }); drawSide(); }, 'pcx-sp-two'),
        ...(subPrefs().second.lang ? [sel(t('dualWhere'), [['top', t('dualTop')], ['above', t('dualAbove')], ['pos', t('dualOwn')]], subPrefs().second.place, (v) => { setSecond({ place: v, pos: v === 'pos' ? (subPrefs().second.pos ?? 10) : null }); drawSide(); }, 'pcx-sp-twoplace'),
          // (As the phone's dualRows.ts: its own place has its slider, 0 at the top to 150 — mpv's secondary-sub-pos.)
          ...(subPrefs().second.place === 'pos' ? [secondPosSlider()] : [])] : []),
        sw(t('subHideSdh'), () => subPrefs().hideSdh, (v) => { setSubPrefs({ hideSdh: v }); host.restyle(); }, undefined, 'pcx-sp-sdh'),
        sel(t('subSpeed'), [['1', '1×'], ['0.959', '25 → 23.976'], ['1.043', '23.976 → 25'], ['0.96', '25 → 24'], ['1.042', '24 → 25'], ['0.999', '24 → 23.976'], ['1.001', '23.976 → 24']], String(getPrefs().subSpeed), (v) => { updatePrefs({ subSpeed: Number(v) }); host.setDelay(host.delay()); }, 'pcx-sp-fps'),
        ...[fpsRow()].filter((x): x is HTMLElement => !!x),
        h('div', { class: 'pcx-pop-head' }, h('span', { class: 'pcx-pop-title' }, t('psPill'))),
        sw(t('psPillOn'), () => subPrefs().offsetPill.on, (v) => pill({ on: v }), undefined, 'pcx-sp-pill'),
        sel(t('psPillWhere'), POS.map((p) => [p, t(`psPos_${p.replace('-', '_')}` as 'psPos_top')]), op.pos, (v) => pill({ pos: v }), 'pcx-sp-pillpos'),
        sel(t('psPillSize'), [['small', t('psSmall')], ['medium', t('psMedium')], ['large', t('psLarge')]], op.size, (v) => pill({ size: v as 'small' }), 'pcx-sp-pillsize'),
        h('details', { class: 'pcx-sp-more' }, h('summary', null, t('subChoosing')),
          sw(t('subPreferEmbedded'), () => subPrefs().preferEmbedded, (v) => setSubPrefs({ preferEmbedded: v })), sw(t('subForcedNative'), () => subPrefs().forcedWhenNativeAudio, (v) => setSubPrefs({ forcedWhenNativeAudio: v })),
          sw(t('subAutoUpgrade'), () => subPrefs().autoUpgrade, (v) => setSubPrefs({ autoUpgrade: v })), sw(t('subStartOff'), () => subPrefs().startOff, (v) => setSubPrefs({ startOff: v })),
          sel(t('subCodepage'), [['', t('subCodepageAuto')], ['windows-1256', 'Windows-1256'], ['utf-8', 'UTF-8'], ['windows-1252', 'Windows-1252'], ['windows-1251', 'Windows-1251'], ['windows-1250', 'Windows-1250'], ['windows-1255', 'Windows-1255'], ['windows-874', 'Windows-874'], ['shift_jis', 'Shift_JIS'], ['euc-kr', 'EUC-KR'], ['gbk', 'GBK'], ['big5', 'Big5'], ['windows-1254', 'Windows-1254']], getPrefs().subCodepage, (v) => { updatePrefs({ subCodepage: v }); host.restyle(); }, 'pcx-sp-cp'),
          sw(t('subForceLtr'), () => getPrefs().subForceLtr, (v) => { updatePrefs({ subForceLtr: v }); host.restyle(); })),
        host.fontsLine(() => pop.close()));
    };
    const secondPosSlider = (): HTMLElement => {
      const fmt = (v: number) => `${localDigits(v)}%`; const v0 = subPrefs().second.pos ?? 10;
      const out = h('span', { class: 'pcx-am-val', dir: 'ltr' }, fmt(v0));
      const r = h('input', { type: 'range', class: 'pcx-range', min: '0', max: '150', step: '1', value: String(v0), 'aria-label': t('subPosSecond'), dir: 'ltr', oninput: () => { setSecond({ pos: Number(r.value) }); out.textContent = fmt(Number(r.value)); } }) as HTMLInputElement;
      return h('div', { class: 'pcx-am-slider pcx-sp-twopos' }, h('div', { class: 'pcx-am-row' }, h('span', { class: 'pcx-am-label', dir: 'auto' }, t('subPosSecond')), out), r);
    };
    // ---- the auto-sync verdict (five states and Undo)
    const verdictBox = (): HTMLElement => {
      const s = host.sync(); const box = h('div', { class: 'pcx-sp-verdict', dataset: { phase: s.phase }, 'aria-live': 'polite' });
      if (s.phase === 'idle') return box;
      const btn = (label: string, fn: () => void, primary = false, ic?: 'wand' | 'rotateCcw') => h('button', { type: 'button', class: 'pcx-sp-use' + (primary ? '' : ' ghost'), onclick: () => { fn(); drawSide(); paintSyncBtn(); } }, ic ? pcIcon(ic, 13, 2.2) : null, label);
      const by = 'by' in s && s.by !== undefined ? `${s.by > 0 ? '+' : '−'}${localDigits(Math.abs(s.by).toFixed(2))} s` : '';
      if (s.phase === 'working') box.append(h('p', null, h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 13, 2.4)), t('psChecking')), h('div', { class: 'pcx-sp-bar' }, h('i', { style: { width: `${Math.round(((s.done + 0.15) / s.of) * 100)}%` } })));
      else if (s.phase === 'synced') box.append(h('p', { class: 'ok' }, h('span', { class: 'pcx-sp-okdot' }, pcIcon('check', 12, 2.6)), h('b', null, t('psSynced'))), h('div', { class: 'pcx-sp-vrow' }, h('span', { class: 'grow', dir: 'auto' }, by ? `${t('psAdjustedBy')} ` : t('psAligned'), by ? h('b', { dir: 'ltr' }, by) : null),
        h('button', { type: 'button', class: 'pcx-sp-thumb', 'aria-label': t('psLooksRight'), title: t('psLooksRight'), onclick: () => { host.thumb(true); box.replaceChildren(h('p', { class: 'ok' }, t('psThanks'))); } }, pcIcon('thumbsUp', 15, 2.2)),
        h('button', { type: 'button', class: 'pcx-sp-thumb bad', 'aria-label': t('psStillOff'), title: t('psStillOff'), onclick: () => { host.thumb(false); box.replaceChildren(h('p', null, h('b', null, t('psNotRight'))), h('div', { class: 'pcx-sp-adds' }, btn(t('subsTryAgain'), () => host.runSync(), true, 'wand'), btn(t('psSyncManually'), () => { pop.close(); host.liveSync(); }), btn(t('undo'), () => host.undoSync(), false, 'rotateCcw'))); } }, pcIcon('thumbsDown', 15, 2.2))));
      else if (s.phase === 'offer') box.append(h('p', null, h('b', null, t('psMaybeOff'))), h('p', { dir: 'auto' }, by ? `${t('psBestGuess')} ` : '', by ? h('b', { dir: 'ltr' }, by) : null, by ? '. ' : '', t('psApplyNudge')), h('div', { class: 'pcx-sp-adds' }, btn(t('psSync'), () => host.applyOffer(), true, 'wand'), btn(t('psSyncManually'), () => { pop.close(); host.liveSync(); })));
      else if (s.phase === 'wrong') box.append(h('p', null, h('b', null, t('psWrongVersion'))), h('p', { dir: 'auto' }, t('psWrongHint')), h('div', { class: 'pcx-sp-adds' }, btn(t('psFindMore'), () => { mode = 'search'; redraw(); }, true), btn(t('psKeep'), () => host.thumb(true))));
      else box.append(h('p', null, h('b', null, s.phase === 'picture' ? t('subSyncPicture') : s.phase === 'error' ? t('psSyncUnavailable') : t('psCouldntSync'))), h('div', { class: 'pcx-sp-adds' }, ...(s.phase === 'picture' ? [] : [btn(t('subsTryAgain'), () => host.runSync(), true, 'wand')]), btn(t('psSyncManually'), () => { pop.close(); host.liveSync(); })));
      return box;
    };
    const redraw = () => { drawRail(); drawMid(); drawSide(); paintSyncBtn(); };
    pop.el.replaceChildren(grip, head, h('div', { class: 'pcx-sp-cols' }, rail, mid, side));
    redraw();
    // (Tracks arriving, a search ending, a sync's steps: drawn again while open — the list only when it changed.)
    let sig = ''; const sigOf = () => JSON.stringify([rows().map((r) => [r.id, r.on, r.second]), host.auto(), host.sync(), packOk]);
    sig = sigOf();
    timer = window.setInterval(() => { if (!pop.el.isConnected) { window.clearInterval(timer); return; } const s = sigOf(); if (s === sig) return; const [a, b] = [JSON.parse(s) as unknown[], JSON.parse(sig) as unknown[]]; const same = (i: number) => JSON.stringify(a[i]) === JSON.stringify(b[i]);
      const syncOnly = same(0) && same(1); sig = s; if (syncOnly && same(3)) { paintTiming(); paintSyncBtn(); return; } if (syncOnly && mode !== 'tracks') { drawSide(); paintSyncBtn(); return; } if (mode === 'search') { drawRail(); drawSide(); paintSyncBtn(); return; } redraw(); }, 500);
  }
}
