// The Downloads page's options sheet: Filter · Sort · Display (downloadsOptions.ts keeps what the list itself needs).
import { h, icon, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import type { Task } from '../engine/types';
import { allCategories, categoryName } from '../downloads/categories';
import { dlPrefs, setDl, activeFilters, STATE_GROUPS, KINDS, SIZES, catOf, kindOf, type DlSort, type DlLook, type DlGroup, type DlPrefs } from './downloadsOptions';

const SORTS: [DlSort, string, string][] = [['queue', 'sortQueue', 'list'], ['added', 'sort_added', 'clock'], ['name', 'sort_name', 'type'], ['size', 'sort_size', 'archive'], ['progress', 'sortProgress', 'chart'], ['speed', 'sortSpeed', 'flash'], ['eta', 'sortEta', 'calendar'], ['state', 'sort_state', 'filter']];

/** The sheet: Filter · Sort · Display. `changed` redraws the list behind it as each option is touched. */
export function downloadsOptionsSheet(tasks: Task[], changed: () => void, tab: 'filter' | 'sort' | 'display' = 'filter'): void {
  const sh = openSheet(t('dlOptions'), t('close'));
  const tabs = h('div', { class: 'segmented lib-sheet-tabs' }); const panel = h('div', { class: 'lib-sheet-panel' });
  const draw = (which: typeof tab) => {
    tabs.replaceChildren(...(['filter', 'sort', 'display'] as const).map((id) => h('button', { type: 'button', 'aria-pressed': String(id === which), onclick: () => draw(id) }, t(id === 'filter' ? 'filters' : id === 'sort' ? 'sortBy' : 'displayMode'))));
    panel.replaceChildren();
    const row = (label: string, on: boolean, click: () => void, ic?: string, trail?: string) => h('button', { type: 'button', class: 'lib-opt' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { click(); draw(which); changed(); } }, ic ? icon(ic) : h('span', { class: 'lib-opt-check' }, on ? icon('check') : null), h('span', { class: 'grow' }, label), trail ? h('small', null, trail) : null);
    const toggleIn = (key: 'states' | 'kinds' | 'cats' | 'sizes', id: string) => { const p = dlPrefs(); const cur = new Set(p[key]); if (cur.has(id)) cur.delete(id); else cur.add(id); setDl({ [key]: [...cur] }); };
    const count = (f: (x: Task) => boolean) => String(tasks.filter(f).length);
    const p = dlPrefs();
    if (which === 'filter') {
      panel.append(h('h4', null, t('dlState')));
      for (const [id, label, st] of STATE_GROUPS) if (tasks.some((x) => st.includes(x.state)) || p.states.includes(id)) panel.append(row(t(label as 'stateDone'), p.states.includes(id), () => toggleIn('states', id), undefined, count((x) => st.includes(x.state))));
      const kinds = KINDS.filter(([id]) => tasks.some((x) => kindOf(x) === id) || p.kinds.includes(id));
      if (kinds.length > 1) { panel.append(h('h4', null, t('dlKind'))); for (const [id, label, ic] of kinds) panel.append(row(t(label as 'kindTorrent'), p.kinds.includes(id), () => toggleIn('kinds', id), p.kinds.includes(id) ? 'check' : ic, count((x) => kindOf(x) === id))); }
      const cats = allCategories().filter((c) => tasks.some((x) => catOf(x).id === c.id) || p.cats.includes(c.id));
      if (cats.length > 1) { panel.append(h('h4', null, t('dlCategory'))); for (const c of cats) panel.append(row(categoryName(c), p.cats.includes(c.id), () => toggleIn('cats', c.id), p.cats.includes(c.id) ? 'check' : c.icon, count((x) => catOf(x).id === c.id))); }
      panel.append(h('h4', null, t('dlSize'))); for (const [id, label, ok] of SIZES) panel.append(row(t(label as 'sizeSmall'), p.sizes.includes(id), () => toggleIn('sizes', id), undefined, count((x) => ok(x.total || 0))));
      if (activeFilters(p)) panel.append(h('button', { type: 'button', class: 'btn tonal small', onclick: () => { setDl({ states: [], kinds: [], cats: [], sizes: [] }); draw(which); changed(); } }, icon('close'), t('clearFilters')));
    } else if (which === 'sort') {
      const cur = getSettings().sort as DlSort;
      for (const [id, label, ic] of SORTS) panel.append(row(t(label as 'sort_added'), cur === id, () => { if (cur === id) setDl({ desc: !p.desc }); else { updateSettings({ sort: id as 'added' }); setDl({ desc: id !== 'name' && id !== 'eta' && id !== 'queue' }); } }, cur === id ? 'sort' : ic, cur === id ? (p.desc ? t('sortDescending') : t('sortAscending')) : undefined));
      panel.append(row(t('dlActiveFirst'), p.activeFirst, () => setDl({ activeFirst: !p.activeFirst })));
      panel.append(h('p', { class: 'hint' }, t('sortDirHint')));
    } else {
      panel.append(h('h4', null, t('displayMode')));
      for (const [id, label] of [['comfortable', t('lookComfortable')], ['compact', t('lookCompact')], ['minimal', t('dlLookMinimal')]] as [DlLook, string][]) panel.append(row(label, p.look === id, () => setDl({ look: id })));
      panel.append(h('h4', null, t('dlGroupBy')));
      for (const [id, label] of [['none', t('dlGroupNone')], ['state', t('dlState')], ['category', t('dlCategory')], ['day', t('dlGroupDay')], ['show', t('dlGroupShow')]] as [DlGroup, string][]) panel.append(row(label, p.group === id, () => setDl({ group: id })));
      panel.append(h('h4', null, t('dlShow')));
      for (const [k, label] of [['speed', t('dlShowSpeed')], ['eta', t('dlShowEta')], ['size', t('dlShowSize')], ['peers', t('dlShowPeers')]] as [keyof DlPrefs['show'], string][]) panel.append(row(label, p.show[k], () => setDl({ show: { ...p.show, [k]: !p.show[k] } })));
    }
  };
  sh.body.append(tabs, panel); draw(tab);
}
