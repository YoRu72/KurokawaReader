// The small tags of a release beside its name (uncensored, coloured, official, a machine's …), the same on the manga's
// page and in the reader. What is said, and that 18+ words stand only while 18+ is on, is manga/verTags.ts.
import { getLang, t } from '../../i18n';
import { h } from '../../ui/dom';
import type { Lang } from '../../manga/types';
import { langTag, UNKNOWN } from '../../manga/lang';
import { versionTags, type VerTag } from '../../manga/verTags';
import type { Upload } from '../../manga/workRows';

const TAG: Record<VerTag, Parameters<typeof t>[0]> = { uncensored: 'mwTagUncensored', censored: 'mwTagCensored', colour: 'mwColour', 'fan-colour': 'mwEdFan', official: 'mwOfficial', fan: 'mwTagFan', digital: 'mwTagDigital', volume: 'mwTagVolume', raw: 'mwTagRaw', other: 'mwEdOther', machine: 'clsMT', paid: 'mwMaybePaid' };
/** `beside`: the other releases of the chapter; a group's own translation is only told apart from an official one there. */
export function tagsOf(u: Upload, beside: readonly Upload[] = []): VerTag[] {
  const of = (x: Upload, b: boolean): VerTag[] => versionTags({ edition: x.edition, marks: x.marks, groups: x.groups, open: x.access === 'open', ...(x.title ? { title: x.title } : {}) }, { beside: b }); return of(u, beside.some((x) => x !== u && of(x, false).includes('official')));
}
export const tagRow = (tags: readonly VerTag[], lang?: Lang): HTMLElement | null => (tags.length ? h('span', { class: 'rel-tags' }, ...tags.map((x) => (x === 'raw' ? rawTag(lang) : h('span', { class: `rel-tag ${x === 'official' ? 'good' : ''}` }, t(TAG[x]))))) : null);
/** «Raw», read out with the language it is in. */
export const rawTag = (lang?: Lang): HTMLElement => {
  let say = ''; try { if (lang && langTag(lang) !== UNKNOWN) say = `${t('mwTagRaw')}, ${new Intl.DisplayNames([getLang()], { type: 'language' }).of(langTag(lang).split('-')[0]) ?? lang}`; } catch { /* a language nobody has a name for */ }
  return h('span', { class: 'rel-tag raw', ...(say ? { title: say, role: 'img', 'aria-label': say } : {}) }, t('mwTagRaw'));
};
