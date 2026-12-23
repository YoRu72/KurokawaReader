// The Files tabs (pure; the row is views/filesTabs.ts): up to six places side by side. One place is no tab: the row only
// appears with the second. A closed one can be brought back where it was.
export interface Tab { id: number; /** A folder's path, or `c:home`. */ at: string }
export interface Tabs { list: Tab[]; on: number; next: number }
export const MOST_TABS = 6;
export const noTabs = (at: string): Tabs => ({ list: [{ id: 1, at }], on: 1, next: 2 });
export const curTab = (s: Tabs): Tab | undefined => s.list.find((x) => x.id === s.on);
/** The place the page went to belongs to the tab in front. */
export const moveTab = (s: Tabs, at: string): Tabs => (!at || curTab(s)?.at === at ? s : { ...s, list: s.list.map((x) => (x.id === s.on ? { ...x, at } : x)) });
/** A new tab after the one in front (`front`: gone to at once); null when there are six. */
export function openTab(s: Tabs, at: string, front = true): Tabs | null { if (s.list.length >= MOST_TABS) return null; const i = s.list.findIndex((x) => x.id === s.on); const list = [...s.list]; list.splice(i + 1, 0, { id: s.next, at }); return { list, on: front ? s.next : s.on, next: s.next + 1 }; }
/** Closed: the one after it comes to the front, else the one before. The last one is never closed. */
export function closeTab(s: Tabs, id: number): Tabs { const i = s.list.findIndex((x) => x.id === id); if (i < 0 || s.list.length < 2) return s; const list = s.list.filter((x) => x.id !== id); return { ...s, list, on: s.on === id ? (list[i] ?? list[i - 1]).id : s.on }; }
export function backTab(s: Tabs, tab: Tab, i: number): Tabs { if (s.list.some((x) => x.id === tab.id) || s.list.length >= MOST_TABS) return s; const list = [...s.list]; list.splice(Math.min(i, list.length), 0, tab); return { ...s, list, on: tab.id }; }
export const stepTab = (s: Tabs, d: 1 | -1): Tabs => { const i = s.list.findIndex((x) => x.id === s.on); return { ...s, on: s.list[(i + d + s.list.length) % s.list.length].id }; };
/** What was kept, made safe; null when it holds no more than one place. */
export function readTabs(raw: string | null): Tabs | null {
  try { const v = JSON.parse(raw ?? 'null') as Partial<Tabs> | null; const list = (Array.isArray(v?.list) ? v!.list : []).filter((x) => x && typeof x.id === 'number' && typeof x.at === 'string' && x.at).slice(0, MOST_TABS); if (list.length < 2 || new Set(list.map((x) => x.id)).size !== list.length) return null; return { list, on: list.some((x) => x.id === v!.on) ? v!.on! : list[0].id, next: Math.max(...list.map((x) => x.id)) + 1 }; } catch { return null; }
}
