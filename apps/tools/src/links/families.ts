// Which family reads a link: each family's own hostname table (the only place hostnames are written), then the shapes
// that need no table (a federated server's post address), then the generic page reader. The tests' hook maps made-up
// hostnames onto a family and points a family's API at the tests' own server; nothing else reads it.
import type { Resolver } from './types';
import { bareHost } from './normalize';

/** The tests' hook: `{ hosts: { 'made.up': 'sky' }, api: { sky: 'https://api.made.up' } }`. */
type Hook = { hosts?: Record<string, string>; api?: Record<string, string> };
export const testHook = (): Hook | null => (globalThis as { __ktLinkTest?: Hook }).__ktLinkTest ?? null;
/** A family's API base: the tests' when they set one. */
export const apiBase = (family: string, base: string): string => testHook()?.api?.[family] ?? base;
/** A made-up host the tests mapped onto a family (or null). */
export const hookedFamily = (u: URL): string | null => testHook()?.hosts?.[bareHost(u)] ?? null;

/** True when the host is in the table (or is a sub-domain of one of its names). */
export const inTable = (u: URL, table: RegExp): boolean => table.test(bareHost(u));

let all: Promise<Resolver[]> | null = null;
/** Every family, the tabled ones first, the generic page reader last. */
export function families(): Promise<Resolver[]> {
  all ??= Promise.all([import('./fam/micro'), import('./fam/sky'), import('./fam/forum'), import('./fam/channel'), import('./fam/video'), import('./fam/fedi'), import('./fam/page')])
    .then((ms) => ms.map((m) => m.resolver));
  return all;
}
/** The family for a link: the tests' mapping, else the first that matches. */
export async function familyOf(u: URL): Promise<Resolver> {
  const fs = await families(); const hooked = hookedFamily(u);
  if (hooked) { const f = fs.find((x) => x.id === hooked); if (f) return f; }
  return fs.find((x) => x.match(u)) ?? fs[fs.length - 1];
}
