// The settings as a list to search: Settings built once out of sight, each row's name, other words and page read from
// it, then let go. A find opens its page with the row in view, lit for a moment (as Settings' own search does).
import { settingsView } from './settings';
import { rowLabel, titleOf, lightUp, type PlayerSub } from './settingsGroups';
import { navigate } from '../router';

export interface SettingRow { label: string; more: string; where: string; sec: string }
const ROWS = '.card .row, .card .switch-row, .card label.field, .card .field, .card .addon-row';
const cardTitle = (c: HTMLElement): string => (c.querySelector(':scope > h3')?.textContent ?? '').trim();
function read(root: HTMLElement): SettingRow[] {
  const out: SettingRow[] = []; const had = new Set<string>();
  for (const r of root.querySelectorAll<HTMLElement>(ROWS)) {
    const c = r.closest<HTMLElement>('.card'); if (!c?.id || r.querySelector('.row, .switch-row') || r.closest('[hidden]:not(.card):not(.set-sub)')) continue;
    const label = rowLabel(r); const sub = r.closest<HTMLElement>('.set-sub')?.dataset.sub; const sec = c.id === 'player' && sub ? `player/${sub}` : c.id; const k = `${sec}|${label}`;
    if (!label || had.has(k)) continue; had.add(k);
    const where = [cardTitle(c), sub ? titleOf(sub as PlayerSub) : ''].filter(Boolean).join(' › ');
    out.push({ label, where, sec, more: `${where} ${r.dataset.keys ?? ''} ${(r.querySelector('.hint, small')?.textContent ?? '').slice(0, 200)}` });
  }
  return out;
}
let kept: Promise<SettingRow[]> | null = null;
/** The rows; `more` again when the player's own (filled a moment later) are in. */
export function settingRows(more: (rows: SettingRow[]) => void): Promise<SettingRow[]> {
  if (kept) return kept;
  const v = settingsView(); const now = read(v);
  kept = Promise.resolve(now);
  window.setTimeout(() => { const all = read(v); v.dispose?.(); if (all.length > now.length) { kept = Promise.resolve(all); more(all); } }, 1200);
  return kept;
}
/** (Another language, an add-on put in or taken out: read again next time.) */
export const dropSettingRows = (): void => { kept = null; };

/** The row's page, the row in the middle of it. */
export function openSetting(x: SettingRow): void {
  navigate(`/settings/${x.sec}`); const until = performance.now() + 5000; let seen = 0;
  const look = () => {
    if (!location.hash.startsWith('#/settings')) return;
    const r = [...document.querySelectorAll<HTMLElement>('.settings-view .card .row, .settings-view .card .switch-row, .settings-view .card .field, .settings-view .card .addon-row')].find((e) => e.getClientRects().length && rowLabel(e) === x.label);
    if (r) {
      for (let d = r.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
      // (Twice: a page that fills in from above moves it.)
      r.scrollIntoView({ block: 'center' }); if (!seen++) { lightUp(r); window.setTimeout(look, 350); } return;
    }
    if (performance.now() < until && !seen) window.setTimeout(look, 60);
  };
  window.setTimeout(look, 60);
}
