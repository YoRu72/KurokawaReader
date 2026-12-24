// Why a page, or a chapter's list of pages, is not there, in a few words: the reader's and the preview's.
import { t } from '../../i18n';
import type { PageError } from '../../manga/chapterPages';
import { iso, type Key } from './readerUi';

const WORDS: Record<PageError['why'], [Key, Key | null]> = {
  offline: ['mrOffline', 'mrOfflineNote'], silent: ['mrSilent', null], 'needs-page': ['mrNeedsPage', null], limited: ['mrLimited', 'mrLimitedNote'], locked: ['mrLockedAt', null], gone: ['mrGone', null], expired: ['mrGone', null], network: ['mrNetwork', null], source: ['mrSourceBad', null], unreadable: ['mrUnreadable', null] };
/** `name`: the extension it was asked of, when it is known. */
export function pageWhy(e: PageError, name?: string): { title: string; note: string | null } { const a = iso(name ?? t('mrThisExt')), [title, said] = WORDS[e.why], note = said ?? (e.why === 'source' && e.detail.why ? e.detail.why === 'country' ? 'mangaNoCountry' : 'mangaNoRefused' : null); return { title: t(title, { a }), note: note ? t(note, { a }) : null }; }
/** The site that wants to be seen, by its address. */
export function siteOf(e: PageError, name = ''): string { try { return new URL(e.detail.url ?? '').hostname.replace(/^www\./, ''); } catch { return name; } }
