// A download's failure in words the reader can use: what the engines throw as raw English («yt-dlp made no file»,
// «Unsupported URL: …») said plainly in the page's language. The raw line is kept in the log and under the plain one.
import { t } from '../i18n';

/** The extractor (yt-dlp) ended with no file. */
export const NO_FILE = /made no file/i;
/** The extractor does not know the link. */
export const UNSUPPORTED = /unsupported url/i;
/** Failures of the extractor on a link that may be a plain file: the direct engine is tried once (downloads/fallback.ts). */
export const EXTRACTOR_MISS = /made no file|unsupported url|no video formats found|is not a valid url/i;
/** A certificate the engine would not accept (aria2's words, Java's, Node's). */
export const CERT = /certificate|SSL\/TLS handshake|x509|CERT_|PKIX|self.signed/i;
/** Whether the raw line is one the page should not show as it is (the DoH chain's own words). */
export const hideRaw = (raw: string): boolean => /DNS over HTTPS:/.test(raw) || CERT.test(raw);
const NAMES: Record<string, string> = { cloudflare: 'Cloudflare', google: 'Google', quad9: 'Quad9', adguard: 'AdGuard', 'adguard-unfiltered': 'AdGuard (unfiltered)', dnssb: 'DNS.SB', controld: 'Control D', wikimedia: 'Wikimedia DNS', dns4eu: 'DNS4EU' };
const providerName = (id: string): string => (id === 'custom' ? t('dohCustomName') : NAMES[id] ?? t('dohCustomName'));

/** The plain wording of a raw engine error, or null when it has none (it is shown as it is then). */
export function plainEngineError(raw: string): string | null {
  // (0.21 P9: the DNS-over-HTTPS chain's own failures, and a certificate the engine refused.)
  const blocked = /DNS over HTTPS: \S+ is blocked by (\S+)/.exec(raw); if (blocked) return t('errDohBlocked', { name: providerName(blocked[1]) });
  if (/DNS over HTTPS: no resolver answered/.test(raw)) return /not allowed/.test(raw) ? t('errDohNoneNoSystem') : t('errDohNone');
  if (CERT.test(raw)) return t('errCert');
  if (NO_FILE.test(raw)) return t('errExtractorNoFile');
  if (UNSUPPORTED.test(raw)) return t('errExtractorUnsupported');
  return null;
}

/** What a failed download's card says and offers next (D4): the engines' raw failures — the phone's («HTTP 403»,
 *  «incomplete», «Too many redirects», «No space left on device», Java's network messages), aria2's on a computer
 *  («… status=403 (22)», «Not enough disk space (9)»: its message and its code) — as one plain reason in the page's
 *  language, and the step that can help: a new link (the bytes here kept), another folder, the page in the browser,
 *  or trying again. `net`: failed for want of a connection (tried again by itself when the device is back online).
 *  Null: no plain wording (the raw line is shown, as before). A video page's download (`kind` 'video') fails in
 *  yt-dlp's words: those of the Add sheet (video/errors.ts), and — the site changed — yt-dlp's update as the step. */
export type FailStep = 'newUrl' | 'chooseFolder' | 'browser' | 'retry' | 'update' | 'signIn';
export interface Failure { text: string; /** For a card, whose line is cut after three rows: the reason and the fix in a few words. */ short?: string; step: FailStep; net?: boolean; /** Trying again as it is ends the same way (a sign-in, a country, a protected video): no «Try again» beside the step. */ noRetry?: boolean; /** The step goes on with the download by itself: on a card it stands alone («Try again» is on the download's page). */ own?: boolean }
export function failureOf(raw: string | undefined, kind?: string): Failure | null {
  if (!raw) return null;
  if (kind === 'video') { const v = videoFailure(raw); if (v) return v; }
  if (raw === 'page') return { text: t('errPageShort'), step: 'browser' };
  const aria = /\((\d+)\)\s*$/.exec(raw); const code = aria ? Number(aria[1]) : -1;
  const status = Number((/^HTTP (\d{3})$/.exec(raw) ?? /status=(\d{3})/.exec(raw) ?? [])[1] ?? 0);
  if (raw === 'noFolderAccess' || /EPERM|EACCES|Permission denied|Read-only file system/i.test(raw) || code === 16 || code === 18) return { text: t('failFolder'), step: 'chooseFolder' };
  if (/No space left|ENOSPC|disk space|not enough space|disk full|errno 28\b|os error 112/i.test(raw) || code === 9) return { text: t('failFull'), step: 'chooseFolder' };
  if (status === 401 || status === 403 || status === 410 || code === 24) return { text: t('failExpired'), step: 'newUrl' };
  if (status === 404 || code === 3) return { text: t('failGone'), step: 'newUrl' };
  if (status === 429 || status === 503 || code === 29) return { text: t('failBusy'), step: 'retry' };
  if (status >= 500) return { text: t('failServer'), step: 'retry' };
  if (/Too many redirects/i.test(raw) || code === 23) return { text: t('failRedirects'), step: 'retry' };
  if (/stalled|too slow/i.test(raw) || code === 5) return { text: t('failStalled'), step: 'retry' };
  // (aria2 puts the system's words after «cause:», in the system's language: its own first words are the ones read.)
  if (/incomplete|Premature EOF|unexpected end|closed early|Connection reset|broken pipe|Got EOF|Failed to (?:receive|send) data/i.test(raw) || code === 8) return { text: t('failCut'), step: 'retry' };
  if (/Unable to resolve host|UnknownHost|Name resolution|Network is unreachable|failed to connect|failed to establish connection|Connection refused|No route to host|timed out|timeout|Network problem/i.test(raw) || code === 19 || code === 6 || code === 2) return { text: t('failNet'), step: 'retry', net: true };
  if (/checksum|hash mismatch/i.test(raw) || code === 32) return { text: t('failChecksum'), step: 'retry' };
  if (code === 17 || /I\/O error|EIO/i.test(raw)) return { text: t('failFile'), step: 'chooseFolder' };
  const plain = plainEngineError(raw); return plain ? { text: plain, step: 'retry' } : null;
}

// (yt-dlp's table comes with the first failed video, not with the start: `videoWords()`, then the card is drawn again.)
let words: typeof import('../video/errors').videoError | null = null;
export const videoWordsReady = (): boolean => words !== null;
export const videoWords = async (): Promise<void> => { words ??= (await import('../video/errors')).videoError; };
/** yt-dlp's failure of a download, when it is one it names (a full disk, a folder, are the general ones above). */
function videoFailure(raw: string): Failure | null {
  if (raw === 'noFolderAccess' || /No space left|ENOSPC|disk space|not enough space|disk full|errno 28\b|os error 112|EACCES|EPERM|Permission denied/i.test(raw)) return null;
  if (NO_FILE.test(raw)) return { text: t('errExtractorNoFile'), step: 'update', own: true };
  if (!words) return null;
  const shell = (window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri' ? 'tauri' : window.kurokawaTools ? 'electron' : 'android';
  const e = words(raw, shell); if (e.kind === 'other') return null;
  const text = t(e.key as 'vErrOther');
  // (The person's turn: the site's own page or a sign-in there, never the same try again.)
  if (e.action === 'signIn') return { text, step: 'signIn', noRetry: true };
  if (e.kind === 'geo' || e.kind === 'drm' || e.kind === 'gone') return { text, step: 'browser', noRetry: true };
  if (e.kind === 'nameLong') return { text, step: 'chooseFolder', own: true };
  return { text, step: e.action === 'update' ? 'update' : 'retry', ...(e.action === 'update' ? { own: true } : {}), ...(e.action === 'update' && e.kind !== 'noStart' ? { short: t('vErrOutdatedShort') } : {}), ...(e.kind === 'network' || e.kind === 'timeout' ? { net: true } : {}) };
}

/** Back online: the downloads that failed for want of a connection tried again by themselves, once for each time the
 *  connection comes back (the engine's own waits end after its tries; this picks them up). */
let onlineWired = false;
export function retryWhenOnline(list: () => Promise<{ id: string; state: string; kind?: string; error?: string }[]>, resume: (id: string) => Promise<unknown>, said: (n: number) => void): void {
  if (onlineWired) return; onlineWired = true;
  window.addEventListener('online', () => { void list().then(async (xs) => { if (xs.some((x) => x.kind === 'video' && x.state === 'failed')) await videoWords().catch(() => undefined); const net = xs.filter((x) => x.state === 'failed' && failureOf(x.error, x.kind)?.net); let n = 0; for (const x of net) { try { await resume(x.id); n++; } catch { /* one at a time */ } } if (n) said(n); }).catch(() => undefined); });
}

/** Tasks begun by the direct fallback in this session (their log says so; the engine's own meta may not keep the mark). */
export const retried = new Set<string>();
export const wasRetried = (x: { id: string; meta?: { directRetry?: boolean } }): boolean => retried.has(x.id) || !!x.meta?.directRetry;
