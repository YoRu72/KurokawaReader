// The phone as a drive holds it: adb, the whole screen as a picture, the app's page over its DevTools socket, and real
// touches at what the page shows. The manga drive's (mangaandroid.mjs); the player's drive (mpvandroid.mjs) has its own of
// the same kind, with what only a player needs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const PKG = process.env.KT_PKG || 'app.kurokawa.tools';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const must = (c, what) => { if (!c) throw new Error(what); return c; };
export async function until(fn, ms, every = 400) { const t0 = Date.now(); for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v || Date.now() - t0 > ms) return v; await sleep(every); } }

/* ---------- adb ---------- */
export const adbRaw = (a, o = {}) => { const r = spawnSync('adb', a, { encoding: o.bin ? null : 'utf8', maxBuffer: 256 << 20, timeout: o.timeout ?? 60000 }); if (r.error) throw r.error; return r; };
export const adb = (...a) => { const r = adbRaw(a); return String(r.stdout || '') + (r.status ? String(r.stderr || '') : ''); };
export const sh = (cmd, timeout) => String(adbRaw(['shell', cmd], { timeout }).stdout || '').replace(/\r/g, '').trim();
export const tap = (x, y) => sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
export const key = (k) => sh(`input keyevent ${k}`);
export const BACK = 4, HOME = 3, WAKE = 224, SLEEP = 223;
export const pidOf = (name) => sh(`pidof ${name}`).split(/\s+/)[0] || '';
/** Ends a process the hard way, as the phone itself does when it needs the memory. */
export function kill(pid, signal = 9) { const a = sh(`run-as ${PKG} kill -${signal} ${pid} 2>&1`); if (/not permitted|denied|unknown|not debuggable/i.test(a)) return `${a} / su: ${sh(`su 0 kill -${signal} ${pid} 2>&1`)}`; return a; }
/** Its memory in MB (PSS), or 0. */
export function memory(name) { const m = /TOTAL(?: PSS)?:?\s+(\d+)/.exec(sh(`dumpsys meminfo ${name}`, 30000)); return m ? Math.round(+m[1] / 1024) : 0; }

/** What the app's processes, those that have ended too, have said since then, warnings and worse: the last `most` lines. */
export function said(since, most = 30) {
  const d = new Date(since - 2000), two = (n) => String(n).padStart(2, '0'), l = adb('logcat', '-d', '-v', 'threadtime', '-T', `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.000`).split('\n'); for (const x of l) { const m = /Start proc (\d+):app\.kurokawa\.tools\b/.exec(x); if (m) OURS.add(m[1]); } for (const n of [PKG, `${PKG}:manga`]) { const p = pidOf(n); if (p) OURS.add(p); }
  return l.filter((x) => { const m = /^\S+ \S+\s+(\d+)\s+\d+ ([VDIWEF]) /.exec(x); return m && OURS.has(m[1]) && 'WEF'.includes(m[2]); }).slice(-most).map((x) => x.trim().slice(0, 300));
}
const OURS = new Set();

/* ---------- the screen: adb's raw picture of it (RGBA), kept as PNG ---------- */
export function grab() {
  const b = adbRaw(['exec-out', 'screencap'], { bin: true, timeout: 30000 }).stdout;
  const w = b.readUInt32LE(0), h = b.readUInt32LE(4), head = b.length - w * h * 4;
  if (!(head === 12 || head === 16)) throw new Error(`screencap: ${b.length} bytes for ${w}×${h}`);
  return { w, h, px: b.subarray(head) };
}
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
export function writePng(g, file) {
  const raw = Buffer.alloc((g.w * 3 + 1) * g.h);
  for (let y = 0; y < g.h; y++) { const o = y * (g.w * 3 + 1); for (let x = 0; x < g.w; x++) { const i = (y * g.w + x) * 4, j = o + 1 + x * 3; raw[j] = g.px[i]; raw[j + 1] = g.px[i + 1]; raw[j + 2] = g.px[i + 2]; } }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(g.w, 0); head.writeUInt32BE(g.h, 4); head[8] = 8; head[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}

/* ---------- the results: a row and a picture for each ---------- */
export class Report {
  constructor(out) { this.out = path.resolve(out); this.rows = []; this.n = 0; /** Markdown under the table of the summary. */ this.after = ''; fs.mkdirSync(this.out, { recursive: true }); }
  log(s) { console.log(s); fs.appendFileSync(path.join(this.out, 'drive.log'), `${new Date().toISOString().slice(11, 19)} ${s}\n`); }
  shot(name) { const file = `${String(++this.n).padStart(2, '0')}-${name}.png`; writePng(grab(), path.join(this.out, file)); return file; }
  /** `ok` null: a figure, not a check. (Written each time: what was found is kept, whatever happens after it.) */
  row(group, step, ok, note = '', shot = '', required = true) {
    this.rows.push({ group, step, ok, note: String(note).slice(0, 700), shot, required }); this.log(`${ok ? 'ok    ' : ok === null ? 'info  ' : 'NOT OK'} ${group}  ${step}${note ? ` — ${note}` : ''}${shot ? ` [${shot}]` : ''}`);
    const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 320);
    fs.writeFileSync(path.join(this.out, 'results.json'), JSON.stringify(this.rows, null, 1));
    fs.writeFileSync(path.join(this.out, 'summary.md'), ['| | Step | Result | Note | Picture |', '|---|---|---|---|---|', ...this.rows.map((r) => `| ${r.group} | ${cell(r.step)} | ${r.ok ? 'ok' : r.ok === null ? 'figure' : r.required ? '**not ok**' : 'not ok (not required)'} | ${cell(r.note)} | ${r.shot} |`), ...(this.after ? ['', this.after] : [])].join('\n') + '\n');
  }
  /** One thing to prove. What it returns is its row: { ok, note, shot }; what it throws is a «not ok», with a picture of the screen as it was. */
  async step(group, name, fn, required = true) {
    this.log(`-- ${name}`); const t0 = Date.now();
    try { const r = (await fn()) || {}; this.row(group, name, r.ok === undefined ? true : r.ok, r.note, r.shot, required); return r.ok !== false; }
    catch (e) { let s = ''; try { s = this.shot('not-ok-' + name.replace(/[^a-z0-9]+/gi, '-').slice(0, 44).toLowerCase()); } catch { /* no picture */ } this.row(group, name, false, String(e?.message ?? e).split('\n')[0], s, required); return false; }
    finally { if (this.rows.at(-1)?.ok === false) try { for (const l of (await this.clue?.(t0)) ?? []) this.log(`   | ${l}`); } catch (x) { this.log(`   | ${x.message}`); } }
  }
  get failed() { return this.rows.filter((r) => r.ok === false && r.required).length; }
}

/** A value as DevTools tells of it: an object by what stands in it, not as «Object». */
export const inWords = (a) => String(a.value ?? (a.preview?.properties?.length && !/^\w*Error\b/.test(a.description ?? '') ? `{${a.preview.properties.map((p) => `${p.name}: ${p.value ?? p.type}`).join(', ')}}` : a.description ?? ''));

/* ---------- the page over DevTools (raw: a web view refuses a driver that takes the whole browser) ---------- */
export class Page {
  static async open(port) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const t = list.find((x) => x.type === 'page' && /^https?:\/\/localhost/.test(x.url)); if (!t) throw new Error('targets: ' + list.map((x) => `${x.type} ${x.url}`).join(', '));
    const p = new Page(); await p.connect(`ws://127.0.0.1:${port}/devtools/page/${t.id}`); return p;
  }
  connect(url) {
    this.n = 0; this.wait = new Map(); this.errors = [];
    return new Promise((res, rej) => {
      const ws = new WebSocket(url); this.ws = ws;
      ws.onopen = async () => { try { await this.send('Runtime.enable'); await this.send('Page.enable').catch(() => {}); res(); } catch (e) { rej(e); } };
      ws.onerror = (e) => rej(new Error('the page’s socket: ' + (e.message || 'error')));
      ws.onclose = () => { this.closed = true; for (const [, w] of this.wait) w.rej(new Error('the page’s socket closed')); this.wait.clear(); };
      ws.onmessage = (m) => {
        const j = JSON.parse(String(m.data));
        if (j.id && this.wait.has(j.id)) { const w = this.wait.get(j.id); this.wait.delete(j.id); if (j.error) w.rej(new Error(`${w.method}: ${j.error.message}`)); else w.res(j.result); return; }
        if (j.method === 'Runtime.exceptionThrown') this.errors.push('pageerror: ' + String(j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text).slice(0, 400));
        else if (j.method === 'Runtime.consoleAPICalled') this.wrote(j.params);
      };
    });
  }
  /** What the page writes to its console. (Capacitor's bridge writes each answer under a heading, «%cresult %cPlugin.method (#7)», and of one that was refused only the bare object.) */
  wrote({ type, args = [] }) {
    if (type === 'startGroup' || type === 'startGroupCollapsed') this.under = `${String(args[0]?.value ?? '').replace(/%c/g, '').replace(/^(?:result|native) /, '')}: `; else if (type === 'endGroup') this.under = '';
    else if (type === 'error') this.errors.push(`error: ${this.under ?? ''}${args.map(inWords).join(' ')}`.slice(0, 400));
  }
  close() { try { this.ws.close(); } catch { /* closed */ } }
  send(method, params = {}, ms = 60000) {
    if (this.closed) return Promise.reject(new Error('the page’s socket closed'));
    const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => { const t = setTimeout(() => { this.wait.delete(id); rej(new Error(method + ' timed out')); }, ms); this.wait.set(id, { method, res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } }); });
  }
  /** (`fn` runs in the page: written so that an old web view can read it where it has to.) */
  async evaluate(fn, arg, ms = 60000) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(${arg === undefined ? '' : JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true, userGesture: true }, ms);
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]);
    return r.result.value;
  }
  async waitFor(fn, arg, ms = 30000, what = '') { const v = await until(() => this.evaluate(fn, arg), ms, 250); if (!v) throw new Error(`waited ${Math.round(ms / 1000)} s for ${what || String(fn).slice(0, 120)}`); return v; }
  seen(sel, ms = 30000) { return this.waitFor((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }, sel, ms, sel); }
  has(sel) { return this.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }, sel); }
  text(sel) { return this.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel); }
}

/** The app's page, once its process and its socket are there. */
export async function attach(port = 9222, ms = 90000) {
  const pid = must(await until(() => pidOf(PKG), 40000, 500), 'the app is not running');
  const sock = must(await until(() => sh('cat /proc/net/unix').match(new RegExp(`@(webview_devtools_remote_${pid})\\b`))?.[1], 60000, 500), `no DevTools socket for ${pid}: a debug build opens one`);
  adb('forward', '--remove', `tcp:${port}`); adb('forward', `tcp:${port}`, `localabstract:${sock}`);
  let last = null; const page = await until(async () => { try { return await Page.open(port); } catch (e) { last = e; return null; } }, ms, 750);
  must(page, 'no page of the app: ' + last?.message); page.pid = pid; return page;
}

/* ---------- real touches at what the page shows ---------- */
export class Hand {
  constructor(page, report) { this.page = page; this.report = report; this.cal = null; }
  /** Where the page is on the screen: one tap, caught by the page before anything else hears it. */
  async calibrate() {
    const g = grab(); const p = this.page; const dpr = await p.evaluate(() => window.devicePixelRatio);
    await p.evaluate(() => {
      window.__cal = null; const types = ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'];
      const stop = (e) => { if (!window.__cal && (e.type === 'pointerdown' || e.type === 'touchstart')) { const t = e.touches ? e.touches[0] : e; window.__cal = { x: t.clientX, y: t.clientY }; } e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
      for (const t of types) window.addEventListener(t, stop, { capture: true, passive: false }); window.__calOff = () => { for (const t of types) window.removeEventListener(t, stop, { capture: true }); };
    });
    const X = Math.round(g.w / 2), Y = Math.round(g.h * 0.42); let c = null;
    for (let i = 0; i < 3 && !c; i++) { if (i) { sh('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'); await sleep(1500); } tap(X, Y); c = await until(() => p.evaluate(() => window.__cal), 2500, 150); }
    await sleep(450); await p.evaluate(() => { window.__calOff(); }); must(c, 'a tap did not reach the page');
    const v = await p.evaluate(() => [innerWidth, innerHeight]);
    this.cal = { dpr, x: X - c.x * dpr, y: Y - c.y * dpr, key: `${g.w}x${g.h}/${v}` };
  }
  async ready() { const g = grab(); const v = await this.page.evaluate(() => [innerWidth, innerHeight]); if (!this.cal || this.cal.key !== `${g.w}x${g.h}/${v}`) await this.calibrate(); }
  /** The box of the first one of `sel` that is there (`n`: of the n-th; `says`: whose words have this in them), brought into sight and at rest. */
  async box(sel, { n = 0, says = '' } = {}) {
    const at = (look) => this.page.evaluate(([s, i, w, l]) => { const e = [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length > 0 && (!w || x.textContent.includes(w)))[i]; if (!e) return null; let r = e.getBoundingClientRect(); if (l && (r.top < 60 || r.bottom > innerHeight - 90 || r.left < 0 || r.right > innerWidth)) { e.scrollIntoView({ block: 'center', inline: 'center' }); r = e.getBoundingClientRect(); } const x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return { x, y, w: r.width, h: r.height, under: !h ? 'nothing' : e === h || e.contains(h) ? '' : `${h.tagName.toLowerCase()}.${String(h.className).slice(0, 60)}` }; }, [sel, n, says, look]);
    let b = must(await at(true), `nothing to tap: ${sel}${says ? ` «${says}»` : ''}`);
    for (let i = 0; i < 16; i++) { await sleep(160); const c = await at(false); if (c && Math.abs(c.x - b.x) < 0.5 && Math.abs(c.y - b.y) < 0.5 && !c.under) return c; if (c) b = c; }
    return b;
  }
  async tap(sel, o = {}) { await this.ready(); const b = await this.box(sel, o); if (b.under) this.report.log(`   ${sel}: ${b.under} is on top of it`); tap(this.cal.x + b.x * this.cal.dpr, this.cal.y + b.y * this.cal.dpr); return b; }
  /** A point of the page, as parts of its width and height. */
  async at(fx, fy) { await this.ready(); const v = await this.page.evaluate(() => [innerWidth, innerHeight]); tap(this.cal.x + fx * v[0] * this.cal.dpr, this.cal.y + fy * v[1] * this.cal.dpr); }
  /** Words typed into the field that has the caret. */
  type(words) { sh(`input text '${words.replace(/ /g, '%s').replace(/'/g, '')}'`); }
}

/* ---------- what is over the page: another screen of the app, a note, a lock ---------- */
export const onTop = () => { const s = sh('dumpsys activity activities', 30000); return (/(?:topResumedActivity|mResumedActivity)[=:][^\n]*?\s(\S+\/\S+)/.exec(s) || [])[1] || ''; };
/** Where something with these words is on the screen, as the phone's own reader of screens sees it (a page of another process has no other way in). */
export async function find(words, ms = 20000) {
  return until(() => { sh('uiautomator dump /sdcard/kt-ui.xml', 30000); const x = sh('cat /sdcard/kt-ui.xml'); for (const m of x.matchAll(/<node [^>]*>/g)) { const t = /\btext="([^"]*)"/.exec(m[0])?.[1] || '', d = /content-desc="([^"]*)"/.exec(m[0])?.[1] || ''; if (!t.includes(words) && !d.includes(words)) continue; const b = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(m[0]); if (b && +b[3] > +b[1] && +b[4] > +b[2]) return { x: (+b[1] + +b[3]) / 2, y: (+b[2] + +b[4]) / 2 }; } return null; }, ms, 1200);
}
/** The middle of what has this colour (0xrrggbb) on the screen: a button that no reader of screens tells of. */
export function patch(rgb, least = 60) {
  const g = grab(), n = [rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255]; let x0 = g.w, y0 = g.h, x1 = -1, y1 = -1;
  for (let y = 0; y < g.h; y += 3) for (let x = 0; x < g.w; x += 3) { const i = (y * g.w + x) * 4; if (Math.abs(g.px[i] - n[0]) + Math.abs(g.px[i + 1] - n[1]) + Math.abs(g.px[i + 2] - n[2]) > 12) continue; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 - x0 > least && y1 - y0 > least / 2 ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : null;
}
/** The app's notifications as the phone has them: number, title and words. */
export function notes() {
  const out = []; for (const b of sh('dumpsys notification --noredact', 30000).split(/NotificationRecord\(/).slice(1)) { if (!b.includes(`pkg=${PKG}`)) continue; const one = (re) => (re.exec(b) || [])[1] || ''; const id = +one(/\bid=(-?\d+)/); if (!out.some((n) => n.id === id)) out.push({ id, title: one(/android\.title=\w+ \(([^\n]*)\)/), text: one(/android\.text=\w+ \(([^\n]*)\)/) }); } return out;
}
export const locks = (tag) => sh('dumpsys power', 30000).split('\n').filter((l) => l.includes(tag) && /WAKE_LOCK/.test(l)).map((l) => l.trim());
