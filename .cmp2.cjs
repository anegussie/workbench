const fs = require('fs');
eval(fs.readFileSync('elements.js','utf8').replace('const ELEMENTS','var ELEMENTS'));
const rawOf = z => { try { return JSON.parse(fs.readFileSync('data/infobox_'+z+'.json','utf8')).parse.wikitext; } catch(e){ return ''; } };
const grabRaw = (raw, key) => {
  const m = raw.match(new RegExp('\\|' + key + '\\s*=([^\\n]*)', 'i'));
  if (!m) return null;
  let v = m[1].replace(/<sub[^>]*>[^<]*<\/sub>/g, '').replace(/\{\{[^}]*\}\}/g, '');
  const nums = v.replace(/,/g,'').match(/\d+(?:\.\d+)?(?:e-?\d+)?/g);
  return nums ? parseFloat(nums[0]) : null;
};
const check = (sym, key, stored, expected, tol) => {
  if (stored == null || expected == null) return null;
  if (Math.abs(stored - expected) > tol * Math.max(1, Math.abs(expected))) return sym + ' ' + key + ': stored ' + stored + ' infobox ' + expected;
  return null;
};
const out = [];
for (const e of ELEMENTS) {
  const raw = rawOf(e.z);
  if (!raw) { out.push(e.s + ': no infobox cached'); continue; }
  const g = k => grabRaw(raw, k);
  let v;
  v = g('density gpcm3nrt'); out.push(check(e.s, 'density', e.rho, v, 0.05));
  v = g('density gplstp'); if (v != null && e.rho_gas == null) out.push(e.s + ': gas density ' + v + ' not stored');
  v = g('heat fusion'); out.push(check(e.s, 'hf', e.hf, v, 0.05));
  v = g('heat vaporization'); out.push(check(e.s, 'hv', e.hv, v, 0.05));
  v = g('heat capacity'); out.push(check(e.s, 'hc', e.hc, v, 0.05));
  v = g('critical point K'); out.push(check(e.s, 'crit_k', e.crit_k, v, 0.02));
  v = g('critical point MPa'); out.push(check(e.s, 'crit_p', e.crit_p, v, 0.02));
  v = g('triple point K'); out.push(check(e.s, 'triple_k', e.triple_k, v, 0.02));
  v = g('triple point kPa'); out.push(check(e.s, 'triple_p', e.triple_p, v, 0.02));
  v = g('melting point K'); out.push(check(e.s, 'mp', e.mp, v, 0.01));
  v = g('boiling point K'); out.push(check(e.s, 'bp', e.bp, v, 0.01));
  v = g('electronegativity'); out.push(check(e.s, 'en', e.en, v, 0.02));
  v = g('atomic radius'); out.push(check(e.s, 'ar', e.ar, v, 0.05));
  v = g('mohs hardness'); out.push(check(e.s, 'mohs', e.mohs, v, 0.05));
  v = g('bulk modulus'); out.push(check(e.s, 'bulk', e.bulk, v, 0.05));
  v = g('young modulus'); out.push(check(e.s, 'young', e.young, v, 0.05));
  v = g('shear modulus'); out.push(check(e.s, 'shear', e.shear, v, 0.05));
  v = g('poisson ratio'); out.push(check(e.s, 'poisson', e.poisson, v, 0.05));
  v = g('speed of sound'); out.push(check(e.s, 'sound', e.sound, v, 0.05));
  v = g('thermal conductivity'); out.push(check(e.s, 'tc', e.tc, v, 0.05));
  v = g('electron configuration'); 
  const ion = (e.ies||[]).length;
  // crystal structure
  const cs = raw.match(/\|crystal structure\s*=([^\n]*)/i);
  if (cs && !e.cs) out.push(e.s + ': crystal structure in infobox not stored: ' + cs[1].slice(0,40));
}
console.log(out.filter(Boolean).join('\n'));
console.log('count', out.filter(Boolean).length);
