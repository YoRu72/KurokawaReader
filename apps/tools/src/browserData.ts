// The app's browser, the page's side: its words and colours handed to the shell that draws it (the phone's
// KtBrowserActivity, the computer's browser.rs), and what it keeps — the choices for sites, the ad list's switch,
// bookmarks, history —, held by the shell (KtBrowserStore.java, browserstore.rs) and read or changed here for the
// Browser card in Settings and the Browse sheet. Loaded when the browser is opened or its card is shown.
import { ktPlugin } from './native';
import { t, getLang, localDigits, loadRest } from './i18n';

export type SiteRule = 'allow' | 'block' | 'ask';
export interface BrowserData { sites: { site: string; rule: 'allow' | 'block' }[]; adblock: boolean; bookmarks: { url: string; title: string; folder?: string }[]; folders: string[]; history: { url: string; title: string; at: number }[]; prefs: { engine?: string; bottom?: boolean } }
export type BrowserOp = { op: 'state' } | { op: 'rule'; site: string; rule: SiteRule } | { op: 'adblock'; on: boolean } | { op: 'unmark'; url: string } | { op: 'clearHistory' } | { op: 'putHistory'; list: BrowserData['history'] } | { op: 'pref'; key: 'engine' | 'bottom'; value: string | boolean };
/** The engines the shells know (KtBrowserBook.ENGINES, browserstore.rs), by their own sites' names; the first is the one until another is chosen. */
export const ENGINES: Record<string, string> = { 'duckduckgo.com': 'https://duckduckgo.com/?q=', 'google.com': 'https://www.google.com/search?q=', 'bing.com': 'https://www.bing.com/search?q=', 'search.brave.com': 'https://search.brave.com/search?q=', 'startpage.com': 'https://www.startpage.com/sp/search?query=', 'ecosia.org': 'https://www.ecosia.org/search?q=' };
export const engineOf = (d: BrowserData | null): string => ENGINES[d?.prefs.engine ?? ''] ?? ENGINES['duckduckgo.com'];
/** A page's name; without a title its site (KtBrowserNav.name, browsenav.rs name). */
export const pageName = (b: { url: string; title: string }): string => b.title || b.url.replace(/^[a-z]+:\/\/(www\.)?/i, '').split(/[/?#]/)[0];
type Door = { browserData?(o: BrowserOp): Promise<unknown> };
const door = (): Door | null => { const d = window.kurokawaTools as unknown as Door | undefined; if (d) return d.browserData ? d : null; const p = ktPlugin() as unknown as Door | null; return p?.browserData ? p : null; };
/** What the browser keeps, after `o` was done; null where the shell has no browser of its own (or an older one). */
export async function browserData(o: BrowserOp = { op: 'state' }): Promise<BrowserData | null> {
  const d = door(); if (!d) return null;
  const r = (await d.browserData!(o).catch(() => null)) as Partial<BrowserData> | null; if (!r || !Array.isArray(r.sites)) return null;
  return { sites: r.sites, adblock: r.adblock !== false, bookmarks: r.bookmarks ?? [], folders: r.folders ?? [], history: r.history ?? [], prefs: r.prefs ?? {} };
}

/** The site a typed address or host belongs to (KtWebRules.siteOf, popguard.rs site_of: the same rule, tests/data/navguard.tsv). */
export function siteOf(text: string): string {
  const h = text.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/^.*@/, '').replace(/(\]|^[^[\]]*?):\d+$/, '$1').replace(/\.+$/, '');
  if (!h || h.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return h;
  const p = h.split('.'); let keep = 2;
  if (p.length > 2 && [...p[p.length - 1]].length === 2 && /^(co|com|net|org|gov|edu|ac|or|ne|go|gob|nom|web|ltd|sch|id)$/.test(p[p.length - 2])) keep = 3;
  if (/\.(github\.io|gitlab\.io|pages\.dev|workers\.dev|vercel\.app|netlify\.app|web\.app|firebaseapp\.com|blogspot\.com|herokuapp\.com|onrender\.com|wordpress\.com|tumblr\.com|itch\.io|neocities\.org|surge\.sh|r2\.dev|b-cdn\.net|cloudfront\.net)$/.test(h)) keep = 3;
  return p.length <= keep ? h : p.slice(-keep).join('.');
}

/** The browser's words in the interface's language. */
function words(): Record<string, string> {
  return {
    address: t('bwAddress'), back: t('bwBack'), forward: t('bwForward'), reload: t('bwReload'), stop: t('bwStop'), grab: t('bwGrab'), grabHint: t('bwGrabHint'), close: t('bwClose'), menu: t('bwMenu'),
    tabs: t('bwTabs'), tabsN: t('bwTabsN'), closeTab: t('bwCloseTab'), newTab: t('bwNewTab'), newPrivate: t('bwNewPrivate'), private: t('bwPrivate'), privateHint: t('bwPrivateHint'), privateNone: t('bwPrivateNone'),
    bookmark: t('bwBookmark'), unbookmark: t('bwUnbookmark'), bookmarks: t('bwBookmarks'), noBookmarks: t('bwNoBookmarks'), history: t('bwHistory'), noHistory: t('bwNoHistory'), clearHistory: t('bwClearHistory'), remove: t('bwRemove'),
    find: t('bwFind'), findNone: t('bwFindNone'), prev: t('bwPrev'), next: t('bwNext'), closeFind: t('close'), desktop: t('bwDesktop'), adblock: t('bwAdblock'), adblockPc: t('bwAdblockPc'), blockedN: t('bwBlockedN'),
    thisSite: t('bwThisSite'), ruleAsk: t('bwRuleAsk'), ruleAllow: t('bwRuleAllow'), ruleBlock: t('bwRuleBlock'), sites: t('bwSites'),
    askOpen: t('bwAskOpen'), askLeave: t('bwAskLeave'), askApp: t('bwAskApp'), openHere: t('bwOpenHere'), openTab: t('bwOpenTab'), openApp: t('bwOpenApp'), noApp: t('bwNoApp'), dontOpen: t('bwDontOpen'),
    copy: t('bwCopy'), copied: t('bwCopied'), blockSite: t('bwBlockSite'), allowSite: t('bwAllowSite'), alsoBlocked: t('bwAlsoBlocked'), siteBlocked: t('bwSiteBlocked'),
    share: t('bwShare'), copyLink: t('bwCopyLink'), external: t('bwExternal'), download: t('bwDownload'), cookies: t('bwCookies'), cleared: t('bwCleared'), sent: t('bwSent'), blob: t('bwBlob'), pickFailed: t('bwPickFailed'),
    certTitle: t('bwCertTitle'), certBody: t('bwCertBody'), crashed: t('bwCrashed'), relinkStart: t('bwRelinkStart'), relinkNone: t('bwRelinkNone'), step: t('bwStep'), stepMissing: t('bwStepMissing'),
    dohTitle: t('bwDohTitle'), dohHint: t('bwDohHint'), dohOn: t('bwDohOn'), dohOff: t('bwDohOff'), dohTest: t('bwDohTest'), dohTesting: t('bwDohTesting'), dohIsOff: t('bwDohIsOff'), dohOk: t('bwDohOk'), dohFailed: t('bwDohFailed'), dohResolving: t('bwDohResolving'), dohReady: t('bwDohReady'),
    dohAuto: t('bwDohAuto'), dohForced: t('bwDohForced'), dohHidden: t('bwDohHidden'), dohDirect: t('bwDohDirect'), dohUnknown: t('bwDohUnknown'), dohProxy: t('bwDohProxy'), dohProxyOff: t('bwDohProxyOff'), dohSplit: t('bwDohSplit'), dohResolvers: t('bwDohResolvers'),
    dohNotAsked: t('bwDohNotAsked'), dohRecent: t('bwDohRecent'), dohRetry: t('bwDohRetry'), dohCert: t('bwDohCert'), dohNoProxy: t('bwDohNoProxy'),
    goOn: t('bwGoOn'), allTabs: t('bwAllTabs'), all: t('bwAll'), lastSites: t('bwLastSites'), startEmpty: t('bwStartEmpty'), startPage: t('bwStartPage'), movedTo: t('bwMovedTo'), privateN: t('bwPrivateN'), tabHere: t('bwTabHere'), closeOthers: t('bwCloseOthers'), closeAll: t('bwCloseAll'), closedTabs: t('bwClosedTabs'), reopenTab: t('bwReopenTab'), noTabs: t('bwNoTabs'), tabClosed: t('bwTabClosed'), tabsClosed: t('bwTabsClosed'), clearList: t('bwClearList'), openedTab: t('bwOpenedTab'), goTo: t('bwGoTo'), goToTab: t('bwGoToTab'), undo: t('bwUndo'), findMarks: t('bwFindMarks'), findHistory: t('bwFindHistory'), newFolder: t('bwNewFolder'), folder: t('bwFolder'), noFolder: t('bwNoFolder'), folderEmpty: t('bwFolderEmpty'), pagesN: t('bwPagesN'), rename: t('bwRename'), dropFolder: t('bwDropFolder'), dropFolderHint: t('bwDropFolderHint'), name: t('bwName'), edit: t('bwEdit'), editMark: t('bwEditMark'), save: t('bwSave'), url: t('pcAddress'), bookmarkIt: t('bwBookmarkIt'), marked: t('bwMarked'), removed: t('bwRemoved'), removeSite: t('bwRemoveSite'), today: t('bwToday'), yesterday: t('bwYesterday'), siteSheet: t('bwSiteSheet'), safe: t('bwSafe'), certBy: t('bwCertBy'), unsafe: t('bwUnsafe'), unsafeHint: t('bwUnsafeHint'), blockedTries: t('bwBlockedTries'), devices: t('bwDevices'), devicesOff: t('bwDevicesOff'), cookiesN: t('bwCookiesN'), clear: t('bwClear'), pasteGo: t('bwPasteGo'), openIt: t('bwOpenIt'), searchFor: t('bwSearchFor'), intoField: t('bwIntoField'), openPrivate: t('bwOpenPrivate'), picTab: t('bwPicTab'), picDownload: t('bwPicDownload'), picCopy: t('bwPicCopy'), picShare: t('bwPicShare'), grabPage: t('bwGrabPage'), textSize: t('bwTextSize'), smaller: t('bwSmaller'), larger: t('bwLarger'), usual: t('bwUsual'), barLow: t('bwBarLow'), settings: t('bwSettings'),
    nothingToPaste: t('nothingToPaste'), digits: localDigits('0123456789'), lang: getLang(),
  };
}
/** The theme's colours as plain #rrggbb: whatever a theme writes (a mix, a transparency) laid over the page's own. */
function look(): Record<string, string | boolean> {
  const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true });
  const probe = document.createElement('i'); probe.style.display = 'none'; document.body.append(probe);
  const px = (v: string, under: string): string => {
    probe.style.color = ''; probe.style.color = `var(${v})`; const css = getComputedStyle(probe).color; if (!g) return under;
    g.fillStyle = under; g.fillRect(0, 0, 1, 1); g.fillStyle = css; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('');
  };
  const bg = px('--md-surface', getComputedStyle(document.documentElement).colorScheme === 'light' ? '#ffffff' : '#000000');
  const dark = parseInt(bg.slice(1, 3), 16) * 3 + parseInt(bg.slice(3, 5), 16) * 6 + parseInt(bg.slice(5, 7), 16) < 1280;
  const out = { dark, rtl: document.documentElement.dir === 'rtl', bg, fg: px('--md-on-surface', bg), box: px('--md-surface-container', bg), high: px('--md-surface-container-highest', bg), muted: px('--md-on-surface-variant', bg), accent: px('--md-primary', bg), onAccent: px('--md-on-primary', bg), error: px('--md-error', bg) };
  probe.remove(); return out;
}
/** What goes with every «open the browser»: its words and its colours. */
export async function browserDress(): Promise<{ words: Record<string, string>; look: Record<string, string | boolean> }> { await loadRest(); return { words: words(), look: look() }; }
