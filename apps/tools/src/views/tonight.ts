// The «How long do you have?» card of the Anime and TV homes (after Continue watching): 30 minutes, one hour or two,
// and the unwatched episodes that fit (library/tonight.ts). A tap plays what is on the device, else opens its page.
// Nothing to offer: no card.
import { h, icon } from '../ui/dom';
import { t, countMinutes, countHours } from '../i18n';
import { navigate } from '../router';
import { titleOf } from './anime';
import { cwEntries, cwPrefs, type Seen } from '../library/continueWatching';
import { history, getPrefs } from '../player/prefs';
import { onDevice, playDev, type DevEp } from '../local/onDevice';
import { epLabel } from './epLabel';
import { tonight, mergeShows, shortest, runtimeOf, TN_TIMES, type TnShow, type TnItem } from '../library/tonight';
import css from '../styles/tonight.css' with { type: 'text' };

const KEY = 'kt.tonight'; type Kind = 'anime' | 'tv';
const lastTime = (): number => { try { const n = Number(localStorage.getItem(KEY)); return (TN_TIMES as readonly number[]).includes(n) ? n : 60; } catch { return 60; } };
const mins = (s: number): number => Math.max(1, Math.round(s / 60));
const LEN = { anime: 24, tv: 45, film: 110, other: 30 } as const;

/** What the player left half-way, and the length of a show's episodes as it was last played. */
function fromHistory(kind: Kind): { shows: TnShow[]; next: Seen[]; len: Map<string, number> } {
  const mine = history().filter((m) => (kind === 'anime' ? m.anilistId : m.imdbId && !m.anilistId)); const len = new Map<string, number>();
  for (const m of mine) { const k = kind === 'anime' ? `anime:${m.anilistId}` : `${m.season === undefined ? 'film' : 'tv'}:${m.imdbId}`; if (m.duration > 0 && !len.has(k)) len.set(k, mins(m.duration)); }
  const es = cwEntries(mine, { watchedPct: getPrefs().watchedAt || 90 });
  const show = (m: Seen, rank: 0 | 1): TnShow => ({ show: kind === 'anime' ? `anime:${m.anilistId}` : `${m.season === undefined ? 'film' : 'tv'}:${m.imdbId}`, title: m.show ?? '', kind: kind === 'anime' ? 'anime' : m.season === undefined ? 'film' : 'tv', id: String(m.anilistId ?? m.imdbId), cover: m.cover, at: m.at, rank, eps: [{ season: kind === 'anime' ? undefined : m.season, episode: m.episode, minutes: mins(m.duration - m.pos), part: true }] });
  return { shows: es.filter((x) => x.kind === 'part').map((x) => show(x.m, 0)), next: es.filter((x) => x.kind === 'next').map((x) => x.m), len };
}
async function animeShows(next: Seen[], len: Map<string, number>, signal?: AbortSignal): Promise<TnShow[]> {
  const al = await import('../anilist'); const L = await import('../anime/listCache'); const now = Date.now() / 1000; const out: TnShow[] = [];
  let list = al.linked() ? L.cached<import('../anilist').Anime[]>(`list:${al.user()?.id ?? 0}:cont`)?.v ?? (await al.myList(undefined, { signal }).catch(() => [])) : [];
  const ids = next.map((m) => m.anilistId!).filter((id) => !list.some((a) => a.id === id)).slice(0, 12); if (ids.length) list = [...list, ...(await al.mediaMany(ids, { signal }).catch(() => []))];
  for (const a of list) {
    const m = next.find((x) => x.anilistId === a.id); const st = a.entry?.status; if (!m && st !== 'CURRENT' && st !== 'REPEATING') continue;
    const from = Math.max(a.entry?.progress ?? 0, m?.episode ?? 0) + 1; const aired = a.nextAiring ? a.nextAiring.episode - (a.nextAiring.airingAt > now ? 1 : 0) : a.episodes ?? from; const last = Math.min(aired, a.episodes ?? aired, from + 5); if (from > last) continue;
    const l = a.duration || len.get(`anime:${a.id}`) || LEN.anime; out.push({ show: `anime:${a.id}`, title: titleOf(a), kind: 'anime', id: String(a.id), cover: a.banner ?? a.cover, at: m?.at ?? 0, rank: 1, eps: Array.from({ length: last - from + 1 }, (_, i) => ({ episode: from + i, minutes: l })) });
  }
  return out;
}
async function tvShows(next: Seen[], len: Map<string, number>): Promise<TnShow[]> {
  const [cm, lib, more] = await Promise.all([import('../tv/cinemeta'), import('../tv/library'), import('../library/cwMore')]); const out: TnShow[] = []; const off = cwPrefs().removed;
  const ids = [...new Set([...next.map((m) => m.imdbId!), ...lib.watchingIds()])].filter((id) => !off[`tv:${id}`]).slice(0, 12);
  await Promise.all(ids.map(async (id) => { try {
    const x = await cm.meta('series', id); const m = next.find((y) => y.imdbId === id); const ls = lib.lastSeen(x); let nx = m ? more.nextOf(x, m.season ?? 0, m.episode ?? 0) : ls ? more.nextOf(x, ls.season, ls.episode) : null; const l = len.get(`tv:${id}`) || runtimeOf(x.runtime) || LEN.tv; const eps: TnShow['eps'] = [];
    while (nx?.aired && eps.length < 5) { eps.push({ season: nx.v.season, episode: nx.v.episode, minutes: l, pic: nx.v.thumbnail }); nx = more.nextOf(x, nx.v.season, nx.v.episode); }
    if (eps.length) out.push({ show: `tv:${id}`, title: x.name, kind: 'tv', id, cover: x.background ?? x.poster, at: m?.at ?? 0, rank: 1, eps });
  } catch { /* not asked now */ } }));
  // (The films kept in the library, not seen: a long evening has room for one.)
  await Promise.all(lib.watchlist().filter((w) => w.type === 'movie' && !lib.isSeen(w.id)).slice(0, 8).map(async (w) => { try { const x = await cm.meta('movie', w.id); const l = runtimeOf(x.runtime); if (l) out.push({ show: `film:${w.id}`, title: x.name, kind: 'film', id: w.id, cover: x.background ?? x.poster ?? w.poster, at: w.added, rank: 2, eps: [{ minutes: l }] }); } catch { /* not asked now */ } }));
  return out;
}
/** The unwatched files on the device, by show; what the list says was watched left out. */
function fromDevice(list: DevEp[], kind: Kind, len: Map<string, number>, past: Map<string, number>): TnShow[] {
  const by = new Map<string, TnShow>();
  for (const e of list) {
    if (e.watched || (kind === 'anime' ? e.kind !== 'anime' : e.kind !== 'tv' && e.kind !== 'film')) continue; if (kind === 'anime' && e.episode !== undefined && e.episode < (past.get(e.show) ?? 0)) continue;
    const g = by.get(e.show) ?? { show: e.show, title: e.title, kind: e.kind, id: String(e.anilistId ?? e.imdbId ?? ''), cover: e.cover, at: 0, rank: 2 as const, eps: [] }; const left = e.duration > 0 && e.pos > 30 ? mins(e.duration - e.pos) : 0;
    g.eps.push({ season: e.season, episode: e.episode, name: e.name, path: e.path, minutes: left || (e.duration > 0 ? mins(e.duration) : len.get(e.show) || LEN[e.kind]), part: !!left }); g.at = Math.max(g.at, e.playedAt || e.at); by.set(e.show, g);
  }
  return [...by.values()];
}
export async function tonightShows(kind: Kind, signal?: AbortSignal): Promise<{ shows: TnShow[]; dev: DevEp[] }> {
  const H = fromHistory(kind); const [list, dev] = await Promise.all([(kind === 'anime' ? animeShows(H.next, H.len, signal) : tvShows(H.next, H.len)).catch(() => [] as TnShow[]), onDevice({ quick: true }).catch(() => [] as DevEp[])]);
  const past = new Map(list.map((x) => [x.show, x.eps[0].episode ?? 0])); return { shows: mergeShows([...H.shows, ...list, ...fromDevice(dev, kind, H.len, past)]), dev };
}

export async function tonightRow(kind: Kind, o: { live: () => boolean; signal?: AbortSignal }): Promise<{ key: string; el: HTMLElement; label: string } | null> {
  const { shows, dev } = await tonightShows(kind, o.signal); if (!o.live() || !shows.length) return null;
  if (!document.getElementById('tn-css')) document.head.append(h('style', { id: 'tn-css' }, css as string));
  let time = lastTime(); let turn = 0; const hid = `tn-${kind}`;
  const times = h('div', { class: 'tn-times', role: 'group', 'aria-labelledby': hid }); const list = h('ul', { class: 'tn-list', role: 'list' }); const foot = h('div', { class: 'tn-foot' });
  const item = ({ show, ep }: TnItem): HTMLElement => {
    const go = () => { const e = ep.path ? dev.find((x) => x.path === ep.path) : undefined; if (e) void playDev(e); else navigate(kind === 'anime' ? `/anime/${show.id}` : `/tv/${show.kind === 'film' ? 'movie' : 'series'}/${show.id}${ep.season !== undefined ? `?s=${ep.season}` : ''}`); };
    const pic = ep.pic ?? show.cover; const len = countMinutes(ep.minutes);
    return h('li', null, h('button', { type: 'button', class: 'tn-item', onclick: go }, h('span', { class: 'tn-pic' }, pic ? h('img', { src: pic, alt: '', loading: 'lazy', onerror: (x: Event) => (x.target as HTMLElement).remove() }) : null, h('span', { class: 'tn-play' }, icon('play'))),
      h('span', { class: 'tn-text' }, h('b', { dir: 'auto' }, show.title || ep.name || ''), h('small', null, [epLabel({ ...ep, kind: show.kind }), ep.part ? t('timeLeft', { t: len }) : len].filter(Boolean).join(' · ')))));
  };
  const draw = () => {
    times.replaceChildren(...TN_TIMES.map((n) => h('button', { type: 'button', class: 'chip' + (n === time ? ' on' : ''), 'aria-pressed': String(n === time), onclick: () => { time = n; turn = 0; try { localStorage.setItem(KEY, String(n)); } catch { /* full */ } draw(); } }, n < 60 ? countMinutes(n) : countHours(n / 60))));
    const p = tonight(shows, time, turn); list.replaceChildren(...p.items.map(item)); list.hidden = !p.items.length;
    const end = new Date(Date.now() + p.total * 60_000).toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' });
    foot.replaceChildren(h('span', { role: 'status' }, p.items.length ? t('tnTotal', { t: countMinutes(p.total), time: end }) : t('tnNone', { m: countMinutes(shortest(shows)) })), ...(p.starts > 1 ? [h('button', { type: 'button', class: 'btn text small', onclick: () => { turn++; draw(); } }, icon('shuffle'), t('tnAnother'))] : []));
  };
  draw();
  const el = h('section', { class: 'tn-card', 'aria-labelledby': hid }, h('div', { class: 'tn-head' }, h('h3', { id: hid }, t('tnTitle')), times), list, foot);
  return { key: 'tonight', el, label: t('tnTitle') };
}
