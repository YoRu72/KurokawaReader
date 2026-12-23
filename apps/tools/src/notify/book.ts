// What was told and what is still to be told, on this device only: at most a hundred records and thirty days. A notice is
// written here before it is shown, so a closed app loses none, and one swiped away is still found behind the bell. A link
// from outside names a record; what it does is read here, never from the link.
import type { Note } from './rules';

/** `due`: not shown yet (`until`: not before then). `shown`: shown, not looked at. `sys`: it stands among the system's
 *  notifications. */
export interface Rec { id: string; p: string; n: Note; st: 'due' | 'shown' | 'seen'; at: number; until?: number; /** Put off by hand. */ later?: 1; /** One of its buttons was pressed. */ did?: 1; /** Found by the phone while the app was closed. */ look?: 1; /** What was told of it before, and seen: never told again. */ was?: string[]; sys?: 1; /** Cleared from the list by hand: kept only so that it is not told again. */ x?: 1 }
export const KEY = 'kt.tmp.notes'; const RECS = 100, DAYS = 30, ITEMS = 60, WHOLE = 20;
export interface Kept { get(): string | null; set(v: string): void }
const ls: Kept = { get: () => localStorage.getItem(KEY), set: (v) => localStorage.setItem(KEY, v) };

export class Book {
  private subs = new Set<() => void>();
  constructor(private kept: Kept = ls, private now: () => number = () => Date.now()) {}
  all(): Rec[] { try { const j = JSON.parse(this.kept.get() ?? '[]') as Rec[]; return Array.isArray(j) ? j.filter((r) => r && typeof r.id === 'string' && typeof r.n?.title === 'string') : []; } catch { return []; } }
  of(p: string): Rec[] { return this.all().filter((r) => r.p === p); }
  get(id: string): Rec | undefined { return this.all().find((r) => r.id === id); }
  /** The newest first; what goes over the edge is what was seen longest ago. */
  save(list: Rec[]): void {
    const old = this.now() - DAYS * 864e5; let l = list.filter((r) => r.at > old).sort((a, b) => b.at - a.at); if (l.length > RECS) { const extra = new Set([...l].reverse().sort((a, b) => Number(b.st === 'seen') - Number(a.st === 'seen')).slice(0, l.length - RECS)); l = l.filter((r) => !extra.has(r)); }
    const slim = (r: Rec): Rec => (r.n.items && (r.n.items.length > WHOLE || r.st === 'seen') ? { ...r, n: { ...r.n, count: Math.max(r.n.count ?? 0, r.n.items.length), items: r.n.items.slice(-ITEMS).map((i, k, a) => (k >= a.length - WHOLE ? i : { k: i.k, n: i.n, s: i.s })) } } : r);
    try { this.kept.set(JSON.stringify(l.map(slim))); } catch { try { this.kept.set(JSON.stringify(l.slice(0, 20).map(slim))); } catch { /* full: told all the same */ } }
    for (const f of this.subs) { try { f(); } catch { /* one listener */ } }
  }
  put(...recs: Rec[]): void { const by = new Map(recs.map((r) => [r.id, r])); this.save([...recs, ...this.all().filter((r) => !by.has(r.id))]); }
  drop(f: (r: Rec) => boolean): Rec[] { const all = this.all(), out = all.filter(f); if (out.length) this.save(all.filter((r) => !f(r))); return out; }
  on(f: () => void): () => void { this.subs.add(f); return () => { this.subs.delete(f); }; }
}
