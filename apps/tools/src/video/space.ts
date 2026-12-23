// The room a video download needs, compared with what is free before it is added: its streams, the joined file beside
// them until they are deleted — for one video at a time —, and a little for the rest.
import { h, icon, openSheet } from '../ui/dom';
import { t, formatBytes } from '../i18n';
import { freeSpaceAt } from '../archives';

export interface Sized { video: { expect?: number; args?: string[] } }
const SPARE = 50 * 1024 * 1024;
const joined = (args?: string[]): boolean => { const i = (args ?? []).indexOf('-f'); return i >= 0 && !!args![i + 1]?.includes('+'); };
/** The bytes needed for `picks`; 0 when no size is known. */
export function videoNeed(picks: readonly Sized[] | null): number {
  const sizes = (picks ?? []).map((p) => ({ n: p.video.expect ?? 0, j: joined(p.video.args) })).filter((x) => x.n > 0); if (!sizes.length) return 0;
  return sizes.reduce((a, x) => a + x.n, 0) + Math.max(0, ...sizes.map((x) => (x.j ? x.n : 0))) + SPARE;
}
/** Room for them in `dir`: true at once when there is (or when nobody can tell), else the person is asked. */
export async function roomFor(picks: readonly Sized[], dir: string): Promise<boolean> {
  const need = videoNeed(picks); if (!need) return true;
  const free = await freeSpaceAt(dir).catch(() => -1); if (free < 0 || need <= free) return true;
  return new Promise((resolve) => {
    let done = false; const end = (v: boolean) => { if (done) return; done = true; resolve(v); sh.close(); };
    const sh = openSheet(t('failFull'), t('cancel'), { stack: true, onClose: () => end(false) });
    sh.el.dataset.act = 'no-room';
    sh.body.append(h('p', null, icon('storage'), ' ', t('vNoRoomBody', { need: formatBytes(need), free: formatBytes(free) })));
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'add-anyway', onclick: () => end(true) }, t('vAddAnyway')));
  });
}
