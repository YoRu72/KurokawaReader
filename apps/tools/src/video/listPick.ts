// Which videos of a list or a channel are ticked. A channel can have thousands, read a page at a time: what is ticked is
// kept as a rule («all», «none», «from 20 to 60») and the exceptions to it, so the rows not read yet follow the rule, and
// nothing is counted or drawn row by row. What the archive says was downloaded before is left out of «all» while «Only new
// ones» is on; its row can still be ticked by hand. Pure (tests/videolist.cjs).
import type { ListEntry } from './ytdlp';

export interface Row extends ListEntry { /** Its place in its own part, and a name no other row has. */ no: number; row: string; key: string }
export interface Rule { base: 'all' | 'none' | 'range'; from: number; to: number; except: Set<string> }
export interface PickState { rule: Rule; onlyNew: boolean; q: string; newest: boolean }
export const freshState = (got: boolean): PickState => ({ rule: { base: 'all', from: 1, to: 0, except: new Set() }, onlyNew: got, q: '', newest: false });

/** Whether the rule may tick it. One not begun has nothing to download, and one live now runs without an end: those are
 *  for a tap of their own. */
export const free = (r: Row, s: PickState, got: ReadonlySet<string>): boolean => !r.gone && !r.soon && !r.live && !(s.onlyNew && got.has(r.key));
const byRule = (r: Row, s: PickState, got: ReadonlySet<string>): boolean => free(r, s, got) && (s.rule.base === 'all' || (s.rule.base === 'range' && r.no >= s.rule.from && r.no <= s.rule.to));
export const ticked = (r: Row, s: PickState, got: ReadonlySet<string>): boolean => byRule(r, s, got) !== s.rule.except.has(r.row);
export function setTicked(rows: Row[], on: boolean, s: PickState, got: ReadonlySet<string>): void { for (const r of rows) if (byRule(r, s, got) === on) s.rule.except.delete(r.row); else s.rule.except.add(r.row); }

const fold = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '').replace(/[أإآ]/g, 'ا').toLowerCase();
/** The rows shown: the search's (every word, anywhere in the title), in the order chosen. */
export function shown(rows: Row[], s: PickState): Row[] {
  const words = fold(s.q).split(/\s+/).filter(Boolean); const hit = words.length ? rows.filter((r) => { const x = fold(r.title ?? r.url); return words.every((w) => x.includes(w)); }) : rows;
  return s.newest ? [...hit].reverse() : hit;
}
/** «All» and «None»: with a search, only what it shows. */
export function setAll(on: boolean, rows: Row[], s: PickState, got: ReadonlySet<string>): void {
  if (s.q.trim()) { setTicked(shown(rows, s).filter((r) => (on ? free(r, s, got) : !r.gone)), on, s, got); return; }
  s.rule = { base: on ? 'all' : 'none', from: 1, to: 0, except: new Set() };
}
export function setRange(from: number, to: number, s: PickState): void { const a = Math.max(1, Math.floor(from) || 1); const b = Math.max(1, Math.floor(to) || a); s.rule = { base: 'range', from: Math.min(a, b), to: Math.max(a, b), except: new Set() }; }
export const chosen = (rows: Row[], s: PickState, got: ReadonlySet<string>): Row[] => rows.filter((r) => ticked(r, s, got));
/** Whether rows not read yet would be ticked too: they are read before the download begins. */
export const needsRest = (s: PickState, read: number): boolean => s.rule.base === 'all' || (s.rule.base === 'range' && s.rule.to > read);
/** The next piece of a long list to ask for: bigger each time (yt-dlp walks a channel's pages from its start). */
export const nextPiece = (read: number): [number, number] => [read + 1, read < 500 ? 500 : read < 1500 ? 1500 : read + 2500];
