// What a check for new chapters tells besides its own page: a notice for each work, one more for the rest, and the number
// on the section's Updates tab. Nothing is told of works that may not be shown, and nothing to one who is looking at the
// page where it stands already.
import { t } from '../../i18n';
import { infoKey, type WorkInfo } from '../../manga/known';
import { keep } from '../../manga/keep';
import { categories, libraryPort } from '../../manga/library';
import { mayShow, onPolicyChange } from '../../manga/policy';
import type { Work } from '../../manga/types';
import { updatesView } from '../../manga/updateRows';
import { freshCount, notices, updatePrefs, updatesLog, type Found, type Notice } from '../../manga/updates';
import { fadeEdges, h, toast } from '../../ui/dom';
import { counted, num, nWorks, titleHow } from './libraryUi';

const MOST = 5;
export const newText = (s: { chapters: number; works: number }): string => `${counted(s.chapters, 'mlNewCh1', 'mlNewChN')} · ${nWorks(s.works)}`;
export const noticeText = (n: Pick<Notice, 'chapters' | 'numbers' | 'more'>): string => `${counted(n.chapters, 'mlNewCh1', 'mlNewChN')}${n.numbers.length ? ` · ${n.numbers.map((x) => num(x)).join(t('mlComma'))}${n.more > 0 ? '…' : ''}` : ''}`;
const looking = (): boolean => !document.hidden && /^#\/manga\/(library|updates)\b/.test(location.hash);
export async function tellNew(found: readonly Found[]): Promise<number> {
  const list = notices(found.filter((f) => f.rows.length), { title: titleHow() }); window.dispatchEvent(new Event('kt-manga-fresh')); if (!list.length || !updatePrefs.get().notify || looking()) return 0;
  const { note } = await import('../../tv/alerts'); const name = (n: Notice): string => `\u2068${n.title}\u2069`; const rest = list.slice(MOST), sum = (l: readonly Notice[]): { chapters: number; works: number } => ({ chapters: l.reduce((a, n) => a + n.chapters, 0), works: l.length });
  toast(list.length === 1 ? `${name(list[0])} · ${noticeText(list[0])}` : newText(sum(list)), 'info', 6000);
  for (const n of list.slice(0, MOST)) await note(`manga:${n.key}`, name(n), noticeText(n), '/manga/updates'); if (rest.length) await note('manga:rest', t('mgsUpdates'), newText(sum(rest)), '/manga/updates'); return list.length;
}
/** New chapters not looked at yet. */
export async function freshNow(): Promise<number> {
  const k = keep(), { seenAt, catsOut, groupsOut } = await updatesView(k), log = (await updatesLog(k)).filter((r) => r.f > seenAt); if (!log.length) return 0;
  const infos = new Map([...await k.some<WorkInfo>([...new Set(log.map((r) => infoKey(r.w)))])].map(([x, i]) => [x.slice(infoKey('').length), i])); const here = new Set(['', ...categories().map((c) => c.id)]), out = here.size > 1 ? (catsOut ?? []).filter((c) => here.has(c)) : []; return freshCount({ log, entries: libraryPort.all(), infos, seenAt, ...(out.length ? { cats: { in: [], out } } : {}), groupsOut, show: (w: Work) => mayShow({ ...w, mine: true }, 'library') });
}
/** The number on the tab, for as long as it stands there. */
export function freshBadge(tab: HTMLElement): () => void {
  const el = h('span', { class: 'mgs-fresh' }); let gone = false, timer = 0; const draw = async (): Promise<void> => { const n = await freshNow().catch(() => 0); if (gone) return; el.textContent = n > 99 ? `${num(99)}+` : num(n); el.setAttribute('aria-label', counted(n, 'mlNewCh1', 'mlNewChN')); const was = el.isConnected; if (n) { if (!was) tab.append(el); } else el.remove(); if (was !== el.isConnected && tab.parentElement?.classList.contains('pick-fade')) fadeEdges(tab.parentElement); };
  const soon = (): void => { clearTimeout(timer); timer = window.setTimeout(() => void draw(), 400); }; const off = [libraryPort.on!(soon), onPolicyChange(soon)]; window.addEventListener('kt-manga-fresh', soon); void draw();
  return () => { gone = true; clearTimeout(timer); for (const f of off) f(); window.removeEventListener('kt-manga-fresh', soon); };
}
