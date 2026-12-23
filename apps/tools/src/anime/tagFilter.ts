// The filters sheet's Tags and Genres parts: categories as plain collapsible rows with readable names, tags as chips
// with three states told by an icon as well as the look (neutral · required ✓ · left out −, struck), the chosen ones in a
// strip that takes each off with a tap, a search that opens the categories it finds in, the options (lowest relevance,
// spoiler tags hidden). The sheet (views/anime.ts) holds the draft filters these read and change.
import { h, icon, iconButton, toast, onLongPress } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { Strings } from '../i18n/en';
import type { AlTag, SearchFilters } from '../anilist';
import { genreName } from './genres';

/** AniList's tag categories, each with its own words. */
export const CAT_KEYS: Record<string, keyof Strings> = {
  'Cast-Main Cast': 'tagCatCastMain', 'Cast-Traits': 'tagCatCastTraits', Demographic: 'tagCatDemographic',
  'Setting-Scene': 'tagCatSettingScene', 'Setting-Time': 'tagCatSettingTime', 'Setting-Universe': 'tagCatSettingUniverse',
  'Sexual Content': 'tagCatSexual', Technical: 'tagCatTechnical',
  'Theme-Action': 'tagCatThemeAction', 'Theme-Arts': 'tagCatThemeArts', 'Theme-Arts-Music': 'tagCatThemeArtsMusic',
  'Theme-Comedy': 'tagCatThemeComedy', 'Theme-Drama': 'tagCatThemeDrama', 'Theme-Fantasy': 'tagCatThemeFantasy',
  'Theme-Game': 'tagCatThemeGame', 'Theme-Game-Card & Board Game': 'tagCatThemeGameCard', 'Theme-Game-Sport': 'tagCatThemeGameSport',
  'Theme-Other': 'tagCatThemeOther', 'Theme-Other-Organisations': 'tagCatThemeOtherOrg', 'Theme-Other-Vehicle': 'tagCatThemeOtherVehicle',
  'Theme-Romance': 'tagCatThemeRomance', 'Theme-Sci-Fi': 'tagCatThemeSciFi', 'Theme-Sci-Fi-Mecha': 'tagCatThemeSciFiMecha',
  'Theme-Slice of Life': 'tagCatThemeSlice',
};
/** A category's name: its own words, or (a category AniList added) its id tidied — hyphens become « · ». */
export function catName(id: string): string {
  const k = CAT_KEYS[id];
  return k ? t(k) : id.split('-').map((s) => s.trim()).filter(Boolean).join(' · ');
}

interface Item { label: string; state: 'on' | 'not'; remove: () => void }
/** The chosen ones: a label, each as a chip taken off by a tap, and a button clearing them all. */
function strip(items: Item[], clearLabel: string, clear: () => void): HTMLElement[] {
  if (!items.length) return [];
  return [h('div', { class: 'tf-chosen-head' }, h('span', { class: 'tf-chosen-label' }, t('tagChosen')), h('button', { type: 'button', class: 'btn text small', onclick: clear }, clearLabel)),
    h('div', { class: 'chip-row wrap tf-chosen-chips' }, ...items.map((it) => h('button', { type: 'button', class: 'chip small tf-chip ' + it.state, 'aria-label': t('tagRemove', { name: it.label }), onclick: it.remove },
      icon(it.state === 'on' ? 'check' : 'minus'), h('span', { class: 'tf-name', dir: 'auto' }, it.label), icon('close'))))];
}

const wait = (): HTMLElement => h('div', { class: 'spinner small' });
/** Why a list did not come, with «Try again». */
const failed = (m: string, retry: () => void): HTMLElement => h('div', { class: 'tf-fail net-fail' }, h('small', { class: 'src', dir: 'auto' }, m), h('button', { type: 'button', class: 'btn tonal small net-btn', onclick: retry }, icon('refresh'), t('animeNetRetry')));

/** The Genres part: chips (chosen = filled with a check), and the chosen ones in a strip of their own. */
export function genrePart(f: SearchFilters, onChange: () => void): { el: HTMLElement; load: (genres: string[]) => void; wait: () => void; fail: (msg: string, retry: () => void) => void } {
  const chosen = h('div', { class: 'tf-chosen', hidden: true }); const row = h('div', { class: 'chip-row wrap' }, wait());
  const btns = new Map<string, HTMLButtonElement>();
  const paint = (g: string) => { const b = btns.get(g); if (!b) return; const on = !!f.genres?.includes(g); b.className = 'chip tf-chip' + (on ? ' on' : ''); b.setAttribute('aria-pressed', String(on)); b.replaceChildren(...(on ? [icon('check')] : []), h('span', { class: 'tf-name' }, genreName(g))); };   // (UIHUNT2: the genre in the app's language; the query keeps AniList's id)
  const drawChosen = () => { const items: Item[] = (f.genres ?? []).map((g) => ({ label: genreName(g), state: 'on' as const, remove: () => { f.genres = (f.genres ?? []).filter((x) => x !== g); paint(g); drawChosen(); onChange(); } }));
    chosen.hidden = !items.length; chosen.replaceChildren(...strip(items, t('animeGenresClear'), () => { const was = f.genres ?? []; f.genres = []; was.forEach(paint); drawChosen(); onChange(); })); };
  return { el: h('div', null, chosen, row), wait: () => row.replaceChildren(wait()), fail: (m, retry) => row.replaceChildren(failed(m, retry)),
    load: (gs) => { btns.clear(); row.replaceChildren(...gs.map((g) => { const b = h('button', { type: 'button', class: 'chip tf-chip', onclick: () => { const l = new Set(f.genres ?? []); if (l.has(g)) l.delete(g); else l.add(g); f.genres = [...l]; paint(g); drawChosen(); onChange(); } }) as HTMLButtonElement; btns.set(g, b); return b; })); gs.forEach(paint); drawChosen(); } };
}

/** The Tags part. `adult`: whether adult tags may be listed (the app's own setting). `fail`: the list did not come — the
 *  Genres part above, whose list comes with it, says why; here only the tags already chosen stay. */
export function tagPart(f: SearchFilters, adult: boolean, onChange: () => void): { el: HTMLElement; load: (tags: AlTag[]) => void; wait: () => void; fail: () => void } {
  let all: AlTag[] = []; const open = new Set<string>(); const chips = new Map<string, () => void>(); const badges = new Map<string, () => void>();
  const state = (n: string): '' | 'on' | 'not' => (f.tags?.includes(n) ? 'on' : f.notTags?.includes(n) ? 'not' : '');
  const hideSpoilers = () => f.hideSpoilers !== false;
  const chosen = h('div', { class: 'tf-chosen', hidden: true });
  const field = h('input', { type: 'text', class: 'search-input small tf-input', placeholder: t('animeTagSearch'), 'aria-label': t('animeTagSearch'), enterkeyhint: 'search', autocomplete: 'off' }) as HTMLInputElement;
  const clearField = iconButton('close', t('tagFieldClear'), () => { field.value = ''; sync(); draw(); field.focus(); }); clearField.classList.add('tf-x'); clearField.hidden = true;
  const sync = () => { clearField.hidden = !field.value; };
  const list = h('div', { class: 'tf-cats' }); const none = h('p', { class: 'hint tf-none', hidden: true }, t('tagNoMatch'));
  const needle = () => field.value.trim().toLowerCase();
  const describe = (tg: AlTag) => { if (tg.description) toast(`${tg.name} — ${tg.description}`, 'info', 5000); };
  const cycle = (tg: AlTag) => {
    const cur = state(tg.name); f.tags = (f.tags ?? []).filter((x) => x !== tg.name); f.notTags = (f.notTags ?? []).filter((x) => x !== tg.name);
    if (cur === '') { f.tags.push(tg.name); open.add(tg.category); } else if (cur === 'on') f.notTags.push(tg.name);
    chips.get(tg.name)?.(); badges.get(tg.category)?.(); drawChosen(); onChange();
  };
  const chip = (tg: AlTag): HTMLElement => {
    const b = h('button', { type: 'button', class: 'chip tf-chip', onclick: () => cycle(tg) }) as HTMLButtonElement;
    const paint = () => { const s = state(tg.name); b.className = 'chip tf-chip ' + s; b.setAttribute('aria-pressed', s ? 'true' : 'false');
      b.setAttribute('aria-label', s ? `${tg.name}, ${s === 'on' ? t('tagRequired') : t('tagLeftOut')}` : tg.name);
      b.replaceChildren(...(s === 'on' ? [icon('check')] : s === 'not' ? [icon('minus')] : []), h('span', { class: 'tf-name' }, tg.name)); };
    chips.set(tg.name, paint); paint();
    // (Its description: a long press on a phone; the pointer resting on it, or the «i» key with the focus on it, on a computer.)
    if (tg.description) {
      onLongPress(b, () => describe(tg)); let tm = 0;
      b.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; tm = window.setTimeout(() => describe(tg), 700); });
      b.addEventListener('pointerleave', () => window.clearTimeout(tm)); b.addEventListener('pointerdown', () => window.clearTimeout(tm));
      b.addEventListener('keydown', (e) => { if ((e.key === 'i' || e.key === 'I') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); describe(tg); } });
    }
    return b;
  };
  const drawChosen = () => {
    const byName = new Map(all.map((x) => [x.name, x] as const)); const mk = (n: string, s: 'on' | 'not'): Item => ({ label: n, state: s, remove: () => { f.tags = (f.tags ?? []).filter((x) => x !== n); f.notTags = (f.notTags ?? []).filter((x) => x !== n); chips.get(n)?.(); const c = byName.get(n)?.category; if (c) badges.get(c)?.(); drawChosen(); onChange(); } });
    const items = [...(f.tags ?? []).map((n) => mk(n, 'on')), ...(f.notTags ?? []).map((n) => mk(n, 'not'))];
    chosen.hidden = !items.length;
    chosen.replaceChildren(...strip(items, t('tagClear'), () => { const was = [...(f.tags ?? []), ...(f.notTags ?? [])]; f.tags = []; f.notTags = []; was.forEach((n) => { chips.get(n)?.(); const c = byName.get(n)?.category; if (c) badges.get(c)?.(); }); drawChosen(); onChange(); }));
  };
  const draw = () => {
    const q = needle(); chips.clear(); badges.clear();
    const shown = all.filter((x) => state(x.name) || (!(x.isAdult && !adult) && !(hideSpoilers() && (x.isGeneralSpoiler || x.isMediaSpoiler))));
    const hit = (x: AlTag) => !q || x.name.toLowerCase().includes(q) || (x.description ?? '').toLowerCase().includes(q) || catName(x.category).toLowerCase().includes(q);
    const cats = new Map<string, AlTag[]>(); for (const x of shown) if (hit(x)) (cats.get(x.category) ?? cats.set(x.category, []).get(x.category)!).push(x);
    none.hidden = !!cats.size;
    list.replaceChildren(...[...cats].map(([c, xs]) => {
      const badge = h('span', { class: 'tf-badge', dir: 'ltr' }); const upd = () => { const n = xs.filter((x) => state(x.name)).length; badge.textContent = n ? `${localDigits(n)}/${localDigits(xs.length)}` : localDigits(xs.length); badge.classList.toggle('has', n > 0); };
      badges.set(c, upd); upd();
      const d = h('details', { class: 'tf-cat', open: !!q || open.has(c) }, h('summary', null, h('span', { class: 'tf-cat-name' }, catName(c)), badge, h('span', { class: 'tf-chev' }, icon('chevronDown'))), h('div', { class: 'chip-row wrap tf-cat-chips' }, ...xs.map(chip))) as HTMLDetailsElement;
      d.addEventListener('toggle', () => { if (needle()) return; if (d.open) open.add(c); else open.delete(c); });
      return d;
    }));
  };
  field.addEventListener('input', () => { sync(); draw(); });
  // (The options: the lowest relevance a tag must have on a show — 0 is any —, and the spoiler tags.)
  const rankOut = h('output', { class: 'tf-rank-out' }); const rank = h('input', { type: 'range', min: '0', max: '90', step: '2', value: String(f.minTagRank ?? 18), 'aria-label': t('tagMinRank') }) as HTMLInputElement;
  const showRank = () => { const v = f.minTagRank ?? 18; rank.value = String(v); rank.style.setProperty('--p', `${(v / 90) * 100}%`); rankOut.textContent = v ? `${localDigits(v)}%` : t('animeAny'); };
  rank.addEventListener('input', () => { f.minTagRank = Number(rank.value); showRank(); onChange(); }); showRank();
  const spoil = h('input', { type: 'checkbox', checked: hideSpoilers(), onchange: () => { f.hideSpoilers = spoil.checked; draw(); onChange(); } }) as HTMLInputElement;
  const opts = h('div', { class: 'tf-opts' }, h('div', { class: 'tf-rank' }, h('span', { class: 'tf-rank-label' }, t('tagMinRank')), rank, rankOut), h('label', { class: 'switch-row' }, h('span', null, t('tagHideSpoilers')), spoil));
  const find = h('div', { class: 'tf-find' }, field, clearField); const el = h('div', { class: 'tf' }, chosen, find, opts, none, list);
  const use = (on: boolean) => { for (const x of [find, opts, list]) x.hidden = !on; const sec = el.closest<HTMLElement>('.af-sec'); if (sec) sec.hidden = !on && !f.tags?.length && !f.notTags?.length; };
  return { el, wait: () => { use(true); list.replaceChildren(wait()); }, fail: () => { none.hidden = true; list.replaceChildren(); drawChosen(); use(false); },
    load: (ts) => { all = ts; use(true); for (const x of ts) if (state(x.name)) open.add(x.category); drawChosen(); draw(); } };
}
