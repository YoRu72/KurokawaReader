// Injected into the pdf.js worker by scripts/patch-pdfjs.mjs.
//
// Some PDF writers emit a broken /ToUnicode for shaped (Arabic) fonts: whole runs of glyph ids
// mapped to consecutive code points, so extracted text is nonsense ("ث ٞٮله" for "بقوله").
// The embedded font itself knows better: its cmap names the base letters, and its GSUB rules lead
// from them to every shaped form and ligature. krFontUnicode() rebuilds glyph → text from those,
// and krRepairToUnicode() uses it when the PDF's map clearly disagrees with the font.
function krFontUnicode(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o) => dv.getUint16(o), i16 = (o) => dv.getInt16(o), u32 = (o) => dv.getUint32(o);
  const tables = {};
  const n = u16(4);
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    const tag = String.fromCharCode(bytes[r], bytes[r + 1], bytes[r + 2], bytes[r + 3]);
    tables[tag] = u32(r + 8);
  }
  const map = new Map(); // gid → text
  // Every text the font gives a glyph (a glyph shared by several characters — Arial's medial yeh draws both ي and
  // Persian ی — has them all): a name the PDF gives that is one of them is right, whatever the first one says.
  const all = new Map(); // gid → Set of texts
  map.krAll = all;
  const addAll = (g, t) => { let x = all.get(g); if (!x) all.set(g, x = new Set()); if (x.has(t)) return false; x.add(t); return true; };
  // cmap: Unicode → glyph, inverted (first code point wins, so a letter is not replaced by a variant).
  const cm = tables.cmap;
  if (cm !== undefined) {
    const subs = [];
    for (let i = 0, nn = u16(cm + 2); i < nn; i++) {
      const p = u16(cm + 4 + i * 8), e = u16(cm + 6 + i * 8), off = u32(cm + 8 + i * 8);
      if (p === 3 && (e === 1 || e === 10) || p === 0) subs.push(cm + off);
    }
    for (const s of subs) {
      const fmt = u16(s);
      if (fmt === 4) {
        const seg = u16(s + 6) / 2, ends = s + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ros = deltas + seg * 2;
        for (let k = 0; k < seg; k++) {
          const end = u16(ends + k * 2), start = u16(starts + k * 2), delta = i16(deltas + k * 2), ro = u16(ros + k * 2);
          if (start === 0xffff) continue;
          for (let c = start; c <= end; c++) {
            let g;
            if (ro === 0) g = (c + delta) & 0xffff;
            else { const gp = ros + k * 2 + ro + (c - start) * 2; if (gp + 2 > bytes.length) continue; g = u16(gp); if (g) g = (g + delta) & 0xffff; }
            if (g && !(c >= 0xe000 && c <= 0xf8ff)) { addAll(g, String.fromCodePoint(c)); if (!map.has(g)) map.set(g, String.fromCodePoint(c)); } // (a symbol font's private codes say nothing)
          }
        }
      } else if (fmt === 12) {
        for (let k = 0, ng = u32(s + 12); k < ng; k++) {
          const st = u32(s + 16 + k * 12), en = u32(s + 20 + k * 12), sg = u32(s + 24 + k * 12);
          for (let c = st; c <= en && c - st < 0x10000; c++) if (!(c >= 0xe000 && c <= 0xf8ff) && c < 0xf0000) { addAll(sg + c - st, String.fromCodePoint(c)); if (!map.has(sg + c - st)) map.set(sg + c - st, String.fromCodePoint(c)); }
        }
      }
    }
  }
  const gs = tables.GSUB;
  if (gs === undefined || !map.size) return map;
  const coverage = (o) => {
    const out = [];
    const fmt = u16(o);
    if (fmt === 1) for (let i = 0, c = u16(o + 2); i < c; i++) out.push(u16(o + 4 + i * 2));
    else if (fmt === 2) for (let i = 0, c = u16(o + 2); i < c; i++) { const a = u16(o + 4 + i * 6), b = u16(o + 6 + i * 6); for (let g = a; g <= b; g++) out.push(g); }
    return out;
  };
  const subtables = []; // [type, offset]
  const ll = gs + u16(gs + 8);
  for (let i = 0, lc = u16(ll); i < lc; i++) {
    const lk = ll + u16(ll + 2 + i * 2);
    let type = u16(lk);
    for (let j = 0, sc = u16(lk + 4); j < sc; j++) {
      let st = lk + u16(lk + 6 + j * 2);
      let t = type;
      if (t === 7) { t = u16(st + 2); st = st + u32(st + 4); }
      subtables.push([t, st]);
    }
  }
  const set = (g, s) => { if (s && !map.has(g)) { map.set(g, s); return true; } return false; };
  // (Each reading of a glyph goes on to the glyph a rule makes of it.)
  const spread = (from, to) => { let ch = false; const x = all.get(from); if (x) for (const t of [...x]) ch = addAll(to, t) || ch; return ch; };
  const ligs = new Set();
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (const [t, st] of subtables) {
      try {
        if (t === 1) {
          const cov = coverage(st + u16(st + 2));
          if (u16(st) === 1) { const d = i16(st + 4); for (const g of cov) if (map.has(g)) { changed = set((g + d) & 0xffff, map.get(g)) || changed; changed = spread(g, (g + d) & 0xffff) || changed; } }
          else cov.forEach((g, i) => { if (map.has(g)) { changed = set(u16(st + 6 + i * 2), map.get(g)) || changed; changed = spread(g, u16(st + 6 + i * 2)) || changed; } });
        } else if (t === 2 || t === 3) {
          const cov = coverage(st + u16(st + 2));
          cov.forEach((g, i) => {
            if (!map.has(g)) return;
            const seq = st + u16(st + 6 + i * 2);
            const cnt = u16(seq);
            for (let k = 0; k < cnt; k++) { changed = set(u16(seq + 2 + k * 2), t === 3 || k === 0 ? map.get(g) : "\u200c") || changed; if (t === 3 || k === 0) changed = spread(g, u16(seq + 2 + k * 2)) || changed; }
          });
        } else if (t === 4) {
          const cov = coverage(st + u16(st + 2));
          cov.forEach((g, i) => {
            const ls = st + u16(st + 6 + i * 2);
            for (let k = 0, lc = u16(ls); k < lc; k++) {
              const lig = ls + u16(ls + 2 + k * 2);
              const lg = u16(lig), cc = u16(lig + 2);
              const parts = [g];
              for (let m = 1; m < cc; m++) parts.push(u16(lig + 4 + (m - 1) * 2));
              if (!parts.every((p) => map.has(p))) continue;
              const str = parts.map((p) => map.get(p)).join("").replace(/\u200c/g, "");
              // One glyph can close several ligatures ("لله" and "الله"): the shortest reading is the glyph's own.
              const had = map.get(lg);
              changed = addAll(lg, str) || changed;
              if (had === undefined) changed = set(lg, str) || changed;
              else if (ligs.has(lg) && str.length < had.length) { map.set(lg, str); changed = true; }
              // (U+FDF2 is «الله» by its name, but the font makes it of «لله»: it draws no alef — KFGQPC's do not — and the
              // word's alef is a glyph of its own.)
              else if (had === "\ufdf2" && str.normalize("NFKC") === "\u0644\u0644\u0647") { map.set(lg, str); changed = true; }
              ligs.add(lg);
            }
          });
        } else if (t === 8) {
          const cov = coverage(st + u16(st + 2));
          const bc = u16(st + 4), la = st + 6 + bc * 2, lc = u16(la), gcAt = la + 2 + lc * 2;
          cov.forEach((g, i) => { if (map.has(g)) { changed = set(u16(gcAt + 2 + i * 2), map.get(g)) || changed; changed = spread(g, u16(gcAt + 2 + i * 2)) || changed; } });
        }
      } catch { /* malformed subtable: skip */ }
    }
    if (!changed) break;
  }
  for (const [g, s] of map) if (s === "\u200c") map.delete(g);
  for (const x of all.values()) x.delete("\u200c");
  return map;
}


/* A legacy Arabic layout many Gulf books' fonts share (AL-Mohanad, AL-Mateen and the other "AL-…" fonts of their
 * maker): 256 glyphs under a symbol cmap (F0xx/F2xx), each letter's forms side by side — ب at 49–4C, ت at 4D–50 —
 * ligatures at 80–9F, harakat at E3–FE. Writers (Word's PDF export, iLovePDF…) compress its /ToUnicode into
 * ranges that count up a letter per code, so all but the first form of each run reads as the next letters
 * ("الشكس" for "الشكر"). The layout, read off the glyphs themselves: glyph id → text (the same in each of
 * these fonts; their symbol cmap's codes drift from the glyph ids past A5, the glyph ids do not). */
const KR_AL_LAYOUT = {16:"لمح",17:"لمج",22:"تر",23:"ير",24:"سم",26:"له",29:"بي",30:"تي",31:"ني",65:"ا",66:"ا",67:"أ",68:"أ",71:"إ",72:"إ",73:"ب",74:"ب",75:"ب",76:"ب",77:"ت",78:"ت",79:"ت",80:"ت",81:"ث",82:"ث",83:"ث",84:"ث",85:"ج",86:"ج",87:"ج",88:"ج",89:"ح",90:"ح",96:"ح",97:"خ",98:"خ",99:"خ",101:"د",102:"د",103:"ذ",104:"ذ",105:"ر",106:"ر",107:"ز",108:"ز",109:"س",110:"س",111:"س",112:"س",113:"ش",114:"ش",115:"ش",116:"ش",117:"ص",118:"ص",119:"ص",120:"ص",121:"ض",122:"ض",123:"ض",124:"ض",127:"ط",129:"بح",131:"تج",132:"تح",133:"تخ",134:"لج",135:"لح",136:"لخ",137:"مج",138:"مح",141:"نح",143:"يج",148:"ين",149:"لى",150:"بم",154:"جم",155:"حم",156:"خم",157:"لم",158:"مم",159:"في",161:"ط",162:"ظ",163:"ظ",166:"ع",167:"ع",168:"ع",169:"ع",170:"غ",171:"غ",172:"غ",173:"غ",174:"ف",175:"ف",176:"ف",177:"ف",178:"ق",179:"ق",180:"ق",181:"ق",182:"ك",183:"ك",184:"ك",185:"ك",186:"ل",187:"ل",188:"ل",189:"ل",190:"م",191:"م",192:"م",193:"م",194:"ن",195:"ن",196:"ن",197:"ن",198:"ه",199:"ه",200:"ه",201:"ه",202:"و",203:"و",204:"ي",205:"ي",206:"ي",207:"ي",208:"ة",209:"ة",210:"ى",211:"ى",212:"ء",213:"ئ",214:"ئ",219:"لا",220:"لا",221:"لأ",223:"لآ",225:"لإ",226:"لإ",227:"َ",228:"ُ",229:"ْ",230:"ً",232:"ّ",233:"ِ",234:"ٍ",235:"َّ",236:"ُّ",238:"ٌّ",239:"ِّ",240:"ط",241:"َ",242:"ُ",243:"ْ",244:"ً",245:"ٌ",247:"ِ",248:"ٍ",249:"َّ",250:"ُّ",251:"ًّ",254:"ٍّ"};
/** Whether a font is of that layout — a symbol cmap (no Unicode one), and the PDF's own map agreeing with the
 *  layout on most of its glyphs (the run starts and the single entries) — and if so its map put right. */
function krLegacyLayout(font, raw, properties) {
  try {
    const tu = font.toUnicode;
    if (!tu || !Array.isArray(tu._map) || !properties.composite) return false;
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    let cm = -1;
    for (let i = 0, n = dv.getUint16(4); i < n; i++) { const r = 12 + i * 16; if (raw[r] === 0x63 && raw[r + 1] === 0x6d && raw[r + 2] === 0x61 && raw[r + 3] === 0x70) cm = dv.getUint32(r + 8); }
    if (cm < 0) return false;
    // (The symbol subtable: the glyphs it reaches.)
    const lowOf = new Map();
    for (let i = 0, nn = dv.getUint16(cm + 2); i < nn; i++) {
      const p = dv.getUint16(cm + 4 + i * 8), e = dv.getUint16(cm + 6 + i * 8), s = cm + dv.getUint32(cm + 8 + i * 8);
      if (p !== 3 || e !== 0 || dv.getUint16(s) !== 4) continue;
      const seg = dv.getUint16(s + 6) / 2, ends = s + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ros = deltas + seg * 2;
      for (let k = 0; k < seg; k++) {
        const end = dv.getUint16(ends + k * 2), start = dv.getUint16(starts + k * 2), delta = dv.getInt16(deltas + k * 2), ro = dv.getUint16(ros + k * 2);
        if (start === 0xffff) continue;
        for (let c = start; c <= end; c++) {
          let g; if (ro === 0) g = (c + delta) & 0xffff; else { const gp = ros + k * 2 + ro + (c - start) * 2; if (gp + 2 > raw.length) continue; g = dv.getUint16(gp); if (g) g = (g + delta) & 0xffff; }
          if (g && (c & 0xff00) >= 0xf000 && !lowOf.has(g)) lowOf.set(g, g);
        }
      }
    }
    if (lowOf.size < 12) return false;
    const gidOf = (code) => { const m = properties.cidToGidMap; return m && m.length ? m[code] ?? code : code; };
    const base = (s) => (s || "").normalize("NFKC").replace(/[\u064b-\u065f\u0670\s]/g, "");
    let compared = 0, agree = 0, wrong = 0;
    for (const code in tu._map) {
      const g = gidOf(+code); const low = lowOf.get(g);
      if (low === undefined) continue;
      const want = KR_AL_LAYOUT[low]; if (want === undefined || !/[\u0621-\u064a]/.test(want)) continue;
      compared++;
      if (base(want) === base(tu._map[code])) agree++; else wrong++;
    }
    // (Not this layout: few letters in common, or nothing to put right.)
    if (compared < 12 || agree / compared < 0.5 || !wrong) return false;
    for (const code in tu._map) {
      const low = lowOf.get(gidOf(+code)); if (low === undefined) continue;
      const want = KR_AL_LAYOUT[low]; if (want !== undefined) tu._map[code] = want;
    }
    // (Brackets as drawn: turned back in right-to-left text, as for any map rebuilt from the font.)
    for (const code in tu._map) { const low = lowOf.get(gidOf(+code)); if (low === 0x28) tu._map[code] = "("; else if (low === 0x29) tu._map[code] = ")"; }
    font.krToUnicodeRepaired = true;
    if (globalThis.KR_FONT_DEBUG) console.log("KRF layout", properties.loadedName, properties.name, "compared", compared, "agree", agree, "fixed", wrong);
    return true;
  } catch { return false; }
}

/**
 * The bar LibreOffice stretches a justified Arabic line with — the font's own tatweel, drawn between two joined letters
 * — has no name in the PDF's map: its code was read as it stands, a space or a control character, and cut the word in two.
 * In a TrueType font whose map names Arabic letters, a glyph the map does not name and whose outline is a flat bar on
 * the line, from one side of its width to the other, is U+0640. (An underscore lies below the line, a dash above it.)
 */
function krTatweel(font, raw, properties) {
  try {
    const map = font.toUnicode && font.toUnicode._map;
    if (!raw || raw.length < 12 || !Array.isArray(map)) return;
    let letters = 0;
    for (const code in map) if (/[\u0621-\u064a\u0671-\u06d3\ufb50-\ufdff\ufe70-\ufefc]/.test(map[code] || "") && ++letters > 3) break;
    if (letters < 4) return;
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), u16 = (o) => dv.getUint16(o), i16 = (o) => dv.getInt16(o), u32 = (o) => dv.getUint32(o), t = {};
    for (let i = 0, n = u16(4); i < n; i++) { const r = 12 + i * 16; t[String.fromCharCode(raw[r], raw[r + 1], raw[r + 2], raw[r + 3])] = u32(r + 8); }
    if (t.glyf === undefined || t.loca === undefined || t.head === undefined || t.hhea === undefined || t.hmtx === undefined || t.maxp === undefined) return;
    const upm = u16(t.head + 18) || 1000, long = i16(t.head + 50) === 1, wide = u16(t.hhea + 34), count = u16(t.maxp + 4), at = (g) => (long ? u32(t.loca + g * 4) : u16(t.loca + g * 2) * 2);
    const bar = (g) => {
      if (!(g > 0 && g < count) || at(g + 1) <= at(g)) return false;
      const o = t.glyf + at(g), em = (k) => i16(o + k) / upm, advance = u16(t.hmtx + Math.min(g, wide - 1) * 4) / upm, low = em(4), high = em(8);
      return advance > 0.02 && em(2) <= 0.03 && em(6) >= advance - 0.03 && low >= -0.15 && low <= 0.08 && high >= 0.02 && high <= 0.3 && high - low <= 0.25;
    };
    // Its codes: a composite font's are its glyphs' own numbers, or lead to them by the PDF's table; a simple one's by the font's.
    const codes = [];
    if (properties.composite) { const m = properties.cidToGidMap; for (let c = 1, n = m && m.length ? m.length : count; c < n; c++) codes.push([c, m && m.length ? m[c] : c]); }
    else if (t.cmap !== undefined) for (let i = 0, n = u16(t.cmap + 2); i < n; i++) {
      const s = t.cmap + u32(t.cmap + 8 + i * 8), kind = u16(s);
      if (kind === 0) for (let c = 0; c < 256; c++) codes.push([c, raw[s + 6 + c]]);
      else if (kind === 6) for (let k = 0, first = u16(s + 6); k < u16(s + 8); k++) codes.push([first + k, u16(s + 10 + k * 2)]);
      else if (kind === 4) for (let k = 0, x2 = u16(s + 6), e = s + 14; k < x2; k += 2) {
        const last = u16(e + k), first = u16(e + x2 + 2 + k), delta = u16(e + x2 * 2 + 2 + k), ro = e + x2 * 3 + 2 + k;
        for (let c = first; c <= last && c !== 0xffff; c++) { const g = u16(ro) ? u16(ro + u16(ro) + (c - first) * 2) : c; codes.push([c >= 0xf000 && c <= 0xf0ff ? c - 0xf000 : c, g && (g + delta) & 0xffff]); }
      }
    }
    for (const [code, g] of codes) if (/^[\u0000-\u001f\ue000-\uf8ff\ufffd]*$/.test(map[code] || "") && bar(g)) map[code] = "\u0640";
  } catch { /* leave the map as it is */ }
}

function krRepairToUnicode(font, raw, properties) {
  krTatweel(font, raw, properties);
  let derived = null;
  try { if (raw && raw.length >= 12 && properties.composite && font.toUnicode) derived = krFontUnicode(raw); } catch { derived = null; }
  if (!derived) return;
  krRepairToUnicodeMap(font, raw, properties, derived);
  krWordLigatures(font, raw, properties, derived);
}

/** A composite TrueType glyph's components: [{ g, x, y }] in the order the glyph lists them (null for a simple
 *  glyph or one that cannot be read). */
function krComponents(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const tables = {};
  for (let i = 0, n = dv.getUint16(4); i < n; i++) { const r = 12 + i * 16; tables[String.fromCharCode(raw[r], raw[r + 1], raw[r + 2], raw[r + 3])] = dv.getUint32(r + 8); }
  if (tables.head === undefined || tables.loca === undefined || tables.glyf === undefined || tables.maxp === undefined) return () => null;
  const long = dv.getInt16(tables.head + 50) === 1, n = dv.getUint16(tables.maxp + 4);
  const cache = new Map();
  return (gid) => {
    if (cache.has(gid)) return cache.get(gid);
    let out = null;
    try {
      if (gid >= 0 && gid < n) {
        const off = long ? dv.getUint32(tables.loca + gid * 4) : dv.getUint16(tables.loca + gid * 2) * 2;
        const next = long ? dv.getUint32(tables.loca + gid * 4 + 4) : dv.getUint16(tables.loca + gid * 2 + 2) * 2;
        let p = tables.glyf + off;
        if (next > off && dv.getInt16(p) < 0) {
          out = []; p += 10;
          for (let more = true; more && out.length < 64; ) {
            const flags = dv.getUint16(p), g = dv.getUint16(p + 2); p += 4;
            let x, y;
            if (flags & 1) { x = dv.getInt16(p); y = dv.getInt16(p + 2); p += 4; } else { x = dv.getInt8(p); y = dv.getInt8(p + 1); p += 2; }
            if (!(flags & 2)) { x = 0; y = 0; } // (points matched, not an offset: placed by the outline itself)
            p += flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0;
            out.push({ g, x, y });
            more = !!(flags & 0x20);
          }
        }
      }
    } catch { out = null; }
    cache.set(gid, out);
    return out;
  };
}

/**
 * Word's /ToUnicode for a ligature with a haraka between its letters ("جُم" drawn as the "جم" ligature and a
 * damma of its own) gives the ligature the cluster's first characters, as many as it has letters — the mark
 * takes the place of the letter after it ("جُ" for "جم"). The text loses that letter, and the mark, drawn as
 * a glyph of its own too, comes twice.
 * The font tells the letter: its ligatures are built of a letter-shape and dots, and another ligature of the
 * same parts that differs from this one by where one dot stands — on the letter whose name both maps give, so
 * the PDF tells which — has the same letter in that place ("خم", built as "جم" with the dot above, gives "م").
 * The ligature's text becomes its letters; its marks, drawn by glyphs of their own, are theirs. Where no such
 * ligature settles it, the PDF's name stays, and the glyph is noted (`krPartial`): its text is short of a letter,
 * so a font rebuilt from the page's glyphs must not learn it as the letter it names.
 */
function krWordLigatures(font, raw, properties, derived) {
  try {
    const tu = font.toUnicode;
    if (!raw || !tu || !Array.isArray(tu._map) || !properties.composite) return;
    const MARK = /^[\u064b-\u065f\u0670\u06d6-\u06ed]$/, LETTER = /^[\u0621-\u063a\u0641-\u064a\u066e\u066f\u0671-\u06d3\u06d5]$/;
    const gidOf = (code) => { const m = properties.cidToGidMap; return m && m.length ? m[code] ?? code : code; };
    const suspects = [];
    for (const code in tu._map) {
      const cur = tu._map[code]; if (!cur || cur.length < 2) continue;
      const ch = [...cur];
      if (LETTER.test(ch[0]) && ch.some((c) => MARK.test(c)) && ch.every((c) => MARK.test(c) || LETTER.test(c))) suspects.push(+code);
    }
    if (!suspects.length) return;
    const comps = krComponents(raw);
    // The marks the font draws as glyphs of their own, and those glyphs.
    const markGlyphs = new Set(), ownMarks = new Set();
    for (const [g, t] of derived) if (MARK.test(t)) { markGlyphs.add(g); ownMarks.add(t); }
    for (const code in tu._map) { const t = tu._map[code]; if (t && MARK.test(t)) { markGlyphs.add(gidOf(+code)); ownMarks.add(t); } }
    // Ligatures the map names in letters only, by their parts.
    const byParts = new Map();
    for (const code in tu._map) {
      const t = tu._map[code]; if (!t || t.length < 2 || ![...t].every((c) => LETTER.test(c))) continue;
      const g = gidOf(+code); const cs = comps(g); if (!cs || cs.length < 2) continue;
      const key = cs.map((c) => c.g).join(",");
      (byParts.get(key) || byParts.set(key, []).get(key)).push({ g, t: [...t], cs });
    }
    const partial = []; let fixed = 0;
    for (const code of suspects) {
      const g = gidOf(code); const cs = comps(g);
      // (A glyph of one outline, or one that draws a mark itself, may well be named whole.)
      if (!cs || cs.length < 2 || cs.some((c) => markGlyphs.has(c.g))) continue;
      const cur = [...tu._map[code]];
      let fill = null, clash = false;
      for (const h of byParts.get(cs.map((c) => c.g).join(",")) || []) {
        if (h.g === g || h.t.length !== cur.length) continue;
        const moved = cs.filter((c, i) => c.x !== h.cs[i].x || c.y !== h.cs[i].y).length;
        if (moved !== 1 || cs[0].x !== h.cs[0].x || cs[0].y !== h.cs[0].y) continue;
        if (cur.filter((c, i) => !MARK.test(c) && c !== h.t[i]).length !== 1) continue;
        const f = cur.map((c, i) => (MARK.test(c) ? h.t[i] : c)).join("");
        if (fill === null) fill = f; else if (fill !== f) clash = true;
      }
      if (fill && !clash && cur.every((c) => !MARK.test(c) || ownMarks.has(c))) { tu._map[code] = fill; fixed++; }
      else partial.push(code);
    }
    // (Not "repaired" as a whole: the rest of the map, brackets among them, is still the PDF's own.)
    if (partial.length) font.krPartial = new Set(partial);
    if (globalThis.KR_FONT_DEBUG) console.log("KRF ligatures", properties.loadedName, properties.name, "fixed", fixed, "partial", partial.join(","));
  } catch { /* leave the map as it is */ }
}

function krRepairToUnicodeMap(font, raw, properties, derived) {
  try {
    let tu = font.toUnicode;
    if (!raw || raw.length < 12 || !properties.composite || !tu) return;
    const gidOf = (code) => { const m = properties.cidToGidMap; return m && m.length ? m[code] ?? code : code; };
    if (derived.size < 4) { krLegacyLayout(font, raw, properties); return; }
    // Presentation forms (the font's shaped glyphs) become plain letters. (The forms of a mark drawn alone — a shadda with
    // its fatha, U+FC60 — are written there with a space before them: they are marks, not a space.)
    // (Not in the Quran's word fonts, QCF: there each such code is a whole word, and four of them, U+FBD3 to U+FBD6, fold to
    // one letter: four words of a verse became one. Word's map runs on by one where those fonts' codes jump, U+FBB1 to U+FBD3.)
    const words = /^(?:[A-Z]{6}\+)?QCF/i.test(properties.name || "");
    const plainOf = (d) => words ? d : d.replace(/[\ufb50-\ufdff\ufe70-\ufefc]+/g, (m) => m.normalize("NFKC").replace(/ (?=[\u064b-\u0652\u0670])/g, ""));
    // No /ToUnicode at all (an identity map stands in): the text is whatever the font says its glyphs are.
    if (!Array.isArray(tu._map)) {
      if (properties.hasIncludedToUnicodeMap) return;
      const map = [];
      const cid2gid = properties.cidToGidMap;
      if (cid2gid && cid2gid.length) { for (let code = 0; code < cid2gid.length; code++) { const d = derived.get(cid2gid[code]); if (d !== undefined) map[code] = plainOf(d); } }
      else for (const [gid, d] of derived) map[gid] = plainOf(d);
      if (map.length < 4) return;
      font.toUnicode = properties.toUnicode = tu = new ToUnicodeMap(map); // (the font takes properties.toUnicode again right after)
      font.krToUnicodeRepaired = true;
      return;
    }
    let compared = 0, agree = 0;
    const norm = (s) => (words ? s || "" : (s || "").normalize("NFKC").replace(/\s+/g, ""));
    // (The PDF's name is one of the font's own readings of the glyph: right, even where the font's first reading
    // differs — Arial draws ي and Persian ی, ه and Urdu ھ with one medial glyph.)
    const reads = (code, cur) => { const x = derived.krAll && derived.krAll.get(gidOf(+code)); if (!x || !cur) return false; const c = norm(cur); for (const t of x) if (norm(t) === c) return true; return false; };
    for (const code in tu._map) {
      const d = derived.get(gidOf(+code));
      if (d === undefined) continue;
      compared++;
      if (norm(d) === norm(tu._map[code]) || reads(code, tu._map[code])) agree++;
    }
    // A sound /ToUnicode agrees with the font almost everywhere; a broken one hardly anywhere.
    if (compared >= 12 && agree / compared <= 0.6) {
      for (const code in tu._map) {
        const d = derived.get(gidOf(+code));
        // (Glyph 0 is what a font draws for a character it lacks: a map as broken as this names it by chance.)
        if (d === undefined && gidOf(+code) === 0) tu._map[code] = "\u200b";
        if (d === undefined) continue;
        const cur = tu._map[code] || "";
        // The PDF names this glyph as the tail of what the font says ("لله" for the "الله" ligature): the PDF is precise here.
        if (cur.length > 1 && /^[\u0600-\u06ff]+$/.test(cur) && norm(d) !== norm(cur) && norm(d).endsWith(norm(cur))) continue;
        if (reads(code, cur)) continue;
        tu._map[code] = plainOf(d);
      }
      font.krToUnicodeRepaired = true;
      return;
    }
    // Mostly sound: still correct single Arabic glyphs the PDF names wrongly (a lam read as meem), glyphs it
    // names nothing or a private-use character (a ligature such as "الل" left out, which loses the word's
    // start), a space it names a mark (which glues the words), and a letter it names a lone mark.
    const ar = /^[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufefc]+$/;
    const markOnly = /^[\u064b-\u065f\u0670\u06d6-\u06ed]+$/;
    const nothing = /^[\u0000-\u001f\ue000-\uf8ff\ufffd]*$/;
    let fixed = 0;
    for (const code in tu._map) {
      const d = derived.get(gidOf(+code)); const cur = tu._map[code] || "";
      if (d === undefined) continue;
      if (d === " " || d === "\u00a0") { if (cur !== " " && (markOnly.test(cur) || nothing.test(cur))) { tu._map[code] = " "; fixed++; } continue; }
      if (!ar.test(d)) continue;
      // (Nor is a letter or a mark with a shape of its own a space: Word's map says so of a letter that follows another's
      // haraka, and of a shadda drawn with its haraka.)
      if (nothing.test(cur) || cur === " ") { tu._map[code] = plainOf(d); fixed++; continue; }
      if (markOnly.test(cur) && !markOnly.test(plainOf(d))) { tu._map[code] = plainOf(d); fixed++; continue; }
      if (!ar.test(cur)) continue;
      // (A ligature named by one letter that is none of its own — «في» called «ه» — is named wrongly too.)
      const own = norm(d), said = norm(cur);
      // (And one named by its first letters only — «لم», the font's own U+FC42, called «ل» where «لَمْ» has harakat of its own:
      // Word's map gives the cluster's glyphs its characters one by one, so the meem fell to the sukun.)
      if (own.length > said.length && /^[\ufbea-\ufcf1\ufd05-\ufd3b\ufef5-\ufefc]$/.test(d) && own.startsWith(said)) { tu._map[code] = plainOf(d); fixed++; continue; }
      if (own !== said && (own.length === said.length || (own.length > said.length && ![...said].some((c) => own.includes(c)))) && !reads(code, cur)) { tu._map[code] = plainOf(d); fixed++; }
    }
    // Glyphs the PDF's map leaves out altogether (a ligature it has no name for) take the font's word.
    const m = properties.cidToGidMap; let codesOf = null;
    if (m && m.length) { codesOf = new Map(); for (let code = 0; code < m.length; code++) { const g = m[code]; if (!codesOf.has(g)) codesOf.set(g, []); codesOf.get(g).push(code); } }
    for (const [gid, d] of derived) {
      if (!ar.test(d)) continue;
      for (const code of codesOf ? codesOf.get(gid) || [] : [gid]) if (tu._map[code] === undefined) { tu._map[code] = plainOf(d); fixed++; }
    }
    // Digits: the PDF says "1" where the font draws "١" (Word's context numerals) — keep what is drawn.
    for (const code in tu._map) {
      const d = derived.get(gidOf(+code)); const cur = tu._map[code];
      if (d && /^[\u0660-\u0669\u06f0-\u06f9]$/.test(d) && /^[0-9]$/.test(cur || "")) { tu._map[code] = d; fixed++; }
    }
    if (globalThis.KR_FONT_DEBUG) { const miss = []; for (const code in tu._map) if (nothing.test(tu._map[code] || '') && derived.get(gidOf(+code)) === undefined) miss.push(code); console.log('KRF', properties.loadedName, 'fixed', fixed, 'still nothing', miss.length, miss.slice(0, 12).join(','), 'derived', derived.size, 'compared', compared, 'agree', agree); }
    if (fixed) font.krToUnicodeRepaired = true;
  } catch { /* leave the PDF's map alone */ }
}

/** Horizontal centre of a glyph's outline (font units, relative to its origin), from the TrueType glyf/loca
 *  tables — where a mark actually shows, as opposed to where it is drawn from. Cached per font. */
function krGlyphCentre(font, gid) {
  const raw = font.krRawAll;
  if (!raw) return null;
  let t = font.krGlyf;
  if (t === undefined) {
    t = null;
    try {
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const tables = {};
      for (let i = 0, n = dv.getUint16(4); i < n; i++) { const r = 12 + i * 16; tables[String.fromCharCode(raw[r], raw[r + 1], raw[r + 2], raw[r + 3])] = dv.getUint32(r + 8); }
      if (tables.head !== undefined && tables.loca !== undefined && tables.glyf !== undefined && tables.maxp !== undefined) {
        t = { dv, long: dv.getInt16(tables.head + 50) === 1, loca: tables.loca, glyf: tables.glyf, n: dv.getUint16(tables.maxp + 4), upm: dv.getUint16(tables.head + 18) || 1000, cache: new Map() };
      }
    } catch { t = null; }
    font.krGlyf = t;
  }
  if (!t || gid < 0 || gid >= t.n) return null;
  if (t.cache.has(gid)) return t.cache.get(gid);
  let c = null;
  try {
    const off = t.long ? t.dv.getUint32(t.loca + gid * 4) : t.dv.getUint16(t.loca + gid * 2) * 2;
    const next = t.long ? t.dv.getUint32(t.loca + gid * 4 + 4) : t.dv.getUint16(t.loca + gid * 2 + 2) * 2;
    if (next > off) { const g = t.glyf + off; c = ((t.dv.getInt16(g + 2) + t.dv.getInt16(g + 6)) / 2) / t.upm; }
  } catch { c = null; }
  t.cache.set(gid, c);
  return c;
}
