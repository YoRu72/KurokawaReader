// The manga in «Free up space» (views/space.ts): a work with its chapters on the device, drawn as the shows are. What is
// there, read, opened and taken away is the downloads menu's own word (views/stagesManga.ts).
import { h, icon, iconButton } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { navigate } from '../router';
import type { StageItem } from '../downloads/stageItems';
import { bareWork } from '../manga/coverOf';
import { heldWorks, staying, type HeldWork } from '../manga/freeable';
import { jobsOf, takeOut } from '../manga/jobs';
import { libraryEntry } from '../manga/library';
import { showCover } from './manga/coverView';
import { mangaSource } from './stagesManga';

export const nChapters = (n: number): string => (n === 1 ? t('stgCh1') : t('stgChN', { n: localDigits(n) }));
export interface SpaceManga {
  works(): HeldWork[];
  /** What was read and may go in one sweep; and how many read chapters stay by it. */
  sweep(works: readonly HeldWork[]): { go: StageItem[]; stay: number };
  /** Its title stays in the library when its chapters go. */
  inLibrary(x: StageItem): boolean;
  takeOut(xs: readonly StageItem[]): { back(): void; commit(): Promise<void> };
  row(w: HeldWork, max: number, o: { open: boolean; toggle(): void; remove(xs: StageItem[]): void }): HTMLElement;
  /** Looked at again: what a sweep leaves. */
  look(): Promise<void>; on(f: () => void): () => void;
}
/** Null where chapters cannot be kept (a browser, an app too old for it). */
export async function spaceManga(): Promise<SpaceManga | null> {
  const src = mangaSource(); if (!(await src.start())) return null; let left = new Set<string>();
  const works = (): HeldWork[] => heldWorks(src.items());
  // (A chapter that is just being downloaded speaks many times a second: only what is on this page counts.)
  const sign = (): string => works().map((w) => `${w.title} ${w.items.map((x) => x.id + (x.seen ? '+' : '')).join()}`).join('\n');
  const look = async (): Promise<void> => {
    const got = await Promise.all(works().filter((w) => w.read.length).map(async (w) => { const work = libraryEntry(w.key)?.work ?? bareWork(w.key, w.title, {}), ids = new Set(w.read.map((x) => x.id)); return staying(work, jobsOf(work).filter((j) => ids.has(j.id))).catch(() => []); })); left = new Set(got.flat());
  };
  const chapter = (x: StageItem, remove: (xs: StageItem[]) => void): HTMLElement => h('li', { class: 'spc-ep' },
    h('button', { type: 'button', class: 'spc-ep-go', onclick: () => src.open(x) }, h('span', { class: 'spc-ep-t', dir: 'auto' }, x.name), h('small', null, formatBytes(x.bytes), x.seen ? h('span', { class: 'spc-w' }, icon('check'), t('spcRead')) : null)),
    iconButton('trash', `${t('remove')} — ${x.name}`, () => remove([x])));
  await look();
  return {
    works, look, on: (f) => { let was = sign(); return src.on(() => { const now = sign(); if (now !== was) { was = now; f(); } }); }, takeOut: (xs) => takeOut(xs.map((x) => x.id)), inLibrary: (x) => !!libraryEntry(x.group),
    sweep: (l) => { const read = l.flatMap((w) => w.read), go = read.filter((x) => !left.has(x.id)); return { go, stay: read.length - go.length }; },
    row(w, max, o) {
      const id = `spc-m-${w.key.replace(/[^\w]/g, '_')}`; const cover = h('span', { class: 'spc-cover none', 'aria-hidden': 'true' }, icon('books'));
      return h('li', { class: 'spc-show' + (o.open ? ' open' : ''), 'data-show': `manga:${w.key}` },
        h('button', { type: 'button', class: 'spc-main', 'aria-expanded': String(o.open), 'aria-controls': id, onclick: o.toggle },
          showCover(cover, libraryEntry(w.key)?.work ?? bareWork(w.key, w.title, {})),
          h('span', { class: 'spc-text' }, h('b', { dir: 'auto' }, w.title), h('small', null, [nChapters(w.items.length), w.read.length ? t('spcReadN', { n: localDigits(w.read.length) }) : ''].filter(Boolean).join(' · ')),
            h('span', { class: 'spc-bar', 'aria-hidden': 'true' }, h('i', { style: { inlineSize: `${Math.max(2, (w.bytes / max) * 100).toFixed(1)}%` } }, h('i', { style: { inlineSize: `${((w.readBytes / Math.max(1, w.bytes)) * 100).toFixed(1)}%` } })))),
          h('span', { class: 'spc-size' }, formatBytes(w.bytes)), h('span', { class: 'spc-chev' }, icon('chevronDown'))),
        o.open ? h('div', { class: 'spc-in', id }, h('div', { class: 'spc-acts' },
          w.read.length ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => o.remove(w.read) }, icon('trash'), t('spcRemoveRead', { size: formatBytes(w.readBytes) })) : null,
          h('button', { type: 'button', class: 'btn text small', onclick: () => navigate(`/manga/work/${encodeURIComponent(w.key)}`) }, t('mrToWork'))), h('ul', { class: 'spc-eps', role: 'list' }, ...w.items.map((x) => chapter(x, o.remove)))) : null);
    },
  };
}
