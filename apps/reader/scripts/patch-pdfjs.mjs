// Builds the pdf.js worker with one addition: text extraction honours /ActualText.
//
// PDFs written by LibreOffice (and others) draw Arabic with harakat as separate glyphs — a mark,
// then its letter — each moved into place, and wrap every such cluster in a marked-content span
// whose /ActualText holds the real text in reading order ("بِ"). pdf.js ignores /ActualText, so
// the text layer (copy, search, PDF → DOCX) came out as scrambled letters and marks. Here each
// span becomes one text item carrying its /ActualText, placed over the glyphs it stands for —
// what Acrobat does. Patched as text so a pdfjs-dist update fails loudly if the code moved.
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as esbuild from 'esbuild';

const require = createRequire(import.meta.url);

function replaceOnce(src, find, repl, label) {
  const i = src.indexOf(find);
  if (i < 0 || src.indexOf(find, i + 1) >= 0) throw new Error(`patch-pdfjs: anchor "${label}" not found exactly once — pdfjs-dist changed; update scripts/patch-pdfjs.mjs`);
  return src.slice(0, i) + repl + src.slice(i + find.length);
}

/** The polyfill put before pdf.js's own code (main build and worker): a ReadableStream iterable with `for await`. */
const streamIter = () => fs.readFile(new URL('./pdfjs-stream-iter.js', import.meta.url), 'utf8').then((s) => s + '\n');

export async function buildPdfWorker(outFile) {
  let src = await fs.readFile(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');

  // 1) state + helpers, declared next to the text item being built
  src = replaceOnce(src, '    const textContentItem = {', `    let krAT = null; // the /ActualText span being collected
    const krGlyphs = new WeakMap(); // item → glyphs in drawing order with their extents (until the batch is sent)
    let krLastBaseY = null, krGlyphLow = false; // baseline of the last letter drawn; a low fatha stroke (kasra)
    let krPending = []; // harakat drawn apart from their run, waiting for its letters
    let krAfterSpace = false; // the last glyph was a drawn space (a mark right after it belongs to no run yet)
    /** Place the pending marks on the letters now in this batch; at the end (or once stale) report the rest as pieces. */
    function krResolveMarks(final) {
      if (!krPending.length) return;
      const keep = [];
      for (const m of krPending) {
        if (krAttachMark(m.mark, m.x, m.y, m)) continue;
        if (final || ++m.age > 3) { m.item.transform[4] = m.x; if (m.inked) m.item.krInked = true; textContent.items.push(m.item); } else keep.push(m);
      }
      krPending = keep;
    }
    /** Put a haraka drawn at x right after the glyph under it, in an item of this batch; false when no item fits. */
    function krAttachMark(mark, x, y, m) {
      // The run whose line the mark belongs to: marks sit just above their baseline (kasra just below),
      // so the best fit is the smallest distance from the mark to a point a third of a line above the baseline.
      let best = null, bestD = Infinity;
      for (let k = textContent.items.length - 1; k >= 0; k--) {
        const it = textContent.items[k]; const g = krGlyphs.get(it);
        if (!g || it.dir !== "rtl") continue;
        const h = it.height || 10, base = it.transform[5];
        if (y < base - h * 0.6 || y > base + h * 1.2) continue;
        const hit = g.gx.find(([, a, b]) => x >= a - 0.5 && x <= b + 0.5);
        if (!hit) continue;
        const d = Math.abs(y - (base + h * 0.33));
        if (d < bestD) { bestD = d; best = { it, g, hit }; }
      }
      if (!best) return false;
      const { it, g, hit } = best;
      // A fatha stroke whose ink stands below the baseline is a kasra (legacy fonts have one stroke for both). (By
      // its ink when the font tells: a font may draw its fatha from an origin set below the baseline, ink high
      // above it — not a kasra. Without it, by its origin drawn well below.)
      if (m && m.inkY !== undefined && m.inkY !== null ? m.inkY < it.transform[5] : y < it.transform[5] - (it.height || 10) * 0.15) mark = mark.replace(/\u064e/g, "\u0650").replace(/\u064b/g, "\u064d");
      const visual = g.visual.join("");
      // Only when the item is exactly its drawing order turned round (pure right-to-left) can positions be mapped.
      if (it.str !== [...visual].reverse().join("")) return false;
      const startChar = g.visual.slice(0, hit[0]).join("").length;
      const glyphStr = g.visual[hit[0]] || "";
      const glyphLen = glyphStr.length;
      if (!glyphLen) return false;
      const chars = [...it.str];
      // The glyph's characters in reading order run from ls to ls + glyphLen; one glyph can carry two letters
      // (a ligature such as "نى"): the mark's place across the glyph, right to left, picks the letter.
      const ls = chars.length - startChar - glyphLen;
      const letters = [];
      for (let k = ls; k < ls + glyphLen; k++) if (!krMark.test(chars[k])) letters.push(k);
      let at = ls + glyphLen;
      if (letters.length > 1) {
        const f = Math.min(0.999, Math.max(0, (hit[2] - x) / Math.max(0.01, hit[2] - hit[1])));
        at = letters[Math.floor(f * letters.length)] + 1;
      }
      while (at < chars.length && krMark.test(chars[at])) at++;
      let b = at - 1; while (b >= 0 && krMark.test(chars[b])) b--;
      // (A letter never carries one haraka twice: the map may already name the mark this glyph draws — Word's
      // map of a ligature with a haraka between its letters does — and then the drawn mark is that one.)
      const twice = chars.slice(b + 1, at).includes(mark);
      if (!twice) {
        chars.splice(at, 0, mark);
        it.str = chars.join("");
        // The glyph map follows the change (the mark is part of that glyph now).
        g.visual[hit[0]] = mark + g.visual[hit[0]];
      }
      // What the mark was, kept for the reader: its colour when not its letter's (a red haraka on a black word —
      // the reason the page drew it apart), and its glyph, after its letter's, so a font rebuilt from the
      // glyphs the page draws learns the mark and where it sits on that letter.
      if (m && m.item && m.item.color !== it.color && !m.item.hidden) (it.krTints ||= []).push({ base: chars[b] || "", mark, color: m.item.color || "000000" });
      if (m && m.code !== undefined && it.krCodes && m.item && m.item.fontName === it.fontName) {
        const cs = it.krCodes; let k = -1, bd = Infinity;
        for (let i = 0; i < cs.length; i += 6) { if (!(cs[i + 5] > 0) || !cs[i + 1]) continue; const x0 = cs[i + 2], x1 = cs[i + 2] + cs[i + 5] * cs[i + 4]; const d = x < Math.min(x0, x1) ? Math.min(x0, x1) - x : x > Math.max(x0, x1) ? x - Math.max(x0, x1) : 0; if (d < bd) { bd = d; k = i; } }
        if (k >= 0) { if (!twice && cs[k + 1] !== "\uffff") cs[k + 1] += mark; cs.splice(k + 6, 0, m.code, "", m.ox, m.y, m.em, 0); }
      }
      return true;
    }
    /** Where a mark glyph's ink stands, left and right in em from its origin (null when the font cannot tell). */
    function krInkX(font, glyph) { const b = krInkBox(font, glyph); return b && b[1] - b[0] < 2 ? [b[0], b[1]] : null; }
    /** The middle of a glyph's ink, up from its origin (em; null when the font cannot tell). */
    function krInkMidY(font, glyph) { const b = krInkBox(font, glyph); return b && b[3] - b[2] < 2 ? (b[2] + b[3]) / 2 : null; }
    /** A glyph's ink box in em from its origin: [left, right, bottom, top] (null when the font cannot tell). */
    function krInkBox(font, glyph) {
      if (!font || glyph.fontChar === undefined || glyph.fontChar === null) return null;
      const cache = (font.krInkCache ||= new Map());
      if (cache.has(glyph.fontChar)) return cache.get(glyph.fontChar);
      let res = null;
      try {
        const r = font.renderer;
        const { glyphId } = lookupCmap(r.cmap, glyph.fontChar);
        const p = r.compileGlyph(r.glyphs[glyphId], glyphId);
        let lo = Infinity, hi = -Infinity, ylo = Infinity, yhi = -Infinity;
        for (let i = 0; i < p.length; ) {
          const op = p[i++]; const n = op === 0 || op === 1 ? 2 : op === 2 ? 6 : op === 3 ? 4 : 0;
          for (let k = 0; k < n; k += 2) { const x = p[i + k], y = p[i + k + 1]; if (x < lo) lo = x; if (x > hi) hi = x; if (y < ylo) ylo = y; if (y > yhi) yhi = y; }
          i += n;
        }
        if (lo < hi && ylo < yhi) res = [lo, hi, ylo, yhi];
      } catch { res = null; }
      cache.set(glyph.fontChar, res);
      return res;
    }
    /** Each mark of a right-to-left item goes after the letter its ink stands over (pdf.js puts it after the
     *  glyph drawn next, which is that letter only when the page draws each mark just before its letter). A
     *  mark over none of the item's letters stays where it is; one that then starts the item belongs to the
     *  letter before the item (\`krLead\`: readers must not take it for a mark drawn before its own letter). */
    function krPlaceMarks(it, g) {
      if (!g) return;
      const visual = g.visual, chars = [...it.str];
      if (it.str !== [...visual.join("")].reverse().join("")) return;
      const isMarks = (u) => !!u && /^[ؐ-ًؚ-ٰٟۖ-ۭ]+$/.test(u);
      const ents = g.gx.map((e) => ({ s: visual[e[0]] || "", a: e[1], b: e[2], ink: e[3] || null }));
      const bases = ents.filter((e) => e.s && !isMarks(e.s));
      const marks = ents.filter((e) => isMarks(e.s));
      if (!marks.length || !bases.length) return;
      const rev = (u) => [...u].reverse().join("");
      let moved = false;
      for (const m of marks) {
        m.host = null;
        if (m.ink) {
          const c = (m.ink[0] + m.ink[1]) / 2;
          let best = null, bd = Infinity;
          for (const q of bases) { if (c < q.a - 0.3 || c > q.b + 0.3) continue; const d = Math.abs(c - (q.a + q.b) / 2); if (d < bd) { bd = d; best = q; } }
          m.host = best; m.c = c;
        }
        // Without ink to go by (or over none of these letters): the glyph drawn after it, as pdf.js reads it.
        const k = ents.indexOf(m);
        const next = ents.slice(k + 1).find((e) => bases.includes(e)) || null;
        if (!m.ink || !m.host) m.host = m.ink ? null : next;
        if (m.host !== next) moved = true;
        if (m.host && m.c !== undefined) {
          const n = [...m.host.s].filter((ch) => !isMarks(ch)).length;
          if (n > 1) moved = true; // (a ligature: the ink picks the letter within it)
        }
      }
      const lead = marks.filter((m) => !m.host);
      // (A leading mark with ink over no letter here is the previous letter's; one without ink is judged by
      // its origin, as before: past the far edge of the item's one letter.)
      const inkLead = lead.length && lead.every((m) => m.ink);
      if (!moved) {
        if (inkLead) it.krLead = true;
        else if (lead.length && bases.length === 1 && lead.every((m) => m.a >= bases[0].b - (bases[0].b - bases[0].a) * 0.05)) it.krLead = true;
        return;
      }
      // Rebuild the text in reading order: bases right to left, each with its marks.
      const out = []; const newVis = []; const newGx = [];
      for (const m of lead) out.push(rev(m.s));
      for (let i = bases.length - 1; i >= 0; i--) {
        const q = bases[i];
        const own = [...q.s].reverse(); // the glyph's text in reading order
        const letters = []; own.forEach((ch, k) => { if (!isMarks(ch)) letters.push(k); });
        const ins = own.map(() => []);
        for (const m of marks) {
          if (m.host !== q) continue;
          let at = own.length - 1;
          if (letters.length > 1 && m.c !== undefined) {
            const f = Math.min(0.999, Math.max(0, (q.b - m.c) / Math.max(0.01, q.b - q.a)));
            at = letters[Math.floor(f * letters.length)];
            while (at + 1 < own.length && isMarks(own[at + 1])) at++;
          }
          ins[at].push(rev(m.s));
        }
        const word = own.map((ch, k) => ch + ins[k].join("")).join("");
        out.push(word);
      }
      const str = out.join("");
      if (str.length !== chars.length) return;
      it.str = str;
      for (let i = 0; i < bases.length; i++) {
        const q = bases[i];
        newGx.push([newVis.length, q.a, q.b]); newVis.push(rev(out[lead.length + bases.length - 1 - i]));
      }
      for (let i = lead.length - 1; i >= 0; i--) { newGx.push([newVis.length, lead[i].a, lead[i].b, lead[i].ink]); newVis.push(lead[i].s); }
      g.visual = newVis; g.gx = newGx;
      if (inkLead) it.krLead = true;
    }
    let krPageAT = false; // this page uses /ActualText spans: real spaces are then marked where they are drawn
    const krMark = /^[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/;
    // Fill colour and text render mode, carried on the (cloned per q/Q) text state.
    function krSetFill(rgb) {
      const hex = rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round((+v || 0) * 255))).toString(16).padStart(2, "0")).join("");
      if ((textState.krFill || "000000") !== hex) flushTextContentItem();
      textState.krFill = hex;
    }
    function krStrokeEm() {
      if (textState.krTr !== 2) return 0;
      const size = Math.abs(textState.fontSize) * Math.hypot(textState.textMatrix[0], textState.textMatrix[1]) || 1;
      return (textState.krLW ?? 1) / size;
    }
    // CMYK as pdf.js paints it on the page (a printer's magenta is a deep pink, not #FF00FF).
    function krCmyk(c, m, y, k) {
      try { const v = ColorSpaceUtils.cmyk.getRgb([c, m, y, k], 0); return [v[0] / 255, v[1] / 255, v[2] / 255]; } catch { return [1 - Math.min(1, c + k), 1 - Math.min(1, m + k), 1 - Math.min(1, y + k)]; }
    }
    function krAtBegin(props) {
      if (krAT) { krAT.depth++; return; }
      const v = props instanceof Dict ? props.get("ActualText") : null;
      if (typeof v !== "string") return;
      krAT = { str: stringToPDFString(v), depth: 1, minX: Infinity, maxX: -Infinity, anchor: null, first: null, fontName: null, color: textState.krFill || null, bold: textState.krTr === 2, hidden: textState.krTr === 3 || textState.krTr === 7 || textState.krCa === 0, strokeEm: 0 };
      krPageAT = true;
    }
    function krSpanCodes(codes, str) {
      const out = codes.slice(); let bases = 0;
      for (let i = 0; i < out.length; i += 6) if (out[i + 5] > 0) bases++;
      for (let i = 0; i < out.length; i += 6) out[i + 1] = out[i + 5] > 0 ? (bases === 1 ? str : "\uffff") : "";
      return out;
    }
    function krAtEnd() {
      if (!krAT) return false;
      if (--krAT.depth > 0) return true;
      const at = krAT; krAT = null;
      const a = at.anchor || at.first;
      if (!a || !at.str) return true;
      resetLastChars();
      const str = at.str.replace(/[\\u0000-\\u001f]/g, "");
      if (!str) return true;
      textContent.items.push({
        str,
        dir: /[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufeff]/.test(str) ? "rtl" : "ltr",
        width: Math.max(0, at.maxX - at.minX),
        height: Math.hypot(a[2], a[3]),
        transform: [a[0], a[1], a[2], a[3], at.minX === Infinity ? a[4] : at.minX, a[5]],
        fontName: at.fontName,
        hasEOL: false,
        color: at.color,
        fakeBold: at.bold,
        hidden: at.hidden || undefined,
        strokeEm: at.strokeEm,
        // One glyph: the span's text is that glyph's text; several: each glyph's own.
        // The span's text belongs to its one spacing glyph (the others are its marks); with several spacing
        // glyphs the text cannot be shared out, and their own text (often made up) is not trusted ("\uffff").
        krCodes: at.codes ? krSpanCodes(at.codes, str) : undefined,
        krSpan: at.codes ? 1 : undefined
      });
      return true;
    }
    const textContentItem = {`, 'textContentItem');

  // 2) glyphs inside a span are measured and placed, not emitted one by one
  src = replaceOnce(src, `        if (category.isInvisibleFormatMark) {
          continue;
        }
        let charSpacing = baseCharSpacing + (i + 1 === ii ? extraSpacing : 0);`, `        if (category.isInvisibleFormatMark) {
          continue;
        }
        // A legacy font's whole-word glyph (Quran word fonts, "رضي الله عنه"): its own item, as wide as its ink.
        if (!font.vertical && font.krInk?.[originalCharCode] && glyph.unicode && (glyph.unicode.length > 2 || /\s/.test(glyph.unicode)) && !krMark.test(glyph.unicode)) {
          const ink = font.krInk[originalCharCode];
          flushTextContentItem();
          ensureTextContentItem(); // registers the font style for the text layer
          textContentItem.initialized = false;
          const t0 = getCurrentTextTransform();
          const s = Math.hypot(t0[0], t0[1]);
          const tr = [...t0]; tr[4] = t0[4] + ink[0] * s;
          const u = /[\ufdf0-\ufdfd]/.test(glyph.unicode) ? glyph.unicode.normalize("NFKC") : glyph.unicode;
          textContent.items.push({ str: u, dir: /[\u0600-\u06ff]/.test(u) ? "rtl" : "ltr", width: Math.max(0.01, (ink[1] - ink[0]) * s), height: Math.hypot(t0[2], t0[3]), transform: tr, fontName: textState.loadedName, hasEOL: false, color: textState.krFill || null, hidden: (textState.krTr === 3 || textState.krTr === 7 || textState.krCa === 0) || undefined, ...(font.krNeedsUse ? { krCodes: [originalCharCode, u, t0[4], t0[5], Math.hypot(t0[2], t0[3]), glyph.width * textState.fontMatrix[0]] } : {}) });
          resetLastChars();
          textState.translateTextMatrix((glyph.width * textState.fontMatrix[0] * textState.fontSize + baseCharSpacing) * textState.textHScale, 0);
          continue;
        }
        // A glyph that stands for no text (a legacy font's kashida piece): not part of any item.
        if (glyph.unicode === "\u200b" && !font.vertical) {
          textState.translateTextMatrix((glyph.width * textState.fontMatrix[0] * textState.fontSize + baseCharSpacing) * textState.textHScale, 0);
          continue;
        }
        if (krAT && !font.vertical) {
          let cs = baseCharSpacing + (i + 1 === ii ? extraSpacing : 0);
          if (originalCharCode === 0x20) cs += textState.wordSpacing;
          const sd = glyph.width * scale; // a letter carrying its mark ("بِ") still has its full width
          ensureTextContentItem(); // registers the font style for the text layer
          textContentItem.initialized = false;
          krAT.fontName = textState.loadedName;
          if (krAT.bold && !krAT.strokeEm) krAT.strokeEm = krStrokeEm();
          const t0 = getCurrentTextTransform();
          textState.translateTextMatrix(sd * textState.textHScale, 0);
          const t1 = getCurrentTextTransform();
          if (cs) textState.translateTextMatrix(cs * textState.textHScale, 0);
          krAT.first ||= t0;
          krAT.minX = Math.min(krAT.minX, t0[4], t1[4]);
          krAT.maxX = Math.max(krAT.maxX, t0[4], t1[4]);
          // The base letter, not a mark drawn above or below it, gives the line's baseline.
          if (!krAT.anchor && glyph.width > 0 && !krMark.test(glyph.unicode || "")) krAT.anchor = t0;
          if (font.krNeedsUse) (krAT.codes ||= []).push(originalCharCode, glyph.unicode || "", t0[4], t0[5], Math.hypot(t0[2], t0[3]), glyph.width * textState.fontMatrix[0]);
          continue;
        }
        let krSpCs = baseCharSpacing + (i + 1 === ii ? extraSpacing : 0);
        if (originalCharCode === 0x20) krSpCs += textState.wordSpacing;
        if (!keepWhiteSpace && category.isWhitespace && !font.vertical && (krPageAT || glyph.unicode === " ")) {
          // A space the page draws: keep it where it is (U+2009 tells the reader it is a real word break, unlike
          // the gap-filling spaces pdf.js invents — and a justified line can squeeze a real one narrower than any
          // gap rule would take for a space).
          const cs = krSpCs;
          const t0 = getCurrentTextTransform();
          textState.translateTextMatrix((glyph.width * scale + cs) * textState.textHScale, 0);
          const t1 = getCurrentTextTransform();
          flushTextContentItem();
          resetLastChars();
          krAfterSpace = !krPageAT;
          textContent.items.push({ str: "\u2009", dir: "ltr", width: Math.max(0.01, t1[4] - t0[4]), height: Math.hypot(t0[2], t0[3]), transform: t0, fontName: textState.loadedName, hasEOL: false });
          continue;
        }
        // A haraka drawn away from the run it would join (Word draws marks after the text, jumping back to their
        // letter): report it as its own piece at its place, so readers can put it back on that letter.
        // (Also one drawn with no run under way — right after a space the page draws: it is no run's first letter.)
        if (!font.vertical && krMark.test(glyph.unicode || "") && ((krAfterSpace && !textContentItem.initialized) || (textContentItem.initialized && textContentItem.krMinX !== undefined))) {
          const mtr = getCurrentTextTransform();
          const mx = mtr[4];
          const em = Math.hypot(mtr[0], mtr[1]);
          const tol = em * 0.15;
          if (!textContentItem.initialized || mx < textContentItem.krMinX - tol || mx > textContentItem.krMaxX + tol) {
            // (A mark drawn right after one held so is no run's either: Word draws a word's harakat one after
            // another, each moved over its letter — the second must not start a run of marks of its own.)
            krAfterSpace = !krPageAT;
            flushTextContentItem();
            const t0 = getCurrentTextTransform();
            // Where the mark shows: its origin plus the centre of its outline (when the font tells).
            const ik = krInkX(font, glyph);
            const cx = ik ? mx + ((ik[0] + ik[1]) / 2) * em * textState.textHScale : null;
            // Word draws a line's harakat before its letters: hold the mark until the letters are in.
            const iy = krInkMidY(font, glyph);
            krPending.push({ mark: glyph.unicode, x: cx ?? mx, inked: cx !== null, y: t0[5], inkY: iy === null ? null : t0[5] + iy * Math.hypot(t0[2], t0[3]), age: 0, ...(font.krNeedsUse ? { code: glyph.originalCharCode, ox: mx, em } : {}), item: { str: glyph.unicode, dir: "rtl", width: 0, height: Math.hypot(t0[2], t0[3]), transform: t0, fontName: textState.loadedName, hasEOL: false, color: textState.krFill || null, hidden: (textState.krTr === 3 || textState.krTr === 7 || textState.krCa === 0) || undefined, krMark: true } });
            continue;
          }
        }
        krAfterSpace = false;
        let charSpacing = baseCharSpacing + (i + 1 === ii ? extraSpacing : 0);`, 'glyph loop');

  // 2d) marks are placed before a batch leaves, and the last ones at the end; batches hold more items
  src = replaceOnce(src, `      if (batch && length < TEXT_CHUNK_BATCH_SIZE) {
        return;
      }
      sink.enqueue(textContent, length);`, `      if (batch && length < TEXT_CHUNK_BATCH_SIZE) {
        return;
      }
      krResolveMarks(false);
      sink.enqueue(textContent, textContent.items.length);`, 'enqueue marks');
  src = replaceOnce(src, `      if (stop) {
        next(deferred);
        return;
      }
      flushTextContentItem();
      enqueueChunk();
      resolve();`, `      if (stop) {
        next(deferred);
        return;
      }
      flushTextContentItem();
      krResolveMarks(true);
      enqueueChunk();
      resolve();`, 'final marks');
  src = replaceOnce(src, 'const TEXT_CHUNK_BATCH_SIZE = 10;', 'const TEXT_CHUNK_BATCH_SIZE = 200;', 'batch size');

  // 2c) each item remembers the horizontal extent of its glyphs (for the haraka check above)
  src = replaceOnce(src, `        const textChunk = ensureTextContentItem();
        if (category.isZeroWidthDiacritic) {
          scaledDim = 0;
        }`, `        const textChunk = ensureTextContentItem();
        {
          const gtr = getCurrentTextTransform();
          const gx = gtr[4];
          // In page space: glyph units → em (font matrix) → page (full transform, page scale included).
          const gw = Math.abs(glyph.width * textState.fontMatrix[0] * Math.hypot(gtr[0], gtr[1]) * textState.textHScale);
          if (textChunk.krMinX === undefined) { textChunk.krMinX = gx; textChunk.krMaxX = gx; }
          textChunk.krMinX = Math.min(textChunk.krMinX, gx); textChunk.krMaxX = Math.max(textChunk.krMaxX, gx + gw);
          // A mark: where its ink is, to find the letter it stands over.
          let krInk = null;
          if (krMark.test(glyph.unicode || "") && !textState.font?.vertical) { const ik = krInkX(textState.font, glyph); if (ik) { const sc = Math.hypot(gtr[0], gtr[1]) * textState.textHScale; krInk = [gx + ik[0] * sc, gx + ik[1] * sc]; } }
          (textChunk.krGX ||= []).push([textChunk.str.length, Math.min(gx, gx + gw), Math.max(gx, gx + gw), krInk]);
          // The glyph's code and text, for rebuilding a subset font that has no Unicode map.
          // A fatha stroke drawn well below the last letter's baseline is a kasra (legacy fonts have one stroke for both).
          krGlyphLow = false;
          if (/^[\u064b\u064e]/.test(glyph.unicode || "")) { const iy = textState.font?.vertical ? null : krInkMidY(textState.font, glyph); krGlyphLow = krLastBaseY !== null && (iy !== null ? gtr[5] + iy * Math.hypot(gtr[2], gtr[3]) < krLastBaseY : gtr[5] < krLastBaseY - Math.hypot(gtr[2], gtr[3]) * 0.15); }
          else if (glyph.width > 0 && !krMark.test(glyph.unicode || "")) krLastBaseY = gtr[5];
          // (A glyph whose text the map gives short of a letter — see krWordLigatures — is not learnt by its text.)
          if (textState.font?.krNeedsUse) (textChunk.krCodes ||= []).push(glyph.originalCharCode, textState.font.krPartial?.has(glyph.originalCharCode) ? "\uffff" : glyph.unicode || "", gx, gtr[5], Math.hypot(gtr[2], gtr[3]), glyph.width * textState.fontMatrix[0]);
        }
        if (category.isZeroWidthDiacritic) {
          scaledDim = 0;
        }`, 'glyph extent');
  src = replaceOnce(src, `      textContent.items.push(runBidiTransform(textContentItem));
      textContentItem.initialized = false;`, `      const krItem = runBidiTransform(textContentItem);
      textContent.items.push(krItem);
      if (textContentItem.krGX) krGlyphs.set(krItem, { visual: textContentItem.str.slice(), gx: textContentItem.krGX });
      if (textContentItem.krGX && krItem.dir === "rtl") krPlaceMarks(krItem, krGlyphs.get(krItem));
      textContentItem.initialized = false;
      textContentItem.krMinX = textContentItem.krMaxX = undefined;
      textContentItem.krGX = null;
      textContentItem.krCodes = null;`, 'extent reset');

  // 2a) every text item says its fill colour and whether it is drawn bold by stroking (render mode 2)
  src = replaceOnce(src, `      textContentItem.hasEOL = false;
      textContentItem.initialized = true;`, `      textContentItem.hasEOL = false;
      textContentItem.krColor = textState.krFill || null;
      textContentItem.krBold = textState.krTr === 2;
      textContentItem.krHidden = textState.krTr === 3 || textState.krTr === 7 || textState.krCa === 0;
      textContentItem.krStrokeEm = krStrokeEm();
      textContentItem.krRepaired = !!textState.font?.krToUnicodeRepaired;
      textContentItem.initialized = true;`, 'item init');
  src = replaceOnce(src, `      const bidiResult = bidi(text, -1, textChunk.vertical);
      return {
        str: bidiResult.str,`, `      const bidiResult = bidi(text, -1, textChunk.vertical);
      let krStr = bidiResult.str;
      // Glyphs from a rebuilt map are the drawn (mirrored) brackets; in right-to-left text turn them back.
      if (textChunk.krRepaired && bidiResult.dir === "rtl") krStr = krStr.replace(/[()[\\]{}«»]/g, (c) => ({ "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "«": "»", "»": "«" })[c]);
      // A haraka drawn on its own is joined to its letter again (no space before it, not after punctuation).
      krStr = krStr.replace(/\\s+(?=[\\u064b-\\u065f\\u0670])/g, "").replace(/([\\u060c\\u061b\\u061f.,:;!])([\\u064b-\\u065f\\u0670]+)/g, "$2$1");
      return {
        str: krStr,`, 'bidi str');


  src = replaceOnce(src, `        fontName: textChunk.fontName,
        hasEOL: textChunk.hasEOL
      };
    }`, `        fontName: textChunk.fontName,
        hasEOL: textChunk.hasEOL,
        color: textChunk.krColor,
        fakeBold: textChunk.krBold,
        hidden: textChunk.krHidden || undefined,
        strokeEm: textChunk.krStrokeEm,
        krCodes: textChunk.krCodes || undefined,
        krTints: undefined
      };
    }`, 'bidi item');

  // 2b) One glyph that stands for several Arabic letters (a ligature such as "في", or a letter with
  // its mark) carries them in reading order; the whole run is later reversed from drawing order
  // to reading order, which would turn the ligature round ("يف"). Pre-reverse it so it comes out right.
  src = replaceOnce(src, `        if (!intersector) {
          textChunk.str.push(glyphUnicode);
        }`, `        if (!intersector) {
          // (A word ligature such as "ﷺ" spells out its words first.)
          // Presentation forms (a map naming the shaped glyph) become the letters themselves.
          let krU = /[\\ufb50-\\ufdff\\ufe70-\\ufefc]/.test(glyphUnicode) ? glyphUnicode.normalize("NFKC") : glyphUnicode;
          // A glyph as wide as a space that the map calls a lone mark (a space named a damma glues the words): a space.
          if (/^[\\u064b-\\u065f\\u0670]$/.test(krU) && glyph.width >= 150 && !glyph.isSpace && textState.font.krRawAll && krGlyphCentre(textState.font, glyph.originalCharCode) === null) krU = " ";
          if (krGlyphLow) krU = krU.replace(/\\u064e/g, "\\u0650").replace(/\\u064b/g, "\\u064d");
          textChunk.str.push(krU.length > 1 && /^[\\u0600-\\u06ff\\u0750-\\u077f\\ufb50-\\ufdff\\ufe70-\\ufeff ]+$/.test(krU) && /[\\u0600-\\u06ff]/.test(krU) ? [...krU].reverse().join("") : krU);
        }`, 'glyph push');

  // 3) marked content begin/end in getTextContent
  src = replaceOnce(src, `          case OPS.beginMarkedContent:
            flushTextContentItem();
            if (includeMarkedContent) {
              markedContentData.level++;`, `          case OPS.setFillGray:
            krSetFill([args[0], args[0], args[0]]);
            break;
          case OPS.setFillRGBColor:
            krSetFill(args);
            break;
          case OPS.setFillCMYKColor:
            krSetFill(krCmyk(args[0], args[1], args[2], args[3]));
            break;
          case OPS.setFillColor:
          case OPS.setFillColorN: {
            const nums = args.filter((v) => typeof v === "number");
            if (nums.length === 1) krSetFill([nums[0], nums[0], nums[0]]);
            else if (nums.length === 3) krSetFill(nums);
            else if (nums.length === 4) krSetFill(krCmyk(nums[0], nums[1], nums[2], nums[3]));
            break;
          }
          case OPS.setFillColorSpace:
            krSetFill([0, 0, 0]);
            break;
          case OPS.setLineWidth:
            if ((textState.krLW ?? 1) !== args[0] && textState.krTr === 2) flushTextContentItem();
            textState.krLW = args[0];
            break;
          case OPS.setTextRenderingMode:
            if ((textState.krTr || 0) !== args[0]) flushTextContentItem();
            textState.krTr = args[0];
            break;
          case OPS.beginMarkedContent:
            flushTextContentItem();
            if (krAT) krAT.depth++;
            if (includeMarkedContent) {
              markedContentData.level++;`, 'BMC');
  // A graphics state whose fill is fully transparent hides the text drawn under it (words laid invisibly over
  // a title drawn as outlines, as design tools do): such text says so.
  src = replaceOnce(src, `          case OPS.setGState:
            isValidName = args[0] instanceof Name;
            name = args[0].name;
            if (isValidName && emptyGStateCache.getByName(name)) {
              break;
            }
            next(new Promise(function (resolveGState, rejectGState) {`, `          case OPS.setGState:
            isValidName = args[0] instanceof Name;
            name = args[0].name;
            try {
              const krGs = isValidName ? resources.get("ExtGState")?.get(name) : null;
              const krCa = krGs instanceof Dict ? krGs.get("ca") : undefined;
              if (typeof krCa === "number") { if (((textState.krCa ?? 1) === 0) !== (krCa === 0)) flushTextContentItem(); textState.krCa = krCa; }
            } catch (e) { /* no state */ }
            if (isValidName && emptyGStateCache.getByName(name)) {
              break;
            }
            next(new Promise(function (resolveGState, rejectGState) {`, 'text gs alpha');
  src = replaceOnce(src, `          case OPS.beginMarkedContentProps:
            flushTextContentItem();
            if (includeMarkedContent) {
              markedContentData.level++;
              const mcid`, `          case OPS.beginMarkedContentProps:
            flushTextContentItem();
            krAtBegin(args[1]);
            if (includeMarkedContent) {
              markedContentData.level++;
              const mcid`, 'BDC');
  src = replaceOnce(src, `          case OPS.endMarkedContent:
            flushTextContentItem();
            if (includeMarkedContent) {
              if (markedContentData.level === 0) {`, `          case OPS.endMarkedContent:
            flushTextContentItem();
            krAtEnd();
            if (includeMarkedContent) {
              if (markedContentData.level === 0) {`, 'EMC');

  // 4) rebuild a broken /ToUnicode from the embedded font (see scripts/pdfjs-font-unicode.js)
  const fontUnicode = await fs.readFile(new URL('./pdfjs-font-unicode.js', import.meta.url), 'utf8')
    + '\n' + await fs.readFile(new URL('./pdfjs-legacy-glyphs.js', import.meta.url), 'utf8');
  src = replaceOnce(src, 'class Font {\n', (process.env.KR_FONT_DEBUG ? 'globalThis.KR_FONT_DEBUG = true;\n' : '') + fontUnicode + '\nclass Font {\n', 'class Font');
  src = replaceOnce(src, `        case "OpenType":
        case "TrueType":
        case "CIDFontType2":
          this.mimetype = "font/opentype";
          data = this.checkAndRepair(name, file, properties);`, `        case "OpenType":
        case "TrueType":
        case "CIDFontType2":
          this.mimetype = "font/opentype";
          try { krRaw = file.getBytes(); file.reset(); } catch { krRaw = null; }
          data = this.checkAndRepair(name, file, properties);`, 'font case');
  src = replaceOnce(src, `    amendFallbackToUnicode(properties);
    this.data = data;`, `    amendFallbackToUnicode(properties);
    if (krRaw) krRepairToUnicode(this, krRaw, properties);
    if (krCff) krLegacyUnicode(this, krCff, properties);
    this.data = data;`, 'font amend');
  src = replaceOnce(src, `    [type, subtype] = getFontFileType(file, properties);`, `    [type, subtype] = getFontFileType(file, properties);
    let krRaw = null, krCff = null;`, 'font raw decl');
  src = replaceOnce(src, `          const cff = subtype === "Type1C" || subtype === "CIDFontType0C" ? new CFFFont(file, properties) : new Type1Font(name, file, properties);`, `          const cff = subtype === "Type1C" || subtype === "CIDFontType0C" ? new CFFFont(file, properties) : new Type1Font(name, file, properties);
          if (cff instanceof CFFFont) krCff = cff;`, 'cff keep');

  // 5) the untouched font program travels with the font (only when extra properties are asked for:
  //    PDF → DOCX embeds the PDF's own fonts in the document).
  src = replaceOnce(src, `    if (krRaw) krRepairToUnicode(this, krRaw, properties);`, `    if (krRaw) krRepairToUnicode(this, krRaw, properties);
    if (krRaw && this.fontExtraProperties) this.krRaw = krRaw;
    this.krNoToUnicode = !properties.hasIncludedToUnicodeMap;
    if (krRaw && properties.composite && !(properties.cidToGidMap && properties.cidToGidMap.length)) this.krRawAll = krRaw;
    // A simple TrueType font with no Unicode cmap (a typical subset): its glyph uses are recorded, so
    // PDF → DOCX can give it one.
    // Any other embedded font (CFF, Type 1, composite TrueType) too: PDF → DOCX rebuilds it as a TrueType
    // font Word can carry, with a Unicode map from what its glyphs stand for.
    if (file && this.fontExtraProperties && properties.type !== "Type3" && !(krRaw && !properties.composite && krRaw[0] !== 0x4f)) {
      this.krNeedsUse = true;
      if (properties.toUnicode) properties.toUnicode.forEach((code, u) => { if ((u === 0x20 || u === " ") && this.krSpaceCode === undefined) this.krSpaceCode = +code; });
    }
    if (krRaw && this.fontExtraProperties && !properties.composite && krRaw[0] !== 0x4f) {
      try {
        const dv = new DataView(krRaw.buffer, krRaw.byteOffset, krRaw.byteLength); let cm = -1;
        for (let i = 0, n = dv.getUint16(4); i < n; i++) { const r = 12 + i * 16; if (dv.getUint32(r) === 0x636d6170) cm = dv.getUint32(r + 8); }
        let uni = false;
        if (cm >= 0) for (let i = 0, n = dv.getUint16(cm + 2); i < n; i++) { const p = dv.getUint16(cm + 4 + i * 8), e = dv.getUint16(cm + 6 + i * 8); if (p === 0 || (p === 3 && (e === 1 || e === 10))) uni = true; }
        // (A subset with a Unicode map too: subsets of one font, and a map that misses characters, are rebuilt as one.)
        this.krNeedsUse = cm >= 0;
        // The code of its space (spaces are never seen as glyph uses).
        if (this.krNeedsUse && properties.toUnicode) properties.toUnicode.forEach((code, u) => { if ((u === 0x20 || u === " ") && this.krSpaceCode === undefined) this.krSpaceCode = +code; });
      } catch { this.krNeedsUse = false; }
    }`, 'font raw keep');
  // Which font of the file a loaded font is, the same in every copy of the document that loads it: the PDF
  // converter reads pages in several workers at once, each with its own copy, whose fonts are named in the order
  // each copy met them; this tells them apart and together (one font for one descriptor and its encoding, as
  // pdf.js itself shares them; else the font's own object).
  src = replaceOnce(src, `    font.loadedName = \`\${this.idFactory.getDocId()}_\${fontID}\`;
    this.translateFont(preEvaluatedFont).then(async translatedFont => {
`, `    font.loadedName = \`\${this.idFactory.getDocId()}_\${fontID}\`;
    const krId = hash && descriptor instanceof Dict ? \`d\${descriptor.objId ?? "?"}:\${hash}\` : fontRefIsRef ? \`r\${fontRef.toString()}\` : null;
    this.translateFont(preEvaluatedFont).then(async translatedFont => {
      if (translatedFont && krId) translatedFont.krId = krId;
`, 'font id');
  src = replaceOnce(src, `const EXPORT_DATA_EXTRA_PROPERTIES = ["cMap",`, `const EXPORT_DATA_EXTRA_PROPERTIES = ["krRaw", "krToUnicodeRepaired", "krNoToUnicode", "krSpaceCode", "krLegacy", "krId", "cMap",`, 'export extra');

  // N) A composite TrueType font whose /ToUnicode leaves glyphs out — the harakat of many Arabic books (KFGQPC's fonts
  // among them): the marks are drawn but have no text, so copying, searching and PDF → Word lose them. The font's own
  // cmap still says what each glyph is: a glyph /ToUnicode does not name is given the character the font maps to it
  // (combining marks and Arabic only, where a font's own map is trustworthy); a mark /ToUnicode calls a space (as
  // these books' producer does, to keep the marks out of copied text) is a mark again.
  src = replaceOnce(src, `          charCodeToGlyphId[charCode] = glyphId;
        }
      });
    } else {
      const cmapTable = readCmapTable(tables.cmap, font, this.isSymbolicFont, properties.hasEncoding);`, `          charCodeToGlyphId[charCode] = glyphId;
        }
      });
      try {
        const tu = properties.toUnicode;
        if (tables.cmap && tu && typeof tu.amend === "function" && typeof tu.has === "function") {
          // (Read here: pdf.js's own reader prefers the Mac table — a few Latin letters — where the font has both.)
          const own = [];
          const base = (font.start || 0) + tables.cmap.offset; const savePos = font.pos;
          font.pos = base; font.skip(2); const nT = font.getUint16(); const subs = [];
          for (let i = 0; i < nT; i++) { const pid = font.getUint16(), eid = font.getUint16(), off = font.getInt32() >>> 0; if ((pid === 3 && (eid === 1 || eid === 10)) || pid === 0) subs.push(off); }
          for (const off of subs) {
            font.pos = base + off; const fmt = font.getUint16(); if (fmt !== 4) continue;
            font.skip(4); const segX2 = font.getUint16(); const n = segX2 >> 1; font.skip(6);
            const ends = [], starts = [], deltas = [], offs = [];
            for (let k = 0; k < n; k++) ends.push(font.getUint16()); font.skip(2);
            for (let k = 0; k < n; k++) starts.push(font.getUint16());
            for (let k = 0; k < n; k++) deltas.push(font.getUint16());
            const offAt = font.pos; for (let k = 0; k < n; k++) offs.push(font.getUint16());
            for (let k = 0; k < n; k++) for (let c = starts[k]; c <= ends[k] && c !== 0xffff; c++) {
              if (!((c >= 0x300 && c <= 0x36f) || (c >= 0x600 && c <= 0x6ff) || (c >= 0x8d3 && c <= 0x8ff))) continue;
              let g;
              if (offs[k] === 0) g = (c + deltas[k]) & 0xffff;
              else { font.pos = offAt + k * 2 + offs[k] + (c - starts[k]) * 2; g = font.getUint16(); if (g) g = (g + deltas[k]) & 0xffff; }
              if (g) own.push({ charCode: c, glyphId: g });
            }
            break;
          }
          font.pos = savePos;
          const byGlyph = new Map();
          for (const m of own) if (m && m.glyphId > 0 && !byGlyph.has(m.glyphId) && ((m.charCode >= 0x300 && m.charCode <= 0x36f) || (m.charCode >= 0x600 && m.charCode <= 0x6ff) || (m.charCode >= 0x8d3 && m.charCode <= 0x8ff))) byGlyph.set(m.glyphId, m.charCode);
          const add = {};
          for (const code in charCodeToGlyphId) { const u = byGlyph.get(charCodeToGlyphId[code]); const mark = u !== undefined && ((u >= 0x64b && u <= 0x65f) || u === 0x670 || (u >= 0x6d6 && u <= 0x6ed) || (u >= 0x300 && u <= 0x36f) || (u >= 0x8d3 && u <= 0x8ff)); if (u !== undefined && (!tu.has(+code) || tu.get(+code) === "" || (mark && /^\\s$/.test(tu.get(+code))))) add[code] = String.fromCodePoint(u); }
          if (Object.keys(add).length) tu.amend(add);
        }
      } catch (e) {}
    } else {
      const cmapTable = readCmapTable(tables.cmap, font, this.isSymbolicFont, properties.hasEncoding);`, 'marks from the font cmap');

  // 5) A JPEG decoded by the browser as an ImageBitmap (createImageBitmap), not through WebCodecs' ImageDecoder:
  // the same decoder and the same pixels, but each frame ImageDecoder gave was also kept in Chromium's store of
  // decoded images (discardable memory, held for the whole renderer) after pdf.js had drawn and closed it — some
  // 300 MB still there after a PDF of forty photographs had been converted, and as much while a long picture book
  // is read. An ImageBitmap's pixels are its own and go when pdf.js closes it. (ImageDecoder still where
  // createImageBitmap is missing.)
  src = replaceOnce(src, `      decoder = new ImageDecoder({
        data,
        type: "image/jpeg",
        preferAnimation: false
      });
      return (await decoder.decode()).image;`, `      if (typeof createImageBitmap === "function") {
        return await createImageBitmap(new Blob([data], {
          type: "image/jpeg"
        }));
      }
      decoder = new ImageDecoder({
        data,
        type: "image/jpeg",
        preferAnimation: false
      });
      return (await decoder.decode()).image;`, 'jpeg as an ImageBitmap');

  // 6) A large file is read a piece at a time (src/pdfkeys.ts openPdfFile). One closed while a page waited for a piece
  // asked for that piece again — and nobody answered: the worker, with its memory, stayed as long as the app. Nothing
  // is asked for once it is closed.
  src = replaceOnce(src, `    const requestId = this.currRequestId++;
    const chunksNeeded = new Set();`, `    if (this.#aborted) return Promise.reject(new AbortException("Worker was terminated."));
    const requestId = this.currRequestId++;
    const chunksNeeded = new Set();`, 'pieces asked for after the closing');
  // The last page of a branch is fetched ahead and looked at only if it comes to be needed: a broken one, its piece of the
  // file come later, was an error that nobody caught.
  src = replaceOnce(src, `          pageDictCache.put(lastKid, xref.fetchAsync(lastKid));`, `          const ahead = xref.fetchAsync(lastKid); ahead.catch(() => {}); pageDictCache.put(lastKid, ahead);`, 'a page fetched ahead');

  // 7) `for await` over a ReadableStream where the engine lacks it (WebKit): see scripts/pdfjs-stream-iter.js.
  src = (await streamIter()) + src;

  const out = await esbuild.transform(src, { minify: !process.env.NOMINIFY, format: 'esm', target: 'es2020', legalComments: 'inline' });
  await fs.writeFile(outFile, out.code);
}

/** esbuild plugin for the main pdf.js bundle: a canvas marked `krNoText` gets every page element but text
 *  (PDF → DOCX lays the page's graphics behind real, editable text). */
export const pdfjsMainPlugin = {
  name: 'kr-pdfjs-main',
  setup(build) {
    build.onLoad({ filter: /pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.mjs$/ }, async (args) => {
      let src = await fs.readFile(args.path, 'utf8');
      // (First: `for await` over a ReadableStream where the engine lacks it — WebKit; see scripts/pdfjs-stream-iter.js.)
      src = (await streamIter()) + src;
      src = replaceOnce(src, '  showText(opIdx, glyphs) {\n', '  showText(opIdx, glyphs) {\n    if (this.ctx?.canvas?.krNoText && !this.ctx.canvas.krKeepFonts?.has(this.current.font?.loadedName)) return undefined;\n', 'showText');
      // Text layer: a one-letter piece gets its true width too (pdf.js leaves it at the browser font's width,
      // so in PDFs set letter by letter — Arabic with harakat, legacy fonts — the boxes overlap their
      // neighbours, the selection highlight is off and word gaps vanish).
      src = replaceOnce(src, '    if (geom.str.length > 1) {\n      shouldScaleText = true;\n', '    if (geom.str.length > 1 || (geom.str.trim() !== "" && geom.width > 0)) {\n      shouldScaleText = true;\n', 'scale one letter');
      src = replaceOnce(src, '  showType3Text(opIdx, glyphs) {\n', '  showType3Text(opIdx, glyphs) {\n    if (this.ctx?.canvas?.krNoText) return undefined;\n', 'showType3Text');
      // A page drawn off the screen (a canvas marked `krFast`: the converter's, a cover's) goes on slice after
      // slice through a message — not one slice a screen frame, as a page shown does: twice as fast, and it goes
      // on in a page out of sight (a screen frame never comes there).
      src = replaceOnce(src, '  _scheduleNext() {\n    if (this._useRequestAnimationFrame) {\n', '  _scheduleNext() {\n    if (this._canvas?.krFast) {\n      const ch = new MessageChannel();\n      ch.port1.onmessage = () => { ch.port1.close(); this._nextBound().catch(this._cancelBound); };\n      ch.port2.postMessage(0);\n      return;\n    }\n    if (this._useRequestAnimationFrame) {\n', 'scheduleNext off screen');
      // A canvas marked `krSharedOps` is drawn from the operator list `getOperatorList()` already read for the
      // page (the converter reads it first, to find the page's rules, tables and pictures) — not from a second one
      // the worker would read again from the page's content: half the work for a page with graphics. (The lists
      // differ only in pdf.js's grouping of repeated pictures, which drawing does not need.)
      src = replaceOnce(src, '    const intentArgs = this._transport.getRenderingIntent(intent, annotationMode, printAnnotationStorage, isEditing);\n    const {\n      renderingIntent,\n      cacheKey\n    } = intentArgs;\n    this.#pendingCleanup = false;', '    const intentArgs = this._transport.getRenderingIntent(intent, annotationMode, printAnnotationStorage, isEditing, !!canvas?.krSharedOps);\n    const {\n      renderingIntent,\n      cacheKey\n    } = intentArgs;\n    this.#pendingCleanup = false;', 'render shared intent');
      src = replaceOnce(src, '    const intentPrint = !!(renderingIntent & RenderingIntentFlag.PRINT);\n    if (!intentState.displayReadyCapability) {\n', '    const intentPrint = !!(renderingIntent & RenderingIntentFlag.PRINT);\n    if (!intentState.displayReadyCapability && canvas?.krSharedOps && intentState.operatorList?.lastChunk) {\n      intentState.displayReadyCapability = Promise.withResolvers();\n      intentState.displayReadyCapability.resolve(!!intentState.krTransparency);\n    }\n    if (!intentState.displayReadyCapability) {\n', 'render shared list');
      src = replaceOnce(src, '    this._stats?.timeEnd("Page Request");\n    intentState.displayReadyCapability?.resolve(transparency);\n', '    this._stats?.timeEnd("Page Request");\n    intentState.krTransparency = transparency;\n    intentState.displayReadyCapability?.resolve(transparency);\n', 'keep transparency');
      // A file read a piece at a time (src/pdfkeys.ts openPdfFile) closed while a page's text was coming: the text was
      // waited for without end, and what waited held the whole closed book. Its streams end with it.
      src = replaceOnce(src, '      this.#networkStream?.cancelAllRequests(new AbortException("Worker was terminated."));\n', '      this.#networkStream?.cancelAllRequests(new AbortException("Worker was terminated."));\n      if (this.#networkStream) for (const x of Object.values(this.messageHandler?.streamControllers ?? {})) if (!x.isClosed) { x.isClosed = true; x.controller.error(new AbortException("Worker was terminated.")); }\n', 'streams end with the document');
      return { contents: src, loader: 'js' };
    });
  },
};
