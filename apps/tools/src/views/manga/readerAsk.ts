import { formatDateShort, t } from '../../i18n';
import { h, icon, openSheet } from '../../ui/dom';
import { onlyAt, rowsOf, sharesOf, standing, tongueOf, type AskRow, type Asks, type InTongue } from '../../manga/askFirst';
import type { Face } from '../../manga/readTable';
import type { Choice } from '../../manga/releases';
import { langTag } from '../../manga/lang';
import type { Lang, Release } from '../../manga/types';
import type { Spot, Upload } from '../../manga/workRows';
import { bdiLang, face, groupsLine, iso, langName, lines, nPages, nReleases, num } from './readerUi';
import { facesOf, wayWords } from './readerList';
import { rawTag } from './verTagRow';

export interface Picked { lang: Lang; choice?: Choice; sourceId?: string; kept?: Release }
export interface AskOf {
  asks: Asks; faces: ReadonlyMap<string, Face>; asking(): boolean;
  ways(): readonly InTongue[];
  mine(): readonly (Lang | undefined)[];
  kept(s: Spot, lang: Lang): Release | undefined;
  last?: { lang: Lang; groups: readonly string[]; source: string };
  notIn(l: Lang): string;
  pick(p: Picked): void; outside(c: Choice, sourceId: string): void;
  most?: number; all?(): void;
  rest?(): { n: number; others: boolean } | null; askRest?(): void;
}
const ROOM = 2;
const SETTLES = 400, HIS = 2500;
const allRaw = (x: InTongue): boolean => x.ways.length > 0 && x.ways.every((u) => u.marks?.includes('raw'));
const locked = (u: Upload): string | null => (u.access === 'locked' ? t('mrLocked') : u.access === 'external' ? t('mrOutside') : null);

export class AskList {
  readonly el = h('div', { class: 'mr-ways mr-askl' }); count = 0;
  private lang: Lang | null = null; private sure = false; private born = Date.now(); private first = 0; private order = new Map<string, string[]>(); private made = new Map<string, { el: HTMLElement; sig: string }>(); private runs = new Map<string, () => void>(); private timer = 0;
  private chips = h('div', { class: 'mr-langs', role: 'group', 'aria-label': t('mrLangs'), hidden: true }); private rows = h('div', { class: 'mr-askr', role: 'list' }); private note = h('p', { class: 'mr-note mr-asks', role: 'status', hidden: true });
  private top = h('div', { class: 'mr-askt', hidden: true }); private topRows = h('div', { class: 'mr-askr', role: 'list' }); private late = false; private placed = false; private whole = false; private byHand = false; private want: Lang[] = []; private from = new Set<string>();
  private more = h('button', { type: 'button', class: 'btn tonal mr-askm', hidden: true, onclick: () => this.o.askRest?.() });
  constructor(private o: AskOf) { this.el.append(this.chips, this.top, this.rows, this.note, this.more); this.timer = window.setTimeout(() => this.draw(), HIS + 20); }
  stop(): void { clearTimeout(this.timer); }
  get offers(): number { return this.o.asks.source ? this.from.size : this.count; }
  private settle(langs: readonly Lang[], asking: boolean): void {
    if (this.sure && this.lang && langs.includes(this.lang)) return; const mine = this.o.mine(), { lang, at } = tongueOf(langs, mine); this.sure = !!lang && (at === 0 || !asking || (at > 0 && Date.now() - this.born > HIS)); this.lang = this.sure ? lang! : null; if (this.sure) this.want = mine.filter((m): m is Lang => !!m);
  }
  private stand<T extends { id: string }>(k: string, rows: readonly T[]): T[] {
    const l = this.first && Date.now() - this.first > SETTLES ? standing(rows, this.order.get(k) ?? []) : [...rows]; this.order.set(k, l.map((x) => x.id)); if (l.length) this.first ||= Date.now(); return l;
  }
  draw(): void {
    const { asks } = this.o, asking = this.o.asking(), all = this.o.ways(); this.settle(all.map((x) => x.lang), asking); const tongues = this.stand('', all.map((x) => ({ ...x, id: x.lang })));
    if (asks.source && !asks.lang) this.sources(all, asking);
    else if (asks.source) {
      if (tongues.length > 1 || asking) this.chips.hidden = false;
      this.put(this.chips, tongues.map((x) => this.keep(`l${x.lang}`, [x.lang === this.lang, allRaw(x)], () => { this.lang = x.lang; this.sure = true; this.draw(); }, (tap) => h('button', { type: 'button', class: 'chip', 'data-at': `l${x.lang}`, 'aria-pressed': String(x.lang === this.lang), onclick: tap }, bdiLang(x.lang), allRaw(x) ? rawTag(x.lang) : null))));
      const list = all.find((x) => x.lang === this.lang)?.ways ?? [], rows = this.stand(`r${this.lang}`, rowsOf(list, { kept: (s) => !!this.lang && !!this.o.kept(s, this.lang), last: this.o.last })); this.count = rows.length; this.from = new Set(rows.map((r) => r.spot.sourceId));
      this.put(this.rows, this.some(rows, list, this.o.most ?? rows.length, 'all', () => this.o.all?.()));
    } else { this.count = tongues.length; this.put(this.rows, tongues.map((x) => this.tongue(x))); }
    const bare = this.late && !this.topRows.childElementCount, home = bare ? this.top : this.el, say = asking ? t('mrAsking') : bare ? this.o.notIn(this.want[0]) : this.count ? null : t('mrNoWays'); if (this.note.parentElement !== home) { if (bare) home.append(this.note); else this.more.before(this.note); }
    this.note.hidden = !say; this.note.classList.toggle('mr-asks', asking); if (say && this.note.dataset.k !== say) { this.note.dataset.k = say; this.note.replaceChildren(...(asking ? [h('i', { class: 'mr-spin' })] : []), h('span', { dir: 'auto' }, say)); }
    const left = asking || (this.o.most && this.count > this.o.most) ? null : this.o.rest?.(), word = left ? `${t(left.others ? 'mgsOtherLangs' : 'mgsAskRest')} (${num(left.n)})` : ''; this.more.hidden = !left; if (left && this.more.textContent !== word) this.more.textContent = word;
  }
  private sources(all: readonly InTongue[], asking: boolean): void {
    const { his, rest } = sharesOf(all, this.lang ?? undefined, this.want); if (rest.length && (asking || his.length)) this.late = true;
    const of = (k: string, l: readonly InTongue[]): [AskRow[], Upload[]] => { const ways = l.flatMap((x) => x.ways); return [this.stand(k, rowsOf(ways, { kept: (s) => !!this.o.kept(s, s.choice.lang), last: this.o.last })), ways]; };
    const [up, upWays] = of('his', this.late ? his : []), [low, lowWays] = of('rest', this.late ? rest : [...his, ...rest]), mark = this.rows.firstElementChild, y = mark?.getBoundingClientRect().top ?? 0;
    this.count = up.length + low.length; this.from = new Set([...up, ...low].map((r) => r.spot.sourceId));
    this.put(this.rows, this.some(low, lowWays, this.o.most ?? low.length, 'all', () => this.o.all?.()));
    if (!this.late) return;
    if (!this.placed) { this.placed = true; const head = h('p', { class: 'mr-askh' }, bdiLang(this.want[0])); this.top.append(head, this.topRows); this.top.hidden = false; if (asking) this.top.style.minHeight = `${head.offsetHeight + ROOM * (((this.rows.firstElementChild as HTMLElement | null)?.offsetHeight || 64) + 8)}px`; }
    this.put(this.topRows, this.some(up, upWays, this.whole || !low.length || up.length <= ROOM ? up.length : ROOM - 1, 'his', () => { this.whole = this.byHand = true; this.draw(); this.byHand = false; }));
    if (up.length && this.note.parentElement === this.top) this.more.before(this.note);
    const by = mark?.isConnected && !this.byHand ? mark.getBoundingClientRect().top - y : 0; if (by) { const box = this.el.closest('.sheet-body, .mr-card'); if (box) box.scrollTop += by; }
  }
  private some(rows: readonly AskRow[], list: readonly Upload[], n: number, id: string, more: () => void): HTMLElement[] {
    return [...rows.slice(0, n).map((r) => this.row(r, list, rows)), ...(n < rows.length ? [this.keep(id, rows.length, more, (tap) => h('div', { class: 'mr-way', role: 'listitem' }, h('button', { type: 'button', class: 'mr-way-main', 'data-at': id, 'data-icon': 'chevronRight', onclick: tap }, h('span', { class: 'mr-two' }, h('b', null, nReleases(rows.length))), icon('chevronRight'))))] : [])];
  }
  private keep(id: string, says: unknown, run: () => void, make: (tap: () => void) => HTMLElement): HTMLElement {
    this.runs.set(id, run); const sig = JSON.stringify(says), had = this.made.get(id); if (had?.sig === sig) return had.el; const el = make(() => this.runs.get(id)?.()); if (!had) { this.made.set(id, { el, sig }); return el; }
    const btn = (x: HTMLElement): HTMLButtonElement => (x.matches('button') ? x : x.querySelector('button')) as HTMLButtonElement, a = btn(had.el), b = btn(el); a.replaceChildren(...b.childNodes); a.disabled = b.disabled; if (b.ariaPressed) a.ariaPressed = b.ariaPressed; had.sig = sig; return had.el;
  }
  private put(box: HTMLElement, els: readonly HTMLElement[]): void { els.forEach((el, i) => { const at = box.children[i]; if (at === el) return; if (at && !els.includes(at as HTMLElement)) at.replaceWith(el); else box.insertBefore(el, at ?? null); }); while (box.children.length > els.length) box.lastElementChild!.remove(); }

  private row(r: AskRow, list: readonly Upload[], rows: readonly AskRow[]): HTMLElement {
    const { upload: u, spot: s } = r, f = this.o.faces.get(s.sourceId) ?? { id: s.sourceId, name: s.sourceId }, twin = rows.some((x) => x !== r && x.spot.sourceId === s.sourceId);
    const tongue = this.o.asks.lang || (this.want[0] && langTag(u.lang) === langTag(this.want[0])) ? null : iso(langName(u.lang));
    const sub = lines(tongue, groupsLine(u.groups, f.name) || (twin && !u.groups.length ? t('mwNoGroup') : null), u.pages ? nPages(u.pages) : null, u.parts > 1 ? t('mrParts', { n: num(u.parts) }) : null, u.at ? iso(formatDateShort(u.at)) : null, locked(u));
    return this.keep(`r${r.id}`, [f.name, (f as Face).icon, sub, r.kept, r.before, u.marks, u.edition, list.length], () => this.take(r), (tap) => h('div', { class: 'mr-way', role: 'listitem' }, h('button', { type: 'button', class: 'mr-way-main', 'data-at': r.id, disabled: u.access === 'locked', onclick: tap }, face(f, 'big'),
      wayWords(f.name, u, list, sub, r.kept ? h('span', { class: 'rel-tag good mr-have' }, icon('download'), t('mrOnDevice')) : null, r.before ? h('span', { class: 'rel-tag t-last' }, t('mwLastUsed')) : null), u.access === 'external' ? icon('external') : null)));
  }
  private tongue(x: InTongue & { id: string }): HTMLElement {
    const spots = x.ways.flatMap((u) => (u.access === 'open' ? u.spots : [])), ids = [...new Set(spots.map((s) => s.sourceId))], kept = spots.some((s) => this.o.kept(s, x.lang)), before = this.o.last?.lang === x.lang, raw = allRaw(x);
    return this.keep(`t${x.lang}`, [spots.length, ids.map((id) => this.o.faces.get(id)?.name), kept, before, raw], () => this.o.pick({ lang: x.lang }), (tap) => h('div', { class: 'mr-way', role: 'listitem' }, h('button', { type: 'button', class: 'mr-way-main', 'data-at': `t${x.lang}`, disabled: !spots.length, onclick: tap },
      h('span', { class: 'mr-two' }, h('span', { class: 'mr-way-name' }, h('b', null, bdiLang(x.lang)), raw ? rawTag(x.lang) : null, before ? h('span', { class: 'rel-tag t-last' }, t('mwLastUsed')) : null), h('small', null, lines(nReleases(spots.length), kept ? t('mrOnDevice') : null))), facesOf(ids, this.o.faces, 4))));
  }
  private take(r: AskRow): void {
    const { choice, sourceId } = r.spot, lang = r.upload.lang; if (r.upload.access !== 'open') { this.o.outside(choice, sourceId); return; }
    const kept = r.kept ? this.o.kept(r.spot, lang) : undefined; this.o.pick({ lang, choice: onlyAt(choice, sourceId) ?? choice, sourceId, ...(kept ? { kept } : {}) });
  }
}

export interface AskSheet { draw(): void; close(): void; offers(): number }
export function openAsk(o: AskOf & { lacks?(): string | null; chapter(): string | null; title: string; dark: boolean; left(): void }): AskSheet {
  let done = false; const list = new AskList({ ...o, pick: (p) => { done = true; sh.close(); o.pick(p); } });
  const sh = openSheet(o.title, t('close'), { onClose: () => { list.stop(); if (!done) o.left(); } }); sh.el.classList.add('mr-sheet', 'mr-ask'); if (o.dark) sh.el.classList.add('mr-dark'); if (o.asking()) sh.el.classList.add('live');
  const name = h('span', { dir: 'auto' }), work = h('small', { dir: 'auto' }, o.asks.source && !o.lacks ? t('mrAskWhere') : o.title); sh.el.querySelector('.sheet-head h3')?.replaceChildren(name, work); const why = o.lacks ? h('div', { class: 'mr-lacks' }, h('b', { dir: 'auto' }), h('p', null, t('mrAskWhere'))) : null; sh.body.append(...(why ? [why] : []), list.el);
  const draw = (): void => { const c = o.chapter(); name.textContent = c ?? o.title; work.hidden = !c; sh.el.setAttribute('aria-label', c ? `${o.title}, ${c}` : o.title); if (why) { const say = o.lacks!(); why.firstElementChild!.textContent = say ?? '\u00a0'; why.classList.toggle('off', !say); } list.draw(); }; draw();
  return { draw, offers: () => list.offers, close: () => { done = true; sh.close(); } };
}
