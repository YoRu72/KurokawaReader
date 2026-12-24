// An Android phone's window and bars around a page in a browser, for tests/readbars.cjs of both apps: the made-up plugin
// resizes the page as the real window does (fitted between the bars, or under them) a moment after it is asked, tells the
// bars' heights as KtReadBars.java does, and keeps what it was asked. `systemBars` and `setImmersive` do what they did
// before: another window at every change. `watch` / `seen`: every frame of the second after a tap.
const PHONE = { w: 412, h: 915, top: 36, bottom: 48, left: 0, right: 0, cut: { top: 30, bottom: 0, left: 0, right: 0 } };
const inner = (s) => ({ width: s.w - s.left - s.right, height: s.h - s.top - s.bottom });

/** Before the page is opened; `name`: the plugin's. */
async function phoneBars(p, name) {
  p.phone = { ...PHONE }; await p.setViewportSize(inner(p.phone));
  await p.exposeFunction('__fit', async (under) => { const s = p.phone; await p.setViewportSize(under ? { width: s.w, height: s.h } : inner(s)); });
  await p.addInitScript(`(${(name, shape) => {
    const heard = {}, P = window.__phone = { asked: [], on: false, show: true, over: false, back: false, shape, resizes: 0, roots: 0 };
    const tell = (ev, x) => (heard[ev] || []).forEach((f) => f(x)); const later = (f) => new Promise((k) => setTimeout(() => k(f()), 60));
    P.sizes = (under = P.on && !P.over) => { const s = P.shape; return { top: Math.max(s.top, s.cut.top), bottom: s.bottom, left: Math.max(s.left, s.cut.left), right: Math.max(s.right, s.cut.right), cut: s.cut, w: s.w, h: s.h, key: 0, over: P.over, under, back: P.back }; };
    P.tell = () => tell('readBars', P.sizes());
    const api = {
      addListener: (ev, f) => { (heard[ev] ||= []).push(f); return Promise.resolve({ remove() {} }); }, list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      readBars: async (o) => { P.asked.push(['readBars', o]); const was = P.on; P.on = o.on; P.show = o.show !== false || !o.on; if (was !== o.on) void later(() => window.__fit(o.on)).then(() => (P.on ? P.tell() : tell('readBars', {}))); return o.on ? P.sizes(was) : {}; },
      systemBars: async (o) => { P.asked.push(['systemBars', o]); await later(() => window.__fit(o.mode !== 'show')); }, setImmersive: async (o) => { P.asked.push(['setImmersive', o]); await later(() => window.__fit(o.on)); },
    };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { [name]: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => Promise.resolve({ remove() {} }), getLaunchUrl: async () => null, minimizeApp() {}, exitApp() {} } } };
    addEventListener('resize', () => { P.resizes++; });
    document.addEventListener('DOMContentLoaded', () => new MutationObserver((l) => { P.roots += l.length; }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] }));
    /** Every frame from now: the window's height, where what is read stands, and the bars' room (`top`, `foot`: their elements). */
    P.watch = (page, top, foot) => {
      /* (the one nearest to the middle of the screen) */
      const mid = innerHeight / 2, off = (x) => { const r = x.getBoundingClientRect(); return r.height > 8 && r.bottom > 0 && r.top < innerHeight ? Math.max(0, r.top - mid, mid - r.bottom) : 1e9; }; const el = [...document.querySelectorAll(page)].map((x) => [off(x), x]).filter((x) => x[0] < 1e9).sort((a, b) => a[0] - b[0])[0]?.[1]; if (!el) return false;
      const rows = []; let go = true; const t0 = performance.now(), n0 = P.resizes, m0 = P.roots;
      const at = () => {
        const r = el.getBoundingClientRect(), q = (s) => document.querySelector(s), a = q(top), b = foot && q(foot), away = !!document.querySelector('.reader-view.immersive'); /* (On the phone's glass: a fitted window begins below its status bar.) */ const from = innerHeight < P.shape.h ? P.shape.top : 0; rows.push({ t: Math.round(performance.now() - t0), h: innerHeight, y: +(r.top + from).toFixed(2), x: +r.left.toFixed(2), w: +r.width.toFixed(2), tall: +r.height.toFixed(2), away, top: a && parseFloat(getComputedStyle(a).paddingTop), slid: b ? new DOMMatrix(getComputedStyle(b).transform).m42 : 0, foot: b ? Math.max(0, ...[...b.querySelectorAll('button')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().bottom)) : 0 }); if (go) requestAnimationFrame(at);
      };
      at(); P.seen = () => { go = false; return { rows, resizes: P.resizes - n0, roots: P.roots - m0 }; }; return true;
    };
  }})(${JSON.stringify(name)}, ${JSON.stringify(PHONE)})`);
  p.asked = () => p.evaluate(() => window.__phone.asked.splice(0));
  /** The phone turned, folded, split: its new shape, and the shell's word a moment after. */
  p.turn = async (shape) => { p.phone = shape; await p.evaluate((s) => { window.__phone.shape = s; }, shape); await p.setViewportSize({ width: shape.w, height: shape.h }); await p.waitForTimeout(40); await p.evaluate(() => window.__phone.tell()); };
}

/** What happened while `act` was done and for a second after: { resizes, roots, moved, first, rows }. */
async function during(p, sel, act, ms = 1000) {
  if (!(await p.evaluate(([a, b, c]) => window.__phone.watch(a, b, c), [sel.page, sel.top, sel.foot]))) throw new Error(`nothing to watch: ${sel.page}`);
  await act(); await p.waitForTimeout(ms); const s = await p.evaluate(() => window.__phone.seen()); const ys = s.rows.map((r) => r.y), span = (k) => { const v = s.rows.map((r) => r[k]); return +(Math.max(...v) - Math.min(...v)).toFixed(2); };
  /* (where the foot comes to stand, whatever its slide has got to) */ const rest = s.rows.at(-1).slid; for (const r of s.rows) r.foot = +(r.foot - r.slid + rest).toFixed(2);
  const was = s.rows[0].away, i = s.rows.findIndex((r) => r.away !== was);
  return { resizes: s.resizes, roots: s.roots, frames: s.rows.length, moved: span('y'), aside: Math.max(span('x'), span('w'), span('tall')), high: span('h'), turned: i > 0, first: s.rows[i > 0 ? i : 0], last: s.rows.at(-1), ys };
}
module.exports = { phoneBars, during, PHONE };
