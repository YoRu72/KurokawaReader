// How many notices were not looked at yet: a number on the computer's bell, a dot on the phone's «≡» (the number stands
// at the row in there, navMenu.ts). Begun once the app is up (notify.ts startNotify).
import { localDigits, t } from '../i18n';
import { fresh, onTold } from '../notify/notify';
import { h } from '../ui/dom';

const count = (n: number): string => (n > 99 ? `${localDigits(99)}+` : localDigits(n));
export const freshCount = (): string => { const n = fresh().length; return n ? count(n) : ''; };
function draw(): void {
  const n = freshCount(); const bell = document.querySelector<HTMLElement>('.nav-rail .rail-notices'), more = document.querySelector<HTMLElement>('.bottom-nav .nav-more');
  for (const [b, cls] of [[bell, 'dl-n'], [more, 'nl-dot']] as const) {
    const pill = b?.firstElementChild; if (!b || !pill) continue; let el = pill.querySelector(`.${cls}`); if (!n) { el?.remove(); b.removeAttribute('aria-description'); continue; }
    if (!el) pill.append(el = h('span', { class: cls, 'aria-hidden': 'true' })); if (cls === 'dl-n') el.textContent = n; b.setAttribute('aria-description', `${t('unNotices')} · ${t('unNoticesN', { n })}`);
  }
}
let begun = false;
export function noticesBadge(): void { if (!begun) { begun = true; onTold(draw); window.addEventListener('kt-nav', draw); } draw(); }
