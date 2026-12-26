import { mayKeep } from '../../manga/gate';
import { jobFor } from '../../manga/jobs';
import { infoKey, isRead, marksIn, type WorkInfo } from '../../manga/known';
import { keep } from '../../manga/keep';
import { categories, libraryPort } from '../../manga/library';
import { coverOf, isAdult, mayShow, onPolicyChange } from '../../manga/policy';
import type { Work } from '../../manga/types';
import { updatesView } from '../../manga/updateRows';
import { freshCount, notices, updatePrefs, updatesLog, type Found, type LogRow } from '../../manga/updates';
import { activeId } from '../../library/profiles';
import { gone, teller, tell, type Note } from '../../notify/notify';
import { textOf } from '../../notify/words';
import { fadeEdges, h } from '../../ui/dom';
import { counted, num, nWorks, titleHow } from './libraryUi';

export const newText = (s: { chapters: number; works: number }): string => `${counted(s.chapters, 'mlNewCh1', 'mlNewChN')} · ${nWorks(s.works)}`;
export function noticesOf(found: readonly Found[]): Note[] {
  const last = (key: string): number => libraryPort.get(key)?.last?.at ?? 0;
  return notices(found.filter((f) => f.rows.length), { title: titleHow() }).sort((a, b) => last(b.key) - last(a.key)).map((n): Note => {
    const pic = coverOf({ ...n.work, mine: true }, 'notify') === 'show' && /^https:\/\//.test(n.work.cover ?? '') ? n.work.cover : undefined; const here = n.rows.every((r) => jobFor(n.work, r.k, r.l));
    return { kind: 'chapters', key: n.key, title: n.title, open: `/manga/work/${encodeURIComponent(n.key)}`, ...(pic ? { pic } : {}), ...(isAdult(n.work) ? { adult: true } : {}), items: n.rows.map((r) => ({ k: r.k, ...(r.n !== undefined ? { n: r.n } : {}), d: r })), acts: [{ id: 'read' }, { id: 'markRead' }, ...(here ? [] : [{ id: 'download' as const }]), { id: 'later' }] };
  });
}
export async function tellNew(found: readonly Found[]): Promise<number> {
  window.dispatchEvent(new Event('kt-manga-fresh')); const list = noticesOf(found); if (!list.length) return 0;
  void import('../../tv/webhooks').then((w) => (w.webhooksOn() && w.hookConfig().manga ? w.postItems(list.map((n) => ({ id: n.key, name: n.title, text: textOf(n), eps: (n.items ?? []).map((i) => i.k), ...(n.pic ? { poster: n.pic } : {}) }))) : undefined)).catch(() => undefined);
  if (!updatePrefs.get().notify) return 0; followRead(); await tell(list); return list.length;
}

let following = false;
export function followRead(): void {
  if (following) return; following = true; let timer = 0;
  const look = async (): Promise<void> => {
    for (const r of teller().book.of(activeId())) { if (r.n.kind !== 'chapters') continue;
      const e = libraryPort.get(r.n.key), work = e?.work ?? (r.n.items ?? []).map((i) => (i.d as LogRow | undefined)?.c).find(Boolean);
      if (!work || !mayKeep(work, 'notify')) { await teller().forget((x) => x.id === r.id); continue; } if (!e || r.st === 'seen') continue;
      const marks = marksIn(e.readKeys), read = new Set((r.n.items ?? []).filter((i) => isRead({ k: i.k, ...(i.n !== undefined ? { n: i.n } : {}), l: [], f: 0 }, marks)).map((i) => i.k)); if (read.size) await gone('chapters', r.n.key, read);
    }
  };
  const soon = (): void => { clearTimeout(timer); timer = window.setTimeout(() => void look().catch(() => undefined), 1200); }; libraryPort.on!(soon); onPolicyChange(soon); soon();
}
export async function freshNow(): Promise<number> {
  const k = keep(), { seenAt, catsOut, groupsOut } = await updatesView(k), log = (await updatesLog(k)).filter((r) => r.f > seenAt); if (!log.length) return 0;
  const infos = new Map([...await k.some<WorkInfo>([...new Set(log.map((r) => infoKey(r.w)))])].map(([x, i]) => [x.slice(infoKey('').length), i])); const here = new Set(['', ...categories().map((c) => c.id)]), out = here.size > 1 ? (catsOut ?? []).filter((c) => here.has(c)) : []; return freshCount({ log, entries: libraryPort.all(), infos, seenAt, ...(out.length ? { cats: { in: [], out } } : {}), groupsOut, show: (w: Work) => mayShow({ ...w, mine: true }, 'library') });
}
export function freshBadge(tab: HTMLElement): () => void {
  const el = h('span', { class: 'mgs-fresh' }); let gone = false, timer = 0; const draw = async (): Promise<void> => { const n = await freshNow().catch(() => 0); if (gone) return; el.textContent = n > 99 ? `${num(99)}+` : num(n); el.setAttribute('aria-label', counted(n, 'mlNewCh1', 'mlNewChN')); const was = el.isConnected; if (n) { if (!was) tab.append(el); } else el.remove(); if (was !== el.isConnected && tab.parentElement?.classList.contains('pick-fade')) fadeEdges(tab.parentElement); };
  const soon = (): void => { clearTimeout(timer); timer = window.setTimeout(() => void draw(), 400); }; const off = [libraryPort.on!(soon), onPolicyChange(soon)]; window.addEventListener('kt-manga-fresh', soon); void draw();
  return () => { gone = true; clearTimeout(timer); for (const f of off) f(); window.removeEventListener('kt-manga-fresh', soon); };
}
