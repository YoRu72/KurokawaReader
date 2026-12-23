// The chapters beside the page (a sheet on a phone, the panel at the side on a computer), and the releases of one chapter:
// another one is taken in place, the page stays.
import { formatDateShort, t } from '../../i18n';
import { h, icon } from '../../ui/dom';
import { langMatch, langTag } from '../../manga/lang';
import type { Face } from '../../manga/readTable';
import type { Choice } from '../../manga/releases';
import type { ChapterRow, Lang } from '../../manga/types';
import { bdiLang, btn, chapterHead, chapterName, face, glyph, groupsLine, iso, langName, lines, nPages, num } from './readerUi';

export interface ListHost {
  rows(): readonly ChapterRow[]; volumes(): readonly ChapterRow[]; faces: ReadonlyMap<string, Face>;
  now(): { key: string; lang: Lang; page: number; pages: number } | null; langs(): Lang[];
  /** Before every drawing: what the rows are asked about is looked up. */ look(): void;
  read(r: ChapterRow): boolean; marked(r: ChapterRow): boolean;
  /** On the device, on its way (0–1), or not. */ kept(r: ChapterRow, lang: Lang): 'ready' | number | null; canKeep(): boolean; keep(r: ChapterRow, lang: Lang): void;
  open(r: ChapterRow, lang: Lang): void; releases(): void; /** Its pages as small pictures. */ peek(r: ChapterRow, lang: Lang): void;
}
const inLang = (r: ChapterRow, l: Lang): boolean => [...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)].some((x) => langMatch(x.lang, l) > 0 && x.access !== 'gone');
const spots = (r: ChapterRow, l: Lang): string[] => [...new Set([...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)].filter((x) => langMatch(x.lang, l) > 0).flatMap((x) => x.places.map((p) => p.sourceId)))];
export const facesOf = (ids: readonly string[], all: ReadonlyMap<string, Face>, most = 6): HTMLElement => h('span', { class: 'mr-faces' }, ...ids.slice(0, most).map((id) => face(all.get(id) ?? { name: id })), ids.length > most ? h('small', null, `+${num(ids.length - most)}`) : null);

let up = true;
export class ChapterList {
  readonly el = h('div', { class: 'mr-list' }); private lang: Lang | null = null; private sig = ''; private rows = new Map<string, { el: HTMLElement; sig: string }>();
  constructor(private o: ListHost) { this.el.addEventListener('keydown', this.keys); }
  private keys = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const all = [...this.el.querySelectorAll<HTMLElement>('.mr-ch-open')], i = all.indexOf(document.activeElement as HTMLElement); if (i < 0) return; e.preventDefault(); e.stopPropagation(); all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  get order(): boolean { return up; }
  flip(): void { up = !up; this.sig = ''; this.draw(); this.toNow(); }
  /** The chapter read now in the middle of the list. */
  toNow(): void { const k = this.o.now()?.key; const r = k ? this.rows.get(k)?.el : undefined; r?.scrollIntoView({ block: 'center' }); }
  /** Only the rows that say something else now are made anew: a list of a thousand stays quick while pages and files come. */
  draw(): void {
    this.o.look(); const now = this.o.now(), langs = this.o.langs(), faces = this.o.faces; if (!this.lang || !langs.some((l) => langMatch(l, this.lang!) === 2)) this.lang = (now && langs.find((l) => langMatch(l, now.lang) > 0)) ?? langs[0] ?? now?.lang ?? null; const lang = this.lang;
    const vols = this.o.rows().length ? [] : this.o.volumes(); const list = [...(vols.length ? vols : this.o.rows())].filter((r) => !lang || inLang(r, lang)); if (!up) list.reverse();
    const says = (r: ChapterRow): string => { const k = lang ? this.o.kept(r, lang) : null, at = spots(r, lang ?? ''), on = now?.key === r.key; return [lang, r.title, r.releases.length, at.length, at.slice(0, 6).filter((x) => faces.has(x)).length, this.o.read(r), this.o.marked(r), typeof k === 'number' ? Math.round(k * 20) : k, this.o.canKeep(), on ? `${now!.page}/${now!.pages}` : ''].join('|'); };
    const had = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.mr-ch')?.dataset.k, was = this.rows; let other = 0;
    const next = new Map(list.map((r) => { const s = says(r), old = was.get(r.key); if (old?.sig === s) return [r.key, old] as const; const el = this.row(r, lang ?? '', now?.key === r.key); old?.el.replaceWith(el); other++; return [r.key, { el, sig: s }] as const; }));
    const sig = JSON.stringify([lang, langs, up, faces.size, list.map((r) => r.key)]), whole = sig !== this.sig; if (!whole && !other) return; this.rows = next; this.sig = sig;
    if (whole) {
      const y = this.scroller()?.scrollTop ?? 0;
      this.el.replaceChildren(
        langs.length > 1 ? h('div', { class: 'mr-langs', role: 'group', 'aria-label': t('mrLangs') }, ...langs.map((l) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(l === lang), onclick: () => { this.lang = l; this.draw(); } }, bdiLang(l)))) : '',
        h('div', { class: 'mr-chs', role: 'list' }, ...list.map((r) => next.get(r.key)!.el)),
        faces.size ? h('button', { type: 'button', class: 'mr-exts', onclick: () => this.o.releases() }, facesOf([...faces.keys()], faces), h('span', { class: 'mr-two' }, faces.size === 1 ? t('mrExt1') : t('mrExts', { n: num(faces.size) })), icon('chevronRight')) : '');
      const s = this.scroller(); if (s) s.scrollTop = y;
    }
    if (had) next.get(had)?.el.querySelector<HTMLElement>('.mr-ch-open')?.focus({ preventScroll: true });
  }
  private scroller(): HTMLElement | null { return this.el.closest<HTMLElement>('.sheet-body, .mr-side-body'); }
  private row(r: ChapterRow, lang: Lang, on: boolean): HTMLElement {
    const mine = r.releases.filter((x) => langMatch(x.lang, lang) > 0), pages = mine.find((x) => x.pages)?.pages, read = this.o.read(r), kept = this.o.kept(r, lang); const now = on ? this.o.now() : null;
    const el = h('div', { class: `mr-ch ${on ? 'on' : ''} ${read && !on ? 'read' : ''}`, role: 'listitem', 'data-k': r.key },
      h('button', { type: 'button', class: 'mr-ch-open', 'aria-current': on ? 'true' : null, onclick: () => this.o.open(r, lang) }, h('span', { class: 'mr-ch-name' }, this.o.marked(r) ? glyph('markOn') : null, h('span', { dir: 'auto' }, chapterName(r))),
        h('span', { class: 'mr-ch-sub' }, facesOf(spots(r, lang), this.o.faces), h('small', null, now && now.pages ? t('mrPageOf', { n: num(now.page + 1), all: num(now.pages) }) : lines(pages ? nPages(pages) : null, read ? t('mrRead') : null)))),
      btn('images', t('pkOpenOf', { x: iso(chapterHead(r)) }), () => this.o.peek(r, lang), 'mr-ch-look'),
      this.o.canKeep() ? kept === 'ready' ? h('span', { class: 'mr-ch-have', role: 'img', 'aria-label': t('mrOnDevice'), title: t('mrOnDevice') }, icon('check')) : kept !== null ? h('span', { class: 'mr-ring', role: 'progressbar', 'aria-label': t('mrDownloading'), style: { '--part': String(kept) } }) : btn('download', `${t('mrDownload')}: ${chapterHead(r)}`, () => this.o.keep(r, lang), 'mr-ch-get') : null);
    return el;
  }
}

/* ---------- the releases of a chapter ---------- */
export interface WaysHost { faces: ReadonlyMap<string, Face>; /** Every way to read it, by language. */ ways(): { lang: Lang; ways: Choice[] }[]; now(): { way: Choice; sourceId?: string; lang: Lang } | null; pick(c: Choice, sourceId: string): void; peek(c: Choice, sourceId: string): void; again?: () => void; asking(): boolean }
const same = (a: Choice, b: Choice): boolean => a.releases[0]?.id === b.releases[0]?.id;
export class WaysList {
  readonly el = h('div', { class: 'mr-ways' }); private lang: Lang | null = null; private sig = '';
  constructor(private o: WaysHost) {}
  draw(): void {
    const all = this.o.ways(), now = this.o.now(); if (!this.lang || !all.some((x) => x.lang === this.lang)) this.lang = all.find((x) => now && langMatch(x.lang, now.lang) > 0)?.lang ?? all[0]?.lang ?? null;
    const list = all.find((x) => x.lang === this.lang)?.ways ?? []; const sig = JSON.stringify([this.lang, all.map((x) => [x.lang, x.ways.length]), list.map((c) => c.releases.map((r) => [r.id, r.places.length])), now && [now.way.releases[0]?.id, now.sourceId], this.o.faces.size, this.o.asking()]); if (sig === this.sig) return; this.sig = sig;
    this.el.replaceChildren(
      all.length > 1 ? h('div', { class: 'mr-langs', role: 'group', 'aria-label': t('mrLangs') }, ...all.map((x) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(x.lang === this.lang), onclick: () => { this.lang = x.lang; this.draw(); } }, bdiLang(x.lang), h('small', null, num(x.ways.length))))) : '',
      ...list.map((c) => this.card(c, now)), !list.length ? h('p', { class: 'mr-note' }, t(this.o.asking() ? 'mrAsking' : 'mrNoWays')) : this.o.asking() ? h('p', { class: 'mr-note mr-asks' }, h('i', { class: 'mr-spin' }), t('mrAsking')) : '');
  }
  private card(c: Choice, now: ReturnType<WaysHost['now']>): HTMLElement {
    const on = !!now && same(c, now.way), places = [...new Map(c.releases[0].places.map((p) => [p.sourceId, p])).values()], first = this.o.faces.get(places[0]?.sourceId ?? ''); const at = Math.max(0, ...c.releases.map((r) => r.at ?? 0));
    const who = c.groups.length ? c.groups.map(iso).join(' + ') : first?.name ?? places[0]?.sourceId ?? '';
    const sub = lines(groupsLine(c.groups, first?.name) && places.length === 1 && first ? iso(first.name) : null, c.pages ? nPages(c.pages) : null, c.releases.length > 1 ? t('mrParts', { n: num(c.releases.length) }) : null, c.edition !== 'main' ? t('mrEdition') : null, at ? formatDateShort(at) : null, c.access === 'locked' ? t('mrLocked') : c.access === 'external' ? t('mrOutside') : null);
    return h('div', { class: `mr-way ${on ? 'on' : ''}` }, h('div', { class: 'mr-way-top' },
      h('button', { type: 'button', class: 'mr-way-main', 'aria-pressed': String(on), disabled: c.access === 'locked', onclick: () => this.o.pick(c, places[0].sourceId) }, face(first ?? { name: who }, 'big'), h('span', { class: 'mr-two' }, h('b', { dir: 'auto' }, who), h('small', null, sub || langName(c.lang))), c.access === 'external' ? icon('external') : on ? icon('check') : null),
      c.access === 'open' ? btn('images', t('pkOpenOf', { x: iso(who) }), () => this.o.peek(c, on && now?.sourceId ? now.sourceId : places[0].sourceId)) : null),
      places.length > 1 ? h('div', { class: 'mr-way-at', role: 'group', 'aria-label': t('mrFrom') }, ...places.map((p) => { const f = this.o.faces.get(p.sourceId), here = on && now?.sourceId === p.sourceId; return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(here), onclick: () => this.o.pick(c, p.sourceId) }, face(f ?? { name: p.sourceId }), h('span', null, f?.name ?? p.sourceId)); })) : null);
  }
}
export const tagOf = (l: Lang): Lang => langTag(l);
