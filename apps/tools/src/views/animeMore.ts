// The show's page, its further parts (loaded after the page, never on the start path): its other titles and its tags
// (spoiler tags hidden until asked), its related anime and its manga and novels as cover rows, its characters with
// their voice actors (names only), how AniList's users keep and score it, what they recommend beside it, and its
// discussion threads (read here; replying is AniList's own page). Each part is made once and kept: the page draws
// itself again often (a download's progress) and puts the same nodes back. None is ever just missing: until they came a
// row of placeholders stands for them, then what AniList has none of is said in one line, or why they did not come, with
// «Try again» (views/animeNet.ts netLoad).
import { titleMenu, animeItem } from '../ui/titleMenu';
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { rail, poster } from '../ui/discover';
import { openExternal } from '../native';
import { fmtFormat, statusName, titleOf } from './anime';
import { YOUNG, tagChip } from './tagTap';
import type { Anime, AlStatus, Net } from '../anilist';
import { crewCard, personHref, rankLine } from './animeCrew';
import { openShots } from './showPictures';
import { netLoad, moreWaits, reasonOf } from './animeNet';
import { skeletonRows } from '../ui/cards';
import { mangaHere } from '../anime/mangaIn';
import { detailOf, donutArcs, threadsOf, commentsOf, postPieces, type Detail, type Related, type Character, type Thread } from '../anime/alDetail';

/** A part and its key on «Arrange this page» (library/detailLayout.ts): named by what it is, so a saved layout keeps
 *  finding it whichever of the others a show has. («rel» is the relations' own key: the rail takes the chips' place.) */
export type MoreKey = 'about' | 'rel' | 'adapt' | 'chars' | 'crew' | 'stats' | 'recs' | 'threads' | 'more';
export type MorePart = [key: MoreKey, el: HTMLElement | null];
export interface MoreParts { /** under the synopsis */ top: MorePart[]; /** under the episodes and notes */ bottom: MorePart[]; /** the details came (the old related chips can go) */ ready: boolean; /** a part's name on «Arrange this page» */ name: (k: MoreKey) => string; /** The page was asked for again: the parts from its new answer. */ update: () => void }
const MORE_LABEL: Record<MoreKey, Parameters<typeof t>[0]> = { more: 'alStats', about: 'dlayAbout', rel: 'animeRelations', adapt: 'alAdaptations', chars: 'alCharacters', crew: 'alStaff', stats: 'alStats', recs: 'tvMoreLikeThis', threads: 'alDiscussions' };

const REL: Record<string, Parameters<typeof t>[0]> = { PREQUEL: 'relPrequel', SEQUEL: 'relSequel', SIDE_STORY: 'relSide', PARENT: 'relParent', ALTERNATIVE: 'relAlternative', SPIN_OFF: 'relSpinoff', SOURCE: 'relSource', ADAPTATION: 'relAdaptation', SUMMARY: 'relSummary', COMPILATION: 'relCompilation', CONTAINS: 'relContains', CHARACTER: 'relCharacter', OTHER: 'relOther' };
const relName = (r: string) => (REL[r] ? t(REL[r]) : r);
const FMT_MORE: Record<string, Parameters<typeof t>[0]> = { MANGA: 'fmtManga', NOVEL: 'fmtNovel', ONE_SHOT: 'fmtOneShot' };
const fmt = (f?: string) => (f ? (FMT_MORE[f] ? t(FMT_MORE[f]) : fmtFormat(f)) : '');
const roleName = (r: string) => t(r === 'MAIN' ? 'alRoleMain' : r === 'BACKGROUND' ? 'alRoleBackground' : 'alRoleSupporting');
/** 1.2K, 3.4M: in the interface's language and digits. */
const compact = (n: number) => { try { return new Intl.NumberFormat(dateLocale('data'), { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch { return localDigits(n); } };
// (The list states' colours: cool hues and a red — never yellow, amber or orange.)
const STATUS_COLOR: Record<string, string> = { CURRENT: 'hsl(210 70% 60%)', COMPLETED: 'hsl(155 50% 50%)', PLANNING: 'hsl(265 55% 66%)', PAUSED: 'hsl(190 45% 55%)', DROPPED: 'hsl(350 65% 60%)', REPEATING: 'hsl(300 40% 62%)' };

/** Why a part of the page did not come, on one line, with «Try again». */
const partFail = (e: unknown, retry: () => void): HTMLElement => h('div', { class: 'net-fail al-part-fail' }, h('p', { class: 'hint', dir: 'auto' }, reasonOf(e)), h('button', { type: 'button', class: 'btn tonal net-btn', onclick: retry }, icon('refresh'), t('animeNetRetry')));
/** A card that stands for several parts, named by them. */
const partsCard = (keys: MoreKey[], cls: string, ...body: (HTMLElement | null)[]): HTMLElement => h('section', { class: `card al-parts ${cls}` }, h('h3', null, keys.map((k) => t(MORE_LABEL[k])).join(' · ')), ...body);

/** `redraw`: the parts have changed, and the page puts them in place. */
export function animeMore(a: Anime, signal: AbortSignal, redraw: () => void): MoreParts {
  const parts: MoreParts = { top: [], bottom: [], ready: false, name: (k) => t(MORE_LABEL[k]), update: () => undefined };
  // (A show only the mirror knows so far has no page on AniList to ask for these.)
  if (a.id <= 0) return parts;
  const threads = threadsCard(a, signal); const adult = !!getSettings().animeAdult;
  const wait = () => { const r = rail(t('alCharacters'), undefined, { count: 6 }); r.el.classList.add('al-chars-wait'); return r.el; };
  const host = h('div', { class: 'al-more-host' }); parts.bottom = [['more', host], ['threads', threads]]; let drawn = '';
  const load = () => netLoad<Detail>({ host, signal, key: `more:${a.id}`, empty: () => true, ask: (net) => detailOf(a.id, titleOf(a), adult, net),
    look: { wait, fail: (e, retry) => partsCard(['chars', 'stats', 'recs'], 'net-fail', partFail(e, retry)) },
    show: (d, box) => {
      const sig = JSON.stringify(d); if (sig === drawn) return; drawn = sig;
      const chars = charactersRail(d.characters); const stats = statsCard(d); const recs = recsRail(d);
      const none = ([['chars', chars], ['stats', stats], ['recs', recs]] as const).filter(([, el]) => !el).map(([k]) => k);
      box.replaceChildren(...(none.length ? [partsCard(none, 'none', h('p', { class: 'hint' }, t('alPartsNone')))] : []));
      parts.top = [['about', aboutCard(d)]];
      parts.bottom = [['rel', relatedRail(d.related, 'animeRelations', false)], ['adapt', relatedRail(d.adaptations, 'alAdaptations', true)], ['chars', chars], ['crew', crewCard(d.crew)], ['stats', stats], ['recs', recs], ['more', none.length ? host : null], ['threads', threads]];
      parts.ready = true; redraw();
    } });
  parts.update = load; load();
  return parts;
}

/* ---------- other titles and tags ---------- */
function aboutCard(d: Detail): HTMLElement | null {
  if (!d.titles.length && !d.tags.length) return null;
  const sec = h('section', { class: 'card anime-about' });
  if (d.titles.length) {
    const label = { native: t('alTitleNative'), romaji: t('alTitleRomaji'), english: t('alTitleEnglish'), synonyms: t('alTitleSynonyms') } as const;
    const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast(t('copied')), () => undefined); };
    // (Synonyms under one label, each its own line; every title copied with a tap.)
    const rows: HTMLElement[] = []; let lastKind = '';
    for (const r of d.titles.slice(0, 10)) {
      rows.push(h('div', { class: 'al-title-row' }, h('span', { class: 'al-title-k' }, r.kind === lastKind ? '' : label[r.kind]),
        h('button', { type: 'button', class: 'al-title-v', dir: 'auto', title: t('copy'), onclick: () => copy(r.value) }, r.value)));
      lastKind = r.kind;
    }
    sec.append(h('h3', null, t('alOtherTitles')), h('div', { class: 'al-titles' }, ...rows));
  }
  if (d.tags.length) {
    const chip = (x: Detail['tags'][number]) => { const el = tagChip({ s: 'anime', name: x.name, tag: true }, 'chip small al-tag' + (x.spoiler ? ' spoil' : ''), h('span', { dir: 'auto' }, x.name), h('small', { class: 'al-tag-rank' }, `${localDigits(x.rank)}%`)); el.title = t('alTagRank', { n: x.rank }); return el; };
    // (One for adults is not there while they are switched off; one that names children never is.)
    const may = d.tags.filter((x) => (!x.adult || getSettings().animeAdult) && !YOUNG.test(x.name)), plain = may.filter((x) => !x.spoiler), spoil = may.filter((x) => x.spoiler);
    const box = h('div', { class: 'chips al-tags' }, ...plain.map(chip));
    if (spoil.length) {
      const reveal = h('button', { type: 'button', class: 'chip small al-tag-reveal', 'aria-expanded': 'false' }, icon('eye'), t('alTagSpoilers', { n: spoil.length }));
      reveal.addEventListener('click', () => { reveal.replaceWith(...spoil.map(chip)); });
      box.append(reveal);
    }
    sec.append(h('h3', null, t('alTags')), box);
  }
  return sec;
}

/* ---------- related anime, and the manga and novels ---------- */
function relatedRail(xs: Related[], title: 'animeRelations' | 'alAdaptations', manga: boolean): HTMLElement | null {
  if (!xs.length) return null;
  const r = rail(t(title), manga ? 'books' : undefined, { count: Math.min(8, xs.length) });
  r.fill(xs.map((x) => titleMenu(poster({ key: `rel:${x.id}`, image: x.cover, title: x.title, badge: relName(x.relation), badgeKind: x.upcoming ? 'soon' : 'plain',
    sub: [fmt(x.format), x.year ? localDigits(x.year) : '', x.upcoming ? t('alUpcoming') : ''].filter(Boolean).join(' · '),
    // (A manga opens in the Manga section when that is added; a novel, or one without the section, on AniList.)
    onClick: () => { const here = manga ? mangaHere(x) : `/anime/${x.id}`; if (here) navigate(here); else void openExternal(x.url); } }), manga ? null : animeItem(x))));
  r.el.classList.add(manga ? 'al-adapt-rail' : 'al-related-rail');
  return r.el;
}

/* ---------- characters ---------- */
function charactersRail(cs: Character[]): HTMLElement | null {
  if (!cs.length) return null;
  const r = rail(t('alCharacters'), undefined, { count: Math.min(8, cs.length) });
  r.fill(cs.map((c) => { const va = c.vas.find((v) => v.lang === 'ja') ?? c.vas[0];
    return poster({ key: `ch:${c.id}`, image: c.image, title: c.name, badge: c.role === 'MAIN' ? roleName(c.role) : undefined, sub: va ? va.name : roleName(c.role), onClick: () => characterSheet(c, cs) }); }));
  r.el.classList.add('al-chars-rail');
  return r.el;
}
function characterSheet(c: Character, all: Character[]): void {
  const sh = openSheet(c.name, t('close')); sh.el.classList.add('al-char-sheet');
  // (A voice actor's name goes to their works.)
  const line = (k: string, v: string, native?: string, id?: number) => h('div', { class: 'al-title-row' }, h('span', { class: 'al-title-k' }, k), h('span', { class: 'al-title-v plain', dir: 'auto' }, id ? h('a', { class: 'al-va', href: personHref({ id, name: v }, true), onclick: () => sh.close() }, v) : v, native ? h('small', { class: 'src', dir: 'auto' }, ` ${native}`) : null));
  sh.body.append(h('div', { class: 'al-char-head' },
    // (A character's drawing; the voice actors are named only, never pictured.)
    // (Large, with the other characters a swipe away; closed, the sheet is back, for the one looked at last.)
    c.image ? h('button', { type: 'button', class: 'sp-face', 'aria-label': c.name, onclick: () => { const seen = all.filter((x) => x.image); sh.close(); void openShots(seen.map((x) => ({ url: x.image!, kind: 'face', title: x.name, sub: roleName(x.role) })), seen.indexOf(c), t('alCharacters'), { onClose: (at) => characterSheet(seen[at], all) }); } }, h('img', { class: 'al-char-pic', src: c.image, alt: '', decoding: 'async' })) : null,
    h('div', { class: 'al-titles' }, h('p', { class: 'src al-char-role' }, [roleName(c.role), c.favourites ? t('alFavourites', { n: compact(c.favourites) }) : ''].filter(Boolean).join(' · ')), c.native ? line(t('alTitleNative'), c.native) : null,
      ...c.vas.map((v) => line(t(v.lang === 'ja' ? 'alVaJa' : 'alVaEn'), v.name, v.native && v.native !== v.name ? v.native : undefined, v.id)))));
  if (c.url) sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void openExternal(c.url!) }, icon('external'), t('alOpenAniList')));
}

/* ---------- statistics ---------- */
function statsCard(d: Detail): HTMLElement | null {
  const arcs = donutArcs(d.status); const scores = d.scores.filter((x) => x.amount > 0);
  if (!arcs.length && !scores.length) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const sec = h('section', { class: 'card anime-stats' }, h('h3', null, t('alStats')), rankLine(d.ranks));
  if (arcs.length) {
    const total = arcs.reduce((s, x) => s + x.amount, 0);
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 42 42'); svg.setAttribute('class', 'al-donut-svg'); svg.setAttribute('aria-hidden', 'true');
    const ring = (stroke: string, dash?: string, off?: number) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', '21'); c.setAttribute('cy', '21'); c.setAttribute('r', '15.9155'); c.setAttribute('fill', 'none'); c.setAttribute('stroke', stroke); c.setAttribute('stroke-width', '5'); if (dash) { c.setAttribute('stroke-dasharray', dash); c.setAttribute('stroke-dashoffset', String(off)); } svg.append(c); };
    ring('var(--line, rgba(127,127,127,.25))');
    for (const x of arcs) ring(STATUS_COLOR[x.status] ?? 'hsl(220 10% 60%)', x.dash, x.offset);
    const name = (s: string) => (STATUS_COLOR[s] ? statusName(s as AlStatus) : s);
    sec.append(h('div', { class: 'al-donut' },
      h('div', { class: 'al-donut-pic' }, svg, h('span', { class: 'al-donut-mid' }, h('b', null, compact(total)), h('small', null, t('alOnLists')))),
      h('ul', { class: 'al-legend' }, ...arcs.map((x) => h('li', { dataset: { status: x.status } }, h('i', { class: 'al-dot', style: { background: STATUS_COLOR[x.status] ?? 'hsl(220 10% 60%)' } }), h('span', { class: 'grow' }, name(x.status)), h('b', null, compact(x.amount)), h('small', { class: 'src' }, `${localDigits(x.pct.toFixed(1))}%`))))));
  }
  if (scores.length) {
    const most = Math.max(...scores.map((x) => x.amount));
    sec.append(h('h4', { class: 'al-sub-h' }, t('alScores')), h('div', { class: 'al-scores', role: 'list' }, ...d.scores.map((x) => {
      const pct = most ? Math.max(2, Math.round((x.amount / most) * 100)) : 0; const said = t('alScoreN', { n: compact(x.amount), s: localDigits(x.score) });
      return h('div', { class: 'al-score', role: 'listitem', title: said, 'aria-label': said }, h('span', { class: 'al-score-bar' }, h('i', { style: { height: `${pct}%`, opacity: String(0.45 + (x.score / 100) * 0.55) } })), h('small', null, localDigits(x.score)));
    })));
  }
  return sec;
}

/* ---------- recommendations ---------- */
function recsRail(d: Detail): HTMLElement | null {
  if (!d.recs.length) return null;
  const r = rail(t('tvMoreLikeThis'), undefined, { count: Math.min(8, d.recs.length) });
  r.fill(d.recs.map((x) => titleMenu(poster({ key: `rec:${x.id}`, image: x.cover, color: x.color ?? undefined, title: x.title, sub: [fmt(x.format), x.year ? localDigits(x.year) : ''].filter(Boolean).join(' · '), onClick: () => navigate(`/anime/${x.id}`) }), animeItem(x))));
  r.el.classList.add('al-recs-rail');
  return r.el;
}

/* ---------- discussion threads (read-only) ---------- */
/** A line of facts (a name, a date, a count), each kept apart from the others' direction: a Latin user name beside an
 *  Arabic date would otherwise run the date's digits into the like count. */
const metaBits = (xs: string[]): (HTMLElement | string)[] => xs.filter(Boolean).flatMap((x, i) => [...(i ? [' · '] : []), h('bdi', null, x)]);
function threadsCard(a: Anime, signal: AbortSignal): HTMLElement {
  const list = h('div', { class: 'al-threads' }, skeletonRows(3));
  const sec = h('section', { class: 'card anime-threads' }, h('h3', null, t('alDiscussions')), list);
  let started = false;
  const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (x: Thread) => h('button', { type: 'button', class: 'dest-row al-thread', dataset: { id: String(x.id) }, onclick: () => threadSheet(x, df) },
    icon(x.sticky ? 'pin' : 'note'),
    h('span', { class: 'grow' }, h('span', { class: 'al-thread-t', dir: 'auto' }, x.title), h('small', { class: 'src' }, ...metaBits([x.by, x.at ? df.format(new Date(x.at * 1000)) : '', x.sticky ? t('alPinned') : '', x.locked ? t('alLocked') : '']))),
    h('span', { class: 'al-thread-n', title: t('alRepliesN', { n: x.replies }) }, icon('note'), localDigits(x.replies)));
  const load = () => pagedPart(list, signal, (page, net) => threadsOf(a.id, page, net).then((r) => ({ rows: r.threads.map(row), more: r.more })), t('alNoThreads'));
  // (Asked for only when the card comes near the screen: most visits never scroll this far. The margin counts against
  // the box the page scrolls in — found once the card is on the page —: against the window it would be clipped away by
  // that box, and the card would be asked for only once already on screen, showing its spinner every time.)
  let io: IntersectionObserver | null = null;
  const watch = (): void => {
    if (signal.aborted || started) return;
    if (!sec.isConnected) { setTimeout(watch, 400); return; } // (not on the page yet, or left off it by «Arrange this page»)
    let root: HTMLElement | null = sec.parentElement; while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    io = new IntersectionObserver((es) => { if (started || !es.some((x) => x.isIntersecting)) return; started = true; io?.disconnect(); load(); }, { root, rootMargin: '300px 0px' });
    io.observe(sec);
  };
  requestAnimationFrame(watch); signal.addEventListener('abort', () => io?.disconnect(), { once: true });
  return sec;
}
/** A list a part of the page shows page by page: the first with placeholders, a reason and «Try again»; the next ones by
 *  the button at its foot, which says it is on its way and asks again by itself (views/animeNet.ts moreWaits). */
function pagedPart(host: HTMLElement, signal: AbortSignal, ask: (page: number, net: Net) => Promise<{ rows: HTMLElement[]; more: boolean }>, none: string): void {
  netLoad<{ rows: HTMLElement[]; more: boolean }>({ host, signal, ask: (net) => ask(1, net), look: { wait: () => skeletonRows(3), fail: partFail }, show: (first, box) => {
    if (!first.rows.length) { box.replaceChildren(h('p', { class: 'hint' }, none)); return; }
    let page = 1; const more = h('button', { type: 'button', class: 'btn text al-more', hidden: !first.more, onclick: () => void next() }, t('more')) as HTMLButtonElement; const mw = moreWaits(more);
    const next = async (tries = 0): Promise<void> => {
      mw.on(); try { const r = await ask(page + 1, { signal }); if (signal.aborted) return; page++; mw.off(); more.before(...r.rows); more.hidden = !r.more; } catch (e) { if (!signal.aborted) mw.failed(e, tries, () => { if (!signal.aborted) void next(tries + 1); }); }
    };
    box.replaceChildren(...first.rows, more);
  } });
}
/** A post's words: plain text, spoilers hidden behind a tap, pictures and videos named, never shown. */
function postBody(src: string): HTMLElement {
  const p = h('div', { class: 'al-post', dir: 'auto' });
  for (const x of postPieces(src)) {
    if (x.media) p.append(h('span', { class: 'al-post-media' }, icon('images'), t('alPicture')));
    else if (x.spoiler) { const s = h('button', { type: 'button', class: 'al-spoiler', 'aria-expanded': 'false' }, t('alSpoilerTap')); s.addEventListener('click', () => { s.replaceWith(h('span', { class: 'al-spoiler-open' }, x.text)); }, { once: true }); p.append(s); }
    else p.append(x.text);
  }
  return p;
}
function threadSheet(x: Thread, df: Intl.DateTimeFormat): void {
  const ctl = new AbortController(); const sh = openSheet(x.title, t('close'), { onClose: () => ctl.abort() }); sh.el.classList.add('al-thread-sheet');
  const meta = (by: string, at: number, likes?: number) => h('small', { class: 'src al-post-meta' }, ...metaBits([by, at ? df.format(new Date(at * 1000)) : '', likes ? `♥ ${localDigits(likes)}` : '']));
  sh.body.append(h('article', { class: 'al-op' }, meta(x.by, x.at), postBody(x.body)));
  const box = h('div', { class: 'al-comments' }); sh.body.append(box);
  pagedPart(box, ctl.signal, (page, net) => commentsOf(x.id, page, net).then((r) => ({ rows: r.comments.map((c) => h('article', { class: 'al-comment', dataset: { depth: String(c.depth) } }, meta(c.by, c.at, c.likes), postBody(c.text))), more: r.more })), t('alNoComments'));
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void openExternal(x.url) }, icon('external'), t('alOpenAniList')));
}
