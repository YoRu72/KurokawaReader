// The downloads menu inside Manga, Anime and TV & Movies: one page in three stages — Waiting, Downloading, Ready —, the
// same for the three. What it shows comes from a source: Anime and TV look at the downloads engine's own list
// (views/stagesTasks.ts), Manga at its chapters' queue (views/stagesManga.ts). Waiting is the queue in the order it
// runs, a work's run of chapters folded under its cover, dragged into place, each held one saying why; Ready is by work,
// with what is read or watched and a button to go on.
// (Only the rows near the screen are in the page — ui/vgrid.ts —, and a row under way is updated in place: a series of
// 500 chapters costs what is seen of it. Its styles: stagesCss.ts.)
import { stagesCss } from './stagesCss';
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { vgrid, type VGridEl } from '../ui/vgrid';
import { swipeable } from '../ui/swipe';
import { offerUndo } from '../ui/undo';
import { navigate } from '../router';
import { fmtEta } from './downloads';
import { groupItems, spanOf, type Group, type StageItem, type WaitWhy } from '../downloads/stageItems';
import type { DownloadStage } from '../manga/types';

export type StageSection = 'manga' | 'anime' | 'tv';
export interface StageSource {
  /** Answers when the first list is there; false: nothing can be downloaded here. */
  start(): Promise<boolean>;
  items(): StageItem[];
  /** How many are not shown (18+ hidden), by stage. */
  hidden(): Record<DownloadStage, number>;
  on(f: () => void): () => void;
  pause(ids: string[]): Promise<unknown>;
  resume(ids: string[]): Promise<unknown>;
  /** Takes them away, or answers null when it asked and did it its own way. */
  remove(items: StageItem[], label: string): { back(): void; commit(): Promise<void> } | null;
  open(x: StageItem): void;
  /** Dragged into another place (before an id; null: last). Not given: the order is not the user's here. */
  move?(ids: string[], before: string | null): Promise<unknown>;
  /** To the front of the line, or to its end. */
  edge?(ids: string[], front: boolean): Promise<unknown>;
  /** All that waits put in order: by number or by date, last first when `down`. */
  sort?(by: 'number' | 'date', down: boolean): Promise<unknown>;
  page?(g: Group): string | null;
  /** Its picture, where an address alone does not give it (`cover` then only names it). */
  picture?(cover: string): HTMLElement | null;
  /** Shows the page of the site these wait for. */
  openSite?(site: string): Promise<unknown>;
  siteName?(site: string): string;
  options?(e: Event): void;
  /** Held for Wi-Fi, «Resume» changes nothing: the switch is among the options. */ wifiInOptions?: boolean;
  /** Free space where they go; −1 not known. */
  free(): Promise<number>;
  stop?(): void;
}

const STAGES: DownloadStage[] = ['waiting', 'downloading', 'ready'];
/** Where each section's menu was left: the stage, the works unfolded. */
const left: Partial<Record<StageSection, { tab?: DownloadStage; open: Set<string> }>> = {};
const fail = (e: unknown): void => { toast(String((e as Error)?.message ?? e), 'error', 5000); };
export const countOf = (section: StageSection, n: number): string => (section === 'manga' ? (n === 1 ? t('stgCh1') : t('stgChN', { n: localDigits(n) })) : n === 1 ? t('stgEp1') : t('stgEpN', { n: localDigits(n) }));
const WHY: Record<Exclude<WaitWhy, 'turn'>, () => string> = { user: () => t('statePaused'), wifi: () => t('heldMetered'), battery: () => t('heldBattery'), space: () => t('failFull'), site: () => t('stgWhySite'), failed: () => t('stateFailed') };

/** Asks what to download of a manga (a chapter, a volume or a range, what is not read, all), and adds it. */
export const openAdd = async (o: import('./stagesAddManga').MangaAdd): Promise<void> => (await import('./stagesAddManga')).openAdd(o);
/** One chapter at once, the usual way; false when it cannot be had. */
export const addChapter = async (o: Parameters<typeof import('./stagesAddManga').addChapter>[0]): Promise<boolean> => (await import('./stagesAddManga')).addChapter(o);

type Kind = 'group' | 'solo' | 'item' | 'site' | 'hidden';
interface Line { k: string; kind: Kind; g?: Group; x?: StageItem; site?: string; n?: number }
interface Act { id: string; icon: string; label: string; run: (e: Event) => void; /** A button with its word, not an icon alone. */ word?: boolean }
interface Part { s: string; k?: 'why' | 'seen' }
interface Look { cls: string; pic?: string; glyph?: string; name: string; tag?: string; parts: Part[]; bar?: number; acts: Act[]; unfolded?: boolean; grip?: boolean; main?: () => void }

export function renderStages(host: HTMLElement, section: StageSection, at?: string): () => void {
  stagesCss();
  const mem = (left[section] ??= { open: new Set() }); let tab: DownloadStage | undefined = STAGES.find((s) => s === at) ?? mem.tab;
  let src: StageSource | null = null; let gone = false; const offs: (() => void)[] = []; let free = -1; let able = true; let known = false;
  const words = section === 'manga' ? { go: () => t('stgRead'), icon: 'books', seen: () => t('stgSeenCh'), fresh: (n: string) => t('stgNewChN', { n }), sweep: (n: string) => t('stgDelSeenCh', { n }) }
    : { go: () => t('stgWatch'), icon: 'play', seen: () => t('stgSeenEp'), fresh: (n: string) => t('stgNewEpN', { n }), sweep: (n: string) => t('stgDelSeenEp', { n }) };
  const tabs = h('div', { class: 'segmented stg-tabs', role: 'tablist' }); const bar = h('div', { class: 'stg-bar' }); const list = h('div', { class: 'stg-list' });
  const root = h('section', { class: `stg stg-${section}` }, tabs, bar, list); host.append(root);

  /* ---------- the three tabs ---------- */
  let all: StageItem[] = []; let shown: StageItem[] = [];
  const LABEL: Record<DownloadStage, string> = { waiting: t('stgWaiting'), downloading: t('stgRunning'), ready: t('stgReady') };
  const tabEls = STAGES.map((s) => h('button', { type: 'button', role: 'tab', 'data-stage': s, onclick: () => go(s) }, h('span', { class: 'stg-tl' }, LABEL[s]), h('span', { class: 'stg-n', hidden: true })));
  tabs.append(...tabEls);
  tabs.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const s = document.documentElement.dir === 'rtl' ? -d : d; const i = Math.max(0, Math.min(2, STAGES.indexOf(tab ?? 'waiting') + s)); go(STAGES[i]); tabEls[i].focus(); });
  const go = (s: DownloadStage): void => { if (s === tab) return; tab = s; mem.tab = s; nodes.clear(); grid = null; draw(); const sc = scroller(); if (sc && sc.scrollTop > root.offsetTop) sc.scrollTop = root.offsetTop; };
  const scroller = (): HTMLElement | null => { for (let p: HTMLElement | null = root; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p; return null; };

  /* ---------- acts ---------- */
  const ids = (xs: readonly StageItem[]): string[] => [...new Set(xs.map((x) => x.id))];
  const act = (p: Promise<unknown> | undefined): void => { void p?.catch(fail); };
  const take = (xs: StageItem[], label: string): void => { const r = src?.remove(xs, t('stgDeleted', { name: label })); if (r) offerUndo(t('stgDeleted', { name: label }), () => r.back(), undefined, { commit: () => r.commit() }); };
  const held = (x: StageItem): boolean => !!x.why && x.why !== 'turn'; const stays = (x: StageItem): boolean => x.why === 'wifi' && !!src?.wifiInOptions && !!src.options; const canGo = (x: StageItem): boolean => held(x) && x.why !== 'site' && !stays(x);
  /** Read or watched, and nothing else goes with it: a season that came as one file or torrent, only once all of it was. */
  const sweepable = (xs: readonly StageItem[]): StageItem[] => { const on = new Set(xs.filter((x) => !x.seen).map((x) => x.id)); return xs.filter((x) => !on.has(x.id)); };
  const goSite = async (site: string): Promise<void> => { try { await src?.openSite?.(site); } catch (e) { fail(e); } };
  const nextOf = (xs: readonly StageItem[]): StageItem => xs.find((x) => !x.seen) ?? xs[0];
  const menu = (g: Group, e: Event): void => {
    const sh = openSheet(g.title, t('close'), { at: e, menu: true } as Parameters<typeof openSheet>[2]); sh.el.classList.add('stg-menu'); const page = src?.page?.(g); const xs = g.items; const w = xs.filter((x) => x.stage === 'waiting');
    const row = (ic: string, label: string, run: () => void, cls = '') => sh.body.append(h('button', { type: 'button', class: 'dest-row ' + cls, onclick: () => { sh.close(); run(); } }, icon(ic), h('span', { class: 'grow' }, label)));
    if (page) row(section === 'manga' ? 'books' : section === 'tv' ? 'tv' : 'film', t('stgOpenWork'), () => navigate(page));
    if (w.length && src?.edge) { row('arrowUp', t('stgTop'), () => act(src!.edge!(ids(w), true))); row('arrowDown', t('stgEnd'), () => act(src!.edge!(ids(w), false))); }
    if (w.some((x) => !held(x))) row('pause', t('pause'), () => act(src!.pause(ids(w.filter((x) => !held(x))))));
    if (w.some(canGo)) row('play', t('resume'), () => act(src!.resume(ids(w.filter(canGo)))));
    row('trash', t('delete'), () => take(xs, `${g.title} · ${countOf(section, xs.length)}`), 'danger');
  };

  const sortMenu = (e: Event): void => {
    const sh = openSheet(t('sortBy'), t('close'), { at: e, menu: true } as Parameters<typeof openSheet>[2]); sh.el.classList.add('stg-menu');
    for (const [label, by, down] of [[t('stgSortUp'), 'number', false], [t('stgSortDown'), 'number', true], [t('stgSortNew'), 'date', true], [t('stgSortOld'), 'date', false]] as const) sh.body.append(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); act(src?.sort?.(by, down)); } }, h('span', { class: 'grow' }, label)));
  };

  /* ---------- what each line says ---------- */
  const size = (n: number, about?: boolean): string => (n > 0 ? (about ? t('stgAbout', { size: formatBytes(n) }) : formatBytes(n)) : '');
  const sum = (xs: readonly StageItem[]): string => size(xs.reduce((n, x) => n + x.bytes, 0), xs.some((x) => x.about));
  const turn = new Map<string, number>();
  const whyOf = (x: StageItem): Part => (x.why === 'turn' || !x.why ? { s: x.whyText ?? t('stgTurn', { n: localDigits(turn.get(x.id) ?? 1) }) } : { s: x.whyText ?? WHY[x.why](), k: x.why === 'failed' || x.why === 'space' ? 'why' : undefined });
  const live = (x: StageItem): Part[] => {
    const p: Part[] = [];
    if (x.unit === 'pages') { if (x.total) p.push({ s: t('stgPageOf', { done: localDigits(x.done), total: localDigits(x.total) }) }); } else if (x.total) p.push({ s: t('bytesOf', { done: formatBytes(x.done), total: formatBytes(x.total) }) });
    if (x.whyText) p.push({ s: x.whyText }); if (x.speed) p.push({ s: t('perSecond', { n: formatBytes(x.speed) }) }); if (x.eta) p.push({ s: t('etaLeft', { t: fmtEta(x.eta) }) });
    return p;
  };
  const kept = (x: StageItem): Part[] => [...(x.seen ? [{ s: words.seen(), k: 'seen' as const }] : []), ...(x.unit === 'pages' && x.total ? [{ s: t('stgPageN', { n: localDigits(x.total) }) }] : []), ...(x.bytes ? [{ s: size(x.bytes) }] : []), ...(x.sub ? [{ s: x.sub }] : [])];
  const itemActs = (x: StageItem, solo: boolean): Act[] => {
    const del: Act = { id: 'x', icon: 'trash', label: t('delete'), run: () => take([x], solo ? `${x.title} · ${x.name}` : x.name) };
    // (One file of a season's download: deleted with the season, from the work's menu.)
    if (x.stage === 'ready') return [...(solo ? [{ id: 'go', icon: words.icon, label: words.go(), word: true, run: () => src!.open(x) }] : []), ...(x.file === undefined || solo ? [del] : [])];
    if (x.stage === 'downloading' || !held(x)) return [{ id: 'p', icon: 'pause', label: t('pause'), run: () => act(src!.pause([x.id])) }, del];
    if (stays(x)) return [{ id: 'o', icon: 'settings', label: t('stgOptions'), run: (e) => src!.options!(e) }, del];
    if (x.why === 'site') return [{ id: 's', icon: 'globe', label: t('subsOpenSite'), run: () => void goSite(x.site ?? '') }, del];
    const again = x.why === 'failed' || x.why === 'space'; return [{ id: again ? 'r' : 'g', icon: again ? 'refresh' : 'play', label: t(again ? 'retry' : x.why === 'wifi' || x.why === 'battery' ? 'downloadNow' : 'resume'), run: () => act(src!.resume([x.id])) }, del];
  };
  const ratio = (x: StageItem): number => (x.total > 0 ? Math.min(1, x.done / x.total) : 0);
  const spanText = (g: Group): string => { const r = g.items.every((x) => x.no !== undefined) ? spanOf(g.items.map((x) => Math.floor(x.no!))) : null; return r && g.items.length > 1 ? `\u2066${r.map(([a, b]) => (a === b ? localDigits(a) : `${localDigits(a)}–${localDigits(b)}`)).join(', ')}\u2069` : ''; };
  const look = (l: Line): Look => {
    if (l.kind === 'hidden') return { cls: 'stg-hidden', name: t('stgHidden', { n: localDigits(l.n ?? 0) }), parts: [], acts: [] };
    if (l.kind === 'site') return { cls: 'stg-site', glyph: 'globe', name: t('stgSite', { name: src?.siteName?.(l.site!) || l.site! }), parts: [{ s: countOf(section, l.n ?? 0) }], acts: [{ id: 'site', icon: 'globe', label: t('subsOpenSite'), word: true, run: () => void goSite(l.site!) }] };
    const grip = tab === 'waiting' && !!src?.move;
    if (l.kind === 'group') {
      const g = l.g!; const xs = g.items; const unfolded = mem.open.has(l.k); const span = spanText(g); const base: Part[] = [{ s: span ? `${countOf(section, xs.length)} (${span})` : countOf(section, xs.length) }];
      const more: Act = { id: 'm', icon: 'more', label: t('more'), run: (e) => menu(cur.get(l.k)?.g ?? g, e) }; const toggle = (): void => { if (mem.open.has(l.k)) mem.open.delete(l.k); else mem.open.add(l.k); draw(); };
      if (tab === 'ready') {
        const fresh = xs.filter((x) => !x.seen).length; if (fresh && fresh < xs.length) base.push({ s: words.fresh(localDigits(fresh)) }); else if (!fresh) base.push({ s: words.seen(), k: 'seen' });
        return { cls: 'stg-group', pic: g.cover, name: g.title, parts: [...base, ...(sum(xs) ? [{ s: sum(xs) }] : [])], acts: [{ id: 'go', icon: words.icon, label: words.go(), word: true, run: () => src!.open(nextOf(cur.get(l.k)?.g?.items ?? xs)) }, more], unfolded, main: toggle };
      }
      // (One reason for all of them is said once, on the work.)
      const whys = new Set(xs.map((x) => (x.why === 'failed' ? x.whyText ?? 'failed' : x.why ?? 'turn'))); const bad = xs.filter((x) => x.why === 'failed' || x.why === 'space').length;
      const why: Part[] = whys.size === 1 && xs[0].why && xs[0].why !== 'turn' ? [whyOf(xs[0])] : bad ? [{ s: `${t('stateFailed')}: ${localDigits(bad)}`, k: 'why' }] : [];
      return { cls: 'stg-group', pic: g.cover, name: g.title, parts: [...why, ...base, ...(sum(xs) ? [{ s: sum(xs) }] : [])], acts: [more], unfolded, grip, main: toggle };
    }
    const x = l.x!; const solo = l.kind === 'solo'; const title = solo ? { name: x.title, tag: x.name, pic: x.cover } : { name: x.name };
    // (A manga with one chapter here, as every one-shot: the row is the work and opens its page, «Read» beside it reads.)
    if (x.stage === 'ready') return { cls: `stg-${l.kind}${x.seen ? ' seen' : ''}`, ...(solo ? { pic: x.cover } : { glyph: x.seen ? 'check' : words.icon }), ...title, parts: kept(x), acts: itemActs(x, solo), main: () => { const at = solo && section === 'manga' && l.g ? src!.page?.(l.g) : undefined; if (at) navigate(at); else src!.open(cur.get(l.k)?.x ?? x); } };
    if (x.stage === 'downloading') return { cls: 'stg-solo stg-live', ...title, parts: live(x), bar: ratio(x), acts: itemActs(x, solo) };
    return { cls: `stg-${l.kind}${x.why === 'failed' || x.why === 'space' ? ' bad' : ''}`, ...title, parts: [whyOf(x), ...(x.bytes ? [{ s: size(x.bytes, x.about) }] : [])], ...(x.done ? { bar: ratio(x) } : {}), acts: itemActs(x, solo), grip };
  };

  /* ---------- the rows: each made once, then changed in place ---------- */
  const nodes = new Map<string, { el: HTMLElement; sig: string; acts: string; pic?: string }>(); const cur = new Map<string, Line>();
  const node = (l: Line): HTMLElement => {
    cur.set(l.k, l); const v = look(l); const sig = JSON.stringify([v.cls, v.name, v.tag, v.parts, v.bar, v.unfolded, v.grip, v.pic]); const acts = v.acts.map((a) => a.id + a.label).join('|') + (v.main ? 1 : 0) + (v.grip ? 1 : 0);
    let n = nodes.get(l.k); if (n && n.sig === sig && n.acts === acts) return n.el;
    if (!n) { n = { el: h('article', { class: 'task-card', 'data-id': l.k }), sig: '', acts: '' }; nodes.set(l.k, n); if (l.x && l.kind !== 'hidden') swipes(n.el, l.k); }
    const el = n.el; const moving = ['swiping', 'swipe-r', 'swipe-l', 'armed', 'lifted'].filter((c) => el.classList.contains(c)); el.className = `task-card stg-row ${v.cls}`; el.classList.add(...moving);
    // (Its parts are built again only when what can be done with it changes; else the words and the bar alone.)
    if (n.acts !== acts || !el.firstChild) {
      const text = h('span', { class: 'task-text' }, h('span', { class: 'task-name', dir: 'auto' }), h('span', { class: 'stg-tag', dir: 'auto', hidden: true }), h('span', { class: 'task-line dots' }), h('span', { class: 'task-bar', hidden: true }, h('i')));
      const lead = l.kind === 'hidden' ? icon('eyeOff') : h('span', { class: 'stg-lead' });
      const main = v.main ? h('button', { type: 'button', class: 'task-main', onclick: () => look(cur.get(l.k) ?? l).main?.() }, lead, text, l.kind === 'group' ? h('span', { class: 'stg-chev', 'aria-hidden': 'true' }, icon('down')) : null) : h('div', { class: 'task-main' }, lead, text);
      const run = (id: string) => (e: Event) => { e.stopPropagation(); look(cur.get(l.k) ?? l).acts.find((a) => a.id === id)?.run(e); };
      const btns = v.acts.map((a) => (a.word ? h('button', { type: 'button', class: 'btn tonal small stg-word', 'data-act': a.id, title: a.label, onclick: run(a.id) }, icon(a.icon), h('span', null, a.label)) : (() => { const b = iconButton(a.icon, a.label, run(a.id)); b.dataset.act = a.id; return b; })()));
      el.replaceChildren(...(v.grip ? [grip(l.k, v.name)] : []), main, ...(btns.length ? [h('span', { class: 'task-actions' }, ...btns)] : [])); n.pic = undefined;
    }
    const q = <T extends HTMLElement = HTMLElement>(s: string): T | null => el.querySelector<T>(s);
    const lead = q('.stg-lead'); if (lead) { const pic = v.glyph ? `i:${v.glyph}` : v.pic ?? ''; if (n.pic !== pic) { n.pic = pic; lead.className = `stg-lead ${v.glyph ? 'glyph' : 'cover'}`; lead.replaceChildren(v.glyph ? icon(v.glyph) : v.pic ? src?.picture?.(v.pic) ?? cover(v.pic) : icon(section === 'manga' ? 'books' : 'film')); } }
    const set = (s: string, text: string): void => { const x = q(s); if (x && x.textContent !== text) x.textContent = text; };
    set('.task-name', v.name); { const tg = q('.stg-tag'); if (tg) { tg.hidden = !v.tag; set('.stg-tag', v.tag ?? ''); } }
    q('.task-line')?.replaceChildren(...v.parts.flatMap((p, i) => [...(i ? [' '] : []), h('span', { class: 'lp' + (p.k ? ` ${p.k}` : '') }, p.s)]));
    { const b = q('.task-bar'); if (b) { b.hidden = v.bar === undefined; (b.firstElementChild as HTMLElement).style.transform = `scaleX(${(v.bar ?? 0).toFixed(4)})`; } }
    if (l.kind === 'group') q('.task-main')?.setAttribute('aria-expanded', String(!!v.unfolded));
    n.sig = sig; n.acts = acts; return el;
  };
  const cover = (u: string): HTMLElement => { const i = h('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement; i.addEventListener('error', () => i.replaceWith(icon(section === 'manga' ? 'books' : 'film')), { once: true }); return i; };
  // (A phone: aside to one side pauses or goes on, to the other deletes — the Downloads page's own ways.)
  const swipes = (el: HTMLElement, k: string): void => swipeable(el, () => { const l = cur.get(k); if (!l?.x) return {}; const a = itemActs(l.x, l.kind === 'solo'); const first = l.x.stage === 'ready' || a[0].id === 'o' ? null : a[0], del = a.find((y) => y.id === 'x'); const w = (y: Act) => ({ label: y.label, icon: y.icon, run: () => y.run(new Event('swipe')) }); return { right: first ? w(first) : null, left: del ? w(del) : null }; }, icon);

  /* ---------- put in order: dragged by its handle, or Alt+↑ ↓ on it ---------- */
  let lines: Line[] = []; let grid: VGridEl<Line> | null = null; let dragging = false;
  const idsOf = (l: Line): string[] => (l.kind === 'group' ? ids(l.g!.items) : l.x ? [l.x.id] : []);
  const grip = (k: string, name: string): HTMLElement => {
    const b = h('button', { type: 'button', class: 'icon-btn stg-grip', 'aria-label': t('stgDrag', { name }), title: t('homeRowMoveHint') }, icon('menu'));
    b.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault(); const l = cur.get(k); if (!l || !src?.move) return;
      // (A chapter one place among those waiting; a whole work past its neighbour.)
      const w = l.kind === 'item' ? shown.map((x) => [x.id]) : lines.filter((x) => x.kind === 'group' || x.kind === 'solo').map(idsOf); const mine = idsOf(l); const i = w.findIndex((x) => x[0] === mine[0]); if (i < 0) return;
      const before = e.key === 'ArrowUp' ? (i > 0 ? w[i - 1][0] : undefined) : i < w.length - 1 ? w[i + 2]?.[0] ?? null : undefined; if (before === undefined) return;
      act(src.move(mine, before)); requestAnimationFrame(() => requestAnimationFrame(() => nodes.get(k)?.el.querySelector<HTMLElement>('.stg-grip')?.focus()));
    });
    b.addEventListener('pointerdown', (e) => lift(e, k)); return b;
  };
  const lift = (e: PointerEvent, k: string): void => {
    const l = cur.get(k); const el = nodes.get(k)?.el; if (e.button !== 0 || !l || !el || !grid || !src?.move) return; e.preventDefault(); (e.currentTarget as HTMLElement).focus({ preventScroll: true });
    const box = el.getBoundingClientRect(); const ghost = el.cloneNode(true) as HTMLElement; ghost.classList.add('stg-ghost'); Object.assign(ghost.style, { width: `${box.width}px`, left: `${box.left}px`, top: `${box.top}px` }); ghost.setAttribute('aria-hidden', 'true');
    const mark = h('span', { class: 'stg-drop', 'aria-hidden': 'true', hidden: true }); root.append(ghost); list.append(mark); el.classList.add('lifted'); dragging = true; try { if (!document.documentElement.classList.contains('pc')) navigator.vibrate?.(12); } catch { /* none */ }
    const sc = scroller(); const y0 = e.clientY; let y = y0; let frame = 0; let to: string | null | undefined; const mine = new Set(idsOf(l));
    const place = (): void => {
      ghost.style.transform = `translateY(${y - y0}px)`; const rows = [...list.querySelectorAll<HTMLElement>('[data-vrow]')].map((r) => ({ i: Number(r.dataset.vrow), b: r.getBoundingClientRect() })).sort((a, b) => a.i - b.i); if (!rows.length) return;
      const hit = rows.find((r) => y < r.b.top + r.b.height / 2); let i = hit ? hit.i : rows[rows.length - 1].i + 1;
      // (A whole work goes between works, never inside one unfolded; nothing goes above what waits for a site.)
      if (l.kind !== 'item') while (i < lines.length && lines[i].kind === 'item') i++; while (i < lines.length && lines[i].kind === 'site') i++;
      const next = lines[i] && lines[i].kind !== 'hidden' ? idsOf(lines[i])[0] : null; to = next !== null && mine.has(next) ? undefined : next;
      const prev = lines[i - 1]; if (prev && l.kind !== 'item' && to !== undefined && (prev.k === k || (prev.x && mine.has(prev.x.id)))) to = undefined;
      const lb = list.getBoundingClientRect(); const row = rows.find((r) => r.i === i) ?? null; const last = rows[rows.length - 1]; mark.hidden = to === undefined; mark.style.top = `${(row ? row.b.top : last.b.bottom) - lb.top - 4}px`;
    };
    const tick = (): void => { frame = requestAnimationFrame(tick); if (sc) { const b = sc.getBoundingClientRect(); const d = y < b.top + 72 ? y - b.top - 72 : y > b.bottom - 72 ? y - b.bottom + 72 : 0; if (d) sc.scrollTop += d / 5; } place(); };
    const mv = (ev: PointerEvent): void => { if (ev.pointerId === e.pointerId) y = ev.clientY; }; const block = (ev: Event): void => { ev.preventDefault(); };
    const end = (ev: PointerEvent | KeyboardEvent): void => {
      if ('pointerId' in ev ? ev.pointerId !== e.pointerId : ev.key !== 'Escape') return; cancelAnimationFrame(frame); for (const [n, f] of evs) window.removeEventListener(n, f as EventListener, true); window.removeEventListener('touchmove', block); ghost.remove(); mark.remove(); el.classList.remove('lifted'); dragging = false;
      if (ev.type === 'pointerup' && to !== undefined) act(src?.move?.([...mine], to)); draw();
    };
    const evs: [string, unknown][] = [['pointermove', mv], ['pointerup', end], ['pointercancel', end], ['keydown', end]]; for (const [n, f] of evs) window.addEventListener(n, f as EventListener, true); window.addEventListener('touchmove', block, { passive: false }); tick();
  };

  /* ---------- drawing ---------- */
  const linesOf = (): Line[] => {
    const out: Line[] = []; const s = tab ?? 'waiting';
    if (s === 'waiting') { const sites = new Map<string, number>(); for (const x of shown) if (x.why === 'site' && x.site) sites.set(x.site, (sites.get(x.site) ?? 0) + 1); for (const [site, n] of sites) out.push({ k: `site:${site}`, kind: 'site', site, n }); }
    if (s === 'downloading') for (const x of shown) out.push({ k: `i:${x.id}`, kind: 'solo', x });
    else for (const g of groupItems(shown, s)) {
      if (g.items.length === 1) { const x = g.items[0]; out.push({ k: `i:${x.id}~${x.file ?? ''}`, kind: 'solo', x, g }); continue; }
      const k = `${s[0]}:${g.key}`; out.push({ k, kind: 'group', g }); if (mem.open.has(k)) for (const x of g.items) out.push({ k: `i:${x.id}~${x.file ?? ''}`, kind: 'item', x, g });
    }
    const n = src?.hidden()[s] ?? 0; if (n) out.push({ k: 'hidden', kind: 'hidden', n }); return out;
  };
  const kinds = new Map<string, Kind>();
  const drawBar = (): void => {
    const s = tab ?? 'waiting'; const say: Node[] = []; const add = (x: string, cls = '') => { if (x) say.push(...(say.length ? [h('span', { class: 'sep' }, ' · ')] : []), h('span', { class: cls || null }, x)); };
    const bytes = shown.reduce((n, x) => n + (x.stage === 'ready' ? x.bytes : Math.max(0, x.bytes - (x.unit === 'bytes' ? x.done : 0))), 0); const speed = shown.reduce((n, x) => n + (x.speed ?? 0), 0);
    if (shown.length) { if (s === 'ready') add(t('stgUsed', { size: formatBytes(bytes) })); else if (s === 'downloading') { if (speed) add(t('perSecond', { n: formatBytes(speed) })); } else add(size(bytes, true)); if (free >= 0) add(t('stgFree', { size: formatBytes(free) }), s === 'waiting' && free < bytes ? 'why' : ''); }
    const btns: Node[] = []; const word = (id: string, ic: string, label: string, run: () => void) => btns.push(h('button', { type: 'button', class: 'btn text small', 'data-act': id, onclick: run }, icon(ic), h('span', null, label)));
    if (s !== 'ready' && shown.length > 1) { const on = shown.filter((x) => !held(x)), offX = shown.filter(canGo); if (on.length) word('all', 'pause', t('pauseAll'), () => act(src!.pause(ids(shown.filter((x) => !held(x)))))); else if (offX.length) word('all', 'play', t('resumeAll'), () => act(src!.resume(ids(offX)))); }
    if (s === 'waiting' && src?.sort && shown.length > 1) { const b = iconButton('sort', t('sortBy'), sortMenu); b.dataset.act = 'sort'; btns.push(b); }
    if (s === 'ready') { const seen = sweepable(shown); if (seen.length > 1) word('sweep', 'trash', words.sweep(localDigits(seen.length)), () => take(seen, countOf(section, seen.length))); }
    if (src?.options) { const b = iconButton('settings', t('stgOptions'), (e) => src!.options!(e)); b.dataset.act = 'options'; btns.push(b); }
    const key = JSON.stringify([s, say.map((x) => x.textContent), btns.map((b) => (b as HTMLElement).dataset.act! + b.textContent)]); if (bar.dataset.key === key) return; bar.dataset.key = key;
    bar.replaceChildren(h('span', { class: 'stg-say' }, ...say), ...btns); bar.hidden = !say.length && !btns.length;
  };
  const EMPTY: Record<DownloadStage, () => string> = { waiting: () => t(section === 'manga' ? 'stgEmptyWaitCh' : 'stgEmptyWaitEp'), downloading: () => t('stgEmptyRun'), ready: () => t(section === 'manga' ? 'stgEmptyReadyCh' : 'stgEmptyReadyEp') };
  const draw = (): void => {
    if (gone || dragging) return; const has = (s: DownloadStage) => all.some((x) => x.stage === s);
    // (Opened for the first time: where something is going on.)
    if (known && !tab) tab = has('downloading') ? 'downloading' : has('waiting') ? 'waiting' : has('ready') ? 'ready' : 'waiting';
    STAGES.forEach((s, i) => { const n = all.reduce((k, x) => k + (x.stage === s ? 1 : 0), 0); const b = tabEls[i], c = b.lastElementChild as HTMLElement, on = s === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on || (!tab && !i) ? 0 : -1; c.hidden = !known || !n; const x = localDigits(n); if (c.textContent !== x) c.textContent = x; });
    if (!known) { bar.hidden = true; return; }
    if (!able) { bar.hidden = true; list.replaceChildren(h('p', { class: 'empty small' }, t('stgNone'))); return; }
    shown = all.filter((x) => x.stage === tab); turn.clear(); { let n = 0; if (tab === 'waiting') for (const x of shown) if (!held(x)) turn.set(x.id, ++n); }
    drawBar(); lines = linesOf(); const keep = new Set(lines.map((l) => l.k)); for (const k of [...cur.keys()]) if (!keep.has(k)) { cur.delete(k); nodes.delete(k); } for (const l of lines) cur.set(l.k, l);
    if (!lines.length) { grid = null; kinds.clear(); if (!list.querySelector('.stg-empty') || list.dataset.stage !== tab) list.replaceChildren(h('div', { class: 'empty small stg-empty' }, icon(tab === 'ready' ? 'check' : 'download'), h('p', null, EMPTY[tab!]()))); list.dataset.stage = tab; return; }
    list.dataset.stage = tab; const order = lines.map((l) => l.k + l.kind).join('\n');
    if (grid?.isConnected && list.dataset.order === order) { for (const [k, n] of nodes) if (n.el.isConnected) node(cur.get(k)!); return; }
    // (A chapter alone in its work becomes one of several, or the other way: its row is another.)
    for (const l of lines) { if (kinds.has(l.k) && kinds.get(l.k) !== l.kind) nodes.delete(l.k); kinds.set(l.k, l.kind); }
    list.dataset.order = order; if (grid?.isConnected) grid.vg!.set(lines); else { grid = vgrid(lines, { cls: 'stg-rows', card: node, overscan: 6, estimate: 76 }); list.replaceChildren(grid); }
  };
  // (At most four paints a second, none while the page is out of sight.)
  let timer = 0; let lastAt = 0; let heavy = false; const paint = (): void => { timer = 0; lastAt = Date.now(); if (document.hidden) return; const t0 = performance.now(); all = src?.items() ?? []; heavy = performance.now() - t0 > 12; draw(); };
  const soon = (): void => { if (!timer) timer = window.setTimeout(paint, Math.max(0, 250 - (Date.now() - lastAt))); }; const now = (): void => { window.clearTimeout(timer); paint(); };
  const vis = (): void => { if (!document.hidden) now(); }; document.addEventListener('visibilitychange', vis); offs.push(() => document.removeEventListener('visibilitychange', vis));
  const readFree = (): void => { void src?.free().then((n) => { if (!gone && n !== free) { free = n; draw(); } }).catch(() => undefined); };

  const load = async (): Promise<void> => {
    list.replaceChildren(h('div', { class: 'stg-wait', 'aria-busy': 'true' }, ...[0, 1, 2, 3].map(() => h('span', { class: 'stg-skel' }))));
    try {
      src = section === 'manga' ? (await import('./stagesManga')).mangaSource() : (await import('./stagesTasks')).taskSource(section); if (gone) { src.stop?.(); return; }
      able = await src.start(); if (gone) return; known = true; all = src.items(); let was = '';
      // (Thousands of them on a slow phone: only the paint looks at them, not every word from the queue as well.)
      offs.push(src.on(() => { if (document.hidden) return; if (heavy) { soon(); return; } const k = src!.items().map((x) => x.id + x.stage + (x.why ?? '')).join(); if (k !== was) { was = k; now(); } else soon(); })); draw(); readFree(); const iv = window.setInterval(readFree, 30000); offs.push(() => window.clearInterval(iv));
    } catch (e) { if (!gone) list.replaceChildren(h('div', { class: 'empty small' }, h('p', null, String((e as Error)?.message ?? e)), h('button', { type: 'button', class: 'btn tonal', onclick: () => void load() }, t('tryAgain')))); }
  };
  draw(); void load();
  return () => { gone = true; window.clearTimeout(timer); for (const f of offs) f(); src?.stop?.(); root.remove(); };
}
