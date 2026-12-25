// The profiles' screens: «Who is watching?» (at the start, and to switch — the computer's menu, the phone's settings),
// the PIN pad (four dots, a keypad of its own — never the system's —, the digits from a keyboard too; a wrong PIN says
// how many tries are left, the fifth makes it wait 30 s), the profiles managed (add, edit, delete with a question and
// Undo until the app closes, «Ask at start», a profile's file out and in) and one profile edited (name, colour, glyph, PIN).
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { pushLayer } from '../ui/backstack';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { confirmSheet } from '../ui/askFirst';
import * as P from '../library/profiles';
import type { Profile } from '../library/profiles';

const nameOf = (p: Profile): string => p.name || t('profileN', { n: localDigits(P.profiles().indexOf(p) + 1 || 1) });
const wrap = (s: string): string => `⁨${s}⁩`;
/** The AniList picture kept when the account signed in (kt.anilist.user — no request of its own). */
const alPicture = (): string => { try { return (JSON.parse(localStorage.getItem('kt.anilist.user') ?? 'null') as { avatar?: string } | null)?.avatar ?? ''; } catch { return ''; } };
/** A profile's round picture: its colour and its glyph — and, for the profile in use while an AniList account is signed in
 *  (sign-ins are shared, so the account is the one in use's), that account's picture over the glyph, which stays underneath
 *  while the picture loads and whenever it cannot (offline with nothing cached, gone). Other profiles keep their glyph. */
export function avatar(p: Profile, cls = ''): HTMLElement {
  const el = h('span', { class: 'prof-av ' + cls, style: { '--prof-c': P.PROFILE_COLORS[p.color] ?? P.PROFILE_COLORS[0] }, 'aria-hidden': 'true' }, icon(P.PROFILE_GLYPHS[p.glyph] ?? 'user'));
  const src = p.id === P.activeId() ? alPicture() : '';
  if (src) { const im = h('img', { class: 'prof-al', src, alt: '', decoding: 'async', onload: () => el.classList.add('has-al'), onerror: () => { im.remove(); el.classList.remove('has-al'); } }); el.append(im); }
  return el;
}
/** The profile in use, again (the page reloads so nothing of the other one stays in memory). */
// (The choice, its PIN already given, is marked for this tab's next load so the start's «Who is watching?» is not asked again.)
const CHOSEN = 'kt.profiles.chosen';
function become(id: string): void { if (id === P.activeId()) return; P.setActive(id); try { sessionStorage.setItem(CHOSEN, id); } catch { /* none */ } location.reload(); }
/** A profile chosen: its PIN first, when it has one. */
async function choose(p: Profile, done: () => void): Promise<void> {
  if (p.pin && !(await pinPad(p, 'check'))) return;
  done(); become(p.id);
}

/** «Who is watching?»: every profile, «Manage profiles». At the start it cannot be closed without a choice. */
export function chooser(o: { start?: boolean } = {}): void {
  if (o.start) { let m: string | null = null; try { m = sessionStorage.getItem(CHOSEN); sessionStorage.removeItem(CHOSEN); } catch { /* none */ } if (m && m === P.activeId()) return; }
  document.querySelector('.prof-chooser')?.remove();
  const close = () => { unLayer(); el.remove(); document.body.classList.toggle('has-chooser', !!document.querySelector('.prof-chooser')); window.removeEventListener('keydown', esc, true); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !o.start && !document.querySelector('.prof-pin, .sheet')) { e.preventDefault(); close(); } };
  const cards = h('div', { class: 'prof-cards', role: 'list' });
  const draw = () => cards.replaceChildren(...P.profiles().map((p) => h('button', { type: 'button', class: 'prof-card' + (p.id === P.activeId() ? ' on' : ''), role: 'listitem', 'data-prof': p.id, 'aria-current': p.id === P.activeId() ? 'true' : null, onclick: () => void choose(p, close) },
    avatar(p), h('span', { class: 'prof-name', dir: 'auto' }, nameOf(p)), h('span', { class: 'prof-meta' }, p.pin ? icon('lock') : null, p.pin ? h('span', { class: 'sr-only' }, t('profilePinOn')) : null))));
  const el = h('div', { class: 'prof-chooser', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('profileWho') },
    o.start ? null : iconButton('close', t('close'), close),
    h('h2', { class: 'prof-title' }, t('profileWho')), cards,
    h('button', { type: 'button', class: 'btn tonal prof-manage', onclick: () => manageSheet(draw) }, icon('pen'), t('profileManage')));
  if (!o.start) el.querySelector('.icon-btn')?.classList.add('prof-x');
  // (At the start a profile must be chosen — each may have a PIN —: Back stays on it, and leaves the app on a second press.)
  const unLayer = pushLayer({ kind: 'overlay', name: 'who is watching', back: () => { if (o.start) return 'end'; close(); return true; }, on: () => el.isConnected });
  document.body.append(el); document.body.classList.add('has-chooser'); window.addEventListener('keydown', esc, true); draw();
  requestAnimationFrame(() => el.querySelector<HTMLElement>('.prof-card.on, .prof-card')?.focus());
}

/** The PIN pad: 'check' answers whether the right PIN was given; 'set' answers a new PIN typed twice (null: none). */
/** `o`: another PIN than the profile's own (the parent PIN of parental controls, views/parental.ts): its check, its wait and its title. */
export function pinPad(p: Profile, mode: 'check' | 'set', o: { check?: (pin: string) => Promise<P.PinAnswer>; wait?: () => number; title?: string } = {}): Promise<string | null> {
  return new Promise((done) => {
    let typed = ''; let first = ''; let busy = false; let timer = 0;
    const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' }, ...[0, 1, 2, 3].map(() => h('i')));
    const msg = h('p', { class: 'pin-msg', role: 'status', 'aria-live': 'polite' });
    const head = h('h3', { class: 'pin-head' });
    const label = () => { head.textContent = mode === 'check' ? o.title ?? t('pinEnterFor', { name: wrap(nameOf(p)) }) : first ? t('pinAgain') : o.title ?? t('pinNew'); };
    const paint = (err = false) => { [...dots.children].forEach((d, i) => { d.classList.toggle('on', i < typed.length); d.classList.toggle('err', err); }); };
    const finish = (v: string | null) => { window.clearInterval(timer); window.removeEventListener('keydown', key, true); unLayer(); el.remove(); done(v); };
    const waitOut = (ms: number) => {
      busy = true; const until = Date.now() + ms; const tick = () => { const s = Math.ceil((until - Date.now()) / 1000); if (s <= 0) { window.clearInterval(timer); busy = false; msg.textContent = ''; pad.classList.remove('locked'); return; } msg.textContent = t('pinWait', { n: localDigits(s) }); };
      pad.classList.add('locked'); tick(); timer = window.setInterval(tick, 500);
    };
    const full = async () => {
      if (mode === 'set') {
        if (!first) { first = typed; typed = ''; paint(); label(); msg.textContent = ''; return; }
        if (typed !== first) { first = ''; typed = ''; paint(true); label(); msg.textContent = t('pinMismatch'); try { navigator.vibrate?.(60); } catch { /* none */ } return; }
        finish(typed); return;
      }
      busy = true; const r = await (o.check ? o.check(typed) : P.checkPin(p.id, typed)); busy = false;
      if (r.ok) { finish(typed); return; }
      typed = ''; paint(true); try { navigator.vibrate?.(60); } catch { /* none */ }
      if (r.wait) waitOut(r.wait); else msg.textContent = t('pinWrong', { n: localDigits(r.left) });
    };
    const press = (d: string) => { if (busy) return; if (d === 'del') { typed = typed.slice(0, -1); paint(); return; } if (typed.length >= 4) return; typed += d; paint(); if (typed.length === 4) void full(); };
    const key = (e: KeyboardEvent) => { if (/^[0-9]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); press(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); press('del'); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); } };
    const pad = h('div', { class: 'pin-pad' }, ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((d) => d === '' ? h('span', { class: 'pin-gap' })
      : h('button', { type: 'button', class: 'pin-key' + (d === 'del' ? ' pin-del' : ''), 'aria-label': d === 'del' ? t('pinDelete') : localDigits(d), onclick: () => press(d) }, d === 'del' ? icon('back') : localDigits(d))));
    const el = h('div', { class: 'prof-pin', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('pinTitle') },
      h('div', { class: 'pin-box' }, avatar(p, 'pin-av'), head, dots, msg, pad, h('button', { type: 'button', class: 'btn text pin-cancel', onclick: () => finish(null) }, t('cancel'))));
    document.body.append(el); window.addEventListener('keydown', key, true); label(); paint();
    // (Back cancels, as Esc does — else the fallback pressed the first labelled button, the «1» key. Kind 'sheet' so it
    // goes before the Edit sheet the pad may sit over.)
    const unLayer = pushLayer({ kind: 'sheet', name: 'pin pad', back: () => { finish(null); return true; }, on: () => el.isConnected });
    if (mode === 'check') { const w = o.wait ? o.wait() : P.lockedFor(p.id); if (w) waitOut(w); }
    requestAnimationFrame(() => el.querySelector<HTMLElement>('.pin-key')?.focus());
  });
}

/** The profiles managed. `changed`: told after each change (the chooser under it redraws). */
export function manageSheet(changed?: () => void): void {
  const sh = openSheet(t('profileManage'), t('close'), { stack: !!document.querySelector('.sheet') }); sh.el.classList.add('prof-manage-sheet', 'p12-solid');
  const list = h('div', { class: 'prof-list' });
  const after = () => { draw(); changed?.(); };
  const draw = () => {
    const all = P.profiles();
    list.replaceChildren(...all.map((p) => {
      const del = iconButton('trash', t('profileDelete'), async () => {
        if (!(await confirmSheet(t('profileDelete'), [t('profileDeleteAsk', { name: wrap(nameOf(p)) })], t('profileDelete')))) return;
        if (!P.removeProfile(p.id)) return; after();
        offerUndo(t('profileDeleted', { name: wrap(nameOf(p)) }), () => { P.undoRemove(p.id); after(); }, undefined, { scope: '*' });
      });
      del.classList.add('danger'); del.disabled = all.length <= 1 || p.id === P.activeId(); if (p.id === P.activeId()) del.title = t('profileInUse');
      return h('div', { class: 'prof-row', 'data-prof': p.id }, avatar(p, 'small'), h('span', { class: 'grow' }, h('span', { class: 'prof-row-name', dir: 'auto' }, nameOf(p)), h('small', { class: 'src' }, [p.id === P.activeId() ? t('profileInUse') : '', p.pin ? t('profilePinOn') : ''].filter(Boolean).join(' · '))),
        iconButton('pen', t('profileEdit'), () => editSheet(p, after)), del);
    }));
    add.disabled = all.length >= P.MAX_PROFILES; add.title = add.disabled ? t('profileMax', { n: localDigits(P.MAX_PROFILES) }) : '';
    ask.checked = P.registry().ask;
  };
  const add = h('button', { type: 'button', class: 'btn tonal prof-add', onclick: () => editSheet(null, after) }, icon('plus'), t('profileAdd')) as HTMLButtonElement;
  const ask = h('input', { type: 'checkbox', role: 'switch', onchange: (e: Event) => P.setAsk((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; if (!f) return;
    const r = P.importProfile(f.size > P.PROFILE_FILE_MAX ? 'x'.repeat(P.PROFILE_FILE_MAX + 1) : await f.text());
    if (!r.ok) { toast(t(r.why === 'full' ? 'profileMax' : r.why === 'room' ? 'bgErrStore' : 'profileImportBad', { n: localDigits(P.MAX_PROFILES) }), 'error', 5000); return; }
    after(); toast(t('profileImported', { name: wrap(nameOf(r.profile)) }));
  } }) as HTMLInputElement;
  const exp = async () => { const { saveText } = await import('../native'); await saveText(`profile-${new Date().toISOString().slice(0, 10)}.json`, P.exportProfile(P.activeId()), 'application/json'); };
  sh.body.append(list, add, h('label', { class: 'row switch-row prof-ask' }, h('span', null, t('profileAsk'), h('small', { class: 'src' }, t('profileAskHint'))), ask), file);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => file.click() }, icon('import'), t('profileImport')), h('button', { type: 'button', class: 'btn tonal', onclick: () => void exp() }, icon('share'), t('profileExport')));
  draw();
}

/** One profile edited (null: a new one): name, colour, glyph, PIN. */
export function editSheet(p: Profile | null, changed?: () => void): void {
  const sh = openSheet(p ? t('profileEdit') : t('profileAdd'), t('close'), { stack: true }); sh.el.classList.add('prof-edit', 'p12-solid');
  let color = p?.color ?? (P.PROFILE_COLORS.findIndex((_, i) => !P.profiles().some((x) => x.color === i)) + P.PROFILE_COLORS.length) % P.PROFILE_COLORS.length; let glyph = p?.glyph ?? 0;
  const preview = h('div', { class: 'prof-preview' });
  const name = h('input', { type: 'text', class: 'prof-name-input', dir: 'auto', maxlength: '24', value: p?.name ?? '', placeholder: t('profileName'), 'aria-label': t('profileName') }) as HTMLInputElement;
  const colors = h('div', { class: 'prof-colors', role: 'radiogroup', 'aria-label': t('profileColour') });
  const glyphs = h('div', { class: 'prof-glyphs', role: 'radiogroup', 'aria-label': t('profileGlyph') });
  const pinRow = h('div', { class: 'row prof-pin-row' });
  const paint = () => {
    preview.replaceChildren(avatar({ id: 'x', name: '', color, glyph, created: 0 }, 'big'));
    colors.replaceChildren(...P.PROFILE_COLORS.map((c, i) => h('button', { type: 'button', role: 'radio', class: 'prof-swatch', style: { '--prof-c': c }, 'aria-checked': String(i === color), 'aria-label': t('profileColourN', { n: localDigits(i + 1) }), onclick: () => { color = i; paint(); } }, i === color ? icon('check') : null)));
    glyphs.replaceChildren(...P.PROFILE_GLYPHS.map((g, i) => h('button', { type: 'button', role: 'radio', class: 'prof-glyph', 'aria-checked': String(i === glyph), 'aria-label': t('profileGlyphN', { n: localDigits(i + 1) }), onclick: () => { glyph = i; paint(); } }, icon(g))));
    const cur = p ? P.profileOf(p.id) : undefined;
    pinRow.replaceChildren(h('span', null, t('profilePin'), h('small', { class: 'src' }, cur?.pin ? t('profilePinOn') : t('profilePinHint'))),
      h('div', { class: 'row-actions' }, ...(p ? [h('button', { type: 'button', class: 'btn tonal small prof-pin-set', onclick: async () => { const v = await pinPad(cur!, 'set'); if (v) { await P.setPin(p.id, v); toast(t('profilePinSaved')); paint(); changed?.(); } } }, icon('lock'), cur?.pin ? t('profilePinChange') : t('profilePinSet')),
        ...(cur?.pin ? [h('button', { type: 'button', class: 'btn text small prof-pin-off', onclick: async () => { if (!(await pinPad(cur, 'check'))) return; await P.setPin(p.id, null); toast(t('profilePinRemoved')); paint(); changed?.(); } }, t('profilePinRemove'))] : [])] : [h('small', { class: 'src' }, t('profilePinAfter'))])));
  };
  sh.body.append(preview, h('label', { class: 'field' }, h('span', { class: 'label' }, t('profileName')), name), h('span', { class: 'label' }, t('profileColour')), colors, h('span', { class: 'label' }, t('profileGlyph')), glyphs, pinRow,
    // (Parental controls: a parent PIN, places hidden, a daily limit — views/parental.ts; a profile already made.)
    ...(p ? [h('div', { class: 'row prof-parental-row' }, h('span', null, t('parentalTitle'), h('small', { class: 'src' }, t('parentalRowHint'))), h('button', { type: 'button', class: 'btn tonal small prof-parental', onclick: () => void import('./parental').then((m) => m.parentalSheet(p.id, changed)) }, icon('shield'), t('parentalOpen')))] : []));
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary prof-save', onclick: () => {
    if (p) P.editProfile(p.id, { name: name.value, color, glyph });
    else if (!P.addProfile(name.value, color, glyph)) { toast(t('profileMax', { n: localDigits(P.MAX_PROFILES) }), 'error'); return; }
    sh.close(); changed?.();
  } }, t('save')));
  paint();
}

/** The phone's settings rows: the profile in use, «Switch profile», «Manage profiles». */
export function profileRows(): HTMLElement[] {
  const p = P.activeProfile();
  return [h('div', { class: 'row prof-now' }, h('span', { class: 'prof-now-who' }, avatar(p, 'small'), h('span', null, h('span', { dir: 'auto' }, nameOf(p)), h('small', { class: 'src' }, t('profileInUse')))),
    h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small prof-switch', onclick: () => chooser() }, icon('swap'), t('profileSwitch')), h('button', { type: 'button', class: 'btn tonal small prof-manage-btn', onclick: () => manageSheet() }, icon('pen'), t('profileManage'))))];
}
