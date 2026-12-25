// A title's stream list: one group per source, in the sources' order, each with its name and its state — grey rows
// while it is still answering, a short reason when it failed —; chips to show one source or one quality; a refresh
// that asks every source again. Each row: its quality, size and codec, the source; the stream used last for this
// episode marked, with how far it was watched. Tapping a row adds it (a torrent's files chosen first when this device
// can); the play button watches it now; holding it (or right-clicking) offers play, copy the link, another app and
// download. P15: each source's group folds shut by its head (kept for that source); the filters — the sources, the
// quality, the size, the language — one row (a phone's scrolls sideways, a computer's sits inline), with the order of
// the rows (kept); and, when this title was part watched, «Resume from 12:34» on top, playing the stream used last.
// A row already among the downloads says so (queued, downloading 42 %, downloaded — kept up as the engine changes);
// tapping a downloaded one plays the file from the disk (src/streams/localFirst.ts, Harbor's stremio-layout.tsx).
import { h, icon, iconButton, toast, openSheet, onLongPress, pickButton } from '../ui/dom';
import { menuCards } from './menuCards';
import { dotted } from '../ui/cards';
import { t, localDigits, formatBytes } from '../i18n';
import { fmtTime } from '../player/source';
import { getSettings, updateSettings } from '../settings';
import { normalizeChoice, type ChoicePrefs } from '../streams/filters';
import { openExternal } from '../native';
import { gather, type Target, type Session, type Group } from '../streams/gather';
import { sizeBadge, playbackId, type StreamItem } from '../streams/parse';
import { cachedBadge, cachedOn } from '../streams/cached';
import { DEBRID_NAMES, type DebridId } from '../debrid';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { streamDl, completedFor } from '../streams/localFirst';
import { favouriteNames, placeOf } from '../releases/favourites';
import { groupsOfStream } from '../releases/ofTitle';
import { favStar, favTag, withStar } from '../ui/favStar';
import { rightFor } from '../streams/favoured';
import { rankBest, bluRayPick, favouredFirst, scoreStream, streamText, traitsOf, isCinemaCopy, runtimeMinutes, type Tier, type Source } from '../streams/score';
import { isBluRay, bluRayFirst, bdOnly, setBdOnly } from '../streams/bluray';
import { bdChip, bdEmpty } from './bdChip';
import { netFail } from '../ui/pagedGrid';
import { sourceReason } from '../streams/sourceReason';
import { byMode } from '../streams/mode';
import { pickPrefs, bluRayFirstSetting } from '../streams/pick';
import { matchesFilter, type StreamFilter } from '../streams/customFilters';
import { packLine, streamOfBatch } from '../streams/batch';

export interface StreamListOpts {
  title: string; target: Target;
  /** The last link kept for this episode (marked in the list), and the player's memory of how far it was watched. */
  last?: { item: StreamItem; pct?: number };
  onPlay: (s: StreamItem) => void;
  /** A row's own action (adding it); true when the sheet may close. */
  onAdd: (s: StreamItem, choose: boolean) => Promise<boolean>;
  canPick: () => boolean;
  /** Put above the list (a search by name, a hint). */
  head?: HTMLElement[];
  /** Where the player left this title (seconds): «Resume from …» offered, playing `last`. */
  resume?: number;
}
export interface StreamList { el: HTMLElement; close: () => void; addGroup: (g: Group) => void; setNote: (text: string) => void; session: () => Session | null }

const QUALS = [0, 2160, 1080, 720, 480];
/** The size filter's steps (bytes): up to 2 GB, 2–8 GB, over 8 GB. */
const GB = 1024 ** 3; const SIZES: [string, (n: number) => boolean][] = [['s', (n) => n > 0 && n <= 2 * GB], ['m', (n) => n > 2 * GB && n <= 8 * GB], ['l', (n) => n > 8 * GB]];
type SortBy = ChoicePrefs['sort'];
const FOLD_KEY = 'kt.streams.folded';
const folded = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]') as string[]); } catch { return new Set(); } };
const setFolded = (f: Set<string>) => { try { localStorage.setItem(FOLD_KEY, JSON.stringify([...f].slice(-100))); } catch { /* full */ } };
/** A row's languages as the source wrote them (flags or names), each one. */
const langsOf = (s: StreamItem): string[] => ((s.release as { languages?: string }).languages ?? '').split(/\s*[/|,·]\s*|\s{2,}/).map((x) => x.trim()).filter(Boolean);
/** The line under a release's name, in the interface's direction; no dot left hanging where it wraps. */
export const releaseLine = (text: string) => h('small', { class: 'src dots', dir: document.documentElement.dir || 'ltr' }, ...dotted(text));
/** One source's group as the list shows it — its name, its state (a spinner and grey rows while it asks, the reason
 *  when it failed, else how many) and its rows —: the anime release sheet draws its sources with it too. */
export function streamGroup(g: { id: string; name: string; state: Group['state']; error?: string; /** Its site shows a check: the address to open once, and what then asks again. */ site?: string; onSite?: () => void; count: number; rows: HTMLElement[]; cls?: string; folded?: boolean; onFold?: () => void }): HTMLElement {
  const site = g.state === 'failed' && g.onSite ? g.site : undefined;
  const bits = [h('b', { dir: 'auto' }, g.name),
    g.state === 'loading' ? h('span', { class: 'spinner tiny', 'aria-label': t('loading') }) : site ? h('button', { type: 'button', class: 'btn text small stream-site', title: t('subsWhyCheck', { name: g.name }), onclick: () => void import('../subs/common').then((m) => m.siteCheck(site, g.name)).then(g.onSite) }, icon('shield'), t('subsOpenSite'))
      : g.state === 'failed' ? h('small', { class: 'stream-group-error' }, h('bdi', null, g.error ?? '')) : h('small', { class: 'src' }, localDigits(g.count))];
  // (Folding: the head a button — its chevron, the rows hidden while shut.)
  const head = g.onFold && !site ? h('button', { type: 'button', class: 'stream-group-head fold', 'aria-expanded': String(!g.folded), onclick: g.onFold }, icon('chevronDown'), ...bits) : h('div', { class: 'stream-group-head' }, ...bits);
  const body = g.folded ? [] : g.state === 'loading' && !g.rows.length ? [h('div', { class: 'stream-skel', 'aria-hidden': 'true' }), h('div', { class: 'stream-skel', 'aria-hidden': 'true' })] : g.rows;
  return h('section', { class: `stream-group s-${g.state}${g.folded ? ' folded' : ''}${g.cls ? ` ${g.cls}` : ''}`, dataset: { source: g.id } }, head, ...body);
}
/** The batches that hold the episode, above everything else (an episode's list): the first of them, the rest a tap away. */
const BATCHES = 6;
export function batchGroup(rows: HTMLElement[], all: boolean, showAll: () => void, fold: { folded?: boolean; onFold?: () => void } = {}): HTMLElement {
  const more = rows.length > BATCHES + 1 && !all;
  return streamGroup({ id: 'batches', name: t('streamBatches'), state: 'done', count: rows.length, cls: 'stream-best stream-batches', ...fold,
    rows: more ? [...rows.slice(0, BATCHES), h('button', { type: 'button', class: 'btn text stream-more', onclick: showAll }, t('showAllN', { n: localDigits(rows.length) }))] : rows });
}
const TIERS: Tier[] = ['4K_DV', '4K_HDR', '4K', '1080p_HDR', '1080p', '720p', 'SD', 'ROUGH'];
const tierLabel = (k: Tier): string => (k === 'ROUGH' ? t('streamTierRough') : k === '4K_DV' ? '4K · Dolby Vision' : k.replace('_', ' '));
/** What kind of copy a film's stream is, with its year (Harbor's confirmation line): a cinema copy named plainly;
 *  else a disc or web release. */
function confirmation(tg: { year?: number }, src: Source): string {
  const what = src === 'CAM' ? t('streamCopyCam') : src === 'TS' || src === 'HDTS' ? t('streamCopyTs') : src === 'TC' ? t('streamCopyTc') : src === 'SCR' ? t('streamCopyScr') : src === 'BluRay' || src === 'REMUX' ? t('streamCopyDisc') : src === 'WEB-DL' || src === 'WEBRip' ? t('streamCopyWeb') : '';
  return [tg.year ? localDigits(tg.year) : '', what].filter(Boolean).join(' · ');
}
const userFilters = (): StreamFilter[] => { const v = getSettings().streamFilterList; return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && x.name) : []; };
/** The one line over a list of releases: `lead` at its start, then the search by another name and the choices, each
 *  unfolding under it at a tap — so that the first releases are in sight at once. A computer has the room: all of it
 *  open there, no buttons. `on` marks the choices' button while one of them holds something back. */
export function sourceLine(lead: HTMLElement, name: HTMLElement | null, filters: HTMLElement, ...tail: HTMLElement[]): { els: HTMLElement[]; on: (v: boolean) => void; openName: () => void } {
  const pc = document.documentElement.classList.contains('pc'); const set = new Map<HTMLElement, (open: boolean) => void>();
  const fold = (ic: string, label: string, cls: string, el: HTMLElement | null) => {
    if (pc || !el) return null; const b = iconButton(ic, label, () => set.get(el)!(!!el.hidden)); b.classList.add(cls);
    set.set(el, (open) => { el.hidden = !open; b.setAttribute('aria-expanded', String(open)); if (open) { for (const [x, f] of set) if (x !== el) f(false); if (el === name) el.querySelector('input')?.focus(); } });
    el.hidden = true; b.setAttribute('aria-expanded', 'false'); return b;
  };
  const find = fold('search', t('searchByName'), 'src-name-btn', name); const flt = fold('filter', t('filters'), 'src-filter-btn', filters);
  return { els: [h('div', { class: 'src-line' }, lead, find, flt, ...tail), ...(name ? [name] : []), filters], on: (v) => { flt?.classList.toggle('on', v); }, openName: () => { if (name) set.get(name)?.(true); } };
}
export function streamListSheet(o: StreamListOpts): StreamList {
  const sh = openSheet(o.title, t('close')); sh.el.classList.add('stream-sheet-list');
  const list = h('div', { class: 'torrent-list stream-list', role: 'list' });
  const srcChips = h('div', { class: 'stream-chipset stream-src-chips' }); const qualChips = h('div', { class: 'stream-chipset stream-qual-chips' });
  const sizeChips = h('div', { class: 'stream-chipset stream-size-chips' }); const langChips = h('div', { class: 'stream-chipset stream-lang-chips' });
  const note = h('small', { class: 'src stream-note' });
  const fellNote = h('small', { class: 'src stream-note stream-filter-fell', role: 'status' });
  const refresh = iconButton('refresh', t('refresh'), () => void load(true)); refresh.classList.add('stream-refresh');
  // (The order of the rows in each group: the one setting Settings → Streaming keeps too, so it is remembered.)
  let sort: SortBy = normalizeChoice(getSettings().streamChoice).sort;
  const sortBtn = pickButton<SortBy>(t('streamSort'), [['default', t('streamSortDefault')], ['quality', t('tvSortQuality')], ['size', t('sortSize')]], sort, (v) => { sort = v; updateSettings({ streamChoice: { ...normalizeChoice(getSettings().streamChoice), sort: v } }); draw(); }, t('close'));
  sortBtn.classList.add('stream-sort'); sortBtn.setAttribute('aria-label', t('streamSort'));
  const userChips = h('div', { class: 'stream-chipset stream-user-chips' }); const bdChips = h('div', { class: 'stream-chipset stream-bd-chips' });
  const filters = h('div', { class: 'stream-filters', role: 'toolbar', 'aria-label': t('streamFilters') }, bdChips, userChips, srcChips, qualChips, sizeChips, langChips);
  // (Played from where it was left: the stream used last, the player taking it from there.)
  const resume = o.last && o.resume && o.resume > 5 ? h('button', { type: 'button', class: 'stream-resume', onclick: () => { sh.close(); o.onPlay(o.last!.item); } }, icon('play'), h('span', { class: 'grow' }, t('streamResumeFrom', { time: fmtTime(o.resume) })), o.last.pct ? h('small', { class: 'src' }, `${localDigits(o.last.pct)}%`) : null) : null;
  // (A phone: the order, the search by name, the choices, refresh, on one line; a computer has its row of chips.)
  const pc = document.documentElement.classList.contains('pc'); filters.classList.add('src-panel');
  const line = pc ? null : sourceLine(h('div', { class: 'grow' }, sortBtn), o.head?.length ? h('div', { class: 'src-panel src-name' }, ...o.head) : null, filters, refresh);
  sh.body.append(...(resume ? [resume] : []), ...(line ? line.els : [...(o.head ?? []), h('div', { class: 'stream-tools' }, filters, sortBtn, refresh)]), note, fellNote, list);
  let session: Session | null = null; let off: (() => void) | null = null; let only = ''; let qual = 0; let size = ''; let lang = ''; let bd = bdOnly('streams'); let allPacks = false; const extra: Group[] = [];
  const fold = folded();
  // (The player's audio languages, for the recommended row's language points.)
  let recLangs: string[] = []; void import('../player/prefs').then((P) => { recLangs = (P.getPrefs().audioLangs ?? []).map((x) => x.slice(0, 2).toLowerCase()); if (recLangs.length) draw(); }).catch(() => undefined);
  const editFilter = async (f: StreamFilter | null) => { const F = await import('./streamFilters'); F.filterSheet(f, (saved) => { if (saved && !f) updateSettings({ streamFilterOn: saved.id }); draw(); }); };
  const name = (g: Group) => (g.kind === 'builtin' ? t('streamBuiltin') : g.name);
  const lastId = o.last ? playbackId(o.last.item) : '';
  const badges = (s: StreamItem, noRes = false) => {
    const out: HTMLElement[] = []; const tag = (cls: string, text: string) => out.push(h('span', { class: `rel-tag ${cls}` }, text));
    // (What the text says beyond the resolution — Harbor's quality badges: a cinema copy first and plain, then HDR,
    // the kind of release, the audio.)
    const tr = traitsOf(s);
    if (isCinemaCopy(tr.source)) tag('t-rough', tr.source);
    // (A recommended row's tier already names its resolution.)
    if (s.resolution && !noRes) tag('t-res', s.resolution === 2160 ? '4K' : `${s.resolution}p`);
    if (tr.hdr) tag('t-hdr', tr.hdr === 'DV+HDR10' || tr.hdr === 'DV' ? 'DV' : tr.hdr === 'HDR10' ? 'HDR' : tr.hdr);
    if (tr.source === 'REMUX' || tr.source === 'BluRay' || tr.source === 'WEB-DL' || tr.source === 'WEBRip') tag('t-src', tr.source);
    else if (isBluRay(streamText(s))) tag('t-src t-bd', 'BD');
    const sz = sizeBadge(s.size); if (sz) tag('t-size', localDigits(sz));
    const pack = (s.release as { packSize?: number }).packSize; if (pack && pack !== s.size) tag('t-pack', `\u2068${t('tvPack')} \u2066${localDigits(sizeBadge(pack))}\u2069\u2069`); // (a word and a size, whole in Arabic too)
    if (s.codec) tag('t-codec', s.codec === 'hevc' ? 'HEVC' : s.codec === 'av1' ? 'AV1' : 'H.264');
    if (tr.audio !== 'Other' && tr.audio !== 'AAC') tag('t-audio', tr.audio);
    if (s.seeders) tag('t-seeds', `↑${localDigits(s.seeders)}`);
    return out;
  };
  // (Cached on a debrid service: a short label under the row's icon, at its start — the services' answers come while
  // the list is open and are put on the rows in place, nothing moved or redrawn; else the add-on's own marker.)
  const leads = new Map<HTMLElement, StreamItem>();
  const setCached = (el: HTMLElement, s: StreamItem) => {
    const b = cachedBadge(s) ?? ((s.release as { cached?: boolean }).cached ? { short: [], checked: false } : null);
    // (Held by the user's own account — its library —: said so, and drawn apart from «cached».)
    const lib = (Object.keys(s.inLibrary ?? {}) as DebridId[]).filter((id) => s.inLibrary?.[id]);
    const k = b ? `${b.checked}:${b.short.join()}:${lib.join()}` : ''; if ((el.dataset.cached ?? '') === k) return;
    el.dataset.cached = k; el.querySelector('.t-cached')?.remove(); if (!b) return;
    const names = b.checked ? cachedOn(s).map((id) => DEBRID_NAMES[id]) : b.short;
    const what = lib.length ? t('streamInLibrary', { service: lib.map((id) => DEBRID_NAMES[id]).join(', ') }) : names.length ? t('tvCachedOn', { service: names.join(', ') }) : t('tvCached');
    el.append(h('span', { class: `rel-tag t-cached${b.checked ? ' checked' : ''}${lib.length ? ' in-lib' : ''}`, role: 'img', title: what, 'aria-label': what, dir: 'ltr' }, (b.short[0] ?? '✓') + (b.short.length > 1 ? '+' : '')));
  };
  // (Its download: a tag at the end of the row's tags, put in place as the engine changes.)
  let tasks: Task[] = []; const hint = o.target.kind === 'title' ? { season: o.target.season, episode: o.target.episode } : undefined;
  const dls = new Map<HTMLElement, StreamItem>();
  const setDl = (el: HTMLElement, s: StreamItem) => {
    const d = streamDl(tasks, s, hint); const text = d.kind === 'done' ? t('relDownloaded') : d.kind === 'downloading' ? t('relDownloading', { p: `${localDigits(d.pct)}%` }) : d.kind === 'queued' || d.kind === 'paused' ? t('relQueued') : '';
    if (el.textContent === text) return; el.textContent = text; el.hidden = !text; el.className = `rel-tag t-dl k-${d.kind}`;
  };
  const dlTag = (s: StreamItem) => { const el = h('span', { class: 'rel-tag t-dl' }); el.hidden = true; setDl(el, s); dls.set(el, s); return el; };
  const offEng = getEngine().onChange((ts) => { tasks = ts; for (const [el, s] of dls) if (el.isConnected) setDl(el, s); else dls.delete(el); });
  void getEngine().list().then((ts) => { tasks = ts; for (const [el, s] of dls) setDl(el, s); }).catch(() => undefined);
  /** A downloaded row played from the disk; false when it is not downloaded. */
  const playLocal = (s: StreamItem): boolean => { const c = completedFor(tasks, s, hint); if (!c) return false; sh.close(); void import('./player').then((P) => P.playTaskFile(c.task, c.fileIndex)); return true; };
  const lead = (s: StreamItem) => { const el = h('span', { class: 'stream-lead' }, icon(s.url ? 'link' : 'magnet')); setCached(el, s); leads.set(el, s); return el; };
  /** A row; `extra` tags first (the recommended row's tier) and a line under it (the film's confirmation); `named`: the
   *  batch's own name, not the episode's file. */
  const row = (s: StreamItem, extra: HTMLElement[] = [], note = '', named = '') => {
    const last = !!lastId && playbackId(s) === lastId, groups = groupsOfStream(s);
    const label = named || s.release.title || s.title || s.name || s.sourceName;
    const sub = [s.name && s.name !== label ? s.name.replace(/\s+/g, ' ') : '', name({ kind: s.sourceKind, name: s.sourceName } as Group), (s.release as { languages?: string }).languages ?? ''].filter(Boolean).join(' · ');
    const main = h('button', { type: 'button', class: 'result-row' + (last ? ' last-used' : ''), onclick: () => { if (!playLocal(s)) void add(s, !s.url && o.canPick()); } },
      lead(s), h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, label),
        h('span', { class: 'rel-tags', dir: 'ltr' }, ...extra, favTag('anime', groups), ...badges(s, extra.length > 0), ...(last ? [h('span', { class: 'rel-tag t-last' }, o.last?.pct ? t('streamLastPct', { p: localDigits(o.last.pct) }) : t('streamLast'))] : []), dlTag(s)),
        releaseLine(sub), ...(note ? [h('small', { class: 'stream-confirm', dir: 'auto' }, note)] : [])));
    onLongPress(main, (ev) => menu(s, ev));
    const play = iconButton('play', t('play'), () => { sh.close(); o.onPlay(s); }); play.classList.add('result-play');
    // (No button for its files: a tap on the row shows them already; a row on the disk has them in its menu.)
    return h('div', { class: 'result-wrap', role: 'listitem' }, main, withStar(favStar('anime', groups), s.url || s.infoHash ? play : null));
  };
  const add = async (s: StreamItem, choose: boolean) => { try { if (await o.onAdd(s, choose)) sh.close(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } };
  const menu = (s: StreamItem, at?: Event) => {
    const m = openSheet(s.release.title || s.sourceName, t('close'), { stack: true, at }); m.el.classList.add('stream-menu');
    const M = menuCards(m); const { row: item } = M.card(), copy = M.card();
    const link = s.url ?? (s.infoHash ? s.release.link : s.externalUrl ?? '');
    if (s.url || s.infoHash) item('play', t('play'), () => { sh.close(); o.onPlay(s); });
    if (s.url || s.infoHash) item('download', t('download'), () => void add(s, false));
    if (!s.url && o.canPick()) item('list', t('pickFilesTitle'), () => void add(s, true));
    if (link) copy.row('copy', t('copyLink'), () => void navigator.clipboard?.writeText(link).then(() => toast(t('copied'))).catch(() => undefined));
    if (link) copy.row('external', t('streamOpenOther'), () => void openExternal(link));
    // (Not cached yet: a service that fetches for later — TorBox — asked to, so it plays at once next time; Harbor's
    // «Cache on debrid».)
    if (s.infoHash && !cachedOn(s).length) void import('../streams/cacheLater').then(async (C) => { const d = await C.cacheService(); if (d && m.el.isConnected) item('cloud', t('streamCacheOn', { service: d.name }), () => void C.cacheLater(s, d)); }).catch(() => undefined);
  };
  const draw = () => {
    leads.clear(); dls.clear();
    // (The user's debrid library only when it holds something of this title: nothing there is no news.)
    const groups = [...(session?.groups ?? []), ...extra].filter((g) => g.id !== 'debrid:library' || g.items.length);
    srcChips.replaceChildren(...(groups.length > 1 ? [h('button', { type: 'button', class: 'chip small' + (!only ? ' on' : ''), onclick: () => { only = ''; draw(); } }, t('streamAllSources')),
      ...groups.map((g) => h('button', { type: 'button', class: 'chip small' + (only === g.id ? ' on' : '') + (g.state === 'failed' ? ' failed' : ''), onclick: () => { only = only === g.id ? '' : g.id; draw(); } }, name(g)))] : []));
    qualChips.replaceChildren(...QUALS.map((q) => h('button', { type: 'button', class: 'chip small' + (qual === q ? ' on' : ''), onclick: () => { qual = q; draw(); } }, q ? `${q}p` : t('allQualities'))));
    // (The size and language chips only when the rows have them.)
    const all = groups.flatMap((g) => g.items);
    sizeChips.replaceChildren(...(all.some((x) => x.size) ? [h('button', { type: 'button', class: 'chip small' + (!size ? ' on' : ''), onclick: () => { size = ''; draw(); } }, t('streamAllSizes')),
      ...SIZES.map(([id], i) => h('button', { type: 'button', class: 'chip small' + (size === id ? ' on' : ''), 'data-size': id, dir: 'ltr', onclick: () => { size = size === id ? '' : id; draw(); } }, i === 0 ? `≤ ${localDigits(formatBytes(2 * GB))}` : i === 1 ? `${localDigits(formatBytes(2 * GB))}–${localDigits(formatBytes(8 * GB))}` : `> ${localDigits(formatBytes(8 * GB))}`))] : []));
    const langs = [...new Set(all.flatMap(langsOf))].slice(0, 8);
    langChips.replaceChildren(...(langs.length > 1 ? [h('button', { type: 'button', class: 'chip small' + (!lang ? ' on' : ''), onclick: () => { lang = ''; draw(); } }, t('streamAllLangs')),
      ...langs.map((l) => h('button', { type: 'button', class: 'chip small' + (lang === l ? ' on' : ''), 'data-lang': l, onclick: () => { lang = lang === l ? '' : l; draw(); } }, l))] : []));
    // (The user's own filters — one on at a time, kept —; a filter nothing passes shows everything, and says so.)
    const ufs = userFilters(); const uf = ufs.find((x) => x.id === getSettings().streamFilterOn);
    userChips.replaceChildren(...ufs.map((f) => { const c = h('button', { type: 'button', class: 'chip small user-filter' + (uf === f ? ' on' : ''), 'aria-pressed': String(uf === f), dir: 'auto', onclick: () => { updateSettings({ streamFilterOn: uf === f ? '' : f.id }); draw(); } }, icon('filter'), f.name); onLongPress(c, () => void editFilter(f)); return c; }),
      h('button', { type: 'button', class: 'chip small user-filter-add', 'aria-label': t('streamFilterNew'), title: t('streamFilterNew'), onclick: () => void editFilter(null) }, icon('plus'), ufs.length ? null : h('span', null, t('streamFilterNew'))));
    // (The kind of stream wanted — Settings → Streaming —: the others left out, unless that would leave none.)
    const kept = new Set(byMode(all, pickPrefs().streamMode));
    const passUf = uf ? all.filter((s) => kept.has(s) && matchesFilter(s, uf)) : null; const ufFell = !!uf && !passUf!.length;
    const fitsBut = (s: StreamItem) => kept.has(s) && (!uf || ufFell || matchesFilter(s, uf)) && (!qual || s.resolution === qual) && (!size || !!SIZES.find((x) => x[0] === size)?.[1](s.size ?? 0)) && (!lang || langsOf(s).includes(lang));
    // (Blu-ray: one chip with how many of what the other filters show are Blu-ray releases; kept for the stream list.)
    const isBd = (s: StreamItem) => isBluRay(streamText(s));
    const fits = (s: StreamItem) => fitsBut(s) && (!bd || isBd(s));
    line?.on(!!only || !!qual || !!size || !!lang || bd || !!uf);
    fellNote.textContent = ufFell ? t('streamFilterNone', { name: uf!.name }) : '';
    // (What hangs on the services' cache answers besides the badges: a «cached only» filter, the Recommended row.)
    cacheView = !!uf?.cachedOnly;
    const bdFirst = bluRayFirstSetting();
    // (In the sources' own order the favourite groups' come first, where they are as right as the rest; not when he sorts them himself.)
    const favs = placeOf('anime'), favRight = rightFor(o.target), ahead = (items: StreamItem[]) => (favouriteNames('anime').length ? favouredFirst(items.map((s) => scoreStream(s, { langs: recLangs, bandwidth: pickPrefs().streamBandwidthMbps })), favs, favRight)?.map((x) => x.s) ?? items : items);
    const order = (items: StreamItem[]) => { const x = sort === 'default' ? ahead(items) : [...items].sort((a, b) => (sort === 'quality' ? (b.resolution ?? 0) - (a.resolution ?? 0) || (b.size ?? 0) - (a.size ?? 0) : (b.size ?? 0) - (a.size ?? 0))); return bdFirst ? bluRayFirst(x, streamText) : x; };
    const shown = groups.filter((g) => !only || g.id === only);
    const bdN = shown.reduce((n, g) => n + g.items.filter((x) => fitsBut(x) && isBd(x)).length, 0);
    bdChips.replaceChildren(...(all.length ? [bdChip(bd, bdN, () => { bd = !bd; setBdOnly('streams', bd); draw(); })] : []));
    const els: HTMLElement[] = [];
    // (Recommended — Harbor's primary card —: the best by score of what is shown, then the best of up to three other
    // tiers, each with its tier; a film's row says what kind of copy it is.)
    const pool = shown.flatMap((g) => g.items.filter(fits));
    // (An episode: the batches holding it first of all, whatever source they come from; each stays in its source's group too.)
    if (o.target.kind === 'title' && o.target.type === 'series' && o.target.episode !== undefined) {
      const had = new Set<string>(); const packs = order(pool.filter((s) => { if (!streamOfBatch(s)) return false; const k = playbackId(s); return !had.has(k) && !!had.add(k); }));
      if (packs.length) els.push(batchGroup(packs.map((x) => row(x, [], '', packLine(x))), allPacks, () => { allPacks = true; draw(); }, { folded: fold.has('batches'), onFold: () => { if (fold.has('batches')) fold.delete('batches'); else fold.add('batches'); setFolded(fold); draw(); } }));
    }
    if (o.target.kind === 'title' && pool.length > 1) {
      cacheView = true;
      const tg = o.target; const r = rankBest(pool, { kind: tg.type, released: tg.released, runtime: runtimeMinutes(tg.runtime), langs: recLangs, byOrder: pickPrefs().streamFollowOrder, bandwidth: pickPrefs().streamBandwidthMbps, favourites: favs, ...favRight });
      const tierOf = new Map(r.all.map((x) => [x.s, x] as const));
      const pick = bdFirst ? bluRayPick(r) : r.primary;
      if (pick) {
        const others = TIERS.map((k) => r.byTier[k]).filter((x): x is StreamItem => !!x && x !== pick && tierOf.get(x)!.tier !== tierOf.get(pick)!.tier).slice(0, 3);
        const rec = (x: StreamItem, top: boolean) => { const sc = tierOf.get(x)!; return row(x, [...(top ? [h('span', { class: 'rel-tag t-rec' }, icon('check'), t('streamRecommended'))] : []), h('span', { class: `rel-tag t-tier${sc.tier === 'ROUGH' ? ' rough' : ''}` }, tierLabel(sc.tier))], tg.type === 'movie' ? confirmation(tg, sc.source) : ''); };
        els.push(streamGroup({ id: 'best', name: t('streamRecommended'), state: 'done', count: 1 + others.length, rows: [rec(pick, true), ...others.map((x) => rec(x, false))], cls: 'stream-best stream-rec', folded: fold.has('best'),
          onFold: () => { if (fold.has('best')) fold.delete('best'); else fold.add('best'); setFolded(fold); draw(); } }));
      }
    }
    els.push(...shown.map((g) => {
      const items = order(g.items.filter(fits));
      return streamGroup({ id: g.id, name: name(g), state: g.state, error: g.state === 'failed' ? sourceReason(g.error, name(g)) : g.error, site: g.site, onSite: () => void load(true), count: items.length, rows: g.state === 'loading' ? [] : items.map((x) => row(x)), folded: fold.has(g.id),
        onFold: () => { if (fold.has(g.id)) fold.delete(g.id); else fold.add(g.id); setFolded(fold); draw(); } });
    }));
    const anyItems = groups.some((g) => g.items.length); const loading = !!session?.loading;
    // (Only Blu-ray and none here: said in words, with the way back to every release.)
    if (bd && anyItems && !bdN && !shown.some((g) => g.state === 'loading')) els.unshift(bdEmpty(() => { bd = false; setBdOnly('streams', false); draw(); }));
    if (!anyItems && !loading) {
      const why = session?.empty === 'none' ? t('streamNoSources') : session?.empty === 'incompatible' ? t('streamNoCompatible') : groups.length && groups.every((g) => g.state === 'failed') ? t('streamAllFailed') : t('noResults');
      els.push(h('p', { class: 'empty small' }, why));
      // (Every source failed: «Try again» in words, in place of the small round one.)
      if (why === t('streamAllFailed')) els.push(h('button', { type: 'button', class: 'btn tonal stream-again', onclick: () => void load(true) }, icon('refresh'), t('retry')));
    }
    refresh.hidden = els.some((e) => e.classList.contains('stream-again'));
    list.replaceChildren(...els); drawn = session?.version ?? -1;
  };
  let drawn = -1; let cacheView = false; let redraw: ReturnType<typeof setTimeout> | undefined; let closed = false;
  /** A change: the groups' (drawn again) or only cache answers (the badges put on the rows there); the first two
   *  cached streams' links prepared (src/streams/resolve.ts). */
  const update = () => {
    if (session && session.version === drawn) {
      for (const [el, s] of leads) if (el.isConnected) setCached(el, s); else leads.delete(el);
      // (Answers that change what is shown, not only its badges: drawn again, at most every 400 ms.)
      if (cacheView && !redraw) redraw = setTimeout(() => { redraw = undefined; if (!closed) draw(); }, 400);
    } else draw();
    const items = session?.items() ?? []; if (items.some((s) => cachedOn(s).length)) void import('../streams/resolve').then((R) => R.prepareTop(items, R.hintOf(o.target))).catch(() => undefined);
  };
  async function load(fresh: boolean) {
    off?.(); off = null; drawn = -1; list.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' })));
    // (Closed while the search was being found: nothing listens to it.)
    try { session = await gather(o.target, { fresh }); if (closed) return; off = session.subscribe(() => update()); }
    catch (e) { if (!closed) list.replaceChildren(netFail(e, () => void load(true))); }
  }
  void load(false);
  const obs = new MutationObserver(() => { if (!sh.el.isConnected) { closed = true; clearTimeout(redraw); off?.(); off = null; offEng(); obs.disconnect(); } }); obs.observe(document.body, { childList: true });
  return { el: sh.el, close: sh.close, addGroup: (g) => { const i = extra.findIndex((x) => x.id === g.id); if (i >= 0) extra[i] = g; else extra.push(g); draw(); }, setNote: (text) => { note.textContent = text; }, session: () => session };
}
