// The Downloads page's options sheet: Filter · Sort · Display (downloadsOptions.ts keeps what the list itself needs).
import { h, icon, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import type { Task } from '../engine/types';
import { allCategories, categoryName } from '../downloads/categories';
import { optCard, optTiles, optDir, optSwitch, optChips, optFold, type Tile } from './optCards';
import { dlPrefs, setDl, activeFilters, STATE_GROUPS, KINDS, SIZES, catOf, kindOf, type DlSort, type DlLook, type DlGroup, type DlPrefs } from './downloadsOptions';

const SORTS: [DlSort, string, string][] = [['queue', 'sortQueue', 'list'], ['added', 'sort_added', 'clock'], ['name', 'sort_name', 'type'], ['size', 'sort_size', 'archive'], ['progress', 'sortProgress', 'chart'], ['speed', 'sortSpeed', 'flash'], ['eta', 'sortEta', 'calendar'], ['state', 'sort_state', 'filter']];

/** The sheet: Filter · Sort · Display. `changed` redraws the list behind it as each option is touched. */
export function downloadsOptionsSheet(tasks: Task[], changed: () => void, tab: 'filter' | 'sort' | 'display' = 'filter'): void {
  if (!document.documentElement.classList.contains('pc')) { phoneSheet(tasks, changed, tab); return; }
  const sh = openSheet(t('dlOptions'), t('close'));
  const tabs = h('div', { class: 'segmented lib-sheet-tabs' }); const panel = h('div', { class: 'lib-sheet-panel' });
  const draw = (which: typeof tab) => {
    tabs.replaceChildren(...(['filter', 'sort', 'display'] as const).map((id) => h('button', { type: 'button', 'aria-pressed': String(id === which), onclick: () => draw(id) }, t(id === 'filter' ? 'filters' : id === 'sort' ? 'sortBy' : 'displayMode'))));
    panel.replaceChildren();
    // (`how`: 'one' — one of a list, a tick when chosen; 'sw' — on or off, a switch at the end; 'chip' — a filter, a chip in a wrapping row.)
    const row = (label: string, on: boolean, click: () => void, ic?: string, trail?: string, how: 'one' | 'sw' | 'chip' = 'one') => h('button', { type: 'button', class: 'lib-opt' + (how === 'chip' ? ' lib-chip' : '') + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { click(); draw(which); changed(); } },
      ic ? icon(ic) : how === 'sw' ? null : how === 'chip' ? (on ? icon('check') : null) : h('span', { class: 'lib-opt-check tick' }, on ? icon('check') : null), h('span', { class: 'grow' }, label), trail ? h('small', null, trail) : null,
      how === 'sw' ? h('span', { class: 'switch', 'aria-hidden': 'true' }, h('input', { type: 'checkbox', checked: on, tabindex: '-1' }), h('i')) : null);
    const chips = (...b: HTMLElement[]) => h('div', { class: 'lib-chips' }, ...b);
    const toggleIn = (key: 'states' | 'kinds' | 'cats' | 'sizes', id: string) => { const p = dlPrefs(); const cur = new Set(p[key]); if (cur.has(id)) cur.delete(id); else cur.add(id); setDl({ [key]: [...cur] }); };
    const count = (f: (x: Task) => boolean) => String(tasks.filter(f).length);
    const p = dlPrefs();
    if (which === 'filter') {
      panel.append(h('h4', null, t('dlState')));
      panel.append(chips(...STATE_GROUPS.filter(([id, , st]) => tasks.some((x) => st.includes(x.state)) || p.states.includes(id)).map(([id, label, st]) => row(t(label as 'stateDone'), p.states.includes(id), () => toggleIn('states', id), undefined, count((x) => st.includes(x.state)), 'chip'))));
      const kinds = KINDS.filter(([id]) => tasks.some((x) => kindOf(x) === id) || p.kinds.includes(id));
      if (kinds.length > 1) { panel.append(h('h4', null, t('dlKind'))); panel.append(chips(...kinds.map(([id, label, ic]) => row(t(label as 'kindTorrent'), p.kinds.includes(id), () => toggleIn('kinds', id), p.kinds.includes(id) ? 'check' : ic, count((x) => kindOf(x) === id), 'chip')))); }
      const cats = allCategories().filter((c) => tasks.some((x) => catOf(x).id === c.id) || p.cats.includes(c.id));
      if (cats.length > 1) { panel.append(h('h4', null, t('dlCategory'))); panel.append(chips(...cats.map((c) => row(categoryName(c), p.cats.includes(c.id), () => toggleIn('cats', c.id), p.cats.includes(c.id) ? 'check' : c.icon, count((x) => catOf(x).id === c.id), 'chip')))); }
      panel.append(h('h4', null, t('dlSize'))); panel.append(chips(...SIZES.map(([id, label, ok]) => row(t(label as 'sizeSmall'), p.sizes.includes(id), () => toggleIn('sizes', id), undefined, count((x) => ok(x.total || 0)), 'chip'))));
      if (activeFilters(p)) panel.append(h('button', { type: 'button', class: 'btn tonal small', onclick: () => { setDl({ states: [], kinds: [], cats: [], sizes: [] }); draw(which); changed(); } }, icon('close'), t('clearFilters')));
    } else if (which === 'sort') {
      const cur = getSettings().sort as DlSort;
      for (const [id, label, ic] of SORTS) panel.append(row(t(label as 'sort_added'), cur === id, () => { if (cur === id) setDl({ desc: !p.desc }); else { updateSettings({ sort: id as 'added' }); setDl({ desc: id !== 'name' && id !== 'eta' && id !== 'queue' }); } }, cur === id ? 'sort' : ic, cur === id ? (p.desc ? t('sortDescending') : t('sortAscending')) : undefined));
      panel.append(row(t('dlActiveFirst'), p.activeFirst, () => setDl({ activeFirst: !p.activeFirst }), undefined, undefined, 'sw'));
      panel.append(h('p', { class: 'hint' }, t('sortDirHint')));
    } else {
      panel.append(h('h4', null, t('displayMode')));
      for (const [id, label] of [['comfortable', t('lookComfortable')], ['compact', t('lookCompact')], ['minimal', t('dlLookMinimal')]] as [DlLook, string][]) panel.append(row(label, p.look === id, () => setDl({ look: id })));
      panel.append(h('h4', null, t('dlGroupBy')));
      for (const [id, label] of [['none', t('dlGroupNone')], ['state', t('dlState')], ['category', t('dlCategory')], ['day', t('dlGroupDay')], ['show', t('dlGroupShow')]] as [DlGroup, string][]) panel.append(row(label, p.group === id, () => setDl({ group: id })));
      panel.append(h('h4', null, t('dlShow')));
      for (const [k, label] of [['speed', t('dlShowSpeed')], ['eta', t('dlShowEta')], ['size', t('dlShowSize')], ['peers', t('dlShowPeers')]] as [keyof DlPrefs['show'], string][]) panel.append(row(label, p.show[k], () => setDl({ show: { ...p.show, [k]: !p.show[k] } }), undefined, undefined, 'sw'));
    }
  };
  sh.body.append(tabs, panel); draw(tab);
}

/** A phone: one sheet of cards — Sort by (icon tiles, the direction's chip at its corner), Display (the look and the
 *  grouping as tiles), Filters (a switch, then chips with their counts), and Fields, folded (what a card shows). */
function phoneSheet(tasks: Task[], changed: () => void, tab: 'filter' | 'sort' | 'display'): void {
  const sh = openSheet(t('dlOptions'), t('close')); sh.el.classList.add('opt-sheet', 'dl-opt-sheet');
  const draw = () => {
    const top = sh.body.scrollTop; const p = dlPrefs(); const cur = getSettings().sort as DlSort;
    const again = () => { changed(); draw(); };
    const sortTiles = optTiles(SORTS.map(([id, label, ic]) => [id, t(label as 'sort_added'), ic] as Tile<DlSort>), () => cur, (id) => {
      if (cur === id) setDl({ desc: !p.desc }); else { updateSettings({ sort: id as 'added' }); setDl({ desc: id !== 'name' && id !== 'eta' && id !== 'queue' }); } again();
    }, 'sort', t('sortBy'));
    const dir = optDir(p.desc ? t('sortDescending') : t('sortAscending'), p.desc, () => { setDl({ desc: !p.desc }); again(); });
    const look = optTiles<DlLook>([['comfortable', t('lookComfortable'), 'layout'], ['compact', t('lookCompact'), 'list'], ['minimal', t('dlLookMinimal'), 'menu']], () => p.look, (v) => { setDl({ look: v }); again(); }, 'look');
    const group = optTiles<DlGroup>([['none', t('dlGroupNone'), 'minus'], ['state', t('dlState'), 'filter'], ['category', t('dlCategory'), 'folder'], ['day', t('dlGroupDay'), 'calendar'], ['show', t('dlGroupShow'), 'tv']], () => p.group, (v) => { setDl({ group: v }); again(); }, 'group');
    const toggleIn = (key: 'states' | 'kinds' | 'cats' | 'sizes', id: string) => { const q = dlPrefs(); const s = new Set(q[key]); if (s.has(id)) s.delete(id); else s.add(id); setDl({ [key]: [...s] }); again(); };
    const count = (f: (x: Task) => boolean) => String(tasks.filter(f).length);
    const chip = (label: string, on: boolean, click: () => void, n: string, ic?: string) => h('button', { type: 'button', class: 'opt-chip', 'aria-pressed': String(on), onclick: click }, on ? icon('check') : ic ? icon(ic) : null, h('span', null, label), h('small', null, n));
    const chipRow = (title: string, kids: HTMLElement[]) => kids.length ? [h('small', { class: 'opt-sub' }, title), h('div', { class: 'opt-chips' }, ...kids)] : [];
    const kinds = KINDS.filter(([id]) => tasks.some((x) => kindOf(x) === id) || p.kinds.includes(id));
    const cats = allCategories().filter((c) => tasks.some((x) => catOf(x).id === c.id) || p.cats.includes(c.id));
    const fields: [keyof DlPrefs['show'], string][] = [['speed', t('dlShowSpeed')], ['eta', t('dlShowEta')], ['size', t('dlShowSize')], ['peers', t('dlShowPeers')]];
    sh.body.replaceChildren(
      optCard(t('sortBy'), dir, sortTiles),
      optCard(t('displayMode'), null, h('small', { class: 'opt-sub' }, t('optLayout')), look, h('hr', { class: 'opt-line' }), h('small', { class: 'opt-sub' }, t('dlGroupBy')), group),
      h('section', { class: 'opt-card', 'data-card': 'filter' }, h('div', { class: 'opt-card-head' }, h('h4', { class: 'opt-card-title' }, t('filters')),
        activeFilters(p) ? h('button', { type: 'button', class: 'opt-dir opt-clear', onclick: () => { setDl({ states: [], kinds: [], cats: [], sizes: [] }); again(); } }, icon('close'), h('span', null, t('clearFilters'))) : null),
        optSwitch(t('dlActiveFirst'), () => p.activeFirst, (v) => { setDl({ activeFirst: v }); again(); }, 'activeFirst'),
        ...chipRow(t('dlState'), STATE_GROUPS.filter(([id, , st]) => tasks.some((x) => st.includes(x.state)) || p.states.includes(id)).map(([id, label, st]) => chip(t(label as 'stateDone'), p.states.includes(id), () => toggleIn('states', id), count((x) => st.includes(x.state))))),
        ...(kinds.length > 1 ? chipRow(t('dlKind'), kinds.map(([id, label, ic]) => chip(t(label as 'kindTorrent'), p.kinds.includes(id), () => toggleIn('kinds', id), count((x) => kindOf(x) === id), ic))) : []),
        ...(cats.length > 1 ? chipRow(t('dlCategory'), cats.map((c) => chip(categoryName(c), p.cats.includes(c.id), () => toggleIn('cats', c.id), count((x) => catOf(x).id === c.id), c.icon))) : []),
        ...chipRow(t('dlSize'), SIZES.map(([id, label, ok]) => chip(t(label as 'sizeSmall'), p.sizes.includes(id), () => toggleIn('sizes', id), count((x) => ok(x.total || 0)))))),
      optFold(t('optFields'), 'kt.dl.fieldsOpen', optChips(fields.map(([k, label]) => [k, label, () => dlPrefs().show[k], (v: boolean) => { setDl({ show: { ...dlPrefs().show, [k]: v } }); changed(); }]))));
    sh.body.scrollTop = top;
  };
  draw();
  // (Opened at the card its button names: the Filter button at Filter, not at the sort above it.)
  const card = sh.body.querySelector<HTMLElement>(tab === 'filter' ? '[data-card="filter"]' : tab === 'display' ? '.opt-card:nth-child(2)' : '.opt-card');
  if (card && tab !== 'sort') sh.body.scrollTop = Math.max(0, card.getBoundingClientRect().top - sh.body.getBoundingClientRect().top - 8);
}
