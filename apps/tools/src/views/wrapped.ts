// The year in review (a sheet): everything the profile watched in a year — films and series from the TV library, anime
// from the AniList diary when signed in —, as cards: the viewer type, the totals, films / series / anime, the months,
// the most watched, the biggest day; and the summary as a picture to save or share.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { navigate } from '../router';
import * as W from '../library/wrapped';
import { seen, watchlist } from '../tv/library';
import { collections } from '../library/collections';
import { allRatings } from '../ratings/store';

const TYPE_KEY = { anime: ['wrapAnime', 'wrapAnimeHint'], binger: ['wrapBinger', 'wrapBingerHint'], cinephile: ['wrapCinephile', 'wrapCinephileHint'], serialist: ['wrapSerialist', 'wrapSerialistHint'], explorer: ['wrapExplorer', 'wrapExplorerHint'], balanced: ['wrapBalanced', 'wrapBalancedHint'] } as const;
const kindName = (k: W.WatchType): string => (k === 'movie' ? t('tvFilm') : k === 'series' ? t('tvSeries') : t('navAnime'));

interface Gathered { events: W.WatchEvent[]; posters: Map<string, string>; anime: boolean }
/** The plays: the TV library's seen marks (named from the watchlist, the collections and the ratings) and the AniList diary. */
async function gather(): Promise<Gathered> {
  const names = new Map<string, string>(); const posters = new Map<string, string>();
  const note = (id: string, name?: string, poster?: string) => { if (name && !names.has(id)) names.set(id, name); if (poster && !posters.has(id)) posters.set(id, poster); };
  for (const x of watchlist()) note(x.id, x.name, x.poster);
  for (const c of collections()) for (const x of c.items) if (x.kind === 'tv') note(x.id, x.name, x.poster);
  for (const r of allRatings()) note(r.id, r.title, r.poster);
  const events = W.tvEvents(seen(), names); let anime = false;
  try {
    const al = await import('../anilist');
    if (al.user()) {
      const g = await import('../anime/guide'); const acts = await g.activities(12); anime = true;
      for (const a of acts) {
        if (!/watched episode|rewatched episode/.test(a.status)) continue;
        const m = /(\d+)\s*-\s*(\d+)/.exec(a.progress ?? ''); const n = m ? Math.max(1, Math.min(200, Number(m[2]) - Number(m[1]) + 1)) : 1;
        const id = `al:${a.media.id}`; note(id, a.media.title.userPreferred ?? '', a.media.coverImage?.medium);
        for (let i = 0; i < n; i++) events.push({ id, title: a.media.title.userPreferred ?? '', type: 'anime', at: a.createdAt * 1000, minutes: a.media.duration ?? 24 });
      }
    }
  } catch { /* offline: the TV library alone */ }
  return { events, posters, anime };
}

export function wrappedSheet(): void {
  const sh = openSheet(t('wrappedTitle'), t('close')); sh.el.classList.add('wrapped-sheet', 'p12-solid');
  sh.body.append(h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  void gather().then((g) => draw(sh, g)).catch(() => sh.body.replaceChildren(h('p', { class: 'empty small' }, t('wrapNothing'))));
}

function draw(sh: ReturnType<typeof openSheet>, g: Gathered): void {
  const years = W.yearsOf(g.events); const now = new Date().getFullYear(); if (!years.includes(now)) years.unshift(now);
  let year = years[0];
  const yearRow = h('div', { class: 'chip-row wrap wrap-years' }); const cards = h('div', { class: 'wrap-cards' });
  const paint = () => {
    yearRow.replaceChildren(...years.slice(0, 8).map((y) => h('button', { type: 'button', class: 'chip small' + (y === year ? ' on' : ''), 'aria-pressed': String(y === year), onclick: () => { year = y; paint(); } }, localDigits(y, 'prose'))));
    const w = W.aggregate(g.events, year);
    if (!w.plays) { cards.replaceChildren(h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon('calendar')), h('p', null, t('wrapNothingYear', { y: localDigits(year, 'prose') })), g.anime ? null : h('p', { class: 'hint' }, t('wrapAnimeNeedsAl')))); return; }
    const [tk, hk] = TYPE_KEY[w.archetype];
    const stat = (v: number, l: string) => h('div', { class: 'stat' }, h('b', null, localDigits(v, 'prose')), h('small', null, l));
    const total = Math.max(1, w.split.movies + w.split.series + w.split.anime); const maxM = Math.max(1, ...w.months);
    const mf = new Intl.DateTimeFormat(dateLocale('prose'), { month: 'short' }); const df = new Intl.DateTimeFormat(dateLocale('prose'), { day: 'numeric', month: 'long' });
    const open = (x: { id: string; type: W.WatchType }) => { sh.close(); navigate(x.type === 'anime' ? `/anime/${x.id.slice(3)}` : `/tv/${x.type}/${encodeURIComponent(x.id)}`); };
    cards.replaceChildren(
      h('section', { class: `wrap-card wrap-type t-${w.archetype}` }, h('small', null, t('wrapYouWere', { y: localDigits(year, 'prose') })), h('h2', null, t(tk)), h('p', null, t(hk, { n: localDigits(w.binge.count, 'prose') }))),
      h('section', { class: 'wrap-card' }, h('div', { class: 'stats' }, stat(w.plays, t('wrapPlays')), stat(w.titles, t('wrapTitles')), stat(w.hours, t('diaryStatHours')), stat(w.days, t('wrapDays')), stat(w.streak, t('diaryStatStreak')))),
      h('section', { class: 'wrap-card' }, h('h3', null, t('wrapSplit')), h('div', { class: 'wrap-split' }, ...([['movies', t('tvFilmsPl')], ['series', t('tvSeriesPl')], ['anime', t('navAnime')]] as const).map(([k, l]) => h('div', { class: `wrap-split-row k-${k}` }, h('span', { class: 'grow' }, l), h('i', { style: { inlineSize: `${Math.round((w.split[k] / total) * 100)}%` } }), h('small', null, localDigits(w.split[k], 'prose')))))),
      h('section', { class: 'wrap-card' }, h('h3', null, t('wrapMonths')), h('div', { class: 'months' }, ...w.months.map((v, i) => h('div', { class: 'month' }, h('i', { style: { blockSize: `${(v / maxM) * 100}%` } }), h('small', null, mf.format(new Date(year, i, 1))))))),
      h('section', { class: 'wrap-card' }, h('h3', null, t('wrapTop')), h('ol', { class: 'wrap-top' }, ...w.top.slice(0, 5).map((x) => h('li', null, h('button', { type: 'button', class: 'wrap-top-row', onclick: () => open(x) },
        h('span', { class: 'wrap-top-pic' }, g.posters.get(x.id) ? h('img', { src: g.posters.get(x.id)!, alt: '', loading: 'lazy' }) : icon(x.type === 'movie' ? 'film' : 'tv')),
        h('span', { class: 'grow' }, h('span', { class: 'wrap-top-title', dir: 'auto' }, x.title), h('small', { class: 'src' }, `${kindName(x.type)} · ${t('wrapPlaysN', { n: localDigits(x.count, 'prose') })}`))))))),
      ...(w.binge.count > 1 ? [h('section', { class: 'wrap-card' }, h('h3', null, t('wrapBiggestDay')), h('p', null, t('wrapBiggestDayText', { date: df.format(new Date(`${w.binge.date}T12:00:00`)), n: localDigits(w.binge.count, 'prose') })))] : []),
      ...(g.anime ? [] : [h('p', { class: 'hint' }, t('wrapAnimeNeedsAl'))]));
  };
  sh.body.replaceChildren(yearRow, cards);
  sh.actions.replaceChildren(...[h('button', { type: 'button', class: 'btn tonal wrap-save', onclick: () => void savePicture(W.aggregate(g.events, year), false) }, icon('download'), t('wrapSave')),
    typeof navigator.canShare === 'function' ? h('button', { type: 'button', class: 'btn primary wrap-share', onclick: () => void savePicture(W.aggregate(g.events, year), true) }, icon('share'), t('wrapShare')) : null].filter((b): b is HTMLButtonElement => !!b));
  paint();
}

/** The summary as a 1080×1350 picture in the app's colours: the year, the viewer type, the totals, the top five. */
export async function renderCard(w: W.Wrapped): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const x = c.getContext('2d')!;
  const cs = getComputedStyle(document.documentElement); const col = (v: string, d: string) => cs.getPropertyValue(v).trim() || d;
  const bg = col('--md-surface-container', '#1b1d24'), fg = col('--md-on-surface', '#e6e8ef'), dim = col('--md-on-surface-variant', '#a9adbb'), acc = col('--md-primary', '#8ab4ff');
  const font = (px: number, w = 600) => `${w} ${px}px ${cs.getPropertyValue('--font-ui').trim() || 'system-ui, sans-serif'}`;
  const rtl = document.documentElement.dir === 'rtl'; x.direction = rtl ? 'rtl' : 'ltr'; x.textAlign = rtl ? 'right' : 'left'; const X = rtl ? 1000 : 80;
  x.fillStyle = bg; x.fillRect(0, 0, 1080, 1350);
  const grad = x.createLinearGradient(0, 0, 1080, 480); grad.addColorStop(0, acc); grad.addColorStop(1, bg); x.globalAlpha = 0.35; x.fillStyle = grad; x.fillRect(0, 0, 1080, 520); x.globalAlpha = 1;
  x.fillStyle = dim; x.font = font(40, 500); x.fillText(t('wrapYouWere', { y: localDigits(w.year, 'prose') }), X, 150);
  x.fillStyle = fg; x.font = font(84, 800); x.fillText(t(TYPE_KEY[w.archetype][0]), X, 260, 920);
  const stats: [number, string][] = [[w.plays, t('wrapPlays')], [w.titles, t('wrapTitles')], [w.hours, t('diaryStatHours')], [w.days, t('wrapDays')]];
  stats.forEach(([v, l], i) => { const cx = rtl ? 1000 - (i % 2) * 460 : 80 + (i % 2) * 460; const cy = 420 + Math.floor(i / 2) * 170; x.fillStyle = acc; x.font = font(88, 800); x.fillText(localDigits(v, 'prose'), cx, cy, 420); x.fillStyle = dim; x.font = font(34, 500); x.fillText(l, cx, cy + 50, 420); });
  x.fillStyle = fg; x.font = font(44, 700); x.fillText(t('wrapTop'), X, 830);
  w.top.slice(0, 5).forEach((tt, i) => { x.fillStyle = acc; x.font = font(40, 800); const n = `${localDigits(i + 1, 'prose')}.`; x.fillText(n, X, 900 + i * 76); x.fillStyle = fg; x.font = font(40, 500); x.fillText(tt.title, rtl ? X - 70 : X + 70, 900 + i * 76, 860); });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/png'));
}
async function savePicture(w: W.Wrapped, share: boolean): Promise<void> {
  let b: Blob; try { b = await renderCard(w); } catch { toast(t('wrapSaveFail'), 'error'); return; }
  const name = `year-in-review-${w.year}.png`;
  if (share) { const f = new File([b], name, { type: 'image/png' }); try { if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: t('wrappedTitle') }); return; } } catch { return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); toast(t('wrapSaved'));
}
