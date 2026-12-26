import { localDigits, t } from '../../i18n';
import { leftAlone, type RunState } from '../../manga/updates';

type Key = Parameters<typeof t>[0];
export function leftWords(s: RunState, here: (work: string) => boolean): string {
  const { n, why } = leftAlone(s, here); if (!n) return ''; const say = (x: string): string => t(`mlSkip_${x}` as Key), num = (x: number): string => localDigits(x);
  return [t('mgdLeftOut', { n: num(n) }), ...why.map(([x, k]) => (why.length > 1 ? t('mgdLeftWhy', { why: say(x), n: num(k) }) : say(x)))].join(' · ');
}
