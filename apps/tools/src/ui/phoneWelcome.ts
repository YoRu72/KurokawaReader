// The phone's first-run welcome (Android; a computer has its own: ui/firstrun.ts): one screen at the very first start —
// the app's language (Arabic picked in the first moment, not found later in Settings in English), access to the phone's
// videos asked with why (or «Continue without»: the Videos tab asks again when opened), and Start. Never shown to an
// install that was already used (its marks are there), nor under an automated browser unless a test asks for it.
import { h, icon } from './dom';
import { brandIcon } from './brandIcon';
import { t, LANGS, getLang, setLangPref, onLangChange, type Lang } from '../i18n';
import { ktPlugin, nativePlatform } from '../native';

const DONE = 'kt.welcome.done';
/** Marks an install that was used before this welcome existed: it is not shown there. */
const USED = ['kt.update.lastCheck', 'kr.lang', 'kt.videos.tab', 'kt.player.memory', 'kt.firstrun.done'];

export function shouldWelcome(): boolean {
  const w = window as unknown as { __KT_WELCOME_TEST__?: boolean };
  if (nativePlatform() !== 'android') return false;
  if (typeof navigator !== 'undefined' && navigator.webdriver && !w.__KT_WELCOME_TEST__) return false;
  try {
    if (localStorage.getItem(DONE)) return false;
    if (USED.some((k) => localStorage.getItem(k) !== null)) { localStorage.setItem(DONE, 'used'); return false; }
    return true;
  } catch { return false; }
}

type Plug = { mediaAccess?(o: { ask?: boolean }): Promise<{ granted: boolean; partial?: boolean }> };

/** The welcome over the page, once; → its element (null when it is not for this start). */
export function startWelcome(force = false): HTMLElement | null {
  if (!force && !shouldWelcome()) return null;
  document.querySelector('.firstrun')?.remove();
  const p = ktPlugin() as unknown as Plug | null;
  const el = h('div', { class: 'firstrun phone-welcome', role: 'dialog', 'aria-modal': 'true' });
  let access: 'idle' | 'busy' | 'granted' | 'partial' | 'denied' = 'idle';
  const close = () => { try { localStorage.setItem(DONE, String(Date.now())); } catch { /* private mode */ } off(); el.classList.add('leaving'); setTimeout(() => el.remove(), 220); };
  const ask = async () => {
    if (!p?.mediaAccess) { access = 'denied'; render(); return; }
    access = 'busy'; render();
    try {
      await p.mediaAccess({ ask: true });
      // (The system's question answered in its own window: looked at again until it says, a minute at most.)
      for (let k = 0; k < 60 && el.isConnected; k++) { const a = await p.mediaAccess({}).catch(() => null); if (a?.granted || a?.partial) { access = a.granted ? 'granted' : 'partial'; render(); return; } await new Promise((r) => setTimeout(r, 1000)); }
      access = 'denied';
    } catch { access = 'denied'; }
    render();
  };
  const render = () => {
    const text = access === 'granted' ? t('welcomeAccessGranted') : access === 'partial' ? t('welcomeAccessPartial') : access === 'denied' ? t('welcomeAccessDenied') : access === 'busy' ? t('checking') : t('welcomeAccessBody');
    el.replaceChildren(h('div', { class: 'fr-card' },
      h('div', { class: 'fr-hero' },
        h('div', { class: 'fr-badge' }, h('img', { src: brandIcon() || 'icons/icon.svg', alt: '', 'data-brand': '' })),
        h('div', { class: 'fr-hero-text' }, h('h1', null, t('welcomeTitle')), h('p', null, t('welcomeSub')))),
      h('div', { class: 'fr-field' }, h('span', { class: 'fr-label' }, t('welcomeLanguage')),
        h('div', { class: 'welcome-langs', role: 'radiogroup', 'aria-label': t('welcomeLanguage') }, ...LANGS.map(([c, n]) =>
          h('button', { type: 'button', role: 'radio', class: 'welcome-lang' + (c === getLang() ? ' on' : ''), 'aria-checked': String(c === getLang()), dir: 'auto', lang: c, onclick: () => setLangPref(c as Lang) }, c === getLang() ? icon('check') : null, n)))),
      h('section', { class: 'fr-tile' + (access === 'granted' || access === 'partial' ? ' ok' : '') },
        h('span', { class: 'fr-tile-icon' }, icon(access === 'granted' || access === 'partial' ? 'check' : 'film')),
        h('div', { class: 'fr-tile-text' }, h('b', null, t('welcomeAccessTitle')), h('p', { 'aria-live': 'polite' }, text)),
        access === 'idle' || access === 'denied' ? h('div', { class: 'fr-tile-actions' },
          h('button', { type: 'button', class: 'btn primary small welcome-grant', onclick: () => void ask() }, icon('check'), t('welcomeGrant'))) : null),
      h('div', { class: 'fr-actions welcome-actions' },
        access === 'granted' || access === 'partial' ? null : h('button', { type: 'button', class: 'btn text welcome-skip', onclick: close }, t('welcomeSkip')),
        h('button', { type: 'button', class: 'btn primary large fr-start', onclick: close }, t('frStart'), icon('arrowRight')))));
  };
  const off = onLangChange(() => render());
  render(); document.body.append(el);
  void p?.mediaAccess?.({}).then((a) => { if (access === 'idle' && (a?.granted || a?.partial)) { access = a.granted ? 'granted' : 'partial'; render(); } }).catch(() => undefined);
  return el;
}
