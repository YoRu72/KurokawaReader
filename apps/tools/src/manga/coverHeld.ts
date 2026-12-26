import type { By } from './coverOf';
import type { Of } from './whose';

export interface Held { src: string; by: By | 'kept' | 'own'; of: Of & { u?: string }; fit?: string; mixed?: boolean; bytes: number; key: string; keys: Set<string>; dull?: boolean }
type Ok = (p: Held) => boolean; const any: Ok = () => true;
export interface HeldDeps { make(b: Blob): string; free(src: string, soon: boolean): void; near(): ReadonlySet<string> }
const MOST = 1000, BYTES = 24 * 1024 * 1024, MET = 10_000;
export class HeldCovers {
  private by = new Map<string, Held>(); private line = new Set<Held>(); private seen = new Set<string>(); bytes = 0;
  constructor(private d: HeldDeps, private most = MOST, private room = BYTES) {}
  get size(): number { return this.line.size; }
  get(keys: readonly string[], ok = any): Held | undefined {
    const at = keys.map((k) => this.by.get(k)), p = at.find((q) => q && ok(q)); if (!p) return undefined; keys.forEach((k, i) => { const q = at[i]; if (!q || !ok(q)) this.tie(k, p, !i); }); this.line.delete(p); this.line.add(p); return p;
  }
  drawn = (keys: readonly string[]): boolean => keys.some((k) => this.seen.has(k));
  put(keys: readonly string[], b: Blob, by: Held['by'], of: Held['of'] = {}): Held {
    const p: Held = { src: this.d.make(b), by, of, bytes: b.size, key: keys[0], keys: new Set() }; this.line.add(p); this.bytes += p.bytes; keys.forEach((k, i) => this.tie(k, p, !i)); this.fit(p); return p;
  }
  unsure(key: string): void { for (const p of this.line) if (`${p.fit}\n`.startsWith(`${key}\n`)) p.fit = undefined; }
  drop(key: string): void { this.out(this.by.get(key), false); }
  leave(keys: readonly string[], ok = any): void { const p = this.by.get(keys[0]); if (!p) return; for (const k of ok(p) ? keys : keys.slice(0, 1)) if (this.by.get(k) === p) { this.by.delete(k); p.keys.delete(k); } if (!p.keys.size) this.out(p, true); }
  clear(): void { for (const p of this.line) this.d.free(p.src, false); this.by.clear(); this.line.clear(); this.seen.clear(); this.bytes = 0; }
  private tie(k: string, p: Held, own: boolean): void { const q = this.by.get(k); if (q && q !== p && q.key === k && !own) return; if (q && q !== p) { q.keys.delete(k); if (!q.keys.size) this.out(q, true); } this.by.set(k, p); p.keys.add(k); this.met(k); }
  private met(k: string): void { this.seen.delete(k); this.seen.add(k); if (this.seen.size > MET) this.seen.delete(this.seen.values().next().value!); }
  private out(p: Held | undefined, soon: boolean): void { if (!p || !this.line.delete(p)) return; for (const k of p.keys) if (this.by.get(k) === p) this.by.delete(k); this.bytes -= p.bytes; this.d.free(p.src, soon); }
  private fit(but: Held): void {
    if (this.line.size <= this.most && this.bytes <= this.room) return; const near = this.d.near();
    for (const p of this.line) { if (this.line.size <= this.most * 0.8 && this.bytes <= this.room * 0.8) break; if (p === but || [...p.keys].some((k) => near.has(k))) continue; this.out(p, false); }
  }
}
