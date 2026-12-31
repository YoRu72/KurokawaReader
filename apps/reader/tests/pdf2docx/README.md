# PDF → DOCX fidelity checks

Regression tools for the layout-keeping PDF → Word converter (`src/pdf2docx.ts`).

1. `node scripts/build.mjs`
2. `node tests/pdf2docx/convert.cjs <file.pdf> <outdir>` — imports the PDF into the built app (headless Chromium),
   converts it to Word, saves `outdir/out.docx`, renders it with LibreOffice to `outdir/out.pdf`, and writes page
   images `a-N.png` (original) and `b-N.png` (converted). `PW=<password>` answers password prompts;
   `NOLO=1` skips the LibreOffice step (large books).
3. `node tests/pdf2docx/metrics.mjs <file.pdf> <outdir>/out.pdf` — matches text lines between the two and prints,
   per page, the baseline error (mean/max, points) and line-edge differences, plus the page counts.

Judge the result *without* the PDF's fonts installed — that is what a reader of the .docx has. The converter
embeds the PDF's own fonts; a subset font with no Unicode map (LibreOffice, many Arabic PDFs) is rebuilt first
(`src/fontfix.ts`: cmap, Arabic positional forms, ligatures in the PDF's priority, contextual variants, mark
positions). LibreOffice is a development aid: Word is the reference renderer for right-to-left layout.

`gsub-sim.py <font.ttf> <text>…` prints the glyphs a rebuilt font gives for a text (positional forms, rlig, calt),
to compare with the glyph codes the PDF used.

`corpus/` has the sources of the varied test PDFs: `mkdocx.py` (Word-style documents: report, two columns,
mixed Arabic/English table, CJK, landscape, tables with merged cells (gridSpan and vMerge, both directions) with coloured words and red harakat, pages filled to their last line — saved as .docx, then `soffice --convert-to pdf`), LaTeX
(`paper.tex` two-column with a formula, table and footnote; `t3.tex` Type 3 fonts; `xe.tex` XeLaTeX), and `mkdesign.py` (what Canva and Figma export: every glyph placed on its own, wide tracking, rotated text, overlapping layers, a background picture, a title drawn as outlines — `design.pdf`). LibreOffice does not turn rotated text boxes; Word does. Add
encrypted copies with `qpdf --encrypt`.
Target on the reference Arabic books: same page count, mean baseline error under 2 pt.

`node tests/pdf2docxrules.cjs` (CI-safe) converts `tests/pdf2docx/fixtures/merged.pdf`, `fullpage.pdf` (LibreOffice output of
the corpus's merged.docx and fullpage.docx) and a ruled table made with pdf-lib, and checks word/document.xml: spans and
vertical merges, each word's cell, run colours (coloured marks as runs of their own), a section per PDF page; with
`soffice` on the PATH it also checks the rendered page counts. `LINE=fit` with convert.cjs logs each line's width check
(PDF width, glyph advances, spaces) — lines wider than the page get narrower spaces.

## What a PDF made by Word still tells of the .docx

Word's «Save as PDF» writes a structure tree but no style names, alignment or spacing. These are read back from what it drew,
only where the tree names the paragraphs (`src/pdftags.ts`); measured on an Arabic book of 1061 pages, all lines.

- **How a line was justified** (`src/kashida.ts`). «Justify» (`both`) puts the room into the spaces, which all widen alike, and
  draws no tatweel. «Justify Low» (`lowKashida`) puts one tatweel into a word at a time; the spaces keep the font's own width
  and take what is less than one tatweel. A paragraph's last line is never stretched, nor one that is not justified: a tatweel
  there was typed, and stays in the text. The others go, and `w:jc` makes Word draw them again. In a kashida line a typed one
  cannot be told from a drawn one. Medium and high kinds are guessed from their names: no sample had them.
- **Whether it was justified at all.** A justified line ends at the margin to a hair (0.1 pt here); a ragged one only by chance.
- **Spaces** are glyphs of their own, drawn at every word gap, with `/ActualText` where the glyph is not the character (spaces,
  hyphens, tab leaders). Words need no guessing; an `/ActualText` never holds a word.
- **Which Word.** From 2013 on a justified line may also squeeze its spaces. Where no full line of a file does, it was laid out
  as Word 2010 or before, and `w:compatibilityMode` 14 says so: else Word breaks the lines elsewhere.
- **The layout is solved backwards** (`src/linefit.ts`, `pageSetup` in `src/pdf2docx.ts`). Every line says that its own words had
  room and that the next line's first word had none. Margins, indents and the room between lines are the plain values that hold for
  the most lines; then the lines of the paragraph just written are broken by Word's rule, and one that would break elsewhere takes
  the least change of its spaces or its edge that puts it right.
- **Lines break greedily**, each word and space at its full width in the typed size (16, though the page draws 15.96), the space
  that ends a line for nothing. Letter widths need no correction for it, and no line needs a break of its own.
- **Spaces beside other things** are drawn in the look of their neighbour: the one after a raised note number is small and raised
  too, and still a space of the text; the one that ends a line may sit in the last letter's glyph («هـ ») or after a dash.
- **A piece belongs to the nearest baseline.** A raised number brings a second one into the line, and a smaller word that starts
  the line can lie between the two.
- **Brackets** are named by their glyph, not by the code: a font's map may name them turned round. The glyph's own ink says which
  way one opens, and the file's other brackets of the font settle the rest.
- **What a font's maker calls its glyphs** and what the file's map says can both be wrong. A ligature named by its first letter only
  («لم» as «ل»), «الله» as one glyph that stands for «لله», a mark drawn before its letter, a shadda named a space, two marks on
  one ligature: `scripts/pdfjs-font-unicode.js` goes by the font's own `cmap` and `GSUB`, never by the font's name.
- **A weight in the family's name** («… Black») is that family's plain face; bold on top would be drawn twice as heavy.
- **Numbers Word counts** (notes, pages, lists) in ١ ٢ ٣ are `decimal` in a right-to-left run whose language is Arabic.
  `hindiNumbers` is १ २ ३.

- **The Quran's word fonts** (QCF) file a whole word under each presentation-form code. Those codes must never be folded to letters
  (U+FBD3 to U+FBD6 are four words, and one letter), and Word's own map runs on by one where such a font's codes jump.
- **A no-break space** is told by what justifying did to it: Word widens the others on the line and leaves that one as it is.
- **A line spacing** of less than one line takes from the rise and the fall alike; what is over one line goes under the text.
- **A line alone** at a page's foot or head says that its paragraph has no widow control; one sent on for want of room for two
  lines has it, and needs no page break.
- **A box text is only cut to** (Word cuts each cell of a table so) is no drawing: nobody sees it.
- **How high a line is.** Over the baseline the font's Windows ascent, and what its `hhea` line and gap have over the Windows
  one; under it the Windows descent; of all the type on the line, raised numbers with their lift. A subset has no `OS/2` table:
  the box in its `head` is the maker's in Word's files, and as high as his Windows lines. LibreOffice writes there how far the
  letters it kept reach, which says nothing: then `hhea` stands in. `w:line` 240 is one such line.
- **An East Asian font** (one whose `OS/2` code pages name Japanese, Chinese or Korean) gets lines 1.3 times as high as it says, in
  Word alone. Lines that hold such letters are written with an exact height, their baseline four fifths down.
- **A paragraph's mark** is drawn as a space after the last word, in a font and size of its own. Where that is the deeper or the
  higher (240 looked at), the lines around stand where they would without it. It is written as the last words are set.
- **A paragraph of one line** shows its spacing only by where it stands: a note under the note before it (Word puts no room
  between them), another paragraph by having no less than no room over it.
- **The lower margin** is not where the text ends. Under a page's notes Word keeps the line of its continuation notice, empty as
  it is, on every page that has notes; the margin is under that. A page without notes goes down to the margin itself, and what a
  spacing over one line puts under its last line may hang below.
- **Where a page ends** needs no break if the next line had no room there, with the spacing over it and the first line of each
  note that line calls — or two lines, where the paragraph leaves none alone. Else the writer began a new page.
- **The part of a paragraph on each page** is tagged as a paragraph of its own (Word 2010); so is a note's, or a list item's.
- **Tabs** are drawn as one space right before the next word, the room before it empty. Word's own stops are half an inch apart,
  from the text's edge.
- **A table's indent** counts to the first cell's text in a document laid out as Word 2010 did, to its edge from 2013 on.
- **An underline** is as deep as the font's `post` table says.
- **Real Word asks more of the file than LibreOffice:** the children of every property in the schema's order, no undeclared
  prefix named; a page no larger than 22 inches, type no larger than 1,638 points, a font's name of 31 letters at most, a table of
  63 columns at most, whole numbers everywhere, a paragraph after a table that ends a note. `order.cjs` checks it.
- **A page's part of a paragraph** may be the rest of one: what hangs from it (a picture under a page's last line) hangs from its
  first line, or it goes with the paragraph's beginning, a page too early, or is lost.

LibreOffice 24.2 is not Word, and the measures above must know it: it does not know the kashida kinds of `w:jc` and leaves such
lines ragged; it writes a note's number itself, as a Latin digit, and leaves typed brackets behind it («1()»); it drops the first
tab after that number.

`node tests/pdf2docxword.cjs` (text), `node tests/pdf2docxpages.cjs` (pages), `node tests/pdf2docxsetup.cjs` (margins and spacing of
PDFs that name no paragraphs) and `node tests/pdf2docxkinds.cjs` (notes, lists, tables, scans, turned pages) check this on made-up
files (`wordpdf.cjs` writes such a PDF).
