// The Files pages that are no folder — Home, the storage, the search, the long lists (largest, old, screenshots,
// leftovers, installers, duplicates) —, each a lazy module of its own. A page either fills the pane (`list: false`) or
// stands over the pane's own list, which it fills: its rows, the choosing of them and their menus are the folder's.
// (Their styles come with them, as text put in the page once: CSS imported from a lazy module would land in app.css.)
import css from '../styles/filespages.css' with { type: 'text' };
import { h, icon } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import type { Entry } from './files';
import type { Conn } from './filesRemote';
import type { KindSize, Part, ShareKind } from './filesShares';
import { askIndex } from './filesIndex';

export interface PageRoot { kind: string; path: string; name: string; readable: boolean; free?: number; total?: number }
export interface Mark { name: string; path: string }
/** The phone's plugin as far as the pages ask it (views/files.ts has the whole of it); null on a computer. */
export interface PagePlug {
  filesCollection(o: { kind: string; limit?: number }): Promise<{ entries: Entry[] }>;
  filesSearch(o: { id?: string; path: string; q: string; hidden?: boolean; limit?: number }): Promise<{ entries: Entry[] }>;
  /** Without the index: the folders walked for the storage page's figures. */ filesAnalyze(o: { path: string }): Promise<Report>;
  /** The doubles, compared by what is in them. */ filesDuplicates(o: { path: string }): Promise<{ duplicates: { size: number; files: Entry[] }[] }>; filesAnalyzeStop(): Promise<void>;
  addListener(ev: string, fn: (d: { id: string; status: string; files?: number; ofFiles?: number; name?: string }) => void): Promise<{ remove(): void }>;
  filesTrashList(): Promise<{ items: { size: number }[] }>;
}
/** What takes the room under a folder: the index's `summary` and the phone's own walk say it in the same words. */
export interface Report {
  known?: boolean; sure?: boolean; total: number; files: number; kinds: KindSize[]; folders: { path: string; size: number; count: number }[]; largest: Entry[]; old: Entry[]; oldSize?: number; oldCount?: number;
  screenshots: Entry[]; screenshotsSize: number; screenshotsCount: number; temp: Entry[]; tempSize: number; tempCount: number; apks: Entry[]; apksSize?: number; apksCount?: number; same?: { size: number; files: Entry[] }[];
}
/** What a page may reach of the pane it is shown in. */
export interface PageHost {
  root: HTMLElement; plug(): PagePlug | null;
  list(path: string): Promise<{ exists: boolean; entries: Entry[] }>; stat(path: string): Promise<{ exists: boolean; dir?: boolean; size?: number; mtime?: number } | null>; hash: ((path: string) => Promise<string>) | null;
  roots(): PageRoot[]; remotes(): Conn[]; /** Whether the phone let the app see all files. */ access(): boolean; askAccess(): void; /** The storages asked for again, then the page. */ again(): void;
  open(e: Entry): void; menu(e: Entry, ev?: Event): void; /** To a folder — the item `find` in it brought into view. */ go(path: string, find?: string): void; page(kind: string, scope?: string): void;
  canNet(): boolean; addNet(): void; netMenu(c: Conn): void; canApps(): boolean; trash(): void; settings(): void;
  bookmarks(): Mark[]; saveBookmarks(b: Mark[]): void;
  /** The list filled: `fresh` for another question (from the top), else what is in sight stays. */ rows(list: Entry[], fresh?: boolean): void; shown(): Entry[]; redraw(): void;
  picked(): Set<string>; select(paths: string[]): void; del(paths: string[]): void; thumb(el: HTMLElement, e: Entry): void;
  jobRow(id: string, label: string, cancel: () => void): HTMLElement;
  /** A computer's «Everywhere» — where its folders are chosen and looked over —; null on a phone. */ everywhere: (() => void) | null;
}
export interface Page {
  el: HTMLElement; /** Over the pane's list, which it fills; else the whole pane is its own. */ list: boolean;
  /** Stands in the phone's bar in the title's place (the search field); at the page's top on a computer. */ bar?: HTMLElement;
  load(): Promise<Entry[]>;
  name?(e: Entry): HTMLElement; meta?(e: Entry): string | undefined; /** A line over the row, where another part of the list begins. */ section?(e: Entry, before?: Entry): HTMLElement | null; empty?(): HTMLElement;
  /** Back asked first of the page itself (a folder of the map to go up from). */ back?(): boolean;
  /** Its own lines of the ⋮ menu. */ menu?(): { ic: string; label: string; run: () => void }[];
  /** What to say before `paths` are deleted (every copy of a file chosen). */ warn?(paths: string[]): string;
  /** At the row's end in a phone's compact list, in the date's place. */ end?(e: Entry): string;
  dispose?(): void;
}

const styled = () => { if (!document.getElementById('filespages-css')) document.head.append(h('style', { id: 'filespages-css' }, css as string)); };
export async function makePage(kind: string, scope: string, stamp: string, host: PageHost): Promise<Page> {
  styled();
  switch (kind) {
    case 'home': return (await import('./filesHome')).homePage(host);
    case 'storage': return (await import('./filesStorage')).storagePage(scope, host);
    case 'find': return (await import('./filesFind')).findPage(scope, stamp, host);
    case 'dups': return (await import('./filesTwins')).twinsPage(scope, host);
    default: return (await import('./filesHeavy')).heavyPage(kind, scope, host);
  }
}
export { styled as pageStyles };

/** Each kind of file: its icon and word (the colour is its place in styles/filespages.css). */
export const KIND: Record<ShareKind, [icon: string, label: string]> = {
  image: ['images', 'filesKindImages'], video: ['film', 'filesKindVideo'], audio: ['music', 'filesKindMusic'], doc: ['file', 'filesKindDocs'], archive: ['archive', 'filesKindArchives'], apk: ['apps', 'filesInstallers'],
  other: ['file', 'filesKindOther'], system: ['storage', 'fpSystem'], used: ['storage', 'fpUsedWord'],
};
export const kindWord = (k: ShareKind): string => t(KIND[k][1] as 'filesKindOther');
/** A storage as one bar: a piece for each kind, the free room its bare track. Said in words for a screen reader. */
export function splitBar(parts: Part[], cls = ''): HTMLElement {
  return h('span', { class: `fx-split ${cls}`, role: 'img', 'aria-label': parts.map((p) => `${kindWord(p.kind)} ${formatBytes(p.size)}`).join(', ') },
    ...parts.filter((p) => p.share > 0.002).map((p) => h('i', { class: `k-${p.kind}`, style: { width: `${(p.share * 100).toFixed(2)}%` }, title: `${kindWord(p.kind)} · ${formatBytes(p.size)}` })));
}
const YEAR = 365 * 86_400_000;
/** What takes the room under `path`, from the index; null when there is none to ask or it does not know the place. */
export async function summary(path: string, o: { rows?: number; folders?: number; same?: number; sameMin?: number } = {}): Promise<Report | null> {
  const r = await askIndex<Report>('summary', { path, oldBefore: Date.now() - YEAR, oldMin: 5 << 20, rows: 0, folders: 0, same: 0, ...o }); return r && r.known !== false && Array.isArray(r.kinds) ? r : null;
}
/** The phone's own walk (minutes on a full one), kept for the lists opened after it; each walk made anew takes its place. */
const walks = new Map<string, { at: number; r: Report }>(); const KEPT = 10 * 60_000;
export const keepWalk = (path: string, r: Report): void => { for (const [k, w] of walks) if (Date.now() - w.at >= KEPT) walks.delete(k); walks.set(path, { at: Date.now(), r }); };
export const lastWalk = (path: string): Report | null => { const w = walks.get(path); return w && Date.now() - w.at < KEPT ? w.r : null; };
export const about = (sure: boolean, text: string): string => (sure ? text : `≈ ${text}`);
/** Where a file is, as a person says it: its storage's name at its top, else the folders under it. */
export function whereIs(path: string, roots: PageRoot[]): string {
  const dir = path.replace(/\/[^/]*$/, '') || '/'; const r = roots.filter((x) => dir === x.path || dir.startsWith(`${x.path.replace(/\/+$/, '')}/`)).sort((a, b) => a.path.length - b.path.length)[0];
  if (!r) return dir; const rest = dir.slice(r.path.replace(/\/+$/, '').length).replace(/^\/+/, ''); return rest || r.name;
}
/** The storage that holds `path`; the first of them when none does. */
export const storageOf = (path: string, roots: PageRoot[]): PageRoot | undefined => roots.filter((x) => path === x.path || path.startsWith(`${x.path.replace(/\/+$/, '')}/`)).sort((a, b) => a.path.length - b.path.length)[0];
/** The device's storages themselves: not the folders inside them, nor the places of the network. */
export const storages = (roots: PageRoot[]): PageRoot[] => roots.filter((r) => !/^(remote|saf|root)$/.test(r.kind) && !r.path.includes('://') && !roots.some((o) => o !== r && o.path !== r.path && !/^(remote|saf|root)$/.test(o.kind) && r.path.startsWith(`${o.path.replace(/\/+$/, '')}/`)));
/** Something to say in the list's place: a picture, a line, what can be done about it. */
export function sayBox(ic: string, title: string, sub = '', ...acts: (HTMLElement | null)[]): HTMLElement {
  return h('div', { class: 'fx-say', role: 'status' }, h('span', { class: 'fx-say-ic' }, icon(ic)), h('b', null, title), sub ? h('p', null, sub) : null, acts.some(Boolean) ? h('div', { class: 'fx-say-acts' }, ...acts) : null);
}
export const act = (ic: string, label: string, run: () => void, cls = 'tonal'): HTMLElement => h('button', { type: 'button', class: `btn ${cls}`, onclick: run }, icon(ic), h('span', null, label));
export const nDigits = (n: number): string => localDigits(n.toLocaleString('en-US'));
