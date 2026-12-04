// One check for a dialog, shared by the walks (libwalk, p14walk, p15walk): its surface fully opaque, its text at least
// 4.5:1 against what is really behind it, and nothing of the page reachable through it — every point sampled over it
// belongs to it. Read once its opening animation is over. Colours are read as the browser gives them: rgb()/rgba()
// (0-255) and color(srgb r g b / a) (0-1), the second what color-mix() resolves to.
// Not a test by itself (listed in tests/not-in-ci.json): required by the walks.

/** In the page: a computed colour as [r, g, b, a] with r, g, b in 0-255. */
function rgbaIn() {
  return (c) => {
    if (!c || c === 'transparent') return [0, 0, 0, 0];
    const fn = /^color\(\s*(srgb|srgb-linear|display-p3)\s+([^)]*)\)/i.exec(c);
    if (fn) {
      const [rgbPart, aPart] = fn[2].split('/'); const v = rgbPart.trim().split(/\s+/).map((x) => (x === 'none' ? 0 : x.endsWith('%') ? Number(x.slice(0, -1)) / 100 : Number(x)));
      const lin = fn[1].toLowerCase() === 'srgb-linear'; const enc = (x) => (lin ? (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) : x);
      const a = aPart === undefined ? 1 : aPart.trim().endsWith('%') ? Number(aPart.trim().slice(0, -1)) / 100 : Number(aPart.trim());
      return [enc(v[0]) * 255, enc(v[1]) * 255, enc(v[2]) * 255, Number.isFinite(a) ? a : 1];
    }
    const m = c.match(/-?[\d.]+%?/g); if (!m) return [0, 0, 0, 0];
    const n = m.map((x) => (x.endsWith('%') ? Number(x.slice(0, -1)) / 100 : Number(x)));
    return [n[0], n[1], n[2], n[3] === undefined ? 1 : n[3]];
  };
}

/** Measured in the page: { alpha, low: [...], through: [...] } or { missing: true }. `skip` — a selector whose text
 *  is not read (locked rows, made faint on purpose). */
async function measure(p, sel, skip = '') {
  const inPage = ({ sel, skip }, rgba) => {
    const el = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').pop(); if (!el) return { missing: true };
    const bgOf = (e) => { for (let x = e; x; x = x.parentElement) { const c = rgba(getComputedStyle(x).backgroundColor); if (c[3] >= 0.99) return c; if (x === el) break; } return rgba(getComputedStyle(el).backgroundColor); };
    const lum = ([r, g, b]) => { const f = (v) => { v = Math.max(0, Math.min(255, v)) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const alpha = rgba(getComputedStyle(el).backgroundColor)[3];
    const low = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const host = n.parentElement; if (!n.textContent.trim() || !host || host.offsetParent === null) continue;
      if (host.closest('[disabled], [aria-disabled=true], .hl-locked, input' + (skip ? `, ${skip}` : ''))) continue;
      const cs = getComputedStyle(host); if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.99) continue;
      const fg = rgba(cs.color); const bg = bgOf(host); const k = ratio(fg, bg);
      if (k < 4.5) low.push({ t: n.textContent.trim().slice(0, 24), k: Math.round(k * 100) / 100, fg: cs.color, bg: `rgb(${bg.slice(0, 3).map(Math.round).join(',')})` });
    }
    const b = el.getBoundingClientRect(); const out = [];
    for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) { const x = b.left + (b.width * i) / 6, y = b.top + (b.height * j) / 6; if (y > innerHeight - 1 || x > innerWidth - 1) continue; const at = document.elementFromPoint(x, y); if (at && !el.contains(at)) out.push(at.className?.baseVal ?? at.className); }
    return { alpha, low: low.slice(0, 6), through: out.slice(0, 6) };
  };
  // (One expression, the colour reader passed in as source: no eval in the page.)
  return p.evaluate(`(${inPage.toString()})(${JSON.stringify({ sel, skip })}, (${rgbaIn.toString()})())`);
}

/** The three checks, told through the walk's own `ok(name, cond, extra)`. */
async function surface(p, ok, tag, sel, what, o = {}) {
  await p.waitForTimeout(o.wait ?? 700);
  const r = await measure(p, sel, o.skip);
  ok(`${tag}: ${what}: the surface is opaque (alpha 1)`, !r.missing && r.alpha >= 0.999, r);
  ok(`${tag}: ${what}: its text has a contrast of 4.5:1 or more`, !r.missing && r.low.length === 0, r.low);
  ok(`${tag}: ${what}: nothing of the page shows or can be reached through it`, !r.missing && r.through.length === 0, r.through);
  return r;
}

/** Node side, for a colour string read from the page. */
const rgbaOf = rgbaIn();
/** A colour in the forbidden yellow, amber or orange hues (about 20°–75°, not grey, not see-through). */
function warm(c) {
  const [r, g, b, a] = typeof c === 'string' ? rgbaOf(c) : c; if (a !== undefined && a < 0.05) return false;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false;
  let hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? ((b - r) / (mx - mn)) * 60 + 120 : ((r - g) / (mx - mn)) * 60 + 240; if (hue < 0) hue += 360;
  return hue >= 20 && hue <= 75;
}

module.exports = { surface, measure, rgbaOf, warm };
