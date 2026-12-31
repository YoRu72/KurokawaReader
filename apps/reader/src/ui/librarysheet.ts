// The library's sheet, as Mihon has it: Filter, Sort and Display in one place. Loaded when it is first opened.
import { h, icon, openSheet, toast, type IconName } from './dom';
import { t, countBooks, localDigits } from '../i18n';
import { tagLabel } from './tags';
import { getSettings, updateSettings } from '../settings';
import { FORMAT_GROUPS, groupOf } from './scangroups';
import type { Book } from '../db';

/** What the sheet reads of the library behind it, and changes in it. */
export interface LibraryNow {
  books(): Book[]; langs(): string[]; langName(k: string): string; langFilter(): Set<string>; tags(): { name: string }[]; tag(): string | null; setTag(name: string | null): void;
  renderGrid(): void; reread(): void; sorts: [string, string, IconName][]; sort(): [string, boolean]; setSort(id: string, desc: boolean, label: string): void;
}

export function librarySheet(tab: 'filter' | 'sort' | 'display', o: LibraryNow): void {
  const sh = openSheet(t('libraryOptions'), t('close'));
  sh.body.style.fontFamily = 'var(--font-ui)';
  const panel = h('div', { class: 'lib-sheet-panel' });
  const tabs = h('div', { class: 'segmented lib-sheet-tabs' });
  const draw = (which: typeof tab) => {
    tabs.replaceChildren(...(['filter', 'sort', 'display'] as const).map((id) => h('button', { type: 'button', 'aria-pressed': String(id === which), onclick: () => draw(id) }, t(id === 'filter' ? 'filters' : id === 'sort' ? 'sortBy' : 'displayMode'))));
    panel.replaceChildren();
    const row = (label: string, on: boolean, click: () => void, ic?: IconName) => h('button', { type: 'button', class: 'lib-opt' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { click(); draw(which); o.renderGrid(); } }, ic ? icon(ic) : h('span', { class: 'lib-box one' }), h('span', { class: 'grow', dir: 'auto' }, label));
    // (Several can be on at once: a switch for each. The sheet is not drawn anew, so the switch is seen to move.)
    const toggle = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'switch-row' }, h('span', { dir: 'auto' }, label), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); o.renderGrid(); } }));
    if (which === 'filter') {
      const clearBtn = h('button', { type: 'button', class: 'btn tonal small', onclick: () => { updateSettings({ formatFilter: [], statusFilter: [], languageFilter: [] }); o.setTag(null); draw(which); o.renderGrid(); } }, icon('close'), t('clearFilters'));
      const any = () => { const c = getSettings(); clearBtn.hidden = !(c.statusFilter.length || c.formatFilter.length || o.langFilter().size || o.tag()); };
      const several = (title: string, all: [string, string][], now: () => Iterable<string>, save: (v: string[]) => void) => { const on = new Set(now()); panel.append(h('h4', null, title), ...all.map(([id, label]) => toggle(label, on.has(id), (v) => { const n = new Set(now()); if (v) n.add(id); else n.delete(id); save([...n]); any(); }))); };
      several(t('readingStatus'), [['unread', t('statusUnread')], ['reading', t('statusReading')], ['finished', t('statusFinished')]], () => getSettings().statusFilter, (statusFilter) => updateSettings({ statusFilter }));
      const present = new Set(o.books().map((b) => groupOf(b.format)));
      const groups = FORMAT_GROUPS.filter((g) => present.has(g.id)); const lgs = o.langs();
      if (lgs.length) several(t('language'), lgs.map((k) => [k, o.langName(k)]), o.langFilter, (languageFilter) => updateSettings({ languageFilter }));
      if (groups.length > 1) several(t('format'), groups.map((g) => [g.id, g.label]), () => getSettings().formatFilter, (formatFilter) => updateSettings({ formatFilter }));
      const tags = o.tags();
      if (tags.length) { panel.append(h('h4', null, t('tags'))); for (const tg of tags) panel.append(row(tagLabel(tg.name), o.tag() === tg.name, () => o.setTag(o.tag() === tg.name ? null : tg.name))); }
      any(); panel.append(clearBtn);
    } else if (which === 'sort') {
      const [sort, desc] = o.sort();
      for (const [id, label, ic] of o.sorts) panel.append(row(label, sort === id, () => o.setSort(id, sort === id && !desc, label), sort === id ? (desc ? 'chevronUp' : 'chevronDown') : ic));
      panel.append(h('p', { class: 'hint' }, t('sortDirHint')));
    } else {
      const cur = getSettings();
      panel.append(h('h4', null, t('displayMode')));
      for (const [id, label] of [['compact', t('lookCompact')], ['comfortable', t('lookComfortable')], ['cover', t('lookCover')], ['list', t('lookList')]] as [typeof cur.cardLook, string][]) panel.append(row(label, cur.cardLook === id, () => updateSettings({ cardLook: id })));
      panel.append(h('h4', null, t('itemsPerRow')));
      const val = h('b', null, cur.gridColumns ? localDigits(cur.gridColumns) : t('autoFit'));
      const slider = h('input', { type: 'range', min: '0', max: '7', step: '1', value: String(cur.gridColumns), oninput: () => { const n = +slider.value; updateSettings({ gridColumns: n }); val.textContent = n ? localDigits(n) : t('autoFit'); } }) as HTMLInputElement;
      panel.append(h('div', { class: 'lib-slider' }, slider, val));
      panel.append(h('h4', null, t('badges')));
      panel.append(toggle(t('showProgressOnCovers'), cur.showProgress, (v) => updateSettings({ showProgress: v })),
        toggle(t('showDoneOnCovers'), cur.showDone, (v) => updateSettings({ showDone: v })),
        toggle(t('groupSeries'), cur.groupSeries, (v) => updateSettings({ groupSeries: v })));
      const find = h('button', { type: 'button', class: 'btn small tonal find-volumes', onclick: async () => {
        find.disabled = true; const label = find.lastElementChild!;
        const { findSeriesInFiles } = await import('../seriesfind');
        const n = await findSeriesInFiles((done, total) => { label.textContent = `${t('findVolumes')} · ${localDigits(`${done + 1}/${total}`)}`; }, () => find.isConnected);
        find.disabled = false; label.textContent = t('findVolumes');
        o.reread(); toast(n ? t('findVolumesDone', { n: countBooks(n) }) : t('findVolumesNone'));
      } }, icon('search'), h('span', null, t('findVolumes'))) as HTMLButtonElement;
      panel.append(find, h('p', { class: 'hint' }, t('findVolumesHint')));
    }
  };
  sh.body.append(tabs, panel);
  draw(tab);
}
