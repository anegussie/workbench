const fs = require('fs');
eval(fs.readFileSync('elements.js','utf8').replace('const ELEMENTS','var ELEMENTS'));
const out = [];
for (const e of ELEMENTS) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync('data/infobox_' + e.z + '.json','utf8')).parse.wikitext; } catch(err) { continue; }
  const grab = key => {
    const m = raw.match(new RegExp('\\|' + key + '\\s*=([^\\n]*)', 'i'));
    if (!m) return null;
    let v = m[1].replace(/<sub[^>]*>[^<]*<\/sub>/g, '').replace(/\{\{[^}]*\}\}/g, '');
    const nums = v.replace(/,/g,'').match(/\d+(?:\.\d+)?/g);
    return nums ? parseFloat(nums[0]) : null;
  };
  const mpK = grab('melting point K'), mpC = grab('melting point C');
  const bpK = grab('boiling point K'), bpC = grab('boiling point C');
  const expectedMp = mpK != null ? mpK : (mpC != null ? mpC + 273.15 : null);
  const expectedBp = bpK != null ? bpK : (bpC != null ? bpC + 273.15 : null);
  if (e.mp != null && expectedMp != null && Math.abs(e.mp - expectedMp) > 5) out.push(e.s + ' mp stored ' + e.mp + ' vs infobox ' + expectedMp);
  if (e.bp != null && expectedBp != null && Math.abs(e.bp - expectedBp) > 5) out.push(e.s + ' bp stored ' + e.bp + ' vs infobox ' + expectedBp);
  if (e.mp == null && expectedMp != null) out.push(e.s + ' mp missing (infobox ' + expectedMp + ')');
  if (e.bp == null && expectedBp != null) out.push(e.s + ' bp missing (infobox ' + expectedBp + ')');
}
console.log(out.join('\n'));
console.log('count', out.length);
