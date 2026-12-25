// What a manga search asks for, thing by thing, as chips: in the filter panel, over the results, on a saved search. Each
// one is taken off by a tap. Wanted is filled with a check, left out is an outline with a minus and struck through, so
// the colour alone never says it. The chips' styles are here for the panel too (put in the page once, as text: CSS
// imported from a lazy module would land in app.css).
import css from '../../styles/manga-filter.css' with { type: 'text' };
import { h, icon, fadeEdges } from '../../ui/dom';
import { favStar } from '../../ui/favStar';
import { getLang, localDigits, t } from '../../i18n';
import { AUDIENCES, audienceId, mild, setNamed, setPerson, setTri, type Added, type MangaQuery, type PersonRole, type Range, type Tri } from '../../manga/query';
import { adultOn } from '../../manga/policy';
import { mayName, tagById, tagName } from '../../manga/tags';

export function filterCss(): void { if (!document.getElementById('manga-filter-css')) document.head.append(h('style', { id: 'manga-filter-css' }, css as string)); }

const langNames = new Map<string, Intl.DisplayNames | null>();
/** A language's name in its own words («العربية»), or in the reader's. */
export function langName(code: string, own = false): string {
  const ui = own ? code : getLang(); if (!langNames.has(ui)) { let d: Intl.DisplayNames | null = null; try { d = new Intl.DisplayNames([ui, 'en'], { type: 'language', languageDisplay: 'standard' } as Intl.DisplayNamesOptions); } catch { /* not a language it knows */ } langNames.set(ui, d); }
  try { const n = langNames.get(ui)?.of(code); return n ? n[0].toLocaleUpperCase(ui) + n.slice(1) : code; } catch { return code; }
}
/** «20 or more», «Up to 50», «10 – 50»; a year's open end is this year. */
export function spanText(r: Range | undefined, year = false): string {
  const [a, b] = r ?? [null, null]; const n = (x: number) => localDigits(x); const now = new Date().getFullYear();
  if (a === null) return b === null ? t('animeAny') : t('mfAtMost', { n: n(b) });
  if (b === null && !year) return t('mfAtLeast', { n: n(a) });
  const to = Math.max(a, b ?? now); return a === to ? n(a) : `\u2066${n(a)} – ${n(to)}\u2069`;
}
export const addedText = (n: Added): string => t(n === 1 ? 'batRange_day' : n === 7 ? 'fsDateWeek' : n === 30 ? 'fsDateMonth' : 'fsDateYear');
export const scoreText = (n: number | undefined): string => (n ? t('mfAtLeast', { n: `${localDigits(n)}%` }) : t('animeAny'));
export const roleName = (r: PersonRole): string => t(r === 'artist' ? 'mfArtist' : r === 'author' ? 'mfAuthor' : 'mfAnyRole');

export interface Chosen { id: string; label: string; state: Tri; /** The query without it. */ off: (q: MangaQuery) => MangaQuery }
/** Everything asked for, the wanted first. */
export function chosenOf(q: MangaQuery, sourceName?: (id: string) => string | undefined): Chosen[] {
  const out: Chosen[] = []; const lang = getLang();
  const add = (id: string, label: string, state: Tri, off: Chosen['off']) => out.push({ id, label, state, off });
  const word = (id: string, v: Tri) => add(id, tagName(id, lang), v, (x) => setTri(x, id, undefined));
  for (const [id, v] of Object.entries(q.tags)) { const x = tagById(id); if (!x || mayName(x, adultOn())) word(id, v); }
  for (const a of AUDIENCES) { const v = q.audience[a]; if (v) word(audienceId(a), v); }
  for (const [id, v] of Object.entries(q.types)) if (v) word(`type:${id}`, v);
  for (const p of q.people) add(`${p.role}:${p.key ?? p.name}`, `${roleName(p.role)}: ${p.name}`, p.want, (x) => setPerson(x, p, undefined));
  for (const [kind, name] of [['magazines', 'mfMagazine'], ['groups', 'mfGroup']] as const) for (const [n, v] of Object.entries(q[kind])) add(`${kind}:${n}`, kind === 'groups' ? `${t(name)}: ${n}` : n, v, (x) => setNamed(x, kind, n, undefined));
  if (q.sources === 'pinned') add('sources', `${t('mfExt')}: ${t('mfExtPinned')}`, 1, (x) => ({ ...x, sources: 'all' }));
  else if (Array.isArray(q.sources)) add('sources', `${t('mfExt')}: ${q.sources.length === 1 && sourceName?.(q.sources[0]) ? sourceName(q.sources[0]) : localDigits(q.sources.length)}`, 1, (x) => ({ ...x, sources: 'all' }));
  for (const l of q.readIn) add(`read:${l}`, `${t('mfReadIn')}: ${langName(l, true)}`, 1, (x) => ({ ...x, readIn: x.readIn.filter((y) => y !== l) }));
  for (const [l, v] of Object.entries(q.origin)) if (v) add(`origin:${l}`, `${t('mfOrigin')}: ${langName(l)}`, v, (x) => ({ ...x, origin: Object.fromEntries(Object.entries(x.origin).filter(([y]) => y !== l)) }));
  for (const s of q.status) word(`status:${s}`, 1);
  for (const r of q.ratings) word(`rating:${r}`, 1);
  if (q.chapters && (q.chapters[0] !== null || q.chapters[1] !== null)) add('chapters', `${t('mfChapters')}: ${spanText(q.chapters)}`, 1, (x) => ({ ...x, chapters: undefined }));
  if (q.years && (q.years[0] !== null || q.years[1] !== null)) add('years', `${t('animeYear')}: ${spanText(q.years, true)}`, 1, (x) => ({ ...x, years: undefined }));
  if (q.added) add('added', `${t('mfAdded')}: ${addedText(q.added)}`, 1, (x) => ({ ...x, added: undefined }));
  if (q.score) add('score', `${t('mfScore')}: ${scoreText(q.score)}`, 1, (x) => ({ ...x, score: undefined }));
  if (q.inLibrary) add('library', t('mfInLibrary'), q.inLibrary, (x) => ({ ...x, inLibrary: undefined }));
  return out.sort((a, b) => b.state - a.state);
}

/** The query as it is while the 18+ switch is off: nothing in it that is not there then. */
export function withoutAdult(q: MangaQuery): MangaQuery {
  return adultOn() ? q : mild(q);
}

export type ChosenRow = HTMLElement & { update(q: MangaQuery): void };
/** The chips of what is chosen, scrolling sideways (`wrap`: on as many lines as they need). Not there with nothing chosen. */
export function chosenRow(q0: MangaQuery, change: (q: MangaQuery) => void, o: { wrap?: boolean; sourceName?: (id: string) => string | undefined } = {}): ChosenRow {
  filterCss(); let q = q0; const bar = h('div', { class: `mf-chosen${o.wrap ? ' wrap' : ''}`, role: 'group', 'aria-label': t('tagChosen') }) as unknown as ChosenRow;
  const chip = (c: Chosen) => h('button', { type: 'button', class: `mf-chip ${c.state === 1 ? 'yes' : 'no'}`, 'data-id': c.id, 'aria-label': `${t('tagRemove', { name: c.label })} (${t(c.state === 1 ? 'tagRequired' : 'tagLeftOut')})`, title: t('tagRemove', { name: c.label }),
    onclick: (e: Event) => {
      const el = e.currentTarget as HTMLElement; const keys = el.matches(':focus-visible'); const all = (): Element[] => [...bar.querySelectorAll('.mf-chip')], i = all().indexOf(el); change(c.off(q));
      // (The keyboard's place goes to the next one.)
      if (keys && !bar.contains(document.activeElement)) (all()[Math.min(i, all().length - 1)] as HTMLElement | undefined)?.focus();
    } }, icon(c.state === 1 ? 'check' : 'minus'), h('span', { class: 'mf-n', dir: 'auto' }, c.label));
  let was = '';
  bar.update = (next) => {
    q = next; const list = chosenOf(q, o.sourceName); bar.hidden = !list.length; const now = JSON.stringify(list.map((c) => [c.id, c.label, c.state])); if (now === was) return; was = now;
    // (A group asked for: this is as good as its own page, so its star stands here.)
    bar.replaceChildren(...list.flatMap((c) => { const group = c.state === 1 && c.id.startsWith('groups:') ? favStar('manga', [c.id.slice(7)]) : null; return group ? [chip(c), group] : [chip(c)]; })); if (!o.wrap) fadeEdges(bar);
  };
  bar.update(q0); return bar;
}
