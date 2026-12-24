// The page of one manga, reached from everywhere by openWork(key): what it is (workLoad.ts), what can be read of it and
// where (chapterFeed.ts asks every extension; workRows.ts puts it in rows), and what the reader does with it. The page
// scrolls as one; its list of chapters keeps only the rows on the screen (rowList.ts). What comes in later never moves
// what is being looked at, and nothing changes under a finger.
import { formatDate, formatDateShort, getLang, t } from '../../i18n';
import { linked } from '../../anilist';
import { openExternal } from '../../native';
import { back, lastMove, navigate } from '../../router';
import { clampable, fadeEdges, h, icon, iconButton, onLongPress, patchKids, toast } from '../../ui/dom';
import { pushLayer } from '../../ui/backstack';
import { ownTaps } from '../../ui/secondTap';
import { swipeable } from '../../ui/swipe';
import { offerUndo } from '../../ui/undo';
import { copyText } from '../cardActions';
import { entryNow, entrySeen, pendingManga, type AlMangaEntry } from '../../manga/alManga';
import { phoneTooOld } from '../../manga/phoneAge';
import { engineNow, feedFor, type ChapterFeed, type Feed, type FeedSource } from '../../manga/chapterFeed';
import type { ChapterTable } from '../../manga/chapters';
import { coverFor, coversOf, volumesIn, type Cover } from '../../manga/covers';
import { wasAt } from '../../manga/chapterAddress';
import { allSaid, KeptIn } from '../../manga/lastPlaces';
import { moving, whenStill } from '../../manga/hands';
import { markedRead } from '../../manga/jobHabits';
import { addJobs, habitOf, jobFor, jobsOf, onJobs, planOf, startJobs, type MangaJob } from '../../manga/jobs';
import { editInfo, infoOf, toggleMark, type WorkInfo } from '../../manga/known';
import { langMatch, langTag } from '../../manga/lang';
import { likeAddress, likeThis } from '../../manga/likeThis';
import { addEntries, addToLibrary, categories, choicesFor, choose, libraryEntry, linkWorks, mangaLibrary, marksFor, placeOf, preferGroup, refreshWork, removeFromLibrary, splitWorks, takeTies, unlinkWorks } from '../../manga/library';
import { mdOutline } from '../../manga/mangadex';
import { adultOn, alwaysOut, isAdult, mayShow, onPolicyChange, wordsShown } from '../../manga/policy';
import { mangaPrefs, readingLangs } from '../../manga/prefs';
import { onRated } from '../../manga/rating';
import type { ReadMarks } from '../../manga/readMarks';
import { groupKey } from '../../manga/releases';
import { markChapters } from '../../manga/sync';
import { give } from '../../manga/readTable';
import { pickSynopsis, synopsisLangs } from '../../manga/synopsis';
import { loadAliases, wordOf } from '../../manga/tagFind';
import { tagById, tagName } from '../../manga/tags';
import { typeOfLang } from '../../manga/kinds';
import { shownTitle } from '../../manga/titles';
import type { ChapterKey, ChapterRow, EditionId, Lang, SourceRef, Work, WorkFacts } from '../../manga/types';
import { unwish, watched, wishFor } from '../../manga/updates';
import { handOver, loadWork } from '../../manga/workLoad';
import { kindOf, moreLike, relatedOf, tiesKnown, type Related, type Tie } from '../../manga/workMore';
import { between, findNumber, groupsOf, isSingle, langSpans, listItems, mirrorsOf, onward, ranked, smartPick, strays, uploadsIn, uploadsOf, withoutGroups, type Item, type LangSpan, type Mirrors, type Onward, type Spot, type Taste, type Upload } from '../../manga/workRows';
import { editSets, plainView, preferSource, sawRead, setDefaultView, setsOf, useSource, viewOf, type ListView } from '../../manga/workStore';
import { askSign } from './askSign';
import { openCovers } from './covers';
import { coverAgain, coverMissing, coverRenew } from './coverView';
import { nameAddress, personLink } from './person';
import { openReader } from './reader';
import { openReleases, ReleasePanel, sidePanel, type PanelDo, type PanelNow } from './releaseSheet';
import { RowList } from './rowList';
import { openSite, passSite } from './sitePage';
import { tagChip } from '../tagTap';
import { mangaWords } from './tagRoad';
import { ageActs, veil } from './veil';
import { spanDays, volumeDay } from './volumeDay';
import { bellName, bellOn, bellSaid, bellSheet } from './bellSheet';
import { everySheet, extensionSheet, goSheet, groupsSheet, librarySheet, menu, statusName, viewSheet } from './workSheets';
import { partYears } from '../../manga/partPlace';
import { partsIn, withoutParts } from '../../manga/parts';
import { nParts, packOf, PartHeights, partHead, partName, partsHere, partSub, tile } from './partUi';
import { art, bdiLang, faces, isPc, iso, nChapters, nExts, nLangs, nPages, nReleases, num, openBook, spanText, stateBlock, styles, type Key, workArt } from './workUi';
import type { MangaAdd } from '../stagesAddManga';

/** (The adding sheet, loaded when it is opened.) */
const openAdd = (o: MangaAdd): void => void import('../stagesAddManga').then((m) => m.openAdd({ title: shownTitle(o.work, { lang: getLang(), prefer: PREFER[mangaPrefs().titles], origin: o.work.origin }), ...o }));

/** A page of an extension's site for the browser: what an extension gives is only opened when it is a web address. */
const webAddress = (url: string | undefined, home: string): string => { for (const x of [url, home]) try { const u = new URL(x || '/', home); if (/^https?:$/.test(u.protocol)) return u.href; } catch { /* its first page */ } return ''; };
const address = (key: string): string => `/manga/work/${encodeURIComponent(key)}`;
/** The page of a work. What is known of it already may come along: it is there at once. */
export function openWork(key: string, w?: Work): void { if (w) handOver(w); navigate(address(w?.key ?? key)); }
export function render(host: HTMLElement, at = ''): () => void { styles(); let key = at.split('?')[0].replace(/^work\//, ''); try { key = decodeURIComponent(key); } catch { /* as it is */ } const p = new WorkPage(host, key); return () => p.dispose(); }

const EMPTY: ChapterTable = { rows: [], volumes: [], resets: false }; const ALL = '*';
/** Where a page was left, for coming back to it from the reader. */
const left = new Map<string, { y: number; tab: 'list' | 'rel' }>();
const TIE: Record<Tie, Key> = { pilot: 'mwPilot', series: 'mwSeries', prequel: 'relPrequel', sequel: 'relSequel', parent: 'relParent', side: 'relSide', spinoff: 'relSpinoff', alternative: 'relAlternative', summary: 'relSummary', edition: 'mwEdOther', other: 'relOther' };
const EDITION: Record<EditionId, Key> = { main: 'mwEdMain', colour: 'mwEdOfficial', 'fan-colour': 'mwEdFan', other: 'mwEdOther' };
const typing = (): boolean => { const a = document.activeElement as HTMLElement | null; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };

class WorkPage {
  private bar: HTMLElement; private barTitle = h('span'); private body = h('div', { class: 'body mw-body' }); private page = h('div', { class: 'mw-page' }); private backdrop = h('div', { class: 'mw-backdrop', 'aria-hidden': 'true' });
  private cover = h('button', { type: 'button', class: 'mw-cover' }); private id = h('div', { class: 'mw-id' }); private go = h('div', { class: 'mw-go-row' }); private acts = h('div', { class: 'mw-acts' });
  private text = h('section', { class: 'mw-text' }); private coverRow = h('section', { class: 'mw-covers' }); private langRow = h('section', { class: 'mw-langs' }); private tie = h('div', { class: 'mw-tie' });
  private head = h('header', { class: 'mw-head' }); private under = h('div', { class: 'mw-under' }); private main = h('div', { class: 'mw-main-list' }); private rel = h('section', { class: 'mw-rel' }); private split = h('div', { class: 'mw-split' });
  private list: RowList<Item>; private one: ReleasePanel;
  private stopper = new AbortController(); private offs: (() => void)[] = []; private feedOf: ChapterFeed | null = null;
  private work: Work | null = null; private facts: WorkFacts[] = []; /** His entry on AniList; null: none; undefined: not known, which is never taken for none. */ private entry: AlMangaEntry | null | undefined; private info: WorkInfo = {}; private feed: Feed | null = null; private engineError = false; private gone = false;
  /** The chapters as the page shows them: without the groups left out. */
  private table: ChapterTable = EMPTY; private spans: LangSpan[] = []; private mirrors: Mirrors = new Map(); private off: ReadonlySet<ChapterKey> = new Set(); private from: ChapterTable | null = null;
  private marks: ReadMarks | null = null; private marked: ReadonlySet<ChapterKey> = new Set(); private place: ReturnType<typeof placeOf> = null; private view: ListView = plainView(); private items: Item[] = []; private onward: Onward | null = null; private single = false;
  private tab: 'list' | 'rel' = 'list'; private picked = new Set<ChapterKey>(); private anchor: ChapterKey | null = null; private unPick: (() => void) | null = null;
  private sheet: { panel: ReleasePanel; close: () => void } | null = null; private side: ReturnType<typeof sidePanel> | null = null; private exts: ReturnType<typeof extensionSheet> | null = null;
  /** It is shown as it is kept: nobody was asked. */ private still = false; private coverList: Cover[] | null = null; private told = false; private related: Related[] | null = null; private more: Work[] | null = null; private relAsked: string | null = null; private restored = false;
  private touch = 0; private held: Feed | null = null; private jobsBy = new Map<ChapterKey, MangaJob>(); private jobRaf = 0; private spansBy = new Map<string, LangSpan[]>();

  constructor(private host: HTMLElement, private key: string) {
    host.classList.add('view', 'mw-view'); const find = h('form', { class: 'mw-find', role: 'search', onsubmit: (e: Event) => { e.preventDefault(); const q = (find.firstElementChild!.nextElementSibling as HTMLInputElement).value.trim(); navigate(`/manga/search${q ? `?q=${encodeURIComponent(q)}` : ''}`); } }, icon('search'), h('input', { type: 'search', placeholder: t('mwSearch'), 'aria-label': t('mwSearch'), enterkeyhint: 'search' }));
    this.bar = h('header', { class: 'topbar mw-bar' }); this.plainBar = [iconButton('back', t('back'), () => back('/manga')), h('div', { class: 'title' }, this.barTitle), ...(isPc() ? [find] : []), ...(isPc() ? [] : [h('div', { class: 'topbar-actions' }, iconButton('search', t('mwSearch'), () => navigate('/manga/search')))])]; this.bar.append(...this.plainBar);
    this.page.append(h('div', { class: 'mw-left' }, this.cover, this.go, this.acts, this.coverRow), h('div', { class: 'mw-right' }, this.id, this.text, this.tie, this.langRow, h('div', { class: 'mw-chapters' }, this.head, this.under, this.split))); this.split.append(this.main, this.rel);
    this.body.append(this.backdrop, this.page); host.append(this.bar, this.body); this.body.tabIndex = -1; ownTaps(this.body);
    this.list = new RowList<Item>({ scroller: this.body, label: t('mwListTitle'), key: (x) => x.key, height: (x) => (x.kind === 'row' ? (x.row.piece ? this.tall.of(x.row, isPc() ? 58 : 66) : isPc() ? 58 : 66) : x.kind === 'volume' ? 44 : 46), sig: (x) => this.sig(x), draw: (x) => this.draw(x), stop: (x) => x.kind === 'row' }); this.list.inset = () => this.bar.offsetHeight + this.head.offsetHeight;
    this.one = new ReleasePanel(this.panelDo(), true); this.cover.addEventListener('click', () => this.work && openCovers(this.work, { title: this.title(), feed: () => this.feedOf?.now() ?? null }));
    // (What answers while a finger is down waits until it is let go.)
    let timer = 0; const hold = (ms: number): void => { this.touch = performance.now() + ms; clearTimeout(timer); timer = window.setTimeout(() => this.release(), ms + 10); }, up = (): void => hold(350);
    this.body.addEventListener('pointerdown', () => { clearTimeout(timer); this.touch = Infinity; }); for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, up, { signal: this.stopper.signal, capture: true }); this.body.addEventListener('touchend', up, { passive: true });
    // (A phone says «cancelled» as soon as the finger scrolls: while it does, and while the page runs on, it still counts.)
    this.body.addEventListener('scroll', () => { if (this.touch !== Infinity && this.touch > performance.now()) hold(250); }, { passive: true });
    const solid = (): void => { const on = this.body.scrollTop > (isPc() ? 90 : 150); this.bar.classList.toggle('solid', on); this.head.classList.toggle('stuck', on && this.head.getBoundingClientRect().top <= this.bar.getBoundingClientRect().bottom + 1); }; this.body.addEventListener('scroll', solid, { passive: true });
    window.addEventListener('keydown', (e) => this.keys(e), { signal: this.stopper.signal }); window.addEventListener('kt-manga-lib', () => this.library(), { signal: this.stopper.signal });
    window.addEventListener('kt-al-account', () => { this.entry = undefined; void this.askEntry(); }, { signal: this.stopper.signal }); window.addEventListener('kt-manga-al', (e) => { const id = this.work?.ids.al, d = (e as CustomEvent<{ sent?: number; refused?: number } | undefined>).detail; if (!id || (d?.sent !== id && d?.refused !== id)) return; if (d.refused === id) toast(t('mwEntryFail'), 'error', 5000); void this.askEntry(d.refused === id ? 0 : undefined); }, { signal: this.stopper.signal });
    const may = (): void => { if (this.work && !this.gone && !this.allowed(this.work)) this.nothing(); }; this.offs.push(onPolicyChange(() => { if (this.gone) { this.gone = false; this.host.classList.remove('mw-nothing', 'mw-known'); this.waiting(); void this.load(); return; } if (!this.work) return; if (!this.allowed(this.work)) { this.nothing(); return; } if (this.relAsked !== null) { this.relAsked = null; this.related = this.more = null; this.tie.replaceChildren(); this.ties(); } this.text.dataset.sig = ''; this.list.steady(() => { this.drawId(); this.drawText(); }); this.feedOf?.use(); this.chapters(); }), onRated(() => { may(); if (this.work && !this.gone) this.drawId(); }), onJobs(() => { if (!this.jobRaf) this.jobRaf = requestAnimationFrame(() => { this.jobRaf = 0; this.readJobs(); if (this.work && this.from && this.listNow() !== this.from) this.chapters(); else this.list.paint(); }); }));
    // (Left column of a wide window: stays in sight as long as it fits, else scrolls until its end is.)
    const stick = this.page.querySelector<HTMLElement>('.mw-left')!; if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => { const room = this.body.clientHeight - stick.offsetHeight - 24; stick.style.setProperty('--stick', `${Math.min(this.bar.offsetHeight + 8, room)}px`); }); ro.observe(stick); ro.observe(this.body); this.offs.push(() => ro.disconnect()); }
    void startJobs().catch(() => undefined); this.waiting(); void this.load();
  }
  private plainBar: HTMLElement[];
  dispose(): void { left.set(this.work?.key ?? this.key, { y: this.body.scrollTop, tab: this.tab }); this.stopper.abort(); if (this.gone) this.feedOf?.stop(); else this.feedOf?.leaveOn(); this.unPick?.(); this.sheet?.close(); this.exts?.close(); for (const f of this.offs) f(); this.list.dispose(); this.host.replaceChildren(); this.host.classList.remove('mw-view'); }

  /* ---------- what it is ---------- */
  private title(): string { const w = this.work; return w ? shownTitle(w, { lang: getLang(), prefer: PREFER[mangaPrefs().titles], origin: w.origin }) : ''; }
  /** (Whoever opened its page asked for it: what is only left out of lists is not left out here.) */
  private allowed(w: Work): boolean { return mayShow({ ...w, mine: true }, 'library'); }
  private async load(fresh = false): Promise<void> {
    await loadAliases().catch(() => undefined); const signal = this.stopper.signal; if (signal.aborted) return; if (!mayShow({ key: this.key }, 'library')) { this.nothing(); return; }
    try { await loadWork(this.key, (l) => { this.still = !!l.still; if (!this.gone) this.know(l.work, l.facts, l.entry); }, { signal, fresh, more: true }); } catch { if (!signal.aborted && !this.work) { this.state(stateBlock('alert', t('mwFail'), t('mwFailNote'), h('button', { type: 'button', class: 'btn primary', onclick: () => { this.host.classList.remove('mw-nothing'); this.waiting(); void this.load(); } }, icon('refresh'), t('retry')))); } return; }
    if (!signal.aborted && this.work && !this.gone) { this.host.classList.add('mw-known'); if (!this.still && libraryEntry(this.work)) refreshWork(this.work); if (fresh && !this.still) void coverRenew(this.work, signal); this.drawText(); this.coversShut(); void this.outline(); void this.askEntry(); window.setTimeout(() => (this.still && this.tab !== 'rel' && !this.single ? void this.tieCard() : this.ties()), 600); }
  }
  /** His entry is AniList's, and never kept with the work: the page stands already, and it is asked for behind it. (What was
   *  read of it less than `within` ms ago, by whichever screen, is taken as it is.) */
  private async askEntry(within = 6e5): Promise<void> {
    const id = this.work?.ids.al, signal = this.stopper.signal; if (!id || !linked() || this.gone) { if (this.work) this.drawActs(); return; }
    const e = entrySeen(id, within) ?? (entrySeen(id, 6e4) === null ? null : await entryNow(id, { signal }).catch(() => undefined)); if (signal.aborted || this.gone || this.work?.ids.al !== id) return; if (e !== undefined) this.entry = e; this.drawActs();
  }
  private know(w: Work, facts: WorkFacts[], entry?: AlMangaEntry | null): void {
    if (!this.allowed(w)) { this.nothing(); return; } const first = !this.work; this.work = w; this.facts = facts; if (entry !== undefined) this.entry = entry;
    if (first) { this.host.classList.remove('mw-wait'); this.view = viewOf(w); void infoOf(w.key).then((i) => { if (!this.work) return; this.info = i; this.marked = new Set(i.marks ?? []); this.library(); }); void watched().then((m) => { if (!this.work) return; this.told = !!m.get(w.key)?.wishes.length; this.drawActs(); if (!this.items.length) this.chapters(); }); this.readJobs(); }
    this.list.steady(() => { this.drawId(); this.drawText(); this.drawActs(); }); if (first) this.ask(); else this.feedOf?.learn(facts, w); this.library();
  }
  private state(block: HTMLElement): void { this.host.classList.remove('mw-wait'); this.host.classList.add('mw-nothing'); this.id.replaceChildren(block); for (const x of [this.text, this.go, this.acts, this.coverRow, this.langRow, this.head, this.under, this.main, this.rel, this.tie, this.cover, this.backdrop]) { x.replaceChildren(); for (const k of ['sig', 'src', 'is', 'b']) delete x.dataset[k]; } this.barTitle.textContent = ''; }
  /** It may not be shown: nothing of it stays, and what still answers finds no work to draw. */
  private nothing(): void {
    this.gone = true; this.feedOf?.stop(); this.feedOf = null; this.sheet?.close(); this.exts?.close(); this.closeSide(); this.pickNone(); clearTimeout(this.later); this.later = 0;
    this.work = this.feed = this.held = this.from = this.coverList = this.related = this.more = this.onward = null; this.table = EMPTY; this.items = []; this.entry = undefined; this.info = {}; this.relAsked = null; this.told = this.single = false; this.state(stateBlock('search', t('mwGone'), null, h('button', { type: 'button', class: 'btn tonal', onclick: () => back('/manga') }, t('back'))));
  }
  private waiting(): void {
    this.host.classList.add('mw-wait'); const bone = (cls: string): HTMLElement => h('i', { class: `mw-bone ${cls}` });
    this.cover.replaceChildren(bone('fill')); this.id.replaceChildren(bone('w70 tall'), bone('w40'), bone('w50')); this.text.replaceChildren(bone(''), bone(''), bone('w70')); this.go.replaceChildren(bone('pill')); this.acts.replaceChildren(...Array.from({ length: 5 }, () => bone('act'))); this.main.replaceChildren(...Array.from({ length: 5 }, () => bone('row')));
  }

  private drawId(): void {
    const w = this.work!, title = this.title(); this.barTitle.replaceChildren(h('bdi', null, title)); this.cover.setAttribute('aria-label', `${t('mwCovers')}: ${title}`); for (const x of [this.backdrop, this.coverRow]) veil(x, w);
    const pic = `${w.key} ${w.cover ?? ''}`, back = (): HTMLElement => (w.banner ? art(w.banner, 'fill') : workArt(w, 'fill soft'));
    if (this.cover.dataset.src !== pic) { this.cover.dataset.src = pic; this.cover.replaceChildren(workArt(w, 'fill', true)); this.backdrop.replaceChildren(back()); this.backdrop.dataset.b = w.banner ?? ''; } else if ((w.banner ?? '') !== this.backdrop.dataset.b) { this.backdrop.dataset.b = w.banner ?? ''; this.backdrop.replaceChildren(back()); }
    const lang = getLang(), from = typeOfLang(w.origin), kinds = mangaWords({ ...w, genres: [], tags: [] }); if (!from && !kinds.length) kinds.unshift({ s: 'manga', name: tagName('type:manga', lang), id: 'type:manga' });
    const facts: (string | HTMLElement)[] = [...kinds.map((x) => tagChip(x, 'mw-tag')), this.years() || (w.year ? num(w.year) : ''), w.status ? tagName(`status:${w.status}`, lang) : '', this.table.parts ? nParts(this.table.parts) : w.chapters && w.format !== 'oneshot' ? nChapters(w.chapters) : ''].filter(Boolean); this.idParts = this.table.parts;
    const h1 = h('h1', null, h('bdi', null, title)); onLongPress(h1, () => void this.copyTitle()); const makers = w.authors.slice(0, 4);
    const tags = this.tags(), line = h('p', { class: 'mw-facts' }, ...facts.flatMap((f, i) => [i ? ' · ' : '', typeof f === 'string' ? h('span', null, f) : f]), isAdult(w) ? h('span', { class: 'mw-badge' }, '18+') : null);
    this.id.replaceChildren(h1, makers.length ? h('p', { class: 'mw-makers' }, ...makers.flatMap((a, i) => [i ? h('i', null, '·') : '', personLink(a, w)]), w.authors.length > 4 ? h('small', null, `+${num(w.authors.length - 4)}`) : null) : '', line,
      w.score || tags.length ? h('p', { class: 'mw-genres' }, w.score ? h('span', { class: 'mw-stars' }, icon('star'), num((w.score / 10).toFixed(1))) : null, ...tags.slice(0, 3).map((g) => this.tag(g))) : '');
  }
  private tiedAt: ChapterTable | null = null; private idParts: number | undefined; private textParts = 0;
  /** «2022–2024», as the catalogue's list of its parts tells it. */
  private years(): string { const y = this.table.parts ? partYears(this.work!) : null; return y ? (y[0] === y[1] ? num(y[0]) : `${num(y[0])}–${num(y[1])}`) : ''; }
  private tall = new PartHeights(() => this.list.el, (r) => this.draw({ kind: 'row', key: r.key, row: r } as Item), (r) => `${this.sig({ kind: 'row', key: r.key, row: r } as Item)}`);
  private tags(): { id: string | null; name: string }[] {
    const w = this.work!, lang = getLang(), out: { id: string | null; name: string }[] = [], seen = new Set<string>();
    for (const g of wordsShown(w.genres)) { const id = wordOf(g), tag = id ? tagById(id) : undefined; if (tag?.spoiler || id?.startsWith('type:') || id === 'oneshot') continue; const name = tag ? tagName(tag.id, lang) : g; if (seen.has(name)) continue; seen.add(name); out.push({ id: tag ? tag.id : null, name }); } return out;
  }
  private tag(g: { id: string | null; name: string }, cls = 'mw-tag'): HTMLElement { return tagChip({ s: 'manga', name: g.name, ...(g.id ? { id: g.id } : {}) }, cls); }
  /** How many of its parts the list has by their number; 0: it is not one of parts. */
  private partsListed(): number { return this.table.parts ? this.table.rows.filter((r) => r.number !== null).length : 0; }
  private drawText(): void {
    const w = this.work!, app = getLang(), user = mangaPrefs().languages, langs = synopsisLangs(w.synopses, { app, user }), told = pickSynopsis(w.synopses, { work: choicesFor(w).synopsisLang, app, user }), here = (this.textParts = this.partsListed());
    // (The parts it lists stand below with their names: not a second time above them, once every one is there.)
    const s = told && here && partsIn(told.text).every((p) => this.table.rows.some((r) => r.number === p.n)) ? { ...told, text: withoutParts(told.text) } : told; const title = this.title();
    const names = [...new Map(w.titles.filter((x) => x.text !== title).map((x) => [x.text.toLowerCase(), x])).values()], tags = this.tags().slice(3); const made: [Key, string[], 'magazine' | 'publisher' | null][] = [[(w.magazines?.length ?? 0) > 1 ? 'mnmMagazines' : 'mwMagazine', w.magazines ?? [], 'magazine'], [(w.publishers?.length ?? 0) > 1 ? 'mnmPublishers' : 'mwPublisher', w.publishers ?? [], 'publisher'], ['mwRan', spanDays(w), null]];
    const sig = JSON.stringify([s, langs, names.map((x) => x.text), tags, made, this.host.classList.contains('mw-known')]); if (sig === this.text.dataset.sig) return; this.text.dataset.sig = sig;
    const kids: Node[] = [];
    if (langs.length > 1) { const row = h('div', { class: 'mw-syn-langs', role: 'group', 'aria-label': t('mwSynopsisIn') }, icon('globe'), ...langs.map((l) => h('button', { type: 'button', class: 'chip small', 'aria-pressed': String(l === s?.lang), onclick: () => { choose(w, { synopsisLang: l }); this.list.steady(() => this.drawText()); } }, bdiLang(l)))); fadeEdges(row); kids.push(row); }
    if (s) { if (s.text) kids.push(...clampable(h('p', { class: 'mw-syn', dir: 'auto', lang: s.lang }, s.text), t('more'), t('apLess'), isPc() ? 5 : 3)); } else if (!this.host.classList.contains('mw-known')) kids.push(h('i', { class: 'mw-bone' }), h('i', { class: 'mw-bone' }), h('i', { class: 'mw-bone w70' }));
    if (names.length) { const line = h('p', { class: 'mw-names', dir: 'auto' }, ...names.flatMap((x, i) => [i ? h('i', null, ' · ') : '', h('bdi', x.lang ? { lang: langTag(x.lang) } : null, x.text)])); kids.push(h('div', { class: 'mw-other' }, h('small', null, t('mwOtherNames')), ...clampable(line, t('more'), t('apLess'), 2))); }
    // (Where it came out and when: each on its own line, the names lead to what else came out there.)
    const lines = made.filter(([, l]) => l.length).map(([label, l, sort]) => h('div', null, h('dt', null, t(label)), h('dd', null, ...l.slice(0, 5).flatMap((x, i) => [i ? h('i', null, sort ? ' · ' : ' – ') : '', sort ? h('button', { type: 'button', class: 'mw-tag', onclick: () => navigate(nameAddress({ sort, names: [x] })) }, h('bdi', null, x)) : h('bdi', null, x)])))); if (lines.length) kids.push(h('dl', { class: 'mw-made' }, ...lines));
    if (tags.length) { const row = h('div', { class: 'mw-tags' }, ...tags.slice(0, 16).map((g) => this.tag(g, 'chip small'))); fadeEdges(row); kids.push(row); } this.text.replaceChildren(...kids);
  }

  /* ---------- the buttons ---------- */
  private drawActs(): void {
    const w = this.work; if (!w) return; const mine = libraryEntry(w), follows = mine ? bellOn(this.info) : this.told, id = w.ids.al, state = linked() && id ? statusName(pendingManga()[id]?.change.status ?? (this.entry === undefined ? mine?.al?.status : this.entry?.status)) : '';
    const act = (ic: string, label: string, run: (e: MouseEvent) => void, o: { on?: boolean; long?: string; id: string }): HTMLElement => h('button', { type: 'button', class: `mw-act ${o.on ? 'on' : ''}`, 'data-act': o.id, 'data-key': o.id, 'aria-label': o.long ?? label, title: o.long ?? label, ...(o.on !== undefined ? { 'aria-pressed': String(o.on) } : {}), onclick: run }, icon(ic), h('span', null, label));
    patchKids(this.acts, [act(mine ? 'bookmark' : 'bookmarkAdd', mine ? state || t('mwIn') : t('mwAdd'), () => this.toLibrary(), { id: 'lib', on: !!mine, long: mine ? `${t('mwIn')}${state ? `: ${state}` : ''}` : t('mwAddLong') }), act('download', t('download'), () => { if (this.table.rows.length || this.table.volumes.length) openAdd({ work: w, table: this.table }); else toast(t(this.feed?.done === false || !this.feed ? 'mwLooking' : 'mangaNoChapters')); }, { id: 'dl' }),
      mine ? act(follows ? 'bell' : 'bellOff', bellName(this.info), (e) => bellSheet(w, this.title(), this.info, (i) => { this.info = i; this.drawActs(); }, e), { id: 'follow', on: follows, long: `${t('mbTitle')}: ${bellSaid(w, this.info)}` }) : act('bell', t(follows ? 'mwFollowing' : 'mwFollow'), () => void this.follow(!follows), { id: 'follow', on: follows }), act('share', t('share'), () => void this.share(), { id: 'share' }), act('more', t('more'), (e) => this.moreMenu(e), { id: 'more' })]);
  }
  private toLibrary(): void {
    const w = this.work!; if (libraryEntry(w)) { librarySheet({ work: w, title: this.title(), entry: () => this.entry, ask: () => this.askEntry(6e4), table: () => this.from ?? undefined, onEntry: (e) => { this.entry = e; this.drawActs(); }, changed: () => this.library() }); return; }
    addToLibrary(w); this.library(); const ask = categories().length || (linked() && w.ids.al); toast(t('mwAdded'), 'info', ask ? 5000 : 2200, ask ? { label: t(linked() && w.ids.al ? 'mwRate' : 'mwCats'), run: () => this.toLibrary() } : { label: t('undo'), run: () => { removeFromLibrary(w); this.library(); } }); void import('./doubles').then((m) => m.askTwin(w)).catch(() => undefined);
  }
  private async follow(on: boolean): Promise<void> {
    const w = this.work!; this.told = on; if (on) await wishFor(this.placed(), {}); else await unwish(w.key); this.drawActs(); toast(t(on ? 'mwFollowed' : 'mwUnfollowed'));
  }
  private link(): string { const w = this.work!, s = this.feed?.sources.find((x) => x.url); return w.ids.al ? `https://anilist.co/manga/${w.ids.al}` : w.ids.md?.length ? `https://mangadex.org/title/${w.ids.md[0]}` : w.ids.mal ? `https://myanimelist.net/manga/${w.ids.mal}` : w.ids.mb ? `https://mangabaka.org/${w.ids.mb}` : s ? this.pageOf(s) : ''; }
  private pageOf(s: FeedSource): string { return webAddress(s.url, s.source.home); }
  private async share(): Promise<void> { const url = this.link(), title = this.title(); if (typeof navigator.share === 'function' && !isPc()) { await navigator.share({ title, text: title, ...(url ? { url } : {}) }).catch(() => undefined); return; } if (await copyText(url || title)) toast(t(url ? 'cmLinkCopied' : 'copied')); }
  private async copyTitle(): Promise<void> { if (await copyText(this.title())) toast(t('copied')); }
  private moreMenu(e?: Event): void {
    const w = this.work; if (!w) return; const url = this.link(), many = groupsOf(this.from ?? EMPTY).length > 1;
    menu(this.title(), [{ icon: 'refresh', label: t('refresh'), run: () => { void this.load(true); this.feedOf?.again(); } }, !!this.feed?.of && { icon: 'puzzle', label: t('mwExtTitle'), run: () => this.openExts() }, { icon: 'clock', label: t('mwEvery'), run: () => void everySheet(w, this.title()) }, many && { icon: 'user', label: t('mwGroups'), run: () => this.openGroups() }, coverMissing(w) && { icon: 'images', label: t('mgCoverAgain'), run: () => void coverAgain(w) }, { icon: 'copy', label: t('mwCopyTitle'), run: () => void this.copyTitle() }, !!url && { icon: 'external', label: t('openInBrowser'), run: () => void openExternal(url) }, ...ageActs(w)], e);
  }

  /* ---------- volume covers ---------- */
  /** (Its own cover stands above; the volumes' are fetched when somebody wants to see them.) */
  private coversShut(): void {
    const w = this.work!; if (this.coverRow.childElementCount || (!w.ids.al && !w.ids.md?.length && !w.ids.mb) || (w.format === 'oneshot' && !((w.volumes ?? 1) > 1))) return;
    this.list.steady(() => this.coverRow.replaceChildren(h('button', { type: 'button', class: 'mw-covopen', 'aria-expanded': 'false', onclick: () => void this.covers() }, icon('images'), h('span', { class: 'grow' }, t('mwCovers')), icon('chevronDown'))));
  }
  private async covers(): Promise<void> {
    const w = this.work!; if (!this.coverList) this.list.steady(() => this.coverRow.replaceChildren(h('h2', null, t('mwCovers')), h('div', { class: 'mw-vols' }, ...Array.from({ length: isPc() ? 4 : 5 }, () => h('span', { class: 'mw-vol' }, h('i', { class: 'mw-bone' }))))));
    let got = 0, drawn = ''; const put = (list: Cover[], done: number): void => {
      if (this.stopper.signal.aborted || !this.work) return; this.coverList = list; const vols = volumesIn(list); /* (A one-shot's only volume has the cover shown above already.) */ if (!vols.length || (vols.length === 1 && w.format === 'oneshot')) { if (done === 3) { this.list.steady(() => this.coverRow.replaceChildren()); openCovers(this.work, { title: this.title(), feed: () => this.feedOf?.now() ?? null }); } return; } if (done <= got) return; got = done; const sig = list.map((c) => c.full).join('\n'); if (sig === drawn) return; drawn = sig;
      const pc = isPc(), show = pc ? vols.slice(0, 12) : vols, langs = readingLangs(), title = this.title(); const open = (at?: string) => (): void => openCovers(this.work!, { ...(at ? { at } : {}), title, feed: () => this.feedOf?.now() ?? null }); const row = h('div', { class: 'mw-vols' }, ...show.map((v) => { const c = coverFor(list, v, { langs, origin: w.origin }); return h('button', { type: 'button', class: 'mw-vol', 'aria-label': t('mwVol', { n: v }), onclick: open(v) }, art(c?.small, 'fill'), h('small', null, t('mwVol', { n: num(v) }))); }));
      this.list.steady(() => this.coverRow.replaceChildren(h('header', null, h('h2', null, t('mwCovers')), h('button', { type: 'button', class: 'mw-all', onclick: open() }, t('mwAllN', { n: num(vols.length) }), icon('chevronRight'))), row)); if (!pc) fadeEdges(row);
    };
    try { const r = await coversOf(this.work!, { net: { signal: this.stopper.signal }, onPart: (c, both) => put(c, both ? 2 : 1) }); put(r.covers, 3); } catch { put(this.coverList ?? [], 3); }
  }
  private async outline(): Promise<void> { const w = this.work!; if (!w.ids.md?.length || w.format === 'oneshot') return; const f = this.feedOf; await f?.loaded; if (!f || !f.outlineDue || this.stopper.signal.aborted) return; const o = await mdOutline(w).catch(() => null); if (o) this.feedOf?.setOutline(o); }

  /* ---------- the chapters ---------- */
  private ask(): void {
    const engine = engineNow(); if (!engine) { this.chapters(); return; } this.engineError = false; this.feedOf?.stop();
    const f = (this.feedOf = feedFor({ engine, work: this.work!, facts: this.facts, wide: isPc(), there: () => this.host.isConnected, on: (x) => this.heard(x) })); this.chapters();
    void f.start().catch(() => { if (this.feedOf !== f || this.stopper.signal.aborted) return; this.engineError = true; this.chapters(); });
  }
  private heard(f: Feed): void {
    if (this.work && !this.allowed(this.work)) { if (!this.gone) this.nothing(); return; } if (this.touch > performance.now() && this.feed && f.table !== this.feed.table) { this.held = f; return; }
    // (Hundreds of extensions say «asked» and «answered»: only their number changed, and that can wait for the next ones.)
    const same = !!this.feed && f.table === this.feed.table && !f.done; this.held = null; this.feed = f; if (same) { this.later ||= window.setTimeout(() => (moving() ? whenStill(() => this.came()) : this.came()), 900); return; } this.came();
  }
  private later = 0; private sign = askSign(); private wide = askSign(); private askText: HTMLElement | null = null;
  private came(): void { clearTimeout(this.later); this.later = 0; if (this.stopper.signal.aborted) return; this.chapters(); this.exts?.refresh(); this.keepFound(); }
  private foundAt(): SourceRef[] { const f = this.feedOf, l = f?.found() ?? []; return [...l, ...(f?.unproven() ?? []).filter((r) => !l.some((x) => x.sourceId === r.sourceId && x.url === r.url))]; }
  /** The work with where it was found, the best first: the check for new chapters asks there. */
  private placed(): Work { const w = this.work!, l = this.foundAt(); return { ...w, sourceRefs: [...l, ...w.sourceRefs.filter((r) => !l.some((x) => x.sourceId === r.sourceId && x.url === r.url))] }; }
  /** The same kept with a work of the library. (What is kept calls `library()` again, at once; where there is no room for it, for ever.) */
  private keepFound(): void { const w = this.work; if (!w || !this.feed?.done || this.gone || this.keeping || !libraryEntry(w)) return; this.keeping = true; try { void addEntries(w.key, this.foundAt()); } finally { this.keeping = false; } }
  private keeping = false;
  private release(): void { if (this.touch > performance.now()) return; const f = this.held; this.held = null; if (f && !this.stopper.signal.aborted) this.heard(f); }
  /** What the storage says of the work, read once for all the rows of one drawing: each reading takes the whole library apart. */
  private once: { taste?: Taste; set?: string; lang?: [Lang | undefined] } | null = null;
  private now(): NonNullable<WorkPage['once']> { if (!this.once) { this.once = {}; queueMicrotask(() => { this.once = null; }); } return this.once; }
  private taste(): Taste { return (this.now().taste ??= this.tasteNow()); }
  private tasteNow(): Taste {
    const waiting = new Set((this.feed?.sources ?? []).filter((s) => s.why === 'needs-page').map((s) => s.source.id)); return { ...habitOf(this.work!), rows: this.table.rows, out: this.info.groupsOut ?? [], ...(waiting.size ? { waiting } : {}) };
  }
  private edition(): EditionId { return setsOf(this.work!).edition ?? 'main'; }
  /** The language the list shows: as chosen; else his own when it has nearly all there is; else all of them. */
  private lang(): Lang | undefined { return (this.now().lang ??= [this.langNow()])[0]; }
  private langNow(): Lang | undefined {
    const s = setsOf(this.work!), want = s.lang ?? choicesFor(this.work!).lang; if (want === ALL) return undefined; if (want && this.spans.some((x) => langMatch(x.lang, want) === 2)) return want; if (this.spans.length < 2) return this.spans[0]?.lang; const most = Math.max(...this.spans.map((x) => x.count));
    for (const l of readingLangs()) { const x = this.spans.find((y) => langMatch(y.lang, l) > 0); if (x) return x.count >= most * 0.9 ? x.lang : undefined; } return undefined;
  }
  private auto(): boolean { const s = setsOf(this.work!); return s.auto ?? !!s.last; }
  /** The extensions' lists with what is on the device among them: that alone only once nobody is left to answer. */
  private listNow(): ChapterTable { const f = this.feed, t = f?.table ?? EMPTY, still = !t.rows.length && !t.volumes.length && !f?.done && !this.engineError && !!engineNow(); return still ? t : this.kept.over(t, jobsOf(this.work!), f?.barred); }
  private kept = new KeptIn(); private said = false;
  /** On this device and nowhere else, as far as everybody has answered. */
  private alone(r: ChapterRow): boolean { return this.said && this.kept.only(r.key, this.lang()); }
  /** Reads what came in and shows it. */
  private chapters(): void {
    const w = this.work; if (!w || this.gone) return; this.once = null; const f = this.feed, raw = this.listNow(), out = [...(this.info.groupsOut ?? []), ...(libraryEntry(w) ? [] : alwaysOut().groups)];
    if (raw !== this.from || out.join('|') !== this.outSig) { this.outSig = out.join('|'); this.from = raw; this.table = out.length ? withoutGroups(raw, out) : raw; this.off = strays(this.table, w); this.spans = langSpans(this.table, readingLangs(), this.off); this.mirrors = mirrorsOf(this.table); this.spansBy.clear(); this.marks = null; if (this.table.parts && !setsOf(w).view) this.view = { ...this.view, up: true }; }
    this.said = allSaid(f); if (!this.marks && f?.done && this.tiedAt !== this.table) { this.tiedAt = this.table; takeTies(w, this.table); } this.marks ??= marksFor(w, this.table); this.place = placeOf(w); this.onward = onward(this.table, this.marks, this.place); const n = this.table.rows.length + this.table.volumes.length, any = n > 0; this.single = any && (isSingle(w, this.table) || (w.format === 'oneshot' && n === 1)); this.host.classList.toggle('mw-one', this.single || w.format === 'oneshot');
    this.list.steady(() => { if (this.idParts !== this.table.parts) this.drawId(); if (this.textParts !== this.partsListed()) this.drawText(); this.drawGo(any); this.drawLangs(any); this.drawHead(any); this.drawMain(any); }); this.panels();
    if (any && !this.restored) { this.restored = true; const at = left.get(w.key); if (at && lastMove() === 'pop') { if (at.tab === 'rel') this.showTab('rel'); requestAnimationFrame(() => { this.body.scrollTop = at.y; this.list.paint(); }); } }
  }
  private outSig = '';
  private library(): void { const w = this.work; if (!w || this.gone) return; this.marks = null; this.drawActs(); if (this.from) this.chapters(); this.keepFound(); }
  private readJobs(): void { this.jobsBy.clear(); const w = this.work; if (!w) return; for (const j of jobsOf(w)) { const had = this.jobsBy.get(j.chapterKey); if (!had || j.stage === 'ready') this.jobsBy.set(j.chapterKey, j); } }

  private drawGo(any: boolean): void {
    const f = this.feed, o = this.onward, busy = !any && !this.engineError && !!engineNow() && !f?.done; let label = '', sub = '';
    if (o) { const n = o.row.number; label = this.single ? (o.how === 'again' ? t('mwReadAgain') : o.how === 'continue' ? t('mwContinueName', { name: t('mwPageOf', { n: num((o.page ?? 0) + 1), all: num(o.pages ?? 0) }) }) : t('mwRead')) : o.how === 'again' ? t('mwReadAgain') : o.how === 'start' ? t('mwRead') : o.row.piece ? t('mwContinueName', { name: partHead(o.row) ?? '' }) : n !== null && !o.row.key.startsWith('vol:') ? t('mwContinue', { n: num(n) }) : t('mwContinueName', { name: iso(this.name(o.row)) }); if (!this.single && o.how === 'continue' && o.page && o.pages) sub = t('mwPageOf', { n: num(o.page + 1), all: num(o.pages) }); }
    const b = h('button', { type: 'button', class: 'btn primary mw-go', disabled: !o, onclick: () => this.goOn() }, openBook(), h('span', null, busy ? t('mwLooking') : label || t('mwRead')), sub ? h('small', null, sub) : null); b.hidden = !o && !busy; const sig = `${label}|${sub}|${busy}|${b.hidden}`; if (this.go.dataset.sig === sig && this.go.firstElementChild) return; this.go.dataset.sig = sig; this.go.replaceChildren(b);
  }
  private goOn(): void {
    const o = this.onward; if (!o) return; if (this.single) { const c = this.one.chosen(); if (c && o.how !== 'continue') { this.read(o.row, c.spot, c.upload); return; } }
    if (o.how === 'continue' && o.page && o.releaseId) { const u = this.uploadWith(o.row, o.releaseId); if (u) { this.read(o.row, u.spot, u.upload, o.page); return; } } this.open(o.row, true);
  }
  private drawLangs(any: boolean): void {
    const f = this.feed; if (!any && !f?.sources.length) { this.langRow.replaceChildren(); delete this.langRow.dataset.sig; return; } const now = this.lang(), kids: HTMLElement[] = []; const pick = (l: Lang | undefined) => (): void => { choose(this.work!, { lang: l }); editSets(this.work!, { lang: l ?? ALL }); this.chapters(); };
    const w = this.work!, eds = [...new Set(this.table.rows.flatMap((r) => uploadsIn(r).map((x) => x.edition)))], has = f?.sources.filter((s) => s.state === 'ok' && s.count) ?? [], waits = !!f?.sources.some((s) => s.state === 'check' || s.state === 'maybe' || !!s.maybe?.length);
    // (One more asked is a number and a line that grows, not a row made anew with its pictures.)
    const sig = JSON.stringify([any, now, this.spans, eds, this.edition(), this.single, !!f?.sources.length, f?.done, waits, has.map((s) => [s.source.id, s.off])]), asking = f && !f.done ? t('mwAsking', { a: num(f.asked), n: num(f.of) }) : ''; if (f && !f.done) this.sign.set(f.asked, f.of);
    if (sig === this.langRow.dataset.sig) { if (asking && this.askText) this.askText.textContent = asking; return; }
    if (eds.length > 1) { const cur = this.edition(); kids.push(h('div', { class: 'mw-chips mw-eds', role: 'group', 'aria-label': t('mwEditions') }, ...eds.map((e) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(e === cur), onclick: () => { editSets(w, { edition: e === 'main' ? undefined : e }); this.chapters(); } }, t(EDITION[e]))))); }
    if (any && !this.single) { const card = (l: Lang | undefined, name: Node | string, line: string, miss?: number): HTMLElement => h('button', { type: 'button', class: 'mw-lang', 'data-lang': l ?? ALL, 'aria-pressed': String(l === undefined ? !now : !!now && langMatch(l, now) === 2), onclick: pick(l) }, h('b', null, name), h('small', null, line), miss ? h('small', { class: 'mw-miss' }, t('mwMissingN', { n: num(miss) })) : null);
      const row = h('div', { class: 'mw-lang-row', role: 'group' }, ...(this.spans.length > 1 ? [card(undefined, t('mwAllLangs'), this.table.parts ? nParts(partsHere(this.table.rows)) : nChapters(this.whole()))] : []), ...this.spans.map((s) => card(s.lang, bdiLang(s.lang), spanText(s, false, !!this.table.parts), s.missing))); fadeEdges(row); const old = this.langRow.querySelector('.mw-lang-row'), x = old?.scrollLeft ?? 0; if (this.spans.length) kids.push(row); if (x) requestAnimationFrame(() => { row.scrollLeft = x; }); }
    if (f?.sources.length && any) {
      kids.push(h('button', { type: 'button', class: 'mw-extcard', onclick: () => this.openExts() }, faces(has.filter((s) => !s.off).map((s) => s.source), 6), h('span', { class: 'grow mw-two' }, h('b', null, nExts(has.filter((s) => !s.off).length)), (this.askText = h('small', null, asking || (waits ? t('mwExtWaits') : t('mwExtPick'))))), !f.done ? this.sign.el : waits ? h('i', { class: 'mw-dot' }) : null, icon('chevronRight'))); }
    this.langRow.dataset.sig = sig; const had = this.langRow.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.lang : undefined; this.langRow.replaceChildren(...kids); if (had) this.langRow.querySelector<HTMLElement>(`[data-lang="${had}"]`)?.focus({ preventScroll: true });
  }

  private drawHead(any: boolean): void {
    const w = this.work!; if (this.single || !any) { this.head.replaceChildren(); this.under.replaceChildren(); this.head.dataset.sig = ''; if (!any) this.items = []; if (!this.single) return; }
    const lang = this.lang(), at = this.places(); const r = listItems(this.table, { view: this.view, marks: this.marks!, marked: this.marked, downloaded: (k) => this.jobsBy.get(k)?.stage === 'ready', ...(lang ? { lang } : {}), ...(at ? { place: at } : {}), strays: this.off }); this.items = r.items; this.shown = r.shown; if (this.single) return;
    const filtered = Object.keys(this.view.filter).length > 0, shown = r.items.reduce((c, x) => c + Number(x.kind === 'row' && !this.off.has(x.key)), 0), n = lang ? this.spans.find((s) => langMatch(s.lang, lang) === 2)?.count ?? r.all : this.whole(); const next = this.info.next && w.status !== 'finished' && this.info.next > Date.now() - 864e5 ? this.info.next : 0;
    const sig = JSON.stringify([n, filtered, r.shown, r.all, this.tab, this.view, next]); if (sig === this.head.dataset.sig) return; this.head.dataset.sig = sig; const tab = (id: 'list' | 'rel', label: string): HTMLElement => h('button', { type: 'button', role: 'tab', class: 'mw-tab', 'aria-selected': String(this.tab === id), 'data-tab': id, onclick: () => this.showTab(id) }, label);
    this.list.el.setAttribute('aria-label', t(this.table.parts ? 'mwPartsList' : 'mwListTitle')); this.head.replaceChildren(h('div', { class: 'mw-tabs', role: 'tablist' }, tab('list', this.table.parts ? nParts(lang ? n : partsHere(this.table.rows)) : nChapters(n)), tab('rel', t('mwRelated'))), ...(this.tab === 'list' ? [h('div', { class: 'mw-tools' }, r.all > 30 ? iconButton('hash', t('mwGoTo'), (e) => this.goTo(e)) : null, h('span', { class: filtered ? 'mw-lit' : '' }, iconButton('filter', t('filters'), () => this.openView())), iconButton('sort', this.view.up ? t('epSortOldest') : t('epSortNewest'), () => { this.setView({ ...this.view, up: !this.view.up }); toast(t(this.view.up ? 'epSortOldest' : 'epSortNewest'), 'info', 1400); }))] : []));
    this.under.replaceChildren(...(this.tab === 'list' && filtered ? [h('p', { class: 'mw-dim mw-filtered' }, h('span', null, t('mwFiltered', { n: num(shown), all: num(n) })), h('button', { type: 'button', class: 'btn text small', onclick: () => this.setView({ ...this.view, filter: {} }) }, t('clearFilters')))] : []), ...(this.tab === 'list' && next ? [h('p', { class: 'mw-dim' }, t('mwNext', { d: formatDate(next) }))] : []));
  }
  private shown = 0;
  /** How many there are, without what stands outside the count. */
  private whole(): number { return this.table.rows.length ? this.table.rows.filter((r) => !this.off.has(r.key)).length : this.table.volumes.length; }
  private places(): ((r: ChapterRow) => number) | null {
    // (As the extension that has most of it lists them.)
    if (this.view.by !== 'source') return null; const f = this.feed, best = f?.sources.filter((s) => s.state === 'ok' && !s.off).sort((a, b) => Number(b.first) - Number(a.first) || b.count - a.count)[0]; const at = best && this.feedOf?.orderIn(best.source.id); if (!best || !at?.size) return null;
    return (r) => { let o = Infinity; for (const x of uploadsIn(r)) for (const p of x.places) if (p.sourceId === best.source.id) o = Math.min(o, at.get(p.url) ?? Infinity); return o; };
  }
  private setView(v: ListView): void { this.view = v; editSets(this.work!, { view: v }); this.chapters(); }
  private drawMain(any: boolean): void {
    this.main.hidden = this.tab !== 'list' && !this.single; this.rel.hidden = this.tab !== 'rel' && !this.single;
    if (this.single) { const row = this.table.rows[0] ?? this.table.volumes[0]; if (row && this.one.chapter?.key !== row.key) this.one.set(row); else this.one.refresh(row); if (!this.main.contains(this.one.el)) this.main.replaceChildren(h('h2', null, t('mwReleases')), this.one.el); this.main.dataset.is = 'one'; return; }
    if (!any) { const s = this.empty(); if (this.main.dataset.is !== s.id) { this.main.dataset.is = s.id; this.main.replaceChildren(...s.kids()); } return; }
    if (!this.items.length || !this.shown) { this.main.dataset.is = 'none'; this.main.replaceChildren(stateBlock('filter', t('mwNoneFit'), null, h('button', { type: 'button', class: 'btn tonal', onclick: () => this.setView({ ...this.view, filter: {} }) }, t('clearFilters')))); return; }
    if (this.main.dataset.is !== 'list') { this.main.dataset.is = 'list'; this.main.replaceChildren(this.list.el); } this.list.set(this.items);
  }
  /** No chapters: still looking, nothing found, nobody answered, or a site that wants to see the reader first. */
  private empty(): { id: string; kids: () => HTMLElement[] } {
    const f = this.feed; if (!engineNow()) return { id: 'noengine', kids: () => [stateBlock('puzzle', t('mangaNoChapters'), phoneTooOld() ? t('mgsOldPhone', { v: num(phoneTooOld()) }) : t('mwNoEngine'))] }; const again = (run: () => void): HTMLElement => h('button', { type: 'button', class: 'btn primary', onclick: run }, icon('refresh'), t('retry'));
    if (this.engineError) return { id: 'engine', kids: () => [stateBlock('alert', t('mwEngineFail'), null, again(() => { this.main.dataset.is = ''; this.ask(); }))] };
    if (!f?.done) return { id: `wait${f?.asked}/${f?.of}`, kids: () => [h('div', { class: 'mw-asking', role: 'status' }, h('b', null, t('mwLooking')), (this.wide.set(f?.asked ?? 0, f?.of ?? 0), this.wide.el), f?.of ? h('small', null, t('mwAsking', { a: num(f.asked), n: num(f.of) })) : null)] };
    const waits = f.sources.filter((s) => s.state === 'check'), maybe = f.sources.filter((s) => s.state === 'maybe'), bad = f.sources.filter((s) => s.state === 'failed' || s.state === 'resting');
    if (waits.length || maybe.length) return { id: `you${this.told}${waits.map((s) => s.source.id)}${maybe.map((s) => s.source.id)}`, kids: () => [...waits.map((s) => h('div', { class: 'mw-check' }, faces([s.source]), h('p', { class: 'grow', dir: 'auto' }, t('mwCheck', { site: iso(s.source.name) })), h('button', { type: 'button', class: 'btn primary small', onclick: () => void this.feedOf?.letIn(s.source.id, (url) => passSite(s.source, url)).catch(() => undefined) }, t('mwOpenSite')))), maybe.length ? h('button', { type: 'button', class: 'mw-extcard', onclick: () => this.openExts() }, faces(maybe.map((s) => s.source)), h('span', { class: 'grow mw-two' }, h('b', null, t('mwStMaybe')), h('small', { dir: 'auto' }, maybe[0].maybe?.[0]?.title ?? '')), icon('chevronRight')) : h('span'), ...(waits.length ? [] : [stateBlock('chapters', t('mangaNoChapters'), t('mangaNoChaptersNote'), this.tellMe())])] };
    if (f.of && bad.length === f.of) return { id: 'failed', kids: () => [stateBlock('alert', t('mwAllFailed'), t('mwFailNote'), again(() => this.feedOf?.again()))] };
    const more = f.rest || f.others; return { id: `none${this.told}${f.rest ? 'r' : f.others ? 'o' : ''}`, kids: () => [stateBlock('chapters', t('mangaNoChapters'), t('mangaNoChaptersNote'), more ? h('button', { type: 'button', class: 'btn primary mw-rest', onclick: () => this.feedOf?.askTheRest() }, t(f.rest ? 'mgsAskRest' : 'mgsOtherLangs')) : null, h('button', { type: 'button', class: `btn ${more ? 'tonal' : 'primary'}`, onclick: () => navigate('/manga/extensions/repos') }, icon('plus'), t('mangaAddRepo')), this.tellMe()), ...(bad.length ? [h('p', { class: 'mw-dim mw-center' }, h('button', { type: 'button', class: 'btn text small', onclick: () => this.openExts() }, `${t('mwStFailed')}: ${num(bad.length)}`))] : [])] };
  }
  private tellMe(): HTMLElement { return h('button', { type: 'button', class: 'btn tonal', 'aria-pressed': String(this.told), onclick: () => void this.tell() }, icon(this.told ? 'check' : 'bell'), t(this.told ? 'mwTelling' : 'mangaTellMe')); }
  private async tell(): Promise<void> { const w = this.work!; this.told = !this.told; if (this.told) await wishFor(this.placed(), {}); else await unwish(w.key); this.main.dataset.is = ''; this.drawActs(); this.chapters(); }

  /* ---------- a row ---------- */
  private name(r: ChapterRow): string {
    if (r.key.startsWith('vol:')) return t('mwVolumeN', { n: num(r.volume ?? r.key.slice(4)) }); const own = partHead(r); if (own && (r.number === null || !this.view.names || !r.title)) return own; if (r.number === null) return r.title ?? '…'; const n = `${num(r.number)}`; return this.view.names && r.title ? `${n}. ${iso(r.title)}` : t('mwChapterN', { n });
  }
  private ups = new WeakMap<ChapterRow, { lang?: Lang; set: string; list: Upload[] }>();
  private uploads(r: ChapterRow): Upload[] { const lang = this.lang(), taste = this.taste(), set = this.now().set ??= JSON.stringify([taste.lang, taste.groups, taste.chosen, taste.home, taste.before, taste.first, taste.sources, taste.edition, taste.out, [...(taste.waiting ?? [])]]); const had = this.ups.get(r); if (had && had.lang === lang && had.set === set) return had.list; const all = uploadsOf(ranked(r, taste), this.mirrors), list = lang ? all.filter((u) => langMatch(u.lang, lang) === 2) : all; this.ups.set(r, { lang, set, list }); return list; }
  private src(id: string): FeedSource | undefined { return this.feed?.sources.find((s) => s.source.id === id); }
  private sig(x: Item): string {
    if (x.kind === 'volume') return `v${x.volume}|${x.aside}|${x.n}|${x.read}|${this.dayOf(x)}`; if (x.kind === 'gap') return `g${x.from}|${x.to}|${x.elsewhere}|${this.lang()}`; const r = x.row, j = this.jobsBy.get(r.key), u = this.uploads(r);
    return JSON.stringify([r.number, r.title, r.sub, r.piece, this.view.names, this.marks!.isRead(r), this.marked.has(r.key), j?.stage, j?.pause, j && j.stage === 'downloading' ? Math.round((j.done / Math.max(1, j.total)) * 20) : 0, this.place?.key === r.key && !this.place.done ? this.place.page : 0, this.picked.size > 0, this.picked.has(r.key), this.side?.panel.chapter?.key === r.key, this.view.by === 'date', this.alone(r), u.map((y) => [y.lang, y.pages, y.access, y.spots.map((s) => s.sourceId)])]);
  }
  /** The day a volume came out. */
  private dayOf(x: Item & { kind: 'volume' }): string { return x.aside || x.volume === 'none' ? '' : volumeDay(this.work!, x.volume, this.lang()); }
  private draw(x: Item): HTMLElement {
    if (x.kind === 'volume') return h('div', { class: 'mw-volhead' }, h('b', { dir: 'auto' }, x.aside ? t('mwOutside') : x.volume === 'none' ? t('mwNoVolume') : t('mwVolumeN', { n: num(x.volume) })), h('small', null, x.read && x.read < x.n ? `${num(x.read)}/${num(x.n)}` : nChapters(x.n)), x.read >= x.n ? icon('check') : null, this.dayOf(x) ? h('time', { dir: 'auto' }, this.dayOf(x)) : null);
    if (x.kind === 'gap') { const p = !!this.table.parts, text = x.from === x.to ? t(p ? 'mwPartGap1' : 'mwGap1', { a: num(x.from) }) : t(p ? 'mwPartGapN' : 'mwGapN', { a: num(x.from), b: num(x.to) }); return h('div', { class: 'mw-gap' }, h('span', { dir: 'auto' }, text), x.elsewhere ? h('button', { type: 'button', class: 'btn text small', onclick: () => { choose(this.work!, { lang: undefined }); editSets(this.work!, { lang: ALL }); this.chapters(); } }, t('mwGapElse')) : null); }
    const r = x.row, read = this.marks!.isRead(r), mark = this.marked.has(r.key), sel = this.picked.has(r.key), choosing = this.picked.size > 0, ups = this.uploads(r), lang = this.lang(); const j = this.jobsBy.get(r.key), name = this.name(r); const here = this.place?.key === r.key && !this.place.done && !read ? this.place : null;
    const ids = [...new Set(ups.flatMap((u) => u.spots.map((s) => s.sourceId)))], langs = new Set(ups.map((u) => langTag(u.lang))).size; const facts: (string | HTMLElement)[] = [];
    if (here?.pages) facts.push(h('em', null, t('mwPageOf', { n: num(here.page + 1), all: num(here.pages) })));
    if (this.alone(r)) { facts.unshift(t('mwOnlyHere')); if (ups[0]?.pages && !here) facts.push(nPages(ups[0].pages)); }
    else if (lang || langs < 2) { const f = faces(ids.map((i) => this.src(i)?.source ?? { name: i })); if (ups[0]?.pages && !here) facts.push(nPages(ups[0].pages)); if (ups.length > 1) facts.push(nReleases(ups.length)); if (ups.length === 1 && ups[0].access !== 'open') facts.push(t(ups[0].access === 'locked' ? 'mwLocked' : 'mwOutsideRead')); facts.unshift(f); } else facts.push(nLangs(langs), nReleases(ups.length));
    const at = ups.reduce((m, u) => Math.max(m, u.at ?? 0), 0); if (at && (this.view.by === 'date' && !isPc())) facts.push(formatDateShort(at));
    const line = h('small', { class: 'mw-line' }, ...facts.flatMap((f, i) => [i && !(facts[i - 1] instanceof HTMLElement && (facts[i - 1] as HTMLElement).classList.contains('mw-faces')) ? h('i', null, '·') : '', typeof f === 'string' ? h('span', null, f) : f]));
    // (A part is told by its names; what else there is to know of it only when there is something.)
    const telling = !!here || (!lang && langs > 1) || (ups.length === 1 && ups[0].access !== 'open') || (!r.sub && !packOf(r.key));
    const main = h('button', { type: 'button', class: 'mw-main', tabindex: -1, 'aria-label': [name, read ? t('mwMarkRead') : '', line.textContent].filter(Boolean).join(', '), onclick: (e: MouseEvent) => this.click(r, e) }, choosing ? h('i', { class: `mw-radio ${sel ? 'on' : ''}`, 'aria-hidden': 'true' }, sel ? icon('check') : '') : null, r.piece ? tile(r) : null, h('span', { class: 'grow mw-two' }, h('span', { class: 'mw-name' }, read ? icon('check') : null, h('span', { dir: 'auto' }, r.piece ? partName(r, this.view.names) : name), mark ? icon('bookmark') : null), ...(r.piece ? [partSub(r, this.view.names), telling ? line : null] : [line])), r.piece && !telling && isPc() ? line : null, isPc() && at ? h('time', null, formatDateShort(at)) : null);
    const el = h('div', { class: `mw-row ${r.piece ? 'mw-part-row' : ''} ${read ? 'read' : ''} ${mark ? 'marked' : ''} ${sel ? 'sel' : ''} ${this.side?.panel.chapter?.key === r.key ? 'open' : ''}` }, main, ...(choosing ? [] : [this.dlButton(r, j, name), iconButton('more', `${t('more')}: ${name}`, (e) => this.rowMenu(r, e))]));
    onLongPress(main, (e) => { if (isPc() || (e as PointerEvent).pointerType === 'mouse' || e.type === 'contextmenu' && matchMedia('(hover: hover)').matches) { this.rowMenu(r, e); return; } this.pick(r, true); });
    if (!isPc()) swipeable(el, () => (this.picked.size ? {} : { right: { label: t(read ? 'mwMarkUnread' : 'mwMarkRead'), icon: read ? 'eyeOff' : 'check', run: () => void this.setRead([r], !read) }, left: { label: t(mark ? 'mwUnbookmark' : 'mwBookmark'), icon: 'bookmark', run: () => void this.bookmark([r], !mark) } }), icon); return el;
  }
  private dlButton(r: ChapterRow, j: MangaJob | undefined, name: string): HTMLElement {
    if (j?.stage === 'ready') return h('span', { class: 'mw-dl ready', role: 'img', 'aria-label': `${t('mwDownloaded')}: ${name}`, title: t('mwDownloaded') }, icon('check'));
    if (j) { const p = j.stage === 'downloading' && j.total ? Math.min(1, j.done / j.total) : 0; const b = iconButton(j.pause ? 'pause' : 'arrowDown', `${t('mwDownloading')}: ${name}`, () => navigate('/manga/downloads')); b.classList.add('mw-dl', 'busy'); b.style.setProperty('--p', `${Math.round(p * 100)}%`); return b; }
    const b = iconButton('download', `${t('download')}: ${name}`, () => void this.download([r])); b.classList.add('mw-dl'); return b;
  }
  private async download(rows: readonly ChapterRow[]): Promise<void> {
    const w = this.work!; const lang = this.lang(); try { const plan = { jobs: [] as MangaJob[], n: 0, had: 0 }; for (const r of rows) { if (lang && jobFor(w, r.key, lang)) { plan.had++; continue; } const c = smartPick(r, this.taste()); const p = planOf(w, this.table, [r], { title: this.title(), ...(c ? { choice: c } : {}) }); plan.jobs.push(...p.jobs); plan.n += p.chapters; plan.had += p.have; }
      // (Locked, or in none of his languages: what there is of it is shown instead.)
      if (!plan.n && !plan.had) { this.choose(rows[0]); return; } if (plan.jobs.length) await addJobs(plan.jobs); toast(plan.n ? t('mwDlAdded', { n: num(plan.n) }) : t('mwDlHad')); } catch { toast(t('mwDlFail'), 'error', 4000); }
  }
  private rowMenu(r: ChapterRow, e?: Event): void {
    const read = this.marks!.isRead(r), mark = this.marked.has(r.key), before = this.table.rows.filter((x) => x.order < r.order && !x.extra && !this.marks!.isRead(x)); if (this.picked.size) { this.pick(r, true); return; }
    menu(this.name(r), [{ icon: 'images', label: t('pkOpen'), run: () => this.peek(r) }, { icon: 'layout', label: t('mwChoose'), run: () => this.choose(r) }, { icon: read ? 'eyeOff' : 'check', label: t(read ? 'mwMarkUnread' : 'mwMarkRead'), run: () => void this.setRead([r], !read) }, before.length > 0 && { icon: 'up', label: t('mwMarkBefore'), run: () => void this.setRead(before, true) }, { icon: 'bookmark', label: t(mark ? 'mwUnbookmark' : 'mwBookmark'), run: () => void this.bookmark([r], !mark) }, { icon: 'circle', label: t('pickSelect'), run: () => this.pick(r) }], e);
  }

  /* ---------- reading ---------- */
  private click(r: ChapterRow, e?: MouseEvent): void { if (this.picked.size || e?.ctrlKey || e?.metaKey || e?.shiftKey) { this.pick(r, e?.shiftKey); return; } this.tap(r); }
  private uploadWith(r: ChapterRow, releaseId: string): { upload: Upload; spot: Spot } | null { for (const upload of uploadsOf(ranked(r, this.taste()), this.mirrors)) { const spot = upload.spots.find((s) => wasAt(s.releaseId, releaseId) || s.choice.releases.some((x) => wasAt(x.id, releaseId))); if (spot) return { upload, spot }; } return null; }
  /** Opens at once when it is clear what to open: by habit, or there is only one; else the releases are shown. */
  private tap(r: ChapterRow): void {
    if (this.side) { this.side.set(r); this.list.paint(); return; } this.open(r);
  }
  /** `find`: asked for from above the list, so its row has to come into sight with the releases beside it. */
  private open(r: ChapterRow, find = false): void {
    const all = uploadsOf(ranked(r, this.taste()), this.mirrors); if (all.length === 1 && all[0].spots.length === 1) { this.read(r, all[0].spots[0], all[0]); return; }
    // (Asked for the extension each time, the reader's question is the one sheet he meets.)
    if (this.auto() || mangaPrefs().askSource) { const c = smartPick(r, this.taste()), u = c && this.uploadWith(r, c.releases[0].id); if (u) { this.read(r, u.spot, u.upload); return; } } if (find && this.tab !== 'list') this.showTab('list'); this.choose(r); if (find && this.side) { this.list.cur = r.key; if (!this.list.show(r.key)) this.split.scrollIntoView({ block: 'center' }); }
  }
  /** Its pages as small pictures, before it is opened: of the release given, else of the one a tap would open. */
  private peek(r: ChapterRow, chosen?: { upload: Upload; spot: Spot }, list: readonly Upload[] = this.uploads(r)): void {
    const c = chosen ? null : smartPick(r, this.taste()), at = chosen ?? (c && this.uploadWith(r, c.releases[0].id)); void import('./peek').then(({ openPeek }) => {
      if (this.gone || this.stopper.signal.aborted) return; openPeek({ work: this.work!, row: r, name: this.name(r), title: this.title(), uploads: list, table: this.table, face: (id) => this.src(id)?.source ?? { name: id }, ...(at ? { at: { ...at, chosen: !!chosen } } : {}), outside: (u, s) => this.read(r, s, u), read: (u, s, page) => { this.sheet?.close(); this.read(r, s, u, page, !!chosen || u.key !== at?.upload.key, true); } });
    });
  }
  /** `byHand`: chosen among several. `exact`: these very pages were looked at, not another release kept on the device. */
  private read(r: ChapterRow, spot: Spot, u: Upload, page?: number, byHand = false, exact = false): void {
    const w = this.work!, asks = mangaPrefs(); if (u.access === 'open' && (byHand || !(asks.askSource || asks.askLang))) sawRead(w, { lang: u.lang, groups: u.groups, source: spot.sourceId }, { byHand }); const place = spot.choice.releases[0].places.find((p) => p.sourceId === spot.sourceId);
    if (u.access === 'external' || u.access === 'locked') { const s = this.src(spot.sourceId)?.source; const url = s ? webAddress(place?.url, s.home) : ''; if (s && url) { if (u.access === 'locked') void openSite(s as never, url).catch(() => undefined); else void openExternal(url); } return; }
    // (What is known goes with him, so that the reader does not ask every extension again.)
    give({ work: w, facts: this.facts, table: this.from ?? this.table, sources: (this.feed?.sources ?? []).map((s) => s.source), done: !!this.feed?.done, rest: this.feed?.rest, others: this.feed?.others }); openReader({ work: w.key, chapter: r.key, release: spot.releaseId, ...(page !== undefined ? { page } : {}), ...(exact ? { exact } : {}), ...(byHand ? { chosen: true } : {}) });
  }
  private panelNow = (): PanelNow => { const lang = this.lang(); return { work: this.work!, title: this.title(), table: this.table, mirrors: this.mirrors, sources: new Map((this.feed?.sources ?? []).map((s) => [s.source.id, s])), taste: this.taste(), auto: this.auto(), order: this.spans.map((s) => s.lang), groupsIn: (l) => groupsOf(this.table).filter((g) => g.langs.some((x) => langMatch(x, l) === 2)).length, span: (id, l) => this.spansOf(id).find((s) => langMatch(s.lang, l) === 2), ...(lang ? { lang } : {}) }; };
  private spansOf(id: string): LangSpan[] { let s = this.spansBy.get(id); if (!s) { const only = (r: ChapterRow): ChapterRow => ({ ...r, releases: r.releases.filter((x) => x.places.some((p) => p.sourceId === id)), ...(r.parts ? { parts: r.parts.map((p) => only(p)) } : {}) }); s = langSpans({ ...this.table, rows: this.table.rows.map(only).filter((r) => uploadsIn(r).length), volumes: this.table.volumes.map(only).filter((r) => uploadsIn(r).length) }, readingLangs(), this.off); this.spansBy.set(id, s); } return s; }
  private panelDo(): PanelDo {
    return { now: this.panelNow, name: (r) => this.name(r), read: (r, s, u) => this.read(r, s, u, undefined, true), peek: (r, s, u, list) => this.peek(r, { upload: u, spot: s }, list), setAuto: (auto) => { editSets(this.work!, { auto }); this.once = null; }, sorted: () => { this.once = null; this.list.paint(); }, setGroup: (u, on) => { for (const g of u.groups) preferGroup(this.work!, g, on); this.once = null; this.list.paint(); }, all: (r) => openAdd({ work: this.work!, table: this.table, at: r.key }) };
  }
  private choose(r: ChapterRow): void {
    if (isPc() && this.split.clientWidth >= 780) { if (this.side) this.side.set(r); else { this.side = sidePanel(r, this.panelDo(), () => this.closeSide()); this.split.append(this.side.el); this.split.classList.add('two'); } this.list.paint(); return; }
    this.sheet = openReleases(r, this.panelDo(), () => { this.sheet = null; });
  }
  private closeSide(): void { this.side?.el.remove(); this.side = null; this.split.classList.remove('two'); this.list.paint(); }
  private panels(): void { const find = (k: ChapterKey | undefined): ChapterRow | undefined => this.table.rows.find((r) => r.key === k) ?? this.table.volumes.find((r) => r.key === k); if (this.sheet) this.sheet.panel.refresh(find(this.sheet.panel.chapter?.key)); if (this.side) { const r = find(this.side.panel.chapter?.key); if (r) this.side.panel.refresh(r); else this.closeSide(); } }

  /* ---------- marks and selection ---------- */
  private async setRead(rows: readonly ChapterRow[], on: boolean): Promise<void> {
    const w = this.work!, t0 = this.from!, change = rows.filter((r) => this.marks!.isRead(r) !== on); if (!change.length) return; const put = async (x: boolean): Promise<void> => { await markChapters(w, t0, change, x).catch(() => undefined); this.library(); };
    this.pickNone(); void put(on); this.library(); if (on) markedRead(w, change.map((r) => r.key)); offerUndo(t(on ? 'mwDidRead' : 'mwDidUnread', { n: num(change.length) }), () => put(!on), () => put(on));
  }
  private async bookmark(rows: readonly ChapterRow[], on: boolean): Promise<void> { const w = this.work!; let i = this.info; for (const r of rows) i = await toggleMark(w.key, r.key, on); this.info = i; this.marked = new Set(i.marks ?? []); this.pickNone(); this.chapters(); }
  /** `range`: from the last one touched to this one. */
  private pick(r: ChapterRow, range = false): void {
    if (range && this.anchor && this.picked.size) for (const x of between(this.items, this.anchor, r.key)) this.picked.add(x.key); else if (this.picked.has(r.key)) this.picked.delete(r.key); else this.picked.add(r.key); this.anchor = r.key; this.pickBar();
  }
  private pickNone(): void { if (!this.picked.size && !this.unPick) return; this.picked.clear(); this.anchor = null; this.pickBar(); }
  private pickBar(): void {
    const n = this.picked.size; if (!n) { this.unPick?.(); this.unPick = null; this.bar.classList.remove('picking'); this.bar.replaceChildren(...this.plainBar); this.list.paint(); return; } this.unPick ??= pushLayer({ kind: 'selection', back: () => { this.pickNone(); return true; } });
    const rows = (): ChapterRow[] => this.items.flatMap((x) => (x.kind === 'row' && this.picked.has(x.key) ? [x.row] : [])); const all = rows(), read = all.length > 0 && all.every((r) => this.marks!.isRead(r)), mark = all.length > 0 && all.every((r) => this.marked.has(r.key)); this.bar.classList.add('picking');
    this.bar.replaceChildren(iconButton('close', t('cancel'), () => this.pickNone()), h('div', { class: 'title', role: 'status' }, h('span', null, t('mwSelected', { n: num(n) }))), h('div', { class: 'topbar-actions' }, iconButton('list', t('dlSelectAll'), () => { for (const x of this.items) if (x.kind === 'row') this.picked.add(x.key); this.pickBar(); }), iconButton(read ? 'eyeOff' : 'check', t(read ? 'mwMarkUnread' : 'mwMarkRead'), () => void this.setRead(rows(), !read)), iconButton('bookmark', t(mark ? 'mwUnbookmark' : 'mwBookmark'), () => void this.bookmark(rows(), !mark)), iconButton('download', t('download'), () => { const x = rows(); this.pickNone(); openAdd({ work: this.work!, table: this.table, picked: x.map((r) => r.key) }); }))); this.list.paint();
  }

  /* ---------- sheets ---------- */
  private openView(): void { viewSheet(this.view, { set: (v) => this.setView(v), asDefault: (v) => setDefaultView(v), groups: groupsOf(this.from ?? EMPTY).length > 1 ? () => this.openGroups() : null }); }
  private openGroups(): void {
    const w = this.work!, out = new Set((this.info.groupsOut ?? []).map((g) => groupKey([g]))); groupsSheet(this.title(), groupsOf(this.from ?? EMPTY), out, (g) => groupKey([g]), (g, on) => { const k = groupKey([g]); void editInfo(w.key, (i) => ({ groupsOut: on ? (i.groupsOut ?? []).filter((x) => groupKey([x]) !== k) : [...(i.groupsOut ?? []), g] })).then((i) => { this.info = i; this.chapters(); }); });
  }
  private goTo(e?: Event): void {
    const nums = this.table.rows.flatMap((r) => (r.number !== null && !this.off.has(r.key) ? [r.number] : [])); goSheet(this.title(), nums.length ? Math.max(...nums) : 1, (n) => { const i = findNumber(this.items, n), x = this.items[i]; if (!x || x.kind !== 'row' || x.row.number === null || Math.floor(x.row.number) !== Math.floor(n)) return false; requestAnimationFrame(() => { this.list.show(x.key); this.list.cur = isPc() ? x.key : null; this.list.paint(); const el = this.list.node(x.key); el?.classList.add('flash'); window.setTimeout(() => el?.classList.remove('flash'), 1600); }); return true; }, e);
  }
  private openExts(): void {
    const w = this.work!, f = this.feedOf; if (!f || !this.feed) return; const page = (s: FeedSource): void => { if (s.state === 'check') void f.letIn(s.source.id, (url) => passSite(s.source, url)).catch(() => undefined); else { const url = this.pageOf(s); if (url) void openExternal(url); } };
    this.exts = extensionSheet(w, this.title(), { feed: () => this.feed!, spans: (id) => this.spansOf(id), use: (id, on) => { useSource(w, id, on); f.use(); this.feed = f.now(); }, prefer: (id, on) => { preferSource(w, id, on); f.use(); this.feed = f.now(); this.once = null; this.list.paint(); }, open: page, again: (id) => f.again(id), rest: () => f.askTheRest(), is: (s, url, yes) => { const at = `src:${s.source.id}|${url}`, name = s.maybe?.find((m) => m.url === url)?.title ?? s.source.name; if (yes) linkWorks(w.key, at); else splitWorks(w.key, at); f.joined(); toast(t(yes ? 'mwJoined' : 'mwSplit', { name: iso(name) }), 'info', 6000, { label: t('undo'), run: () => { unlinkWorks(w.key, at); f.undone(s.source.id, url); void addEntries(w.key, [], [`${s.source.id}|${url}`]); } }); }, drop: (s) => { const urls = s.urls ?? (s.url ? [s.url] : []); for (const u of urls) splitWorks(w.key, `src:${s.source.id}|${u}`); f.drop(s.source.id); void addEntries(w.key, [], urls.map((u) => `${s.source.id}|${u}`)); toast(t('mwSplit', { name: iso(s.source.name) }), 'info', 6000, { label: t('undo'), run: () => { for (const u of urls) unlinkWorks(w.key, `src:${s.source.id}|${u}`); f.undone(s.source.id); } }); }, done: () => { this.exts = null; } });
  }

  /* ---------- what it is tied to ---------- */
  private ties(): void {
    // (Asked again when more is known of it than at the first time: the tab may be opened before the page has all.)
    const w = this.work, all = w ? tiesKnown(w) : '', once = this.relAsked === null; if (!w || this.relAsked === all || this.gone) return; this.relAsked = all;
    void relatedOf(w).catch(() => []).then((l) => { if (this.stopper.signal.aborted || this.relAsked !== all || !this.work) return; this.related = l; this.drawTie(w, l); this.drawRel(); });
    if (once) void moreLike(w).catch(() => []).then((l) => { if (this.stopper.signal.aborted || !this.work) return; this.more = l; this.drawRel(); });
  }
  /** The one-shot it grew out of, or the series that grew out of it: as the work itself tells it, without asking. */
  private async tieCard(): Promise<void> { const w = this.work; if (!w || this.gone || this.related) return; const l = await relatedOf(w, undefined, true).catch(() => []); if (!this.stopper.signal.aborted && this.work && !this.related) this.drawTie(w, l); }
  private drawTie(w: Work, l: readonly Related[]): void { const tie = l.find((r) => ['pilot', 'series'].includes(kindOf(w, r))); if (tie) this.list.steady(() => this.tie.replaceChildren(h('button', { type: 'button', class: 'mw-extcard', onclick: () => openWork(tie.work.key, tie.work) }, workArt(tie.work, 'tiny'), h('span', { class: 'grow mw-two' }, h('small', null, t(TIE[kindOf(w, tie)])), h('b', { dir: 'auto' }, this.titleOf(tie.work))), icon('chevronRight')))); }
  private titleOf(w: Work): string { return shownTitle(w, { lang: getLang(), prefer: PREFER[mangaPrefs().titles], origin: w.origin }); }
  private showTab(id: 'list' | 'rel'): void { this.tab = id; if (id === 'rel') { this.ties(); this.closeSide(); this.drawRel(); } this.head.dataset.sig = ''; this.chapters(); }
  private drawRel(): void {
    const w = this.work; if (!w) return; if (this.tab !== 'rel' && !this.single && !this.host.classList.contains('mw-one')) return; const card = (x: Work, tie?: string): HTMLElement => h('button', { type: 'button', class: 'mw-card-w', onclick: () => openWork(x.key, x) }, workArt(x, 'fill'), tie ? h('small', null, tie) : null, h('span', { dir: 'auto' }, this.titleOf(x))); const kids: HTMLElement[] = []; const wait = !this.related || !this.more; const here = (x: Work): boolean => mayShow(x, 'browse'), ties = this.related?.filter((r) => here(r.work)), others = this.more?.filter(here);
    if (ties?.length) kids.push(h('h2', null, t('mwRelated')), h('div', { class: 'mw-grid' }, ...ties.map((r) => card(r.work, t(TIE[kindOf(w, r)]))))); if (others?.length) kids.push(h('h2', null, t('mwMore')), h('div', { class: 'mw-grid' }, ...others.map((x) => card(x))));
    if (wait) kids.push(h('div', { class: 'mw-grid' }, ...Array.from({ length: isPc() ? 6 : 3 }, () => h('span', { class: 'mw-card-w' }, h('i', { class: 'mw-bone fill' }))))); else if (!kids.length && !this.single) kids.push(stateBlock('books', t('mwNoRelated'), null)); const like = wait ? null : likeThis(w, mangaLibrary().map((e) => e.work), { adult: adultOn() }); if (like) kids.push(h('button', { type: 'button', class: 'btn mw-like', onclick: () => navigate(likeAddress(like)) }, icon('search'), t('mwFindSimilar')));
    this.list.steady(() => this.rel.replaceChildren(...kids));
  }

  /* ---------- keys ---------- */
  private keys(e: KeyboardEvent): void {
    if (!isPc() || e.defaultPrevented || e.altKey || typing() || document.querySelector('.sheet, .mr-root') || !this.host.getClientRects().length || !this.items.length || this.single || this.tab !== 'list') return; const cur = this.items.find((x) => x.key === this.list.cur), r = cur?.kind === 'row' ? cur.row : null; const done = (): void => { e.preventDefault(); };
    if (e.key === 'Escape') { if (this.picked.size) { this.pickNone(); done(); } else if (this.side) { this.closeSide(); done(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const x = this.list.step(e.key === 'ArrowDown' ? 1 : -1); done(); if (x?.kind === 'row') { if (e.shiftKey && r) { if (!this.picked.size) this.picked.add(r.key); this.picked.add(x.key); this.anchor = x.key; this.pickBar(); } else if (this.side) { this.side.set(x.row); this.list.paint(); } } return; }
    if (e.ctrlKey || e.metaKey) { if (e.code === 'KeyA') { for (const x of this.items) if (x.kind === 'row') this.picked.add(x.key); this.pickBar(); done(); } return; } if (e.code === 'KeyG') { this.goTo(); done(); return; } if (!r) return; const on = document.activeElement; if ((e.key === 'Enter' || e.key === ' ') && on && on !== document.body && on !== this.body && !this.list.el.contains(on)) return;
    if (e.key === 'Enter') { if (e.shiftKey) this.choose(r); else if (this.side) { const c = this.side.panel.chosen(); if (c) this.read(r, c.spot, c.upload, undefined, true); } else this.tap(r); done(); } else if (e.key === ' ') { this.pick(r); done(); } else if (e.code === 'KeyM') { void this.setRead([r], !this.marks!.isRead(r)); done(); } else if (e.code === 'KeyB') { void this.bookmark([r], !this.marked.has(r.key)); done(); } else if (e.code === 'KeyD') { void this.download([r]); done(); }
  }
}
const PREFER = { preferred: 'lang', english: 'english', romaji: 'romaji', native: 'native' } as const;
