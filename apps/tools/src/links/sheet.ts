// The 🔗 sheet: «Add from a link». One field (typed, or «Paste» — the clipboard read only when it is pressed — one
// link a line), «Fetch», and what each link holds as a pick list as soon as it is read (see list.ts): the main post
// first, quoted posts next, replies collapsed and not ticked. «Add all» or the ones ticked: into Capture (pictures to
// the gallery, videos as episodes) or to Downloads. Closing it stops every request it started. A computer shows it as
// a centred dialog with a grid; a phone, as a bottom sheet with a list.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits, getLang, countNum } from '../i18n';
import { clipboardText } from '../native';
import { linkList, type Picked } from './list';
import { Canceller, resolveMany, forgetLinks } from './resolve';
import { splitLinks } from './normalize';
import { LinkError } from './types';

export type LinkTarget = 'capture' | 'downloads';
const num = (n: number) => (getLang() === 'ar' ? countNum(n) : localDigits(n));

export function openLinkSheet(o: { target: LinkTarget; text?: string; fetch?: boolean } = { target: 'capture' }): { close(): void } {
  let c = new Canceller();
  const sh = openSheet(t('lkTitle'), t('close'), { onClose: () => c.cancel() });
  sh.el.classList.add('lk-sheet');
  const ta = h('textarea', { class: 'lk-field', rows: 3, dir: 'ltr', placeholder: t('lkField'), 'aria-label': t('lkField'), spellcheck: 'false', autocapitalize: 'off' }) as HTMLTextAreaElement; ta.value = o.text ?? '';
  const paste = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'lk-paste', onclick: async () => { const s = await clipboardText().catch(() => ''); if (!splitLinks(s).length) { toast(t('nothingToPaste'), 'error'); return; } ta.value = (ta.value.trim() ? `${ta.value.trim()}\n` : '') + s.trim(); void run(); } }, icon('paste'), h('span', null, t('lkPaste')));
  const fetchBtn = h('button', { type: 'button', class: 'btn primary', 'data-act': 'lk-fetch', onclick: () => void run() }, icon('link'), h('span', null, t('lkFetch'))) as HTMLButtonElement;
  const status = h('p', { class: 'src lk-status', 'aria-live': 'polite' });
  let list = linkList(); const holder = h('div', { class: 'lk-results' }, list.el);
  const toggle = h('button', { type: 'button', class: 'btn text lk-toggle', hidden: true, onclick: () => { const all = list.all(); list.setAll(list.picks().length < all.length); } }) as HTMLButtonElement;
  sh.body.append(ta, h('div', { class: 'lk-tools' }, paste, fetchBtn), status, h('div', { class: 'lk-bar' }, toggle), holder);
  const addAll = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'lk-all', disabled: true, onclick: () => void add(list.all(), false) }, t('lkAddAll')) as HTMLButtonElement;
  const toDl = o.target === 'capture' ? h('button', { type: 'button', class: 'btn text', 'data-act': 'lk-dl', disabled: true, onclick: () => void add(list.picks(), true) }, icon('download'), h('span', null, t('lkSendDl'))) as HTMLButtonElement : null;
  const go = h('button', { type: 'button', class: 'btn primary', 'data-act': 'lk-add', disabled: true, onclick: () => void add(list.picks(), o.target === 'downloads') }, icon(o.target === 'capture' ? 'plus' : 'download'), h('span', null, t('lkAddN', { n: num(0) }))) as HTMLButtonElement;
  sh.actions.classList.add('lk-actions'); sh.actions.append(...(toDl ? [toDl] : []), addAll, go);
  const paint = () => {
    const n = list.picks().length; const all = list.all().length;
    go.disabled = !n; addAll.disabled = !all; if (toDl) toDl.disabled = !n;
    go.lastChild!.textContent = o.target === 'capture' ? t('lkAddN', { n: num(n) }) : t('lkDownloadN', { n: num(n) });
    toggle.hidden = all < 2; toggle.textContent = n < all ? t('postSelectAll') : t('postSelectNone');
  };
  list.onChange(paint);
  let busy = false;
  async function run(): Promise<void> {
    const links = splitLinks(ta.value); if (!links.length) { status.textContent = t('lkNoLink'); return; }
    c.cancel(); c = new Canceller(); const mine = c;
    list = linkList(); list.onChange(paint); holder.replaceChildren(list.el); paint();
    for (const l of links) list.loading(l);
    status.textContent = ''; fetchBtn.disabled = true;
    await resolveMany(links, mine, (link, r) => {
      if (r.post) {
        list.addPost(r.post, link);
        if (r.post.needsAddon) void addonNote(link);
      } else list.addFail(link, r.error ?? new LinkError('network'));
    });
    if (mine === c) fetchBtn.disabled = false;
  }
  /** The Video add-on offered for a post whose video only it can fetch (or, where it cannot run, said so). */
  async function addonNote(link: string): Promise<void> {
    const Y = await import('../video/ytdlp'); const box = list.el.querySelector<HTMLElement>(`.lk-post[data-link="${CSS.escape(link)}"]`); if (!box) return;
    const can = Y.videoSupported();
    box.append(h('div', { class: 'lk-note', role: 'status' }, icon('puzzle'), h('span', { class: 'grow' }, t(can ? 'lkNeedsVideo' : 'lkNoVideoHere')),
      can ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'lk-addon', onclick: async () => { const { needAddon } = await import('../addons/need'); if (await needAddon(Y.VIDEO_ADDON, t('lkNeedsVideo'))) { forgetLinks(); void run(); } } }, t('lkGetAddon')) : null));
  }
  async function add(ps: Picked[], toDownloads: boolean): Promise<void> {
    if (busy) return; if (!ps.length) { toast(t('lkNothingPicked'), 'error'); return; } busy = true; go.disabled = true; addAll.disabled = true;
    // (Tools 0.25.1: how far — «3 of 8 · 37 % · 1.2 MB» on the app's own bar — and Cancel while it fetches.)
    const { progressView } = await import('../ui/progress'); const pv = progressView(t('lkTitle'), 'lk-progress'); let stop = false;
    const cancel = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'lk-cancel', onclick: () => { stop = true; cancel.disabled = true; } }, t('cancel')) as HTMLButtonElement;
    const row = h('div', { class: 'lk-progress-row' }, pv.el, cancel); status.after(row);
    try {
      const { addPicked } = await import('./capture');
      const r = await addPicked(ps, { toDownloads: toDownloads || o.target === 'downloads', onProgress: (x) => pv.set(x), isCancelled: () => stop });
      pv.flush();
      const parts = [r.pics ? t('lkAddedPics', { n: num(r.pics) }) : '', r.eps ? t('lkAddedEps', { n: num(r.eps) }) : '', r.sent ? t('lkSentDl', { n: num(r.sent) }) : '', r.known ? t('lkAlreadyIn', { n: num(r.known) }) : '', r.failed ? t('lkFailedN', { n: num(r.failed) }) : ''].filter(Boolean);
      toast(parts.join(' · ') || t('lkNothingPicked'), r.failed && !r.pics && !r.eps && !r.sent ? 'error' : 'info', 5000);
      if (r.noVideo) toast(t('grabNeedsVideo'), 'error', 6000);
      if (r.pics || r.eps || r.sent || r.known) sh.close();
    } finally { busy = false; row.remove(); paint(); }
  }
  if (o.fetch !== false && ta.value.trim()) void run(); else requestAnimationFrame(() => ta.focus());
  return { close: () => sh.close() };
}
