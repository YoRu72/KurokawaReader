// Undo in Files (loaded with the first change that can be taken back): what went to the recycle bin comes back where it
// was, a new name turns into the old one, what was moved goes back to its folders, a folder just made is removed while it
// is still empty. A copy is nothing to take back, and what was replaced cannot be: neither is offered.
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { moveBack } from './filesGather';

export interface UndoHost {
  /** The recycle bin; null where the system's own is used (it gives nothing back to a program). */
  bin: { list(): Promise<{ slot: string; from: string; at: number }[]>; restore(slot: string): Promise<unknown>; put(paths: string[]): Promise<unknown> } | null;
  rename(path: string, name: string): Promise<string>; mkdir(path: string): Promise<void>; /** A folder's names. */ names(dir: string): Promise<string[] | null>;
  /** A job of the engine's, told when it has ended; throws what went wrong. */ job(op: 'move' | 'delete', paths: string[], dest?: string): Promise<void>;
  reload(): void;
}
const base = (p: string): string => p.replace(/\/+$/, '').split('/').pop() ?? p;
const offer = (label: string, undo: () => Promise<unknown>, redo: () => Promise<unknown>, host: UndoHost): void => { const then = (f: () => Promise<unknown>) => async () => { try { await f(); } finally { host.reload(); } }; offerUndo(label, then(undo), then(redo), { scope: '/files' }); };

export function binned(paths: string[], host: UndoHost): void {
  const bin = host.bin; if (!bin || !paths.length) return;
  offer(t('filesMovedToTrash', { n: localDigits(paths.length) }), async () => {
    const items = (await bin.list()).sort((a, b) => b.at - a.at); let lost = 0;
    // (The folder first, then what was in it: a path binned twice comes back from its last time.)
    for (const p of [...paths].sort((a, b) => a.length - b.length)) { const it = items.find((x) => x.from === p); if (!it) { lost++; continue; } items.splice(items.indexOf(it), 1); await bin.restore(it.slot); }
    if (lost) throw new Error(t('fpNoBin', { n: localDigits(lost) }));
  }, () => bin.put(paths), host);
}
export function renamed(from: string, to: string, host: UndoHost): void {
  let at = to; offer(t('fpRenamed', { name: `⁨${base(to)}⁩` }), async () => { at = await host.rename(to, base(from)); }, async () => { await host.rename(at, base(to)); }, host);
}
/** `asked`: the names a question was asked about — what stands there now may not be what was moved. */
export function moved(paths: string[], dest: string, remaining: string[], asked: Set<string>, host: UndoHost): boolean {
  const back = moveBack(paths, dest, remaining, asked); if (!back.length) return false; const n = back.reduce((x, b) => x + b.paths.length, 0);
  offer(t('fpMoved', { n: localDigits(n) }), async () => { for (const b of back) await host.job('move', b.paths, b.dir); },
    async () => { await host.job('move', back.flatMap((b) => b.paths.map((p) => `${b.dir === '/' ? '' : b.dir}/${base(p)}`)), dest); }, host); return true;
}
export function made(path: string, host: UndoHost): void {
  offer(t('fpMade', { name: `⁨${base(path)}⁩` }), async () => { const l = await host.names(path); if (l?.length) throw new Error(t('fpNotEmpty')); if (l) await host.job('delete', [path]); }, () => host.mkdir(path), host);
}
