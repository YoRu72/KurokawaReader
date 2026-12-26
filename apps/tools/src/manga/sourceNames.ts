import { langTag } from './lang';
import { sourcesAllowed } from './policy';
import { mangaEngine, type EngineSource } from './engine';
import type { Iconed } from './iconKept';
import type { Lang } from './types';

export interface SourceName extends Iconed { name: string; lang: Lang }
const KEY = 'kt.manga.extNames', MAX = 400;
type Kept = Record<string, [name: string, lang: Lang, adult?: 0 | 1, pkg?: string, version?: number]>;
let kept: Kept | null = null; let live = new Map<string, EngineSource & { icon?: string }>();
const load = (): Kept => { if (!kept) { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); kept = j && typeof j === 'object' ? (j as Kept) : {}; } catch { kept = {}; } } return kept; };
const may = (s: Pick<EngineSource, 'warning'>): boolean => sourcesAllowed([s as EngineSource]).length > 0;

export function sourceName(id: string): SourceName | undefined {
  const sid = id.split('|', 1)[0], s = live.get(sid); if (s) return may(s) ? { name: s.name, lang: langTag(s.lang), pkg: s.pkg, version: s.version, ...(s.icon ? { icon: s.icon } : {}) } : undefined;
  const k = load()[sid]; return k && (!k[2] || may({ warning: 'adult' })) ? { name: k[0], lang: k[1], ...(k[3] ? { pkg: k[3], version: k[4] } : {}) } : undefined;
}
export async function learnSources(used: Iterable<string>, engine = mangaEngine()): Promise<boolean> {
  if (!engine) return false; let list: EngineSource[]; try { list = await engine.sources(); } catch { return false; }
  const ids = [...new Set([...used].map((x) => x.split('|', 1)[0]))], before = JSON.stringify(ids.map(sourceName)); live = new Map(list.map((s) => [s.id, s]));
  const all = load(); let changed = false;
  for (const id of ids) { const s = live.get(id); if (!s) continue; const now: Kept[string] = [s.name, langTag(s.lang), s.warning === 'adult' ? 1 : 0, s.pkg, s.version]; if (JSON.stringify(all[id]) !== JSON.stringify(now)) { delete all[id]; all[id] = now; changed = true; } }
  if (changed) { for (const k of Object.keys(all).slice(0, Math.max(0, Object.keys(all).length - MAX))) delete all[k]; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { } }
  return JSON.stringify(ids.map(sourceName)) !== before;
}
