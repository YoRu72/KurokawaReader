// The extensions as the reader sees them: one row for each, with the sources inside it (one per language, or several
// sites); found by name, site or language; pinned, ordered and switched off through the settings of the profile.
import type { EngineSource } from './engine';
import { langTag, UNKNOWN } from './lang';
import type { Lang } from './types';

export interface Extension {
  pkg: string; name: string; /** Other names its sources go by. */ also: string[]; version: number; repo: string; icon?: string; home: string; host: string;
  warning: EngineSource['warning']; ownServer: boolean; supported: boolean; why?: string; prefs: boolean;
  /** Its languages without their region, each once; empty: it does not say, or has all of them. */ langs: Lang[]; sources: EngineSource[];
}
export const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const base = (l: string): Lang => { const t = langTag(l); return t === UNKNOWN ? t : t.split('-')[0]; };
const WORST = { safe: 0, mixed: 1, adult: 2 } as const;

/** One entry per extension, in the order they came. A source that is for adults in an extension that is not wholly so
 *  leaves the extension itself where it is. */
export function extensionsOf(sources: readonly EngineSource[]): Extension[] {
  const by = new Map<string, EngineSource[]>(); for (const s of sources) { const l = by.get(s.pkg); if (l) l.push(s); else by.set(s.pkg, [s]); }
  return [...by].map(([pkg, list]) => {
    // (Three servers of one kind are «Kavita (1)», «Kavita (2)»…: the extension is «Kavita».)
    const a = list[0], names = [...new Set(list.map((s) => s.name.replace(/\s*\(\d+\)$/, '').trim() || s.name))]; const langs = new Set(list.map((s) => base(s.lang)));
    return { pkg, name: names[0], also: names.slice(1), version: a.version, repo: a.repo, icon: list.find((s) => s.icon)?.icon, home: a.home, host: hostOf(a.home), warning: list.reduce<EngineSource['warning']>((w, s) => (WORST[s.warning] > WORST[w] ? s.warning : w), 'safe'), ownServer: list.some((s) => s.ownServer), supported: list.some((s) => s.supported), why: list.find((s) => !s.supported)?.why, prefs: list.some((s) => s.prefs), langs: langs.has(UNKNOWN) ? [] : [...langs], sources: list };
  });
}

/* ---------- found by words ---------- */
const fold = (s: string): string => s.normalize('NFKD').replace(/[\p{M}ـ]/gu, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
/** The extensions that answer the words, the best first: a name that begins so, then a word of it, then anywhere in it,
 *  its site, its language (`langWords`: a language's names, in its own words and the app's). */
export function findExtensions(list: readonly Extension[], q: string, langWords: (l: Lang) => string): Extension[] {
  const words = fold(q).split(/\s+/).filter(Boolean); if (!words.length) return [...list]; const said = new Map<Lang, string>();
  const lang = (l: Lang): string => { let v = said.get(l); if (v === undefined) said.set(l, (v = fold(langWords(l)))); return v; };
  const rank = (e: Extension): number => {
    let sum = 0; const names = [e.name, ...e.also].map(fold);
    for (const w of words) {
      const r = names.some((n) => n.startsWith(w)) ? 0 : names.some((n) => n.split(/[\s\-_.()[\]/]+/).some((p) => p.startsWith(w))) ? 1 : names.some((n) => n.includes(w)) ? 2 : fold(e.host).includes(w) ? 3 : e.langs.some((l) => l === w || (w.length > 1 && lang(l).split(' ').some((p) => p.startsWith(w)))) ? 4 : -1;
      if (r < 0) return -1; sum += r;
    }
    return sum;
  };
  return list.map((e, i) => ({ e, i, r: rank(e) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.e);
}

/* ---------- groups ---------- */
// (One collator for all: with options, `localeCompare` makes its own for every pair, and there are 1,900 names.)
const byWord = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
export interface ExtGroup { key: string; kind: 'pinned' | 'own' | 'lang' | 'many' | 'cannot'; lang?: Lang; items: Extension[] }
/** Pinned ones first, then the reader's own servers, the languages they read in, those with several languages, every other
 *  language (the most extensions first), and at the end those that cannot run here. Each extension stands in one place. */
export function groupExtensions(list: readonly Extension[], o: { langs: readonly Lang[]; pinned: readonly string[] }): ExtGroup[] {
  const g = new Map<string, ExtGroup>(); const to = (key: string, kind: ExtGroup['kind'], e: Extension, lang?: Lang): void => { const x = g.get(key); if (x) x.items.push(e); else g.set(key, { key, kind, lang, items: [e] }); };
  const place = pinPlace(o.pinned);
  for (const e of list) {
    if (!e.supported) to('cannot', 'cannot', e); else if (place(e) >= 0) to('pinned', 'pinned', e); else if (e.ownServer) to('own', 'own', e);
    else if (e.langs.length === 1) to(e.langs[0], 'lang', e, e.langs[0]); else to('many', 'many', e);
  }
  g.get('pinned')?.items.sort((a, b) => place(a) - place(b));
  const byName = (a: Extension, b: Extension): number => byWord.compare(a.name, b.name); for (const x of g.values()) if (x.kind !== 'pinned') x.items.sort(byName);
  const mine = o.langs.map(base); const rank = (x: ExtGroup): number => (x.kind === 'pinned' ? 0 : x.kind === 'own' ? 1 : x.kind === 'cannot' ? 1000 : x.kind === 'many' ? 100 : mine.includes(x.lang!) ? 10 + mine.indexOf(x.lang!) : 500);
  return [...g.values()].sort((a, b) => rank(a) - rank(b) || b.items.length - a.items.length || (a.lang ?? '').localeCompare(b.lang ?? ''));
}

/* ---------- pinned, on and off (kept by source, as the rest of the section asks) ---------- */
const pinPlace = (pins: readonly string[]) => { const at = new Map(pins.map((id, i) => [id, i])); return (e: Extension): number => { let n = -1; for (const s of e.sources) { const i = at.get(s.id); if (i !== undefined && (n < 0 || i < n)) n = i; } return n; }; };
export const isPinned = (e: Extension, pins: readonly string[]): boolean => e.sources.some((s) => pins.includes(s.id));
export const isOn = (e: Extension, off: readonly string[]): boolean => e.supported && e.sources.some((s) => !off.includes(s.id));
const without = (ids: readonly string[], e: Extension): string[] => { const own = new Set(e.sources.map((s) => s.id)); return ids.filter((x) => !own.has(x)); };
export const setPinned = (pins: readonly string[], e: Extension, on: boolean): string[] => (on ? [...without(pins, e), ...e.sources.map((s) => s.id)] : without(pins, e));
/** Switched on again, all its languages come back; one of them is switched with `setSourceOn`. */
export const setOn = (off: readonly string[], e: Extension, on: boolean): string[] => (on ? without(off, e) : [...without(off, e), ...e.sources.map((s) => s.id)]);
export const setSourceOn = (off: readonly string[], id: string, on: boolean): string[] => [...off.filter((x) => x !== id), ...(on ? [] : [id])];
/** The pinned extensions in a new order: the ids of any that are not here now (a repository switched off) stay behind. */
export const orderPins = (pins: readonly string[], order: readonly Extension[]): string[] => { const ids = order.flatMap((e) => e.sources.map((s) => s.id)); const has = new Set(ids); return [...ids, ...pins.filter((x) => !has.has(x))]; };

/** For one that cannot run here: another that reads the same site, or goes by the same name in the same language. */
export function insteadOf(e: Extension, all: readonly Extension[]): Extension | undefined {
  const plain = (s: string): string => fold(s).replace(/[^\p{L}\p{N}]/gu, '').replace(/(?:scans?|scanlations?|manga|toons?)$/, ''); const n = plain(e.name); const here = all.filter((x) => x.supported && x.pkg !== e.pkg);
  return here.find((x) => !!e.host && x.sources.some((s) => hostOf(s.home) === e.host)) ?? here.find((x) => n.length > 3 && plain(x.name) === n && x.langs.some((l) => e.langs.includes(l)));
}
