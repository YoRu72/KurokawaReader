// The manga library: its categories, the works as covers or rows, how far each is read, and what can be done with one or
// with many of them. What is on the shelf and in what order is worked out by manga/shelf.ts; here it is drawn. Only the
// rows near the screen are in the page, so thousands of works open and scroll as a few dozen do. A phone and a computer
// each have their own arrangement: the filters are a sheet here and a panel there, many are picked by holding a finger
// or with Ctrl and Shift.
import { formatDate, getLang, t } from '../../i18n';
import { saveText } from '../../native';
import { navigate } from '../../router';
import { onBack } from '../../ui/backstack';
import { fadeEdges, h, icon, iconButton, onLongPress, openSheet, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { vgrid, type VGridEl } from '../../ui/vgrid';
import { infosFor } from '../../manga/adopt';
import type { EngineSource } from '../../manga/engine';
import { markedRead } from '../../manga/jobHabits';
import { mangaJobs, onJobs, startJobs } from '../../manga/jobs';
import { onChoices } from '../../manga/keep';
import { bringNow, forgetBring, onBring } from '../../manga/bringNow';
import { wakeFill } from '../../manga/fill';
import { knownOf, marking, recount, type WorkInfo } from '../../manga/known';
import { categories, libraryPort } from '../../manga/library';
import { isNobody } from '../../manga/people';
import { mayShow, onPolicyChange } from '../../manga/policy';
import { isPrivate, setPrivateWork } from '../../manga/private';
import { anyOne, asTable, badges, filtersNow, filtersOn, noFilter, Picked, shelfPrefs, shelfRows, shelve, type Shelf, type ShelfRow } from '../../manga/shelf';
import { tagName } from '../../manga/tags';
import { onRated } from '../../manga/rating';
import type { LibraryEntry, Work } from '../../manga/types';
import { tellApart } from '../../manga/works';
import { checkByItself, mangaUpdates, sourcesHere } from '../../manga/updateRun';
import { shelfPanel } from './libraryPanel';
import { unchecked } from '../../manga/updates';
import { leftWords } from './leftWords';
import { categoryMenu, chooseCategories, downloadSheet, editCategories, editNote, intervalSheet, reasonOf, resultsSheet, updateSettings } from './librarySheets';
import { button, counted, cover, everyDays, isPc, iso, langName, libraryCss, menu, nChapters, num, nWorks, stateBlock, titleHow, titleOf, type MenuItem } from './libraryUi';
import { nParts, partNth } from './partUi';
import { tagsTop } from './tagsTop';
import { filterCss } from './chosen';
import { bellItem } from './bellSheet';
import { openCovers } from './covers';
import { coverAgain, coverMissing } from './coverView';
import { openPerson } from './person';
import { openReader } from './reader';
import { ageActs } from './veil';
import { newText } from './updateNotice';
import { openWork } from './work';

/* ---------- what is known between two visits ---------- */
let rows: ShelfRow[] | null = null; let told: { of: ShelfRow[] | null; lines: Map<string, string> } = { of: null, lines: new Map() }; let names = new Map<string, EngineSource>(); let last: { tab: string; y: Record<string, number>; q: string; /** The category he searched from, and how far down. */ from?: string; at?: number } = { tab: '', y: {}, q: '' }; let opened: string | undefined; let closedAt = 0; let panelOpen = true; let whose = '';
export const sourceNames = (): ReadonlyMap<string, EngineSource> => names;
/** The names of the extensions here (a library can be looked at without them). */
export async function readSources(): Promise<ReadonlyMap<string, EngineSource>> { try { names = new Map((await sourcesHere()).map((s) => [s.id, s])); } catch { /* the engine is not here: no names */ } return names; }
// (What was drawn, and what the last check found, was with works that may be hidden now.)
onPolicyChange(() => { rows = null; closedAt = Date.now(); });
const ready = (): Map<string, number> => { const m = new Map<string, number>(); for (const j of mangaJobs()) if (j.stage === 'ready') m.set(j.workKey, (m.get(j.workKey) ?? 0) + 1); return m; };
let namedBy = ''; const namesNow = (): string => JSON.stringify([...names].map(([id, s]) => [id, s.name]));
export function rowsOf(entries: readonly LibraryEntry[], infos: ReadonlyMap<string, WorkInfo>): ShelfRow[] {
  const have = ready(); return shelfRows({ entries, infos, cats: categories(), downloaded: (w) => have.get(w) ?? 0, source: (id) => { const s = names.get(id); return s ? { name: s.name } : undefined; }, title: titleHow(), locale: getLang() });
}
/** The key of the page's own part of an address: 'library', 'library/doubles', 'library/move'. */
export function render(host: HTMLElement, at = ''): () => void {
  if (!/(?:^|\/)doubles$/.test(at)) { const p = new LibraryPage(host); return () => p.dispose(); }
  let off: (() => void) | null = null, gone = false; void import('./doubles').then((m) => { if (!gone) off = m.render(host); }); return () => { gone = true; off?.(); };
}
const typing = (): boolean => { const a = document.activeElement as HTMLElement | null; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };

class LibraryPage {
  private root = h('div', { class: 'ml' }); private scroll = h('div', { class: 'ml-scroll', tabindex: '-1' }); private bar = h('div', { class: 'ml-bar' }); private tabs = h('div', { class: 'ml-tabs', role: 'tablist', 'aria-label': t('mlCats') });
  private strip = h('div', { class: 'ml-strips', 'aria-live': 'polite' }); private body = h('div', { class: 'ml-body' }); private side = h('aside', { class: 'ml-side', 'aria-label': t('mlView') }); private acts = h('div', { class: 'ml-acts', role: 'toolbar', hidden: true });
  private field = h('input', { type: 'search', enterkeyhint: 'search', autocomplete: 'off', dir: 'auto' }); private filterBtn!: HTMLButtonElement; private refreshBtn!: HTMLButtonElement; private plain: HTMLElement[] = [];
  private grid: VGridEl<ShelfRow> | null = null; private gridSig = ''; private shelf: Shelf | null = null; private tab = last.tab; private q = last.q; private cur = ''; private news = 0;
  private picked = new Picked(); private unPick: (() => void) | null = null; private offs: (() => void)[] = []; private stopper = new AbortController(); private loads = 0; private wait = 0; private panel: ReturnType<typeof shelfPanel> | null = null; private sheet: { close: () => void } | null = null; private busy = '';

  constructor(private host: HTMLElement) {
    libraryCss(); filterCss(); host.classList.add('ml-host'); host.replaceChildren(this.root); const pc = isPc(); const signal = this.stopper.signal; this.root.classList.toggle('wide', pc);
    const clear = iconButton('close', t('mlClearFind'), () => { this.field.value = ''; this.find(''); this.field.focus(); }); clear.classList.add('ml-x'); this.field.value = this.q; clear.hidden = !this.q;
    const box = h('label', { class: 'mf-field ml-find' }, icon('search'), this.field, clear); // (The letter is drawn first, and letters typed quickly are looked for together: thousands of works sifted at each held the keyboard up.)
    let typing = 0, sifted = 0; const sift = (): void => { if (this.stopper.signal.aborted || this.field.value === this.q) return; this.find(this.field.value); sifted = performance.now(); };
    this.field.addEventListener('input', () => { clear.hidden = !this.field.value; clearTimeout(typing); typing = window.setTimeout(sift, performance.now() - sifted > 120 ? 16 : 120); });
    this.filterBtn = iconButton('filter', t('mlView'), () => this.openPanel()); this.filterBtn.classList.add('ml-filter'); this.refreshBtn = iconButton('refresh', t('mlCheck'), () => void this.check()); const more = iconButton('more', t('more'), (e) => this.moreMenu(e));
    this.plain = pc ? [this.tabs, box, iconButton('shuffle', t('mlRandom'), () => this.random()), this.refreshBtn, this.filterBtn, more] : [box, this.refreshBtn, this.filterBtn, more]; this.bar.append(...this.plain);
    this.scroll.append(this.bar, ...(pc ? [] : [h('div', { class: 'ml-tabbar' }, this.tabs)]), this.strip, this.body); this.root.append(this.scroll, ...(pc ? [this.side] : []), this.acts);
    this.scroll.addEventListener('scroll', () => { last.y[this.tab] = this.scroll.scrollTop; this.root.classList.toggle('moved', this.scroll.scrollTop > 4); }, { passive: true });
    window.addEventListener('kt:returned', () => { if (this.wait && this.root.isConnected) { clearTimeout(this.wait); this.wait = 0; void this.load(); } }, { signal });
    this.onGrid(); if (pc) window.addEventListener('keydown', (e) => this.keys(e), { signal }); this.swipe();
    window.addEventListener('kt-manga-lib', () => this.soon(), { signal }); window.addEventListener('online', () => this.drawStrips(), { signal }); this.offs.push(onBring(() => this.drawStrips()));
    const cols = (): void => { const n = this.columns(); if (this.root.style.getPropertyValue('--ml-cols') !== String(n)) this.draw(); }; const turned = matchMedia('(orientation: landscape)'); turned.addEventListener('change', cols, { signal });
    let have = ''; this.offs.push(onRated((lists) => { if (lists) this.soon(false); }), onChoices(() => this.draw()), onPolicyChange(() => { rows = null; this.picked.clear(); this.sheet?.close(); this.body.replaceChildren(); this.grid = null; this.untidy = true; void this.load(); }), mangaUpdates().on(() => this.drawStrips()), onJobs(() => { const s = JSON.stringify([...ready()]); if (s !== have) { have = s; this.soon(); } }));
    const mine = `${getLang()} ${JSON.stringify(titleHow())}`; if (whose !== mine) { whose = mine; rows = null; }
    if (rows) { this.draw(); this.toPlace(); } else this.bones(); void this.load(true);
  }
  dispose(): void { last.tab = this.tab; last.q = this.q; last.y[this.tab] = this.scroll.scrollTop; this.stopper.abort(); clearTimeout(this.wait); this.unPick?.(); this.sheet?.close(); for (const f of this.offs) f(); this.host.classList.remove('ml-host'); this.host.replaceChildren(); }

  /* ---------- what is on the shelf ---------- */
  /** (Put away under a work's page, or with another tab in front: drawn once things are quiet, or when it is given back —
   *  a work that opens writes to the library again and again, and thousands of rows were made anew each time.) */
  private soon(tidy = true): void { if (tidy) this.untidy = true; clearTimeout(this.wait); this.wait = window.setTimeout(() => { this.wait = 0; void this.load(); }, this.root.isConnected ? 60 : 1500); }
  private untidy = false;
  private async load(first = false): Promise<void> {
    const mine = ++this.loads; const entries = libraryPort.all(); const infos = await infosFor(entries).catch(() => new Map<string, WorkInfo>()); if (mine !== this.loads || this.stopper.signal.aborted) return;
    const had = !!rows; namedBy = namesNow(); rows = rowsOf(entries, infos); this.draw(); if (!had) this.toPlace(); if (!first) { if (this.untidy) { this.untidy = false; void this.tidy(); } return; }
    void mangaUpdates().last().then(() => this.drawStrips(), () => undefined); checkByItself(); void startJobs().catch(() => undefined);
    void readSources().then(() => { if (!this.stopper.signal.aborted && rows && names.size && namesNow() !== namedBy) { namedBy = namesNow(); const by = new Map(rows.map((r) => [r.key, r.info])); rows = rowsOf(libraryPort.all(), by); this.draw(); } }); window.setTimeout(() => void this.tidy(), 700); window.setTimeout(() => { if (!this.stopper.signal.aborted) wakeFill(); }, 2500);
  }
  /** Doubles proven since the last look are joined, and it is said once. */
  private async tidy(): Promise<void> {
    if (this.stopper.signal.aborted || mangaUpdates().running) return; const d = await import('../../manga/doubles'); try { await d.tidyDoubles(); const n = await d.news(); if (n !== this.news) { this.news = n; this.drawStrips(); } } catch { /* the next time */ }
  }
  private prefs(): ReturnType<typeof shelfPrefs.get> { return filtersNow(shelfPrefs.get()); }
  private columns(): number { const p = this.prefs(); return p.layout === 'list' ? 1 : matchMedia('(orientation: landscape)').matches || isPc() ? p.sideways : p.upright; }
  private here(): ShelfRow[] { const s = this.shelf; return s ? (s.tabs.find((x) => x.id === this.tab) ?? s.tabs[0])?.rows ?? [] : []; }
  /** (A search is over all categories; when it ends he is in the one he came from again, where he was.) */
  private find(q: string): void {
    const was = this.q.trim(), now = q.trim(); if (now && !was) { last.from = this.tab; last.at = this.scroll.scrollTop; } this.q = q; if (q) this.scroll.scrollTop = 0; const back = !now && was ? last.from : undefined; if (back !== undefined) { this.tab = back; last.y[back] = last.at ?? 0; delete last.from; }
    this.draw(); if (back !== undefined) this.toPlace();
  }

  private draw(): void {
    if (!rows || this.stopper.signal.aborted) return; const p = this.prefs(), cats = categories(), q = this.q.trim(); const s = (this.shelf = shelve(rows, q ? { ...p, tabs: false } : p, cats, { q })); if (!s.tabs.some((x) => x.id === this.tab)) this.tab = s.tabs[0]?.id ?? '';
    this.field.placeholder = s.all ? t('mlFind', { n: num(s.all) }) : t('mlFindNone'); this.field.setAttribute('aria-label', t('mlFindNone')); const on = filtersOn(p); this.filterBtn.classList.toggle('dot', on > 0); this.filterBtn.setAttribute('aria-label', on ? `${t('mlView')} (${num(on)})` : t('mlView')); if (isPc()) this.filterBtn.setAttribute('aria-pressed', String(panelOpen));
    this.root.classList.toggle('bare', !s.all); this.root.classList.toggle('withside', isPc() && panelOpen && !!s.all); this.drawTabs(s, p.counts, !q && p.tabs); this.picked.keepOnly(s.rows); const list = this.here();
    if (isPc()) { if (!this.panel) { this.panel = shelfPanel({ rows: () => rows ?? [], tab: () => this.tab, shown: () => [this.shelf?.shown ?? 0, this.shelf?.all ?? 0], source: (id) => names.get(id)?.name }); this.side.append(this.panel.el); } if (panelOpen) this.panel.refresh(); } else this.panel?.refresh();
    const n = this.columns(), sig = `${p.layout} ${n}`; this.root.style.setProperty('--ml-cols', String(n));
    if (!list.length) { this.grid = null; this.body.replaceChildren(this.nothing(s, q, on)); }
    else if (this.grid && this.gridSig === sig) this.grid.vg!.set(list, (r) => this.card(r));
    else { this.gridSig = sig; const el = vgrid<ShelfRow>(list, { cls: `ml-grid ${p.layout}${n ? ' set' : ''}`, card: (r) => this.card(r), overscan: 2, estimate: p.layout === 'list' ? 84 : 230 }); this.grid = el; this.body.replaceChildren(el); }
    this.drawPicked(); this.drawStrips();
  }
  private bones(): void { const p = this.prefs(); this.body.replaceChildren(h('div', { class: `ml-grid ${p.layout} ml-bones`, 'aria-hidden': 'true' }, ...Array.from({ length: isPc() ? 24 : 12 }, () => h('div', { class: 'ml-card' }, h('span', { class: 'ml-cover' }), p.layout === 'comfortable' || p.layout === 'list' ? h('span', { class: 'ml-line' }) : null)))); }
  private nothing(s: Shelf, q: string, on: number): HTMLElement {
    if (!s.all) return stateBlock('books', t('mlEmpty'), t('mlEmptyNote'), button(t('mlDiscover'), () => navigate('/manga'), { kind: 'primary', icon: 'search', id: 'discover' }), button(t('mbkInT'), () => navigate('/manga/backup'), { icon: 'import', id: 'backup' }));
    if (q) return stateBlock('search', t('mlNoHit', { q: iso(q) }), null, on ? button(t('clearFilters'), () => this.noFilters(), { id: 'clear' }) : null, button(t('mlDiscover'), () => navigate(`/manga/search?q=${encodeURIComponent(q)}`), { id: 'discover' }));
    if (on && !s.shown) return stateBlock('filter', t('mlNoFit'), null, button(t('clearFilters'), () => this.noFilters(), { kind: 'primary', id: 'clear' }));
    return stateBlock('folder', on ? t('mlNoFitHere') : t('mlCatEmpty'), on ? null : t(isPc() ? 'mlCatEmptyPc' : 'mlCatEmptyNote'), on ? button(t('clearFilters'), () => this.noFilters(), { id: 'clear' }) : null);
  }
  private noFilters(): void { shelfPrefs.edit((p) => ({ ...p, filter: noFilter(), onlyDownloaded: false })); }
  private drawTabs(s: Shelf, counts: boolean, on: boolean): void {
    const show = on && s.tabs.length > 1; this.tabs.hidden = !show && !isPc(); if (!show) { this.tabs.replaceChildren(); return; }
    const sig = JSON.stringify([s.tabs.map((x) => [x.id, x.name, x.rows.length]), counts, this.tab]); if (this.tabs.dataset.sig === sig && this.tabs.childElementCount) return; this.tabs.dataset.sig = sig; const x = this.tabs.scrollLeft;
    this.tabs.replaceChildren(...s.tabs.map((c) => { const b = h('button', { type: 'button', role: 'tab', class: `chip ml-tab${c.id === this.tab ? ' on' : ''}`, 'data-id': c.id || 'none', 'aria-selected': String(c.id === this.tab), onclick: () => this.go(c.id) }, h('span', { dir: 'auto' }, c.name || t('mlNoCat')), counts ? h('small', null, num(c.rows.length)) : null); onLongPress(b, (e) => this.tabMenu(c.id, e)); return b; }));
    this.tabs.scrollLeft = x; fadeEdges(this.tabs);
  }
  private go(id: string): void { if (id === this.tab) { this.scroll.scrollTo({ top: 0, behavior: 'smooth' }); return; } last.y[this.tab] = this.scroll.scrollTop; this.tab = last.tab = id; const y = last.y[id] ?? 0; this.scroll.scrollTop = 0; this.draw(); this.body.classList.remove('ml-in'); void this.body.offsetWidth; this.body.classList.add('ml-in'); this.panel?.refresh(); this.toPlace(y); }
  private toPlace(y = last.y[this.tab] ?? 0): void { if (y > 0) requestAnimationFrame(() => { this.scroll.scrollTop = y; }); }

  /* ---------- a work ---------- */
  /** What a card says under its name: that it is a fan's work, and, where two works have one name, what tells them apart. */
  private apart(r: ShelfRow): string {
    if (told.of !== rows) told = { of: rows, lines: tellApart((rows ?? []).map((x) => x.entry.work), { name: titleOf, say: { format: (f) => tagName(f === 'manga' ? 'type:manga' : f, getLang()), chapters: nChapters } }) };
    const line = told.lines.get(r.key) ?? ''; return [r.entry.work.doujinshi ? tagName('doujinshi', getLang()) : '', /^\d+$/.test(line) ? num(line) : line].filter(Boolean).join(' · ');
  }
  private card(r: ShelfRow): HTMLElement {
    const p = this.prefs(), b = badges(r, p), on = this.picked.keys.has(r.key), list = p.layout === 'list'; const marks = [b.unread ? h('span', { class: 'ml-b unread' }, num(b.unread)) : null, b.downloaded ? h('span', { class: 'ml-b down' }, icon('download'), num(b.downloaded)) : null, b.local ? h('span', { class: 'ml-b' }, icon('folder')) : null, b.lang ? h('span', { class: 'ml-b lang' }, b.lang.split('-')[0].toUpperCase()) : null].filter((x): x is HTMLElement => !!x);
    const apart = this.apart(r), say = [r.title, apart, r.unread ? t('mlLeft', { n: num(r.unread) }) : '', b.downloaded ? t('mlOnDevice', { n: num(b.downloaded) }) : '', b.lang ? langName(b.lang) : ''].filter(Boolean).join(', '); const pic = cover({ key: r.key, work: r.entry.work, title: r.title, ...(r.info.cover ? { own: r.info.cover } : {}) });
    const go = p.resume && r.unread && !this.picking() ? h('button', { type: 'button', class: 'ml-go', 'data-act': 'go', tabindex: '-1', 'aria-label': t('mlGoOn', { t: iso(r.title) }), title: t('mlResume') }, icon('play')) : null; const tick = this.picking() ? h('span', { class: 'ml-tick', 'aria-hidden': 'true' }, icon('check')) : null; const badge = marks.length ? h('span', { class: 'ml-badges', 'aria-hidden': 'true' }, ...marks) : null;
    const open = h('button', { type: 'button', class: 'ml-open', 'aria-label': say, 'aria-pressed': this.picking() ? String(on) : null, tabindex: r.key === this.cur ? '0' : '-1' }, h('span', { class: 'ml-pic' }, pic, list ? null : badge, tick), p.layout === 'covers' ? null : h('span', { class: 'ml-name' }, h('span', { class: 'ml-title', dir: 'auto' }, r.title), apart ? h('small', { class: 'ml-apart', dir: 'auto' }, apart) : null, list ? this.under(r) : null), list ? badge : null);
    return h('div', { class: `ml-card${on ? ' on' : ''}`, 'data-key': r.key, title: p.layout === 'covers' && isPc() ? [r.title, apart].filter(Boolean).join(' · ') : null }, open, go);
  }
  /** Where he is, how many there are, who made it: the name alone is cut when the row is short. */
  private under(r: ShelfRow): HTMLElement { const at = r.entry.last ? /^n:(\d+(?:\.\d+)?)/.exec(r.entry.last.key)?.[1] : undefined; const told = [at ? partNth(at, r.entry.work) ?? t('stgChapter', { n: num(at) }) : '', r.total ? (partNth(1, r.entry.work) ? nParts(r.total) : nChapters(r.total)) : ''].filter(Boolean).join(' · '), by = r.entry.work.authors[0] ?? ''; return h('small', { class: 'ml-under' }, told ? h('span', null, told, by ? ' ·' : null) : null, by ? h('bdi', null, by) : null); }
  private rowAt(e: Event): ShelfRow | undefined { const key = (e.target as Element | null)?.closest?.<HTMLElement>('.ml-card')?.dataset.key; return key ? this.here().find((r) => r.key === key) : undefined; }
  private onGrid(): void {
    this.body.addEventListener('click', (e) => {
      const r = this.rowAt(e); if (!r) return; this.cur = r.key; if ((e.target as Element).closest('[data-act="go"]')) { e.stopPropagation(); void this.resume(r); return; }
      if (e.shiftKey && isPc()) { if (this.picking()) this.picked.through(r.key, this.here()); else this.picked.toggle(r.key); this.drawPicked(true); return; } if (this.picking() || e.ctrlKey || e.metaKey) { this.picked.toggle(r.key); this.drawPicked(true); return; } this.open(r);
    });
    this.body.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });
    if (isPc()) this.body.addEventListener('contextmenu', (e) => { const r = this.rowAt(e); if (!r) return; e.preventDefault(); this.cur = r.key; if (this.picking() && this.picked.keys.has(r.key)) this.manyMenu(e); else this.workMenu(r, e); });
    else onLongPress(this.body, (e) => { const r = this.rowAt(e); if (!r) return; if (this.picking()) this.picked.through(r.key, this.here()); else this.picked.toggle(r.key); this.drawPicked(true); });
  }
  private open(r: ShelfRow): void { opened = r.key; openWork(r.key, r.entry.work); }
  /** Where reading stopped; finished there, or never begun: the next chapter not read. */
  private async resume(r: ShelfRow): Promise<void> {
    const l = r.entry.last; if (l && l.pages > 0 && l.page < l.pages - 1) { openReader({ work: r.key, chapter: l.key, ...(l.releaseId ? { release: l.releaseId } : {}), page: l.page }); return; }
    const known = await knownOf(r.key).catch(() => []); const { marksIn, countable, isRead } = await import('../../manga/known'); const marks = marksIn(r.entry.readKeys); const list = countable(known, r.lang ?? r.info.lang).filter((c) => c.n !== undefined).sort((a, b) => a.n! - b.n!); let from = 0; list.forEach((c, i) => { if (isRead(c, marks)) from = i + 1; });
    const next = list.slice(from).find((c) => !isRead(c, marks)) ?? list.find((c) => !isRead(c, marks)); if (next) openReader({ work: r.key, chapter: next.k }); else this.open(r);
  }
  private random(): void { const l = this.here().length ? this.here() : this.shelf?.rows ?? []; const r = anyOne(l, opened); if (r) this.open(r); }

  /* ---------- menus ---------- */
  private workMenu(r: ShelfRow, at: Event): void {
    const e = r.entry; menu(r.title, [
      { id: 'open', icon: 'books', label: t('stgOpenWork'), run: () => this.open(r) }, r.unread ? { id: 'go', icon: 'play', label: t('mlResume'), run: () => void this.resume(r) } : null,
      { id: 'check', icon: 'refresh', label: t('mlCheckOne'), run: () => void this.check([r.key]) }, { id: 'download', icon: 'download', label: t('mlDownload'), run: () => this.download([e]) },
      r.unread ? { id: 'read', icon: 'check', label: t('mlRead'), run: () => void this.mark([e], true) } : null, r.read || e.readKeys.length ? { id: 'unread', icon: 'undo', label: t('mlUnread'), run: () => void this.mark([e], false) } : null,
      { id: 'pick', icon: 'checks', label: t('mlPick'), run: () => { this.picked.toggle(r.key); this.drawPicked(true); } }, ...this.ownItems(r), { id: 'cats', icon: 'folder', label: t('mlCats'), note: r.catNames.join(', '), run: () => this.toCategories([e]) },
      ...e.work.authors.filter((n) => !isNobody(n)).slice(0, 2).map((name): MenuItem => ({ id: 'by', icon: 'user', label: t('mprBy', { name: iso(name) }), run: () => openPerson({ name, of: r.key }) })),
      { id: 'move', icon: 'swap', label: t('mlMove'), run: () => this.move([r.key]) }, { id: 'gone', icon: 'trash', label: t('mlTakeOut'), danger: true, run: () => this.takeOut([e]) },
    ], at, tagsTop(e.work));
  }
  /** What is set for one work alone. */
  private ownItems(r: ShelfRow): (MenuItem | null)[] {
    const secret = isPrivate(r.entry.work); return [
      { id: 'note', icon: 'note', label: t('noteTitle'), note: r.info.note?.split('\n')[0]?.slice(0, 40), run: () => editNote(r.key, r.title, r.info.note ?? '', () => this.soon()) }, { id: 'bell', ...bellItem(r.entry.work, r.title, r.info, () => this.soon()) }, { id: 'every', icon: 'timer', label: t('mlEvery'), note: r.info.own ? everyDays(r.info.own) : undefined, run: () => intervalSheet(r.key, r.info.own, () => this.soon()) },
      { id: 'cover', icon: 'images', label: t('mlCover'), run: () => openCovers(r.entry.work, { title: r.title }) }, coverMissing(r.entry.work) ? { id: 'coverAgain', icon: 'refresh', label: t('mgCoverAgain'), run: () => void coverAgain(r.entry.work) } : null, { id: 'secret', icon: 'eyeOff', label: t('mlSecret'), on: secret, run: () => { const kept = setPrivateWork(r.entry.work, !secret); if (kept) toast(t(secret ? 'mlSecretOff' : 'mlSecretOn')); else toast(t(secret ? 'mlFull' : 'mrPrivateBrief'), 'error', 5000); } }, ...ageActs(r.entry.work),
    ];
  }
  private tabMenu(id: string, at: Event): void {
    const tab = this.shelf?.tabs.find((x) => x.id === id); if (!tab) return; const entries = tab.rows.map((r) => r.entry);
    categoryMenu({ id, name: tab.name || t('mlNoCat'), n: entries.length, at, check: () => void this.check(tab.rows.map((r) => r.key)), read: () => void this.mark(entries, true), sort: () => { if (this.tab !== id) this.go(id); this.openPanel('sort'); }, pick: () => { if (this.tab !== id) this.go(id); this.picked.all(tab.rows); this.drawPicked(true); } });
  }
  private moreMenu(at: Event): void {
    const some = !!this.shelf?.all; menu(t('mlLibrary'), [
      !isPc() && some ? { id: 'random', icon: 'shuffle', label: t('mlRandom'), run: () => this.random() } : null, { id: 'cats', icon: 'folder', label: t('mlCatsEdit'), run: () => editCategories() }, { id: 'updates', icon: 'refresh', label: t('mlUpdSet'), run: () => updateSettings() },
      some && mangaUpdates().state?.ended ? { id: 'result', icon: 'info', label: t('mlLastCheck'), note: formatDate(mangaUpdates().state!.ended!), run: () => this.results() } : null, some ? { id: 'move', icon: 'swap', label: t('mlMoveMany'), run: () => this.move() } : null,
      some ? { id: 'doubles', icon: 'layers', label: t('mlDoubles'), run: () => navigate('/manga/library/doubles') } : null, some ? { id: 'list', icon: 'note', label: t('exportList'), run: () => void this.save() } : null,
    ], at);
  }
  private openPanel(part?: 'filter' | 'sort' | 'show'): void {
    if (isPc()) { panelOpen = part ? true : !panelOpen; this.draw(); if (part) this.panel?.part(part); return; }
    const p = (this.panel = shelfPanel({ rows: () => rows ?? [], tab: () => this.tab, shown: () => [this.shelf?.shown ?? 0, this.shelf?.all ?? 0], source: (id) => names.get(id)?.name, ...(part ? { part } : {}) })); const sh = openSheet(t('mlView'), t('close'), { onClose: () => { this.panel = null; this.sheet = null; } }); this.sheet = sh; sh.el.classList.add('ml-sheet', 'ml-shown'); sh.body.append(p.el); sh.actions.append(p.foot); p.refresh();
  }
  private async save(): Promise<void> {
    const list = (rows ?? []).filter((r) => mayShow({ ...r.entry.work, mine: true }, 'library')); const table = asTable(list, { title: t('mlColTitle'), authors: t('mlColBy'), type: t('mfType'), status: t('mlStatus'), language: t('mlLang'), read: t('mlColRead'), total: t('mfChapters'), score: t('sortScore'), added: t('mlSort_added'), address: t('mlColAt') });
    try { await saveText(`${t('mlLibrary')} ${new Date().toISOString().slice(0, 10)}.csv`, table, 'text/csv'); toast(t('exportedList', { n: num(list.length) })); } catch { toast(t('mlSaveFail'), 'error', 4000); }
  }

  /* ---------- one or many changed ---------- */
  private title(n: number, one: LibraryEntry | undefined): string { return n === 1 && one ? iso(titleOf(one.work)) : nWorks(n); }
  private async mark(entries: LibraryEntry[], read: boolean): Promise<void> {
    if (this.busy) return; this.busy = 'mark'; try {
      const known = await Promise.all(entries.map((e) => knownOf(e.workKey).catch(() => []))); const langs = new Map(rows?.map((r) => [r.key, r.lang])); const list = entries.map((e, i) => marking(e.workKey, known[i], e.lang ?? langs.get(e.workKey), read)), some = entries.filter((_, i) => !read || (list[i].read as string[]).length); if (!some.length) { toast(t('mlNoKnown'), 'info', 5000); return; }
      const undo = libraryPort.change(list); if (!undo) { this.full(); return; } if (read) entries.forEach((e, i) => markedRead(e.work, list[i].read ?? []));
      // (The counts of thousands of works take a while: what was done is said at once, with its way back.)
      const again = async (): Promise<void> => { for (let i = 0; i < some.length; i += 40) await Promise.all(some.slice(i, i + 40).map((e) => { const now = libraryPort.get(e.workKey); return now && recount(now, now.lang); })); this.soon(); }; this.leave(); offerUndo(t(read ? 'mlWasRead' : 'mlWasUnread', { t: this.title(some.length, some[0]) }), async () => { undo(); await again(); }); await again();
    } finally { this.busy = ''; }
  }
  private takeOut(entries: LibraryEntry[]): void { const undo = libraryPort.change(entries.map((e) => ({ key: e.workKey, gone: true as const }))); if (!undo) { this.full(); return; } this.leave(); offerUndo(t('mlTakenOut', { t: this.title(entries.length, entries[0]) }), () => { undo(); }); }
  private toCategories(entries: LibraryEntry[]): void { chooseCategories(entries, (change) => { const undo = libraryPort.change(change); if (!undo) { this.full(); return; } this.leave(); offerUndo(t('mlFiled', { t: this.title(entries.length, entries[0]) }), () => { undo(); }); }); }
  private download(entries: LibraryEntry[]): void { downloadSheet(entries, () => this.leave()); }
  private move(keys?: string[]): void { this.leave(); void import('./migrate').then((m) => m.openMove(keys)); }
  private full(): void { toast(t('mlFull'), 'error', 5000); }

  /* ---------- many picked ---------- */
  private picking(): boolean { return this.picked.keys.size > 0; }
  private leave(): void { if (this.picking()) { this.picked.clear(); this.drawPicked(true); } }
  private entries(): LibraryEntry[] { return this.picked.of((this.shelf?.rows ?? []).map((r) => r.entry)); }
  /** `cards`: what is on the screen is marked in place, so that the keyboard keeps its place. */
  private drawPicked(cards = false): void {
    const n = this.picked.keys.size, was = this.root.classList.contains('picking'); if (!n && !was) return; this.root.classList.toggle('picking', n > 0); if (cards && was !== n > 0) { const f = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.ml-card')?.dataset.key; this.grid?.vg!.set(this.here(), (r) => this.card(r)); if (f) this.focus(f); }
    for (const c of this.body.querySelectorAll<HTMLElement>('.ml-card[data-key]')) { const on = this.picked.keys.has(c.dataset.key!); c.classList.toggle('on', on); const b = c.querySelector('.ml-open'); if (n) b?.setAttribute('aria-pressed', String(on)); }
    if (!n) { this.unPick?.(); this.unPick = null; this.acts.hidden = true; if (!isPc()) this.bar.replaceChildren(...this.plain); return; } this.unPick ??= onBack(() => { this.leave(); return true; }, 'selection', 'manga-library');
    const list = this.here(), count = h('b', { class: 'ml-count', 'aria-live': 'polite' }, t('mlPicked', { n: num(n) })); const head = [iconButton('close', t('mlPickEnd'), () => this.leave()), count, iconButton('checks', t('mlPickAll'), () => { this.picked.all(list); this.drawPicked(true); }), iconButton('pickOther', t('mlPickOther'), () => { this.picked.opposite(list); this.drawPicked(true); })];
    const act = (id: string, ic: string, label: string, run: (e: MouseEvent) => void, danger = false): HTMLElement => h('button', { type: 'button', class: `ml-act${danger ? ' danger' : ''}`, 'data-id': id, onclick: run }, icon(ic), h('span', null, label));
    const all = [act('read', 'check', t('mlReadShort'), () => void this.mark(this.entries(), true)), act('cats', 'folder', t('mlCats'), () => this.toCategories(this.entries())), act('download', 'download', t('mlDownloadShort'), () => this.download(this.entries())), act('gone', 'trash', t('remove'), () => this.takeOut(this.entries()), true), act('more', 'more', t('more'), (e) => this.manyMenu(e))];
    this.acts.hidden = false; this.acts.setAttribute('aria-label', t('mlPicked', { n: num(n) })); if (isPc()) this.acts.replaceChildren(...head, h('i', { class: 'ml-sep' }), ...all); else { this.bar.replaceChildren(...head); if (this.acts.childElementCount !== all.length) this.acts.replaceChildren(...all); }
  }
  private manyMenu(at: Event): void {
    const es = this.entries(), one = es.length === 1 ? this.shelf?.rows.find((r) => r.key === es[0].workKey) : undefined; menu(this.title(es.length, es[0]), [
      { id: 'read', icon: 'check', label: t('mlRead'), run: () => void this.mark(es, true) }, { id: 'unread', icon: 'undo', label: t('mlUnread'), run: () => void this.mark(es, false) }, { id: 'check', icon: 'refresh', label: t('mlCheckOne'), run: () => { this.leave(); void this.check(es.map((e) => e.workKey)); } },
      { id: 'move', icon: 'swap', label: t('mlMove'), run: () => this.move(es.map((e) => e.workKey)) }, ...(one ? this.ownItems(one) : []),
    ], at);
  }

  /* ---------- new chapters ---------- */
  private async check(only?: string[]): Promise<void> {
    const u = mangaUpdates(); if (u.running) { if (!only) u.stop(); else toast(t('mlChecking', { a: num(u.state?.done ?? 0), b: num(u.state?.total ?? 0) })); return; } if (navigator.onLine === false) { toast(t('mlOffline'), 'error', 4000); return; } closedAt = 0;
    try { const s = await (only || !u.canResume() ? u.start({ by: 'user', ...(only ? { only } : {}) }) : u.resume()); if (only && s && !this.stopper.signal.aborted) toast(s.chapters ? newText(s) : s.troubles.length ? t('mlCheckFail') : t('mlNothingNew'), s.troubles.length && !s.chapters ? 'error' : 'info', 3500); }
    catch (e) { toast(reasonOf((e as { kind?: string }).kind ?? 'source-error'), 'error', 5000); } this.soon();
  }
  private results(): void { resultsSheet({ source: (id) => names.get(id), entry: (k) => libraryPort.get(k) ?? undefined, open: (w: Work) => openWork(w.key, w), again: (id) => void mangaUpdates().retry(id).then(() => this.soon(), () => undefined) }); }
  private drawStrips(): void {
    if (this.stopper.signal.aborted) return; const u = mangaUpdates(), s = u.state, out: HTMLElement[] = []; this.refreshBtn.classList.toggle('spin', u.running); this.refreshBtn.setAttribute('aria-label', t(u.running ? 'mlStop' : 'mlCheck')); this.refreshBtn.title = t(u.running ? 'mlStop' : 'mlCheck'); this.refreshBtn.replaceChildren(icon(u.running ? 'close' : 'refresh'));
    const close = (run: () => void): HTMLElement => { const b = iconButton('close', t('close'), run); b.classList.add('ml-x'); return b; };
    if (u.running && s) out.push(h('div', { class: 'ml-strip', 'data-id': 'run' }, h('span', { class: 'grow' }, s.total ? t('mlChecking', { a: num(s.done), b: num(s.total) }) : s.lists?.[1] ? t('mgdLooking', { n: num(s.lists[0]), m: num(s.lists[1]) }) : t('checking'), s.chapters ? h('small', null, newText(s)) : null), button(t('mlStop'), () => u.stop(), { kind: 'text', small: true, id: 'stop' }), h('i', { class: 'ml-prog', role: 'progressbar', 'aria-valuenow': String(s.total ? s.done : s.lists?.[0] ?? 0), 'aria-valuemax': String(s.total || (s.lists?.[1] ?? 0)), style: { '--p': String(s.total ? s.done / s.total : s.lists?.[1] ? s.lists[0] / s.lists[1] : 0) } })));
    else if (s && s.at > closedAt && s.by === 'user' && Date.now() - (s.ended ?? s.at) < 6 * 36e5) {
      const left = unchecked(s, (k) => !!libraryPort.get(k)), bad = left.n; const text = s.stopped === 'store' ? t('mlFull') : !s.ended ? t(s.stopped === 'offline' ? 'mlHaltOffline' : 'mlHalted', { a: num(s.done), b: num(s.total) }) : s.chapters ? newText(s) : t('mlNothingNew'), kept = s.ended && !s.chapters ? leftWords(s, (k) => !!libraryPort.get(k)) : '';
      const hide = (): void => { closedAt = s.at; this.drawStrips(); }; out.push(h('div', { class: 'ml-strip', 'data-id': 'result' }, h('span', { class: 'grow' }, text, bad ? h('small', null, `${t('mgdUnchecked', { n: nWorks(bad) })}${left.why ? ` · ${reasonOf(left.why)}` : ''}`) : null, kept ? h('small', null, kept) : null), !s.ended ? button(t('mlGoOnCheck'), () => void this.check(), { kind: 'text', small: true, id: 'resume' }) : s.chapters || bad || kept ? button(t('mlSee'), () => this.results(), { kind: 'text', small: true, id: 'see' }) : null, close(hide)));
    }
    const b = bringNow(); if (b) { const how = { a: num(b.a), b: num(b.b) }; out.push(h('div', { class: 'ml-strip', 'data-id': 'bring' }, h('span', { class: 'grow' }, t(b.cut ? 'mbkHalted' : 'mbkGoing', how)), b.cut ? button(t('mlGoOnCheck'), () => void import('./bringing').then((m) => m.goOn(b.id)).then((x) => { if (!x) toast(t('mbkCut'), 'error', 5000); this.drawStrips(); }), { kind: 'text', small: true, id: 'resume' }) : button(t('mlSee'), () => navigate('/manga/backup'), { kind: 'text', small: true, id: 'see' }), b.cut ? close(() => { forgetBring(); this.drawStrips(); }) : null, b.cut ? null : h('i', { class: 'ml-prog', role: 'progressbar', 'aria-valuenow': String(b.a), 'aria-valuemax': String(b.b), style: { '--p': String(b.b ? b.a / b.b : 0) } }))); }
    if (this.news && !(b && !b.cut)) out.push(h('div', { class: 'ml-strip', 'data-id': 'doubles' }, icon('layers'), h('span', { class: 'grow' }, counted(this.news, 'mlJoined1', 'mlJoinedN')), button(t('mlSee'), () => { this.seen(); navigate('/manga/library/doubles'); }, { kind: 'text', small: true, id: 'see' }), close(() => { this.seen(); this.drawStrips(); })));
    const sig = out.map((x) => x.textContent).join('|'); if (this.strip.dataset.sig === sig && this.strip.childElementCount === out.length) return; const held = (document.activeElement as HTMLElement | null)?.closest('.ml-strip')?.getAttribute('data-id'); this.strip.dataset.sig = sig; this.strip.replaceChildren(...out); if (held) this.strip.querySelector<HTMLElement>(`[data-id="${held}"] button`)?.focus();
  }
  private seen(): void { this.news = 0; void import('../../manga/doubles').then((d) => d.newsSeen()); }

  /* ---------- fingers and keys ---------- */
  /** Swiped sideways over the covers: the next category. */
  private swipe(): void {
    if (isPc()) return; let x = 0, y = 0, at = 0; const signal = this.stopper.signal; this.body.setAttribute('data-no-page-swipe', '');
    this.body.addEventListener('touchstart', (e) => { at = e.touches.length === 1 ? Date.now() : 0; x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true, signal });
    this.body.addEventListener('touchend', (e) => { if (!at || Date.now() - at > 700 || this.q) return; const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y; if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return; const l = this.shelf?.tabs ?? [], i = l.findIndex((c) => c.id === this.tab), to = l[i + (dx < 0 === (document.documentElement.dir !== 'rtl') ? 1 : -1)]; if (to) this.go(to.id); }, { passive: true, signal });
  }
  private focus(key: string): void { this.cur = key; for (const b of this.body.querySelectorAll<HTMLElement>('.ml-open')) b.tabIndex = -1; const b = this.body.querySelector<HTMLElement>(`.ml-card[data-key="${CSS.escape(key)}"] .ml-open`); if (b) { b.tabIndex = 0; b.focus({ preventScroll: true }); b.closest('.ml-card')?.scrollIntoView({ block: 'nearest' }); } }
  private keys(e: KeyboardEvent): void {
    if (e.defaultPrevented || document.querySelector('.sheet') || !this.root.isConnected || !this.root.offsetParent) return; const ctrl = e.ctrlKey || e.metaKey;
    if ((ctrl && e.key.toLowerCase() === 'f') || (e.key === '/' && !typing())) { e.preventDefault(); this.field.focus(); this.field.select(); return; }
    if (e.key === 'Escape') { if (this.picking()) { e.preventDefault(); this.leave(); } else if (document.activeElement === this.field && this.q) { e.preventDefault(); this.field.value = ''; this.field.dispatchEvent(new Event('input')); } return; }
    if (typing() && !(document.activeElement === this.field && e.key === 'ArrowDown')) return; const list = this.here(); if (!list.length) return;
    if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); this.picked.all(list); this.drawPicked(true); return; } if (e.key === 'Delete' && this.picking()) { e.preventDefault(); this.takeOut(this.entries()); return; }
    const inTabs = (document.activeElement as HTMLElement | null)?.closest('.ml-tabs, .ml-side, .ml-bar, .ml-strips'); if (inTabs && !(document.activeElement === this.field)) { if (inTabs === this.tabs && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { const l = this.shelf?.tabs ?? [], i = l.findIndex((c) => c.id === this.tab), to = l[i + ((e.key === 'ArrowRight') === (document.documentElement.dir !== 'rtl') ? 1 : -1)]; if (to) { e.preventDefault(); this.go(to.id); this.tabs.querySelector<HTMLElement>('.on')?.focus(); } } return; }
    const i = list.findIndex((r) => r.key === this.cur), r = list[i]; if (e.key === ' ' && r && !ctrl) { e.preventDefault(); if (e.shiftKey && this.picking()) this.picked.through(r.key, list); else this.picked.toggle(r.key); this.drawPicked(true); return; }
    const wide = this.body.querySelector('.vgrid-row')?.childElementCount ?? 1, rtl = document.documentElement.dir === 'rtl'; const step = e.key === 'ArrowDown' ? wide : e.key === 'ArrowUp' ? -wide : e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const to = e.key === 'Home' ? 0 : list.length - 1; this.scroll.scrollTop = to ? this.scroll.scrollHeight : 0; requestAnimationFrame(() => requestAnimationFrame(() => this.focus(list[to].key))); return; } if (!step || ctrl || e.altKey) return; e.preventDefault();
    // (From the search field the arrow goes into the shelf at its first work, not on from the one last clicked.)
    const shown = this.body.querySelector<HTMLElement>('.ml-card[data-key]')?.dataset.key; const to = i < 0 || document.activeElement === this.field || !this.body.querySelector(`.ml-card[data-key="${CSS.escape(this.cur)}"]`) ? list.findIndex((x) => x.key === shown) : Math.max(0, Math.min(list.length - 1, i + step)); if (e.shiftKey && r) { if (!this.picking()) this.picked.toggle(r.key); this.picked.through(list[to].key, list); this.drawPicked(true); } this.focus(list[to].key);
  }
}
