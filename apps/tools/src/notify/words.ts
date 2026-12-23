// A notice's words: what stands in it, what stands on the lock screen, and what one line says of many.
import { getLang, localDigits, t } from '../i18n';
import type { Strings } from '../i18n/en';
import { runs } from '../manga/updateRows';
import type { Rec } from './book';
import { DAILY, type ActId, type Item, type Kind, type Note, type NotePrefs } from './rules';

/** What the system is given. `pub`: what may stand on a locked screen. `ring`: something new is in it. */
export interface Shown { id: string; kind: Kind; title: string; text: string; lines?: string[]; pic?: string; pub: string; acts: { id: ActId; label: string }[]; ring: boolean; at: number; /** How many it holds, the chapters' numbers, whose the videos are: so the phone can add to it while no page runs. */ count: number; ns?: number[]; ep?: string; chs?: string[] }
export interface Sum { id: string; kind: Kind; title: string; text: string; lines: string[]; count: number; works: number; pub: string; acts: { id: ActId; label: string }[]; at: number }

type Key = keyof Strings;
export const NAME: Record<Kind, Key> = { chapters: 'ntChapters', episodes: 'ntEpisodes', videos: 'ntVideos', done: 'ntDone', failed: 'ntFailed', site: 'ntSites', lists: 'ntLists', app: 'ntApp', test: 'ntApp' };
const LABEL: Record<ActId, Key> = { open: 'ntOpen', read: 'ntRead', markRead: 'mgdMarkRead', play: 'ntWatch', download: 'mgdDownload', again: 'retry', folder: 'openFolder', signin: 'apSignInAgain', install: 'installNow', later: 'ntLater' };
export const labelOf = (a: ActId): string => t(LABEL[a]);
/** A name between text of the other direction. */
export const iso = (s: string): string => `\u2068${s}\u2069`;
const num = (n: number): string => localDigits(n);

/** «Chapter 12», «Chapters 12–14», «Chapters 8, 10, 12–14»; when they are too many or have no numbers, how many. */
export function numbersOf(items: readonly Item[], count = items.length): string {
  const many = (): string => (count === 1 ? t('mlNewCh1') : t('mlNewChN', { n: num(count) }));
  const ns = items.map((i) => i.n); if (!ns.length || count > items.length || ns.some((n) => n === undefined)) return many();
  const r = runs(ns as number[]), say = ([a, b]: [number, number]): string => iso(a === b ? num(a) : `${num(a)}–${num(b)}`);
  if (r.length === 1 && r[0][0] === r[0][1]) return t('mgdChapter', { n: num(r[0][0]) }); if (r.length > 4) return many();
  return t('mgdChapters', { n: r.map(say).join(getLang() === 'ar' ? '، ' : ', ') });
}
/** «New episode: S2 E4», «3 new episodes, up to E12». */
export function episodesOf(items: readonly Item[], count = items.length): string { const last = items[items.length - 1]; return count === 1 ? t('alertNewOne', { ep: last?.t ?? '' }) : t('alertNewMany', { n: num(count), ep: last?.t ?? '' }); }
const from = (i: Item): string => (i.d as { ch?: string } | undefined)?.ch ?? '';
/** Whose the new videos are, each once. */
export const channelsOf = (items: readonly Item[]): string[] => [...new Set(items.map(from).filter(Boolean))];
/** «Channel · the video's name», or how many there are and of which channels (three of them at most). */
export function videosOf(items: readonly Item[], count = items.length): string {
  if (count === 1 && items.length) return [from(items[0]), items[0].t ?? ''].filter(Boolean).map(iso).join(' · ');
  const c = channelsOf(items); return [t('ntVideosN', { n: num(count) }), ...(c.length ? [c.slice(0, 3).map(iso).join(getLang() === 'ar' ? '، ' : ', ') + (c.length > 3 ? '…' : '')] : [])].join(' · ');
}
export const countOf = (n: Note): number => Math.max(n.count ?? 0, n.items?.length ?? 0, 1);
export function textOf(n: Note): string { return n.text ?? (n.kind === 'chapters' ? numbersOf(n.items ?? [], countOf(n)) : n.kind === 'episodes' ? episodesOf(n.items ?? [], countOf(n)) : n.kind === 'videos' ? videosOf(n.items ?? [], countOf(n)) : n.kind === 'site' ? t('ntSiteText') : ''); }
/** «New in your library: 7», or the kind's name where nothing is counted. */
export const hidden = (kind: Kind, count: number): string => (DAILY.includes(kind) ? t('ntHiddenNew', { n: num(count) }) : t(NAME[kind]));

export function shownOf(r: Rec, p: Pick<NotePrefs, 'hide'>, ring: boolean): Shown {
  const n = r.n, count = countOf(n), pub = hidden(n.kind, count);
  // (Hidden: neither a name nor a picture, and no number of a chapter; its buttons still say what they do.)
  return { id: r.id, kind: n.kind, at: r.at, ring, pub, title: p.hide ? t(NAME[n.kind]) : n.title, text: p.hide ? pub : textOf(n), ...(n.pic && !p.hide ? { pic: n.pic } : {}), count, ...(n.kind === 'chapters' && !p.hide && n.items?.length && n.items.every((i) => i.n !== undefined) ? { ns: n.items.map((i) => i.n!) } : {}), ...(n.kind === 'episodes' && !p.hide && n.items?.length ? { ep: n.items[n.items.length - 1].t ?? '' } : {}), ...(n.kind === 'videos' && !p.hide && n.items?.length ? { chs: channelsOf(n.items) } : {}), acts: (n.acts ?? []).map((a) => ({ id: a.id, label: labelOf(a.id) })) };
}
/** The one that holds them together: how many there are of how many works, and a line for each. */
export function sumOf(kind: Kind, id: string, recs: readonly Rec[], p: Pick<NotePrefs, 'hide'>, at: number): Sum {
  const c = recs.reduce((s, r) => s + countOf(r.n), 0), m = recs.length, pub = hidden(kind, c);
  const text = kind === 'chapters' ? t('ntSum', { c: num(c), m: num(m) }) : kind === 'episodes' ? t('ntSumEp', { c: num(c), m: num(m) }) : kind === 'done' ? t('ntDoneN', { n: num(m) }) : kind === 'failed' ? t('ntFailN', { n: num(m) }) : `${t(NAME[kind])}: ${num(m)}`;
  const lines = p.hide ? [] : recs.slice(0, 6).map((r) => `${iso(r.n.title)} · ${textOf(r.n)}`); if (!p.hide && m > 6) lines.push(t('ntMore', { n: num(m - 6) }));
  return { id, kind, at, title: t(NAME[kind]), text: p.hide ? pub : text, lines, count: c, works: m, pub, acts: DAILY.includes(kind) ? [{ id: 'open', label: labelOf('open') }, { id: 'later', label: labelOf('later') }] : [{ id: 'open', label: labelOf('open') }] };
}
