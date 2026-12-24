// GIF — undo and redo: the project as it was before each change. A project is never changed in place, so keeping one
// costs nothing. Changes of one kind that follow each other closely (a slider dragged, a word typed) are one step.
import type { GifProject } from './project';

export class History {
  private back: GifProject[] = []; private forth: GifProject[] = []; private kind = ''; private when = 0;
  constructor(private most = 100, private now: () => number = () => Date.now()) {}
  /** `was` is about to become another. `kind`: what is changing («» — a step of its own); `held`: a hand still holds
   *  it, however long it rests on the way. */
  note(was: GifProject, kind = '', held = false): void {
    const t = this.now(); if (kind && kind === this.kind && (held || t - this.when < 900)) { this.when = t; this.forth = []; return; }
    this.kind = kind; this.when = t; this.back.push(was); if (this.back.length > this.most) this.back.shift(); this.forth = [];
  }
  /** The next change is a step of its own, whatever its kind. */
  settle(): void { this.kind = ''; }
  undo(now: GifProject): GifProject | null { const p = this.back.pop(); if (!p) return null; this.forth.push(now); this.kind = ''; return p; }
  redo(now: GifProject): GifProject | null { const p = this.forth.pop(); if (!p) return null; this.back.push(now); this.kind = ''; return p; }
  get can(): [undo: boolean, redo: boolean] { return [this.back.length > 0, this.forth.length > 0]; }
}
