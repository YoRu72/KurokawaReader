// What a check left out on purpose, in one line under «No new chapters»: how many works, and by which rule.
import { localDigits, t } from '../../i18n';
import { leftAlone, type RunState } from '../../manga/updates';

type Key = Parameters<typeof t>[0];
/** '' when it asked for all of them. `here`: works that may be counted. */
export function leftWords(s: RunState, here: (work: string) => boolean): string {
  const { n, why } = leftAlone(s, here); if (!n) return ''; const say = (x: string): string => t(`mlSkip_${x}` as Key), num = (x: number): string => localDigits(x);
  return [t('mgdLeftOut', { n: num(n) }), ...why.map(([x, k]) => (why.length > 1 ? t('mgdLeftWhy', { why: say(x), n: num(k) }) : say(x)))].join(' · ');
}
