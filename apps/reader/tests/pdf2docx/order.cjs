// What Word asks of a .docx before it opens one, and LibreOffice does not: the children of a property element in the order of
// the format's schema (ISO/IEC 29500-1), each once, and every prefix an mc:Ignorable names declared in that part; no number that is none
// (NaN, undefined, Infinity), none beyond what Word takes — a page of 22 inches, type of 1,638 points, a name of a font of 31 letters, a
// table of 63 columns —, a paragraph at the end of every note and cell, and every link inside to a bookmark there is. Names of the faults,
// none for a sound file.
const ORDER = {
  pPr: 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange',
  rPr: 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange',
  tblPr: 'tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription tblPrChange',
  tcPr: 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark',
  sectPr: 'headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings',
  settings: 'writeProtection view zoom removePersonalInformation removeDateAndTime doNotDisplayPageBoundaries displayBackgroundShape printPostScriptOverText printFractionalCharacterWidth printFormsData embedTrueTypeFonts embedSystemFonts saveSubsetFonts saveFormsData mirrorMargins alignBordersAndEdges bordersDoNotSurroundHeader bordersDoNotSurroundFooter gutterAtTop hideSpellingErrors hideGrammaticalErrors activeWritingStyle proofState formsDesign attachedTemplate linkStyles stylePaneFormatFilter stylePaneSortMethod documentType mailMerge revisionView trackRevisions doNotTrackMoves doNotTrackFormatting documentProtection autoFormatOverride styleLockTheme styleLockQFSet defaultTabStop autoHyphenation consecutiveHyphenLimit hyphenationZone doNotHyphenateCaps showEnvelope summaryLength clickAndTypeStyle defaultTableStyle evenAndOddHeaders bookFoldRevPrinting bookFoldPrinting bookFoldPrintingSheets drawingGridHorizontalSpacing drawingGridVerticalSpacing displayHorizontalDrawingGridEvery displayVerticalDrawingGridEvery doNotUseMarginsForDrawingGridOrigin drawingGridHorizontalOrigin drawingGridVerticalOrigin doNotShadeFormData noPunctuationKerning characterSpacingControl printTwoOnOne strictFirstAndLastChars noLineBreaksAfter noLineBreaksBefore savePreviewPicture doNotValidateAgainstSchema saveInvalidXml ignoreMixedContent alwaysShowPlaceholderText doNotDemarcateInvalidXml saveXmlDataOnly useXSLTWhenSaving saveThroughXslt showXMLTags alwaysMergeEmptyNamespace updateFields hdrShapeDefaults footnotePr endnotePr compat docVars rsids mathPr attachedSchema themeFontLang clrSchemeMapping doNotIncludeSubdocsInStats doNotAutoCompressPictures forceUpgrade captions readModeInkLockDown smartTagType schemaLibrary shapeDefaults doNotEmbedSmartTags decimalSymbol listSeparator',
  font: 'altName panose1 charset family notTrueType pitch sig embedRegular embedBold embedItalic embedBoldItalic',
};
const RANK = Object.fromEntries(Object.entries(ORDER).map(([k, v]) => [k, new Map(v.split(' ').map((n, i) => [n, i]))]));
// (A section's heads and feet come first, in any order among themselves.)
const REF = /^(header|footer)Reference$/;
/** A number an attribute holds, and the least and most Word takes there. */
const LIMITS = { pgSz: { w: [144, 31680], h: [144, 31680] }, pgMar: { top: [-31680, 31680], bottom: [-31680, 31680], left: [0, 31680], right: [0, 31680] }, sz: { val: [2, 3276] }, szCs: { val: [2, 3276] }, gridCol: { w: [0, 31680] }, tcW: { w: [0, 31680] }, tblW: { w: [0, 31680] } };

module.exports = async function faults(zip) {
  const out = new Set(), aims = new Set(), marks = new Set(), calls = new Set(), notes = new Set();
  for (const name of Object.keys(zip.files).filter((n) => /\.(xml|rels)$/.test(n))) {
    const xml = await zip.file(name).async('string'), part = name.replace(/\d+/g, 'N');
    for (const m of xml.matchAll(/<[^<>]* mc:Ignorable="([^"]*)"[^<>]*>/g)) for (const p of m[1].split(/\s+/).filter(Boolean)) if (!m[0].includes(` xmlns:${p}="`)) out.add(`${part}: Ignorable names ${p}, which nothing declares`);
    // (Asked of what is written in tags, and of a drawing's places: a text may say «undefined».)
    for (const m of xml.matchAll(/<(\S+)[^<>]*="[^"<>]*(?:NaN|undefined|Infinity)[^"<>]*"[^<>]*>|<([\w:]*(?:posOffset|align))>(?!-?\d+<|\w+<\/[\w:]*align>)[^<]*</g)) if (!/^w:(?:docVar|hyperlink|instrText)$/.test(m[1] ?? '')) out.add(`${part}: a number that is none in ${m[1] ?? m[2]}`);
    for (const m of xml.matchAll(/<w:(\w+) ([^<>]*)>/g)) for (const [k, [lo, hi]] of Object.entries(LIMITS[m[1]] ?? {})) { const v = new RegExp(`w:${k}="([^"]*)"`).exec(m[2])?.[1]; if (v !== undefined && !(/^-?\d+$/.test(v) && +v >= lo && +v <= hi)) out.add(`${part}: ${m[1]} ${k} is ${v}`); }
    for (const m of xml.matchAll(/<w:(?:rFonts [^<>]*|font w:name="[^"]*")/g)) for (const [, n] of m[0].matchAll(/(?:ascii|hAnsi|cs|eastAsia|name)="([^"]*)"/g)) if (n.replace(/&\w+;/g, '&').length > 31) out.add(`${part}: a font's name of ${n.replace(/&\w+;/g, '&').length} letters`);
    for (const m of xml.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/g)) if (m[1].split('<w:gridCol').length - 1 > 63) out.add(`${part}: a table of ${m[1].split('<w:gridCol').length - 1} columns`);
    for (const m of xml.matchAll(/<\/w:tbl>(<\/w:(?:tc|footnote|ftr|hdr)>|<w:sectPr>)/g)) out.add(`${part}: a table and no paragraph before ${m[1]}`);
    for (const m of xml.matchAll(/<w:hyperlink [^<>]*w:anchor="([^"]+)"/g)) aims.add(m[1]);
    for (const m of xml.matchAll(/<w:bookmarkStart [^<>]*w:name="([^"]+)"/g)) marks.add(m[1]);
    for (const m of xml.matchAll(/<w:footnoteReference [^<>]*w:id="(\d+)"/g)) calls.add(m[1]);
    if (/\/footnotes\.xml$/.test(name)) for (const m of xml.matchAll(/<w:footnote (?![^<>]*w:type=)[^<>]*w:id="(\d+)"/g)) notes.add(m[1]);
    // (A mark, a drawing: each has a number of its own in its part.)
    for (const tag of ['w:bookmarkStart', 'wp:docPr']) { const ids = [...xml.matchAll(new RegExp(`<${tag} [^<>]*?\\b(?:w:)?id="(\\d+)"`, 'g'))].map((m) => m[1]); if (new Set(ids).size < ids.length) out.add(`${part}: two of ${tag} with one number`); }
    const open = [];
    for (const [, end, ns, tag, self] of xml.matchAll(/<(\/?)(?:(\w+):)?(\w+)(?:\s(?:"[^"]*"|[^">])*?)?(\/?)>/g)) {
      if (end) { open.pop(); continue; }
      const up = open[open.length - 1];
      if (up?.rank && ns === 'w') { const at = up.rank.get(tag); if (at === undefined) out.add(`${part}: ${tag} has no place in ${up.tag}`); else if (at < up.at || (at === up.at && !REF.test(tag))) out.add(`${part}: ${tag} comes too late in ${up.tag}`); else up.at = REF.test(tag) ? 0 : at; }
      if (!self) open.push({ tag, at: -1, rank: ns === 'w' ? RANK[tag] : undefined });
    }
  }
  // (Word leaves out a note that nothing calls, and its words with it.)
  for (const n of notes) if (!calls.has(n)) out.add('a note that nothing calls');
  for (const a of aims) if (!marks.has(a)) out.add(`a link to ${a}, a bookmark that is not there`);
  return [...out];
};
