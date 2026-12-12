// What the Subtitles page and the «Find subtitles» sheet share: the languages' names and their chooser, a source that
// did not answer shown for what it needs, and a result saved into the Subtitles folder.
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, getLang } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { getEngine } from '../engine';
import { ktPlugin, openExternal } from '../native';
import type { AddonEntry } from '../addons';
import { resolveLink, type SubResult, type SubQuery } from './search';

export const LANG_NAMES: Record<string, string> = { en: 'English', ar: 'العربية', ja: '日本語', ko: '한국어', zh: '中文', fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', it: 'Italiano', ru: 'Русский', tr: 'Türkçe', fa: 'فارسی', id: 'Indonesia', vi: 'Tiếng Việt', th: 'ไทย', nl: 'Nederlands', pl: 'Polski', sv: 'Svenska', he: 'עברית', hi: 'हिन्दी', ms: 'Melayu', el: 'Ελληνικά', ro: 'Română', hu: 'Magyar', cs: 'Čeština', uk: 'Українська', bg: 'Български', hr: 'Hrvatski', sr: 'Srpski', da: 'Dansk', fi: 'Suomi', no: 'Norsk', bn: 'বাংলা' };

/** A result downloaded into the Subtitles folder (named for the show, its episode, language and site). */
export async function saveSubtitle(r: SubResult, query: SubQuery, title?: string): Promise<void> {
  const { url, name } = await resolveLink(r, query);
  const base = `${title ?? r.title}${query.season ? ` S${String(query.season).padStart(2, '0')}` : ''}${r.episode ?? query.episode ? `E${String(r.episode ?? query.episode).padStart(2, '0')}` : ''} [${(r.language ?? 'xx').toUpperCase()}] ${r.site}`.replace(/[\\/:*?"<>|]+/g, ' ');
  const ext = r.archive ? `.${r.archive}` : /\.(srt|ass|ssa|vtt|sub)$/i.exec(name ?? url)?.[0] ?? '.srt';
  // (AN3-E) With the folder layout: into the show's Subtitles folder, named after the episode's file («<file>.<lang>.<ext>») so players pick it up.
  const meta0 = { anilistId: query.anilistId, imdbId: query.imdbId, title, season: query.season, episode: r.episode ?? query.episode } as NonNullable<import('../engine/types').Task['meta']>;
  const L = await import('../downloads/layoutRuntime'); const lay = L.layoutNow() && (query.anilistId || query.imdbId) ? await L.subsDirForMeta(meta0) : undefined;
  const epFile = lay && !r.archive ? await L.episodeFileName(meta0).catch(() => undefined) : undefined;
  const fileName = epFile ? (await import('../downloads/layout')).subName(epFile, r.language ?? 'und', ext) : undefined;
  const tk = await getEngine().add({ source: { url }, name: fileName ?? (name && !r.archive ? name : `${base}${ext}`), dir: lay ?? subsDir(), meta: { kind: 'subtitle', title, episode: r.episode ?? query.episode, season: query.season, anilistId: query.anilistId, imdbId: query.imdbId, addon: r.addon, archive: r.archive, lang: r.language } });
  void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, base));
}
const subsDir = (): string | undefined => { const d = getSettings().downloadDir; return d && !d.startsWith('content:') ? `${d.replace(/[\\/]$/, '')}/Subtitles` : undefined; };

export function langSheet(done: () => void): void {
  const sh = openSheet(t('subsLanguages'), t('close'), { stack: true });
  const cur = new Set(getSettings().subLangs);
  sh.body.append(h('div', { class: 'dest-list' }, ...Object.entries(LANG_NAMES).map(([code, name]) => h('label', { class: 'dest-row' + (cur.has(code) ? ' on' : '') }, h('input', { type: 'checkbox', checked: cur.has(code), onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) cur.add(code); else cur.delete(code); updateSettings({ subLangs: [...cur] }); } }), h('span', { class: 'name', dir: 'auto' }, name), h('small', { class: 'src' }, code)))));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); done(); } }, t('done')));
  void getLang;
}

/** A source that did not answer, shown for what it needs: its key (asked for there and then), a browser check
 *  passed once in the site's own window (the app then shares that window's cookies), or else the error. */
export function problemChip(chip: HTMLElement, a: AddonEntry, e: Error & { code?: string; site?: string }, again: () => void): void {
  chip.title = e.message;
  if (e.code === 'key') {
    chip.classList.add('needs'); chip.prepend(icon('key')); chip.append(h('small', null, ` ${t('subsNeedsKey')}`));
    chip.onclick = () => void import('../views/settings').then((m) => m.addonSettingsSheet([a], getLang(), { note: h('p', { class: 'hint' }, t('subsKeyHint', { name: a.name }), ' ', e.site ? h('a', { href: e.site, target: '_blank', rel: 'noopener' }, e.site.replace(/^https?:\/\//, '')) : ''), done: again }));
  } else if (e.code === 'check' && e.site) {
    chip.classList.add('needs'); chip.prepend(icon('shield')); chip.append(h('small', null, ` ${t('subsCheck')}`));
    chip.onclick = () => void siteCheck(e.site!, a.name).then(again);
  } else { chip.classList.add('failed'); chip.prepend(icon('alert')); chip.onclick = () => toast(e.message, 'error', 6000); }
}
/** The site opened in the app's own window (the phone's WebView, or a window of the computer app sharing its
 *  cookies) for the user to pass its check; resolves when the window is closed. */
export async function siteCheck(url: string, name: string): Promise<void> {
  const d = window.kurokawaTools as unknown as { siteWindow?(o: { url: string; title: string }): Promise<void> } | undefined;
  if (d?.siteWindow) { await d.siteWindow({ url, title: name }); return; }
  const p = ktPlugin() as unknown as { captureUrl?(o: { url: string; marker: string; title: string }): Promise<{ url: string | null }> } | null;
  if (p?.captureUrl) { toast(t('subsCheckHint')); await p.captureUrl({ url, marker: '\u0000never', title: name }); return; }
  void openExternal(url);
}
