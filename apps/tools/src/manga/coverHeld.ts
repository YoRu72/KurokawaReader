// The covers drawn since the app was opened, as addresses the page can show. Each stands under every key its work is known
// by: a work of which more is learnt meanwhile (a catalogue knows its number, another source has it) is another card, and
// its cover is still the one that stood there. With each stands who gave it (whose.ts), and whoever looks for one says which are
// its work's (`ok`): the others are passed over. As many as fit a size; the one not looked at for longest goes first. That it
// was drawn is remembered longer than the picture: read from the device again, it stands there without coming in anew.
import type { By } from './coverOf';
import type { Of } from './whose';

export interface Held { src: string; by: By | 'kept' | 'own'; of: Of & { u?: string }; /** The entries (`Its.sig`) with which it was asked whether it may be seen: with others it is asked again. */ fit?: string; mixed?: boolean; bytes: number; /** The key it was put under first: the work's own. */ key: string; keys: Set<string>; /** Its own, or a wider one, is still to come. */ dull?: boolean }
type Ok = (p: Held) => boolean; const any: Ok = () => true;
export interface HeldDeps { make(b: Blob): string; /** `soon`: something may still show it. */ free(src: string, soon: boolean): void; /** Keys of what stands on the screen: those stay. */ near(): ReadonlySet<string> }
const MOST = 1000, BYTES = 24 * 1024 * 1024, MET = 10_000;
export class HeldCovers {
  private by = new Map<string, Held>(); private line = new Set<Held>(); private seen = new Set<string>(); bytes = 0;
  constructor(private d: HeldDeps, private most = MOST, private room = BYTES) {}
  get size(): number { return this.line.size; }
  /** The one a work has under any of its keys (the first that has one); from now on it stands under all of them. */
  get(keys: readonly string[], ok = any): Held | undefined {
    const at = keys.map((k) => this.by.get(k)), p = at.find((q) => q && ok(q)); if (!p) return undefined; keys.forEach((k, i) => { const q = at[i]; if (!q || !ok(q)) this.tie(k, p, !i); }); this.line.delete(p); this.line.add(p); return p;
  }
  /** Drawn before, since the app was opened. */
  drawn = (keys: readonly string[]): boolean => keys.some((k) => this.seen.has(k));
  /** (What stood under these keys stands there no more; it goes when no other work has it.) */
  put(keys: readonly string[], b: Blob, by: Held['by'], of: Held['of'] = {}): Held {
    const p: Held = { src: this.d.make(b), by, of, bytes: b.size, key: keys[0], keys: new Set() }; this.line.add(p); this.bytes += p.bytes; keys.forEach((k, i) => this.tie(k, p, !i)); this.fit(p); return p;
  }
  /** Before one is drawn again for this work it is asked again whether it may be seen. */
  unsure(key: string): void { for (const p of this.line) if (`${p.fit}\n`.startsWith(`${key}\n`)) p.fit = undefined; }
  /** Not this one any more: it is spoilt. */
  drop(key: string): void { this.out(this.by.get(key), false); }
  /** Another was chosen for the work with these keys (its own first), or it may have none: what stands under its own does so no more, nor, if it is
   *  one of its (`ok`), under the others. It goes when no other work has it. */
  leave(keys: readonly string[], ok = any): void { const p = this.by.get(keys[0]); if (!p) return; for (const k of ok(p) ? keys : keys.slice(0, 1)) if (this.by.get(k) === p) { this.by.delete(k); p.keys.delete(k); } if (!p.keys.size) this.out(p, true); }
  clear(): void { for (const p of this.line) this.d.free(p.src, false); this.by.clear(); this.line.clear(); this.seen.clear(); this.bytes = 0; }
  /** (An entry may stand on two cards: what one of them has as its own key stays that one's.) */
  private tie(k: string, p: Held, own: boolean): void { const q = this.by.get(k); if (q && q !== p && q.key === k && !own) return; if (q && q !== p) { q.keys.delete(k); if (!q.keys.size) this.out(q, true); } this.by.set(k, p); p.keys.add(k); this.met(k); }
  private met(k: string): void { this.seen.delete(k); this.seen.add(k); if (this.seen.size > MET) this.seen.delete(this.seen.values().next().value!); }
  private out(p: Held | undefined, soon: boolean): void { if (!p || !this.line.delete(p)) return; for (const k of p.keys) if (this.by.get(k) === p) this.by.delete(k); this.bytes -= p.bytes; this.d.free(p.src, soon); }
  private fit(but: Held): void {
    if (this.line.size <= this.most && this.bytes <= this.room) return; const near = this.d.near();
    for (const p of this.line) { if (this.line.size <= this.most * 0.8 && this.bytes <= this.room * 0.8) break; if (p === but || [...p.keys].some((k) => near.has(k))) continue; this.out(p, false); }
  }
}
