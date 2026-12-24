// What the command box (ui/cmdBox.ts) finds: places, titles of the library, settings, downloads and actions, scored by
// the settings search's own matcher (util/fuzzy.ts: a typo or an abbreviation still finds one) and listed by kind — the
// kind with the best match first. Pure: tested alone (tests/pcwork.cjs).
import { fold } from '../util/arNorm';
import { fuzzyScore, ready, type Ready } from '../util/fuzzy';

export type CmdKind = 'place' | 'title' | 'action' | 'setting' | 'download';
/** A heading of the list: a kind, or what was used last. */
export type CmdHead = CmdKind | 'recent' | 'find';
export interface CmdItem {
  /** Unique, and kept between openings (the last ones used are remembered by it). */
  id: string; kind: CmdKind; icon: string; label: string;
  /** A second line, and other words it is looked for by. */
  sub?: string; words?: string;
  /** A page inside a place: only looked for, not in the list before anything is typed. */ inner?: boolean;
  /** A picture in the icon's place. */ image?: string;
  /** Its key, or what it is set to, at the row's end. */ hint?: string;
  run: () => void;
}
export interface CmdGroup { kind: CmdHead; items: CmdItem[] }
/** How many of each kind are listed. */
const MOST: Record<CmdKind, number> = { place: 5, title: 6, action: 6, setting: 6, download: 5 };
/** At equal scores: this order. */
const ORDER: CmdKind[] = ['place', 'title', 'action', 'setting', 'download'];

/** Names made ready to be scored, once: a library's thousands are scored again on every letter and at every opening. */
const kept = new Map<string, Ready>();
const readyOf = (s: string): Ready => { let r = kept.get(s); if (!r) { if (kept.size > 20000) kept.clear(); kept.set(s, r = ready(fold(s))); } return r; };
/** The same ahead of the first letter typed, a few at a time, so typing never waits for it. */
export async function makeReady(items: CmdItem[], live: () => boolean): Promise<void> {
  for (let i = 0; i < items.length && live(); i++) { readyOf(items[i].label); if (items[i].words) readyOf(items[i].words!); if (i % 100 === 99) await new Promise((r) => setTimeout(r, 0)); }
}
/** Every word typed has two of its letters together somewhere in `s`: cheap, and true of whatever a typo still finds. */
const near = (q: string, s: string): boolean => q.split(' ').every((w) => { if (w.length < 3) return s.includes(w); for (let i = 0; i < w.length - 1; i++) if (s.includes(w.slice(i, i + 2))) return true; return false; });
const scoreOf = (q: string, x: CmdItem): number => {
  const name = readyOf(x.label); const words = x.words ? readyOf(x.words) : null;
  // (A long name — a release file's; a setting's for three letters or fewer — only as written, never by its scattered letters.)
  const abbr = x.kind !== 'download' && q.length <= 8 && name.t.length <= 60;
  const own = abbr || near(q, name.t) ? fuzzyScore(q, name, abbr) : -1;
  const loose = (x.kind === 'download' || (x.kind === 'setting' && q.length < 4)) && own > 0 && own < 400 && !name.t.includes(q) ? -1 : own;
  // (Its other words count, a little under its name: «theme» finds «Appearance».)
  return Math.max(loose, words && near(q, words.t) ? fuzzyScore(q, words, false) - 60 : -1);
};
/** What `query` finds, by kind; nothing typed: what was used last, then the places. */
export function rankCommands(items: CmdItem[], query: string, recent: string[] = []): CmdGroup[] {
  const q = fold(query).trim();
  if (!q) {
    const last = recent.map((id) => items.find((x) => x.id === id)).filter((x): x is CmdItem => !!x).slice(0, 5); const used = new Set(last.map((x) => x.id));
    const rest = (kind: CmdKind, n = 99): CmdGroup => ({ kind, items: items.filter((x) => x.kind === kind && !used.has(x.id)).slice(0, n) });
    return [{ kind: 'recent' as const, items: last }, { kind: 'place' as const, items: rest('place').items.filter((x) => !x.inner) }, rest('action', 6)].filter((g) => g.items.length);
  }
  const at = new Map(recent.map((id, i) => [id, recent.length - i]));
  return ORDER.map((kind) => {
    const hits = items.filter((x) => x.kind === kind).map((x) => ({ x, s: scoreOf(q, x) })).filter((h) => h.s > 0).map((h) => ({ x: h.x, s: h.s + Math.min(20, (at.get(h.x.id) ?? 0) * 4) }));
    hits.sort((a, b) => b.s - a.s || a.x.label.length - b.x.label.length);
    // (A weak match of a kind that also has a strong one is noise.)
    const top = hits[0]?.s ?? 0; return { kind, best: top, items: hits.filter((h) => h.s >= Math.min(300, top - 350)).slice(0, MOST[kind]).map((h) => h.x) };
  }).filter((g) => g.items.length).sort((a, b) => b.best - a.best).map(({ kind, items: xs }) => ({ kind, items: xs }));
}
/** The list of the last ones used, with `id` first (eight kept). */
export const remembered = (recent: string[], id: string): string[] => [id, ...recent.filter((x) => x !== id)].slice(0, 8);
/** What was typed is a link or a magnet: offered as a download at once. */
export const looksLikeLink = (s: string): boolean => /^(magnet:\?|https?:\/\/\S+\.\S+|[a-f0-9]{40}$)/i.test(s.trim());
