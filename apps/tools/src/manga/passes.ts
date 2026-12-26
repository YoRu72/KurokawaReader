import type { EngineCheck, EngineError, EngineSource, EngineStopped, EngineWaiting, MangaEngine, PageWords } from './engine';
import { sourcesAllowed } from './policy';
import { bareHost } from './sites';
import { noteCheck, noteNarrow, noteNo, notePass, noteReach, noteWaits, restsUntil, showPage, siteKeys, wantsPage, whenThrough } from './siteCheck';
import { letInAt } from './sourceHealth';

type Src = Pick<EngineSource, 'id' | 'name' | 'home'> & { ownServer?: boolean };
export interface WaitingSite<S extends Src = EngineSource> {
  key: string;
  host: string; url: string;
  since: number;
  asked: S[];
  opens: S[];
  rest?: number;
  check?: EngineCheck;
}
export function waitingSites<S extends Src>(waiting: readonly EngineWaiting[], sources: readonly S[], now = Date.now()): WaitingSite<S>[] {
  if (!waiting.length) return []; const key = siteKeys(); const by = new Map(sources.map((s) => [s.id, s])); const at = new Map<string, WaitingSite<S> & { most: number }>();
  for (const w of [...waiting].sort((a, b) => a.since - b.since)) {
    const asked = w.sourceIds.flatMap((id) => by.get(id) ?? []); if (!asked.length) continue; const k = key(w.host); const x = at.get(k);
    if (!x) { at.set(k, { key: k, host: bareHost(w.host) || w.host, url: w.url, since: w.since, check: w.check, asked, opens: [], most: asked.length }); noteCheck(w.host, w.check); continue; }
    if (asked.length > x.most) Object.assign(x, { host: bareHost(w.host), url: w.url, check: w.check, most: asked.length, asked: [...asked, ...x.asked] }); else x.asked.push(...asked);
  }
  if (!at.size) return []; const behind = new Map<string, S[]>(); for (const s of sources) { if (s.ownServer || !s.home) continue; const k = key(s.home); if (at.has(k)) { const l = behind.get(k); if (l) l.push(s); else behind.set(k, [s]); } }
  const list = [...at.values()].map(({ most: _, ...x }) => ({ ...x, asked: [...new Set(x.asked)], opens: [...new Set([...x.asked, ...(behind.get(x.key) ?? [])])], rest: restsUntil(x.host, now) }));
  const kind = (s: WaitingSite<S>): string => s.check?.asks ?? ''; const best = new Map<string, number>(); for (const s of list) if (!s.rest) best.set(kind(s), Math.max(best.get(kind(s)) ?? 0, s.opens.length));
  return list.sort((a, b) => Number(!!a.rest) - Number(!!b.rest) || (best.get(kind(b)) ?? 0) - (best.get(kind(a)) ?? 0) || kind(a).localeCompare(kind(b)) || b.opens.length - a.opens.length || a.since - b.since || a.key.localeCompare(b.key));
}
export function stoppedSites<S extends Src>(stopped: readonly EngineStopped[], sources: readonly S[], waiting: readonly Pick<WaitingSite, 'key'>[] = []): (EngineStopped & { key: string; asked: S[] })[] {
  if (!stopped.length) return []; const key = siteKeys(), by = new Map(sources.map((s) => [s.id, s])), shut = new Set(waiting.map((w) => w.key)); const at = new Map<string, EngineStopped & { key: string; asked: S[] }>();
  for (const s of stopped) { const k = key(s.host), asked = s.sourceIds.flatMap((id) => by.get(id) ?? []); if (!asked.length || shut.has(k)) continue; const x = at.get(k); if (x) x.asked = [...new Set([...x.asked, ...asked])]; else at.set(k, { ...s, host: bareHost(s.host) || s.host, key: k, asked }); }
  return [...at.values()].sort((a, b) => b.asked.length - a.asked.length || a.key.localeCompare(b.key));
}
export function waitsToo(waiting: readonly Pick<EngineWaiting, 'host' | 'sourceIds'>[]): (s: EngineSource) => boolean {
  const key = siteKeys(); const ids = new Set(waiting.flatMap((w) => w.sourceIds)), shut = new Set(waiting.map((w) => key(w.host))); return (s) => ids.has(s.id) || (!!s.home && shut.has(key(s.home))) || !sourcesAllowed([s]).length;
}

export interface Held {
  source: Pick<EngineSource, 'id' | 'home'>;
  url?: string;
  again: () => Promise<unknown>;
  signal?: AbortSignal;
}
const held = new Set<Held>();
export function whenPassed(h: Held): () => void { const off = (): void => { held.delete(h); }; if (!h.signal?.aborted) { held.add(h); h.signal?.addEventListener('abort', off, { once: true }); } return off; }
export const heldCount = (): number => held.size;
const told = new Set<(stands: (address: string) => boolean) => void>();
export function onPassed(f: (stands: (address: string) => boolean) => void): () => void { told.add(f); return () => { told.delete(f); }; }

const AT_ONCE = 2;
export async function goOn(address: string, o: { on?: string[]; probe?: () => Promise<unknown>; sure?: boolean; now?: () => number } = {}): Promise<'passed' | 'refused' | 'rests'> {
  noteReach(address, o.on); const now = o.now ?? Date.now, page = bareHost(address), key = siteKeys(); const whose = (h: Held): string => bareHost(h.url || h.source.home);
  const mine = [...held].filter((h) => key(whose(h)) === key(page)).sort((a, b) => Number(whose(b) === page) - Number(whose(a) === page)); for (const h of mine) held.delete(h);
  const shut = new Set<string>(); let answered = !!o.sure, gave = answered; const back = (h: Held): void => { if (!h.signal?.aborted) held.add(h); };
  const make = async (again: () => Promise<unknown>, host: string): Promise<boolean> => { try { await again(); answered = gave = true; return true; } catch (e) { if (wantsPage(e)) { shut.add(host); return false; } if ((e as Error)?.name !== 'AbortError') answered = true; return true; } };
  const next = async (h: Held): Promise<void> => { if (!h.signal?.aborted && (shut.has(whose(h)) || !(await make(h.again, whose(h))))) back(h); };
  if (!o.sure) { const first = mine.shift(); if (first) await next(first); else if (o.probe) await make(o.probe, page); }
  if (!shut.has(page)) await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let h = mine.shift(); h; h = mine.shift()) await next(h); }));
  mine.forEach(back);
  if (!answered && o.probe && !shut.has(page)) await make(o.probe, page);
  if (gave && shut.has(page)) { notePass(address, now()); noteWaits(address); return 'passed'; }
  if (shut.has(page) || (shut.size && !answered && o.on?.length)) return noteNo(address, now()).rest ? 'rests' : 'refused';
  if (shut.size && !o.on?.length) noteNarrow(address); if (answered) notePass(address, now());
  const near = siteKeys(), site = near(page), stands = (a: string): boolean => near(a) === site; letInAt(stands); for (const f of [...told]) try { f(stands); } catch { }
  return 'passed';
}
whenThrough((address) => { void goOn(address, { sure: true }); });

export type StepState = 'next' | 'open' | 'asking' | 'passed' | 'refused' | 'rests' | 'skipped' | 'silent';
export interface Step<S extends Src = EngineSource> { site: WaitingSite<S>; state: StepState }
export interface WalkView<S extends Src = EngineSource> {
  at: 'page' | 'choose' | 'over';
  n: number; of: number; steps: readonly Step<S>[];
}
export interface Walk<S extends Src = EngineSource> { view(): WalkView<S>; open(): void; skip(): void; stop(): void; over: Promise<WalkView<S>> }

const before = async (): Promise<boolean> => {
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return true;
  return new Promise((done) => { const end = (v: boolean) => (): void => { document.removeEventListener('visibilitychange', look); clearTimeout(late); done(v); }; const look = (): void => { if (document.visibilityState !== 'hidden') end(true)(); }; const late = setTimeout(end(false), 2000); document.addEventListener('visibilitychange', look); });
};
export function walkAll<S extends Src>(o: {
  engine: Pick<MangaEngine, 'openPage' | 'closePage' | 'waiting'>; sites: readonly WaitingSite<S>[]; words: (site: WaitingSite<S>, n: number, of: number) => PageWords;
  on: (v: WalkView<S>) => void; probe?: (site: WaitingSite<S>) => Promise<unknown>;
  here?: () => boolean | Promise<boolean>; now?: () => number;
}): Walk<S> {
  const steps: Step<S>[] = o.sites.filter((s) => !s.rest).map((site) => ({ site, state: 'next' })); const asking: Promise<void>[] = [];
  let i = 0, at: WalkView<S>['at'] = 'page', up = false, wish: 'skip' | 'stop' | undefined, over!: (v: WalkView<S>) => void; const done = new Promise<WalkView<S>>((f) => { over = f; });
  const view = (): WalkView<S> => ({ at, n: Math.min(i + 1, steps.length), of: steps.length, steps }); const tell = (): void => o.on(view());
  const end = (): void => { if (at === 'over') return; at = 'over'; tell(); void Promise.all(asking).then(() => over(view())); };
  const forth = (): void => { i++; void show(); };
  const choose = (): void => { steps[i].state = 'next'; at = 'choose'; tell(); };
  const waits = async (s: WaitingSite<S>): Promise<boolean> => { try { const l = await o.engine.waiting(); const key = siteKeys(); return l.some((w) => key(w.host) === key(s.host)); } catch { return true; } };
  async function show(): Promise<void> {
    if (up || at === 'over') return; const step = steps[i]; if (!step) { end(); return; }
    up = true; at = 'page'; step.state = 'open'; wish = undefined; tell(); let r: Awaited<ReturnType<typeof showPage>> = null, fault: unknown, open = false;
    try { if (!(await waits(step.site))) { up = false; step.state = 'passed'; if ((wish as typeof wish) === 'stop') end(); else forth(); return; } open = !wish && (await (o.here ?? before)()) && !wish; if (open) r = await showPage(o.engine, step.site.asked[0].id, step.site.url, o.words(step.site, i + 1, steps.length)); } catch (e) { fault = e; }
    up = false; const said = (wish as typeof wish) ?? r?.chose;
    if (r?.passed) {
      step.state = 'asking'; tell(); const s = step.site; asking.push(goOn(s.url, { on: r.on, now: o.now, probe: o.probe && (() => o.probe!(s)) }).then((x) => { step.state = x; }, () => { step.state = 'passed'; }).then(tell));
      if (said === 'stop') end(); else forth(); return;
    }
    if (fault) { step.state = 'silent'; const k = (fault as Partial<EngineError>).kind; if (k === 'no-engine' || k === 'crashed') end(); else forth(); return; }
    if (said === 'stop') { step.state = 'next'; end(); } else if (said === 'skip') { step.state = 'skipped'; forth(); } else choose();
  }
  const say = (w: 'skip' | 'stop'): void => {
    if (at === 'over') return; if (up) { wish = w; void o.engine.closePage?.()?.catch(() => undefined); return; }
    if (w === 'stop') end(); else { steps[i].state = 'skipped'; forth(); }
  };
  const w: Walk<S> = { view, open: () => { if (at === 'choose') void show(); }, skip: () => say('skip'), stop: () => say('stop'), over: done };
  void show(); return w;
}
