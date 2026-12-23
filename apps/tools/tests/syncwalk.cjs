// node tests/syncwalk.cjs [en|ar] [--shots <dir>] : Settings → Sync walked in the app (dist/) against the stand-in
// services (tests/syncfake.cjs; the real ones are never reached): computer 1280 and phone 412, dark theme (a light pass
// too): the card right after AniList, per service; signed out — the client id (and Trakt's secret) masked with a «Show»
// button, «Sign in» disabled with its one-line hint until they are there, saved on this device only; the device code
// shown with Copy / Open / Cancel; signed in — the account, «Syncing…», the result line, the switches (real switches),
// one error with «Try again» (429 with a long Retry-After), Try again clears it; sign-out. Targets ≥ 40 px (computer) /
// 48 px (phone), buttons of a row equal and never touching, no yellow/amber/orange, right-to-left in Arabic, the
// service blocks opaque with text at 4.5:1. Never a native dialog. Shots only with --shots (P13-*.png).
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const { makeFake, toFake } = require('./syncfake.cjs'); const DC = require('./dialogcheck.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `P13-${name}.png`) }); };
const HDR = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept, trakt-api-key, trakt-api-version, simkl-api-key', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-expose-headers': 'x-pagination-page-count, retry-after' };
const EN = { need: "Add your own application's client id first", needSecret: "Add your own application's client secret too" };

(async () => {
  const fake = makeFake(); const port = await fake.listen();
  // (Made-up application values, assembled at run time.)
  fake.cfg.clientId = ['wcid', 'fake', '11'].join('-'); fake.cfg.secret = ['wsec', 'fake', '22'].join('-');
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const open = async (o) => {
    const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: o.theme ?? 'dark' } });
    const relay = async (r) => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: HDR, body: '' });
      const res = await fetch(toFake(q.url(), port), { method: q.method(), headers: q.headers(), body: q.postData() ?? undefined });
      const headers = { ...HDR }; res.headers.forEach((v, k) => { if (!/^(content-length|transfer-encoding|connection)$/.test(k)) headers[k] = v; });
      return r.fulfill({ status: res.status, headers, body: await res.text() });
    };
    await ctx.route('https://api.trakt.tv/**', relay); await ctx.route('https://api.simkl.com/**', relay);
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { window.__copied = s; return Promise.resolve(); }, readText: () => Promise.resolve('') } }); });
    p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
    p.popups = 0; p.on('popup', (x) => { p.popups++; void x.close().catch(() => undefined); });
    await p.goto(`${base}#/settings/sync`); await p.waitForSelector('#sync .sync-svc[data-svc=trakt]'); await p.waitForTimeout(400);
    return { ctx, p };
  };
  const blk = (s) => `#sync .sync-svc[data-svc=${s}]`;
  const targets = (p, min) => p.evaluate((min) => [...document.querySelectorAll('#sync button, #sync input, #sync summary, #sync .switch-row')].filter((e) => e.offsetParent !== null && !(e.matches('input[type=checkbox]'))).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < min || x.w < min), min);
  const rowsEqual = (p) => p.evaluate(() => [...document.querySelectorAll('#sync .sync-btns')].filter((r) => r.offsetParent !== null).map((r) => {
    const bs = [...r.children].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect()); const byRow = new Map();
    for (const b of bs) { const k = Math.round(b.top); byRow.set(k, [...(byRow.get(k) ?? []), b]); }
    let bad = null; for (const row of byRow.values()) { if (row.length < 2) continue; const ws = row.map((b) => Math.round(b.width)); if (Math.max(...ws) - Math.min(...ws) > 2) bad = { ws }; const xs = row.sort((a, b) => a.left - b.left); for (let i = 1; i < xs.length; i++) if (xs[i].left - xs[i - 1].right < 6) bad = { gap: xs[i].left - xs[i - 1].right }; }
    return bad; }).filter(Boolean));
  const warmIn = (p) => p.evaluate(() => [...document.querySelectorAll('#sync, #sync *')].filter((e) => e.offsetParent !== null).flatMap((e) => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.color, cs.borderTopColor].map((c) => ({ c, t: e.className })); })).then((l) => l.filter((x) => DC.warm(x.c)).slice(0, 5));
  // (A block of the card is not a dialog: its surface opaque and its text at 4.5:1; what overlaps it is the page's own bars.)
  const block = async (p, tag, sel, what) => { await p.$eval(sel, (e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(250); const r = await DC.measure(p, sel); ok(`${tag}: ${what}: opaque`, !r.missing && r.alpha >= 0.999, r); ok(`${tag}: ${what}: text at 4.5:1 or more`, !r.missing && r.low.length === 0, r.low); };
  const common = async (p, tag, min) => {
    ok(`${tag}: targets ≥ ${min} px`, (await targets(p, min)).length === 0, await targets(p, min));
    ok(`${tag}: buttons of one row equal and apart`, (await rowsEqual(p)).length === 0, await rowsEqual(p));
    ok(`${tag}: no yellow, amber or orange`, (await warmIn(p)).length === 0, await warmIn(p));
  };

  for (const lang of LANGS) {
    for (const form of ['pc', 'phone']) {
      const pc = form === 'pc'; const tag = `${lang} ${pc ? 'pc1280' : 'p412'}`; const min = pc ? 40 : 48; const sfx = `${pc ? 'pc' : 'phone'}-${lang}`;
      fake.S.trakt.poll = ['pending', 'pending', 'ok']; fake.S.trakt.history.clear(); fake.S.trakt.history.set('tt0100001', Date.now() - 864e5); fake.S.trakt.noImdb = 1; fake.S.trakt.limit = null; fake.cfg.delay = 0;
      const { ctx, p } = await open({ pc, w: pc ? 1280 : 412, h: pc ? 860 : 900, lang });
      // ---- the card
      const ids = await p.$$eval('.settings-view section.card', (c) => c.map((x) => x.id));
      ok(`${tag}: the Sync card right after AniList`, pc ? (await p.$('#sync')) !== null : ids.indexOf('sync') === ids.indexOf('anilist') + 1, ids);
      // (The Stremio account lane put its block in this card too, after the two — views/stremioBlock.ts, stremiowalk.cjs.)
      const heads = await p.evaluate(() => ({ names: [...document.querySelectorAll('#sync .sync-head h4')].map((x) => x.textContent).join(), beta: document.querySelectorAll('#sync .sync-beta').length, hint: !!document.querySelector('#sync .sync-hint')?.textContent.trim() }));
      ok(`${tag}: both services named (then Stremio's block), each marked Beta, the per-profile hint`, heads.names === 'Trakt,Simkl,Stremio' && heads.beta === 3 && heads.hint, heads);
      ok(`${tag}: signed out: Sign in disabled with the one-line hint`, await p.evaluate(() => [...document.querySelectorAll('#sync .sync-signin')].every((b) => b.disabled)) && (lang !== 'en' || (await p.textContent(`${blk('trakt')} .sync-need`)).trim() === EN.need));
      ok(`${tag}: the fields masked, Simkl asks no secret`, await p.evaluate(() => [...document.querySelectorAll('#sync input.sync-secret')].every((i) => i.type === 'password') && !!document.querySelector('#sync .sync-svc[data-svc=trakt] .sync-sec') && !document.querySelector('#sync .sync-svc[data-svc=simkl] .sync-sec')));
      ok(`${tag}: the switches are switches (not shown before sign-in), the rewatch switch is there`, await p.evaluate(() => !!document.querySelector('#sync .sync-sw-rewatch input[type=checkbox]') && !document.querySelector('#sync .sync-sw-scrobble')));
      await common(p, `${tag} signed out`, min);
      ok(`${tag}: right-to-left as the language`, (await p.evaluate(() => getComputedStyle(document.querySelector('#sync')).direction)) === (lang === 'ar' ? 'rtl' : 'ltr'));
      await block(p, tag, blk('trakt'), 'Trakt block (signed out)');
      await shot(p, `signedout-${sfx}`);
      // ---- the application's values
      await p.fill(`${blk('trakt')} .sync-id`, fake.cfg.clientId);
      ok(`${tag}: the id alone: Trakt still needs the secret (said)`, await p.$eval(`${blk('trakt')} .sync-signin`, (b) => b.disabled) && (lang !== 'en' || (await p.textContent(`${blk('trakt')} .sync-need`)).trim() === EN.needSecret));
      await p.fill(`${blk('trakt')} .sync-sec`, fake.cfg.secret);
      ok(`${tag}: both typed: Sign in enabled, the hint gone`, await p.$eval(`${blk('trakt')} .sync-signin`, (b) => !b.disabled) && await p.$eval(`${blk('trakt')} .sync-need`, (e) => e.hidden));
      await p.click(`${blk('trakt')} .sync-sec + .sync-eye`);
      ok(`${tag}: «Show» reveals the secret (pressed), and hides it again`, await p.$eval(`${blk('trakt')} .sync-sec`, (i) => i.type === 'text') && (await p.getAttribute(`${blk('trakt')} .sync-sec + .sync-eye`, 'aria-pressed')) === 'true');
      await shot(p, `withid-${sfx}`);
      await p.click(`${blk('trakt')} .sync-sec + .sync-eye`); ok(`${tag}: …hidden`, await p.$eval(`${blk('trakt')} .sync-sec`, (i) => i.type === 'password'));
      await p.focus(`${blk('simkl')} .sync-id`); await p.waitForTimeout(150);
      const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.sync.secret.trakt') || '{}'));
      ok(`${tag}: saved on the device when the field is left`, kept.id === fake.cfg.clientId && kept.secret === fake.cfg.secret);
      ok(`${tag}: the masked values are not in the page's text`, !(await p.evaluate((s) => document.body.innerText.includes(s), fake.cfg.secret)));
      await p.fill(`${blk('simkl')} .sync-id`, fake.cfg.clientId); ok(`${tag}: Simkl: the id alone is enough`, await p.$eval(`${blk('simkl')} .sync-signin`, (b) => !b.disabled));
      await p.focus(`${blk('trakt')} .sync-id`); await p.waitForTimeout(100);
      // ---- sign-in by code
      fake.cfg.delay = 1600;
      await p.click(`${blk('trakt')} .sync-signin`); await p.waitForSelector(`${blk('trakt')} .sync-code`);
      ok(`${tag}: the code and the address shown, with Copy, Open, Cancel`, (await p.textContent(`${blk('trakt')} .sync-user-code`)) === 'K7Q2M9XD' && /trakt\.tv\/activate/.test(await p.textContent(`${blk('trakt')} .sync-code`)) && (await p.$$(`${blk('trakt')} .sync-code .btn`)).length === 3);
      await p.click(`${blk('trakt')} .sync-copy`); await p.waitForTimeout(100);
      ok(`${tag}: Copy puts the code on the clipboard`, (await p.evaluate(() => window.__copied)) === 'K7Q2M9XD');
      ok(`${tag}: the code's direction stays left-to-right`, (await p.$eval(`${blk('trakt')} .sync-user-code`, (e) => getComputedStyle(e).direction)) === 'ltr');
      await common(p, `${tag} code`, min); await block(p, tag, `${blk('trakt')} .sync-code`, 'the code box');
      await shot(p, `devicecode-${sfx}`);
      await p.waitForSelector(`${blk('trakt')} .sync-user`, { timeout: 15000 });
      ok(`${tag}: signed in: the account's name`, /keyaru/.test(await p.textContent(`${blk('trakt')} .sync-user`)));
      await p.waitForSelector(`${blk('trakt')} .sync-now[disabled]`, { timeout: 5000 }).catch(() => undefined);
      ok(`${tag}: «Syncing…» while it runs (the button waits)`, await p.$eval(`${blk('trakt')} .sync-now`, (b) => b.disabled).catch(() => false));
      await shot(p, `syncing-${sfx}`);
      await p.waitForSelector(`${blk('trakt')} .sync-result`, { timeout: 15000 }); fake.cfg.delay = 0;
      const line = (await p.textContent(`${blk('trakt')} .sync-result`)).trim();
      ok(`${tag}: the result line`, lang === 'en' ? line === 'Brought: 1 · Sent: 0 · Skipped: 1' : /1/.test(line), line);
      ok(`${tag}: the switches shown as switches`, await p.evaluate(() => ['scrobble', 'history', 'watchlist', 'wlpush', 'resume'].every((k) => document.querySelector(`#sync .sync-sw-${k} input[type=checkbox]`))));
      await p.click(`${blk('trakt')} .sync-sw-watchlist`); await p.waitForTimeout(150);
      ok(`${tag}: a switch kept for this profile`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.sync.trakt.p1.state')).prefs.watchlist)) === false);
      await common(p, `${tag} signed in`, min); await block(p, tag, blk('trakt'), 'Trakt block (signed in)');
      await shot(p, `signedin-${sfx}`);
      // ---- one error, Try again
      fake.S.trakt.limit = { path: '/sync/last_activities', times: 1, retryAfter: 120 };
      await p.click(`${blk('trakt')} .sync-now`); await p.waitForSelector(`${blk('trakt')} .sync-error`, { timeout: 15000 });
      const err = (await p.textContent(`${blk('trakt')} .sync-error`)).trim();
      ok(`${tag}: one error with «Try again» (the wait the service asked said)`, (await p.$$('#sync .sync-error')).length === 1 && /120/.test(err) && !!(await p.$(`${blk('trakt')} .sync-retry`)), err);
      await common(p, `${tag} error`, min); await block(p, tag, `${blk('trakt')} .sync-error`, 'the error');
      await shot(p, `error-${sfx}`);
      await p.click(`${blk('trakt')} .sync-retry`); await p.waitForFunction(() => !document.querySelector('#sync .sync-error') && document.querySelector('#sync .sync-result'), null, { timeout: 15000 });
      ok(`${tag}: Try again: the error gone`, !(await p.$('#sync .sync-error')));
      // ---- sign-out
      await p.click(`${blk('trakt')} .sync-out`); await p.waitForSelector(`${blk('trakt')} .sync-signin`);
      ok(`${tag}: signed out: revoked, forgotten, the id kept`, fake.S.trakt.revoked.length > 0 && (await p.evaluate(() => localStorage.getItem('kt.sync.trakt.p1.token'))) === null && (await p.$eval(`${blk('trakt')} .sync-signin`, (b) => !b.disabled)));
      ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
      await ctx.close();
      // ---- light theme: the blocks still read
      const L = await open({ pc, w: pc ? 1280 : 412, h: 860, lang, theme: 'light' });
      await block(L.p, `${tag} light`, blk('simkl'), 'Simkl block');
      ok(`${tag} light: no yellow, amber or orange`, (await warmIn(L.p)).length === 0, await warmIn(L.p));
      await L.ctx.close();
    }
  }
  await br.close(); web.close(); fake.close();
  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
