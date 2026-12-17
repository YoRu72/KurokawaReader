// The rest of the icons (ui/iconsRest.ts) put into the table once fetched: i18n loadRest asks for them with the rest of
// the strings, so every screen but the first finds its icons here; ui/dom.ts icon() waits for them for a name not here.
import { PATHS } from './icons';
let p: Promise<void> | undefined; let done = false;
export const iconsDone = (): boolean => done;
export function loadIcons(): Promise<void> {
  return (p ??= import('./iconsRest').then((m) => { Object.assign(PATHS, m.rest); done = true; }, () => { p = undefined; }));
}
