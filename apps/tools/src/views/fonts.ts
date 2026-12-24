// Fonts: a page of its own. My fonts — every font on the device drawn in its own face —, Find — more of them, tried
// before they are kept —, Needed — the names subtitles asked for and did not get. A computer has the list on the left and
// the open font on the right; a phone opens a font over the list. The parts are src/fonts/; the engine under them is
// src/player/fontNet/. Loaded only when it opens.
import { h, icon, iconButton, pickSheet, toast, throttle } from '../ui/dom';
import { t, localDigits, getLang } from '../i18n';
import { getSettings } from '../settings';
import { goPrev, navigate, previousPath, replaceAddress } from '../router';
import { pushLayer } from '../ui/backstack';
import { readShelf, type Shelf } from '../player/fontNet/shelf';
import { keepMode } from '../player/fontNet/keepNative';
import { familiesOf, nameKey, type Family } from '../fonts/families';
import { loadSamples, saveSamples } from '../fonts/samples';
import { watchFaces } from '../fonts/faces';
import { showLine } from '../fonts/bits';
import { ACCEPT, addFiles, dropped, type Added } from '../fonts/add';
import { canShare } from '../fonts/act';
import { minePart } from '../fonts/mine';
import { findPart } from '../fonts/find';
import { neededCount, neededPart } from '../fonts/needed';
import { openPane } from '../fonts/open';
import { tray } from '../fonts/compare';
import { SIDES, type Ctx, type Part, type Side, type Subject, type Tab } from '../fonts/ctx';
import { wearStyles } from '../fonts/wear';

export interface FontsRoute { tab?: string; q?: string; asked?: string; font?: string }
const TABS: [Tab, 'fpMine' | 'fpFind' | 'fpNeeded'][] = [['mine', 'fpMine'], ['find', 'fpFind'], ['needed', 'fpNeeded']];

export function fontsView(route: FontsRoute = {}): HTMLElement & { dispose?: () => void } {
  wearStyles(); const end = new AbortController(); const pc = (): boolean => document.documentElement.classList.contains('pc'); const own = getSettings().addons.includes('fonts');
  let tab: Tab = TABS.some(([x]) => x === route.tab) ? (route.tab as Tab) : 'mine'; let shelf: Shelf | null = null; let fams: Family[] | null = null; let now: Subject | null = null; let from: HTMLElement | null = null; let offPane: (() => void) | null = null; let reading: AbortController | null = null; let wasPc = pc(); let toOpen = route.font;
  const files = h('input', { type: 'file', multiple: true, hidden: true, ...ACCEPT(), onchange: () => { const l = [...(files.files ?? [])]; files.value = ''; void put(l); } }) as HTMLInputElement;
  const dir = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { const l = [...(dir.files ?? [])]; dir.value = ''; void put(l); } }) as HTMLInputElement; dir.setAttribute('webkitdirectory', '');
  const back = iconButton('back', t('back'), () => { if (previousPath() !== undefined) goPrev(); else navigate('/settings/addons', true); });
  const addBtn = iconButton('plus', t('fpAddFonts'), (e) => addMenu(e)); addBtn.dataset.act = 'fp-add'; const srcBtn = h('button', { type: 'button', class: 'btn text fp-src-btn', 'data-act': 'fp-sources', onclick: () => void import('../fonts/sources').then((m) => m.openSources({ desktop: pc(), changed: () => void c.reload() })) }, t('fnSources'));
  const tabs = h('div', { class: 'fp-tabs', role: 'tablist', 'aria-label': t('navFonts') }); const said = h('div', { class: 'fp-said', role: 'status', hidden: true }); const panes = h('div', { class: 'fp-panes' }); const drop = h('div', { class: 'fp-drop', 'aria-hidden': 'true' }, icon('download'), h('b', null, t('fpDropHere')));
  const root = h('div', { class: 'view fonts-page', lang: getLang() }, h('header', { class: 'topbar' }, own ? null : back, h('div', { class: 'title' }, h('span', null, t('navFonts'))), h('div', { class: 'topbar-actions' }, srcBtn, addBtn)), tabs, said, h('div', { class: 'fp-split' }, panes), files, dir, drop) as HTMLElement & { dispose?: () => void };
  let samples = loadSamples(localStorage, getLang() === 'ar');

  const c: Ctx = {
    root, signal: end.signal, faces: { sync: () => undefined, dispose: () => undefined }, pc, mode: keepMode(), shares: false, shelf: () => shelf, families: () => (fams ??= shelf ? familiesOf(shelf.fonts) : []),
    reload: () => read(), samples: () => samples,
    setSamples: (s) => { samples = s; saveSamples(localStorage, s); for (const b of root.querySelectorAll('.fp-line')) showLine(b, s); lines(); },
    tab: () => tab, go: (x, o) => { if (now && !pc()) c.open(null); show(x, o); }, opened: () => now,
    open: (s, at) => { now = s; if (s) from = at ?? from; pane.draw(s); root.classList.toggle('has-open', !!s); if (s && !pc() && !offPane) { offPane = pushLayer({ kind: 'subpage', name: 'fonts-open', on: () => !!now && root.isConnected && !pc(), back: () => { c.open(null); return true; } }); pane.el.querySelector<HTMLElement>('.fp-open-back')?.focus({ preventScroll: true }); } if (!s) { offPane?.(); offPane = null; if (!pc()) from?.focus({ preventScroll: true }); from = null; } part().draw(); c.faces.sync(); },
    sides: [], toggleSide: (s: Side) => { const i = c.sides.findIndex((x) => x.id === s.id); if (i >= 0) c.sides.splice(i, 1); else if (c.sides.length >= SIDES) { toast(t('fpCompareFull', { n: localDigits(SIDES) })); return; } else { c.sides.push(s); if (c.sides.length === 1) toast(t('fpCompareOne'), 'info', 3000); } bottom.draw(); root.classList.toggle('has-tray', c.sides.length > 0); part().draw(); root.dispatchEvent(new CustomEvent('fp-sides')); },
    redraw: () => { drawTabs(); part().draw(); if (now) pane.draw(now); c.faces.sync(); },
  };
  const lines = throttle(() => { if (end.signal.aborted) return; part().draw(); if (now) pane.draw(now); root.dispatchEvent(new CustomEvent('fp-line')); c.faces.sync(); }, 90);
  const pane = openPane(c, () => c.open(null), (family) => { void c.reload().then(() => { const f = c.families().find((x) => x.names.some((n) => nameKey(n) === nameKey(family))); c.open(f ? { key: f.key } : null); }); });
  const bottom = tray(c); root.querySelector('.fp-split')!.append(pane.el); root.append(bottom.el);
  const parts: Partial<Record<Tab, Part>> = {}; const make = (x: Tab): Part => (x === 'mine' ? minePart(c, addMenu) : x === 'find' ? findPart(c) : neededPart(c)); const part = (): Part => { let p = parts[tab]; if (!p) { p = parts[tab] = make(tab); panes.append(p.el); } return p; };
  function drawTabs(): void { const n = neededCount(c); tabs.replaceChildren(...TABS.map(([x, k]) => h('button', { type: 'button', role: 'tab', class: 'fp-tab', 'data-tab': x, 'aria-selected': String(x === tab), tabindex: x === tab ? 0 : -1, onclick: () => c.go(x), onkeydown: (e: KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); const i = TABS.findIndex(([y]) => y === tab) + d * (document.documentElement.dir === 'rtl' ? -1 : 1); const to = TABS[(i + TABS.length) % TABS.length][0]; c.go(to); tabs.querySelector<HTMLElement>(`[data-tab="${to}"]`)?.focus(); } }, h('span', null, t(k)), x === 'needed' && n ? h('span', { class: 'fp-badge' }, localDigits(n)) : null))); }
  function show(x: Tab, o?: { q?: string; asked?: string }): void {
    tab = x; root.dataset.tab = x; const p = part(); for (const y of Object.values(parts)) y!.el.hidden = y !== p; drawTabs(); replaceAddress(`/fonts${x === 'mine' ? '' : `?tab=${x}`}`); if (now && 'tried' in now && x !== 'find') c.open(null); p.draw(); p.shown?.(o); c.faces.sync();
  }
  async function read(): Promise<void> {
    reading?.abort(); const mine = (reading = new AbortController()); const first = !shelf; const each = throttle(() => { if (reading === mine && !end.signal.aborted) { fams = null; c.redraw(); } }, 350);
    const s = await readShelf({ signal: mine.signal, computer: pc(), on: (x) => { if (reading !== mine || !first) return; shelf = x; each(); } }).catch(() => null); if (reading !== mine || end.signal.aborted) return; reading = null;
    if (s) { shelf = s; fams = null; } else shelf ??= { fonts: [], doubles: [], damaged: [], read: 0, total: 0 }; if (now && 'key' in now && !c.families().some((f) => f.key === (now as { key: string }).key)) c.open(null);
    if (toOpen) { const f = c.families().find((x) => x.names.some((n) => nameKey(n) === nameKey(toOpen!))); toOpen = undefined; if (f) c.open({ key: f.key }); } c.redraw(); if (pc() && !now && tab === 'mine' && first) { const f = c.families()[0]; if (f && !route.q) c.open({ key: firstShown() ?? f.key }); }
  }
  const firstShown = (): string | undefined => panes.querySelector<HTMLElement>('.fp-mine .fp-row[data-key]')?.dataset.key;

  /* ---------- adding ---------- */
  const tell = (line: string | null): void => { said.hidden = !line; said.textContent = line ?? ''; };
  async function put(l: File[]): Promise<void> { if (!l.length) return; tell(t('fpAdding')); const r: Added | null = await addFiles(l).catch(() => null); tell(null); await landed(r); }
  async function landed(r: Added | null): Promise<void> { if (!r?.fonts.length) return; await c.reload(); if (tab !== 'mine') show('mine'); const name = r.fonts[0].families[0]; const f = name ? c.families().find((x) => x.names.some((n) => nameKey(n) === nameKey(name))) : undefined; if (f && (r.fonts.length === 1 || pc())) c.open({ key: f.key }); }
  async function folder(run: (each: (d: number, n: number, phase: 'copy' | 'names') => void) => Promise<{ state: string; found: number } | null>): Promise<void> {
    tell(t('checking')); const r = await run((d, n, phase) => tell(t(phase === 'copy' ? 'fontsCopying' : 'fontsScanning', { done: localDigits(d), total: localDigits(n) }))).catch(() => null); tell(null); if (!r) return; if (r.state === 'noAccess') toast(t('fontsWhyUnreadable'), 'error', 5000); else toast(t('fontsFound', { n: localDigits(r.found) })); await c.reload();
  }
  function addMenu(e: Event): void {
    void import('../player/fontDir').then((D) => { const st = D.folderState(); const can = c.mode === 'phone' || D.isPhone() || !!window.kurokawaTools?.pickDir; type Way = 'files' | 'folder' | 'again';
      const l: [Way, string, string][] = [['files', t('fpAddFiles'), 'file'], ['folder', t(!can ? 'fpAddFolder' : st === 'none' ? 'fontsChoose' : 'fontsChange'), 'folder'], ...(can && st !== 'none' ? [['again', t('fontsRescan'), 'refresh'] as [Way, string, string]] : [])];
      pickSheet(t('fpAddFonts'), l, '' as Way, (v) => { if (v === 'files') files.click(); else if (v === 'folder') { if (!can) dir.click(); else void folder((f) => D.chooseFolder(f)); } else void folder((f) => D.scanFolder(f)); }, t('close'), e); });
  }
  let over = 0; const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files'); const lay = (on: boolean): void => { root.classList.toggle('dropping', on); };
  root.addEventListener('dragenter', (e) => { if (hasFiles(e)) { over++; lay(true); e.preventDefault(); } }); root.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } }); root.addEventListener('dragleave', (e) => { if (hasFiles(e) && --over <= 0) { over = 0; lay(false); } });
  root.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); over = 0; lay(false); void dropped(e.dataTransfer!).then(put); });

  /* ---------- a computer's keys; the page's life ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !root.isConnected || !pc() || document.querySelector('.sheet, .kt-player:not(.kt-mini)')) return; const typing = (e.target as Element | null)?.closest?.('input:not([type=range]), textarea, select');
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { const f = part().el.querySelector<HTMLInputElement>('.fp-search input'); if (f) { e.preventDefault(); f.focus(); f.select(); } return; } if (part().key?.(e)) { e.preventDefault(); e.stopPropagation(); }
  }, { signal: end.signal });
  const ready = throttle(() => { if (!end.signal.aborted && !reading) void read(); }, 700); window.addEventListener('kt-fonts-ready', () => ready(), { signal: end.signal }); window.addEventListener('kt-fontchoice', () => { if (!end.signal.aborted) c.redraw(); }, { signal: end.signal });
  window.addEventListener('resize', () => { if (pc() !== wasPc) { wasPc = pc(); offPane?.(); offPane = null; if (now && !wasPc) { const s = now; now = null; c.open(s); } else c.redraw(); } }, { signal: end.signal });
  root.dispose = () => { end.abort(); reading?.abort(); offPane?.(); for (const p of Object.values(parts)) p!.dispose?.(); c.faces.dispose(); };
  c.faces = watchFaces(root); void canShare().then((x) => { if (x !== c.shares) { c.shares = x; if (!end.signal.aborted) c.redraw(); } }); pane.draw(null);
  show(tab, { q: route.q, asked: route.asked }); void read(); return root;
}
