// «Report a problem»: a short form — one line, what happened, the steps, what was expected, how bad, files to add —
// that opens a new GitHub issue filled in with it, the app's details and its last errors (scrubbed as the flight
// recorder's are). The link is trimmed to fit what GitHub takes; files are never uploaded, only named, for the user to
// drag into the issue; nothing is sent until the user presses Submit there. A page that failed opens it filled with
// the failure («Report this»).
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { getLang } from '../i18n';
import { openExternal, nativePlatform } from '../native';
import { APP_VERSION, REPO } from '../repo';

export type Severity = 'minor' | 'annoying' | 'broken' | 'crash';
export interface BugInput { summary: string; what: string; steps: string; expected: string; severity: Severity; files: string[]; errors: boolean; detail?: string; screen?: string }
/** GitHub refuses a new-issue link much longer than this (the whole URL, encoded). */
export const MAX_URL = 7000;

const CSS = `
.sheet .bug-rep { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.sheet .bug-rep .field input, .sheet .bug-rep .field textarea { width: 100%; box-sizing: border-box; min-height: 48px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--md-outline-variant); background: var(--md-surface-container); color: var(--md-on-surface); font: inherit; font-size: 14.5px; }
.sheet .bug-rep .field textarea { min-height: 84px; resize: vertical; line-height: 1.45; }
.sheet .bug-rep .field :is(input, textarea):focus-visible { outline: 2px solid var(--md-primary); outline-offset: 1px; }
.sheet .bug-rep .segmented button { min-height: 48px; min-width: 0; padding-inline: 10px; }
/* (Four choices on a phone: two by two, so «Something is broken» is not cut.) */
@media (max-width: 560px) { .sheet .bug-rep .segmented { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; } .sheet .bug-rep .segmented button { border-radius: var(--sh-full); } }
.sheet .bug-rep .bug-files { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sheet .bug-rep .bug-file { display: inline-flex; align-items: center; gap: 4px; padding-inline: 12px 2px; min-height: 40px; border-radius: 20px; background: var(--md-surface-container-high); font-size: 13px; max-width: 100%; }
.sheet .bug-rep .bug-file span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sheet .bug-rep .bug-file .icon-btn { width: 40px; height: 40px; }
.sheet .bug-rep details summary { min-height: 48px; display: flex; align-items: center; cursor: pointer; color: var(--md-primary); font-weight: 500; }
.sheet .bug-rep .bug-preview { margin: 0; max-height: 220px; overflow: auto; padding: 10px 12px; border-radius: 12px; background: var(--md-surface-container-highest); font: 12px/1.45 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.sheet .bug-rep .bug-diag { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.sheet .bug-rep .bug-diag p { flex: 1 1 220px; margin: 0; }
html.pc .sheet .bug-rep .segmented button { min-height: 40px; }
`;
function style(): void {
  if (document.getElementById('kt-bugreport-css')) return;
  const s = document.createElement('style'); s.id = 'kt-bugreport-css'; s.textContent = CSS; document.head.append(s);
}

const SEV_TEXT: Record<Severity, string> = { minor: 'Minor', annoying: 'Annoying', broken: 'Something is broken', crash: 'The app closes' };
/** The issue's text (English: it is read by the people who fix it), the app's details and, when wanted, its last errors. */
export function issueBody(i: BugInput, errors: string[]): string {
  const section = (head: string, text: string) => (text.trim() ? `### ${head}\n\n${text.trim()}\n` : '');
  const d = window.kurokawaTools as unknown as { os?: string; arch?: string } | undefined;
  return [
    `**Severity:** ${SEV_TEXT[i.severity]}`, '',
    section('What happened', i.what), section('Steps to reproduce', i.steps), section('Expected', i.expected),
    i.detail ? `### Technical detail\n\n\`\`\`\n${i.detail.trim()}\n\`\`\`\n` : '',
    i.files.length ? `### Attachments\n\nDrag these files into this issue: ${i.files.map((f) => `\`${f}\``).join(', ')}\n` : '',
    '### Details\n',
    `- **Kurokawa Tools:** ${APP_VERSION}`,
    `- **Platform:** ${nativePlatform()}${d?.os ? ` (${d.os}${d.arch ? ' ' + d.arch : ''})` : ''}`,
    `- **User agent:** ${navigator.userAgent.slice(0, 160)}`,
    `- **Window:** ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
    `- **Language:** ${getLang()} (system ${navigator.language})`,
    i.screen ? `- **Screen:** \`${i.screen}\`` : '',
    i.errors && errors.length ? `\n<details><summary>Recent errors</summary>\n\n\`\`\`\n${errors.join('\n')}\n\`\`\`\n</details>` : '',
  ].filter((l) => l !== '').join('\n');
}
/** The new-issue link, its text cut by a fifth at a time until the whole link fits GitHub (Harbor's way). */
export function issueUrl(title: string, body: string, max = MAX_URL): string {
  const build = (text: string) => `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&labels=bug&body=${encodeURIComponent(text)}`;
  let text = body;
  while (build(text).length > max && text.length > 200) text = `${text.slice(0, Math.floor(text.length * 0.8))}\n\n_(trimmed to fit a GitHub link)_`;
  let url = build(text);
  // (A title of nothing but characters that encode long: cut too.)
  for (let n = title.length; url.length > max && n > 20; n = Math.floor(n * 0.8)) url = build(text).replace(`title=${encodeURIComponent(title)}`, `title=${encodeURIComponent(title.slice(0, n))}`);
  return url;
}
/** The link for this report: the longest of the user's texts cut a fifth at a time (each cut one marked), then the
 *  oldest errors dropped, so the details and the newest errors stay; the whole text cut last, as a safety net. */
export function fitIssue(title: string, i: BugInput, errors: string[], max = MAX_URL): string {
  const KEYS = ['what', 'steps', 'expected', 'detail'] as const; const cur = { ...i }; const cut = new Set<string>(); let errs = errors.slice();
  const body = () => issueBody({ ...cur, ...Object.fromEntries([...cut].map((k) => [k, `${cur[k as 'what']}…\n\n_(trimmed to fit a GitHub link)_`])) }, errs);
  const len = () => `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&labels=bug&body=${encodeURIComponent(body())}`.length;
  for (let n = 0; n < 200 && len() > max; n++) {
    const k = KEYS.reduce((a, b) => ((cur[b] ?? '').length > (cur[a] ?? '').length ? b : a));
    const v = cur[k] ?? '';
    if (v.length > 400) { cur[k] = v.slice(0, Math.floor(v.length * 0.8)); cut.add(k); }
    else if (errs.length > 3) errs = errs.slice(Math.ceil(errs.length / 4));
    else break;
  }
  return issueUrl(title, body(), max);
}
const screenNow = (): string => location.hash.replace(/[?].*$/, '').slice(0, 80) || '#/';

/** The sheet, filled with what is known (a failed page's message, a crash). */
export async function bugReportSheet(pre: Partial<BugInput> = {}): Promise<void> {
  style();
  const R = await import('../downloads/recorder');
  const errorLines = () => R.recentErrors(20).map((e) => `${new Date(e.t).toISOString().slice(0, 19)} ${e.kind} ${e.text}`);
  const st: BugInput = { summary: '', what: '', steps: '', expected: '', severity: 'broken', files: [], errors: true, screen: screenNow(), ...pre };
  // (A failure's message becomes the title too: a folder's path or a token in it scrubbed as the detail is.)
  if (pre.summary) st.summary = R.scrub(st.summary).slice(0, 160);
  if (st.detail) st.detail = R.scrub(st.detail).slice(0, 2000);
  const sh = openSheet(t('bugRepTitle'), t('close'));
  const input = (key: 'summary', label: string) => { const el = h('input', { type: 'text', dir: 'auto', 'data-name': key, value: st[key], maxlength: 160, oninput: () => { st[key] = el.value; paintPreview(); } }) as HTMLInputElement; return h('label', { class: 'field' }, h('span', { class: 'label' }, label), el); };
  const area = (key: 'what' | 'steps' | 'expected', label: string, ph?: string) => { const el = h('textarea', { rows: key === 'what' ? 4 : 3, dir: 'auto', 'data-name': key, placeholder: ph ?? '', oninput: () => { st[key] = el.value; paintPreview(); } }) as HTMLTextAreaElement; el.value = st[key]; return h('label', { class: 'field' }, h('span', { class: 'label' }, label), el); };
  const sevs: [Severity, string][] = [['minor', t('bugRepSevMinor')], ['annoying', t('bugRepSevAnnoying')], ['broken', t('bugRepSevBroken')], ['crash', t('bugRepSevCrash')]];
  const sevRow = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t('bugRepSeverity') });
  const paintSev = () => sevRow.replaceChildren(...sevs.map(([v, l]) => h('button', { type: 'button', role: 'radio', 'data-sev': v, 'aria-checked': String(st.severity === v), 'aria-pressed': String(st.severity === v), class: st.severity === v ? 'on' : '', onclick: () => { st.severity = v; paintSev(); paintPreview(); } }, l)));
  const files = h('div', { class: 'bug-files' });
  const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { for (const f of picker.files ?? []) if (!st.files.includes(f.name)) st.files.push(f.name); picker.value = ''; paintFiles(); paintPreview(); } }) as HTMLInputElement;
  const paintFiles = () => files.replaceChildren(...st.files.map((n) => h('span', { class: 'bug-file', dir: 'auto' }, h('span', null, n), h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('remove')} ${n}`, onclick: () => { st.files = st.files.filter((x) => x !== n); paintFiles(); paintPreview(); } }, icon('close')))),
    h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'files', onclick: () => picker.click() }, icon('plus'), t('bugRepAddFiles')));
  const errs = h('input', { type: 'checkbox', role: 'switch', checked: st.errors, 'data-name': 'errors', onchange: () => { st.errors = errs.checked; paintPreview(); } }) as HTMLInputElement;
  const preview = h('pre', { class: 'bug-preview', dir: 'ltr' });
  const paintPreview = () => { preview.textContent = issueBody(st, errorLines()); };
  const open = () => {
    if (!st.summary.trim()) { toast(t('bugRepNeedSummary'), 'error'); (sh.body.querySelector('[data-name=summary]') as HTMLInputElement | null)?.focus(); return; }
    const url = fitIssue(`[Bug]: ${st.summary.trim()}`.slice(0, 200), st, errorLines());
    R.record('app', `bug report opened (${st.severity})`);
    void openExternal(url); sh.close();
  };
  sh.body.append(h('div', { class: 'bug-rep' },
    h('p', { class: 'hint' }, t('bugRepIntro')),
    input('summary', t('bugRepSummary')),
    area('what', t('bugRepWhat')), area('steps', t('bugRepSteps'), t('bugRepStepsPh')), area('expected', t('bugRepExpected')),
    h('div', { class: 'field' }, h('span', { class: 'label' }, t('bugRepSeverity')), sevRow),
    h('div', { class: 'field' }, h('span', { class: 'label' }, t('bugRepFiles')), files, picker, h('small', { class: 'src' }, t('bugRepFilesHint'))),
    h('label', { class: 'row switch-row' }, h('span', null, t('bugRepErrors'), h('small', { class: 'src' }, t('bugRepErrorsHint'))), errs),
    h('details', null, h('summary', null, t('bugRepPreview')), preview),
    h('div', { class: 'bug-diag' }, h('p', { class: 'hint' }, t('bugRepDiagHint')), h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'diag', onclick: () => void saveDiagnostics() }, icon('download'), t('bugRepDiag')))));
  sh.actions.append(
    h('button', { type: 'button', class: 'btn tonal', 'data-act': 'copy', onclick: () => void navigator.clipboard?.writeText(`# ${st.summary}\n\n${issueBody(st, errorLines())}`).then(() => toast(t('copied'))) }, icon('copy'), t('copy')),
    h('button', { type: 'button', class: 'btn primary', 'data-act': 'open', onclick: open }, icon('external'), t('bugRepOpen')));
  paintSev(); paintFiles(); paintPreview();
}

/** The diagnostics .zip saved, its place told. */
export async function saveDiagnostics(): Promise<void> {
  try { const p = await (await import('../downloads/diagBundle')).saveBundle(); if (p) toast(t('diagSaved', { path: p }), 'info', 5000); }
  catch (e) { toast(t('diagFailed', { error: String((e as Error)?.message ?? e) }), 'error'); }
}

/** «Report this» on a page that failed: the sheet filled with its message, its stack and where it was. */
export function reportError(e: unknown, where?: string): void {
  const err = e as Error | undefined; const msg = String(err?.message ?? e ?? '');
  void bugReportSheet({ summary: msg.slice(0, 120), severity: 'broken', screen: where ?? screenNow(), detail: `${err?.name ?? 'Error'}: ${msg}\n${String(err?.stack ?? '').split('\n').slice(0, 12).join('\n')}` });
}
