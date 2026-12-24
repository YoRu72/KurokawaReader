// The manga in «Free up space» (views/space.ts): a work with its chapters on the device, drawn as the shows are. What is
// there, read, opened and taken away is the downloads menu's own word (views/stagesManga.ts).
import { h, icon, iconButton } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { navigate } from '../router';
import type { StageItem } from '../downloads/stageItems';
import { bareWork } from '../manga/coverOf';
import { sourcesNow } from '../manga/chapterFeed';
import { bytesOf, heldWorks, staying, type HeldWork } from '../manga/freeable';
import { jobsOf, mangaJobs, onJobs, takeOut } from '../manga/jobs';
import { libraryEntry } from '../manga/library';
import { onPolicyChange } from '../manga/policy';
import { onRated } from '../manga/rating';
import { showCover } from './manga/coverView';
import { mangaSource } from './stagesManga';

export const nChapters = (n: number): string => (n === 1 ? t('stgCh1') : t('stgChN', { n: localDigits(n) }));
const STEP = 100;
export interface SpaceManga {
  works(): HeldWork[];
  /** What was read and may go in one sweep; and how many read chapters stay by it. (One not looked at yet is in neither.) */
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
  const src = mangaSource(); if (!(await src.start())) return null; /** Of each read chapter that was looked at, whether a sweep leaves it. */ let left = new Map<string, boolean>(), turn = 0; const subs = new Set<() => void>(), shown = new Map<string, number>();
  const works = (): HeldWork[] => heldWorks(src.items());
  const sign = (): string => works().map((w) => `${w.title} ${w.items.map((x) => x.id + (x.seen ? '+' : '')).join()}`).join('\n');
  // (A chapter that is just being downloaded speaks many times a second, and the whole list takes a while to look through:
  //  only what is on the device counts here.)
  const ready = (): string => mangaJobs().reduce((s, j) => (j.stage === 'ready' ? `${s}${j.id}\n` : s), '');
  const look = async (): Promise<void> => {
    const mine = ++turn, sources = sourcesNow(); const got = await Promise.all(works().filter((w) => w.read.length).map(async (w) => { const work = libraryEntry(w.key)?.work ?? bareWork(w.key, w.title, {}), ids = new Set(w.read.map((x) => x.id)); const stay = new Set(await staying(work, jobsOf(work).filter((j) => ids.has(j.id)), sources).catch(() => [...ids])); return [...ids].map((x) => [x, stay.has(x)] as const); }));
    if (mine === turn) { left = new Map(got.flat()); for (const f of [...subs]) f(); }
  };
  const sweep = (l: readonly HeldWork[]): { go: StageItem[]; stay: number } => { const read = l.flatMap((w) => w.read); return { go: read.filter((x) => left.get(x.id) === false), stay: read.filter((x) => left.get(x.id)).length }; };
  const chapter = (x: StageItem, remove: (xs: StageItem[]) => void): HTMLElement => h('li', { class: 'spc-ep' },
    h('button', { type: 'button', class: 'spc-ep-go', onclick: () => src.open(x) }, h('span', { class: 'spc-ep-t', dir: 'auto' }, x.name), h('small', null, formatBytes(x.bytes), x.seen ? h('span', { class: 'spc-w' }, icon('check'), t('spcRead')) : null)),
    iconButton('trash', `${t('remove')} — ${x.name}`, () => remove([x])));
  /** A work's chapters, a hundred at a time. */
  const chapters = (w: HeldWork, remove: (xs: StageItem[]) => void): HTMLElement[] => {
    const ul = h('ul', { class: 'spc-eps', role: 'list' }), more = h('button', { type: 'button', class: 'btn text spc-more', onclick: () => { const n = shown.get(w.key) ?? STEP; shown.set(w.key, n + STEP); add(n); (ul.children[n]?.querySelector('button') as HTMLElement | null)?.focus({ preventScroll: true }); } });
    const add = (from: number): void => { const to = shown.get(w.key) ?? STEP, rest = w.items.length - to; ul.append(...w.items.slice(from, to).map((x) => chapter(x, remove))); more.hidden = rest <= 0; more.textContent = rest > 0 ? t('mlMoreOf', { n: localDigits(Math.min(rest, STEP)) }) : ''; };
    add(0); return [ul, more];
  };
  // (Which chapters stay is known at once as a rule; an engine that only starts now does not hold up the page.)
  await Promise.race([look(), new Promise((r) => setTimeout(r, 1500))]);
  return {
    works, look, sweep, takeOut: (xs) => takeOut(xs.map((x) => x.id), true), inLibrary: (x) => !!libraryEntry(x.group),
    on(f) {
      let was = sign(), had = ready(); const full = (): void => { had = ready(); const now = sign(); if (now !== was) { was = now; f(); void look(); } }; subs.add(f);
      const offs = [onJobs(() => { if (ready() !== had) full(); }), onRated(full), onPolicyChange(full)]; window.addEventListener('kt-manga-lib', full); return () => { subs.delete(f); for (const x of offs) x(); window.removeEventListener('kt-manga-lib', full); };
    },
    row(w, max, o) {
      const id = `spc-m-${w.key.replace(/[^\w]/g, '_')}`; const cover = h('span', { class: 'spc-cover none', 'aria-hidden': 'true' }, icon('books')); const { go } = sweep([w]);
      return h('li', { class: 'spc-show' + (o.open ? ' open' : ''), 'data-show': `manga:${w.key}` },
        h('button', { type: 'button', class: 'spc-main', 'aria-expanded': String(o.open), 'aria-controls': id, onclick: o.toggle },
          showCover(cover, libraryEntry(w.key)?.work ?? bareWork(w.key, w.title, {})),
          h('span', { class: 'spc-text' }, h('b', { dir: 'auto' }, w.title), h('small', null, [nChapters(w.items.length), w.read.length ? t('spcReadN', { n: localDigits(w.read.length) }) : ''].filter(Boolean).join(' · ')),
            h('span', { class: 'spc-bar', 'aria-hidden': 'true' }, h('i', { style: { inlineSize: `${Math.max(2, (w.bytes / Math.max(1, max)) * 100).toFixed(1)}%` } }, h('i', { style: { inlineSize: `${((w.readBytes / Math.max(1, w.bytes)) * 100).toFixed(1)}%` } })))),
          h('span', { class: 'spc-size' }, formatBytes(w.bytes)), h('span', { class: 'spc-chev' }, icon('chevronDown'))),
        o.open ? h('div', { class: 'spc-in', id }, h('div', { class: 'spc-acts' },
          go.length ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => o.remove(go) }, icon('trash'), t('spcRemoveRead', { size: formatBytes(bytesOf(go)) })) : null,
          h('button', { type: 'button', class: 'btn text small', onclick: () => navigate(`/manga/work/${encodeURIComponent(w.key)}`) }, t('mrToWork'))), ...chapters(w, o.remove)) : null);
    },
  };
}
