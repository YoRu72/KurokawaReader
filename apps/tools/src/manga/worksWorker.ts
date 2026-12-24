// Thousands of entries sorted into works: the work itself, and the worker it runs in (built on its own as
// assets/mangaworks.js, see scripts/build.mjs; asked by worksLater.ts).
import type { WorkFacts } from './types';
import { buildWorks, type HandLinks } from './works';

/** By the entries' addresses (WorkFacts.at): which are one work, and which two may be. */
export interface Grouped { groups: string[][]; maybe: [string, string][] }
export function group(facts: readonly WorkFacts[], hand: HandLinks): Grouped {
  const out = buildWorks(facts, hand), by = new Map<string, string[]>(); for (const at of new Set(facts.map((f) => f.at))) { const k = out.of.get(at) ?? at, l = by.get(k); if (l) l.push(at); else by.set(k, [at]); }
  return { groups: [...by.values()], maybe: out.maybe.flatMap((m): [string, string][] => { const a = by.get(m.a)?.[0], b = by.get(m.b)?.[0]; return a && b && a !== b ? [[a, b]] : []; }) };
}
const me = globalThis as unknown as { importScripts?: unknown; onmessage: ((e: { data: { facts: WorkFacts[]; hand: HandLinks } }) => void) | null; postMessage(m: unknown): void };
if (typeof document === 'undefined' && typeof me.importScripts === 'function') me.onmessage = (e) => { try { me.postMessage(group(e.data.facts, e.data.hand)); } catch { me.postMessage(null); } };
