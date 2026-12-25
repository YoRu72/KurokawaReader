// One chapter's releases: a sheet over the page on a phone, a panel beside the list on a computer, a part of the page
// itself for a one-shot. First the languages it is in, then who made it: the same upload found in several extensions is
// one card, with the extensions under it to choose from. Reading and downloading start from what is chosen here.
import { formatDateShort, t } from '../../i18n';
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { favStar } from '../../ui/favStar';
import type { FeedSource } from '../../manga/chapterFeed';
import type { ChapterTable } from '../../manga/chapters';
import { addJobs, planOf } from '../../manga/jobs';
import { langMatch, langTag } from '../../manga/lang';
import { isRaw } from '../../manga/raw';
import { groupKey, type Choice } from '../../manga/releases';
import type { ChapterRow, Lang, Work } from '../../manga/types';
import { preferUncensored, prefersUncensored } from '../../manga/workStore';
import { ranked, uploadsOf, type LangSpan, type Mirrors, type Spot, type Taste, type Upload } from '../../manga/workRows';
import { partHead } from './partUi';
import { bdiLang, face, iso, nPages, num, openBook, spanText, switchRow, type Key } from './workUi';
import { rawTag, tagRow, tagsOf } from './verTagRow';

export interface PanelNow {
  work: Work; title: string; table: ChapterTable; mirrors: Mirrors; sources: ReadonlyMap<string, FeedSource>; taste: Taste;
  /** Opens the best one without asking. */ auto: boolean;
  /** Groups that made chapters of it in a language, and how far an extension goes in it. */
  groupsIn: (lang: Lang) => number; span: (sourceId: string, lang: Lang) => LangSpan | undefined;
  /** The language the list shows, when one is chosen. */ lang?: Lang; /** The languages as the page above lists them. */ order: readonly Lang[];
}
export interface PanelDo {
  now: () => PanelNow; name: (row: ChapterRow) => string;
  read: (row: ChapterRow, spot: Spot, upload: Upload) => void; setAuto: (on: boolean) => void; setGroup: (upload: Upload, on: boolean) => void; /** What comes first changed for every chapter. */ sorted: () => void;
  /** Its pages as small pictures; `list`: the releases it can be compared with. */ peek: (row: ChapterRow, spot: Spot, upload: Upload, list: readonly Upload[]) => void;
  /** The whole of it: how many and how big is asked first. */ all: (row: ChapterRow) => void;
}

/** (Each piece in its own direction: a date after an English name stays whole in Arabic.) */
const lines = (...x: (string | false | null | undefined)[]): string => x.filter(Boolean).map((s) => iso(s as string)).join(' · ');
export class ReleasePanel {
  readonly el = h('div', { class: 'mw-panel' }); readonly foot = h('div', { class: 'mw-panel-foot' });
  private row: ChapterRow | null = null; private lang: Lang | null = null; private up = ''; private from = ''; private sig = ''; private uploads: Upload[] = []; private byHand = false;
  /** The groups starred when the chapter was opened here: a star pressed since fills, and moves no card under his finger. */ private favs: readonly string[] = [];
  constructor(private o: PanelDo, private inline = false) { if (inline) this.el.classList.add('inline'); }
  get chapter(): ChapterRow | null { return this.row; }
  set(row: ChapterRow | null): void { if (row?.key !== this.row?.key) { this.lang = null; this.up = this.from = ''; this.byHand = false; this.favs = this.o.now().taste.favourites ?? []; } this.row = row; this.sig = ''; this.draw(); }
  /** More came in, or a choice changed: what is chosen stays chosen. */
  refresh(row?: ChapterRow | null): void { if (row !== undefined) this.row = row; this.draw(); }
  /** What «Read» opens now. */
  chosen(): { upload: Upload; spot: Spot } | null { const upload = this.uploads.find((u) => u.key === this.up) ?? this.uploads[0]; if (!upload) return null; return { upload, spot: upload.spots.find((s) => s.sourceId === this.from) ?? upload.spots[0] }; }
  private read(): void { const c = this.chosen(); if (c && this.row) this.o.read(this.row, c.spot, c.upload); }

  private draw(): void {
    const row = this.row; if (!row) { this.el.replaceChildren(); this.foot.replaceChildren(); this.uploads = []; return; }
    const now = this.o.now(), all = uploadsOf(ranked(row, { ...now.taste, favourites: this.favs }), now.mirrors); const langs: { lang: Lang; n: number }[] = [];
    for (const u of all) { const l = langTag(u.lang), had = langs.find((x) => x.lang === l); if (had) had.n += u.spots.length; else langs.push({ lang: l, n: u.spots.length }); } const at = (l: Lang): number => { const i = (now.taste.languages ?? []).findIndex((x) => langMatch(l, x) > 0); return now.lang && langMatch(l, now.lang) === 2 ? -1 : i < 0 ? 99 : i; }; const on = (l: Lang): number => { const i = now.order.findIndex((x) => langTag(x) === l); return i < 0 ? 99 : i; }; langs.sort((a, b) => at(a.lang) - at(b.lang) || on(a.lang) - on(b.lang) || b.n - a.n);
    if (!this.lang || !langs.some((l) => l.lang === this.lang)) this.lang = langs.find((l) => now.lang && langMatch(l.lang, now.lang) === 2)?.lang ?? langs[0]?.lang ?? null;
    this.uploads = all.filter((u) => langTag(u.lang) === this.lang);
    // (Until he picks one himself, the tick is on what «Read» is best to open now: a star pressed here moves it, though not the card.)
    if (!this.uploads.some((u) => u.key === this.up)) { const best = this.favs === now.taste.favourites ? undefined : uploadsOf(ranked(row, now.taste), now.mirrors).find((u) => langTag(u.lang) === this.lang), up = this.uploads.find((u) => u.key === best?.key) ?? this.uploads[0]; this.up = up?.key ?? ''; this.from = up?.spots[0]?.sourceId ?? ''; }
    const names = (id: string): { name: string; icon?: string } => now.sources.get(id)?.source ?? { name: id };
    const sig = JSON.stringify([row.key, this.lang, langs, this.up, this.from, now.auto, now.taste.groups, prefersUncensored(), this.uploads.map((u) => [u.key, u.pages, u.at, u.spots.map((s) => [s.sourceId, names(s.sourceId).name, now.span(s.sourceId, u.lang)?.last])])]); if (sig === this.sig) return; this.sig = sig;
    const again = (change: () => void) => (): void => { change(); this.draw(); };
    // (Its scroll, and what had the focus, stay where they were.)
    const y = this.el.scrollTop, had = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-at]')?.dataset.at;
    const chosen = this.chosen(), several = chosen ? chosen.upload.groups.length > 0 && now.groupsIn(chosen.upload.lang) > 1 : false; const always = !!chosen && !!now.taste.groups?.some((g) => chosen.upload.groups.some((x) => groupKey([x]) === groupKey([g])));
    this.el.replaceChildren(
      langs.length > 1 || (langs.length === 1 && !this.inline) ? h('div', { class: 'mw-lchips', role: 'group' }, ...langs.map((l) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(l.lang === this.lang), 'data-at': `l${l.lang}`, onclick: again(() => { this.lang = l.lang; this.up = this.from = ''; this.byHand = false; }) }, bdiLang(l.lang), isRaw(l.lang, now.work) ? rawTag(l.lang) : null, h('small', null, num(l.n))))) : '',
      h('div', { class: 'mw-ups' }, ...this.uploads.map((u) => this.card(u, now, names, again))),
      h('div', { class: 'mw-sws' },
        this.inline ? '' : switchRow(t('mwBest'), t('mwBestNote'), now.auto, (on) => { this.o.setAuto(on); this.draw(); }),
        // (Only while 18+ is on, and only where there is one of each.)
        this.uploads.some((u) => tagsOf(u).includes('uncensored')) && this.uploads.some((u) => !tagsOf(u).includes('uncensored')) ? switchRow(t('mwUncensoredFirst'), t('mwUncensoredNote'), prefersUncensored(), (on) => { preferUncensored(on); this.up = this.from = ''; this.o.sorted(); this.draw(); }) : '',
        several && !this.inline ? switchRow(t('mwGroupAlways'), chosen!.upload.groups.join(' + '), always, (on) => { this.o.setGroup(chosen!.upload, on); this.draw(); }) : ''),
      this.inline ? '' : this.download(row, now, chosen));
    this.el.scrollTop = y; if (had) this.el.querySelector<HTMLElement>(`[data-at="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
    if (!this.inline) { const access = chosen?.upload.access ?? 'open'; this.foot.replaceChildren(h('button', { type: 'button', class: 'btn primary mw-go', disabled: !chosen, onclick: () => this.read() }, access === 'external' ? icon('external') : access === 'locked' ? icon('lock') : openBook(), access === 'external' ? t('mwOutsideRead') : t('mwRead'))); }
  }

  private card(u: Upload, now: PanelNow, names: (id: string) => { name: string; icon?: string }, again: (f: () => void) => () => void): HTMLElement {
    const on = u.key === this.up, one = u.spots.length === 1, first = names(u.spots[0].sourceId); const lead = u.groups.length ? u.groups.join(' + ') : one ? first.name : t('mwNoGroup');
    const last = now.taste.before, wasLast = !!last?.lang && langMatch(last.lang, u.lang) === 2 && last.groups.length > 0 && groupKey(last.groups) === groupKey(u.groups);
    const size = !one && u.pages ? (u.same ? t('mwSame', { n: num(u.pages), m: num(u.spots.length) }) : lines(t('mwSameNo', { m: num(u.spots.length) }), nPages(u.pages))) : !one ? t('mwSameNo', { m: num(u.spots.length) }) : lines(u.groups.length ? first.name : null, u.pages ? nPages(u.pages) : null);
    const sub = lines(size, u.at ? formatDateShort(u.at) : null, u.parts > 1 ? t('mwPartsOf', { n: num(u.parts) }) : null, u.access === 'locked' ? t('mwLocked') : u.access === 'external' ? t('mwOutsideRead') : null);
    const tags = tagsOf(u, this.uploads);
    const badge = (s: string, cls = ''): HTMLElement => h('span', { class: `mw-badge ${cls}` }, s); const pick = (id: string) => again(() => { this.up = u.key; this.from = id; this.byHand = true; });
    const dot = (is: boolean): HTMLElement => h('i', { class: 'mw-radio', 'aria-hidden': 'true' }, is ? icon('check') : '');
    const head = h('button', { type: 'button', class: 'mw-up-head', 'data-at': `u${u.key}`, ...(one ? { role: 'radio', 'aria-checked': String(on) } : { 'aria-expanded': String(on) }), onclick: pick(u.spots[0].sourceId) },
      one ? face(first) : null, h('span', { class: 'grow mw-two' }, h('span', { class: 'mw-up-name' }, h('b', { dir: 'auto' }, lead), wasLast && this.uploads.length > 1 ? badge(t('mwLastUsed')) : null, u.version && u.version > 1 ? badge(`v${num(u.version)}`) : null, tagRow(tags, u.lang)), sub ? h('small', null, sub) : null), one ? dot(on) : on ? null : icon('chevronDown'));
    const look = u.access === 'open' ? iconButton('images', t('pkOpenOf', { x: iso(lead) }), () => this.o.peek(this.row!, (on && u.spots.find((s) => s.sourceId === this.from)) || u.spots[0], u, this.uploads)) : null; if (look) look.dataset.at = `p${u.key}`; const star = favStar('manga', u.groups); if (star) { star.dataset.at = `f${u.key}`; star.addEventListener('click', () => { if (!this.byHand) again(() => { this.up = this.from = ''; })(); }); }
    const card = h('div', { class: `mw-up ${on ? 'on' : ''}` }, h('div', { class: 'mw-up-top' }, head, star, look)); if (one || !on) return card;
    card.append(h('div', { class: 'mw-spots', role: 'radiogroup', 'aria-label': lead }, ...u.spots.map((s) => { const n = names(s.sourceId), sp = this.inline ? undefined : now.span(s.sourceId, u.lang), is = this.from ? s.sourceId === this.from : s === u.spots[0];
      return h('button', { type: 'button', class: 'mw-spot', role: 'radio', 'aria-checked': String(is), 'data-at': `s${s.sourceId}`, onclick: pick(s.sourceId) }, face(n), h('span', { class: 'grow mw-line' }, h('b', { dir: 'auto' }, n.name), sp ? h('small', null, spanText(sp, true, !!this.row?.piece)) : null), dot(is)); }))); return card;
  }

  private download(row: ChapterRow, now: PanelNow, chosen: { upload: Upload; spot: Spot } | null): HTMLElement {
    const vol = row.volume && row.volume !== 'none' ? row.volume : null; const inVol = vol ? now.table.rows.filter((r) => r.volume === vol) : [];
    const add = (rows: readonly ChapterRow[], choice?: Choice) => async (e: Event): Promise<void> => {
      const b = e.currentTarget as HTMLButtonElement; b.disabled = true;
      try { const p = planOf(now.work, now.table, rows, { title: now.title, prefs: now.taste, ...(choice ? { choice } : {}) }); if (p.jobs.length) await addJobs(p.jobs); toast(p.chapters ? t('mwDlAdded', { n: num(p.chapters) }) : t(p.have ? 'mwDlHad' : 'mangaNoChapters')); if (p.chapters) b.classList.add('did'); } catch { toast(t('mwDlFail'), 'error', 4000); } finally { b.disabled = false; }
    };
    return h('div', { class: 'mw-dlrow' }, h('span', null, t('download')), h('div', { class: 'segmented small', role: 'group', 'aria-label': t('download') },
      h('button', { type: 'button', 'data-dl': 'one', class: 'main', disabled: !chosen || chosen.upload.access !== 'open', onclick: add([row], chosen?.spot.choice) }, partHead(row) ?? t('mwDlThis')),
      vol && inVol.length > 1 ? h('button', { type: 'button', 'data-dl': 'volume', onclick: add(inVol) }, t('mwVolumeN', { n: num(vol) })) : null,
      now.table.rows.length > 1 ? h('button', { type: 'button', 'data-dl': 'all', onclick: () => this.o.all(row) }, t('mwDlAll')) : null));
  }
}

/** The phone's sheet. */
export function openReleases(row: ChapterRow, o: PanelDo, closed: () => void): { panel: ReleasePanel; close: () => void } {
  let sh: ReturnType<typeof openSheet>; const panel = new ReleasePanel({ ...o, read: (r, s, u) => { sh.close(); o.read(r, s, u); }, all: (r) => { sh.close(); o.all(r); } });
  sh = openSheet(o.name(row), t('close'), { onClose: closed }); sh.el.classList.add('mw-sheet', 'mw-rel-sheet'); const head = sh.el.querySelector<HTMLElement>('.sheet-head h3'); if (head) head.replaceChildren(h('span', { dir: 'auto' }, o.name(row))); head?.append(h('small', { dir: 'auto' }, o.now().title));
  panel.set(row); sh.body.append(panel.el); sh.actions.append(panel.foot); return { panel, close: () => sh.close() };
}
/** The computer's panel beside the list. */
export function sidePanel(row: ChapterRow, o: PanelDo, close: () => void): { panel: ReleasePanel; el: HTMLElement; set: (row: ChapterRow) => void } {
  const panel = new ReleasePanel(o), title = h('h3', { dir: 'auto' }), sub = h('small'); const el = h('aside', { class: 'mw-side', 'aria-label': t('mwReleases') }, h('header', null, h('div', { class: 'grow mw-two' }, title, sub), iconButton('close', t('close'), close)), panel.el, panel.foot);
  const set = (r: ChapterRow): void => { title.textContent = o.name(r); sub.textContent = o.now().title; panel.set(r); }; set(row); return { panel, el, set };
}
