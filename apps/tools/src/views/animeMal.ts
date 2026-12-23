// MyAnimeList's own list (H18), loaded only once it is asked for: the Anime tab's «MyAnimeList» page — the whole list
// read page by page, its statuses as chips, each card with its status, progress, score and «remove» (with Undo); the
// show page's MyAnimeList row (add, status, score, remove); and the list's rows on the Anime home. Nothing here runs
// until the user has signed in to MyAnimeList with their own client ID (Settings → Anime → MyAnimeList account).
import { h, icon, iconButton, toast, pickButton, fadeIn } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import * as mal from '../anime/mal';
import type { MalEntry, MalStatus } from '../anime/mal';
import { cached, keep, ready } from '../anime/listCache';
import { vgrid, type VGridEl } from '../ui/vgrid';
import { titleMenu, animeItem } from '../ui/titleMenu';
import { putPlate, rail, poster } from '../ui/discover';
import { offerUndo } from '../ui/undo';
import { failBlock } from './animeNet';
import { skeletonGrid } from '../ui/cards';

export const malStatusName = (s: MalStatus): string => ({ watching: t('statusWatching'), plan_to_watch: t('malPlanToWatch'), completed: t('statusCompleted'), on_hold: t('malOnHold'), dropped: t('statusDropped') })[s];
const statusOptions = (): [MalStatus, string][] => mal.MAL_STATUSES.map((s) => [s, malStatusName(s)]);
const scoreOptions = (): [string, string][] => [['0', t('malNoScore')], ...Array.from({ length: 10 }, (_, i) => [String(10 - i), `★ ${localDigits(10 - i)}`] as [string, string])];
/** The title in the language the Anime settings ask for (MAL's English or Japanese one when it has it). */
const nameOf = (e: MalEntry): string => { const p = getSettings().animeTitleLang; return (p === 'english' ? e.en : p === 'native' ? e.ja : undefined) || e.title; };
const keyOf = (): string => `mal:${mal.malUser() ?? ''}`;
const newest = (a: MalEntry, b: MalEntry): number => (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0);
const progressText = (e: Pick<MalEntry, 'watched' | 'eps'>): string => `${localDigits(e.watched)}${e.eps ? ` / ${localDigits(e.eps)}` : ''}`;

/** The show's id on AniList — the app's own — from MAL's; undefined: not known there. */
async function appId(idMal: number): Promise<number | undefined> {
  const { alIdOf } = await import('../anime/mirror'); let id = alIdOf(idMal);
  if (!id) { const al = await import('../anilist'); const d = await al.gql<{ Media: { id: number } | null }>('query ($mal: Int) { Media(idMal: $mal, type: ANIME) { id } }', { mal: idMal }, false).catch(() => null); id = d?.Media?.id ?? undefined; }
  return id;
}
/** The show's page in the app; not known there: MyAnimeList's own page. */
export async function openMalShow(idMal: number): Promise<void> {
  const id = await appId(idMal);
  if (id) { navigate(`/anime/${id}`); return; }
  const { openExternal } = await import('../native'); await openExternal(`https://myanimelist.net/anime/${idMal}`);
}
/** The list as last read (this account's), or null. */
async function keptList(): Promise<MalEntry[] | null> { await ready(); return cached<MalEntry[]>(keyOf())?.v ?? null; }
const keepList = (xs: MalEntry[]): void => keep(keyOf(), xs);
/** (One read at a time: the tab and the home rows opened together share it.) */
let reading: Promise<MalEntry[]> | null = null;
function readList(): Promise<MalEntry[]> {
  reading ??= mal.malList().then((xs) => { keepList(xs); return xs; }).finally(() => { setTimeout(() => { reading = null; }, 0); });
  return reading;
}

/* ---------- the tab ---------- */
type Kind = 'all' | 'tv' | 'movie';
const kindOf = (e: MalEntry): Exclude<Kind, 'all'> => (e.type === 'movie' ? 'movie' : 'tv');
const STATUS_KEY = 'kt.anime.malStatus';

export function malTab(body: HTMLElement, o: { live: () => boolean; redraw: () => void }): void {
  if (!mal.malLinked()) {
    body.append(h('div', { class: 'empty mal-empty' }, h('div', { class: 'glyph' }, icon('bookmark')), h('h2', null, 'MyAnimeList'), h('p', null, t('malListSignIn')),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => void import('./animeNotes').then((m) => m.malSheet(() => { if (o.live()) o.redraw(); })) }, icon('user'), t('malAccount')))));
    return;
  }
  let entries: MalEntry[] = []; let which = (localStorage.getItem(STATUS_KEY) as MalStatus | 'all' | null) ?? 'watching'; let kind: Kind = 'all'; let q = '';
  const chips = h('div', { class: 'chip-row wrap list-status mal-status' });
  const search = h('input', { type: 'search', class: 'search-input mal-search', placeholder: t('malFilterHint'), enterkeyhint: 'search', oninput: () => { q = search.value.trim().toLowerCase(); show(); } }) as HTMLInputElement;
  const kinds = h('div', { class: 'chip-row mal-kinds' });
  const box = h('div', { class: 'mal-box' }, skeletonGrid());
  body.append(h('div', { class: 'mal-filter', title: t('malLinkedAs', { name: mal.malUser() || '—' }) }, search, kinds), chips, box);
  const save = () => { try { localStorage.setItem(STATUS_KEY, which); } catch { /* none */ } };
  const drawChips = () => {
    const n = (s: MalStatus | 'all') => entries.filter((e) => s === 'all' || e.status === s).length;
    chips.replaceChildren(...[...mal.MAL_STATUSES, 'all' as const].map((s) => h('button', { type: 'button', class: 'chip small' + (which === s ? ' on' : ''), 'aria-pressed': String(which === s), dataset: { s }, onclick: () => { which = s; save(); drawChips(); show(); } }, s === 'all' ? t('malAll') : malStatusName(s), h('span', { class: 'chip-count' }, localDigits(n(s))))));
    // (Series or films only: tapped again, both kinds.)
    kinds.replaceChildren(...([['tv', t('malSeries')], ['movie', t('formatMovie')]] as const).map(([k, l]) => h('button', { type: 'button', class: 'chip small' + (kind === k ? ' on' : ''), 'aria-pressed': String(kind === k), dataset: { k }, onclick: () => { kind = kind === k ? 'all' : k; drawChips(); show(); } }, l)));
  };
  const visible = () => entries.filter((e) => (which === 'all' || e.status === which) && (kind === 'all' || kindOf(e) === kind) && (!q || [e.title, e.en, e.ja].some((x) => x && x.toLowerCase().includes(q)))).sort(newest);
  /** One entry changed: kept, its card drawn again in place, the counts again. */
  const changed = (e: MalEntry) => {
    keepList(entries); drawChips();
    const old = box.querySelector<HTMLElement>(`.mal-card[data-key="${e.id}"]`);
    if (old && (which === 'all' || e.status === which)) old.replaceWith(card(e)); else show();
  };
  const fail = (er: unknown) => toast(String((er as Error)?.message ?? er), 'error', 5000);
  /** An edit shown at once and sent; refused, put back as it was. */
  const edit = async (e: MalEntry, x: { status?: MalStatus; score?: number; watched?: number }) => {
    const was = { status: e.status, score: e.score, watched: e.watched };
    const all = { ...x, ...(x.status === 'completed' && e.eps ? { watched: e.eps } : {}) };
    Object.assign(e, all); changed(e);
    try { const r = await mal.malSave(e.id, all); Object.assign(e, r, { updated: new Date().toISOString() }); changed(e); }
    catch (er) { Object.assign(e, was); changed(e); fail(er); }
  };
  const remove = (e: MalEntry) => {
    const at = entries.indexOf(e); if (at < 0) return; entries.splice(at, 1); keepList(entries); drawChips(); show();
    const back = () => { if (!entries.includes(e)) entries.splice(Math.min(at, entries.length), 0, e); keepList(entries); if (o.live()) { drawChips(); show(); } };
    const gone = () => { const i = entries.indexOf(e); if (i >= 0) entries.splice(i, 1); keepList(entries); if (o.live()) { drawChips(); show(); } };
    offerUndo(t('malRemoved', { title: `⁨${nameOf(e)}⁩` }), back, gone, { commit: () => mal.malRemove(e.id).catch((er) => { back(); fail(er); }) });
  };
  const card = (e: MalEntry): HTMLElement => {
    const name = nameOf(e); const busy = (b: HTMLElement) => b.classList.add('busy');
    const cover = h('button', { type: 'button', class: 'anime-cover kc-pic mal-cover', 'aria-label': name, onclick: (ev: Event) => { busy(ev.currentTarget as HTMLElement); void openMalShow(e.id); } },
      e.pic ? h('img', { class: 'fade', src: e.pic, alt: '', loading: 'lazy', onload: fadeIn, onerror: (ev: Event) => { const im = ev.target as HTMLElement; const p = im.parentElement; im.remove(); if (p) putPlate(p, String(e.id)); } }) : null,
      e.mean ? h('span', { class: 'mal-mean' }, icon('star'), localDigits(e.mean.toFixed(2))) : null);
    if (!e.pic) putPlate(cover, String(e.id));
    const st = pickButton(t('animeStatus'), statusOptions(), e.status, (v) => void edit(e, { status: v }), t('close')); st.classList.add('mal-st');
    const minus = iconButton('minus', t('less'), () => { if (e.watched > 0) void edit(e, { watched: e.watched - 1 }); }); minus.disabled = e.watched <= 0;
    const plus = iconButton('plus', t('more'), () => { if (!e.eps || e.watched < e.eps) void edit(e, { watched: e.watched + 1 }); }); plus.disabled = !!e.eps && e.watched >= e.eps;
    const score = pickButton(t('animeScore'), scoreOptions(), String(e.score), (v) => void edit(e, { score: Number(v) }), t('close')); score.classList.add('mal-score');
    return titleMenu(h('div', { class: 'mal-card kc kc-poster', 'data-key': String(e.id), 'data-status': e.status },
      cover, h('span', { class: 'anime-title', dir: 'auto' }, name), st,
      h('div', { class: 'mal-prog progress-ctl' }, minus, h('span', { class: 'progress-num' }, progressText(e)), plus),
      h('div', { class: 'mal-row' }, score, iconButton('trash', t('malRemove'), () => remove(e)))), async () => { const id = await appId(e.id); return id ? animeItem({ id, title: name, cover: e.pic }) : null; });
  };
  const show = () => {
    const xs = visible();
    if (!xs.length) { box.replaceChildren(h('p', { class: 'empty small mal-none' }, entries.length ? t('noResults') : t('malListEmpty'))); return; }
    const was = box.firstElementChild as VGridEl<MalEntry> | null;
    if (was?.vg && box.childElementCount === 1) was.vg.set(xs, card); else box.replaceChildren(vgrid(xs, { cls: 'anime-grid kc-grid mal-grid', card, estimate: 420 }));
  };
  let painted = false;
  const take = (xs: MalEntry[]) => { entries = xs.slice(); painted = true; drawChips(); show(); };
  drawChips();
  const ask = () => readList().then((xs) => { if (o.live()) take(xs); }, (er) => {
    if (!o.live()) return;
    if (painted) { fail(er); return; }
    box.replaceChildren(failBlock(er, () => { box.replaceChildren(skeletonGrid()); ask(); }));
  });
  void keptList().then((xs) => { if (!o.live()) return; if (xs && !painted) take(xs); ask(); });
}

/* ---------- the show page's row ---------- */
/** (Read once a minute at most per show: the page is drawn again after every AniList change.) */
const rowMem = new Map<number, { at: number; v: Awaited<ReturnType<typeof mal.malEntry>> }>();
/** (Edits made per show: a read begun before one is not kept over it.) */
const rowEdits = new Map<number, number>();
const edited = (id: number): void => { rowEdits.set(id, (rowEdits.get(id) ?? 0) + 1); };
export function malTrackRow(boxEl: HTMLElement, idMal: number, title: string): void {
  if (!mal.malLinked()) { boxEl.hidden = true; return; }
  const live = () => boxEl.isConnected;
  const draw = (v: Awaited<ReturnType<typeof mal.malEntry>>) => {
    boxEl.hidden = false; const e = v.entry;
    const set = async (x: { status?: MalStatus; score?: number; watched?: number }) => {
      const was = v.entry; const want = { ...x, ...(x.status === 'completed' && v.eps ? { watched: v.eps } : {}) }; edited(idMal);
      v.entry = { status: 'plan_to_watch', score: 0, watched: 0, rewatching: false, ...was, ...want }; draw(v);
      try { const r = await mal.malSave(idMal, want); v.entry = { ...v.entry!, ...r }; rowMem.set(idMal, { at: Date.now(), v }); if (live()) draw(v); toast(t('malSaved')); }
      catch (er) { v.entry = was; if (live()) draw(v); toast(String((er as Error)?.message ?? er), 'error', 5000); }
    };
    const label = h('span', { class: 'mal-label' }, 'MyAnimeList');
    if (!e) { boxEl.replaceChildren(label, h('button', { type: 'button', class: 'btn tonal small mal-add', onclick: () => void set({ status: 'plan_to_watch' }) }, icon('bookmark'), t('malAdd'))); return; }
    const st = pickButton(t('animeStatus'), statusOptions(), e.status, (s) => void set({ status: s }), t('close')); st.classList.add('mal-st');
    const sc = pickButton(t('animeScore'), scoreOptions(), String(e.score), (s) => void set({ score: Number(s) }), t('close')); sc.classList.add('mal-score');
    const rm = iconButton('trash', t('malRemove'), () => {
      const was = v.entry; v.entry = null; edited(idMal); draw(v);
      offerUndo(t('malRemoved', { title: `⁨${title}⁩` }), () => { v.entry = was; if (live()) draw(v); }, () => { v.entry = null; if (live()) draw(v); },
        { commit: () => mal.malRemove(idMal).then(() => { rowMem.set(idMal, { at: Date.now(), v: { ...v, entry: null } }); }, (er) => { v.entry = was; if (live()) draw(v); toast(String((er as Error)?.message ?? er), 'error', 5000); }) });
    });
    boxEl.replaceChildren(label, st, h('span', { class: 'mal-progress' }, progressText({ watched: e.watched, eps: v.eps })), sc, rm);
  };
  const had = rowMem.get(idMal);
  if (had) draw(had.v);
  if (had && Date.now() - had.at < 60000) return;
  const ed = rowEdits.get(idMal) ?? 0;
  void mal.malEntry(idMal).then((v) => { if ((rowEdits.get(idMal) ?? 0) !== ed) return; rowMem.set(idMal, { at: Date.now(), v }); if (live()) draw(v); }, () => { if (!had) boxEl.hidden = true; });
}

/* ---------- the Anime home's rows ---------- */
/** One row per status (the newest changes first), each hidden while empty; from the kept list at once, then read again. */
export function malRails(o: { live: () => boolean; signal: AbortSignal; goTab: (tab: 'mal') => void }): { key: string; el: HTMLElement; label: string }[] {
  if (!mal.malLinked()) return [];
  const rows = mal.MAL_STATUSES.map((s) => ({ s, r: rail(t('malRail', { s: malStatusName(s) }), s === 'watching' ? 'play' : s === 'plan_to_watch' ? 'bookmark' : s === 'completed' ? 'check' : s === 'on_hold' ? 'pause' : 'close', { kind: 'poster', seeAll: () => { try { localStorage.setItem(STATUS_KEY, s); } catch { /* none */ } o.goTab('mal'); } }) }));
  for (const x of rows) { x.r.el.classList.add('mal-rail'); x.r.el.dataset.mal = x.s; }
  const fill = (xs: MalEntry[]) => {
    if (!o.live()) return;
    for (const { s, r } of rows) r.fill(xs.filter((e) => e.status === s).sort(newest).slice(0, 30).map((e) => poster({ key: `mal${e.id}`, image: e.pic, title: nameOf(e), sub: progressText(e), progress: s === 'watching' && e.eps ? Math.min(1, e.watched / e.eps) : undefined, watched: s === 'completed', onClick: () => void openMalShow(e.id) })));
  };
  let painted = false;
  void keptList().then((xs) => {
    if (o.signal.aborted) return; if (xs) { fill(xs); painted = true; }
    readList().then(fill, () => { if (!painted && o.live()) for (const { r } of rows) r.fill([]); });
  });
  return rows.map(({ s, r }) => ({ key: `mal-${s}`, el: r.el, label: r.el.getAttribute('aria-label') ?? s }));
}
