// The tabs of Files: up to six places kept side by side (their rules: views/filesTabsStore.ts). The row stands there only
// from the second tab on; what is open is kept for the next start, and a tab closed by mistake comes back with Undo.
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { backTab, closeTab, curTab, moveTab, noTabs, openTab, readTabs, stepTab, MOST_TABS, type Tab, type Tabs } from './filesTabsStore';
import { pageStyles } from './filesPages';

export interface TabsHost { at(): string; go(place: string): void; /** A place's name and icon. */ name(place: string): string; icon(place: string): string; /** What the new tab of «+» shows. */ fresh(): string }
export interface TabsRow { el: HTMLElement; /** The page is at another place: the tab in front goes with it. */ sync(): void; open(place: string, front?: boolean): void; close(id?: number): void; step(d: 1 | -1): void; reopen(): void; places(): string[] }
const LS = 'kt.files.tabs'; let S: Tabs | null = null; let shut: { tab: Tab; i: number }[] = [];
const keep = () => { try { if (S && S.list.length > 1) localStorage.setItem(LS, JSON.stringify(S)); else localStorage.removeItem(LS); } catch { /* none */ } };
export const anyTabs = (): boolean => !!localStorage.getItem(LS);
export function tabsRow(host: TabsHost): TabsRow {
  pageStyles(); const el = h('div', { class: 'fp-tabs', role: 'tablist', 'aria-label': t('fpTabs'), hidden: true });
  const st = (): Tabs => (S ??= readTabs(localStorage.getItem(LS)) ?? noTabs(host.at()));
  const put = (n: Tabs, go = true) => { const was = curTab(st())?.at; const other = n.on !== st().on; S = n; keep(); draw(); const at = curTab(n)?.at; if (go && other && at && at !== was) host.go(at); };
  const draw = () => {
    const s = st(); el.hidden = s.list.length < 2; if (el.hidden) { el.replaceChildren(); return; }
    el.replaceChildren(...s.list.map((x) => { const on = x.id === s.on; const name = host.name(x.at); return h('div', { class: 'fp-tab' + (on ? ' on' : '') }, h('button', { type: 'button', role: 'tab', class: 'fp-tab-go', 'aria-selected': String(on), title: name, onclick: () => put({ ...st(), on: x.id }), onauxclick: (ev: Event) => { if ((ev as MouseEvent).button === 1) { ev.preventDefault(); close(x.id); } } }, icon(host.icon(x.at)), h('bdi', null, name)), iconButton('close', t('fpTabClose'), () => close(x.id))); }),
      ...(s.list.length < MOST_TABS ? [iconButton('plus', t('fpNewTab'), () => open(host.fresh()))] : []));
    requestAnimationFrame(() => el.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
  const open = (place: string, front = true) => { const n = openTab(st(), place, front); if (!n) { toast(t('fpTabsFull', { n: localDigits(MOST_TABS) })); return; } put(n); if (!front) toast(t('fpTabOpened')); };
  const close = (id = st().on) => {
    const s = st(); const i = s.list.findIndex((x) => x.id === id); if (i < 0 || s.list.length < 2) return; const tab = s.list[i]; shut = [...shut, { tab, i }].slice(-10); put(closeTab(s, id));
    offerUndo(t('fpTabClosed', { name: `⁨${host.name(tab.at)}⁩` }), () => { shut = shut.filter((x) => x.tab.id !== tab.id); put(backTab(st(), tab, i)); }, undefined, { scope: '/files' });
  };
  return { el, open, close, step: (d) => put(stepTab(st(), d)), reopen: () => { const x = shut.pop(); if (x) put(backTab(st(), x.tab, x.i)); },
    sync: () => { S = moveTab(st(), host.at()); keep(); draw(); }, places: () => st().list.filter((x) => x.id !== st().on).map((x) => x.at) };
}
