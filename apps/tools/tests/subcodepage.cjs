// node tests/subcodepage.cjs — legacy subtitle encodings (src/player/subs.ts guessCodepage / decodeSubtitle): an SRT
// or ASS without a BOM that is not UTF-8 is read in its own code page — Hebrew cp1255, Cyrillic cp1251 (Bulgarian,
// Russian), Thai cp874, Central European cp1250 (Polish, Czech), Arabic cp1256 — and Western text stays cp1252; the
// subtitle sheet's manual list offers each of them by name, in all five languages.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const o = esb.buildSync({ entryPoints: [path.join(SRC, 'player/subs.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); const S = m.exports;

// (Text put in a code page by the decoder's own table read backwards.)
const enc = (text, cp) => { const d = new TextDecoder(cp); const map = new Map(); for (let b = 0x80; b < 0x100; b++) { const ch = d.decode(Uint8Array.of(b)); if (ch !== '�' && !map.has(ch)) map.set(ch, b); } const out = []; for (const ch of text) { const c = ch.codePointAt(0); if (c < 0x80) out.push(c); else if (map.has(ch)) out.push(map.get(ch)); else throw new Error(`${cp} has no ${ch}`); } return Uint8Array.from(out); };
const srt = (lines) => lines.map((l, i) => `${i + 1}\r\n00:00:${String(i * 3).padStart(2, '0')},000 --> 00:00:${String(i * 3 + 2).padStart(2, '0')},500\r\n${l}\r\n`).join('\r\n');
const ass = (lines) => ['[Script Info]', 'ScriptType: v4.00+', '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize', 'Style: Default,Arial,48', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...lines.map((l, i) => `Dialogue: 0,0:00:0${i}.00,0:00:0${i}.90,Default,,0,0,0,,{\\an8}${l}`)].join('\r\n');
const SAMPLES = [
  ['Hebrew', 'windows-1255', ['להב זה בעל עבר אפל.', 'הוא שפך יותר מדי דם חף מפשע.', 'את טיפשה להסתובב לבד.', 'מה את מחפשת?', 'אני מחפשת דרקון.']],
  ['Bulgarian', 'windows-1251', ['Това острие има тъмно минало.', 'То е проляло прекалено много невинна кръв.', 'Глупаво е да пътуваш сама.', 'Какво търсиш?', 'Търся един дракон.']],
  ['Russian', 'windows-1251', ['О! Это копьё с темным прошлым.', 'Оно пролило слишком много невинной крови.', 'Ты глупая, если путешествуешь одна.', 'Что ты ищешь?', 'Я ищу дракона.']],
  ['Thai', 'windows-874', ['ดาบเล่มนี้มีอดีตที่มืดมน', 'มันหลั่งเลือดผู้บริสุทธิ์มามากเกินไป', 'เธอโง่มากที่เดินทางคนเดียว', 'เธอกำลังหาอะไรอยู่', 'ฉันกำลังตามหามังกร']],
  ['Polish', 'windows-1250', ['To ostrze ma mroczną przeszłość.', 'Przelało zbyt wiele niewinnej krwi.', 'Głupio jest podróżować samotnie.', 'Czego szukasz?', 'Szukam smoka. Żółć, źdźbło, ślęczeć.']],
  ['Czech', 'windows-1250', ['Tahle čepel má temnou minulost.', 'Prolila příliš mnoho nevinné krve.', 'Je hloupé cestovat sám, řekl jsem.', 'Co hledáš? Přítele z dětství.', 'Hledám draka. Uvěřil bys tomu?']],
  ['Arabic', 'windows-1256', ['هذا النصل له ماضٍ مظلم.', 'لقد سفك الكثير من الدماء البريئة.', 'من الحماقة أن تسافري وحدك.', 'عمّ تبحثين؟', 'أبحث عن تنين.']],
  ['French', 'windows-1252', ['Cette lame a un passé sombre.', 'Elle a versé trop de sang innocent.', 'Tu es idiote de voyager seule, cœur.', 'Que cherches-tu ?', 'Je cherche un dragon. Déjà vu, garçon.']],
  ['German', 'windows-1252', ['Diese Klinge hat eine dunkle Vergangenheit.', 'Sie hat zu viel unschuldiges Blut vergossen.', 'Es ist dumm, allein zu reisen.', 'Wonach suchst du?', 'Ich suche einen Drachen. Größe, Übermut.']],
  ['Spanish', 'windows-1252', ['Esta espada tiene un pasado oscuro.', 'Ha derramado demasiada sangre inocente.', '¿Qué buscas, niña?', '¡Busco un dragón!', 'Estás loca de viajar sola.']],
  ['Italian (only curly quotes)', 'windows-1252', ['Questa lama ha un passato oscuro.', '“Ha versato troppo sangue.”', 'Sei sciocca a viaggiare da sola.']],
];
for (const [name, cp, lines] of SAMPLES) for (const [kind, text] of [['SRT', srt(lines)], ['ASS', ass(lines)]]) {
  const bytes = enc(text, cp); const got = S.guessCodepage(bytes); const dec = S.decodeSubtitle(bytes);
  ok(`${name} ${kind} (${cp}, no BOM) detected: ${got}`, got === cp, got);
  ok(`${name} ${kind} read back exactly`, dec.replace(/\r/g, '') === text.replace(/\r/g, ''), dec.slice(0, 120));
  const cues = S.parseCues(dec, S.sniffFormat(`x.${kind.toLowerCase()}`, dec)); ok(`${name} ${kind}: its first line as the first cue`, cues[0]?.text === lines[0], cues[0]);
}
ok('UTF-8 and a UTF-16 BOM are still read as such', S.decodeSubtitle(new TextEncoder().encode('שלום')) === 'שלום' && S.decodeSubtitle(Uint8Array.from([0xff, 0xfe, 0x41, 0, 0x42, 0])) === 'AB');
ok('pure ASCII → cp1252', S.guessCodepage(new TextEncoder().encode('Hello there')) === 'windows-1252');
ok('a code page picked by hand wins over the guess', S.decodeSubtitle(enc('Głupio', 'windows-1250'), 'windows-1252') === 'G³upio' && S.decodeSubtitle(enc('להב', 'windows-1255'), 'windows-1255') === 'להב');

// ---- the manual list, by name, in every language
// (The sheet's list is src/player/subEncodings.ts's since the subtitles lane: every encoding named with its region.)
const sheet = fs.readFileSync(path.join(SRC, 'player/subtitles.ts'), 'utf8');
ok('the subtitle sheet\'s encoding picker is the shared list', /\(await import\('\.\/subEncodings'\)\)\.encodingOptions\(/.test(sheet));
const eo = esb.buildSync({ entryPoints: [path.join(SRC, 'player/subEncodings.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const em = { exports: {} }; new Function('module', 'exports', 'require', eo.outputFiles[0].text)(em, em.exports, require);
const opts = em.exports.encodingOptions((k) => `<${k}>`);
for (const [cp, key] of [['windows-1250', 'subCpCentralEu'], ['windows-1251', 'subCpCyrillic'], ['windows-1255', 'subCpHebrew'], ['windows-874', 'subCpThai'], ['windows-1256', null], ['windows-1252', null], ['windows-1254', null]]) ok(`the encoding list offers ${cp}${key ? ` named by ${key}` : ''}`, opts.some(([v, label]) => v === cp && (!key || label.includes(`<${key}>`))), opts.find(([v]) => v === cp));
for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, `i18n/${l}.ts`), 'utf8'); for (const k of ['subCpCentralEu', 'subCpCyrillic', 'subCpHebrew', 'subCpThai', 'subAssPlain']) ok(`${l}: ${k}`, new RegExp(`\\b${k}: "[^"]+"`).test(s)); }
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
