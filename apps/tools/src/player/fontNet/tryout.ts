// A font tried without keeping it: fetched from one place, checked as every download is, held in memory only — a few at
// a time, gone with the app — and drawn on the device in the user's own words. Dropped, nothing of it stays; kept, it
// goes where every fetched font goes, and may become his choice for a name (choices.ts). A sample text never leaves the
// device: the source is asked for the font's name alone. Loaded with the page that shows it.
import { engine, orderedSources, plan } from './index';
import { fetchFrom, type FetchFile, type FetchOutcome, type FetchResult, type Net } from './fetcher';
import { factsOf, isBroken, type FontFacts } from './facts';
import { isBlocked, normFamily } from './normalise';
import { setChoice, undoChoice, unrefuse } from './choices';
import { steady } from './steady';
import { normName } from '../fontResolve';
import { libassNames } from '../fontSet';
import type { SourceDef } from './source';

export interface TriedFile extends FetchFile { facts: FontFacts }
export interface Tried { id: string; /** The name its files are drawn by. */ family: string; files: TriedFile[]; size: number; /** Where it came from: a source, or a font already on the device. */ source?: string; label?: string; here?: { ref: string; computer?: boolean }; at: number }
export type TryResult = { state: 'ready'; font: Tried } | { state: 'check'; /** The host whose check the user may pass (index.ts openCheck, without a family), then try again. */ host: string; label: string; source: string } | { state: 'notFound' | 'offline' | 'tooBig' | 'broken' | 'failed' | 'stopped' };
export interface TryOpts { signal?: AbortSignal; /** How much of the file is here, when it comes in pieces. */ on?: (percent: number) => void; /** The letters it must have (normalise.ts subsetsFor of the subtitle). */ subsets?: string[] }

const MAX = 6; const MAX_BYTES = 48 << 20; const shelf = new Map<string, Tried>(); const coming = new Map<string, Promise<TryResult>>(); let n = 0;
const same = (a: string, b: string): boolean => normName(a) === normName(b);
/** The fonts tried and not yet let go, newest first. */
export const triedFonts = (): Tried[] => [...shelf.values()].reverse();
export const triedFont = (id: string): Tried | undefined => shelf.get(id);
function hold(x: Omit<Tried, 'id' | 'at' | 'size'>): Tried {
  const t: Tried = { ...x, id: `try${++n}`, at: Date.now(), size: x.files.reduce((a, f) => a + f.bytes.length, 0) }; shelf.set(t.id, t);
  // (The oldest let go first; the one just asked for always stays, however big.)
  for (const id of [...shelf.keys()]) { if (shelf.size <= MAX && [...shelf.values()].reduce((a, f) => a + f.size, 0) <= MAX_BYTES) break; if (id !== t.id) dropTried(id); } return t;
}
const withFacts = (files: FetchFile[], from: string): TriedFile[] => files.map((f) => ({ ...f, facts: factsOf(f.bytes, { from }) }));

/** Fetched from its places in turn until one gives it (`places`: a found font's — search.ts; none: every source that may
 *  have the name, in the player's order). */
export async function tryFont(font: { family: string; places?: { source: string; name: string }[] }, o: TryOpts = {}): Promise<TryResult> {
  if (!normFamily(font.family) || isBlocked(font.family)) return { state: 'notFound' };
  const E = await engine(); const byId = new Map(E.d.sources.map((s) => [s.id, s])); const split = (d: SourceDef): number => Number(d.kind === 'catalogue' && d.split === true);
  const on = new Set(orderedSources(E.d.prefs(), E.d.sources).map((d) => d.id));
  const list: { d: SourceDef; name: string }[] = font.places?.length ? font.places.flatMap((p) => { const d = byId.get(p.source); return d && on.has(d.id) ? [{ d, name: p.name }] : []; }).sort((a, b) => split(a.d) - split(b.d)) : plan(font.family, o.subsets, E.d.prefs(), E.d.sources, E.stats, true, E.lists.says).ask.slice(0, 12).map((d) => ({ d, name: font.family }));
  let last: TryResult = { state: 'notFound' }; let check: TryResult | null = null;
  for (const { d, name } of list) {
    if (o.signal?.aborted) return { state: 'stopped' }; const r = await fromPlace(d, name, o); if (r.state === 'ready' || r.state === 'stopped' || r.state === 'offline') return r;
    if (r.state === 'check') check ??= r; else if (last.state === 'notFound') last = r;
  }
  return check ?? last;
}
async function fromPlace(d: SourceDef, name: string, o: TryOpts): Promise<TryResult> {
  const key = `${d.id}|${normName(name)}|${(o.subsets ?? []).join()}`; const had = [...shelf.values()].find((t) => t.source === d.id && same(t.family, name)); if (had) return { state: 'ready', font: had };
  const on = coming.get(key); if (on) return on; const p = fetchOne(d, name, o).finally(() => { coming.delete(key); }); coming.set(key, p); return p;
}
const SAID: Partial<Record<FetchResult, 'notFound' | 'offline' | 'tooBig' | 'broken' | 'failed'>> = { notFound: 'notFound', offline: 'offline', tooBig: 'tooBig', unsupported: 'broken', wrongFont: 'notFound' };
async function fetchOne(d: SourceDef, name: string, o: TryOpts): Promise<TryResult> {
  const E = await engine(); if (!E.allowed()) return { state: 'offline' }; const stop = (): boolean => o.signal?.aborted === true;
  const origin = E.d.origins[d.id] ?? d.origin; const host = new URL(origin).host.toLowerCase(); if (E.q.paused(host)) return { state: 'check', host, label: d.label, source: d.id };
  const net = steady(E.line(), { sleep: E.d.clock.sleep, online: E.d.online, stop, told: (got, total) => o.on?.(Math.floor((100 * got) / total)) });
  const guard: Net = { text: (u) => (stop() ? Promise.reject(new Error('stopped')) : net.text(u)), bytes: (u, m) => (stop() ? Promise.reject(new Error('stopped')) : net.bytes(u, m)) };
  const r = await fetchFrom(d, name, guard, { familyNames: E.d.familyNames, maxBytes: 40 << 20, origin, subsets: o.subsets }).catch((): FetchOutcome => ({ result: 'failed' }));
  if (stop()) return { state: 'stopped' };
  if (r.result === 'challenge') { E.q.pause(host, r.url, r.file); return { state: 'check', host, label: d.label, source: d.id }; }
  // (A face without the letters of the lines is still a font to look at: said by its facts.)
  if ((r.result !== 'saved' && !(r.result === 'wrongFont' && r.why === 'script')) || !r.files?.length) return { state: r.result === 'offline' && E.d.online() ? 'failed' : SAID[r.result] ?? 'failed' }; // (One place that does not answer is not the device offline: the next one is asked.)
  const files = withFacts(r.files, d.label); const good = files.filter((f) => !isBroken(f.facts.damage)); if (!good.length) return { state: 'broken' };
  return { state: 'ready', font: hold({ family: name.trim(), files: good, source: d.id, label: d.label }) };
}
/** A font already on the device looked at the same way (`ref`: as fontSources.ts names it). */
export async function tryHere(ref: string, o: { family?: string; computer?: boolean } = {}): Promise<TryResult> {
  const b = await (await import('../fontSources')).fontBytes(ref).catch(() => null); if (!b) return { state: 'failed' };
  const files = withFacts([{ name: ref.split(/[\\/]/).pop() ?? 'font', bytes: b }], ref); if (isBroken(files[0].facts.damage)) return { state: 'broken' };
  const family = o.family ?? libassNames(b)[0] ?? files[0].facts.family; if (!family || isBlocked(family)) return { state: 'notFound' };
  const had = [...shelf.values()].find((t) => t.here?.ref === ref && same(t.family, family)); return { state: 'ready', font: had ?? hold({ family, files, here: { ref, ...(o.computer ? { computer: true } : {}) } }) };
}

/** Kept: with the app's fetched fonts, and never removed to make room. `asked`: the name it is to be drawn for from now
 *  on. False: it could not be written, or it is not tried any more. */
export async function keepTried(id: string, o: { asked?: string } = {}): Promise<boolean> {
  const t = shelf.get(id); if (!t) return false; const E = await engine(); const asked = o.asked?.trim().replace(/^@/, '');
  if (!t.here) {
    const s = await E.d.store.save(t.files.map(({ name, bytes }) => ({ name, bytes })), { family: t.family, source: t.source ?? '', mine: true }).catch(() => null); if (s?.state !== 'saved' && s?.state !== 'present') return false;
    if (s.state === 'saved' && E.d.prefs().keep) void E.d.keepOut(s.ids).catch(() => undefined); E.q.clearMiss(normFamily(t.family));
  }
  dropTried(id);
  if (asked && !same(asked, t.family)) { await setChoice(asked, { use: 'font', family: t.family, ...(t.source ? { source: t.source } : {}), ...(t.here?.computer ? { computer: true } : {}) }); return true; }
  // (The font of that very name chosen: an earlier choice or refusal of it no longer stands.)
  if (asked) { await undoChoice(asked); await unrefuse(asked); } try { E.d.onReady(); } catch { /* the player gone */ } return true;
}
/** Let go (all of them when no id is given): its bytes, and its faces in the page. */
export function dropTried(id?: string): void { for (const k of id === undefined ? [...shelf.keys()] : [id]) { shelf.delete(k); const fs = worn.get(k); worn.delete(k); void fs?.then((l) => { for (const f of l) try { document.fonts.delete(f); } catch { /* no page */ } }); } }

const worn = new Map<string, Promise<FontFace[]>>();
/** The tried font usable in the page: the CSS family to write a sample in — drawn here, by the device — once loaded. */
export async function wearTried(id: string): Promise<string | null> {
  const t = shelf.get(id); if (!t || typeof FontFace === 'undefined') return null; const css = `kt-${id}`;
  if (!worn.has(id)) worn.set(id, Promise.all(t.files.map(async (f) => { const x = new FontFace(css, f.bytes.slice().buffer as ArrayBuffer, { weight: String(f.facts.weight), style: f.facts.italic ? 'italic' : 'normal' }); try { await x.load(); document.fonts.add(x); return x; } catch { return null; } })).then((l) => l.filter((x): x is FontFace => !!x)));
  return (await worn.get(id)!).length ? css : null;
}
