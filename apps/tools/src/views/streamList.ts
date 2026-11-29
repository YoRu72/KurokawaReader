// A title's stream list: one group per source, in the sources' order, each with its name and its state — grey rows
// while it is still answering, a short reason when it failed —; chips to show one source or one quality; a refresh
// that asks every source again. Each row: its quality, size and codec, the source; the stream used last for this
// episode marked, with how far it was watched. Tapping a row adds it (a torrent's files chosen first when this device
// can); the play button watches it now; holding it (or right-clicking) offers play, copy the link, another app and
// download.
import { h, icon, iconButton, toast, openSheet, onLongPress } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { openExternal } from '../native';
import { gather, type Target, type Session, type Group } from '../streams/gather';
import { sizeBadge, playbackId, type StreamItem } from '../streams/parse';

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
}
export interface StreamList { el: HTMLElement; close: () => void; addGroup: (g: Group) => void; setNote: (text: string) => void; session: () => Session | null }

const QUALS = [0, 2160, 1080, 720, 480];
/** One source's group as the list shows it — its name, its state (a spinner and grey rows while it asks, the reason
 *  when it failed, else how many) and its rows —: the anime release sheet draws its sources with it too. */
export function streamGroup(g: { id: string; name: string; state: Group['state']; error?: string; count: number; rows: HTMLElement[]; cls?: string }): HTMLElement {
  const head = h('div', { class: 'stream-group-head' }, h('b', { dir: 'auto' }, g.name),
    g.state === 'loading' ? h('span', { class: 'spinner tiny', 'aria-label': t('loading') }) : g.state === 'failed' ? h('small', { class: 'stream-group-error', dir: 'auto' }, g.error ?? '') : h('small', { class: 'src' }, localDigits(g.count)));
  const body = g.state === 'loading' && !g.rows.length ? [h('div', { class: 'stream-skel', 'aria-hidden': 'true' }), h('div', { class: 'stream-skel', 'aria-hidden': 'true' })] : g.rows;
  return h('section', { class: `stream-group s-${g.state}${g.cls ? ` ${g.cls}` : ''}`, dataset: { source: g.id } }, head, ...body);
}
export function streamListSheet(o: StreamListOpts): StreamList {
  const sh = openSheet(o.title, t('close')); sh.el.classList.add('stream-sheet-list');
  const list = h('div', { class: 'torrent-list stream-list', role: 'list' });
  const srcChips = h('div', { class: 'chip-row wrap stream-src-chips' }); const qualChips = h('div', { class: 'chip-row wrap stream-qual-chips' });
  const note = h('small', { class: 'src stream-note' });
  const refresh = iconButton('refresh', t('refresh'), () => void load(true)); refresh.classList.add('stream-refresh');
  sh.body.append(...(o.head ?? []), h('div', { class: 'stream-tools' }, h('div', { class: 'grow' }, srcChips, qualChips), refresh), note, list);
  let session: Session | null = null; let off: (() => void) | null = null; let only = ''; let qual = 0; const extra: Group[] = [];
  const name = (g: Group) => (g.kind === 'builtin' ? t('streamBuiltin') : g.name);
  const lastId = o.last ? playbackId(o.last.item) : '';
  const badges = (s: StreamItem) => {
    const out: HTMLElement[] = []; const tag = (cls: string, text: string) => out.push(h('span', { class: `rel-tag ${cls}` }, text));
    if (s.resolution) tag('t-res', s.resolution === 2160 ? '4K' : `${s.resolution}p`);
    const sz = sizeBadge(s.size); if (sz) tag('t-size', localDigits(sz));
    const pack = (s.release as { packSize?: number }).packSize; if (pack && pack !== s.size) tag('t-pack', `${t('tvPack')} ${localDigits(sizeBadge(pack))}`);
    if (s.codec) tag('t-codec', s.codec === 'hevc' ? 'HEVC' : s.codec === 'av1' ? 'AV1' : 'H.264');
    if ((s.release as { cached?: boolean }).cached || /\[[A-Z]{2,3}\+\]/.test(s.name ?? '')) tag('good t-cached', t('tvCached'));
    if (s.seeders) tag('t-seeds', `↑${localDigits(s.seeders)}`);
    return out;
  };
  const row = (s: StreamItem) => {
    const last = !!lastId && playbackId(s) === lastId;
    const label = s.release.title || s.title || s.name || s.sourceName;
    const sub = [s.name && s.name !== label ? s.name.replace(/\s+/g, ' ') : '', name({ kind: s.sourceKind, name: s.sourceName } as Group), (s.release as { languages?: string }).languages ?? ''].filter(Boolean).join(' · ');
    const main = h('button', { type: 'button', class: 'result-row' + (last ? ' last-used' : ''), onclick: () => void add(s, !s.url && o.canPick()) },
      icon(s.url ? 'link' : 'magnet'), h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, label),
        h('span', { class: 'rel-tags', dir: 'ltr' }, ...badges(s), ...(last ? [h('span', { class: 'rel-tag t-last' }, o.last?.pct ? t('streamLastPct', { p: localDigits(o.last.pct) }) : t('streamLast'))] : [])),
        h('small', { class: 'src' }, sub)));
    onLongPress(main, (ev) => menu(s, ev));
    const play = iconButton('play', t('play'), () => { sh.close(); o.onPlay(s); }); play.classList.add('result-play');
    const files = !s.url && o.canPick() ? h('button', { type: 'button', class: 'icon-btn result-files', title: t('pickFilesTitle'), 'aria-label': t('pickFilesTitle'), onclick: () => void add(s, true) }, icon('list')) : null;
    return h('div', { class: 'result-wrap', role: 'listitem' }, main, ...(files ? [files] : []), ...(s.url || s.infoHash ? [play] : []));
  };
  const add = async (s: StreamItem, choose: boolean) => { try { if (await o.onAdd(s, choose)) sh.close(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } };
  const menu = (s: StreamItem, at?: Event) => {
    const m = openSheet(s.release.title || s.sourceName, t('close'), { stack: true, at }); m.el.classList.add('stream-menu');
    const item = (ic: string, label: string, fn: () => void) => m.body.append(h('button', { type: 'button', class: 'dest-row', onclick: () => { m.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label)));
    const link = s.url ?? (s.infoHash ? s.release.link : s.externalUrl ?? '');
    if (s.url || s.infoHash) item('play', t('play'), () => { sh.close(); o.onPlay(s); });
    if (link) item('copy', t('copyLink'), () => void navigator.clipboard?.writeText(link).then(() => toast(t('copied'))).catch(() => undefined));
    if (link) item('external', t('streamOpenOther'), () => void openExternal(link));
    if (s.url || s.infoHash) item('download', t('download'), () => void add(s, false));
  };
  const draw = () => {
    const groups = [...(session?.groups ?? []), ...extra];
    srcChips.replaceChildren(...(groups.length > 1 ? [h('button', { type: 'button', class: 'chip small' + (!only ? ' on' : ''), onclick: () => { only = ''; draw(); } }, t('streamAllSources')),
      ...groups.map((g) => h('button', { type: 'button', class: 'chip small' + (only === g.id ? ' on' : '') + (g.state === 'failed' ? ' failed' : ''), onclick: () => { only = only === g.id ? '' : g.id; draw(); } }, name(g)))] : []));
    qualChips.replaceChildren(...QUALS.map((q) => h('button', { type: 'button', class: 'chip small' + (qual === q ? ' on' : ''), onclick: () => { qual = q; draw(); } }, q ? `${q}p` : t('allQualities'))));
    const shown = groups.filter((g) => !only || g.id === only);
    const els = shown.map((g) => {
      const items = g.items.filter((s) => !qual || s.resolution === qual);
      return streamGroup({ id: g.id, name: name(g), state: g.state, error: g.error, count: items.length, rows: g.state === 'loading' ? [] : items.map(row) });
    });
    const anyItems = groups.some((g) => g.items.length); const loading = !!session?.loading;
    if (!anyItems && !loading) {
      const why = session?.empty === 'none' ? t('streamNoSources') : session?.empty === 'incompatible' ? t('streamNoCompatible') : groups.length && groups.every((g) => g.state === 'failed') ? t('streamAllFailed') : t('noResults');
      els.push(h('p', { class: 'empty small' }, why));
    }
    list.replaceChildren(...els);
  };
  async function load(fresh: boolean) {
    off?.(); off = null; list.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' })));
    try { session = await gather(o.target, { fresh }); off = session.subscribe(() => draw()); }
    catch (e) { list.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); }
  }
  void load(false);
  const obs = new MutationObserver(() => { if (!sh.el.isConnected) { off?.(); obs.disconnect(); } }); obs.observe(document.body, { childList: true });
  return { el: sh.el, close: sh.close, addGroup: (g) => { const i = extra.findIndex((x) => x.id === g.id); if (i >= 0) extra[i] = g; else extra.push(g); draw(); }, setNote: (text) => { note.textContent = text; }, session: () => session };
}
