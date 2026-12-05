const fs = require('fs');
eval(fs.readFileSync('elements.js','utf8').replace('const ELEMENTS','var ELEMENTS'));
const clean = t => {
  if (!t) return '';
  t = t.replace(/<ref[^>]*>.*?<\/ref>/gs, '').replace(/<ref[^/]*\/>/g, '');
  t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/<sub[^>]*>[^<]*<\/sub>/g, '');
  t = t.replace(/<[^>]+>/g, '');
  return t.replace(/&nbsp;/g, ' ').trim();
};
const firstNum = t => { const m = t.replace(/,/g,'').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/); return m ? parseFloat(m[0]) : null; };
const rawOf = z => { try { return JSON.parse(fs.readFileSync('data/infobox_'+z+'.json','utf8')).parse.wikitext; } catch(e){ return ''; } };
const gv = (raw, key) => { const m = raw.match(new RegExp('\\|' + key + '\\s*=([^\\n]*)', 'i')); return m ? m[1] : ''; };
const diffs = [];
for (const e of ELEMENTS) {
  const raw = rawOf(e.z);
  const cmp = (key, field, tol, conv) => {
    const v = firstNum(clean(gv(raw, key)));
    if (v == null) return;
    if (conv) { /* convert */ }
    const stored = e[field];
    if (stored == null) { diffs.push(e.s + ' ' + field + ' missing but infobox has ' + key + ' = ' + v); return; }
    if (Math.abs(stored - v) > tol * Math.max(1, Math.abs(v))) diffs.push(e.s + ' ' + field + ' = ' + stored + ' vs infobox ' + key + ' ' + v);
  };
  cmp('heat fusion', 'hf', 0.03);
  cmp('heat vaporization', 'hv', 0.03);
  cmp('heat capacity', 'hc', 0.03);
  cmp('melting point K', 'mp', 0.01);
  cmp('boiling point K', 'bp', 0.01);
  cmp('critical point K', 'crit_k', 0.02);
  cmp('critical point MPa', 'crit_p', 0.02);
  cmp('triple point K', 'triple_k', 0.02);
  cmp('triple point kPa', 'triple_p', 0.02);
  cmp('electronegativity', 'en', 0.02);
  cmp('atomic radius', 'ar', 0.03);
  cmp('covalent radius', 'cov', 0.03);
  cmp('Van der Waals radius', 'vdw', 0.03);
  cmp('Mohs hardness', 'mohs', 0.03);
  cmp('Bulk modulus', 'bulk', 0.03);
  cmp("Young's modulus", 'young', 0.03);
  cmp('Shear modulus', 'shear', 0.03);
  cmp('Poisson ratio', 'poisson', 0.03);
  cmp('thermal conductivity', 'tc', 0.03);
  cmp('Vickers hardness', 'vickers', 0.03);
  cmp('density gpcm3nrt', 'rho', 0.03);
  // sound
  const sndRaw = clean(gv(raw, 'speed of sound'));
  const mm = sndRaw.replace(/,/g,'').match(/-?\d+(?:\.\d+)?/g);
  const sndNums = mm ? mm.map(Number) : [];
  const best = sndNums.filter(n => n > 100);
  if (e.sound != null && best.length && Math.abs(e.sound - best[0]) > 0.03*best[0]) diffs.push(e.s + ' sound = ' + e.sound + ' vs infobox ' + best[0] + ' (raw: ' + sndRaw.slice(0,60) + ')');
  // electron config
  const ecRaw = clean(gv(raw, 'electron configuration'));
  const ec = (e.ec||'').replace(/[\[\]]/g,'').match(/(\d+)([spdf])(\d*)/g);
  let count = ec ? ec.reduce((a,s) => a + (s.match(/\d+$/) ? parseInt(s.match(/\d+$/)[0],10) : 0), 0) : 0;
  const core = (e.ec||'').match(/\[([A-Za-z]+)\]/);
  if (core) { const nob = {He:2,Ne:10,Ar:18,Kr:36,Xe:54,Rn:86,Og:118}[core[1]] || 0; count += nob; }
  if (count !== e.z) diffs.push(e.s + ' electron config ' + e.ec + ' has ' + count + ' electrons, Z=' + e.z);
}
console.log(diffs.join('\n'));
console.log('count', diffs.length);
