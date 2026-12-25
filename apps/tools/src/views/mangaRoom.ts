// The room the manga section takes, as Settings says it in both places (Storage, Manga): how much of the number the reader
// chose, the choice, and what his library has beside it.
import { formatBytes, t } from '../i18n';
import { ROOMS, room, type Room } from '../manga/room';
import { h } from '../ui/dom';

/** (Round numbers: «1 GB», not «1.0 GB».) */
const name = (r: Room): string => formatBytes(r * 1024 * 1024).replace(/[.,\u066b][0\u0660](?=\s)/, '');
export const roomText = (bytes: number): string => t('stAppDataOf', { used: formatBytes(bytes), quota: name(room()) });
export const libraryText = (bytes: number): string => t('mgsLibRoomHint', { size: formatBytes(bytes) });
/** The three numbers side by side. `again`: the size has to be looked at anew. */
export const roomPick = (again: () => void): HTMLElement => h('div', { class: 'segmented st-room', role: 'radiogroup', 'aria-label': t('stCacheManga') }, ...ROOMS.map((r) => h('button', { type: 'button', role: 'radio', 'data-id': String(r), 'aria-checked': String(r === room()), 'aria-pressed': String(r === room()),
  onclick: (e: Event) => {
    if (r === room()) return; const own = e.currentTarget as HTMLElement;
    for (const b of own.parentElement!.children) for (const a of ['aria-checked', 'aria-pressed']) b.setAttribute(a, String(b === own));
    void import('../manga/tidy').then((m) => m.chooseRoom(r)).finally(again);
  } }, name(r))));
