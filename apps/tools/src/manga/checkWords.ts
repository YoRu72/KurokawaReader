import { getLang, localDigits, t } from '../i18n';
import type { EngineCheck, EngineStopped } from './engine';
import { checkAt } from './siteCheck';

type Key = Parameters<typeof t>[0];
const ASKS: Record<EngineCheck['asks'], Key> = {
  browser: 'mangaAskBrowser', work: 'mangaAskWork', tap: 'mangaAskTap', tick: 'mangaAskTick', pictures: 'mangaAskPictures', slide: 'mangaAskSlide', code: 'mangaAskCode', hold: 'mangaAskHold', other: 'mangaAskOther',
};
export const checkText = (c: EngineCheck | undefined): string => (c && ASKS[c.asks] ? t(ASKS[c.asks]) : '');
export function siteLine(site: string, c = checkAt(site)): string {
  return t(c?.who === 'self' ? 'mangaSiteSelf' : c?.who === 'either' ? 'mangaSiteEither' : 'mangaSiteLine', { site: `\u2068${site}\u2069` });
}
export function stoppedText(s: Pick<EngineStopped, 'why' | 'until'>, now = Date.now()): string {
  if (s.why === 'limited') {
    const at = new Date(s.until ?? now), today = at.toDateString() === new Date(now).toDateString();
    return t('mangaNoLimited', { time: `\u2068${localDigits(at.toLocaleString(getLang(), { ...(today ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' }))}\u2069` });
  }
  return t(s.why === 'locked' ? 'mangaNoLogin' : s.why === 'country' ? 'mangaNoCountry' : 'mangaNoRefused');
}
