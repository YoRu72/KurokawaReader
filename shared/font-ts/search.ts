// A font searched for by name: the device first, then the sources' lists kept here (no request), then every source the
// user left on, side by side, each asked once by the name alone. What they offer comes as it is found, one family once
// however many places have it, the best match first. The same sources, the same matcher and the same paced network as
// the player's; a source showing a check is only named as waiting. Loaded with the page that shows it.
import type { Engine } from './engine';
import { plan } from './plan';
import { get, isChallenge, type Net } from './fetcher';
import { named, samePage } from './lists';
import { bestName, offeredIn, plainWord, readable, wordsOf, type About, type Offered } from './offered';
import { askNames, matchKeys, matchScore, partsOf, STRONG, tapNames, WEAK } from './match';
import { aliasesOf, namesOf } from './aliases';
import { isBlocked, normFamily } from './normalise';
import { licenceKind, type LicenceKind } from './facts';
import { lookOfName, tellsLook, type Hand, type Look } from './kind';
import { nearestOpen, openLook } from './openFaces';
import type { Script, SourceDef } from './source';

/** One source that has it. `name`: the family as that source writes it (tryout.ts asks for it so). */
export interface FoundPlace extends About { source: string; label: string; name: string; /** Read from its kept list of this date. */ listed?: number }
export interface FoundFont {
  key: string; family: string; /** Its other names met (an Arabic or a Japanese one, another spelling). */ names: string[];
  places: FoundPlace[]; weights: number[]; italic: boolean; faces?: number; scripts: Script[]; size?: number; category?: string;
  licence?: string; licenceKind: LicenceKind; /** 0–1, how near the name typed. */ score: number;
  /** Already here: in the app's fonts or the folder; `computer`: installed on this computer. */ here?: { ref: string; computer?: boolean }[];
  /** What it looks like, where its name or the table of open fonts says. */ look?: Look;
  /** Offered for the kind typed («kufi», «handwriting»), not for a name. */ kind?: true;
}
export interface SearchProgress { asked: number; answered: number; total: number; /** Sources waiting for the user to pass a check. */ checks: { source: string; label: string; host: string }[]; failed: number; offline: boolean; done: boolean }
export interface SearchOpts { signal?: AbortSignal; /** Fonts installed on the device, looked through too. */ installed?: () => Promise<{ names: string[]; ref: string }[]>; /** Only these sources. */ sources?: string[]; max?: number }

const AT_ONCE = 10; const CAP_MS = 45_000; const TELL_MS = 120;
/** At most one letter added, left out, changed or swapped with its neighbour. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
interface Typed { name: string; w: string[]; all: string; core: string; keys: string[] }
const typedAs = (name: string): Typed => { const w = wordsOf(name); return { name, w, all: w.join(''), core: partsOf(name).core.join(''), keys: matchKeys(name) }; };
function nearTo(t: Typed, x: { name: string; w?: string; k?: string[] }): number {
  const n = x.w !== undefined ? x.w.split(' ') : wordsOf(x.name); if (!t.w.length || !n.length) return 0; const b = n.join('');
  // (Compared as fonts are only when their keys meet: most of a list has nothing to do with what was typed.)
  if ((x.k ?? matchKeys(x.name)).some((k) => t.keys.includes(k))) { const s = matchScore(t.name, x.name); if (s >= WEAK) return 0.7 + 0.3 * s; }
  if (t.all.length < 2) return 0; const extra = 0.02 * Math.min(6, Math.max(0, n.length - t.w.length));
  if (b.startsWith(t.all)) return 0.68 - extra;
  if (t.w.every((w, i) => n.some((y) => y === w || (i === t.w.length - 1 && w.length >= 2 && y.startsWith(w))))) return 0.62 - extra;
  if (t.all.length >= 3 && b.includes(t.all)) return 0.5 - extra;
  return Math.min(t.core.length, b.length) >= 5 && (nearly(t.core, b) || nearly(t.all, b)) ? 0.55 : 0;
}
/** How far a font's name answers what was typed: 1 the font itself, 0 nothing to do with it. */
export const relevance = (typed: string, name: string): number => nearTo(typedAs(typed), { name });
/** Words that say only a kind, a script or a weight: «kufi bold», «خط الرقعة», «handwriting». */
const KIND_WORD = /^(arabic|latin|japanese|korean|chinese|عربي|عربيه|خط|خطوط|fonts?|naskh|نسخ|النسخ|kufi|kufic|كوفي|الكوفي|ruqaa?h?|riqa|رقعه|الرقعه|diwani|ديواني|الديواني|thuluth|ثلث|الثلث|nastaliq|نستعليق|hand(written|writing)?|script|brush|calligraphy|sans|serif|mono(space(d)?)?|slab|display|title|titles|poster|modern|حديث|عناوين|يد|gothic|mincho|maru|round(ed)?|kaisho|ゴシック|明朝|丸ゴシック|楷書|筆|고딕|명조|bold|black|heavy|light|thin|medium|regular|condensed|narrow|wide)$/i;
const handTyped = (q: string): Hand => (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]|\b(japanese|korean|chinese|mincho|maru)\b/i.test(q) ? 'cjk' : /[\u0600-\u06ff]|\b(arabic|naskh|kufi|kufic|ruqaa?h?|riqa|diwani|thuluth|nastaliq)\b/i.test(q) ? 'arabic' : 'latin');

const sort = (l: FoundFont[]): FoundFont[] => l.sort((a, b) => b.score - a.score || Number(!!b.here) - Number(!!a.here) || b.places.length - a.places.length || a.family.length - b.family.length || a.family.localeCompare(b.family));

/**
 * Every font the device, the kept lists and the allowed sources offer for a name. `on` is told the results so far, best
 * first, at once with what is known without asking and then as sources answer; resolves with the last of them. Stopped
 * (`signal`), it resolves with what was found and tells nothing more. Only the name typed leaves the device; a family
 * the user never wants is neither asked for nor shown.
 */
export async function searchFonts(engine: () => Promise<Engine>, query: string, on: (found: FoundFont[], p: SearchProgress) => void = () => undefined, o: SearchOpts = {}): Promise<FoundFont[]> {
  const typed = query.replace(/\s+/g, ' ').trim().slice(0, 80); const p: SearchProgress = { asked: 0, answered: 0, total: 0, checks: [], failed: 0, offline: false, done: false };
  const by = new Map<string, FoundFont>(); const max = o.max ?? 80; const gone = (): boolean => o.signal?.aborted === true;
  const result = (): FoundFont[] => sort([...by.values()]).slice(0, max).map((x) => ({ ...x, names: [...x.names], places: [...x.places] }));
  let timer: ReturnType<typeof setTimeout> | null = null; let toldAt = -Infinity;
  const tell = (now = false): void => {
    if (gone() || (timer && !now)) return; const wait = now ? 0 : toldAt + TELL_MS - Date.now();
    if (wait > 0) { timer = setTimeout(() => { timer = null; tell(true); }, wait); return; } if (timer) { clearTimeout(timer); timer = null; } toldAt = Date.now();
    try { on(result(), { ...p, checks: [...p.checks] }); } catch { /* the page's */ }
  };
  const finish = (): FoundFont[] => { p.done = true; if (timer) { clearTimeout(timer); timer = null; } tell(true); return result(); };
  if (!normFamily(typed) || isBlocked(typed)) return finish();

  const E = await engine(); const ways = [...new Set([typed, ...aliasesOf(typed), ...namesOf(typed)])]; const as = ways.map(typedAs); const near = (x: { name: string; w?: string; k?: string[] }): number => Math.max(...as.map((t) => nearTo(t, x))); const rel = (name: string): number => near({ name });
  /** A family taken into the results (or its place added to it). */
  const put = (name: string, score: number, place: FoundPlace | null, more: Partial<FoundFont> = {}): void => {
    if (isBlocked(name)) return; let key = normFamily(name); if (!key) return;
    if (!by.has(key)) { const other = [...aliasesOf(name), ...namesOf(name)].map(normFamily).find((k) => by.has(k)); if (other) key = other; }
    const x: FoundFont = by.get(key) ?? { key, family: name, names: [], places: [], weights: [], italic: false, scripts: [], licenceKind: 'unknown', score: 0 }; by.set(key, x);
    if (!x.look) { const l = openLook(name)?.look ?? lookOfName(name); if (l.sure >= 0.5) x.look = l; }
    // (Shown as its best writer writes it: with its spaces, without a weight or a mark of the site's.)
    if (name !== x.family) { const better = bestName([x.family, name]) === readable(name) && name.length <= x.family.length + 2 && !/[-_]/.test(name) && (/[-_]/.test(x.family) || (/\s/.test(name) && !/\s/.test(x.family))); if (normFamily(name) !== normFamily(x.family) || better) { if (better) x.family = name; else if (!x.names.includes(name)) x.names.push(name); } }
    x.score = Math.max(x.score, score); if (more.kind) x.kind = true; if (more.here) x.here = [...(x.here ?? []), ...more.here];
    if (!place) return; const had = x.places.find((y) => y.source === place.source);
    if (had) { if (place.weights) had.weights = [...new Set([...(had.weights ?? []), ...place.weights])].sort((a, b) => a - b); } else x.places.push(place);
    if (place.weights) x.weights = [...new Set([...x.weights, ...place.weights])].sort((a, b) => a - b); if (place.italic) x.italic = true;
    if (place.faces) x.faces = Math.max(x.faces ?? 0, place.faces); for (const s of place.scripts ?? []) if (!x.scripts.includes(s)) x.scripts.push(s);
    if (place.size && !x.size) x.size = place.size; if (place.category && !x.category) x.category = place.category;
    if (place.licence && !x.licence) { x.licence = place.licence; x.licenceKind = licenceKind(place.licence); }
  };
  const placeOf = (d: SourceDef, f: Offered, listed?: number): FoundPlace => { const { apart, w, k, ...a } = f; void apart; void w; void k; return { ...a, source: d.id, label: d.label, ...(listed ? { listed } : {}) }; };
  const take = (d: SourceDef, fonts: Offered[], listed?: number): number => { let n = 0; for (const f of fonts) { const s = near(f); if (s <= 0) continue; n = Math.max(n, s); put(f.name, s, placeOf(d, f, listed)); } return n; };

  // ---- what is known without asking
  for (const f of await E.d.store.here().catch(() => [])) { const hit = f.names.map((n) => ({ n, s: rel(n) })).sort((a, b) => b.s - a.s)[0]; if (hit?.s > 0) put(readable(hit.n) ?? hit.n, hit.s, null, { here: [{ ref: f.ref ?? '' }] }); }
  for (const f of (await o.installed?.().catch(() => [])) ?? []) { const hit = f.names.map((n) => ({ n, s: rel(n) })).sort((a, b) => b.s - a.s)[0]; if (hit?.s > 0) put(hit.n, hit.s, null, { here: [{ ref: f.ref, computer: true }] }); }
  const { ask: all } = plan(typed, undefined, E.d.prefs(), E.d.sources, E.stats, true); const on1 = o.sources ? all.filter((d) => o.sources!.includes(d.id)) : all; const listed = on1.filter((d) => E.lists.whole(d));
  for (const d of listed) { const k = E.lists.whole(d)!; take(d, k.items!, k.at); }
  // (A catalogue's own family is whole at its first copy; its list may be another source's, whose files are split.)
  const copies = new Map<string, SourceDef>(); for (const d of on1) if (d.copyOf && !copies.has(d.copyOf)) copies.set(d.copyOf, d);
  for (const d of listed) if (d.allOf && copies.has(d.allOf)) { const k = E.lists.whole(d)!; take(copies.get(d.allOf)!, k.items!.filter((x) => !x.apart), k.at); }
  // (Fixed tables read: the makers' repositories by all their names; one that knows single families by those alone. A
  // source that builds an address from any name knows nothing.)
  for (const d of on1) {
    if (d.kind !== 'index' || !d.direct) continue; const groups: string[][] = [];
    try {
      if (d.table) { tapNames((n) => groups.push(n), () => d.direct!(typed)); for (const g of groups) { const f = bestName(g); const s = f ? Math.max(...g.map(rel)) : 0; if (f && s > 0) put(f, s, { source: d.id, label: d.label, name: g[0] }); } }
      else if (!d.direct('Qzvx Kolm') && !d.direct('Noto Qzvx') && d.direct(typed)?.files.length) put(readable(typed) ?? typed, 1, { source: d.id, label: d.label, name: typed });
    } catch { /* not a name for it */ }
  }
  // (A kind typed instead of a name: the well-known open fonts of that kind, with the places the lists know.)
  const words = typed.split(/\s+/); const hand = handTyped(typed); const look = lookOfName(typed, hand);
  if (words.every((w) => KIND_WORD.test(plainWord(w)) || KIND_WORD.test(w)) && tellsLook(look, hand)) nearestOpen(look, hand, undefined, 24, typed).forEach((x, i) => { put(x.family, 0.45 - i * 0.005, null, { kind: true }); for (const d of listed) { const f = named(E.lists.whole(d)!, x.family).find((y) => normFamily(y.name) === normFamily(x.family)); if (f) put(x.family, 0, placeOf(d, f, E.lists.whole(d)!.at)); } });

  // ---- the sources asked
  const seen = new Set<string>(); const jobs = on1.filter((d) => { if (E.lists.whole(d) || d.table) return false; if (d.copyOf) { if (on1.some((x) => x.allOf === d.copyOf && E.lists.whole(x)) || (seen.has(d.copyOf) && seen.has(`${d.copyOf}2`))) return false; seen.add(seen.has(d.copyOf) ? `${d.copyOf}2` : d.copyOf); } if (d.kind === 'index') { try { return [typed, ...ways, ...askNames(typed)].some((n) => d.first(n) !== null); } catch { return false; } } return true; });
  p.total = jobs.length; tell(true); if (gone()) return result();
  if (!jobs.length) return finish(); if (!E.allowed() || !E.d.prefs().enabled) { p.offline = !E.allowed(); return finish(); }
  const t0 = Date.now(); const over = (): boolean => gone() || p.offline || Date.now() - t0 > CAP_MS; const net = E.line();
  const guard: Pick<Net, 'text'> = { text: (u) => (over() ? Promise.reject(new Error('stopped')) : net.text(u)) };
  // (Without a mark, an article, a cut or a weight first — «Khobar» for «AF_El Khobar» finds more than the name whole —, then as typed.)
  const asks = (() => { const l = askNames(typed); const word = l.find((x) => !/(^|[\s_-])(el|al)[\s-]/i.test(x)); const first = l.length > 1 ? [word ?? l[1], l[0]] : [l[0]]; return [...new Set([...first, ...aliasesOf(typed).slice(0, 1)])].slice(0, 2); })();
  const one = async (d: SourceDef): Promise<void> => {
    const origin = E.d.origins[d.id] ?? d.origin; const host = new URL(origin).host.toLowerCase(); const hosts = new Set([host, ...d.hosts.map((h) => h.toLowerCase())]);
    const check = (): void => { if (!p.checks.some((x) => x.host === host)) p.checks.push({ source: d.id, label: d.label, host }); };
    if (E.q.paused(host)) { check(); return; } let best = 0;
    for (const name of asks) {
      let at = d.kind === 'index' ? d.first(name) : d.kind === 'catalogue' ? d.list(name) : d.search(name, 1); const steps = d.kind === 'index' ? Math.min(d.steps ?? 3, 3) : 1;
      for (let n = 0; at !== null && n < steps && !over(); n++) {
        const a = await get(new URL(at, origin).href, hosts, (u) => guard.text(u)); at = null;
        if (!a.ok) { if (a.out.result === 'offline' && !E.d.online()) p.offline = true; else if (!gone()) p.failed++; return; }
        // (Only a site's own page has a check for the user to pass; an index that refuses is just not answering.)
        if (isChallenge(a.r.status, a.r.body, a.r.headers, d.kind === 'catalogue' ? 'data' : 'page')) { if (d.kind === 'index' || d.kind === 'catalogue') { p.failed++; return; } E.q.pause(host, a.url); check(); return; }
        if (a.r.status !== 200 && a.r.status !== 404) { p.failed++; return; }
        const x = offeredIn(d, { status: a.r.status, body: a.r.body }, name, n, a.url); if (over()) return;
        best = Math.max(best, take(d, x.fonts)); if (x.itself && best < 0.7 + 0.3 * STRONG) { put(readable(name) ?? name, rel(name) || 0.9, { source: d.id, label: d.label, name, ...(x.fonts.find((f) => normFamily(f.name) === normFamily(name)) ?? {}) }); best = 1; }
        if (x.more) at = x.more;
      }
      if (best > 0 || samePage(d) || over()) return;
    }
  };
  let i = 0; await Promise.race([Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, async () => { while (i < jobs.length && !over()) { const d = jobs[i++]; p.asked++; const was = by.size; await one(d).catch(() => { p.failed++; }); p.answered++; tell(by.size !== was && was === 0); } })), new Promise<void>((r) => { if (gone()) r(); else o.signal?.addEventListener('abort', () => r(), { once: true }); })]);
  return gone() ? result() : finish();
}
