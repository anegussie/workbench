const fs = require('fs');
const src = fs.readFileSync('/Users/mymac/tt/elements.js', 'utf8');
eval(src.replace(/^const /gm, 'var '));
global.ELEMENTS = ELEMENTS; global.PROPS = PROPS; global.POS = POS;

let issues = 0;
const flag = (msg) => { console.log('- ' + msg); issues++; };

// 1. missing essentials
for (const e of ELEMENTS) {
  if (e.m == null) flag('Z' + e.z + ' ' + e.s + ': no atomic mass');
  if (!e.ec) flag('Z' + e.z + ' ' + e.s + ': no electron config');
  if (e.phase == null) flag('Z' + e.z + ' ' + e.s + ': no phase');
  if (e.grp == null || e.per == null) flag('Z' + e.z + ' ' + e.s + ': no group/period');
  if (e.cat == null) flag('Z' + e.z + ' ' + e.s + ': no category');
}

// 2. shells vs Z
for (const e of ELEMENTS) {
  if (e.shells && e.shells.reduce((a,b)=>a+b,0) !== e.z) flag(e.s + ' shells sum ' + e.shells.reduce((a,b)=>a+b,0) + ' != Z ' + e.z);
}

// 3. electron config electron count
const CAP = {s:2,p:6,d:10,f:14};
for (const e of ELEMENTS) {
  const core = (e.ec.match(/\[([A-Za-z]+)\]/) || [])[1];
  let n = 0;
  if (core) { const ce = ELEMENTS.find(x => x.s === core); if (ce) n = ce.z; }
  for (const m of (e.ec || '').matchAll(/(\d)([sdfp])(\d*)/g)) n += m[3] ? +m[3] : 0;
  if (n !== e.z) flag(e.s + ' config ' + e.ec + ' counts ' + n + ' electrons, Z=' + e.z);
}

// 4. phase vs mp/bp
for (const e of ELEMENTS) {
  const T = 298.15;
  if (e.phase === 'solid' && isNum(e.mp) && e.mp > T && isNum(e.bp) && e.bp > e.mp) flag(e.s + ' phase solid but mp ' + e.mp + ' > 298');
  if (e.phase === 'gas' && isNum(e.bp) && e.bp > T) flag(e.s + ' phase gas but bp ' + e.bp + ' > 298 K');
  if (e.phase === 'liquid' && (!isNum(e.mp) || !isNum(e.bp) || e.mp > T || e.bp < T)) flag(e.s + ' phase liquid but mp ' + e.mp + ' bp ' + e.bp);
  if (isNum(e.mp) && isNum(e.bp) && e.bp <= e.mp) flag(e.s + ' bp ' + e.bp + ' <= mp ' + e.mp);
  if (isNum(e.triple_k) && isNum(e.mp) && Math.abs(e.triple_k - e.mp) > 0.02 * Math.max(e.mp, 1) && e.z !== 1) flag(e.s + ' triple point ' + e.triple_k + ' far from mp ' + e.mp);
}

// 5. numeric sanity ranges
const ranges = {
  en: [0.6, 4.0], i1: [3.8, 25.1], ea: [-3, 3.7], rho: [0, 41],
  mp: [4, 4000], bp: [4, 7000], tc: [0.01, 600], young: [0.1, 1200],
  res: [1e-9, 1e16], mohs: [0.1, 10.5], ppm: [0, 500000], prod: [0, 1e10],
  hc: [1, 40], sound: [100, 20000], curie: [1, 2000]
};
for (const e of ELEMENTS) for (const [k, [lo, hi]] of Object.entries(ranges)) {
  if (isNum(e[k]) && (e[k] < lo || e[k] > hi)) flag(e.s + ' ' + k + ' = ' + e[k] + ' out of plausible range ' + lo + '..' + hi);
}

// 6. known-value spot checks
const checks = [
  ['H','mp',13.99],['H','bp',20.271],['He','bp',4.222],['Li','mp',453.7],['C','mp',3823],
  ['W','mp',3695],['Fe','mp',1811],['Hg','mp',234.32],['Au','mp',1337.46],['Cu','tc',401],
  ['Ag','res',1.587e-8],['Si','bandgap',1.12],['Ge','bandgap',0.67],['C','mohs',10],
  ['Fe','i1',7.874],['Na','en',0.98],['F','en',3.98],['U','prod',null],
  ['Cl','bp',239.11],['O','bp',90.19],['N','bp',75.73],['Sn','mp',505.08],['Pb','mp',600.64],
  ['Al','mp',933.47],['Ti','mp',1941],['Mo','mp',2896],['Ta','mp',3290],['Re','mp',3459],
  ['Cs','en',0.98],['Ga','mp',309.49],['In','mp',429.87],['Bi','mp',544.43],['Sb','mp',903.78],
  ['Ga','res',1.41e-8],['Pt','res',5.8e-8],['Cr','mohs',5.5],['Os','density',null]
];
for (const [s,k,v] of checks) {
  if (v === null) continue;
  const e = ELEMENTS.find(x => x.s === s);
  if (!e) { flag('missing element ' + s); continue; }
  if (e[k] == null) flag(s + ' ' + k + ' missing (expected ~' + v + ')');
  else if (Math.abs(e[k] - v) / Math.max(1e-6, Math.abs(v)) > 0.02) flag(s + ' ' + k + ' = ' + e[k] + ', expected ~' + v);
}

// 7. category vs group/period consistency
for (const e of ELEMENTS) {
  const expected = e.z === 1 ? 'nonmetal' : e.grp === 1 ? 'alkali' : e.grp === 2 ? 'alkaline' :
    e.grp === 18 ? 'noble' : e.grp === 17 ? 'halogen' :
    (e.z >= 57 && e.z <= 71) ? 'lanthanide' : (e.z >= 89 && e.z <= 103) ? 'actinide' :
    ['B','C','N','O','P','S','Se','H'].includes(e.s) ? (e.cat) : null;
  if (expected && e.cat !== expected) flag(e.s + ' category ' + e.cat + ' but group logic says ' + expected);
}

// 8. isotopes / nuclear
for (const e of ELEMENTS) {
  if (!e.stable && !e.half && !e.half_y) flag(e.s + ' radioactive but no half-life data');
  if (e.stable && e.half_y) flag(e.s + ' marked stable but has half_y ' + e.half_y);
}

// 9. redox entries structure
for (const e of ELEMENTS) {
  for (const r of (e.redox || [])) {
    if (typeof r[1] !== 'number' || !isFinite(r[1])) flag(e.s + ' bad redox E: ' + JSON.stringify(r));
    if (typeof r[2] !== 'number' || r[2] <= 0) flag(e.s + ' bad redox electron count: ' + JSON.stringify(r));
    if (!r[0].includes('e')) flag(e.s + ' redox eq without electrons: ' + r[0]);
  }
}

// 10. vp data
for (const e of ELEMENTS) {
  if (!e.vp) continue;
  if (e.vp.length < 2) flag(e.s + ' only one vapour-pressure point');
  const pts = e.vp.map(([p,t]) => [p,t]);
  for (const [p,t] of pts) if (!(p > 0 && t > 0)) flag(e.s + ' bad vp point ' + JSON.stringify(pts));
  // sanity: at BP the pressure should be about 101325 Pa
  if (isNum(e.bp) && pts.some(([p,t]) => Math.abs(t - e.bp) < 5 && p < 90000)) flag(e.s + ' vp point near BP (' + t + ' K) is ' + p + ' Pa, far below 1 atm');
}

console.log('TOTAL ISSUES: ' + issues);
function isNum(v){ return typeof v === 'number' && isFinite(v); }
