// The manga reader: a page over everything else. What it shows are the comic viewer's pages (shared/comic-ts), what comes
// next is decided in manga/nextUp.ts and fetched in manga/readRun.ts; here are the bars, the slider, the settings and lists
// (a sheet on a phone, the panel at the side on a computer), the keys, and what is remembered: the page after every turn,
// the chapter once its last page was seen, never while reading in private.
import { t } from '../../i18n';
import { ktPlugin, nativePlatform, openExternal } from '../../native';
import { deviceLevels, type DeviceLevels } from '../../player/deviceLevels';
import { navigate } from '../../router';
import { pushLayer } from '../../ui/backstack';
import { h, openSheet, toast } from '../../ui/dom';
import { asksOf, onlyAt, toAsk, tongueOf, waysAt, type Asks, type InTongue } from '../../manga/askFirst';
import { wasAt } from '../../manga/chapterAddress';
import { fetchPicture, offline, PageError } from '../../manga/chapterPages';
import { EngineError } from '../../manga/engine';
import { engineNow } from '../../manga/chapterFeed';
import { chapterOpens } from '../../manga/conductor';
import { keptChapter } from '../../manga/keptChapter';
import { langMatch, langTag, UNKNOWN } from '../../manga/lang';
import { finishedReading, readOn } from '../../manga/jobHabits';
import { habitOf, jobFor, jobsOf, onJobs, planOf, addJobs, startJobs } from '../../manga/jobs';
import type { MangaJob } from '../../manga/jobsNative';
import { infoOf, recount, toggleMark, type WorkInfo } from '../../manga/known';
import { addToLibrary, chooseLang, libraryEntry, marksFor, placeOf, preferGroup, savePlace } from '../../manga/library';
import { noteReading, ReadClock } from '../../manga/history';
import { rowKept } from '../../manga/listStore';
import { readsAs, waysToRead, type Around } from '../../manga/nextUp';
import { shelf, webAt } from '../../manga/peekPages';
import { mayShow } from '../../manga/policy';
import { mangaPrefs, readingLangs } from '../../manga/prefs';
import { placesIn } from '../../manga/placeIn';
import { onPassed } from '../../manga/passes';
import { isPrivate, setPrivateWork } from '../../manga/private';
import { errorOf, ReadRun, type RunChapter } from '../../manga/readRun';
import type { Reached } from '../../manga/samePage';
import { cropKey, looksLikeStrip, modeFor, onReaderPrefs, optionsOf, ownOf, readerPrefs, setOwn, setReaderPrefs, TURNS, type Own, type ReaderPrefs } from '../../manga/readerPrefs';
import { ReadTable } from '../../manga/readTable';
import { choicesOf, type Choice } from '../../manga/releases';
import { chapterFinished } from '../../manga/sync';
import { shownTitle } from '../../manga/titles';
import type { ChapterTable } from '../../manga/chapters';
import { isRaw } from '../../manga/raw';
import type { ChapterKey, ChapterRow, Lang, Release, Work } from '../../manga/types';
import { unwish, watched, wishFor, type Wish } from '../../manga/updates';
import { mirrorsOf, uploadsIn, uploadsOf, withoutGroups, type Mirrors, type Spot, type Upload } from '../../manga/workRows';
import { keysOf } from '../../manga/works';
import { isWhole, sameLang } from '../../manga/releaseOrder';
import { editSets, sawRead, setsOf, viewOf } from '../../manga/workStore';
import { ComicViewer, isHorizontal, isStrip, type Mode, type Pressed } from '../../../../../shared/comic-ts/viewer';
import { ReadBars, type BarsPlug } from '../../../../../shared/comic-ts/readBars';
import { stepOf } from '../../../../../shared/comic-ts/zones';
import { standClear, watchNotes } from '../../../../../shared/comic-ts/notes';
import { AskList, openAsk, type AskOf, type AskSheet, type Picked } from './readerAsk';
import { Card, type BetweenHost } from './readerBetween';
import { ChapterList, sameWay, WaysList } from './readerList';
import { pageMenu } from './readerPage';
import { pageWhy, siteOf } from './pageWhy';
import { MODE_NAME, modeTiles, settingsPanel, TURN_NAME, type SettingsHost } from './readerSettings';
import { openSite, readThroughSite, siteBlock } from './sitePage';
import { action, block, btn, chapterHead, chapterName, darkSheets, face, glyph, groupsLine, isPc, iso, langFact, langIn, langName, lines, num, setGlyph, setText, styles, type Key } from './readerUi';

export interface ReadAt { work: string; chapter: ChapterKey; /** A release, or one place of it («extension|address»). */ release?: string; /** From 0. Not given: where this chapter was left. */ page?: number; /** That release itself, also when another one is on the device. */ exact?: boolean; /** He picked it himself: not asked again where it comes from (askFirst.ts). */ chosen?: boolean }
export const readAddress = (o: ReadAt): string => { const q = new URLSearchParams({ ...(o.release ? { release: o.release } : {}), ...(o.page !== undefined ? { page: String(o.page) } : {}) }).toString(); return `/manga/read/${encodeURIComponent(o.work)}/${encodeURIComponent(o.chapter)}${q ? `?${q}` : ''}`; };
let now: Reader | null = null;
/** Opens a chapter over the page one is on: going back leads there again. */
export function openReader(o: ReadAt): void { now?.close(); now = new Reader(o); }
/** Whether the reader has this chapter open now (or one next to it already): its file is not deleted under him. */
export const isOpen = (work: string, chapter: ChapterKey): boolean => !!now?.holds(work, chapter);
/** The reader at an address of its own (#/manga/read/<work>/<chapter>?release=…&page=…). */
export function render(host: HTMLElement, at = ''): () => void {
  const [path, query = ''] = (at || location.hash.replace(/^#\/?(?:manga\/)?/, '')).split('?'), [work = '', chapter = ''] = path.replace(/^\/?(?:read\/)?/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } }); const q = new URLSearchParams(query), page = q.get('page');
  host.replaceChildren(); now?.close(); const r = new Reader({ work, chapter, ...(q.get('release') ? { release: q.get('release')! } : {}), ...(page && /^\d+$/.test(page) ? { page: Number(page) } : {}) }, () => { if (location.hash.includes('/manga/read/')) navigate(`/manga/work/${encodeURIComponent(work)}`, true); }); now = r; return () => r.close(true);
}

type Plug = { keepScreen?(o: { on: boolean }): Promise<unknown>; playerKeys?(o: { on: boolean }): Promise<unknown>; orientation?(o: { to: string; release?: boolean }): Promise<unknown> };
const plug = (): Plug | null => ktPlugin() as unknown as Plug | null;
const quietly = (p: Promise<unknown> | undefined): void => { void p?.catch(() => undefined); };
const sysBars = new ReadBars(() => ktPlugin() as unknown as BarsPlug | null);
const BG = { black: '#000', grey: '#3c3c40', white: '#fff' } as const;
const metered = (): boolean => { const c = (navigator as { connection?: { type?: string; saveData?: boolean } }).connection; return !!c && (c.saveData === true || c.type === 'cellular'); };
/** The release said in an address: its own id, or one place of it. */
function spotOf(row: ChapterRow, release: string): { release: Release; sourceId?: string } | null {
  for (const r of uploadsIn(row)) { if (wasAt(r.id, release)) return { release: r }; const p = r.places.find((x) => wasAt(`${x.sourceId}|${x.url}`, release)); if (p) return { release: r, sourceId: p.sourceId }; } return null;
}
const holds = (c: Choice, r: Release): boolean => c.releases.some((x) => x.id === r.id);
const spotId = (hit: { release: Release; sourceId?: string }, release?: string): string => hit.sourceId ?? hit.release.places.find((p) => !!release && wasAt(`${p.sourceId}|${p.url}`, release))?.sourceId ?? hit.release.places[0]?.sourceId ?? '';
const sharesPlace = (a: Release, b: Release): boolean => a.places.some((p) => b.places.some((q) => q.sourceId === p.sourceId && q.url === p.url));
/** So long the extensions may answer before a question stands there without its rows (ms). */ const ASK_AFTER = 250;
type Panel = 'list' | 'set' | 'ways';
/** While one reads, the answers of the extensions are drawn together this often (ms). */
const ANSWERS = 400;

class Reader {
  readonly root = h('div', { class: 'mr-root reader-view comic-reader mr-dark', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
  private stage = h('div', { class: 'reader comic-stage' }); private lay = h('div', { class: 'mr-lay', hidden: true }); private side = h('aside', { class: 'mr-side', hidden: true }); private tip = h('div', { class: 'mr-tip', 'aria-hidden': 'true' }); private pnum = h('div', { class: 'cm-pnum', hidden: true }); private flashEl = h('div', { class: 'mr-flash', hidden: true });
  private tint = h('div', { class: 'cm-colour cm-tint', 'aria-hidden': 'true', hidden: true }); private dim = h('div', { class: 'cm-colour cm-dim', 'aria-hidden': 'true', hidden: true });
  private top!: HTMLElement; private foot!: HTMLElement; private rail = h('div', { class: 'mr-rail', hidden: true });
  private titleEl = h('b', { dir: 'auto' }); private subEl = h('small'); private b: Record<string, HTMLButtonElement> = {}; private sliders: HTMLInputElement[] = []; private nums: HTMLElement[] = [];
  private table: ReadTable; private run: ReadRun | null = null; private viewer: ComicViewer | null = null; private work: Work | null = null; private own: Own = {}; private mode: Mode = 2; private phone = !isPc();
  private cards = new Map<string, Card>(); private info: WorkInfo = {}; private wishes: Wish[] = []; private clock = new ReadClock(); private trouble = new Map<string, number>();
  private closed = false; private quiet = 0; private jump = false; private bars = true; private auto = false; private since = Date.now(); private offs: (() => void)[] = []; private levels: DeviceLevels | null = null;
  private panel: { kind: Panel; close(): void; draw(): void } | null = null; private finished = new Set<RunChapter>(); private got: { key: string; list: string[] } | null = null;
  private back: Element | null = document.activeElement;

  constructor(private at: ReadAt, private onClose?: () => void) {
    styles(); this.table = this.newTable(); this.build(); document.body.append(this.root); this.root.focus({ preventScroll: true });
    this.offs.push(pushLayer({ kind: 'overlay', back: () => { this.close(); return true; }, on: () => this.root.isConnected, name: 'manga-reader' }), onReaderPrefs((_p, patch) => this.settled(patch)), onJobs(() => this.soon()), onPassed((stands) => this.letIn(stands)), this.table.on(() => this.told()), watchNotes('.toast', this.controls), () => { clearTimeout(this.hushTimer); for (const a of this.asleep) if (a.playState === 'paused') a.play(); });
    const listen = (to: EventTarget, ev: string, f: (e: never) => void, capture = false): void => { to.addEventListener(ev, f as EventListener, capture); this.offs.push(() => to.removeEventListener(ev, f as EventListener, capture)); };
    listen(window, 'keydown', this.keys, true); listen(window, 'ktvolkey', (e: CustomEvent<number>) => { if (this.bars || !readerPrefs().volume) return; this.viewer?.scroll((e.detail < 0) !== readerPrefs().volumeSwap ? 1 : -1); });
    listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') { this.leave(); this.clock.pause(); } else { this.clock.turn(); this.awake(); } }); listen(window, 'pagehide', () => this.leave());
    const under = document.getElementById('app'); if (under) listen(under, 'animationstart', () => { this.hushTimer ||= window.setTimeout(() => this.hush(), 200); });
    if (!onClose) listen(window, 'hashchange', () => this.close());
    // (A child's daily time runs while they read, as it does while a video plays.)
    if (localStorage.getItem('kt.parental')) void import('../parental').then((m) => { if (this.closed) return; const time = m.attachTime(() => this.clock.running, () => this.close()); this.offs.push(() => time.close()); }).catch(() => undefined);
    listen(window, 'kt-manga-prefs', () => { const now = asksOf(mangaPrefs()); if (now.source === this.asks.source && now.lang === this.asks.lang) return; this.asks = now; this.run?.rethink(); this.told(); });
    // (Asked over the page he is on: the reader stands behind it once he has answered.)
    if ((this.asks.source || this.asks.lang) && !onClose) { this.root.classList.add('mr-held'); this.askTimer = window.setTimeout(() => { if (!this.work) this.stand(); this.told(); }, ASK_AFTER); }
    this.wait(null); this.colour(); this.showBars(true); void this.table.start().then(() => this.told()); void startJobs().then((ok) => { this.keeps = ok; this.soon(); }).catch(() => undefined).finally(() => { this.filed = true; if (this.asks.source || this.asks.lang) this.told(); });
  }

  /* ---------- opening ---------- */
  private get rows(): ChapterTable { const out = this.info.groupsOut; const now = this.table.table; if (!out?.length) return now; if (this.cut?.of !== now) this.cut = { of: now, t: withoutGroups(now, out) }; return this.cut.t; }
  private cut: { of: ChapterTable; t: ChapterTable } | null = null;
  /** The list of chapters has changed. */
  private told(): void {
    if (this.closed) return; const w = this.table.work;
    if (!w) { if (this.table.done) this.say(block('info', t('mrNoWork'), null, action(t('tryAgain'), () => { this.table.dispose(); this.table = this.newTable(); this.offs.push(this.table.on(() => this.told())); this.wait(null); void this.table.start().then(() => this.told()); }, 'primary', 'refresh'), action(t('back'), () => this.close()))); return; }
    if (!mayShow(w, 'library')) { this.run?.dispose(); this.viewer?.dispose(); this.viewer = null; this.say(block('info', t('mrNoWork'), null, action(t('back'), () => this.close()))); return; }
    if (!this.run) this.known(w); else this.work = w;
    if (!this.viewer && !this.run!.opening && !this.looking && !this.run!.unread && !this.run!.chapters.length) this.begin(); else if (!this.viewer && this.run!.unread && !this.run!.opening) { const u = this.run!.unread, more = this.hold ? [] : this.run!.waysOf(u); if (more.some((x) => !u.ways.some((y) => holds(y, x.releases[0])))) void this.open(u.row, more, this.wanted); } else if (this.viewer) { this.run!.grown(); if (this.viewer.itemKind !== 'page' || this.near()) this.run!.seen(this.viewer.pagesShown, this.viewer.itemKind); this.soon(ANSWERS); }
  }
  private near(): boolean { const c = this.run!.cur; return !!c?.pages && this.run!.last === c && (this.run!.page + 1) / c.pages.pages.length >= 0.7; }
  private known(w: Work): void {
    this.work = w; this.own = ownOf(w); this.mode = modeFor(w); this.root.setAttribute('aria-label', shownTitle(w));
    void infoOf(w.key).then((i) => { this.info = i; this.soon(); }).catch(() => undefined); void watched().then((m) => { this.wishes = m.get(w.key)?.wishes ?? []; this.soon(); }).catch(() => undefined);
    this.run = new ReadRun({
      table: () => this.rows, around: () => this.around(), ahead: () => (readerPrefs().aheadWifi && metered() ? 'few' : 'all'),
      addresses: async (id, url, signal) => { const key = `${id}|${url}`; if (this.got?.key === key) { const l = this.got.list; this.got = null; return l; } const seen = shelf.takeList(id, url); if (seen && !this.run?.chapters.some((c) => c.pieces.some((p) => p.srcs === seen))) return seen; const e = engineNow(); if (!e) throw new PageError(navigator.onLine === false ? 'offline' : 'source'); return (await e.pages(id, url, signal, await rowKept(keysOf(w), id, url))).map((p) => p.src); },
      picture: (src, signal, tell, silent, anew) => { const b = shelf.takePicture(src); return b && !anew ? Promise.resolve(b) : fetchPicture(src, signal, tell, silent, anew); },
      file: async (row, lang, ways) => { const x = this.exact, held = this.hold && x?.key !== row.key ? ways[0]?.releases[0] : undefined; if (held) { await startJobs(); if (!jobsOf(w).some((j) => j.chapterKey === row.key && j.stage === 'ready' && sharesPlace(j.release, held))) return null; } const f = await keptChapter(w, row, lang, x?.key === row.key ? x.release : held); return f?.releaseId && x?.key === row.key && x.release.id !== f.releaseId && !x.release.places.some((p) => `${p.sourceId}|${p.url}` === f.releaseId) ? null : f; }, hold: () => this.hold, run: () => this.changed(), told: () => this.soon(), came: () => this.sized(), turned: () => { if (this.panel) this.soon(); },
      swapped: (c, _page, by) => { this.jump = true; this.changed(); if (by === 'dead') this.hint('refresh', t('mrMovedTo', { b: iso(this.from(c)) })); this.last(c); },
      back: (p) => this.viewer?.retry(p.index), read: (c, last) => this.done(c, last), health: (id, ok) => { this.trouble.set(id, ok ? 0 : (this.trouble.get(id) ?? 0) + 1); },
    }, habitOf(w).lang ?? readingLangs()[0]);
    this.run.go = (dir) => this.viewer?.step(dir, { pan: false }); this.run.onlineAgain = () => { const c = this.run?.unread; if (c) void this.open(c.row, c.ways, this.wanted); };
    if (!this.own.turn && readerPrefs().turn === 'free') { /* the app's own way of turning */ } else this.turn();
  }
  private around(): Around {
    const w = this.work!, p = readerPrefs(), view = p.skipOut ? viewOf(w).filter : {}, marks = p.skipRead || view.unread ? marksFor(w, this.rows) : null;
    const skip = (r: ChapterRow): boolean => { const read = marks?.isRead(r) ?? false; if (p.skipRead && read) return true; if (view.unread && (view.unread === 1) === read) return true; if (view.marked && (view.marked === 1) !== this.isMarked(r)) return true; return !!view.downloaded && (view.downloaded === 1) !== (jobFor(w, r.key)?.stage === 'ready'); };
    return { ...habitOf(w), out: this.info.groupsOut ?? [], trouble: (id) => this.trouble.get(id) ?? 0, ...(this.own.goOn && !this.asks.lang ? { fallback: this.own.goOn } : {}), ...(p.skipRead || Object.keys(view).length ? { skip } : {}) };
  }
  /** The release he looked at before opening it. */
  private exact: { key: ChapterKey; release: Release } | null = null;
  private wanted: number | 'end' | Reached = 0; private waitTimer = 0; private looking: object | null = null;
  private begin(): void {
    const { at, table } = this, w = this.work!, run = this.run!; const rows = this.rows, row = rows.rows.find((r) => r.key === at.chapter) ?? rows.volumes.find((r) => r.key === at.chapter) ?? table.row(at.chapter), found = row && at.release ? spotOf(row, at.release) : null, p = this.picked;
    const hit = !p ? found : p.choice ? { release: p.kept ?? p.choice.releases[0], sourceId: p.sourceId } : found && langTag(found.release.lang) === langTag(p.lang) ? found : null;
    if (this.question(row, found)) return; this.stand();
    // (The release asked for may still be on its way from its extension: waited for a moment.)
    if (!table.done && (!row || (at.release && !hit && !p && Date.now() - this.since < 3000))) { this.wait(row ?? null); clearTimeout(this.waitTimer); if (row) this.waitTimer = window.setTimeout(() => this.told(), 500); return; }
    if (!row) {
      const off = table.unheard && !navigator.onLine, once = (): void => { window.removeEventListener('online', once); if (this.closed || this.run?.cur || this.lay.firstElementChild !== el) return; table.again(); this.wait(null); };
      const el = block(off ? 'cloudOff' : 'search', t(off ? 'mrOffline' : 'mrNoChapter'), t(off ? 'mrOfflineNote' : table.error || table.unheard ? 'mrNoChapterWhy' : 'mrNoChapterNote'), action(t('tryAgain'), once, off ? 'tonal' : 'primary', 'refresh'), action(t('back'), () => this.close()));
      if (off) { window.addEventListener('online', once); this.offs.push(() => window.removeEventListener('online', once)); } this.say(el); return;
    }
    const last = setsOf(w).last, own = habitOf(w), langs = [...new Set(uploadsIn(row).filter((r) => r.places.some((p) => (p.access ?? 'open') === 'open')).map((r) => r.lang))]; const near = (l?: Lang): Lang | undefined => l && langs.find((x) => langTag(x) === langTag(l) || langTag(x).split('-')[0] === langTag(l).split('-')[0]);
    // (A release nobody named a language of is read, and read on from, as one in his.)
    const said = p?.choice && langTag(p.lang) === UNKNOWN ? undefined : p?.lang, lang = said ?? (p ? undefined : hit?.release.lang) ?? near(own.lang) ?? near(last?.lang) ?? readingLangs().map(near).find(Boolean) ?? langs[0] ?? own.lang ?? 'en';
    const from = hit ? { groups: hit.release.groups, edition: hit.release.edition, sourceId: hit.sourceId ?? last?.source } : { groups: last?.groups ?? [], edition: own.edition ?? 'main' as const, sourceId: last?.source };
    let ways = waysToRead(row, rows.rows, { lang, ...from }, this.around()); if (hit) ways = [...ways.filter((c) => holds(c, hit.release)), ...ways.filter((c) => !holds(c, hit.release))];
    // (Picked by him: that one, and never another in its place.)
    const one = p?.choice ?? (hit && ways.length && this.hold && (at.exact || at.chosen) ? onlyAt(ways[0], spotId(hit, at.release)) : null); if (one) ways = [one];
    if (!ways.length) { if (!table.done) { this.wait(row); return; } this.say(block('info', t('mrNoWays'), chapterName(row), action(t('mrChoose'), () => this.releases(null, row), 'primary'), action(t('back'), () => this.close()))); return; }
    if (said && this.asks.lang) this.speak(lang, p!.sourceId); run.lang = lang; this.exact = hit && (at.exact || one) ? { key: row.key, release: one && !p?.kept ? one.releases[0] : hit.release } : null; const place = placeOf(w); const here = place?.key === row.key && !place.done && (at.page ?? place.page) === place.page ? place : null; void this.open(row, ways, here ?? (at.page === undefined ? 'kept' : { page: at.page, ...(at.release ? { releaseId: at.release } : {}) }), hit?.sourceId);
  }

  /* ---------- asked where it comes from (readerAsk.ts) ---------- */
  private asks: Asks = asksOf(mangaPrefs()); private picked: Picked | null = null; private ask: AskSheet | null = null; private askTimer = 0; private filed = false;
  private newTable(): ReadTable { return new ReadTable(this.at.work, { wide: isPc(), there: () => this.root.isConnected, asks: () => !this.picked && !this.run?.cur && (this.asks.source || this.asks.lang) }); }
  /** The extension he picked stays the one he reads from. */
  private get hold(): boolean { return this.asks.source && !offline(); }
  private stand(): void { if (!this.root.classList.contains('mr-held')) return; this.root.classList.remove('mr-held'); this.root.focus({ preventScroll: true }); }
  /** What a question is made of; `from`: what he read before, which puts the best first. */
  private askOf(row: () => ChapterRow | undefined, asks: Asks, from: Pick<Choice, 'groups' | 'edition'> & { sourceId?: string }, mine: () => readonly (Lang | undefined)[]): Omit<AskOf, 'pick'> {
    let files: Release[] = []; const last = setsOf(this.work!).last;
    return {
      asks, faces: this.table.faces, asking: () => !this.table.done, mine, ways: () => { const r = row(); if (!r) return []; files = jobsOf(this.work!).filter((j) => j.chapterKey === r.key && j.stage === 'ready').map((j) => j.release); return this.waysBy(r, from).filter((x) => asks.source || x.ways.some((u) => u.access === 'open')); },
      rest: () => (this.table.rest ? { n: this.table.rest, others: false } : asks.lang && this.table.others ? { n: this.table.others, others: true } : null), askRest: () => this.table.askRest(),
      // (A file is of the place it was fetched from; the same upload elsewhere is read from there.)
      kept: (s, l) => files.find((f) => sameLang(f.lang, l) > 0 && (f.id === s.releaseId || `${f.places[0]?.sourceId}|${f.places[0]?.url}` === s.releaseId)), ...(last?.lang && last.source ? { last: { lang: last.lang, groups: last.groups, source: last.source } } : {}),
      notIn: (l) => { const r = row(); return r ? t(r.number === null ? 'mrNotOutNamed' : 'mrNotOut', { ch: iso(chapterHead(r)), lang: iso(langIn(l)) }) : t('mrNoWays'); },
      outside: (c, id) => { const p = c.releases[0].places.find((x) => x.sourceId === id) ?? c.releases[0].places[0]; void openExternal(webAt(p.url, this.table.faces.get(p.sourceId)?.home) ?? p.url); },
    };
  }
  /** Before the first page. True: he is asked, or it is not known yet whether there is anything to ask; nothing is opened, and nothing noted. */
  private question(row: ChapterRow | undefined, hit: ReturnType<typeof spotOf>): boolean {
    const { at, table, asks } = this, w = this.work!, since = Date.now() - this.since; const no = (): boolean => { this.ask?.close(); this.ask = null; return false; };
    if (this.picked || !(asks.source || asks.lang)) return no(); if (at.release && (at.exact || at.chosen) && (hit || (!table.done && since < 3000))) return no();
    if (offline() || !engineNow() || (!row && table.done) || (row && table.done && table.unheard && jobFor(w, row.key)?.stage === 'ready')) return no();
    const last = setsOf(w).last, own = habitOf(w), mine = (): (Lang | undefined)[] => [hit?.release.lang, own.lang, last?.lang, ...readingLangs()], from = { groups: last?.groups ?? [], edition: own.edition ?? ('main' as const), sourceId: last?.source };
    const all: InTongue[] = row ? this.waysBy(row, from) : [], say = row ? toAsk(asks, all, tongueOf(all.map((x) => x.lang), mine()).lang, table.done) : 'wait'; // (Others stood there while his language was not known to have it: he may be about to tap one, so it stays a question.)
    if (say === 'no') { this.ask?.draw(); if (!((this.ask?.offers() ?? 0) > 1)) return no(); }
    if (!this.ask && ((say === 'wait' && since < ASK_AFTER) || (!this.filed && since < 1500))) { clearTimeout(this.askTimer); this.askTimer = window.setTimeout(() => this.told(), (since < ASK_AFTER && this.filed ? ASK_AFTER : 1500) - since + 10); return true; }
    const now = (): ChapterRow | undefined => this.rows.rows.find((r) => r.key === at.chapter) ?? this.rows.volumes.find((r) => r.key === at.chapter) ?? table.row(at.chapter);
    if (!this.ask) this.ask = openAsk({ ...this.askOf(now, asks, from, mine), title: shownTitle(w), chapter: () => { const r = now(); return r ? chapterName(r) : null; }, dark: !!this.onClose, pick: (p) => { this.ask = null; this.picked = p; this.stand(); this.begin(); }, left: () => { this.ask = null; if (!this.closed) this.close(); } }); else this.ask.draw(); return true;
  }
  /** Inside the reader: a chapter his extension does not have. He is told so and picks, also when only one other has it.
   *  `told`: the page he tapped on has said already what is missing, and only one is left: that one is opened. */
  private askFor(row: ChapterRow, lang: Lang, go: (ways: Choice[], sourceId: string) => void, told = false): void {
    const run = this.run!, c = run.cur, asks = { source: true, lang: false }, from = { groups: c?.way.groups ?? [], edition: c?.way.edition ?? ('main' as const), ...(c ? { sourceId: run.sourceOf(c) } : {}) }; const live = (): ChapterRow => run.row(row.key) ?? row;
    const all = this.waysBy(row, from), one = all.filter((x) => readsAs(x.lang, lang)).flatMap((x) => x.ways.filter((u) => u.access === 'open').flatMap((u) => u.spots)); const take = (choice: Choice, id: string, kept?: Release): void => { this.exact = { key: row.key, release: kept ?? choice.releases[0] }; go([choice], id); };
    if (told && this.table.done && new Set(one.map((s) => s.sourceId)).size === 1) { take(onlyAt(one[0].choice, one[0].sourceId) ?? one[0].choice, one[0].sourceId); return; }
    // (Said only when it is so: it may not have answered yet, or have the chapter in another language alone.)
    const id = from.sourceId, lacks = (): string | null => {
      if (!id || !this.table.done) return null; const now = live(), say = { a: iso(this.table.faces.get(id)?.name ?? id), ch: iso(chapterHead(now)) };
      if (!uploadsIn(now).some((r) => r.places.some((p) => p.sourceId === id && (p.access ?? 'open') === 'open'))) return t('mrLacksAt', say);
      return this.waysBy(now, from).some((x) => readsAs(x.lang, lang) && x.ways.some((u) => u.access === 'open' && u.spots.some((s) => s.sourceId === id))) ? null : t('mrLacksAtIn', { ...say, lang: iso(langIn(lang)) });
    };
    this.ask?.close(); this.ask = openAsk({ ...this.askOf(live, asks, from, () => [lang]), lacks, title: shownTitle(this.work!), chapter: () => chapterName(live()), dark: true, pick: (p) => { this.ask = null; take(p.choice!, p.sourceId!, p.kept); }, left: () => { this.ask = null; } });
  }
  /** Goes to a chapter from the extension he reads from; when that one does not have it he is asked. `first`: done once it is known where it is read from. */
  private goOn(row: ChapterRow, ways: Choice[], page: number | 'kept', lang = this.run!.lang, first?: (sourceId?: string) => void): void {
    const run = this.run!, c = run.cur, id = c && this.hold ? run.sourceOf(c) : undefined, mine = !this.hold ? ways : id ? waysAt(ways, id) : [];
    if (mine.length) { first?.(mine[0].releases[0].places[0]?.sourceId); void this.open(row, mine, page); } else this.askFor(row, lang, (w, from) => { first?.(from); void this.open(row, w, page, from); });
  }
  /** Another chapter, or this one from its beginning: what is on the screen stays until its first page can be shown. */
  private async open(row: ChapterRow, ways: Choice[], page: number | 'end' | 'kept' | Reached, prefer?: string): Promise<void> {
    const run = this.run!; if (!ways.length || (run.opening && run.opening.row.key === row.key && run.prefer === prefer)) return; this.leave(); this.wait(row); this.looking = null;
    // (Where he was in it, whichever copy that was: noted for the chapter.)
    if (page === 'kept' || (typeof page === 'object' && page.pages === undefined)) { const me = (this.looking = {}), was = (await placesIn(this.work!).catch(() => null))?.get(row.key); if (this.closed || this.looking !== me) return; this.looking = null; page = page === 'kept' ? was ?? 0 : was?.page === page.page ? was : page; }
    this.wanted = page; run.prefer = prefer; this.jump = true;
    const there = chapterOpens(); let ok = false; try { ok = await run.open(row, ways, page); } finally { if (ok && run.cur) void run.source.size(run.indexOf(run.cur, run.page)).then(there, there); else there(); } if (this.closed || (!ok && run.unread?.row !== row)) return; run.prefer = undefined; this.jump = false; if (ok) this.last(run.cur!); else this.lost(run.unread!);
  }
  /** What was read last, to go on from there another day. */
  private last(c: RunChapter): void {
    if (this.hidden(c)) return; const whole = this.rows.rows.filter(isWhole), at = whole.findIndex((r) => r.key === c.row.key);
    sawRead(this.work!, { lang: c.way.lang, groups: c.way.groups, source: this.run!.sourceOf(c) ?? '' }, { lately: whole.slice(Math.max(0, at - 2), at + 1) });
  }
  /** Read without a trace: the app, the work, or the extension this chapter is from. */
  private hidden(c?: RunChapter | null): boolean { return isPrivate(this.work!, c ? this.run!.sourceOf(c) : undefined) || (!!c && isPrivate(this.work!, c.way.releases[0]?.id)); }
  private from(c: RunChapter): string { const id = this.run!.sourceOf(c) ?? ''; return this.table.faces.get(id)?.name ?? id; }

  /** The chapters on the screen are others now. */
  private changed(): void {
    const run = this.run!, jump = this.jump, c = run.cur, page = run.page; this.jump = false; if (!c) return; if (!this.viewer) { void this.first(); return; }
    this.quiet++; try { this.viewer.refresh(); if (jump) this.viewer.goTo(run.indexOf(c, page), run.off); } finally { this.quiet--; }
    if (jump) { this.unlay(); this.seen(true); } this.draw();
  }
  private starting = false;
  private async first(): Promise<void> {
    if (this.starting) return; this.starting = true; const run = this.run!, p = readerPrefs(), i = run.indexOf(run.cur!, run.page); const within = <T>(x: Promise<T>, ms: number): Promise<T | null> => Promise.race([x.catch(() => null), new Promise<null>((r) => { setTimeout(() => r(null), ms); })]);
    if (!this.own.mode && !p.mode && !isStrip(this.mode)) {
      // (Nobody said how: the slices of one strip are known by their shape.)
      const s = await within(run.source.size(i), 2500); if (this.closed) return;
      if (s && s.h / Math.max(1, s.w) >= 2) { const all = run.source.pages; await within(Promise.all([i + 1, i + 2].filter((k) => all[k]).map((k) => run.source.size(k))), 2000); if (this.closed) return; if (s.h / s.w >= 4 || looksLikeStrip(all.filter((x) => x.width && x.height).map((x) => ({ w: x.width!, h: x.height! })))) this.mode = 4; }
    }
    if (this.viewer || !run.cur) return; const self = this; this.quiet++;
    try {
      this.viewer = new ComicViewer({
        container: this.stage, source: run.source, before: () => (run.chapters[0] ? this.card('<', run.chapters[0]) : null), after: () => (run.last ? this.card('>', run.last) : null),
        between: (a, b) => { const x = run.byNo(a.chapter ?? 0), y = run.byNo(b.chapter ?? 0); return x && y && (readerPrefs().between || y.hole || y.passed.length || Object.keys(y.change).length) ? this.card('>', x) : null; },
        get room() { return self.room; }, onChange: ({ passed }) => { if (this.quiet) return; /* (Told when the slide has ended: every page turned past meanwhile counts as read, in its order.) */ for (const x of passed) this.run!.seen(x.pages, x.kind); this.seen(); }, failed: (page, retry, why) => this.lostPage(page, retry, why), onBackground: (edge) => { this.edge = edge === 'white' ? 'white' : edge === 'black' ? 'black' : this.edge; this.colour(); },
        onEdge: (dir) => run.step(dir), onMenu: () => { if (this.zonesOff) this.zonesOff(); else this.showBars(!this.bars); }, onLongPress: (x) => this.menu(x),
      }, this.mode, optionsOf(this.mode, p, this.own));
      this.viewer.goTo(run.indexOf(run.cur, run.page), run.off);
    } finally { this.quiet--; }
    (window as unknown as { __ktReader?: unknown }).__ktReader = { viewer: this.viewer, run, reader: this, prefs: readerPrefs, mode: () => this.mode };
    this.unlay(); if (this.phone) this.showBars(false); this.fit(); this.clock.turn(); this.awake(); this.seen(true); this.last(run.cur);
    if (!p.hinted && this.phone && (matchMedia('(pointer: coarse)').matches || (nativePlatform() === 'android'))) { setReaderPrefs({ hinted: true }); this.zones(); } else if (p.showMode) this.hint(`m${this.mode}`, t(MODE_NAME[this.mode]));
  }
  private edge: 'white' | 'black' = 'black'; private atKey = ''; private turns = 0; private tidyTimer = 0;
  private seen(first = false): void {
    const v = this.viewer!, run = this.run!; const key = `${v.itemKind}:${v.pagesShown.map((i) => run.source.pages[i]?.id).join()}`; const turned = key !== this.atKey; this.atKey = key;
    if (turned || first) { run.seen(v.pagesShown, v.itemKind); this.clock.turn(); if (v.itemKind === 'page') { this.note(); if (first) this.noted = 0; } if (turned && !first) { this.turns++; this.flash(); if (this.zonesOff) this.zonesOff(); } if (this.auto && !v.strip) this.play(); clearTimeout(this.tidyTimer); this.tidyTimer = window.setTimeout(() => this.tidy(), 420); }
    this.where();
  }
  private tidy(): void {
    const run = this.run; if (this.closed || !run || !this.viewer) return; if (run.tidy()) { this.quiet++; try { this.viewer.refresh(); } finally { this.quiet--; } }
    const live = new Set(run.chapters.map((c) => c.no)); /* (Emptied as it goes: a small picture of the next chapter that is kept for the next card still stands in this one, and would keep it, and the chapter before.) */ for (const [k, x] of [...this.cards]) if (!live.has(Number(k.slice(1)))) { x.el.replaceChildren(); this.cards.delete(k); } for (const c of [...this.finished]) if (!run.chapters.includes(c) || (run.cur !== c && !c.back && run.chapters.indexOf(c) < run.chapters.indexOf(run.cur!))) { this.finished.delete(c); void finishedReading(this.work!, c.row.key, c.way.lang).catch(() => undefined); }
  }

  /* ---------- the page between ---------- */
  private card(side: '<' | '>', c: RunChapter): HTMLElement { const k = `${side}${c.no}`; let x = this.cards.get(k); if (!x) this.cards.set(k, (x = side === '>' ? new Card(this.between, c, null) : new Card(this.between, null, c))); return x.el; }
  private get room(): number { return Math.max(320, ...[...this.cards.values()].map((c) => c.need)); }
  private host: BetweenHost | null = null;
  private get between(): BetweenHost { return (this.host ??= {
    run: () => this.run!, table: this.table, title: () => shownTitle(this.work!), strip: () => isStrip(this.mode), rtl: () => this.mode === 2, goOn: () => (this.asks.lang ? null : this.own.goOn),
    setGoOn: (l) => { this.own = setOwn(this.work!, { goOn: l }); const run = this.run!; run.rethink(); if (l) void run.reach(1); this.draw(); },
    inLang: (row, l) => {
      const run = this.run!, c = run.cur!, dir = this.after(row, c.row) ? 1 : -1, ways = waysToRead(row, this.rows.rows, { lang: l, groups: c.way.groups, edition: c.way.edition }, this.around()), mine = this.hold ? waysAt(ways, run.sourceOf(c) ?? '') : ways;
      const go = (w: Choice[]): void => { if (this.asks.lang) this.speak(l, w[0].releases[0].places[0]?.sourceId); void run.other(row, w, dir); }; if (mine.length) go(mine); else this.askFor(row, l, go, true);
    },
    ask: (row, dir) => {
      const run = this.run!, c = (dir > 0 ? run.last : run.chapters[0]) ?? run.cur!, from = { groups: c.way.groups, edition: c.way.edition, sourceId: run.sourceOf(c) }; const of = this.askOf(() => run.row(row.key) ?? row, this.asks, from, () => [run.lang, ...readingLangs()]);
      const pick = (p: Picked): void => { if (!p.choice) return; if (this.asks.lang) this.speak(p.lang, p.sourceId); this.exact = { key: row.key, release: p.kept ?? p.choice.releases[0] }; void run.other(row, [p.choice], dir); };
      return new AskList({ ...of, pick, most: 4, all: () => { this.ask?.close(); this.ask = openAsk({ ...of, title: shownTitle(this.work!), chapter: () => chapterName(row), dark: true, pick: (p) => { this.ask = null; pick(p); }, left: () => { this.ask = null; } }); } });
    },
    open: (row, ways) => this.goOn(row, ways, 0), choose: (c) => this.releases(c), again: (dir) => this.run!.again(dir), why: (c) => this.whyOf(c), outside: (_row, c) => void openExternal(c.releases[0]?.places[0]?.url ?? ''),
    wished: (row) => this.wishes.some((w) => w.lang === this.run!.lang && (row ? w.key === row.key : !w.key)), work: (key) => { this.close(true); navigate(`/manga/work/${encodeURIComponent(key)}`); }, leave: () => this.close(), carries: (id, l) => this.mirrors.get(`${id}|${langTag(l)}`),
    wish: (row) => {
      const w = this.work!, wish: Omit<Wish, 'at'> = { lang: this.run!.lang, ...(row ? { key: row.key } : { from: Math.floor(Math.max(0, ...this.rows.rows.map((r) => r.number ?? 0))) }) }; const had = this.wishes.find((x) => x.lang === wish.lang && x.key === wish.key);
      void (had ? unwish(w.key, had) : wishFor(w, wish)).then((o) => { this.wishes = o?.wishes ?? []; this.draw(); if (!had) toast(t('mrWillTell')); }).catch(() => toast(t('mrPageFailed'), 'error'));
    },
  }); }
  private after(a: ChapterRow, b: ChapterRow): boolean { const l = this.rows.rows, i = l.findIndex((r) => r.key === a.key), j = l.findIndex((r) => r.key === b.key); return i >= 0 && j >= 0 ? i > j : a.order > b.order; }

  /* ---------- what cannot be had ---------- */
  private words(e: PageError): { title: string; note: string | null } { return pageWhy(e, this.table.faces.get(e.detail.sourceId ?? '')?.name); }
  /** How many other extensions have it. */
  private others(c: RunChapter, not?: string): number { return new Set(this.run!.waysOf(c).flatMap((w) => w.releases[0].places.map((p) => p.sourceId)).filter((id) => id !== not && !this.run!.waiting.has(id))).size; }
  private whyOf(c: RunChapter): HTMLElement {
    const e = c.why ?? new PageError('gone'), run = this.run!; const again = (): void => { if (run.unread === c) void this.open(c.row, c.ways, this.wanted); else run.again(run.wait(-1) === c ? -1 : 1); };
    if (e.why === 'needs-page' && e.detail.sourceId) { const n = this.others(c, e.detail.sourceId); return siteBlock(this.siteOf(e), () => void this.pass(c, e, again), n ? { n, take: () => this.releases(c) } : undefined); }
    const w = this.words(e); return block(e.why === 'offline' ? 'cloudOff' : 'info', w.title, w.note, action(t('tryAgain'), again, e.why === 'offline' ? 'tonal' : 'primary', 'refresh'), action(t('mrChoose'), () => this.releases(c)));
  }
  private siteOf(e: PageError): string { return siteOf(e, this.table.faces.get(e.detail.sourceId ?? '')?.name); }
  /** The site's own page is shown and the reader passes its check; then what was asked is asked again, once. */
  private async pass(c: RunChapter, e: PageError, then: () => void): Promise<void> {
    const id = e.detail.sourceId!, engine = engineNow(), run = this.run!, f = this.table.faces.get(id); const url = [...(c.ways.length ? c.ways : [c.way])].flatMap((w) => w.releases.flatMap((r) => r.places)).find((p) => p.sourceId === id)?.url; if (!engine || !url) return; const n = this.others(c, id); this.passing = true;
    try {
      const l = await readThroughSite({ source: { id, name: f?.name ?? id, home: f?.home ?? '' }, error: new EngineError('needs-page', e.message, { ...(e.detail.url ? { url: e.detail.url } : {}) }), call: async () => engine.pages(id, url, undefined, await rowKept(keysOf(this.work!), id, url)), ...(n ? { others: { n, take: () => this.releases(c) } } : {}), engine });
      if (this.closed || !l) return; run.waiting.delete(id); this.got = { key: `${id}|${url}`, list: l.map((p) => p.src) }; run.retryLost(); then();
    } catch (x) { toast(this.words(errorOf(x, id)).title, 'error', 5000); } finally { this.passing = false; darkSheets(); }
  }
  private passing = false;
  /** A site let the reader through whose page was opened elsewhere (from the menu, for another extension of it): what it
   *  held back here comes by itself. */
  private letIn(stands: (address: string) => boolean): void {
    const run = this.run; if (this.closed || this.passing || !run) return; const ids = [...run.waiting].filter(([id, x]) => stands(x.url ?? '') || stands(this.table.faces.get(id)?.home ?? '')).map(([id]) => id); if (!ids.length) return;
    for (const id of ids) run.waiting.delete(id); const u = run.unread; if (u) { if (!run.opening) void this.open(u.row, u.ways, this.wanted); } else for (const p of run.retryLost()) this.viewer?.retry(p.index);
  }
  /** In the place of a page that did not come. */
  private lostPage(page: number, retry: () => void, why: unknown): HTMLElement {
    const run = this.run!, c = run.chapterAt(page), e = why instanceof PageError ? why : errorOf(why); const all = (): void => { run.source.anew(page); const l = run.retryLost(); if (!l.some((p) => p.index === page)) retry(); for (const p of l) this.viewer?.retry(p.index); };
    if (e.why === 'needs-page' && c && e.detail.sourceId) { const n = this.others(c, e.detail.sourceId); return h('div', { class: 'mr-lost cm-lost-card' }, siteBlock(this.siteOf(e), () => void this.pass(c, e, all), n ? { n, take: () => this.releases(c) } : undefined)); }
    const w = this.words(e), at = run.source.pages[page]?.at ?? page; return h('div', { class: 'mr-lost cm-lost-card' }, h('p', { dir: 'auto' }, t('mrLostPage', { n: num(at + 1) })), h('small', { dir: 'auto' }, w.note ?? w.title), h('div', { class: 'mr-acts' }, action(t('tryAgain'), all, e.why === 'offline' ? 'tonal' : 'primary', 'refresh'), c && !c.file ? action(t('mrChoose'), () => this.releases(c)) : null));
  }
  private wait(row: ChapterRow | null): void { this.say(h('div', { class: 'mr-say', role: 'status' }, h('i', { class: 'mr-spin' }), row ? h('p', { class: 'mr-say-main', dir: 'auto' }, chapterName(row)) : null, h('p', { class: 'mr-say-note' }, t(row ? 'mrGetting' : 'mrFinding'))), true); if (row && !this.run?.cur) this.titleEl.textContent = chapterName(row); }
  private lost(c: RunChapter): void { const el = this.whyOf(c); if (this.titleEl.textContent !== chapterName(c.row)) el.prepend(h('p', { class: 'mr-label', dir: 'auto' }, chapterName(c.row))); const cur = this.run!.cur; if (cur && this.viewer) el.append(action(t('mrBackTo', { ch: iso(chapterHead(cur.row)) }), () => this.unlay())); this.say(el); this.draw(); }
  private say(el: HTMLElement, waits = false): void { if (!waits) { this.ask?.close(); this.ask = null; this.stand(); } this.lay.replaceChildren(el); this.lay.hidden = false; this.showBars(true); this.where(); }
  private unlay(): void { this.lay.hidden = true; this.lay.replaceChildren(); if (this.run) this.run.unread = null; this.hush(); }
  private asleep: Animation[] = []; private hushTimer = 0;
  /** What moves on the pages under this one for longer than a moment stands still while one reads: every frame was worked out anew for it. */
  private hush(): void { clearTimeout(this.hushTimer); this.hushTimer = 0; if (this.closed || !this.lay.hidden) return; for (const a of document.getAnimations()) { const e = a.effect as KeyframeEffect | null; if (a.playState === 'running' && Number(e?.getComputedTiming().endTime) - Number(a.currentTime) > 1000 && e?.target?.closest('#app')) { a.pause(); this.asleep.push(a); } } }

  /* ---------- what is remembered ---------- */
  private noteTimer = 0; private noted = 0; private histAt = 0;
  /** Left, or out of sight, maybe in the middle of a turn: the page turned to is the place kept. */
  private leave(): void { this.viewer?.flush(); this.note('leave'); }
  /** Where he is: kept at once (the opening is no turn: the first one after it does not wait), or when quick turning stops;
   *  the history is written every few seconds and when a chapter, or the reader, is left. */
  private note(how: 'turn' | 'now' | 'leave' = 'turn'): void {
    clearTimeout(this.noteTimer); const at = Date.now(); if (how === 'turn' && at - this.noted < 400) { this.noteTimer = window.setTimeout(() => this.note('now'), 400 - (at - this.noted)); return; }
    const c = this.run?.cur, w = this.work; if (!c?.pages || !w || c.back || !this.viewer) return; const releaseId = c.way.releases[0].id; if (this.hidden(c)) return; const page = this.run!.page, pages = c.pages.pages.length, off = this.viewer.offset(); this.noted = at;
    if (!c.done) savePlace(w, c.row, { releaseId, page, pages, off }); if ((page + 1) / pages > 0.25) this.fetchNext(c); if (how !== 'leave' && at - this.histAt < 5000) return; this.histAt = at;
    quietly(noteReading(w, { key: c.row.key, number: c.row.number, title: c.row.title, lang: c.way.lang, releaseId, page, pages, off, seconds: this.clock.take(), ...(c.done ? { done: true } : {}) }));
  }
  /** The chapters after this one put in the downloads, when he wants that: once for a chapter, and again when all are listed. */
  private nextOf = '';
  private fetchNext(c: RunChapter): void { const k = `${c.row.key} ${this.table.done}`; if (this.nextOf === k) return; this.nextOf = k; quietly(readOn(this.work!, this.rows, c.row.key, c.way.lang)); }
  private done(c: RunChapter, last: boolean): void {
    const w = this.work!, id = c.way.releases[0].id, pages = c.pages!.pages.length; if (this.hidden(c)) return; this.finished.add(c); const row = this.rows.rows.find((r) => r.key === c.row.key) ?? c.row;
    quietly(chapterFinished(w, this.rows, row, { releaseId: id, pages, last: last && this.table.done }).then(() => { const e = libraryEntry(w); return e ? recount(e, this.run!.lang, undefined, this.rows) : undefined; }));
    this.histAt = Date.now(); quietly(noteReading(w, { key: row.key, number: row.number, title: row.title, lang: c.way.lang, releaseId: id, page: pages - 1, pages, seconds: this.clock.take(), done: true }));
  }
  private isMarked(r: ChapterRow): boolean { return !!this.info.marks?.includes(r.key); }
  private mark(): void { const c = this.run?.cur; if (!c) return; const on = !this.isMarked(c.row); this.hint(on ? 'markOn' : 'mark', t(on ? 'mrMarked' : 'mrUnmarked')); void toggleMark(this.work!.key, c.row.key, on).then((i) => { this.info = i; this.draw(); }).catch(() => undefined); }

  /* ---------- the bars ---------- */
  private build(): void {
    const b = this.b, say = (k: string, el: HTMLButtonElement): HTMLButtonElement => (b[k] = el); const pc = isPc();
    const title = h('button', { type: 'button', class: 'mr-title', onclick: () => this.releases() }, this.titleEl, this.subEl);
    this.top = h('header', { class: 'mr-top' }, btn('back', t('back'), () => this.close(), 'mr-back'), title, ...(pc ? [h('span', { class: 'mr-gap' }), say('pairs', btn('pairs', t('mrTwo'), () => this.pairs())), say('crop', btn('crop', t('mrTrim'), () => this.crop()))] : []), say('mark', btn('mark', t('mrMark'), () => this.mark())), ...(pc ? [say('set', btn('tune', t('settings'), () => this.show('set'))), say('list', btn('list', t('mrChapters'), () => this.show('list')))] : []), say('more', btn('more', t('more'), (e) => this.more(e))));
    const slider = (up = false): HTMLInputElement => { const s = h('input', { type: 'range', class: `mr-slider ${up ? 'up' : ''}`, min: '1', max: '1', step: '1', value: '1', 'aria-label': t('mrPageOfChapter') }) as HTMLInputElement; s.addEventListener('input', () => this.slide(s)); s.addEventListener('change', () => this.slid()); this.sliders.push(s); return s; };
    const n = (): HTMLElement => { const x = h('span', { class: 'mr-n' }); this.nums.push(x); return x; };
    const tool = (k: string, ic: string, label: Key, run: () => void): HTMLElement => say(k, h('button', { type: 'button', 'data-g': ic, onclick: run }, glyph(ic), h('span', null, t(label))) as HTMLButtonElement);
    this.foot = h('footer', { class: 'mr-foot' }, h('div', { class: 'mr-seek' }, say('left', btn('skipL', '', () => this.sibling(this.mode === 2 ? 1 : -1))), h('div', { class: 'mr-pill' }, n(), slider(), n()), say('right', btn('skipR', '', () => this.sibling(this.mode === 2 ? -1 : 1)))),
      pc ? null : h('div', { class: 'mr-tools' }, tool('list', 'list', 'mrChapters', () => this.show('list')), tool('mode', 'm2', 'mrModeShort', () => this.modes()), tool('crop', 'crop', 'mrTrimShort', () => this.crop()), ...((nativePlatform() === 'android') || !pc ? [tool('turn', 'turn', 'mrTurnShort', () => this.turns2())] : []), tool('set', 'tune', 'settings', () => this.show('set'))));
    this.rail.append(n(), slider(true), n()); this.stage.append(this.tint, this.dim); this.root.append(this.stage, this.flashEl, this.lay, this.pnum, this.tip, this.rail, this.top, this.foot, this.side);
  }
  private showBars(on: boolean): void {
    this.bars = on || !this.lay.hidden; this.root.classList.toggle('immersive', !this.bars); for (const el of [this.top, this.foot, this.rail]) el.inert = !this.bars; if (!this.bars && this.root.contains(document.activeElement) && document.activeElement !== this.root && !this.side.contains(document.activeElement)) this.root.focus({ preventScroll: true });
    // (With «full screen» off the phone's bars stay, and the window between them.)
    const p = readerPrefs(); if (this.phone) { if (p.full) sysBars.hold(this.bars); else sysBars.end(); } const keys = p.volume && !this.bars; if (keys !== this.volKeys && nativePlatform() === 'android') { this.volKeys = keys; quietly(plug()?.playerKeys?.({ on: keys })); } this.number();
  }
  private volKeys = false;
  /** The page's number, there while the bars are away. */
  private number(): void { this.pnum.hidden = this.bars || !readerPrefs().number || !!this.zonesOff || this.viewer?.itemKind !== 'page' || !this.lay.hidden || !this.run?.cur?.pages; }
  private slideTimer = 0; private sliding: HTMLInputElement | null = null;
  /** The slider under a finger: the number goes along, and the page is gone to where it is let go, or rests a moment. (Every page
   *  passed on the way was asked for before, and given up again.) */
  private slide(s: HTMLInputElement): void {
    const all = this.run?.cur?.pages?.pages.length; if (!all || !this.viewer) return; this.sliding = s; this.seek(Number(s.value), num(Number(s.value)), all);
    clearTimeout(this.slideTimer); this.slideTimer = window.setTimeout(() => this.slid(), 200);
  }
  private slid(): void { clearTimeout(this.slideTimer); this.slideTimer = 0; const s = this.sliding, c = this.run?.cur; this.sliding = null; if (!s || this.closed || !c?.pages || !this.viewer) return; this.viewer.goTo(this.run!.indexOf(c, Number(s.value) - 1)); this.where(); }
  /** The sliders and the numbers beside them. */
  private seek(at: number, label: string, all: number): void {
    const rtl = this.mode === 2; this.sliders.forEach((s) => { s.max = String(all); s.disabled = all < 2; if (!s.classList.contains('up')) s.dir = rtl ? 'rtl' : 'ltr'; if (s !== this.sliding) s.value = String(at); this.fill(s, at, all); s.setAttribute('aria-valuetext', t('mrPageOf', { n: label, all: num(all) })); });
    const [a, z, up, dn] = this.nums; setText(a, rtl ? num(all) : label); setText(z, rtl ? label : num(all)); setText(up, label); setText(dn, num(all));
  }
  private fill(s: HTMLInputElement, v: number, max: number): void { s.style.setProperty('--p', `${max > 1 ? ((v - 1) / (max - 1)) * 100 : 100}%`); }
  /** The chapter beside this one, at its first page. */
  private sibling(dir: 1 | -1): void {
    const run = this.run, c = run?.cur; if (!run || !c || run.opening || !this.viewer) return; const n = run.chapters[run.chapters.indexOf(c) + dir]; if (n) { this.viewer.goTo(run.indexOf(n, 0)); return; }
    const o = run.onward(c, dir); if (o.kind === 'chapter') void this.open(o.row, o.ways, 0); else if (dir > 0) this.viewer.goLast(); else this.viewer.goFirst();
  }
  private drawTimer = 0; private sizes = 0;
  /** Something changed: everything that names it is drawn again, once for many changes. */
  private soon(ms = 60): void { if (this.closed || (this.drawTimer && this.drawIn <= ms)) return; clearTimeout(this.drawTimer); this.drawIn = ms; this.drawTimer = window.setTimeout(() => { this.drawTimer = 0; this.draw(); }, ms); }
  private drawIn = 0;
  private draw(): void { if (this.closed) return; /* (Not while a page is under the finger, or slides.) */ if (this.viewer && !this.viewer.idle) { this.soon(); return; } if (this.run && this.viewer) { const room = this.room; for (const c of this.cards.values()) c.update(); this.measure(this.viewer.strip && this.room !== room); } this.where(); this.panel?.draw(); if (this.viewer) this.ask?.draw(); }
  private sizeTimer = 0;
  /** Pages came ahead of being shown: their places get their true height, once for many (what is near the screen does not wait for it). */
  private sized(): void { if (!this.sizeTimer && !this.closed) this.sizeTimer = window.setTimeout(() => { this.sizeTimer = 0; if (!this.closed) this.measure(); }, 300); }
  private measure(anyway = false): void { const known = this.run!.source.pages.reduce((n, p) => n + (p.width ? 1 : 0), 0); if (known !== this.sizes || anyway) this.viewer?.sizesChanged(); this.sizes = known; }
  private where(): void {
    const run = this.run, c = run?.cur, b = this.b; b.left.setAttribute('aria-label', t(this.mode === 2 ? 'mrNext' : 'mrPrev')); b.right.setAttribute('aria-label', t(this.mode === 2 ? 'mrPrev' : 'mrNext')); b.left.title = b.left.getAttribute('aria-label')!; b.right.title = b.right.getAttribute('aria-label')!;
    if (b.mode) { setGlyph(b.mode, `m${this.mode}`); } const p = readerPrefs(), strip = isStrip(this.mode); b.crop?.setAttribute('aria-pressed', String(p[cropKey(this.mode)])); if (b.pairs) { b.pairs.hidden = strip; b.pairs.setAttribute('aria-pressed', String(p.dual !== 'never')); } this.root.classList.toggle('no-cut', this.phone && !p.cutout);
    const down = this.mode >= 3 && p.rail !== 'foot'; this.rail.hidden = !down || !c?.pages; this.rail.dataset.side = p.rail; this.rail.style.setProperty('--rail', String(p.railHeight)); if (!c?.pages) { this.foot.hidden = !this.viewer; return; } this.foot.hidden = false;
    const name = chapterName(c.row); if (this.titleEl.textContent !== name) this.titleEl.textContent = name; const own = c.file ? t('mrOnDevice') : this.from(c), sub = [own, langName(c.way.lang), groupsLine(c.way.groups, own), this.hidden(c) ? '~' : ''].join('|');
    if (this.subEl.dataset.k !== sub) { this.subEl.dataset.k = sub; const f = this.table.faces.get(run!.sourceOf(c) ?? ''); this.subEl.replaceChildren(...(this.hidden(c) ? [glyph('mask')] : []), c.file ? glyph('download') : face(f ?? { name: own || '?' }), h('span', null, lines(own && iso(own), langFact(c.way.lang), groupsLine(c.way.groups, own)))); this.subEl.parentElement!.setAttribute('aria-label', `${name}, ${own}, ${langName(c.way.lang)}. ${t('mrWays')}`); }
    setGlyph(b.mark, this.isMarked(c.row) ? 'markOn' : 'mark'); b.mark.setAttribute('aria-pressed', String(this.isMarked(c.row)));
    const all = c.pages.pages.length, shown = (this.viewer?.pagesShown ?? []).map((i) => run!.source.pages[i]).filter((x) => x?.chapter === c.no).map((x) => x.at + 1), at = shown.length ? Math.max(...shown) : run!.page + 1, label = shown.length > 1 ? `${num(Math.min(...shown))}–${num(at)}` : num(at);
    if (!this.sliding) this.seek(at, label, all);
    this.number(); setText(this.pnum, `${label} / ${num(all)}`);
  }
  private tipTimer = 0;
  /** What no passing note may lie on: the bars, the panel at the side, a sheet that is open. */
  private controls = (): HTMLElement[] => { const sheets = [...document.querySelectorAll<HTMLElement>('.sheet:not(.as-menu)')]; return sheets.length ? sheets : [...document.querySelectorAll<HTMLElement>('.mr-root :is(.mr-top, .mr-foot, .mr-rail, .mr-side), .kt-minibar')]; };
  private tipOff: (() => void) | null = null;
  private hint(ic: string, text: string): void { this.tip.replaceChildren(glyph(ic), h('span', { dir: 'auto' }, text)); this.tip.classList.add('in'); this.tipOff?.(); this.tipOff = standClear(this.tip, () => [...this.controls(), ...document.querySelectorAll<HTMLElement>('body > .toast')], () => !this.closed && this.tip.classList.contains('in')); clearTimeout(this.tipTimer); this.tipTimer = window.setTimeout(() => this.tip.classList.remove('in'), 1800); }

  /* ---------- how it is read ---------- */
  private fit(): void { const v = this.viewer; if (!v) return; if (!this.quiet) v.flush(); this.quiet++; try { v.set(this.mode, optionsOf(this.mode, readerPrefs(), this.own)); } finally { this.quiet--; } this.sizes = -1; this.draw(); }
  private setMode(m: Mode): void { if (this.mode !== m) { this.mode = m; this.own = setOwn(this.work!, { mode: m }); this.stopAuto(); this.fit(); } this.hint(`m${m}`, t(MODE_NAME[m])); }
  private pairs(): void { const on = readerPrefs().dual === 'never'; setReaderPrefs({ dual: on ? 'always' : 'never' }); this.hint('pairs', t(on ? 'mrTwoOn' : 'mrTwoOff')); }
  private crop(): void { const k = cropKey(this.mode), on = !readerPrefs()[k]; setReaderPrefs({ [k]: on }); this.hint('crop', t(on ? 'mrTrimOn' : 'mrTrimOff')); }
  private settled(patch: Partial<ReaderPrefs>): void {
    const k = Object.keys(patch) as (keyof ReaderPrefs)[], has = (...x: (keyof ReaderPrefs)[]): boolean => x.some((y) => k.includes(y)); if (has('hinted')) return;
    if (has('mode') && !this.own.mode && this.work) this.mode = modeFor(this.work); if (has('awake')) this.awake(); if (has('turn')) this.turn(); if (has('volume', 'full')) this.showBars(this.bars); if (has('skipRead', 'skipOut')) this.run?.rethink();
    if (has('background', 'bright', 'brightness', 'tint', 'tintR', 'tintG', 'tintB', 'tintA', 'tintBlend', 'grey', 'invertColours')) this.colour(); if (has('autoSpeed') && this.auto) this.play();
    if (has('between') && this.viewer) { this.quiet++; try { this.viewer.refresh(); } finally { this.quiet--; } } if (k.some((x) => !/^(?:bright|tint|grey|invertColours|auto|flash|rail|number|awake|turn$|volume|full|folders|showMode|ahead|skip|between)/.test(x))) this.fit(); else this.draw();
  }
  private colour(): void {
    const p = readerPrefs(), bg = p.background === 'auto' ? BG[this.edge] : BG[p.background], f: string[] = []; this.root.style.setProperty('--cm-bg', bg); this.root.style.setProperty('--cm-ink', bg === BG.white ? '#1b1b1f' : '#e8e8e8');
    if (p.grey) f.push('grayscale(1)'); if (p.invertColours) f.push('invert(1)'); const v = p.bright ? p.brightness : 0; this.dim.hidden = v >= 0; this.dim.style.background = '#000'; this.dim.style.opacity = v < 0 ? String(-v / 100) : '0';
    if (v > 0) { this.levels ??= deviceLevels(); if (this.levels) this.levels.setBrightness(Math.max(0.05, v / 100)); else f.push(`brightness(${(1 + v / 100).toFixed(2)})`); } else { this.levels?.restore(); this.levels = null; }
    this.root.style.setProperty('--cm-filter', f.join(' ') || 'none'); this.tint.hidden = !p.tint || !p.tintA; this.tint.style.background = `rgb(${p.tintR} ${p.tintG} ${p.tintB} / ${(p.tintA / 255).toFixed(3)})`; this.tint.style.mixBlendMode = p.tintBlend;
  }
  private flash(): void {
    const p = readerPrefs(); if (!p.flash || isStrip(this.mode) || this.turns % p.flashEvery) return; const show = (c: string, then: () => void): void => { this.flashEl.style.background = c; this.flashEl.hidden = false; setTimeout(then, p.flashMs); }; const off = (): void => { this.flashEl.hidden = true; };
    if (p.flashColour === 'both') show('#000', () => show('#fff', off)); else show(p.flashColour === 'white' ? '#fff' : '#000', off);
  }
  private wake: { release(): Promise<void> } | null = null;
  private awake(): void { const on = !this.closed && !!this.viewer && (readerPrefs().awake || this.auto); const p = plug(); if (p?.keepScreen) { quietly(p.keepScreen({ on })); return; } if (on && !this.wake) quietly((navigator as unknown as { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void>; addEventListener(e: string, f: () => void): void }> } }).wakeLock?.request('screen').then((w) => { this.wake = w; w.addEventListener('release', () => { this.wake = null; }); if (this.closed) quietly(w.release()); })); else if (!on && this.wake) { quietly(this.wake.release()); this.wake = null; } }
  private turned = false;
  private turn(): void {
    const to = this.own.turn ?? readerPrefs().turn, p = plug(), so = screen.orientation as unknown as { lock?(o: string): Promise<void>; unlock?(): void } | undefined; if (to === 'free' && !this.turned) return; this.turned = to !== 'free';
    if (p?.orientation) quietly(p.orientation(to === 'free' ? { to: 'auto', release: true } : { to })); else if (to === 'free') so?.unlock?.(); else quietly(so?.lock?.(({ portrait: 'portrait', landscape: 'landscape', 'portrait-lock': 'portrait-primary', 'landscape-lock': 'landscape-primary', 'portrait-reverse': 'portrait-secondary', 'landscape-reverse': 'landscape-secondary' } as const)[to]));
  }
  /* it moves by itself */
  private frame = 0; private autoTimer = 0;
  private play(): void {
    cancelAnimationFrame(this.frame); clearTimeout(this.autoTimer); const v = this.viewer; if (!this.auto || !v || this.closed) return; const still = (): boolean => this.bars || !!this.zonesOff || !!document.querySelector('.sheet') || document.visibilityState === 'hidden' || v.zoom > 1.01;
    if (v.strip) { let was = performance.now(); const go = (at: number): void => { if (!this.auto || this.closed) return; const dt = Math.min(100, at - was); was = at; if (!still() && !v.creep((v.el.clientHeight * dt) / (readerPrefs().autoSpeed * 1000))) { if (this.run!.onward(this.run!.last!, 1).kind !== 'chapter' && !this.run!.wait(1)) { this.stopAuto(); return; } this.run!.step(1); } this.frame = requestAnimationFrame(go); }; this.frame = requestAnimationFrame(go); return; }
    this.autoTimer = window.setTimeout(() => { if (still()) { this.play(); return; } if (v.itemKind === 'after' && !this.run!.wait(1)) { this.stopAuto(); return; } v.step(1, { pan: false }); this.play(); }, readerPrefs().autoSpeed * 1000);
  }
  private setAuto(on: boolean): void { this.auto = on; this.awake(); if (on) { this.play(); if (this.phone) { this.panel?.close(); this.showBars(false); this.hint('play', t('mrAutoOn')); } else this.showBars(false); } else this.stopAuto(); }
  private stopAuto(): void { this.auto = false; cancelAnimationFrame(this.frame); clearTimeout(this.autoTimer); this.awake(); }

  /** Where a tap does what, drawn over the page. */
  private zonesOff: (() => void) | null = null;
  private zones(): void {
    this.zonesOff?.(); const v = this.viewer; if (!v) return; const pc = (n: number): string => `${n * 100}%`; const z = v.zones(); const free = (x: number, y: number): boolean => !z.some(({ r: [a, b, c, d] }) => x >= a && x < c && y >= b && y < d);
    const spot = [[0.5, 0.5], [0.5, 0.16], [0.5, 0.84], [0.16, 0.5], [0.84, 0.5]].find(([x, y]) => free(x, y)); const el = h('div', { class: 'cm-zones', role: 'button', tabindex: '-1', 'aria-label': t('mrZonesHint') }, ...z.map((x) => h('div', { class: 'cm-zone', 'data-step': stepOf(x.a, v.rtl) > 0 ? 'next' : 'prev', style: { left: pc(x.r[0]), top: pc(x.r[1]), width: pc(x.r[2] - x.r[0]), height: pc(x.r[3] - x.r[1]) } }, h('span', null, t(stepOf(x.a, v.rtl) > 0 ? 'mrZNext' : 'mrZPrev')))), spot ? h('div', { class: 'cm-zone-menu', style: { left: pc(spot[0]), top: pc(spot[1]) } }, h('span', null, t('mrZMenu'))) : null, h('p', { class: 'cm-zones-hint' }, t('mrZonesHint')));
    const box = h('div', { class: 'mr-zones' }, el); const timer = window.setTimeout(() => off(), 6000); const off = (): void => { clearTimeout(timer); box.remove(); if (this.zonesOff === off) { this.zonesOff = null; this.root.classList.remove('cm-zones-up'); this.where(); } }; this.zonesOff = off; el.addEventListener('pointerdown', (e) => { e.stopPropagation(); }); el.addEventListener('click', (e) => { e.stopPropagation(); off(); }); this.stage.append(box); this.root.classList.add('cm-zones-up'); this.where();
  }

  /* ---------- sheets and the panel ---------- */
  /** The panel at the side on a computer, a sheet on a phone. */
  private put(kind: Panel, title: string, body: HTMLElement, draw: () => void, ...tools: HTMLElement[]): void {
    if (isPc()) {
      this.panel?.close(); const off = pushLayer({ kind: 'overlay', back: () => { close(); return true; }, on: () => !this.side.hidden, name: 'manga-reader-panel' }); const close = (): void => { off(); if (this.panel !== me) return; this.panel = null; const had = this.side.contains(document.activeElement); this.side.hidden = true; this.side.replaceChildren(); this.root.classList.remove('sided'); if (had) this.root.focus({ preventScroll: true }); this.press(); };
      const me = { kind, close, draw }; this.panel = me; this.side.replaceChildren(h('div', { class: 'mr-side-head' }, h('h3', null, title), ...tools, btn('close', t('close'), close)), h('div', { class: 'mr-side-body' }, body)); this.side.setAttribute('aria-label', title); this.side.hidden = false; this.root.classList.add('sided'); this.press(); return;
    }
    const sh = openSheet(title, t('close'), { stack: this.panel?.kind === 'list', onClose: () => { if (this.panel === me) this.panel = null; } }); sh.el.classList.add('mr-dark', 'mr-sheet'); if (tools.length) sh.el.querySelector('.sheet-head h3')?.after(...tools); sh.body.append(body); const me = { kind, close: () => sh.close(), draw }; this.panel = me;
  }
  private press(): void { for (const k of ['set', 'list'] as const) if (isPc()) this.b[k]?.setAttribute('aria-pressed', String(this.panel?.kind === k)); }
  private show(kind: 'list' | 'set'): void {
    if (this.panel?.kind === kind) { this.panel.close(); return; } if (!this.work || !this.run) return;
    if (kind === 'set') { this.put('set', t('settings'), settingsPanel(this.settings), () => undefined); return; }
    // (Asked for every row of a list of a thousand: the marks and the files are looked up once for all of them.)
    const w = this.work, run = this.run; let marks = marksFor(w, this.rows), files = new Map<string, MangaJob[]>(); const look = (): void => { marks = marksFor(w, this.rows); files = new Map(); for (const j of jobsOf(w)) { const l = files.get(j.chapterKey); if (l) l.push(j); else files.set(j.chapterKey, [j]); } };
    const list = new ChapterList({
      rows: () => this.rows.rows, volumes: () => this.rows.volumes, faces: this.table.faces, now: () => (run.cur ? { key: run.cur.row.key, lang: run.cur.way.lang, page: run.page, pages: run.cur.pages?.pages.length ?? 0 } : null), langs: () => this.langs(), raw: (l) => isRaw(l, w),
      look, read: (r) => marks.isRead(r), marked: (r) => this.isMarked(r), canKeep: () => this.keeps, kept: (r, l) => { const mine = files.get(r.key)?.filter((x) => langMatch(x.release.lang, l) > 0), j = mine?.find((x) => x.stage === 'ready') ?? mine?.[0]; return !j ? null : j.stage === 'ready' ? 'ready' : j.total ? j.done / j.total : 0; },
      keep: (r, l) => { const plan = planOf(w, this.rows, [r], { title: shownTitle(w), prefs: { ...habitOf(w), lang: l } }); if (!plan.jobs.length) { toast(t('mrNoWays'), 'error'); return; } void addJobs(plan.jobs).then(() => this.soon()).catch(() => toast(t('mrPageFailed'), 'error')); },
      open: (r, l) => this.pickRow(r, l), releases: () => this.releases(), peek: (r, l) => this.peek(r, l),
    });
    const sort = btn('sort', t('mrOrder'), () => list.flip()); this.put('list', t(this.rows.parts ? 'mwPartsList' : 'mrChapters'), list.el, () => list.draw(), sort); list.draw(); requestAnimationFrame(() => list.toNow());
  }
  private keeps = false;
  /** Which extension shows whose uploads: worked out once for a list. */
  private carried: { of: ChapterTable; m: Mirrors } | null = null;
  private get mirrors(): Mirrors { const of = this.rows; if (this.carried?.of !== of) this.carried = { of, m: mirrorsOf(of) }; return this.carried.m; }
  private langs(): Lang[] {
    const n = new Map<Lang, number>(); for (const r of this.rows.rows.length ? this.rows.rows : this.rows.volumes) for (const l of new Set(uploadsIn(r).filter((x) => x.access !== 'gone').map((x) => langTag(x.lang)))) n.set(l, (n.get(l) ?? 0) + 1); const mine = [this.run!.lang, ...readingLangs()].map(langTag); const at = (l: Lang): number => { const i = mine.indexOf(l); return i < 0 ? 99 : i; };
    return [...n].sort((a, b) => at(a[0]) - at(b[0]) || b[1] - a[1]).map((x) => x[0]);
  }
  private pickRow(r: ChapterRow, lang: Lang): void {
    this.exact = null; const run = this.run!, same = langTag(lang) === langTag(run.lang), here = run.chapters.find((c) => c.row.key === r.key && langTag(c.way.lang) === langTag(lang)); if (this.phone) this.panel?.close(); if (here && this.viewer) { this.unlay(); if (here !== run.cur) this.viewer.goTo(run.indexOf(here, 0)); return; }
    const c = run.cur; const ways = waysToRead(r, this.rows.rows, { lang, groups: same && c ? c.way.groups : [], edition: c?.way.edition ?? 'main', ...(c ? { sourceId: run.sourceOf(c) } : {}) }, this.around()); if (!ways.length) { this.releases(null, r); return; } this.goOn(r, ways, 'kept', lang, same ? undefined : (id) => this.speak(lang, id));
  }
  /** A chapter's pages as small pictures, before it is opened. What is held of it already is not asked for again. */
  private peek(r: ChapterRow, lang: Lang, of?: { choice: Choice; sourceId: string }): void {
    const run = this.run!, w = this.work!, c = run.cur; const ways = [...waysToRead(r, this.rows.rows, { lang, groups: c?.way.groups ?? [], edition: c?.way.edition ?? 'main', ...(c ? { sourceId: run.sourceOf(c) } : {}) }, this.around()), ...choicesOf(r, this.around()).filter((x) => langTag(x.lang) === langTag(lang) && (x.access === 'locked' || x.access === 'external'))].filter((x) => langTag(x.lang) === langTag(of?.choice.lang ?? lang));
    const list = uploadsOf(of && !ways.some((x) => sameWay(x, of.choice)) ? [of.choice, ...ways] : ways, this.mirrors); void import('./peek').then(({ openPeek, sameRelease }) => {
      if (this.closed) return; const u = of && list.find((x) => sameRelease(of.choice.releases, x.spots.flatMap((s) => s.choice.releases))), s = u?.spots.find((x) => x.sourceId === of!.sourceId) ?? u?.spots[0];
      for (const x of run.chapters) if (x.row.key === r.key && !x.file) for (const [i, p] of x.pieces.entries()) { shelf.keepList(p.places[p.at].sourceId, p.places[p.at].url, p.srcs); for (const n of x.pages?.pages ?? []) if (n.piece === i && n.data) shelf.keepPicture(p.srcs[n.k], n.data); }
      openPeek({ work: w, row: r, name: chapterName(r), title: shownTitle(w), uploads: list, table: this.rows, face: (id) => this.table.faces.get(id) ?? { name: id }, ...(u && s ? { at: { upload: u, spot: s, chosen: true } } : {}), canKeep: this.keeps, dark: true, outside: (y, x) => { const f = this.table.faces.get(x.sourceId), at = webAt(x.choice.releases[0].places.find((p) => p.sourceId === x.sourceId)?.url, f?.home); if (at) void (y.access === 'locked' && f ? openSite({ id: f.id, name: f.name, home: f.home ?? '' }, at).catch(() => undefined) : openExternal(at)); }, read: (x, y, page) => this.readAt(r, x, y, page, sameRelease) });
    });
  }
  private readAt(r: ChapterRow, u: Upload, s: Spot, page: number | undefined, same: (a: readonly Release[], b: readonly Release[]) => boolean): void {
    const run = this.run!; if (this.phone) document.querySelectorAll<HTMLElement & { __close?: () => void }>('.sheet.mr-sheet').forEach((x) => x.__close?.());
    const here = run.chapters.find((c) => c.row.key === r.key && same(c.way.releases, s.choice.releases)); if (here && this.viewer) { this.unlay(); if (page !== undefined || here !== run.cur) this.viewer.goTo(run.indexOf(here, page ?? 0)); return; }
    const place = placeOf(this.work!); this.speak(u.lang, s.sourceId); const its = (this.hold && onlyAt(s.choice, s.sourceId)) || s.choice; this.exact = { key: r.key, release: its.releases[0] }; void this.open(r, this.hold ? [its] : [s.choice, ...waysToRead(r, this.rows.rows, { lang: u.lang, groups: u.groups, edition: u.edition, sourceId: s.sourceId }, this.around()).filter((x) => !same(x.releases, s.choice.releases))], page ?? (place && place.key === r.key && !place.done ? place.page : 'kept'), s.sourceId);
  }
  /** From here on the work is read in this language. */
  private speak(l: Lang, sourceId?: string): void { const run = this.run!; if (langTag(run.lang) === langTag(l)) return; run.lang = l; if (!isPrivate(this.work!, sourceId)) chooseLang(this.work!, l); }
  /** Every upload of a chapter by language, the ones that can be read here first, the best before the others. */
  private waysBy(r: ChapterRow, from: Pick<Choice, 'groups' | 'edition'> & { sourceId?: string }): { lang: Lang; ways: Upload[] }[] {
    const a = this.around(), all = choicesOf(r, a), tags = [...new Set(all.filter((x) => x.access !== 'gone').map((x) => langTag(x.lang)))], order = this.langs(); const at = (l: Lang): number => { const i = order.indexOf(l); return i < 0 ? 99 : i; };
    return tags.sort((p, q) => at(p) - at(q)).map((lang) => ({ lang, ways: uploadsOf([...waysToRead(r, this.rows.rows, { lang, ...from }, a).filter((w) => langTag(w.lang) === lang), ...all.filter((w) => langTag(w.lang) === lang && (w.access === 'locked' || w.access === 'external'))], this.mirrors) }));
  }
  /** Every release of a chapter: another one is read in its place, and the page stays. */
  private releases(c: RunChapter | null = this.run?.cur ?? null, only?: ChapterRow): void {
    const run = this.run; if (!run) return; const key = c?.row.key ?? only?.key; if (!key) return; const row = (): ChapterRow => this.rows.rows.find((r) => r.key === key) ?? this.rows.volumes.find((r) => r.key === key) ?? c?.row ?? only!; const live = (): RunChapter | null => (c ? run.byNo(c.no) ?? c : null);
    const list = new WaysList({
      faces: this.table.faces, asking: () => !this.table.done, now: () => { const x = live(); return x?.pages ? { way: x.way, lang: x.way.lang, ...(x.file ? { file: true } : { sourceId: run.sourceOf(x) }) } : null; },
      ways: () => { const x = live(); return this.waysBy(row(), { groups: x?.way.groups ?? [], edition: x?.way.edition ?? 'main', ...(x ? { sourceId: run.sourceOf(x) } : {}) }); },
      pick: (choice, sourceId) => void this.take(live(), row(), choice, sourceId), peek: (choice, sourceId) => this.peek(row(), choice.lang, { choice, sourceId }),
    });
    const bodyEl = h('div', null, h('p', { class: 'mr-note', dir: 'auto' }, chapterName(row())), list.el); this.put('ways', t('mrWays'), bodyEl, () => list.draw()); list.draw();
  }
  private async take(c: RunChapter | null, row: ChapterRow, choice: Choice, sourceId: string): Promise<void> {
    const run = this.run!, w = this.work!; this.exact = null; if (this.hold) choice = onlyAt(choice, sourceId) ?? choice; if (choice.access === 'external') { void openExternal(choice.releases[0].places.find((p) => p.sourceId === sourceId)?.url ?? choice.releases[0].places[0].url); return; } if (this.phone) this.panel?.close();
    // (The one that is read already.)
    if (c && !c.file && this.viewer && run.chapters.includes(c) && run.sourceOf(c) === sourceId && sameWay(c.way, choice)) { this.unlay(); return; }
    if (!isPrivate(w, sourceId)) { if (choice.groups[0]) preferGroup(w, choice.groups[0]); editSets(w, { hand: choice.groups.length ? undefined : sourceId }); sawRead(w, { lang: choice.lang, groups: choice.groups, source: sourceId }, { byHand: true }); } const rest = c && !this.hold ? run.waysOf(c, choice.lang).filter((x) => !sameWay(x, choice)) : [];
    if (!c || !run.chapters.includes(c) || !this.viewer) { this.speak(choice.lang, sourceId); await this.open(row, [choice, ...rest], c && c === run.unread ? this.wanted : 0, sourceId); return; }
    this.hint('refresh', t('mrChanging', { b: iso(this.table.faces.get(sourceId)?.name ?? sourceId) })); this.tip.classList.add('in'); clearTimeout(this.tipTimer); run.prefer = sourceId; const ok = await run.swap(c, [choice], 'hand'); run.prefer = undefined; if (this.closed) return;
    if (!ok) { this.tip.classList.remove('in'); toast(t('mrNotChanged', { b: iso(this.table.faces.get(sourceId)?.name ?? sourceId) }), 'error', 5000); return; }
    const n = run.byNo(c.no); if (n) n.ways = [choice, ...rest]; const other = langTag(run.lang) !== langTag(choice.lang); this.speak(choice.lang, sourceId); if (other) run.rethink(); this.hint('check', t('mrChanged', { b: iso(n ? this.from(n) : '') })); this.note('now'); this.draw();
  }
  private settings: SettingsHost = {
    mode: () => this.mode, setMode: (m) => this.setMode(m), own: () => this.own, setOwn: (p) => { this.own = setOwn(this.work!, p); if ('turn' in p) this.turn(); if ('shift' in p) this.fit(); }, auto: () => this.auto, setAuto: (on) => this.setAuto(on),
    showZones: () => { if (this.phone) this.panel?.close(); this.zones(); }, phone: this.phone,
  };
  private modes(): void { const sh = openSheet(t('mrMode'), t('close'), { stack: true }); sh.el.classList.add('mr-dark', 'mr-sheet'); sh.body.append(modeTiles(this.settings, () => sh.close()), h('p', { class: 'mr-kept' }, t('mrKept'))); }
  private turns2(): void {
    const own = this.own.turn ?? readerPrefs().turn; const sh = openSheet(t('mrTurnHere'), t('close'), { stack: true }); sh.el.classList.add('mr-dark', 'mr-sheet');
    sh.body.append(h('div', { class: 'dest-list mr-menu', role: 'radiogroup' }, ...TURNS.map((x) => h('button', { type: 'button', class: 'dest-row', role: 'radio', 'aria-checked': String(own === x), onclick: () => { sh.close(); this.settings.setOwn({ turn: x }); } }, h('span', { class: 'grow' }, t(TURN_NAME[x])), own === x ? glyph('check') : null))), h('p', { class: 'mr-kept' }, t('mrKept')));
  }
  private menu(x: Pressed): void {
    const run = this.run!, p = run.source.pages[x.page], c = run.chapterAt(x.page); if (!p || !c || p.state === 'error') return;
    const at = new MouseEvent('contextmenu', { clientX: x.x, clientY: x.y }); pageMenu({ work: this.work!, title: shownTitle(this.work!), chapter: chapterHead(c.row), page: p.at, piece: x.piece, blob: () => p.blob() }, at);
  }
  private more(e: MouseEvent): void {
    const w = this.work, run = this.run; const sh = openSheet(t('more'), t('close'), { stack: true, at: e, menu: true }); sh.el.classList.add('mr-dark'); const list = h('div', { class: 'dest-list mr-menu' }); sh.body.append(list); const row = (ic: string, label: string, go: () => void, on?: boolean): void => { list.append(h('button', { type: 'button', class: 'dest-row', ...(on === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': String(on) }), onclick: () => { sh.close(); go(); } }, glyph(ic), h('span', { class: 'grow' }, label), on ? glyph('check') : null)); };
    const c = run?.cur, page = this.viewer?.itemKind === 'page' ? this.viewer.pagesShown[0] : undefined;
    if (c && page !== undefined) row('images', t('mrThisPage'), () => this.menu({ page, piece: { crop: [0, 0, 1, 1], rotate: 0 }, x: e.clientX, y: e.clientY })); if (c) row('swap', t('mrWays'), () => this.releases());
    if (w && !libraryEntry(w)) row('plus', t('mrAdd'), () => { addToLibrary(w); toast(t('mrAdded')); void import('../../manga/doubles').then((m) => m.tidyDoubles()).catch(() => undefined); }); if (w) { const on = isPrivate(w); row('mask', t('mrPrivate'), () => { const kept = setPrivateWork(w, !on); this.hint('mask', t(!kept ? (on ? 'mlFull' : 'mrPrivateBrief') : on ? 'mrPrivateOff' : 'mrPrivateOn')); this.draw(); }, on); }
    if (c && !c.file) { const id = run!.sourceOf(c) ?? '', f = this.table.faces.get(id), url = c.way.releases[0]?.places.find((p) => p.sourceId === id)?.url; if (f && url) row('external', t('mrOnSite', { a: iso(f.name) }), () => void openSite({ id, name: f.name, home: f.home ?? '' }, /^https?:/.test(url) ? url : undefined).then(() => darkSheets())); }
    if (isPc()) row('fullscreen', t('mrFullPc'), () => this.full()); if (w && !this.onClose) row('books', t('mrToWork'), () => { this.close(true); navigate(`/manga/work/${encodeURIComponent(w.key)}`); });
  }
  private full(): void { if (document.fullscreenElement) quietly(document.exitFullscreen()); else { this.wentFull = true; quietly(document.documentElement.requestFullscreen?.()); } }
  private wentFull = false;

  /* ---------- the keyboard ---------- */
  private keys = (e: KeyboardEvent): void => {
    if (this.closed || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.sheet')) return; const el = e.target as HTMLElement, k = e.key, v = this.viewer;
    if (el.matches?.('textarea, select, [contenteditable], input:not([type=range], [type=checkbox])')) return; const moves = /^(?:Arrow|Page|Home|End)/.test(k), press = k === ' ' || k === 'Enter'; if ((this.side.contains(el) || el.matches?.('input[type=range]')) && (moves || press)) return; if (press && el.matches?.('button, summary, a, label, input')) return;
    if (this.zonesOff && (press || moves || k === 'Escape')) { this.zonesOff(); e.preventDefault(); e.stopImmediatePropagation(); return; } const run = this.run, c = run?.cur; let did = true; if (!this.lay.hidden && k !== 'Escape' && !/^Key[CSF]$/.test(e.code)) return;
    if (k === 'ArrowLeft' || k === 'ArrowRight') v?.step(stepOf(isHorizontal(this.mode) ? (k === 'ArrowLeft' ? 'left' : 'right') : k === 'ArrowLeft' ? 'prev' : 'next', this.mode === 2), { pan: false }); else if (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) v?.scroll(1); else if (k === 'ArrowUp' || k === 'PageUp' || k === ' ') v?.scroll(-1);
    else if (k === 'Home') { if (c) v?.goTo(run!.indexOf(c, 0)); } else if (k === 'End') { if (c) v?.goTo(run!.indexOf(c, 1e9)); } else if (k === '+' || k === '=') v?.zoomBy(0.5); else if (k === '-') v?.zoomBy(-0.5); else if (k === '0') v?.zoomBy(1 - v.zoom);
    else if (e.repeat) did = moves; else if (e.code === 'KeyB') this.mark(); else if (e.code === 'KeyC') this.show('list'); else if (e.code === 'KeyS') this.show('set'); else if (e.code === 'KeyF') this.full(); else if (e.code === 'KeyN') this.sibling(1); else if (e.code === 'KeyP') this.sibling(-1); else if (e.code === 'KeyM' || k === 'Enter') this.showBars(!this.bars); else did = false;
    if (did) { e.preventDefault(); e.stopImmediatePropagation(); }
  };

  /** (The chapters it has at hand, the next one among them.) */
  holds(work: string, chapter: ChapterKey): boolean { const k = chapter.split('#', 1)[0]; return !this.closed && !!this.work && (this.work.key === work || keysOf(this.work).includes(work)) && !!this.run?.chapters.some((c) => c.row.key.split('#', 1)[0] === k); }
  close(stay = false): void {
    if (this.closed) return; if (this.phone) this.panel?.close(); this.leave(); this.closed = true; this.stopAuto(); for (const x of [this.noteTimer, this.drawTimer, this.sizeTimer, this.tidyTimer, this.tipTimer, this.waitTimer, this.slideTimer, this.askTimer]) clearTimeout(x); this.ask?.close(); const w = this.work; if (w) { for (const c of this.finished) if (!c.back) void finishedReading(w, c.row.key, c.way.lang).catch(() => undefined); }
    this.zonesOff?.(); this.panel?.close(); for (const f of this.offs.splice(0)) f(); this.tipOff?.(); this.viewer?.dispose(); this.run?.dispose(); this.table.dispose(); this.levels?.restore(); if (this.turned) { const p = plug(); if (p?.orientation) quietly(p.orientation({ to: 'auto', release: true })); else (screen.orientation as unknown as { unlock?(): void })?.unlock?.(); }
    if (this.phone) sysBars.end(); if (nativePlatform() === 'android') quietly(plug()?.playerKeys?.({ on: false })); quietly(plug()?.keepScreen?.({ on: false })); if (this.wentFull && document.fullscreenElement) quietly(document.exitFullscreen()); this.root.remove(); if (now === this) now = null; delete (window as unknown as { __ktReader?: unknown }).__ktReader;
    (this.back as HTMLElement | null)?.focus?.({ preventScroll: true }); if (!stay) this.onClose?.();
  }
}
