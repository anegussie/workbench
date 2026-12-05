const fs = require('fs');
const src = fs.readFileSync('elements.js', 'utf8');
eval(src.replace(/^const /gm, 'globalThis.'));

function isNum(v){ return typeof v === 'number' && isFinite(v); }

const issues = [];

// 1. mp > bp inconsistencies
ELEMENTS.forEach(e => {
  if (isNum(e.mp) && isNum(e.bp) && e.mp > e.bp) issues.push(`${e.s}: mp ${e.mp} > bp ${e.bp}`);
  if (isNum(e.mp) && isNum(e.sub) && e.sub > e.mp) issues.push(`${e.s}: sub ${e.sub} > mp ${e.mp}`);
  if (isNum(e.triple_k) && isNum(e.mp) && Math.abs(e.triple_k - e.mp) > 300 && e.z > 3) issues.push(`${e.s}: triple ${e.triple_k} vs mp ${e.mp}`);
  if (isNum(e.crit_k) && isNum(e.bp) && e.crit_k < e.bp) issues.push(`${e.s}: crit ${e.crit_k} < bp ${e.bp}`);
});

// 2. phase vs density sanity
ELEMENTS.forEach(e => {
  if (e.phase === 'gas' && (!isNum(e.rho) || e.rho > 0.01)) issues.push(`${e.s}: gas but rho ${e.rho}`);
  if (e.phase === 'solid' && isNum(e.rho) && e.rho < 0.5) issues.push(`${e.s}: solid but rho ${e.rho}`);
  if (e.phase === 'liquid' && !['Li','Na','K','Rb','Cs','Fr','Hg','Br','Ga','In','Sn','Pb','Bi','Tl'].includes(e.s)) issues.push(`${e.s}: liquid at 25C?`);
});

// 3. missing pairs that break table rendering (wf table)
ELEMENTS.forEach(e => {
  if (isNum(e.wf) && !isNum(e.wf_lo)) issues.push(`${e.s}: wf present, wf_lo/wf_hi missing -> "undefined - undefined"`);
});

// 4. stability vs half-life
ELEMENTS.forEach(e => {
  if (!e.stable && !e.half && !isNum(e.half_y)) issues.push(`${e.s}: radioactive with no half-life data`);
  if (e.stable && isNum(e.half_y)) issues.push(`${e.s}: stable but half_y ${e.half_y}`);
  if (!e.natural && e.cat !== 'actinide' && e.z <= 92 && !['Tc','Pm','At'].includes(e.s)) issues.push(`${e.s}: z=${e.z} marked synthetic`);
  if (e.natural && e.z > 99 && !['Np','Pu'].includes(e.s)) issues.push(`${e.s}: z=${e.z} marked natural`);
});

// 5. obvious unit-order checks
ELEMENTS.forEach(e => {
  if (isNum(e.lat) && (e.lat < 300 || e.lat > 1000)) issues.push(`${e.s}: lattice ${e.lat} pm looks wrong`);
  if (isNum(e.res) && (e.res < 1e-9 || e.res > 1e6)) issues.push(`${e.s}: resistivity ${e.res}`);
  if (isNum(e.mohs) && (e.mohs > 11 || e.mohs < 0)) issues.push(`${e.s}: mohs ${e.mohs}`);
  if (isNum(e.vickers) && (e.vickers < 10 || e.vickers > 10000)) issues.push(`${e.s}: vickers ${e.vickers}`);
  if (isNum(e.en) && (e.en < 0.5 || e.en > 4.2)) issues.push(`${e.s}: EN ${e.en}`);
  if (isNum(e.i1) && (e.i1 < 3 || e.i1 > 26)) issues.push(`${e.s}: IE1 ${e.i1}`);
  if (isNum(e.ppm) && e.ppm > 1e6) issues.push(`${e.s}: ppm ${e.ppm}`);
});

// 6. how many fields are null overall
let nulls = 0, keys = new Set();
ELEMENTS.forEach(e => Object.keys(e).forEach(k => keys.add(k)));
ELEMENTS.forEach(e => Object.keys(e).forEach(k => { if (e[k] === null || e[k] === undefined) nulls++; }));

// 7. supply field semantics
const supply = {};
ELEMENTS.forEach(e => supply[e.supply] = (supply[e.supply]||0)+1);
console.log('supply values:', supply);
console.log('sample scarce list:', ELEMENTS.filter(e=>e.supply==='scarce').map(e=>e.s).join(' '));

// 8. print key reference values for spot-checking against known data
const spot = ['C','Fe','Cu','W','Al','Si','Au','Os','Re','Hg','He','U','Pu','La','Lu','Ac','No','Og','Tc','Pm'];
console.log('\nspot check:');
spot.forEach(s => { const e = ELEMENTS.find(x=>x.s===s); console.log(s, 'mp', e.mp, 'bp', e.bp, 'rho', e.rho, 'res', e.res, 'm', e.m, 'cat', e.cat, 'grp', e.grp, 'pos', POS[e.z], 'stable', e.stable, 'natural', e.natural, 'sup', e.supply); });

console.log('\nnull fields total:', nulls, 'over', ELEMENTS.length, 'elements,', keys.size, 'keys');
console.log('\nISSUES (' + issues.length + '):');
issues.forEach(i => console.log(' -', i));
