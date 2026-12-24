// A chapter looked at before it is opened: a sheet with its name, where it comes from, and its first pages as small
// pictures. A tap on one starts reading at that page. With several releases a row of chips changes between them and the
// place in the pages stays, so that the same page of two releases is seen one after the other. What is fetched, and when,
// is manga/peekPages.ts: nothing before this sheet is open, then what is in sight, and nothing after it is closed.
import css from '../../styles/manga-peek.css' with { type: 'text' };
import { t } from '../../i18n';
import { h, icon, openSheet, toast } from '../../ui/dom';
import { engineNow } from '../../manga/chapterFeed';
import { offline, PageError } from '../../manga/chapterPages';
import type { ChapterTable } from '../../manga/chapters';
import { EngineError } from '../../manga/engine';
import { addJobs, jobFor, jobsOf, onJobs, planOf, resumeJobs, type MangaJob } from '../../manga/jobs';
import { keptChapter } from '../../manga/keptChapter';
import { langTag } from '../../manga/lang';
import { rowKept } from '../../manga/listStore';
import { PeekRun, shelf, type PeekPlace } from '../../manga/peekPages';
import { chapterShown, coverOf, mayShow, onPolicyChange } from '../../manga/policy';
import { errorOf } from '../../manga/readRun';
import { modeFor } from '../../manga/readerPrefs';
import type { ChapterRow, Release, Work } from '../../manga/types';
import { uploadsOf, type Spot, type Upload } from '../../manga/workRows';
import { keysOf } from '../../manga/works';
import { pageThumb } from './pageThumb';
import { pageWhy, siteOf } from './pageWhy';
import { bdiLang, face, glyph, iso, langName, nPages, num, styles } from './readerUi';
import { readThroughSite, siteBlock } from './sitePage';
import { openBook } from './workUi';

export interface PeekAt {
  work: Work; row: ChapterRow; /** The chapter's name as the list has it. */ name: string; /** … and the work's. */ title: string;
  /** Its releases, the best first. */ uploads: readonly Upload[];
  /** The one to begin with. `chosen`: that one was asked for, not only thought the best. */ at?: { upload: Upload; spot: Spot; chosen?: boolean };
  table: Pick<ChapterTable, 'rows'>; face: (sourceId: string) => { name: string; icon?: string; home?: string };
  /** `page` from 0; none: where the chapter was left. */ read: (u: Upload, s: Spot, page?: number) => void;
  /** One that is not read in the app: its site. */ outside: (u: Upload, s: Spot) => void;
  /** Chapters can be kept here. */ canKeep?: boolean; /** Over the reader, which is dark. */ dark?: boolean;
}
type Place = { sourceId: string; url: string };
const placesOf = (list: readonly Release[]): Place[] => list.flatMap((r) => r.places);
const has = (l: readonly Place[], x: Place): boolean => l.some((p) => p.sourceId === x.sourceId && p.url === x.url);
/** Of the same upload: they have a place in common. */
export const sameRelease = (a: readonly Release[], b: readonly Release[]): boolean => { const l = placesOf(a); return placesOf(b).some((p) => has(l, p)); };
const open = (r: Release, sourceId: string): PeekPlace | null => { const p = r.places.find((x) => x.sourceId === sourceId && (x.access ?? r.access ?? 'open') === 'open'); return p ? { sourceId: p.sourceId, url: p.url } : null; };
/** The places of an upload that can be read here, `first` before the others. */
export function triesOf(u: Upload, first: Spot): PeekPlace[][] {
  return [first, ...u.spots.filter((s) => s !== first)].flatMap((s) => { const l = s.choice.releases.map((r) => open(r, s.sourceId)); return l.every((x): x is PeekPlace => !!x) ? [l] : []; });
}

/** Small pictures drawn at once in one release: those farthest away are let go. */
const DRAWN = 72, SKELETON = 9;
interface Way { u: Upload; s: Spot; job?: MangaJob; run: PeekRun | null; grid: HTMLElement; cells: HTMLButtonElement[]; sight: Set<number>; io: IntersectionObserver | null; drawn: Set<number> }

export function openPeek(o: PeekAt): { close: () => void } {
  const may = (): boolean => mayShow({ ...o.work, mine: true }, 'library') && chapterShown(o.work, o.row.title ?? o.name); if (!may()) return { close: () => undefined };
  styles(); if (!document.getElementById('pk-css')) document.head.append(h('style', { id: 'pk-css' }, css as string));
  const { work: w, row } = o; const kept = jobsOf(w).filter((j) => j.chapterKey === row.key && j.stage === 'ready');
  const ways: Way[] = o.uploads.map((u): Way => { const job = kept.find((j) => langTag(j.release.lang) === langTag(u.lang) && sameRelease([j.release], u.spots.flatMap((s) => s.choice.releases))); const at = o.at?.upload.key === u.key ? u.spots.find((s) => s.sourceId === o.at!.spot.sourceId) : undefined;
    // (On the device it is the file of one of its places: that one is opened, or the reader would fetch the same pages from another.)
    const its = job && (u.spots.find((s) => s.releaseId === job.release.id) ?? u.spots.find((s) => sameRelease([job.release], s.choice.releases))); return way(u, its ?? at ?? u.spots[0], job); });
  // (One on the device that no list names any more is a release too.)
  for (const j of kept) if (!ways.some((x) => x.job === j)) { const r: Release = { ...j.release, access: 'open' }, u = uploadsOf([{ lang: r.lang, groups: r.groups, edition: r.edition, releases: [r], covers: 'whole', complete: true, access: 'open', ...(r.pages ? { pages: r.pages } : {}) }])[0]; ways.push(way(u, u.spots[0], j)); }
  // (Tapped twice: one sheet.)
  if (!ways.length || document.querySelector('.pk-sheet')) return { close: () => undefined };
  function way(u: Upload, s: Spot, job?: MangaJob): Way { return { u, s, ...(job ? { job } : {}), run: null, grid: h('div', { class: 'pk-grid', dir: modeFor(w) === 2 ? 'rtl' : 'ltr' }), cells: [], sight: new Set(), io: null, drawn: new Set() }; }
  const asked = ways.find((x) => x.u.key === o.at?.upload.key); let cur = (o.at?.chosen ? asked : undefined) ?? ways.find((x) => x.job) ?? asked ?? ways[0]; let gone = false, keepTop = 0;

  const sub = h('small', { class: 'pk-from' }), chips = h('div', { class: 'pk-chips', role: 'group', 'aria-label': t('mrWays') }), stage = h('div', { class: 'pk-stage' });
  const read = h('button', { type: 'button', class: 'btn primary', 'data-pk': 'read', onclick: () => go() }, openBook(), h('span', null, t('mrReadBtn'))), get = h('button', { type: 'button', class: 'btn tonal pk-get', 'data-pk': 'get', onclick: () => void keep() }) as HTMLButtonElement;
  const close = (): void => { if (gone) return; gone = true; for (const x of ways) { x.io?.disconnect(); x.run?.close(); } for (const f of offs) f(); };
  const offs: (() => void)[] = []; const sh = openSheet(o.name, t('close'), { stack: !!document.querySelector('.sheet'), onClose: close }); sh.el.classList.add('pk-sheet'); if (o.dark) sh.el.classList.add('mr-dark');
  sh.el.querySelector('.sheet-head h3')?.append(sub); if (ways.length > 1) sh.el.querySelector('.sheet-head')?.after(chips); sh.body.append(stage); sh.actions.classList.add('even'); sh.actions.append(read, get);
  const veil = (): void => { sh.el.classList.toggle('pk-veil', coverOf({ ...w, mine: true }, 'library') !== 'show'); }; veil();
  offs.push(onPolicyChange(() => { if (may()) veil(); else { shelf.clear(); sh.close(); } }), onJobs(() => drawGet()));
  const online = (): void => { if (cur.run?.trouble?.why === 'offline') cur.run.again(); }; window.addEventListener('online', online); offs.push(() => window.removeEventListener('online', online));

  /* ---------- which release ---------- */
  function lead(x: Way): string { return x.u.groups.length ? x.u.groups.join(' + ') : o.face(x.s.sourceId).name; }
  function chip(x: Way): HTMLElement {
    const langs = new Set(ways.map((y) => langTag(y.u.lang))).size > 1, twin = ways.some((y) => y !== x && lead(y) === lead(x) && y.u.lang === x.u.lang);
    return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(x === cur), onclick: (e: Event) => { if (x !== cur) show(x); (e.currentTarget as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }, x.job ? icon('download') : null, h('span', { dir: 'auto' }, lead(x)), langs ? h('small', null, bdiLang(x.u.lang)) : null, twin && x.u.groups.length ? h('small', { dir: 'auto' }, o.face(x.s.sourceId).name) : x.job?.total || x.u.pages ? h('small', null, num(x.job?.total || x.u.pages!)) : null);
  }
  function show(x: Way): void {
    if (x !== cur) { cur.io?.disconnect(); cur.io = null; cur.sight.clear(); cur.run?.rest(); } keepTop = sh.body.scrollTop; cur = x; [...chips.children].forEach((c, i) => c.setAttribute('aria-pressed', String(ways[i] === x)));
    draw(); if (!refused(x)) { x.run ??= begin(x); if (x.run.trouble?.why === 'offline' && !offline()) x.run.again(); else x.run.start(); }
  }
  /** Not to be read here at all: kept on a site of its own, or not free yet. */
  function refused(x: Way): 'external' | 'locked' | 'gone' | null { if (x.job || triesOf(x.u, x.s).length) return null; const l = x.s.choice.releases.map((r) => r.places.find((p) => p.sourceId === x.s.sourceId)?.access ?? r.access); return l.includes('locked') ? 'locked' : l.includes('external') ? 'external' : 'gone'; }
  function begin(x: Way): PeekRun {
    return new PeekRun({ tries: triesOf(x.u, x.s), ...(x.job ? { file: async () => { const r = x.job!.release, f = await keptChapter(w, row, r.lang, r); return f?.releaseId === r.id ? f : null; } } : {}) }, {
      addresses: async (id, url, signal) => { const e = engineNow(); if (!e) throw new PageError(offline() ? 'offline' : 'source'); return (await e.pages(id, url, signal, await rowKept(keysOf(w), id, url))).map((p) => p.src); },
      told: () => { if (x === cur && !gone) draw(); }, page: (p, b) => { if (gone) return; void put(x, p.at, b); },
    });
  }

  /* ---------- the pages ---------- */
  const cell = (x: Way, i: number): HTMLButtonElement => h('button', { type: 'button', class: 'pk-page', 'data-at': i, 'aria-label': t('pkAt', { n: num(i + 1) }), onclick: () => { if (x.run?.pages[i]?.state === 'error') { mark(x, i, false); x.run.retry(i); } else go(i); } }, h('span', { class: 'pk-n', 'aria-hidden': 'true' }, num(i + 1))) as HTMLButtonElement;
  const mark = (x: Way, i: number, lost: boolean): void => { const c = x.cells[i]; if (!c) return; c.classList.toggle('lost', lost); c.querySelector('svg')?.remove(); if (lost) c.prepend(icon('refresh')); c.setAttribute('aria-label', lost ? `${t('mrLostPage', { n: num(i + 1) })}. ${t('tryAgain')}` : t('pkAt', { n: num(i + 1) })); };
  async function put(x: Way, i: number, b: Blob | null): Promise<void> {
    if (!b) { mark(x, i, true); if (x === cur) draw(); return; } const c = x.cells[i], small = await pageThumb(b); if (gone || x.cells[i] !== c || !c) return; if (!small) { x.run?.bad(i); return; }
    mark(x, i, false); c.querySelector('canvas')?.remove(); c.classList.add('in'); if (small.width > small.height) c.classList.add('wide'); c.prepend(small); x.drawn.add(i); if (x === cur && stage.firstElementChild !== x.grid) draw();
    if (x.drawn.size > DRAWN && x.sight.size) { const l = [...x.sight], mid = (Math.min(...l) + Math.max(...l)) / 2; for (const k of [...x.drawn].sort((a, z) => Math.abs(z - mid) - Math.abs(a - mid)).slice(0, x.drawn.size - DRAWN)) { if (x.sight.has(k)) continue; x.drawn.delete(k); x.cells[k].querySelector('canvas')?.remove(); x.cells[k].classList.remove('in'); x.run?.forget(k); } }
  }
  /** Told which of its pages are in sight; asked for nothing else. */
  function watch(x: Way): void {
    x.io?.disconnect(); x.sight.clear(); if (!x.cells.length || !x.grid.isConnected) { x.io = null; return; }
    x.io = new IntersectionObserver((es) => { for (const e of es) { const i = Number((e.target as HTMLElement).dataset.at); if (e.isIntersecting) x.sight.add(i); else x.sight.delete(i); } if (!gone && x === cur) x.run?.see(x.sight); }, { root: sh.body }); for (const c of x.cells) x.io.observe(c);
  }
  function draw(): void {
    const x = cur, run = x.run, no = refused(x), why = no ? undefined : run?.trouble; drawSub();
    const list = run?.pages ?? []; let fresh = false;
    if (x.cells.length > list.length || (list.length && x.grid.classList.contains('wait'))) { x.cells = []; x.drawn.clear(); x.grid.replaceChildren(); }
    if (list.length > x.cells.length) { x.grid.classList.remove('wait'); x.grid.querySelector('.pk-more')?.remove(); const add = list.slice(x.cells.length).map((p) => cell(x, p.at)); x.cells.push(...add); x.grid.append(...add); fresh = true; if (!run!.whole) x.grid.append(h('button', { type: 'button', class: 'pk-page pk-more', disabled: true, 'aria-label': t('tryAgain'), onclick: () => x.run?.again() })); }
    { const m = x.grid.querySelector<HTMLButtonElement>('.pk-more'), lost = !!run?.tail; if (m && m.disabled === lost) { m.disabled = !lost; m.classList.toggle('lost', lost); m.replaceChildren(...(lost ? [icon('refresh')] : [])); } }
    if (!list.length && !x.grid.classList.contains('wait')) { x.grid.classList.add('wait'); x.grid.replaceChildren(...Array.from({ length: Math.min(SKELETON, x.u.pages || SKELETON) }, () => h('span', { class: 'pk-page', 'aria-hidden': 'true' })), h('span', { class: 'pk-sr', role: 'status' }, t('mrGetting'))); }
    // (Asked for again: no longer lost.)
    for (const c of x.grid.querySelectorAll<HTMLElement>('.pk-page.lost[data-at]')) { const i = Number(c.dataset.at); if (list[i]?.state !== 'error') mark(x, i, false); }
    sh.el.classList.toggle('pk-held', !!why);
    // (With pages to look at, what went wrong stands above them; without, in their place.)
    const say = no ? refusal(x, no) : why ? trouble(x, why) : null, some = !no && x.drawn.size > 0; sh.el.classList.toggle('pk-still', !!say && !some);
    const sig = say ? `${ways.indexOf(x)}|${say.textContent}` : '', had = stage.querySelector<HTMLElement>(':scope > .pk-say'), up = say && had?.dataset.sig === sig ? had : say; if (up) up.dataset.sig = sig;
    const kids = up ? (some ? [up, x.grid] : [up]) : [x.grid]; if (stage.children.length !== kids.length || kids.some((k, n) => stage.children[n] !== k)) { fresh ||= !x.grid.isConnected; stage.replaceChildren(...kids); }
    sh.actions.hidden = !!say && !some; if (fresh && x.cells.length) { if (keepTop) { sh.body.scrollTop = keepTop; keepTop = 0; } watch(x); } drawGet();
  }
  /** What is shown is the file on the device. */
  function own(x: Way): boolean { return !!x.job && (!x.run || x.run.onDevice); }
  function drawSub(): void {
    const x = cur, kept = own(x), id = x.run?.place?.sourceId ?? x.s.sourceId, f = o.face(id), n = x.run?.whole ? x.run.pages.length : x.u.pages; const by = x.u.groups.length ? x.u.groups.map(iso).join(' + ') : null;
    sub.replaceChildren(kept ? h('span', { class: 'mr-face own' }, icon('download')) : face(f), h('span', { class: 'pk-facts' }, h('span', null, ...[kept ? t('mrOnDevice') : iso(f.name), by && by !== iso(f.name) ? by : null, iso(langName(x.u.lang)), n ? nPages(n) : null].filter((v): v is string => !!v).map((v) => h('span', null, h('span', null, v))))));
  }

  /* ---------- what cannot be shown, and what helps ---------- */
  const act = (label: string, run: () => void, cls: string, ic?: string): HTMLElement => h('button', { type: 'button', class: `btn ${cls}`, onclick: run }, ic ? glyph(ic) : null, h('span', null, label));
  const block = (ic: string, title: string, note: string | null, ...acts: (HTMLElement | null)[]): HTMLElement => h('div', { class: 'pk-say', role: 'status' }, h('span', { class: 'pk-glyph' }, glyph(ic)), h('p', null, title), note ? h('small', null, note) : null, h('div', { class: 'pk-acts' }, ...acts.filter((a): a is HTMLElement => !!a)));
  /** Another release to look at instead: one that is open, and not of an extension that just failed. */
  const other = (x: Way): Way | undefined => { const bad = new Set(ways.filter((y) => y.run?.trouble).map((y) => y.s.sourceId)); const l = ways.filter((y) => y !== x && !refused(y) && !y.run?.trouble); return l.find((y) => !bad.has(y.s.sourceId) && y.u.lang === x.u.lang) ?? l.find((y) => !bad.has(y.s.sourceId)) ?? l[0]; };
  const tryOther = (x: Way, cls = 'tonal'): HTMLElement | null => { const y = other(x); return y ? act(t('pkTry', { a: iso(lead(y)) }), () => show(y), cls) : null; };
  function refusal(x: Way, no: 'external' | 'locked' | 'gone'): HTMLElement {
    const name = o.face(x.s.sourceId).name, words = no === 'external' ? t('pkOutside', { a: iso(name) }) : pageWhy(new PageError(no === 'locked' ? 'locked' : 'gone'), name).title;
    return block(no === 'external' ? 'external' : no === 'locked' ? 'lock' : 'info', words, null, no === 'gone' ? null : act(t('mrOnSite', { a: iso(name) }), () => { sh.close(); o.outside(x.u, x.s); }, 'primary', 'external'), tryOther(x, no === 'gone' ? 'primary' : 'tonal'));
  }
  function trouble(x: Way, e: PageError): HTMLElement {
    const id = e.detail.sourceId, f = o.face(id ?? x.s.sourceId);
    if (e.why === 'needs-page' && id) { const y = other(x); return h('div', { class: 'pk-say pk-site' }, siteBlock(siteOf(e, f.name), () => void pass(x, e, id), y ? { n: ways.filter((v) => v !== x && !refused(v)).length, take: () => show(y) } : undefined)); }
    const words = pageWhy(e, f.name); return block(e.why === 'offline' ? 'cloudOff' : 'info', words.title, words.note, act(t('tryAgain'), () => x.run?.again(), e.why === 'offline' ? 'tonal' : 'primary', 'refresh'), e.why === 'offline' ? null : tryOther(x));
  }
  /** The site's own page is shown and the reader passes its check; then the pages are asked for again, once. */
  async function pass(x: Way, e: PageError, id: string): Promise<void> {
    const engine = engineNow(), f = o.face(id), at = triesOf(x.u, x.s).find((l) => l[0].sourceId === id)?.[0]; if (!engine || !at) return; const y = other(x);
    try {
      const l = await readThroughSite({ source: { id, name: f.name, home: f.home ?? '' }, error: new EngineError('needs-page', e.message, { ...(e.detail.url ? { url: e.detail.url } : {}) }), call: async () => engine.pages(id, at.url, undefined, await rowKept(keysOf(w), id, at.url)), ...(y ? { others: { n: ways.filter((v) => v !== x && !refused(v)).length, take: () => show(y) } } : {}), engine });
      if (gone || !l) return; shelf.keepList(id, at.url, l.map((p) => p.src)); x.run?.again(id);
    } catch (z) { if (!gone) toast(pageWhy(errorOf(z, id), f.name).title, 'error', 5000); } finally { if (o.dark) document.querySelectorAll('.sheet').forEach((s) => s.classList.add('mr-dark')); }
  }

  /* ---------- reading and keeping ---------- */
  function go(page?: number): void { const { u } = cur, id = cur.run?.place?.sourceId; const s = (id && u.spots.find((v) => v.sourceId === id)) || cur.s; sh.close(); o.read(u, s, page); }
  const job = (): MangaJob | undefined => jobFor(w, row.key, cur.u.lang);
  function drawGet(): void {
    get.hidden = o.canKeep === false || !!refused(cur) || own(cur); const j = job(), ready = j?.stage === 'ready', held = !!j && !ready && (!!j.error || j.pause === 'user'), sig = `${j?.stage}|${held}|${j ? Math.round((j.done / Math.max(1, j.total)) * 20) : ''}`; if (get.dataset.sig === sig) return; get.dataset.sig = sig; get.disabled = !!j && !held;
    get.replaceChildren(j && !ready && !held ? h('span', { class: 'mr-ring', style: { '--part': String(j.total ? j.done / j.total : 0) } }) : icon(ready ? 'check' : 'download'), h('span', null, t(ready ? 'mrOnDevice' : j && !held ? 'mrDownloading' : 'mrDownload')));
  }
  async function keep(): Promise<void> {
    get.disabled = true; const had = job(); try { if (had) { await resumeJobs([had.id]); return; } const p = planOf(w, o.table, [row], { title: o.title, choice: cur.s.choice }); if (p.jobs.length) await addJobs(p.jobs); toast(p.chapters ? t('mwDlAdded', { n: num(p.chapters) }) : t('mwDlHad')); } catch { toast(t('mwDlFail'), 'error', 4000); } finally { get.dataset.sig = ''; drawGet(); }
  }
  /** The arrow keys go from page to page. */
  function keys(e: KeyboardEvent): void {
    const at = cur.cells.indexOf(document.activeElement as HTMLButtonElement); if (at < 0 || !/^Arrow/.test(e.key)) return; const y0 = cur.cells[0].offsetTop, row1 = cur.cells.findIndex((c) => c.offsetTop > y0), cols = row1 < 0 ? cur.cells.length : row1, rtl = cur.grid.dir === 'rtl' ? -1 : 1;
    const to = cur.cells[at + (e.key === 'ArrowDown' ? cols : e.key === 'ArrowUp' ? -cols : e.key === 'ArrowRight' ? rtl : -rtl)]; if (to) { e.preventDefault(); e.stopPropagation(); to.focus(); to.scrollIntoView({ block: 'nearest' }); }
  }
  stage.addEventListener('keydown', keys); chips.append(...ways.map((x) => chip(x))); show(cur);
  return { close: () => sh.close() };
}
