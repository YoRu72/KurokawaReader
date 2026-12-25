// New chapters of the library, by day: each manga once a day, those with something left to read first. A row reads the
// first chapter not read yet; its button downloads it, or opens the list when a day brought several. On top (a computer:
// at the side) how the last check went: how far it is, what did not answer and what can be done about it.
import { getLang, localDigits, t } from '../../i18n';
import { recount, infos as allInfos, type WorkInfo } from '../../manga/known';
import { markedRead } from '../../manga/jobHabits';
import { addJobs, jobFor as jobOf, mangaJobs, onJobs, planOf, startJobs, type MangaJob } from '../../manga/jobs';
import { mayKeep } from '../../manga/gate';
import { keep } from '../../manga/keep';
import { categories, libraryEntry, mangaLibrary, setRead } from '../../manga/library';
import { engineReady, mangaUpdates } from '../../manga/updateRun';
import { learnSources, sourceName } from '../../manga/sourceNames';
import { chapterOf, runs, saveUpdatesView, updateRows, updatesView, type UpdateLine, type UpdatesView } from '../../manga/updateRows';
import { unchecked, updateDays, updatesLog, type LogRow, type RunState, type Trouble, type UpdateFlag, type UpdateItem } from '../../manga/updates';
import type { ChapterKey, Lang, Work } from '../../manga/types';
import { keysOf } from '../../manga/works';
import { navigate } from '../../router';
import { fadeEdges, h, icon, iconButton, onLongPress, openSheet, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { onChecks, states } from '../../check/clock';
import { sayOf } from '../checksCard';
import { bellItem } from './bellSheet';
import { DayList } from './dayList';
import { deleteFiles, sizeOf } from './downloadsGone';
import { actMenu, ago, type Act, button, chapterName, count, cover, dayTitle, flips, from, iso, isPc, langName, nChapters, num, page, state, titleOpts, waiting, whenBack } from './daysUi';
import { nParts, partNth } from './partUi';
import { newWorksRow } from './person';
import { leftWords } from './leftWords';
import { openReader } from './reader';
import { ageActs } from './veil';
import { passSite } from './sitePage';
import { openWork } from './work';

export const UPDATES = '/manga/updates';
const FLAGS: [UpdateFlag, 'mgdUnread' | 'mgdDownloaded' | 'mgdStarted' | 'mgdMarked'][] = [['unread', 'mgdUnread'], ['downloaded', 'mgdDownloaded'], ['started', 'mgdStarted'], ['bookmarked', 'mgdMarked']];
const nManga = count('mgdManga1', 'mgdMangaN');
const releaseOf = (r: LogRow): string => `${r.s}|${r.u}`;
const LINE = 56;

export function render(host: HTMLElement): () => void {
  const pc = isPc(), run = mangaUpdates(); let gone = false, log: LogRow[] = [], infos: ReadonlyMap<string, WorkInfo> = new Map(), view: UpdatesView = { filter: {}, seenAt: 0 }, ready = false; const opened = new Set<string>();
  const check = iconButton('refresh', t('mgdCheckNow'), () => { if (run.running) run.stop(); else void begin(); });
  const p = page(host, t('mgdUpdates'), { cls: 'mgd-updates', actions: [check] });
  const flags = h('div', { class: 'mgd-flags', role: 'group', 'aria-label': t('mgdShowOnly') }), status = h('div', { class: 'mgd-check', role: 'status' }), box = h('div', { class: 'mgd-box' }), main = h('div', { class: 'mgd-main' }), side = h('aside', { class: 'mgd-side' });
  const list = new DayList<UpdateLine>({
    scroller: p.body, label: t('mgdUpdates'), headHeight: pc ? 52 : 46, foot: pc ? 20 : 10, gap: pc ? [8, 0] : [0, 0], cols: () => 1, height: (x) => (pc ? 100 : 98) + (opened.has(x.key) ? x.items.length * LINE + 10 : 0),
    head: (d) => { const n = d.items.reduce((s, x) => s + x.unread.length, 0); return h('div', null, h('h2', null, dayTitle(Number(d.key))), n ? h('small', null, t('mgdUnreadN', { n: num(n) })) : null); }, key: (x) => x.key,
    sig: (x) => JSON.stringify([x.title, x.items.map((i) => [i.row.k, i.read, i.fresh, i.row.s, i.row.l, jobMark(x, i)]), opened.has(x.key), x.work.cover, sourceName(x.items[0].row.s) ?? 0]), draw: row,
  });
  box.append(list.el, waiting(6)); if (pc) { main.append(box); side.append(status, flags); p.body.append(main, side); } else { p.under.append(flags); main.append(status, box); p.body.append(main); }
  void newWorksRow().then((x) => { if (x && !gone) box.before(x); }, () => undefined);

  /* ---- downloads ---- */
  /** (Asked for every chapter of the log at each draw: only one that has a download is looked for in the queue.) */
  let queued: Set<string> | null = null, had = '';
  const jobFor = (w: Work, k: ChapterKey, l?: Lang): MangaJob | undefined => { queued ??= new Set(mangaJobs().map((j) => `${j.workKey}\n${j.chapterKey}`)); return queued.size && keysOf(w).some((x) => queued!.has(`${x}\n${k}`)) ? jobOf(w, k, l) : undefined; };
  const there = (): string => mangaJobs().filter((j) => j.stage === 'ready').map((j) => j.id).join('\n');
  /** The list is made anew only when one more is there and «Downloaded» is asked for; else the rows on the screen follow. */
  function jobsMoved(): void { queued = null; if (gone || !ready) return; const now = view.filter.downloaded ? there() : ''; if (now !== had) { had = now; draw(); } else list.paint(); }

  /* ---- a row ---- */
  const next = (x: UpdateLine): UpdateItem => x.unread[0] ?? x.items[0];
  const read = (x: UpdateLine, i: UpdateItem): void => openReader({ work: x.work.key, chapter: i.row.k, release: releaseOf(i.row) });
  /** «Chapter 110», «Chapters 110–112», «Chapters 88, 90, 93» or, when they are many, the first and the last. */
  function chaptersOf(x: UpdateLine): string {
    const l = x.unread.length ? x.unread : x.items; if (l.length === 1) return chapterName(l[0].row, x.work); const ns = l.map((i) => i.row.n); if (ns.some((n) => n === undefined)) return partNth(1, x.work) ? nParts(l.length) : nChapters(l.length);
    if (partNth(1, x.work)) { const r = runs(ns as number[]); return r.length === 1 ? t('mwPartsSpan', { a: localDigits(r[0][0]), b: localDigits(r[0][1]) }) : nParts(l.length); }
    const r = runs(ns as number[]), say = ([a, b]: [number, number]): string => iso(a === b ? localDigits(a) : `${localDigits(a)}–${localDigits(b)}`); return t('mgdChapters', { n: r.length <= 3 ? r.map(say).join(getLang() === 'ar' ? '، ' : ', ') : say([r[0][0], r[r.length - 1][1]]) });
  }
  const jobMark = (x: UpdateLine, i: UpdateItem): string => { const j = jobFor(x.work, i.row.k, i.row.l); return j ? `${j.stage}${j.stage === 'downloading' && j.total ? Math.round((j.done / j.total) * 20) : ''}` : ''; };
  /** Downloads a chapter, or says how far it is; what is there already is only told. */
  function dl(x: UpdateLine, items: UpdateItem[], label: string): HTMLElement {
    const left = items.filter((i) => !jobFor(x.work, i.row.k, i.row.l)); if (left.length) return h('button', { type: 'button', class: 'icon-btn mgd-dl', 'aria-label': `${t('mgdDownload')}: ${label}`, title: t('mgdDownload'), onclick: () => void download(x, left) }, icon('download'));
    const jobs = items.map((i) => jobFor(x.work, i.row.k, i.row.l)!); if (jobs.every((j) => j.stage === 'ready')) return h('button', { type: 'button', class: 'icon-btn mgd-dl done', 'aria-label': `${t('mgdDownloaded')}: ${label}`, title: t('mgdDownloaded'), 'aria-haspopup': 'menu', onclick: (e: Event) => actMenu(label, [dropAct(jobs)], pc ? e : undefined) }, icon('check'));
    const part = jobs.reduce((s, j) => s + (j.stage === 'ready' ? 1 : j.total ? j.done / j.total : 0), 0) / jobs.length;
    return h('button', { type: 'button', class: 'icon-btn mgd-dl busy', style: { '--part': `${Math.round(part * 100)}%` }, 'aria-label': t('mgdInDownloads'), title: t('mgdInDownloads'), onclick: () => navigate('/manga/downloads') }, icon('arrowDown'));
  }
  /** Their files deleted, after this one more tap. */
  const dropAct = (jobs: MangaJob[]): Act => ({ icon: 'trash', label: t(jobs.length > 1 ? 'mwDlDeleteAll' : 'mwDlDelete'), end: sizeOf(jobs), danger: true, run: () => deleteFiles(jobs, UPDATES) });
  function row(x: UpdateLine): HTMLElement {
    const i = next(x), many = x.items.length > 1, open = opened.has(x.key), done = !x.unread.length, words = chaptersOf(x); const group = i.row.g?.[0];
    const pic = h('button', { type: 'button', class: 'mgd-pic', 'aria-label': t('mgdOpenNamed', { name: iso(x.title) }), title: pc ? t('mgdOpen') : null, onclick: () => openWork(x.work.key, x.work) }, cover(x.work, x.title));
    const go = h('button', { type: 'button', class: 'mgd-go', 'data-main': '', title: pc ? t('mgdReadNamed', { c: chapterName(i.row, x.work) }) : null, onclick: () => read(x, i) }, h('span', { class: 'mgd-text' }, h('span', { class: 'mgd-tl' }, x.fresh ? h('i', { class: 'mgd-new', role: 'img', 'aria-label': t('mgdNew') }) : null, h('b', { class: 'mgd-title', dir: 'auto' }, x.title)), h('span', { class: 'mgd-line' }, words, !many && i.row.t && x.work.format !== 'oneshot' ? [' · ', h('bdi', null, i.row.t)] : null, done ? [' · ', t('mgdRead')] : null), from(i.row.s, i.row.l)));
    const ends = pc
      ? [group && !many ? h('bdi', { class: 'mgd-group' }, group) : null, many ? toggle(x, open) : null, h('span', { class: `mgd-play`, 'aria-hidden': 'true', onclick: () => read(x, i) }, flips(icon('play'), 'play')), dl(x, x.unread.length ? x.unread : x.items, words), iconButton('more', t('mgdRowMenu', { name: iso(x.title) }), (e) => menu(x, e))]
      : [many ? toggle(x, open) : null, dl(x, x.unread.length ? x.unread : x.items, words)];
    const el = h('article', { class: `mgd-row${done ? ' ended' : ''}`, 'aria-label': x.title }, pic, go, ...ends); onLongPress(el, (e) => menu(x, e));
    if (!open) return el; return h('div', { class: 'mgd-open' }, el, h('div', { class: 'mgd-lines' }, ...[...x.items].reverse().map((c) => line(x, c))));
  }
  const toggle = (x: UpdateLine, open: boolean): HTMLElement => h('button', { type: 'button', class: `mgd-many${open ? ' open' : ''}`, 'aria-expanded': String(open), 'aria-label': nChapters(x.items.length), title: nChapters(x.items.length), onclick: () => { if (!opened.delete(x.key)) opened.add(x.key); draw(); } }, h('b', null, num(x.items.length)), icon('chevronDown'));
  const line = (x: UpdateLine, i: UpdateItem): HTMLElement => {
    // (The row above names the extension already: here only another one, or another language, is.)
    const same = i.row.s === next(x).row.s && i.row.l === next(x).row.l, name = chapterName(i.row, x.work), title = i.row.t && i.row.n !== undefined ? i.row.t : '';
    const under = [i.read ? t('mgdRead') : '', ...(same ? [] : [sourceName(i.row.s)?.name ?? '', langName(i.row.l)]), i.row.g?.[0] ?? ''].filter(Boolean);
    return h('div', { class: `mgd-l${i.read ? ' ended' : ''}` }, h('button', { type: 'button', class: 'mgd-lgo', onclick: () => read(x, i) }, h('span', { class: 'mgd-cut' }, name, title ? [' · ', h('bdi', null, title)] : null), under.length ? h('small', { class: 'mgd-cut' }, ...under.flatMap((s, k) => [k ? ' · ' : null, h('bdi', null, s)])) : null), dl(x, [i], name));
  };
  function menu(x: UpdateLine, e: Event): void {
    const i = next(x), left = (x.unread.length ? x.unread : x.items).filter((c) => !jobFor(x.work, c.row.k, c.row.l)), done = !x.unread.length, kept = x.items.map((c) => jobFor(x.work, c.row.k, c.row.l)).filter((j): j is MangaJob => j?.stage === 'ready'); const top = h('div', { class: 'mgd-row still' }, h('span', { class: 'mgd-pic' }, cover(x.work, x.title)), h('span', { class: 'mgd-text' }, h('b', { class: 'mgd-title', dir: 'auto' }, x.title), h('span', { class: 'mgd-line' }, chaptersOf(x)), from(i.row.s, i.row.l)));
    actMenu(x.title, [
      { icon: 'play', label: t('mgdReadNamed', { c: chapterName(i.row, x.work) }), run: () => read(x, i) }, { icon: 'library', label: t('mgdOpen'), run: () => openWork(x.work.key, x.work) },
      left.length > 0 && { icon: 'download', label: t('mgdDownload'), end: left.length > 1 ? num(left.length) : undefined, run: () => void download(x, left) },
      !!libraryEntry(x.work.key) && { icon: done ? 'undo' : 'check', label: t(done ? 'mgdMarkUnread' : 'mgdMarkRead'), end: (done ? x.items : x.unread).length > 1 ? num((done ? x.items : x.unread).length) : undefined, run: () => mark(x, done ? x.items : x.unread, !done) }, !!libraryEntry(x.work.key) && bellItem(x.work, x.title, infos.get(x.work.key) ?? {}, (i) => { infos = new Map(infos).set(x.work.key, i); }), ...ageActs(x.work), kept.length > 0 && dropAct(kept),
    ], pc ? e : undefined, top);
  }

  /* ---- what a row does ---- */
  async function download(x: UpdateLine, items: UpdateItem[]): Promise<void> {
    try { if (!(await startJobs())) throw new Error('none');
      // (Each in the language it came in and from the group that made it, whatever he usually reads.)
      const all = items.map((i) => chapterOf(i.row)); let n = 0; const jobs = items.flatMap((i, k) => { const plan = planOf(x.work, { rows: all }, [all[k]], { title: x.title, prefs: { lang: i.row.l, ...(i.row.g?.length ? { groups: i.row.g } : {}) } }); n += plan.chapters; return plan.jobs; });
      if (!n) throw new Error('none'); await addJobs(jobs); if (pc || items.length > 1) toast(t('mgdAdded', { c: nChapters(n), n: num(n) }), 'info', 3000, { label: t('mgdSee'), run: () => navigate('/manga/downloads') }); }
    catch { toast(t('mgdNoDownload'), 'error', 4000); }
  }
  function mark(x: UpdateLine, items: UpdateItem[], on: boolean): void {
    const rows = items.map((i) => chapterOf(i.row)); const put = (to: boolean): void => { setRead(x.work, rows, to, { rows, volumes: [], resets: x.work.resetsPerVolume === true }, true); if (to) markedRead(x.work, rows.map((r) => r.key)); const e = libraryEntry(x.work.key); if (e) void recount(e, e.lang).catch(() => undefined); draw(true); };
    put(on); offerUndo(t(on ? 'mgdMarkedRead' : 'mgdMarkedUnread', { name: iso(x.title) }), () => put(!on), () => put(on), { scope: UPDATES });
  }

  /* ---- the check ---- */
  async function begin(again?: string): Promise<void> {
    try { await engineReady(); } catch { toast(t('mgdNoEngine'), 'info', 5000, { label: t('mgdAddExt'), run: () => navigate('/manga/extensions') }); return; }
    if (!mangaLibrary().length) { toast(t('mgdUpdNoLib'), 'info', 4000); return; } void (again !== undefined ? run.retry(again || undefined) : run.canResume() ? run.resume() : run.start({ by: 'user' })).catch(() => toast(t('mgdCheckFail'), 'error', 4000));
  }
  let ranAt = 0;
  /** What a check brought that may be told: nothing of a manga that is not there any more, or not to be shown now. */
  function told(s: RunState): number { if (!s.chapters) return 0; const here = new Set(mangaLibrary().filter((e) => mayKeep(e.work)).map((e) => e.workKey)); return Math.max(0, s.chapters - log.filter((r) => r.f >= s.at && !here.has(r.w) && !(r.c && mayKeep(r.c))).length); }
  /** When the next look is, or what it waits for. (Said anew only when it reads otherwise.) */
  let nextSaid = ''; const nextLook = (): string => { const x = states().find((c) => c.id === 'manga'); return x ? sayOf(x) : ''; };
  function drawCheck(s: RunState | null = run.state): void {
    if (gone) return; check.setAttribute('aria-label', t(run.running ? 'mgdStop' : 'mgdCheckNow')); check.title = t(run.running ? 'mgdStop' : 'mgdCheckNow'); const all = mangaLibrary({ sort: 'added' }); check.hidden = pc || run.running || !all.length; // (The card says «Stop» while it runs.)
    if (s && !run.running) s = { ...s, chapters: told(s) };
    const act = (key: 'mgdStop' | 'mgdCheckNow' | 'mgdCheckOn', ic: string): HTMLElement => button(t(key), () => { if (run.running) run.stop(); else void begin(); }, { icon: ic, cls: run.running ? 'text' : pc ? 'tonal' : 'text' });
    status.hidden = false; status.classList.remove('quiet'); const has = new Set(all.map((e) => e.workKey)), left = s && !run.running ? unchecked(s, (k) => has.has(k)) : { n: 0 };
    // (An extension that failed while another had the work is no matter for the reader: the library's last check lists it.)
    const troubles = s && left.n ? h('button', { type: 'button', class: 'mgd-warn', onclick: (e: Event) => troubleSheet(e) }, icon('alert'), h('span', { class: 'grow' }, t('mgdUnchecked', { n: nManga(left.n) }), left.why ? h('small', null, t(WHY[left.why] ?? 'mgdWhyError')) : null), icon('chevronRight')) : null;
    if (run.running && s) {
      // (First the sites' own lists of what came last, then the works that moved.)
      const lists = !s.total && s.lists ? s.lists : null, part = lists ? lists[0] / Math.max(1, lists[1]) : s.total ? s.done / s.total : 0; const said = !s.total ? lists?.[1] ? t('mgdLooking', { n: num(lists[0]), m: num(lists[1]) }) : t('checking') : t('mgdChecking', { n: num(s.done), m: num(s.total) }), found = t(s.chapters ? 'mgdFoundNew' : 'mgdNoneYet', { c: nChapters(s.chapters), n: num(s.chapters) });
      // (The same card kept while it goes on: the bar moves on, and the focus stays on «Stop».)
      const old = status.querySelector<HTMLElement>('.mgd-run'); if (old) { old.querySelector('b')!.textContent = said; old.querySelector('small')!.textContent = found; } else status.replaceChildren(h('div', { class: 'mgd-crow mgd-run' }, h('span', { class: 'grow' }, h('b', null, said), h('small', null, found)), act('mgdStop', 'close')), h('div', { class: 'mgd-bar', role: 'progressbar', 'aria-label': t('checking'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i')));
      const bar = status.querySelector<HTMLElement>('.mgd-bar')!, whole = !lists && !s.total; bar.classList.toggle('whole', whole); if (whole) bar.removeAttribute('aria-valuenow'); else bar.setAttribute('aria-valuenow', String(Math.round(part * 100))); (bar.firstElementChild as HTMLElement).style.width = whole ? '' : `${Math.round(part * 100)}%`; return;
    }
    if (!s) { if (!pc) { status.hidden = true; return; } status.replaceChildren(h('div', { class: 'mgd-crow' }, h('span', { class: 'grow' }, h('b', null, t('mgdNeverChecked')))), act('mgdCheckNow', 'refresh')); return; }
    const cut = !!s.stopped && s.left.length > 0; const why = s.stopped === 'store' ? t('mlFull') : s.stopped === 'offline' ? t('mgdCutOffline') : s.stopped === 'no-engine' ? t('mgdCutEngine') : t('mgdCut', { n: num(s.done), m: num(s.total) });
    const words = cut ? [h('b', null, why), s.stopped === 'offline' ? h('small', null, t('mgdCutOfflineNote')) : null] : [h(pc ? 'b' : 'span', null, t('mgdChecked', { ago: ago(s.ended ?? s.at) })), h('small', null, s.chapters ? t('mgdFoundNew', { c: nChapters(s.chapters), n: num(s.chapters) }) : t('mgdFoundNone'))]; const without = !cut && !s.chapters ? leftWords(s, (k) => has.has(k)) : ''; if (without) words.push(h('small', null, without));
    status.classList.toggle('quiet', !cut && !troubles && !pc); const when = (nextSaid = nextLook()); if (when && !cut) words.push(h('small', null, when));
    status.replaceChildren(h('div', { class: 'mgd-crow' }, h('span', { class: 'grow' }, ...words), cut && !pc ? act('mgdCheckOn', 'play') : null), ...(pc ? [act(cut ? 'mgdCheckOn' : 'mgdCheckNow', cut ? 'play' : 'refresh')] : []), ...(troubles ? [troubles] : []));
  }
  /** (Only extensions that can be named: one for adults is not hinted at while such things are off, one taken off is gone.) */
  const named = (s: RunState | null): Trouble[] => (s?.troubles ?? []).filter((x) => sourceName(x.sourceId));
  /** What did not answer, why, and what helps: the site's page is the reader's to open. */
  function troubleSheet(e: Event): void {
    const s = run.state; if (!s) return; const sheet = openSheet(t('mgdTroubles'), t('close'), pc ? { at: e } : {}); sheet.body.closest('.sheet')?.classList.add('mgd-menu', 'mgd-troubles');
    const by = new Map<string, Trouble>(); for (const x of named(s)) if (!by.has(x.sourceId)) by.set(x.sourceId, x);
    const again = (id: string): void => { sheet.close(); void begin(id); };
    for (const x of by.values()) {
      const opens = x.why === 'needs-page' && !!x.url;
      sheet.body.append(h('div', { class: 'mgd-trouble' }, h('span', { class: 'grow' }, h('b', { class: 'mgd-cut' }, h('bdi', null, sourceName(x.sourceId)!.name), h('small', null, nManga(x.works.length))), h('small', null, t(WHY[x.why] ?? 'mgdWhyError'))), button(t(opens ? 'mgdOpenSite' : 'tryAgain'), () => { if (!opens) { again(x.sourceId); return; } void engineReady().then((g) => passSite({ id: x.sourceId, name: sourceName(x.sourceId)!.name, home: x.url! }, x.url, g)).then((shown) => { if (shown) again(x.sourceId); }).catch(() => toast(t('mgdCheckFail'), 'error', 4000)); }, { cls: 'tonal small' })));
    }
  }

  /* ---- the page ---- */
  /** (A category that is gone leaves nothing out.) */
  const catsLeft = (): string[] => { const l = new Set(['', ...categories().map((c) => c.id)]); return categories().length ? (view.catsOut ?? []).filter((id) => l.has(id)) : []; };
  const groupsLeft = (): boolean => [...infos.values()].some((i) => i.groupsOut?.length);
  function change(to: Partial<UpdatesView>): void { view = { ...view, ...to }; void saveUpdatesView(to).catch(() => undefined); drawFlags(); draw(); }
  function pickCats(e: Event): void {
    const sheet = openSheet(t('mgdCats'), t('close'), pc ? { at: e } : {}); sheet.body.closest('.sheet')?.classList.add('mgd-menu', 'mgd-cats');
    const sw = (label: string, on: boolean, set: (v: boolean) => void): HTMLElement => h('label', { class: 'row switch-row' }, h('span', { class: 'grow', dir: 'auto' }, label), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (x: Event) => set((x.target as HTMLInputElement).checked) }));
    const cat = (id: string, name: string): HTMLElement => sw(name, !catsLeft().includes(id), (v) => change({ catsOut: v ? catsLeft().filter((x) => x !== id) : [...catsLeft(), id] }));
    sheet.body.append(...(categories().length ? [...categories().map((c) => cat(c.id, c.name)), cat('', t('mgdCatNone'))] : []), ...(groupsLeft() ? [sw(t('mgdGroupsOut'), view.groupsOut === true, (v) => change({ groupsOut: v }))] : []));
  }
  function drawFlags(): void { flags.replaceChildren(...(pc ? [h('h2', null, t('mgdShowOnly'))] : []), ...FLAGS.map(([f, k]) => { const on = view.filter[f] === 1; return h('button', { type: 'button', class: `chip mgd-flag${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: () => { const next = { ...view.filter }; if (on) delete next[f]; else next[f] = 1; change({ filter: next }); p.body.scrollTop = 0; } }, on ? icon('check') : null, h('span', null, t(k))); }), ...(categories().length || groupsLeft() ? [h('button', { type: 'button', class: `chip mgd-flag${catsLeft().length || (view.groupsOut && groupsLeft()) ? ' on' : ''}`, 'aria-haspopup': 'dialog', onclick: (e: Event) => pickCats(e) }, h('span', null, t('mgdCats')), icon('chevronDown'))] : [])); if (!pc) fadeEdges(flags); }
  function draw(move = false): void {
    if (gone || !ready) return; const entries = mangaLibrary(), left = catsLeft(), o = { log, entries, infos, seenAt: view.seenAt, title: titleOpts(), downloaded: (w: string, k: string): boolean => { const e = by.get(w); return !!e && jobFor(e, k)?.stage === 'ready'; } }; const by = new Map(entries.map((e) => [e.workKey, e.work])); for (const r of log) if (r.c && !by.has(r.w)) by.set(r.w, r.c);
    const days = updateRows(updateDays({ ...o, filter: view.filter, cats: { in: [], out: left }, groupsOut: view.groupsOut })); box.querySelector('.mgd-wait')?.remove(); box.querySelector('.mgd-state')?.remove(); list.set(days.map((d) => ({ key: String(d.day), items: d.rows })), move); const any = days.length > 0, all = any || updateDays({ ...o, groupsOut: true }).length > 0; p.el.classList.toggle('bare', !any); flags.hidden = !all; if (!pc) p.under.hidden = !all;
    if (any) return; const none = !entries.length;
    box.append(all ? state('filter', t('mgdUpdNoFit'), null, button(t('mgdShowAll'), () => { change({ filter: {}, catsOut: [], groupsOut: !updateDays(o).length || view.groupsOut === true }); })) : none ? state('bell', t('mgdUpdEmpty'), t('mgdUpdNoLib'), button(t('mlDiscover'), () => navigate('/manga'), { icon: 'search', cls: 'primary' })) : state('bell', t('mgdUpdEmpty'), t('mgdUpdEmptyNote'), run.running || pc /* (its card has the button) */ ? null : button(t('mgdCheckNow'), () => void begin(), { icon: 'refresh', cls: 'primary' })));
  }
  async function load(move = false): Promise<void> {
    try { const k = keep(); [log, infos] = await Promise.all([updatesLog(k), allInfos(k)]); if (!ready) view = await updatesView(k); await run.last(); void startJobs().catch(() => undefined); }
    catch { if (gone || ready) return; box.querySelector('.mgd-wait')?.remove(); box.querySelector('.mgd-state')?.remove(); p.el.classList.add('bare'); box.append(state('alert', t('mgdUpdFail'), null, button(t('tryAgain'), () => { box.querySelector('.mgd-state')?.remove(); box.prepend(waiting(6)); void load(); }, { icon: 'refresh', cls: 'primary' }))); return; }
    if (gone) return; if (!ready) { ready = true; void saveUpdatesView({ seenAt: Date.now() }).catch(() => undefined); } drawFlags(); drawCheck(); draw(move); const ids = [...new Set([...log.map((r) => r.s), ...(run.state?.troubles ?? []).map((x) => x.sourceId)])]; if (await learnSources(ids) && !gone) { draw(); drawCheck(); }
  }
  void load(); const offs = [
    // (New chapters come in while the check goes on; written every few seconds, and read again then.)
    run.on((s) => { drawCheck(s); const now = Date.now(); if (!run.running || (s.chapters && now - ranAt > 3500)) { ranAt = now; void load(true); } }),
    onChecks(() => { if (ready && !gone && !run.running && nextLook() !== nextSaid) drawCheck(); }), onJobs(jobsMoved), whenBack(p.el, UPDATES, () => void load()),
  ];
  return () => { gone = true; for (const f of offs) f(); list.dispose(); p.drop(); };
}
const WHY: Partial<Record<Trouble['why'], 'mgdWhyPage' | 'mgdWhyNet' | 'mgdWhyBusy' | 'mgdWhyGone' | 'mgdWhyTrust' | 'mgdWhyRun' | 'mgdWhyError'>> = { 'needs-page': 'mgdWhyPage', network: 'mgdWhyNet', timeout: 'mgdWhyNet', limited: 'mgdWhyBusy', resting: 'mgdWhyBusy', gone: 'mgdWhyGone', locked: 'mgdWhyGone', untrusted: 'mgdWhyTrust', unsupported: 'mgdWhyRun', 'own-solver': 'mgdWhyRun', 'no-engine': 'mgdWhyRun' };
