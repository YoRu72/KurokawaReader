import { t } from '../../i18n';
import { adultOn, coverOf, onPolicyChange, type Asked, type Place } from '../../manga/policy';
import { forWhom, mark, markOf, onRated } from '../../manga/rating';
import { h } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';

type Veiled = HTMLElement & { __of?: { w: Asked; place: Place } };
const CSS = `[data-veil='blur'] img { filter: blur(var(--veil, 16px)) !important; } [data-veil='blur']:not(.mc-viewer) img { transform: scale(1.2); } [data-veil='none'] img { display: none !important; }
.mw-cover { --veil: 24px; } .mw-backdrop { --veil: 36px; } .mc-big { --veil: 40px; } .mc-viewer { --veil: 48px; } .mw-vols, .mw-art.tiny, .mr-cov { --veil: 12px; }
.mgd-cover { --veil: 9px; } .mgd-cover.in[data-veil='blur'] i { visibility: hidden; }`;
let on = false;
const set = (el: Veiled): 'show' | 'blur' | 'none' => { const { w, place } = el.__of!, how = coverOf(w, place); el.dataset.veil = how; return how; };
const again = (): void => { for (const el of document.querySelectorAll<Veiled>('[data-veil]')) if (el.__of) set(el); };
export function veil(el: HTMLElement, w: Asked, place: Place = 'library'): 'show' | 'blur' | 'none' {
  if (!on) { on = true; document.head.append(h('style', { id: 'veil-css' }, CSS)); onRated(again); onPolicyChange(again); }
  (el as Veiled).__of = { w, place }; return set(el as Veiled);
}

export function ageActs(w: Asked): { id: string; icon: string; label: string; run: () => void }[] {
  if (!adultOn()) return []; const was = markOf(w), now = forWhom(w);
  const to = (how: 'adult' | 'plain') => (): void => { mark(w, how); offerUndo(t(how === 'adult' ? 'mgsIsAdult' : 'mgsIsPlain'), () => mark(w, was), () => mark(w, how)); };
  return [...(now === 'adult' ? [] : [{ id: 'adult', icon: 'lock', label: t('mgsSetAdult'), run: to('adult') }]), ...(now === 'plain' ? [] : [{ id: 'plain', icon: 'shield', label: t('mgsSetPlain'), run: to('plain') }])];
}
