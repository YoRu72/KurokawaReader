// The page between two chapters: what was read, what comes next and where from. It never asks when there is nothing to
// decide; it says what changed (another extension, another group, chapters nobody has), and only stops where the next
// chapter is not in the reader's language, could not be had, does not exist, or may be another work's of the same name.
import { formatDate, t } from '../../i18n';
import { h, icon, toast } from '../../ui/dom';
import type { Lacking } from '../../manga/askFirst';
import type { NetPage } from '../../manga/chapterPages';
import { expectedAt, type InLang, type Onward } from '../../manga/nextUp';
import { relationsShown, type Asked, type Place } from '../../manga/policy';
import type { ReadRun, RunChapter } from '../../manga/readRun';
import type { ReadTable } from '../../manga/readTable';
import { pictureSrc } from '../../manga/covers';
import { marked } from '../../manga/releaseMarks';
import { groupKey, type Choice } from '../../manga/releases';
import type { ChapterRow, Lang, WorkRelation, Work } from '../../manga/types';
import { bareWork, type CoverWork } from '../../manga/coverOf';
import { showCover } from './coverView';
import { pageThumb } from './pageThumb';
import { packOf } from './partUi';
import type { AskList } from './readerAsk';
import { action, bdiLang, chapterHead, chapterName, face, glyph, groupsLine, iso, langFact, langIn, langName, lines, nPages, nReleases, num, switchRow } from './readerUi';
import { veil } from './veil';
import { rawTag } from './verTagRow';

/** Its own name beneath «Chapter 12» or «Part 2», and a part's original one small. */
const under = (r: ChapterRow): (HTMLElement | null)[] => [r.title && (r.number !== null || packOf(r.key)) ? h('p', { class: 'mr-under', dir: 'auto' }, r.title) : null, r.sub ? h('p', { class: 'mr-orig', dir: 'auto' }, r.sub) : null];

/** The extension, and that it is the original it has. */
const nameRaw = (name: string, way: Choice): HTMLElement => h('span', { class: 'mr-way-name' }, h('b', { dir: 'auto' }, name), way.releases.some((r) => marked(r, 'raw')) ? rawTag(way.lang) : null);

export interface BetweenHost {
  run(): ReadRun; table: ReadTable; title(): string; strip(): boolean; rtl(): boolean; /** «Always go on in …»; null: he is asked for the language each time. */ goOn(): Lang | undefined | null; setGoOn(l: Lang | undefined): void;
  /** Read it in another language, this once. */ inLang(row: ChapterRow, l: Lang): void;
  open(row: ChapterRow, ways: Choice[]): void; choose(c: RunChapter): void; again(dir: 1 | -1): void;
  /** What stands where something could not be had. */ why(c: RunChapter): HTMLElement;
  wished(row: ChapterRow | null): boolean; wish(row: ChapterRow | null): void; outside(row: ChapterRow, c: Choice): void; work(key: string): void; leave(): void;
  /** The rows he picks from when his extension does not have the chapter. */ ask(row: ChapterRow, dir: 1 | -1): AskList;
  /** An extension that names nobody, but shows this group's uploads (its `groupKey`). */ carries(sourceId: string, lang: Lang): string | undefined;
}
const thumbs = new WeakMap<NetPage, HTMLCanvasElement>();
async function small(p: NetPage, to: HTMLElement): Promise<void> { const had = thumbs.get(p) ?? (p.data && (await pageThumb(p.data))); if (had) { thumbs.set(p, had); to.replaceChildren(had); } }
/** The work's own cover, wherever it can be had. */
export const workCover = (w: CoverWork, cls: string): HTMLElement => showCover(h('span', { class: `mr-art ${cls}` }), w);
/** A picture of a related work, under its veil. */
export function coverArt(w: Asked & { cover?: string }, cls: string, place: Place = 'library'): HTMLElement {
  const el = h('span', { class: `mr-art ${cls}` }), url = w.cover; if (!url || veil(el, w, place) === 'none') return el; void pictureSrc(url).then((p) => { const i = h('img', { src: p.src, alt: '', onload: () => { el.classList.add('in'); p.release(); } }); el.append(i); }, () => undefined); return el;
}

export class Card {
  readonly el = h('div', { class: 'cm-between-card mr-card' }); private sig = ''; private all = false; private shots: { p: NetPage; el: HTMLElement }[] = [];
  /** `from`: the chapter it stands after; else `to`: the one it stands before. */
  constructor(private o: BetweenHost, private from: RunChapter | null, private to: RunChapter | null) {
    // (Told by the browser when its size changes, so that nothing is measured while pages move.)
    new ResizeObserver(() => this.el.classList.toggle('over', this.el.scrollHeight > this.el.clientHeight + 1)).observe(this.el); this.update();
  }
  /** The room it needs in a strip. */
  need = 0;
  update(): void {
    const run = this.o.run(), strip = this.o.strip(); const from = this.from && (run.byNo(this.from.no) ?? this.from), to = this.to && (run.byNo(this.to.no) ?? this.to);
    if (!from) { if (to) this.back(to, run.wait(-1), strip); return; }
    const i = run.chapters.indexOf(from), next = i >= 0 ? run.chapters[i + 1] ?? run.wait(1) : undefined;
    // (Come to from behind, one page per screen: it says what comes that way.)
    if (!strip && next && run.cur === next && run.chapters.includes(next)) { this.back(next, from, strip); return; }
    this.on(from, next, next ? null : run.onward(from, 1), strip);
  }
  private put(sig: unknown, need: number, draw: () => (HTMLElement | null)[]): void { this.need = need; const s = JSON.stringify(sig); if (s === this.sig) return; this.sig = s; this.shots = []; const had = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).textContent : null; this.el.replaceChildren(...draw().filter((x): x is HTMLElement => !!x)); if (had) [...this.el.querySelectorAll('button')].find((b) => b.textContent === had)?.focus({ preventScroll: true }); }
  private face(c: RunChapter): { name: string; el: HTMLElement } { if (c.file) return { name: t('mrOnDevice'), el: h('span', { class: 'mr-face big own' }, icon('download')) }; const id = this.o.run().sourceOf(c) ?? '', f = this.o.table.faces.get(id); return { name: f?.name ?? id, el: face(f ?? { name: id || '?' }, 'big') }; }
  private name(id: string): string { return iso(this.o.table.faces.get(id)?.name ?? id); }

  private hole(gap: NonNullable<Lacking['hole']>): string { return gap[0] === gap[1] ? t('mrHole1', { n: num(gap[0]) }) : t('mrHole', { a: num(gap[0]), b: num(gap[1]) }); }
  /** The words for what is not as before. */
  private notes(row: ChapterRow, c: RunChapter | null, o: Extract<Onward, { kind: 'chapter' }> | null): string[] {
    const gap = c ? c.hole : o!.hole, passed = c ? c.passed : o!.passed, ch = c ? c.change : o!.change, out: string[] = [], lang = langIn(c?.way.lang ?? o!.ways[0].lang);
    if (gap) out.push(this.hole(gap));
    if (passed.length) out.push(t('mrPassed', { lang: iso(langIn(this.o.run().lang)), names: passed.slice(0, 3).map((r) => iso(chapterHead(r))).join(', ') })); if (ch.without) out.push(t('mrPassedAt', { a: this.name(ch.without.source), names: ch.without.rows.slice(0, 3).map((r) => iso(chapterHead(r))).join(', ') }));
    if (ch.lang) out.push(t('mrNowLang', { lang: iso(lang) }));
    else if (ch.source) out.push(t(ch.source.lacks ? 'mrLacks' : 'mrMoved', { a: this.name(ch.source.from), b: this.name(ch.source.to), ch: iso(chapterHead(row)) }));
    if (ch.groups && !ch.lang) { const g = (c?.way ?? o!.ways[0]).groups, own = c && this.o.table.faces.get(this.o.run().sourceOf(c) ?? '')?.name; /* (an extension that writes itself in as the group says nothing new, nor one that shows the same group's uploads without its name) */ const at = c ? this.o.run().sourceOf(c) : o!.ways[0].releases[0]?.places[0]?.sourceId, same = !g.length && !!at && !!this.from && this.o.carries(at, (c?.way ?? o!.ways[0]).lang) === groupKey(this.from.way.groups); if (!same && (!own || g.join().toLowerCase() !== own.toLowerCase())) out.push(g.length ? t('mrNowGroup', { g: iso(g.join(' + ')) }) : t('mrNowNoGroup')); } if (ch.edition) out.push(t('mrNowEdition')); return out;
  }
  private head(c: RunChapter): HTMLElement { return h('div', { class: `mr-was ${c.done ? 'done' : ''}` }, h('span', { class: 'mr-tick' }, c.done ? icon('check') : null), h('span', { dir: 'auto' }, chapterName(c.row))); }

  private on(from: RunChapter, next: RunChapter | undefined, o: Onward | Lacking | null, strip: boolean): void {
    if (!next && o?.kind === 'source') { this.lacks(o, from, null, strip); return; } if (next || o?.kind === 'chapter') {
      const row = next?.row ?? (o as Extract<Onward, { kind: 'chapter' }>).row, way = next?.way ?? (o as Extract<Onward, { kind: 'chapter' }>).ways[0], state = next?.state ?? 'list', count = next?.pages?.pages.length ?? way.pages; const notes = this.notes(row, next ?? null, next ? null : (o as Extract<Onward, { kind: 'chapter' }>));
      const src = next && state === 'ready' ? this.face(next) : null; const shots = !strip && state === 'ready' ? next!.pages!.pages.slice(0, 3) : []; const failed = state === 'failed';
      const why = failed ? [next!.why?.why, next!.why?.detail.sourceId] : 0;
      this.put(['on', from.row.key, from.done, row.key, state, src?.name, count, notes, shots.map((p) => p.id), why, strip, this.o.table.faces.size], strip ? (failed ? 480 : 340 + notes.length * 48) : 0, () => [
        this.head(from), h('i', { class: 'mr-line' }), h('h2', { class: 'mr-big', dir: 'auto' }, chapterHead(row)), ...under(row),
        failed ? this.o.why(next!) : src ? h('button', { type: 'button', class: 'mr-from', onclick: () => this.o.choose(next!) }, src.el, h('span', { class: 'mr-two' }, nameRaw(src.name, way), h('small', null, lines(langFact(way.lang), groupsLine(way.groups, src.name), count ? nPages(count) : null))), icon('check')) : h('div', { class: 'mr-from wait', role: 'status' }, h('i', { class: 'mr-spin' }), h('span', { class: 'mr-two' }, t('mrGetting'))),
        ...(failed ? [] : notes.map((n) => h('p', { class: 'mr-why', dir: 'auto' }, n))),
        shots.length ? h('div', { class: 'mr-shots', dir: this.o.rtl() ? 'rtl' : 'ltr', 'aria-hidden': 'true' }, ...shots.map((p) => { const el = h('span', { class: 'mr-shot' }); this.shots.push({ p, el }); return el; })) : null,
      ]);
      for (const s of this.shots) if (!s.el.firstChild && s.p.data) void small(s.p, s.el); return;
    }
    if (o?.kind === 'language') { this.language(from, o, strip); return; }
    if (o?.kind === 'unsure') { this.put(['unsure', from.row.key, from.done, ...this.unsureSig(o), strip], strip ? 620 : 0, () => [h('div', { class: 'mr-work' }, workCover(this.o.table.work!, 'mr-cov'), h('div', { class: 'mr-two' }, h('b', { dir: 'auto' }, this.o.title()), this.head(from))), ...this.unsure(o)]); return; }
    this.end(from, strip);
  }

  private list: { key: string; list: AskList } | null = null;
  /** His extension does not have the chapter: he picks where it is read from. Nothing else takes over by itself. */
  private lacks(o: Lacking, from: RunChapter | null, to: RunChapter | null, strip: boolean): void {
    const key = `${o.row.key} ${o.from}`, dir = from ? 1 : -1; if (this.list?.key !== key) { this.list?.list.stop(); this.list = { key, list: this.o.ask(o.row, dir) }; } const { list } = this.list; list.draw(); const asking = !this.o.table.done, ch = iso(chapterHead(o.row));
    this.put(['at', from?.row.key, from?.done, to?.row.key, key, this.o.table.faces.get(o.from)?.name, o.hole, o.later?.row.key, asking, strip], strip ? 330 + Math.max(1, Math.min(5, list.count)) * 82 + (o.later ? 70 : 0) + (o.hole ? 48 : 0) : 0, () => [
      from ? this.head(from) : h('p', { class: 'mr-label' }, t('mrPrevious')), from ? h('i', { class: 'mr-line' }) : null, h('h2', { class: 'mr-big mid', dir: 'auto' }, asking ? t(from ? 'mrLookNext' : 'mrLookPrev') : t('mrLacksAt', { a: this.name(o.from), ch })), asking ? null : h('p', { class: 'mr-under' }, t('mrAskWhere')), list.el, o.hole ? h('p', { class: 'mr-why', dir: 'auto' }, this.hole(o.hole)) : null,
      o.later && !asking ? action(t('mrGoOnAt', { ch: iso(chapterHead(o.later.row)), a: this.name(o.from) }), () => this.o.open(o.later!.row, o.later!.ways), 'tonal mr-wide', 'skipFwd') : null,
      to ? h('div', { class: 'mr-was here' }, glyph('down'), h('span', { dir: 'auto' }, chapterName(to.row))) : null,
    ]);
  }

  private language(from: RunChapter, o: Extract<Onward, { kind: 'language' }>, strip: boolean): void {
    const mine = this.o.run().lang, w = this.o.table.work!, asking = !this.o.table.done, goOn = this.o.goOn(), first = goOn && o.langs.some((l) => l.lang === goOn) ? goOn : o.langs[0]?.lang; const shown = this.all ? o.langs : o.langs.slice(0, 2), wished = this.o.wished(o.row);
    this.put(['lang', from.row.key, from.done, o.row.key, mine, o.langs.map((l) => [l.lang, l.count]), o.later?.row.key, o.outside.length, this.all, goOn, asking, wished, strip], strip ? 700 : 0, () => [
      h('div', { class: 'mr-work' }, workCover(w, 'mr-cov'), h('div', { class: 'mr-two' }, h('b', { dir: 'auto' }, this.o.title()), this.head(from))),
      h('h2', { class: 'mr-big mid', dir: 'auto' }, t(o.later ? (o.row.number === null ? 'mrLacksInNamed' : 'mrLacksIn') : o.row.number === null ? 'mrNotOutNamed' : 'mrNotOut', { ch: iso(chapterHead(o.row)), lang: iso(langIn(mine)) })),
      o.langs.length ? h('p', { class: 'mr-under' }, t('mrGoOnAsk')) : asking ? h('p', { class: 'mr-under mr-asks' }, h('i', { class: 'mr-spin' }), t('mrAsking')) : null,
      o.langs.length ? h('div', { class: 'mr-group' }, ...shown.map((l, i) => this.langRow(l, o.row, i === 0)), o.langs.length > shown.length ? h('button', { type: 'button', class: 'mr-lang', 'data-icon': 'chevronRight', onclick: () => { this.all = true; this.update(); } }, h('b', null, o.langs.length - shown.length === 1 ? t('mrLang1More') : t('mrLangsMore', { n: num(o.langs.length - shown.length) })), icon('chevronRight')) : null) : null,
      first && goOn !== null ? h('div', { class: 'mr-group' }, switchRow(t('mrGoOn', { lang: iso(langIn(first)) }), t('mrGoOnNote', { lang: iso(langIn(mine)) }), !!goOn, (on) => this.o.setGoOn(on ? first : undefined))) : null,
      o.later ? action(t('mrSkipTo', { ch: iso(chapterHead(o.later.row)), lang: iso(langIn(mine)) }), () => this.o.open(o.later!.row, o.later!.ways), 'tonal mr-wide', 'skipFwd') : null,
      o.outside.length && !o.langs.length ? action(t('mrOutsideOpen'), () => this.o.outside(o.row, o.outside[0]), 'tonal mr-wide', 'external') : null,
      action(t(wished ? 'mrTold' : 'mrTell', { lang: iso(langIn(mine)) }), () => this.o.wish(o.row), 'tonal mr-wide mr-bell', wished ? 'check' : 'bell'),
    ]);
  }
  /** Only an extension that may have another work of the same name goes on: he is told, and it is his to choose. */
  private unsure(o: Extract<Onward, { kind: 'unsure' }>): (HTMLElement | null)[] {
    const b = this.name(o.from), table = this.o.table, no = (): void => { const undo = table.notThis(o.from, o.at); toast(t('mwSplit', { name: b }), 'info', 6000, { label: t('undo'), run: undo }); };
    return [
      h('h2', { class: 'mr-big mid', dir: 'auto' }, t('mrUnsure', { ch: iso(chapterHead(o.row)), b })), h('p', { class: 'mr-under', dir: 'auto' }, t('mrUnsureNote')),
      table.done ? null : h('p', { class: 'mr-under mr-asks' }, h('i', { class: 'mr-spin' }), t('mrAsking')),
      action(t('mrReadFrom', { b }), () => this.o.open(o.row, o.ways), `${o.later ? 'tonal' : 'primary'} mr-wide`, 'books'),
      o.later ? action(t('mrSkipTo', { ch: iso(chapterHead(o.later.row)), lang: iso(langIn(this.o.run().lang)) }), () => this.o.open(o.later!.row, o.later!.ways), 'primary mr-wide', 'skipFwd') : null,
      action(t('mwNotThis'), no, 'tonal mr-wide', 'close'),
    ];
  }
  private unsureSig(o: Extract<Onward, { kind: 'unsure' }>): unknown[] { return [o.row.key, o.from, o.at, o.later?.row.key, this.o.table.done, this.o.table.faces.size]; }
  private langRow(l: InLang, row: ChapterRow, first: boolean): HTMLElement { return h('div', { class: 'mr-lang' }, h('span', { class: 'mr-two' }, h('b', null, bdiLang(l.lang)), h('small', null, nReleases(l.count))), h('button', { type: 'button', class: `btn ${first ? 'primary' : 'tonal'}`, 'aria-label': t('mrReadIn', { lang: iso(langIn(l.lang)) }), onclick: () => this.o.inLang(row, l.lang) }, t('mrReadBtn'))); }

  private end(from: RunChapter, strip: boolean): void {
    const w = this.o.table.work!, over = w.status === 'finished', asking = !this.o.table.done; const at = over || asking ? undefined : expectedAt(this.o.table.table.rows, this.o.run().lang); const rel: WorkRelation[] = asking ? [] : relationsShown(w).filter((r) => r.cover).slice(0, 4), wished = this.o.wished(null);
    this.put(['end', from.row.key, from.done, over, asking, at, rel.map((r) => r.key), wished, strip], strip ? (rel.length ? 640 : 460) : 0, () => [
      h('div', { class: 'mr-work' }, workCover(w, 'mr-cov'), h('div', { class: 'mr-two' }, h('b', { dir: 'auto' }, this.o.title()), this.head(from))),
      h('h2', { class: 'mr-big mid' }, asking ? t('mrLookNext') : t(over ? 'mrTheEnd' : 'mrUpToDate')), asking ? h('p', { class: 'mr-under mr-asks' }, h('i', { class: 'mr-spin' }), t('mrAsking')) : h('p', { class: 'mr-under' }, over ? t('mrTheEndNote') : at ? t('mrExpected', { d: formatDate(at) }) : t('mrNoneYet')),
      rel.length ? h('div', { class: 'mr-rel' }, h('b', null, t('mrRelated')), h('div', { class: 'mr-rel-row' }, ...rel.map((r) => h('button', { type: 'button', class: 'mr-rel-one', onclick: () => this.o.work(r.key) }, coverArt(r, 'mr-cov', 'browse'), h('span', { dir: 'auto' }, r.title))))) : null,
      over || asking ? null : action(t(wished ? 'mrToldNext' : 'mrTellNext'), () => this.o.wish(null), 'tonal mr-wide mr-bell', wished ? 'check' : 'bell'),
      asking ? null : action(t('mrToWork'), () => this.o.leave(), 'tonal mr-wide', 'books'),
    ]);
  }

  /** Before the first page: what lies behind it. */
  private back(to: RunChapter, prev: RunChapter | undefined, strip: boolean): void {
    const run = this.o.run(), o = prev ? null : run.onward(to, -1), row = prev?.row ?? (o?.kind === 'chapter' ? o.row : undefined), state = prev?.state ?? 'list', asking = !this.o.table.done; if (o?.kind === 'source') { this.lacks(o, null, to, strip); return; }
    if (o?.kind === 'unsure') { this.put(['before', to.row.key, ...this.unsureSig(o), strip], strip ? 480 : 0, () => this.unsure(o)); return; }
    if (!row) {
      const l = o?.kind === 'language' ? o : null;
      this.put(['start', to.row.key, l?.row.key, l?.langs.map((x) => x.lang), asking, strip], strip ? 340 : 0, () => l ? [h('h2', { class: 'mr-big mid', dir: 'auto' }, t(l.row.number === null ? 'mrLacksInNamed' : 'mrLacksIn', { ch: iso(chapterHead(l.row)), lang: iso(langIn(run.lang)) })), h('div', { class: 'mr-group' }, ...l.langs.slice(0, 3).map((x, i) => this.langRow(x, l.row, i === 0)))]
        : [h('h2', { class: 'mr-big mid' }, t(asking ? 'mrLookPrev' : 'mrBegins')), h('p', { class: 'mr-under', dir: 'auto' }, asking ? t('mrAsking') : chapterName(to.row))]); return;
    }
    const src = prev && state === 'ready' ? this.face(prev) : null;
    this.put(['back', to.row.key, row.key, state, src?.name, prev?.why?.why, prev?.why?.detail.sourceId, strip, this.o.table.faces.size], strip ? 340 : 0, () => [
      h('p', { class: 'mr-label' }, t('mrPrevious')), h('h2', { class: 'mr-big', dir: 'auto' }, chapterHead(row)), ...under(row),
      state === 'failed' ? this.o.why(prev!) : src ? h('button', { type: 'button', class: 'mr-from', onclick: () => this.o.choose(prev!) }, src.el, h('span', { class: 'mr-two' }, nameRaw(src.name, prev!.way), h('small', null, lines(langFact(prev!.way.lang), prev!.pages ? nPages(prev!.pages.pages.length) : null)))) : h('div', { class: 'mr-from wait', role: 'status' }, h('i', { class: 'mr-spin' }), h('span', { class: 'mr-two' }, t('mrGetting'))),
      h('div', { class: 'mr-was here' }, glyph('down'), h('span', { dir: 'auto' }, chapterName(to.row))),
    ]);
  }
}
