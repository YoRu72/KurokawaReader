// Whether the device is short of space, and the quiet line the Downloads page shows then: at most once a week when put
// away, and only when watched episodes could give some back.
import { h, icon, iconButton } from '../ui/dom';
import { t, formatBytes } from '../i18n';
import { navigate } from '../router';

const GB = 1024 ** 3; const KEY = 'kt.lowSpace.off'; const WEEK = 7 * 86_400_000;
/** Short: under 3 GB left, or under 8 GB where the episodes alone hold more than twice that. Unknown (−1) is not short. */
export const isShort = (free: number, held: number): boolean => free >= 0 && (free < 3 * GB || (free < 8 * GB && held > 2 * free));
/** Worth saying: short, and at least 300 MB could come back. */
export const worthSaying = (free: number, held: number, watched: number, offAt: number, now: number): boolean => isShort(free, held) && watched >= 0.3 * GB && now - offAt > WEEK;

export async function lowSpaceNote(): Promise<HTMLElement | null> {
  const off = Number(localStorage.getItem(KEY) ?? 0); if (Date.now() - off < WEEK) return null;
  const [{ freeSpaceAt }, { getSettings }] = await Promise.all([import('../archives'), import('../settings')]); const free = await freeSpaceAt(getSettings().downloadDir || ''); if (free < 0 || free > 8 * GB) return null;
  const [{ onDevice }, { sweepable }] = await Promise.all([import('./onDevice'), import('./removeEps')]); const list = await onDevice({ quick: true }); const sum = (xs: { size: number }[]) => xs.reduce((n, x) => n + x.size, 0); const watched = sum(list.filter(sweepable));
  if (!worthSaying(free, sum(list), watched, off, Date.now())) return null;
  // (A phone: the button on a line of its own under the words, the X beside them.)
  const pc = document.documentElement.classList.contains('pc'); const el = h('p', { class: 'hint engine-note low-space', role: 'status' }, icon('storage'), h('span', { class: 'grow', dir: 'auto', style: { flexBasis: '200px' } }, t('spcLow', { free: formatBytes(free), size: formatBytes(watched) })),
    h('button', { type: 'button', class: 'btn tonal small', style: pc ? {} : { order: '1', marginInlineStart: '26px' }, onclick: () => navigate('/space') }, t('spcTitle')), iconButton('close', t('dismiss'), () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* full */ } el.remove(); }));
  return el;
}
