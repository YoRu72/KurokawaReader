// The settings LibreOffice is started with to lay a Word file out with the fonts the file carries. Where this machine has a font of the same
// name (the samples were made with such ones) LibreOffice takes that, whose space is as wide as the font has it, not as the page has it;
// a reader's computer has no such font: so here they are hidden, those of this one file.
const fs = require('fs'); const path = require('path'); const JSZip = require('jszip');
async function carried(docx, tmp) {
  const f = (await JSZip.loadAsync(fs.readFileSync(docx))).file('word/fontTable.xml'), xml = f ? await f.async('string') : '';
  const names = [...xml.matchAll(/<w:font w:name="([^"]+)"(?:(?!<\/w:font>)[\s\S])*?<w:embed/g)].map((m) => m[1]);
  const conf = path.join(tmp, `${path.basename(docx, '.docx')}.fonts.conf`);
  fs.writeFileSync(conf, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include><selectfont>${names.map((n) => `<rejectfont><pattern><patelt name="family"><string>${n}</string></patelt></pattern></rejectfont>`).join('')}</selectfont></fontconfig>`);
  return { ...process.env, FONTCONFIG_FILE: conf };
}
module.exports = { carried };
