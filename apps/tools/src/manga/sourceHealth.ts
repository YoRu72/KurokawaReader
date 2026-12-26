import { conn } from './conn';
import type { EngineErrorKind, EngineSource } from './engine';
import { HEALTH } from './pace';

const KEY = 'kt.tmp.manga.health', MIN = 60_000, DAY = 86_400_000, LATELY = 14 * DAY, LONGEST = HEALTH.rests[HEALTH.rests.length - 1];
export type Ask = 'list' | 'work' | 'pages' | 'picture';
type Src = Pick<EngineSource, 'id' | 'version'> & Partial<Pick<EngineSource, 'pkg' | 'home' | 'ownServer'>>;
interface Wait { u: number; w: EngineErrorKind }
interface Trouble { f?: number; at?: number; since?: number; n?: number; u?: number; w?: EngineErrorKind; p?: number; d?: 1; x?: Partial<Record<Ask | 'any', Wait>> }
interface Own { v: number; ok?: number; n?: number; h?: number; t?: number; f?: number; u?: number; w?: EngineErrorKind }
type Shelf = Record<string, Trouble>;
interface Book { form: 2; site: Shelf; code: Shelf; src: Record<string, Own> }

let all: Book | null = null; let saving: ReturnType<typeof setTimeout> | undefined;
function book(): Book {
  if (all) return all; let j: Partial<Book> | null = null; try { j = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Book> | null; } catch { }
  if (typeof document !== 'undefined') { document.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') write(); }); if (typeof window !== 'undefined') window.addEventListener?.('pagehide', write); }
  return (all = j?.form === 2 && j.site && j.code && j.src ? (j as Book) : { form: 2, site: {}, code: {}, src: {} });
}
function write(): void { if (saving === undefined) return; clearTimeout(saving); saving = undefined; try { localStorage.setItem(KEY, JSON.stringify(book())); } catch { } }
function save(): void { saving ??= setTimeout(write, HEALTH.write); }

export const age = (at: number, now: number): number => (at > now ? Infinity : now - at);
const over = (u: number | undefined, now: number): boolean => u === undefined || u <= now || u - now > LONGEST;

export function siteOfSource(s: Src): string { if (s.home && !s.ownServer) try { return new URL(s.home).hostname.replace(/^www\./, ''); } catch { } return `own:${s.id}`; }
const codeOf = (s: Src): string => `${s.pkg ?? s.id}@${s.version}`;
const met = new Map<string, { site: string; code: string }>();
function where(s: Src): { site: string; code: string } { let m = met.get(s.id); const code = codeOf(s); if (!m || m.code !== code) met.set(s.id, (m = { site: siteOfSource(s), code })); return m; }
const had = (s: Src): Own | undefined => { const o = book().src[s.id]; return o && o.v === s.version ? o : undefined; };
function own(s: Src): Own { const b = book(), o = b.src[s.id]; if (o?.v === s.version) return o; const { n, h, t } = o ?? {}; return (b.src[s.id] = { v: s.version, ...(n ? { n, h, t } : {}) }); }

let proofs: { site: string; at: number }[] = [];
let held: { shelf: 'site' | 'code'; key: string; site: string; why: EngineErrorKind; at: number; mine: boolean }[] = [];
const early = (key: string): number => { let a = 7; for (let i = 0; i < key.length; i++) a = (Math.imul(a, 31) + key.charCodeAt(i)) >>> 0; return 1 - (a % 100) / 1000; };
function strike(shelf: 'site' | 'code', key: string, why: EngineErrorKind, at: number, mine: boolean): void {
  const l = book()[shelf], t = (l[key] ??= {}); if ((t.at !== undefined && age(t.at, at) < HEALTH.apart) || !over(t.u, at)) return;
  t.f = (t.f ?? 0) + 1; t.at = at; t.w = why; if (t.since === undefined || t.since > at) t.since = at;
  if (t.n) t.p = (t.p ?? 0) + 1; else if (t.f < HEALTH.strikes) return;
  const step = mine ? 0 : Math.min(t.n ?? 0, HEALTH.rests.length - 1); t.u = at + Math.round(HEALTH.rests[step] * early(key)); t.n = (t.n ?? 0) + 1; t.f = 0;
  if (shelf === 'site' && !mine && (t.p ?? 0) >= HEALTH.dead.looks && age(t.since, at) >= HEALTH.dead.days * DAY) t.d = 1;
}
function fault(shelf: 'site' | 'code', key: string, site: string, why: EngineErrorKind, now: number, mine: boolean): void {
  if (!conn().online) return; if (proofs.some((p) => p.site !== site && age(p.at, now) < HEALTH.proof)) { strike(shelf, key, why, now, mine); return; }
  held = held.filter((h) => h.key !== key || h.shelf !== shelf); held.push({ shelf, key, site, why, at: now, mine }); if (held.length > 1000) held.shift();
}
function answered(site: string, now: number, mine: boolean): void {
  heal(book().site, site); if (mine) return; proofs = [{ site, at: now }, ...proofs.filter((p) => p.site !== site)].slice(0, 2); const l = held; held = []; for (const h of l) if (age(h.at, now) < HEALTH.proof) { if (h.site !== site) strike(h.shelf, h.key, h.why, h.at, h.mine); else if (h.shelf === 'code') held.push(h); }
}
function heal(l: Shelf, key: string, ask?: Ask): void { const t = l[key]; if (!t) return; const x = { ...t.x }; if (ask) { delete x[ask]; delete x.any; } if (Object.keys(x).length) l[key] = { x }; else delete l[key]; }
const holdBack = (l: Shelf, key: string, ask: Ask | 'any', w: Wait): void => { const t = (l[key] ??= {}); t.x = { ...t.x, [ask]: w }; };
const pages = new Map<string, string>();
function wanted(site: string, r: Report, now: number): void { const k = `${site}|${r.ask}`; holdBack(book().site, site, r.ask, { u: now + HEALTH.check, w: r.how as EngineErrorKind }); if (r.private) return; if (r.url) pages.set(k, r.url); else pages.delete(k); }
const paused = new Map<string, number>();

export interface Report {
  how: 'ok' | EngineErrorKind; ms: number; ask: Ask;
  hits?: number; about?: 'package' | 'site'; retryAfter?: number; url?: string; private?: boolean;
  first?: boolean;
}
export function note(s: Src, r: Report, now = Date.now()): void {
  if (r.how === 'no-engine' || r.about === 'package') return; const b = book(), { site, code } = where(s), mine = !!s.ownServer; save();
  const counted = (some: boolean): void => { const o = own(s); if (r.ask !== 'list') return; let n = (o.n ?? 0) + 1, h = (o.h ?? 0) + (some ? 1 : 0); if (n > 40) { n /= 2; h /= 2; } o.n = n; o.h = h; };
  switch (r.how) {
    case 'ok': {
      answered(site, now, mine); heal(b.site, site, r.ask); heal(b.code, code, r.ask); paused.delete(site); counted(r.hits !== 0); const o = own(s); delete o.f; delete o.u; delete o.w;
      if (r.hits !== 0) o.ok = now; if (!r.first && r.ms > 0) o.t = Math.round((o.t ?? PACE) * 0.7 + r.ms * 0.3); return;
    }
    case 'gone': answered(site, now, mine); heal(b.site, site, r.ask); counted(false); return;
    case 'limited': answered(site, now, mine); paused.set(site, now + Math.min(DAY, Math.max(1, r.retryAfter ?? 60) * 1000)); return;
    case 'locked': answered(site, now, mine); if (r.ask === 'list') wanted(site, r, now); return;
    case 'needs-page': answered(site, now, mine); wanted(site, r, now); return;
    case 'unsupported': case 'untrusted': case 'own-solver': holdBack(b.code, code, r.how === 'unsupported' ? r.ask : 'any', { u: now + LONGEST, w: r.how }); return;
    case 'network': if (!r.first || r.about === 'site') fault('site', site, site, r.how, now, mine); return;
    default: fault('code', code, site, r.how, now, mine);
  }
}

export interface Rest { until: number; why: EngineErrorKind; url?: string }
const wait = (x: Wait | undefined, now: number, url?: string): Rest | null => (x && !over(x.u, now) ? { until: x.u, why: x.w, ...(url ? { url } : {}) } : null);
export function resting(s: Src, now = Date.now(), ask: Ask = 'list'): Rest | null {
  const b = book(), { site, code } = where(s), o = had(s), S = b.site[site], C = b.code[code], p = paused.get(site);
  if (o && !over(o.u, now)) return { until: o.u!, why: o.w ?? 'network' };
  return wait(C?.x?.any ?? C?.x?.[ask], now) ?? (S && !over(S.u, now) ? { until: S.u!, why: S.w ?? 'network' } : null) ?? (p !== undefined && p > now && p - now <= DAY ? { until: p, why: 'limited' as const } : null) ?? wait(S?.x?.[ask], now, pages.get(`${site}|${ask}`)) ?? (C && !over(C.u, now) ? { until: C.u!, why: C.w ?? 'source-error' } : null);
}
export function mayAsk(s: Src, ask: Ask, by: 'work' | 'tap', now = Date.now()): 'yes' | 'probe' | Rest {
  if (by === 'tap') return 'yes'; const r = resting(s, now, ask); if (r) return r; const b = book(), { site, code } = where(s), S = b.site[site], C = b.code[code];
  return S?.n || S?.x?.[ask] || C?.n ? 'probe' : 'yes';
}
export const dead = (s: Src): boolean => !!book().site[where(s).site]?.d;
export const didWell = (s: Src, now = Date.now()): boolean => { const o = had(s), b = book(), { site, code } = where(s); return !!o?.ok && !o.f && !b.site[site]?.f && !b.code[code]?.f && age(o.ok, now) < LATELY; };
export const wasHere = (s: Src): boolean => !!had(s)?.ok;
const PACE = 2500;
export const chance = (s: Src): number => { const o = book().src[s.id]; return ((o?.h ?? 0) + 4 * 0.3) / ((o?.n ?? 0) + 4); };
export const pace = (s: Src): number => (book().src[s.id]?.t ?? PACE) / 1000;
export const wantsReader = (w: EngineErrorKind): boolean => w === 'needs-page' || w === 'locked';

export function wake(ids?: readonly string[]): void {
  const b = book(), up = (l: Shelf, key: string): void => { const t = l[key]; if (!t) return; delete t.u; delete t.x; if (!t.f && !t.n) delete l[key]; }; const mine = (id: string): void => { const o = b.src[id]; if (o) { delete o.u; delete o.w; delete o.f; } };
  if (!ids) { Object.keys(b.src).forEach(mine); for (const l of [b.site, b.code]) for (const k of Object.keys(l)) up(l, k); paused.clear(); held = []; } else for (const id of ids) { mine(id); const m = met.get(id); if (m) { up(b.site, m.site); up(b.code, m.code); paused.delete(m.site); } } save();
}
export function letIn(s: Src): void { const b = book(), { site } = where(s), t = b.site[site]; if (!t?.x) return; delete t.x; if (!Object.keys(t).length) delete b.site[site]; save(); }
export function letInAt(stands: (address: string) => boolean): void {
  const b = book(); for (const [site, t] of Object.entries(b.site)) if (t.x && !site.startsWith('own:') && stands(site)) { delete t.x; if (!Object.keys(t).length) delete b.site[site]; }
  for (const [id, m] of met) { const o = b.src[id]; if (o?.w && wantsReader(o.w) && !m.site.startsWith('own:') && stands(m.site)) { delete o.u; delete o.w; } } save();
}

export function went(s: Src, how: 'ok' | EngineErrorKind, o: { retryAfter?: number } = {}, now = Date.now()): void {
  if (how === 'no-engine') return; const h = own(s); save(); if (how === 'ok') { h.ok = now; delete h.f; delete h.u; delete h.w; return; }
  const rest = (ms: number): void => { h.u = now + ms; h.w = how; };
  if (how === 'limited') rest(Math.min(60 * MIN, Math.max(30_000, (o.retryAfter ?? 60) * 1000))); else if (wantsReader(how)) rest(10 * MIN); else if (how === 'network' || how === 'source-error' || how === 'crashed') { h.f = (h.f ?? 0) + 1; if (h.f >= 3) rest(DAY); } else rest(DAY);
}
