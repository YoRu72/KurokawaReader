# Vendored third-party code

| File | Project | Licence |
|---|---|---|
| `fzstd.ts` | [fzstd](https://github.com/101arrowz/fzstd) by Arjun Barrett | MIT |
| `mobi.js` | [foliate-js](https://github.com/johnfactotum/foliate-js) by John Factotum | MIT |
| `public/vendor/sql-wasm.js`, `sql-wasm.wasm` | [sql.js](https://github.com/sql-js/sql.js) (SQLite compiled to WebAssembly) | MIT (SQLite: public domain) |

## Brotli dictionary (opening WOFF2 fonts)

`shared/font-ts/brotliData.ts` holds the 122,784-byte static dictionary and the 121 word transforms that the Brotli format itself defines (RFC 7932, appendices A and B), in the compressed form published with **brotli.js** (<https://github.com/foliojs/brotli.js>, MIT) from **Brotli** (<https://github.com/google/brotli>), Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors, MIT licence:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The decoder beside it (`brotli.ts`) and the WOFF / WOFF2 reader (`webfont.ts`) are this project's own, written from the RFC and the W3C's WOFF 2.0 specification.

## Letter tables of early Arabic fonts

The two tables in `shared/font-ts/oldArabic.ts` (which private slot holds which Arabic letter in fonts of the «Simplified Arabic» and «Traditional Arabic» layouts) are those of **HarfBuzz** (`src/hb-ot-shaper-arabic-pua.hh`, <https://github.com/harfbuzz/harfbuzz>), rewritten as text. Copyright © 2022, 2023 Behdad Esfahbod and the other holders named in HarfBuzz's COPYING, «Old MIT» licence:

> Permission is hereby granted, without written agreement and without
> license or royalty fees, to use, copy, modify, and distribute this
> software and its documentation for any purpose, provided that the
> above copyright notice and the following two paragraphs appear in
> all copies of this software.
>
> IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR
> DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES
> ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS DOCUMENTATION, EVEN
> IF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH
> DAMAGE.
>
> THE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING,
> BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
> FITNESS FOR A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS
> ON AN "AS IS" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO
> PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
